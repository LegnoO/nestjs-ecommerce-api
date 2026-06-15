import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { RedisService } from '../../../providers/redis/redis.service';
import { PrismaService } from '../../../providers/prisma/prisma.service';
import { TokenPayload } from '../types/auth-request.type';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: TokenPayload) {
    if (await this.redis.isBlacklisted(payload.jti)) throw new UnauthorizedException('Token has been revoked');

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        name: true,
        avatarUrl: true,
        role: true,
        isEmailVerified: true,
        provider: true,
      },
    });

    if (!user) throw new UnauthorizedException('User not found');

    return { ...user, jti: payload.jti, exp: payload.exp };
  }
}
