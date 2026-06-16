import { Injectable, ConflictException, ForbiddenException, BadRequestException, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { IssuedTokens, TokenService } from '../token/token.service';
import { PrismaService } from '../../providers/prisma/prisma.service';
import { RedisService } from '../../providers/redis/redis.service';
import { MailService } from '../../providers/mail/mail.service';
import { type User } from '../../providers/prisma/generated/prisma-client/browser';
import { AuthProvider, Prisma } from '../../providers/prisma/generated/prisma-client/client';
import { RegisterDto } from './dto/register.dto';
import { DeviceMeta } from './utils/device-parser.util';
import { type Response } from 'express';
import { ResendEmailDto } from './dto/resend-email.dto';

interface GoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
    private tokenService: TokenService,
    private mailService: MailService,
  ) {}

  async register(dto: RegisterDto, res: Response, meta: DeviceMeta) {
    const hashedPassword = await bcrypt.hash(dto.password, 12);

    let user: User;
    try {
      user = await this.prisma.user.create({
        data: {
          email: dto.email,
          password: hashedPassword,
          name: dto.name!,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException('Email already registered');

      throw e;
    }

    // Helper: Cleanup user and verification token on failure
    const rollback = async (userId: string, verifyToken?: string) => {
      await Promise.allSettled([
        this.prisma.user.delete({ where: { id: userId } }),
        verifyToken ? this.redis.deleteVerifyToken(verifyToken) : Promise.resolve(),
      ]);
    };

    const verifyToken = randomBytes(32).toString('hex');
    try {
      await this.redis.setVerifyToken(verifyToken, user.id);
    } catch (e) {
      await rollback(user.id);

      throw e;
    }

    let tokens: IssuedTokens;
    try {
      tokens = await this.tokenService.issueTokens(user.id, meta);
    } catch (e) {
      await rollback(user.id, verifyToken);

      throw e;
    }

    await this.mailService
      .sendVerificationEmail(user.email, user.name, verifyToken)
      .catch((err) => this.logger.error('Failed to send verification email', err));

    const { accessToken, refreshToken, deviceId, refreshTtlSeconds } = tokens;
    this.tokenService.setRefreshCookie(res, refreshToken, refreshTtlSeconds);

    const { password: _, ...safeUser } = user;

    return {
      message: 'Registration successful. Please verify your email.',
      user: safeUser,
      accessToken,
      deviceId,
    };
  }

  async login(user: User, res: Response, meta: DeviceMeta) {
    const tokens = await this.tokenService.issueTokens(user.id, meta);
    const { accessToken, refreshToken, deviceId, refreshTtlSeconds } = tokens;

    this.tokenService.setRefreshCookie(res, refreshToken, refreshTtlSeconds);

    const { password: _, ...safeUser } = user;
    return { accessToken, deviceId, user: safeUser };
  }

  async resendVerification(dto: ResendEmailDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });

    if (!user) throw new BadRequestException('Email not found');
    if (user.isEmailVerified) throw new BadRequestException('Email is already verified');

    const verifyToken = randomBytes(32).toString('hex');

    await this.redis.setVerifyToken(verifyToken, user.id);

    await this.mailService
      .sendVerificationEmail(user.email, user.name, verifyToken)
      .catch((err) => this.logger.error('Failed to send verification email', err));

    return { message: 'Verification email resent' };
  }

  // auth.service.ts
  async verifyEmail(token: string) {
    const result = await this.redis.consumeVerifyTokenWithTtl(token);
    if (!result) throw new BadRequestException('Invalid or expired verification token');

    const { userId, remainingTtl } = result;

    try {
      await this.prisma.user.update({
        where: { id: userId },
        data: { isEmailVerified: true },
      });
    } catch (e: unknown) {
      if (e instanceof Prisma.PrismaClientKnownRequestError) {
        if (e.code === 'P2025') throw new BadRequestException('User not found');
        throw e;
      }

      await this.redis.setVerifyToken(token, userId, remainingTtl);
      throw e;
    }

    return { message: 'Email verified successfully' };
  }

  async validateLocalUser(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !user.password) return null;

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return null;

    if (!user.isEmailVerified) throw new ForbiddenException('Please verify your email before logging in');

    return user;
  }

  // ─── Google OAuth upsert ─────────────────────────────────────────────────────
  async validateGoogleUser(profile: GoogleProfile) {
    let user = await this.prisma.user.findFirst({
      where: {
        OR: [{ googleId: profile.googleId }, { email: profile.email }],
      },
    });

    if (!user) {
      user = await this.prisma.user.create({
        data: {
          email: profile.email,
          name: profile.name,
          avatarUrl: profile.avatarUrl,
          googleId: profile.googleId,
          provider: 'GOOGLE',
          isEmailVerified: true,
        },
      });
    } else if (!user.googleId) {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          googleId: profile.googleId,
          avatarUrl: profile.avatarUrl ?? user.avatarUrl,
          isEmailVerified: true,
        },
      });
    }

    return user;
  }

  // ─── Refresh ─────────────────────────────────────────────────────────────────
  async refresh(refreshToken: string, meta: DeviceMeta) {
    return this.tokenService.rotateRefreshToken(refreshToken, meta);
  }

  // ─── Logout ──────────────────────────────────────────────────────────────────
  async logout(refreshToken: string, jti: string, exp: number) {
    await Promise.allSettled([
      refreshToken ? this.tokenService.revokeToken(refreshToken) : Promise.resolve(),
      this.tokenService.blacklistAccessToken(jti, exp),
    ]);
  }

  // ─── Logout all devices ───────────────────────────────────────────────────────
  async logoutAll(userId: string, jti: string, exp: number) {
    await this.tokenService.revokeAllForUser(userId);
    await this.tokenService.blacklistAccessToken(jti, exp);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) return;

    if (user.provider !== AuthProvider.LOCAL) return;

    const rawToken = randomBytes(32).toString('hex');

    await this.redis.setResetToken(rawToken, user.id);

    await this.mailService.sendPasswordResetEmail(user.email, user.name, rawToken);
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const userId = await this.redis.consumeResetToken(token);

    if (!userId) throw new BadRequestException('Token không hợp lệ hoặc đã hết hạn');

    const user = await this.prisma.user.findUnique({ where: { id: userId } });

    if (!user || user.provider !== AuthProvider.LOCAL) {
      throw new BadRequestException('Tài khoản không hợp lệ');
    }

    if (user.password) {
      const isSamePassword = await bcrypt.compare(newPassword, user.password);
      if (isSamePassword) throw new BadRequestException('Mật khẩu mới không được giống mật khẩu cũ');
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);

    await this.prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword },
    });

    await this.tokenService.revokeAllForUser(userId);
  }

  async getActiveDevices(userId: string) {
    return this.tokenService.getActiveDevices(userId);
  }
}
