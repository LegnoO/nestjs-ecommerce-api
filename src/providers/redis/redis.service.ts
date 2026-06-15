import { AUTH_TTL } from '@/src/common/constants/auth.constant';
import { Injectable, InternalServerErrorException, OnModuleDestroy, OnModuleInit, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private redis!: Redis;

  constructor(private configService: ConfigService) {}

  onModuleInit() {
    this.redis = new Redis(this.configService.getOrThrow<string>('REDIS_URL'), {
      retryStrategy: (times) => Math.min(times * 100, 3000),
    });

    this.redis.on('connect', () => this.logger.log('Redis connected'));
    this.redis.on('error', (err) => this.logger.error('Redis error', err));
  }

  async onModuleDestroy() {
    await this.redis.quit();
  }

  // ─── Execute Helper ──────────────────────────────────────
  private async execute<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      this.logger.error('Redis operation failed', err);
      throw new InternalServerErrorException('Cache service unavailable');
    }
  }

  // ─── Generic ────────────────────────────────────────────
  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    await this.execute(() => (ttlSeconds ? this.redis.setex(key, ttlSeconds, value) : this.redis.set(key, value)));
  }

  async get(key: string): Promise<string | null> {
    return this.execute(() => this.redis.get(key));
  }

  async del(key: string): Promise<void> {
    await this.execute(() => this.redis.del(key));
  }

  async exists(key: string): Promise<boolean> {
    return this.execute(async () => {
      const result = await this.redis.exists(key);
      return result === 1;
    });
  }

  async ttl(key: string): Promise<number> {
    return this.execute(() => this.redis.ttl(key));
  }

  // ─── Refresh Token ───────────────────────────────────────
  refreshKey(userId: string, deviceId: string) {
    return `auth:refresh:${userId}:${deviceId}`;
  }

  async setRefreshToken(userId: string, deviceId: string, token: string, ttlSeconds: number): Promise<void> {
    await this.set(this.refreshKey(userId, deviceId), token, ttlSeconds);
  }

  async getRefreshToken(userId: string, deviceId: string): Promise<string | null> {
    return this.get(this.refreshKey(userId, deviceId));
  }

  async deleteRefreshToken(userId: string, deviceId: string): Promise<void> {
    await this.del(this.refreshKey(userId, deviceId));
  }

  async deleteAllRefreshTokens(userId: string): Promise<void> {
    const pattern = `auth:refresh:${userId}:*`;
    let cursor = '0';

    while (true) {
      const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);

      if (keys.length > 0) await this.redis.del(...keys);

      if (nextCursor === '0') break;

      cursor = nextCursor;
    }
  }

  async setVerifyToken(token: string, userId: string): Promise<void> {
    await this.set(`auth:verify:${token}`, userId, AUTH_TTL.VERIFY_EMAIL);
  }

  async consumeResetToken(token: string): Promise<string | null> {
    return this.execute(() => this.redis.getdel(`auth:reset:${token}`));
  }

  async consumeVerifyToken(token: string): Promise<string | null> {
    return this.execute(() => this.redis.getdel(`auth:verify:${token}`));
  }

  async deleteVerifyToken(token: string): Promise<void> {
    await this.del(`auth:verify:${token}`);
  }

  // ─── Password Reset ──────────────────────────────────────
  async setResetToken(token: string, userId: string): Promise<void> {
    await this.set(`auth:reset:${token}`, userId, AUTH_TTL.RESET_PASSWORD);
  }

  async getResetToken(token: string): Promise<string | null> {
    return this.get(`auth:reset:${token}`);
  }

  async deleteResetToken(token: string): Promise<void> {
    await this.del(`auth:reset:${token}`);
  }

  // ─── JWT Blacklist ───────────────────────────────────────
  async blacklistToken(jti: string, ttlSeconds: number): Promise<void> {
    await this.set(`auth:blacklist:${jti}`, '1', ttlSeconds);
  }

  async isBlacklisted(jti: string): Promise<boolean> {
    return this.exists(`auth:blacklist:${jti}`);
  }
}
