import * as crypto from 'crypto';
import { Injectable, UnauthorizedException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { type Response } from 'express';
import { RedisService } from '../../providers/redis/redis.service';
import { PrismaService } from '../../providers/prisma/prisma.service';
import { DeviceMeta } from '../auth/utils/device-parser.util';
import { to } from '@/src/common/utils/to.utils';

const MAX_DEVICES = 5;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  refreshTtlSeconds: number;
}

@Injectable()
export class TokenService {
  private readonly logger = new Logger(TokenService.name);

  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    private prismaService: PrismaService,
    private redisService: RedisService,
  ) {}

  // ─── Issue token pair ────────────────────────────────────────────────────────
  async issueTokens(userId: string, meta: DeviceMeta): Promise<IssuedTokens> {
    const deviceId = crypto.randomUUID();
    const jti = crypto.randomUUID();
    const refreshToken = crypto.randomBytes(40).toString('hex');

    const accessExpiry = this.configService.getOrThrow<string>('JWT_ACCESS_EXPIRES_IN');
    const refreshExpiry = this.configService.getOrThrow<string>('JWT_REFRESH_EXPIRES_IN');
    const accessTtlSeconds = this.parseDurationToSeconds(accessExpiry);
    const refreshTtlSeconds = this.parseDurationToSeconds(refreshExpiry);

    const accessToken = this.jwtService.sign({ sub: userId, jti }, { expiresIn: accessTtlSeconds });
    const expiresAt = new Date(Date.now() + refreshTtlSeconds * 1000);

    let evictedDeviceId: string | null = null;

    await this.prismaService.$transaction(async (tx) => {
      const active = await tx.refreshToken.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'asc' },
      });

      if (active.length >= MAX_DEVICES) {
        const oldest = active[0];
        await tx.refreshToken.update({
          where: { id: oldest.id },
          data: { revokedAt: new Date() },
        });
        evictedDeviceId = oldest.deviceId;
      }

      await tx.refreshToken.create({
        data: {
          userId,
          token: refreshToken,
          expiresAt,
          deviceId,
          deviceName: meta.deviceName,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
    });

    if (evictedDeviceId) {
      await this.redisService
        .deleteRefreshToken(userId, evictedDeviceId)
        .catch((err) => this.logger.warn('Failed to evict Redis token', err));
    }

    const [redisError] = await to(this.redisService.setRefreshToken(userId, deviceId, refreshToken, refreshTtlSeconds));
    if (redisError) {
      await this.prismaService.refreshToken.delete({ where: { token: refreshToken } }).catch(() => {});
      throw redisError;
    }

    return { accessToken, refreshToken, deviceId, refreshTtlSeconds };
  }

  async rotateRefreshToken(incomingToken: string, meta: DeviceMeta): Promise<IssuedTokens> {
    const record = await this.prismaService.refreshToken.findUnique({
      where: { token: incomingToken },
    });

    if (!record) throw new UnauthorizedException('Invalid refresh token');

    if (record.revokedAt) {
      this.logger.warn(`Token reuse detected for user ${record.userId}`);
      await this.revokeAllForUser(record.userId);
      throw new UnauthorizedException('Token reuse detected. All sessions revoked.');
    }

    if (record.expiresAt < new Date()) throw new UnauthorizedException('Refresh token expired');

    const updated = await this.prismaService.$executeRaw`
    UPDATE "RefreshToken"
    SET "revokedAt" = NOW()
    WHERE token = ${incomingToken}
      AND "revokedAt" IS NULL
  `;

    if (updated === 0) {
      this.logger.warn(`Concurrent token reuse for user ${record.userId}`);
      await this.revokeAllForUser(record.userId);
      throw new UnauthorizedException('Token reuse detected. All sessions revoked.');
    }

    await this.redisService.deleteRefreshToken(record.userId, record.deviceId);
    return this.issueTokens(record.userId, meta);
  }

  // ─── Revoke single token ─────────────────────────────────────────────────────
  async revokeToken(refreshToken: string): Promise<void> {
    const result = await this.prismaService.$queryRaw<{ userId: string; deviceId: string }[]>`
      UPDATE "RefreshToken"
      SET "revokedAt" = NOW()
      WHERE token = ${refreshToken}
        AND "revokedAt" IS NULL
      RETURNING "userId", "deviceId"
    `;

    if (result.length === 0) return;

    const { userId, deviceId } = result[0];
    await this.redisService.deleteRefreshToken(userId, deviceId);
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prismaService.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.redisService
      .deleteAllRefreshTokens(userId)
      .catch((err) => this.logger.warn('Redis cleanup failed during revokeAll', err));
  }

  // ─── Blacklist access token (on logout) ─────────────────────────────────────
  async blacklistAccessToken(jti: string, exp: number): Promise<void> {
    const remainingTtl = exp - Math.floor(Date.now() / 1000);
    if (remainingTtl > 0) {
      await this.redisService.blacklistToken(jti, remainingTtl);
    }
  }

  async getActiveDevices(userId: string) {
    return this.prismaService.refreshToken.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, deviceId: true, deviceName: true, ipAddress: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Helpers
  private parseDurationToSeconds(duration: string): number {
    const match = duration.match(/^(\d+)([smhdw])$/);
    if (!match) {
      this.logger.warn(`Invalid duration format: "${duration}", falling back to 30d`);
      return 2592000;
    } // 30d default
    const value = parseInt(match[1], 10);
    const map: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
    return value * map[match[2]];
  }

  public setRefreshCookie(res: Response, token: string, ttlSeconds: number) {
    return res.cookie('refresh_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict' as const,
      maxAge: ttlSeconds * 1000,
      path: '/',
    });
  }
}
