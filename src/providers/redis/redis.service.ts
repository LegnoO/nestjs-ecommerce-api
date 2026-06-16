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

  private refreshIndexKey(userId: string): string {
    return `auth:refresh-idx:${userId}`;
  }

  async consumeVerifyTokenWithTtl(token: string): Promise<{ userId: string; remainingTtl: number } | null> {
    const key = `auth:verify:${token}`;

    return this.execute(async () => {
      const pipeline = this.redis.pipeline();
      pipeline.ttl(key);
      pipeline.getdel(key);
      const results = await pipeline.exec();

      const ttl = results?.[0]?.[1] as number;
      const userId = results?.[1]?.[1] as string | null;

      if (!userId) return null;
      return { userId, remainingTtl: Math.max(1, ttl) };
    });
  }

  async setRefreshToken(userId: string, deviceId: string, token: string, ttlSeconds: number): Promise<void> {
    const key = this.refreshKey(userId, deviceId);
    const indexKey = this.refreshIndexKey(userId);

    await this.execute(async () => {
      const pipeline = this.redis.pipeline();

      pipeline.setex(key, ttlSeconds, token);

      pipeline.sadd(indexKey, deviceId);

      pipeline.expire(indexKey, ttlSeconds + 86400);
      await pipeline.exec();
    });
  }

  async getRefreshToken(userId: string, deviceId: string): Promise<string | null> {
    return this.get(this.refreshKey(userId, deviceId));
  }

  async deleteRefreshToken(userId: string, deviceId: string): Promise<void> {
    const key = this.refreshKey(userId, deviceId);
    const indexKey = this.refreshIndexKey(userId);

    await this.execute(async () => {
      const pipeline = this.redis.pipeline();
      pipeline.del(key);
      pipeline.srem(indexKey, deviceId);
      await pipeline.exec();
    });
  }

  async deleteAllRefreshTokens(userId: string): Promise<void> {
    const indexKey = this.refreshIndexKey(userId);

    await this.execute(async () => {
      const deviceIds = await this.redis.smembers(indexKey);

      if (deviceIds.length === 0) return;

      const tokenKeys = deviceIds.map((deviceId) => this.refreshKey(userId, deviceId));

      const pipeline = this.redis.pipeline();

      tokenKeys.forEach((key) => pipeline.del(key));

      pipeline.del(indexKey);
      await pipeline.exec();
    });
  }
  async setVerifyToken(token: string, userId: string, ttl?: number): Promise<void> {
    await this.set(`auth:verify:${token}`, userId, ttl || AUTH_TTL.VERIFY_EMAIL);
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
