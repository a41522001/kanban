import { Injectable } from '@nestjs/common';
import { RedisService } from './redis.service';
import { AppConfig } from '@/config';
import { ConfigService } from '@nestjs/config';
import { redisKeys } from './redis.keys';
export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };
export type ForgetPasswordRateLimitResult =
  | { status: 'allowed' | 'emailCooldown' }
  | { status: 'ipLimited'; retryAfterSeconds: number };
@Injectable()
export class RateLimitService {
  constructor(
    private readonly redisService: RedisService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}
  async hitLogin(email: string, ip: string): Promise<RateLimitResult> {
    const client = this.redisService.getClient();
    const rateLimitConfig = this.configService.getOrThrow('auth.rateLimit', {
      infer: true,
    });
    const payload = {
      emailIpKey: redisKeys.rateLimitLoginEmailIp(email, ip),
      emailIpLimit: rateLimitConfig.loginEmailIp.max,
      emailIpWindowSeconds: rateLimitConfig.loginEmailIp.windowSeconds,
      ipKey: redisKeys.rateLimitLoginIp(ip),
      ipLimit: rateLimitConfig.loginIp.max,
      ipWindowSeconds: rateLimitConfig.loginIp.windowSeconds,
      emailKey: redisKeys.rateLimitLoginEmail(email),
      emailLimit: rateLimitConfig.loginEmail.max,
      emailWindowSeconds: rateLimitConfig.loginEmail.windowSeconds,
    };
    const result = await client.rateLimitLogin(payload);
    return {
      allowed: result.allowed,
      retryAfterSeconds: Math.ceil(result.retryAfterMs / 1000),
    };
  }

  async hitSignup(ip: string): Promise<RateLimitResult> {
    const client = this.redisService.getClient();
    const rateLimitConfig = this.configService.getOrThrow('auth.rateLimit', {
      infer: true,
    });
    const payload = {
      ipKey: redisKeys.rateLimitSignupIp(ip),
      ipLimit: rateLimitConfig.signupIp.max,
      ipWindowSeconds: rateLimitConfig.signupIp.windowSeconds,
    };
    const result = await client.rateLimitSignup(payload);
    return {
      allowed: result.allowed,
      retryAfterSeconds: Math.ceil(result.retryAfterMs / 1000),
    };
  }

  async hitForgetPassword(
    email: string,
    ip: string,
  ): Promise<ForgetPasswordRateLimitResult> {
    const client = this.redisService.getClient();
    const rateLimitConfig = this.configService.getOrThrow('auth.rateLimit', {
      infer: true,
    });
    const payload = {
      ipKey: redisKeys.rateLimitForgetPasswordIp(ip),
      ipLimit: rateLimitConfig.forgetPasswordIp.max,
      ipWindowSeconds: rateLimitConfig.forgetPasswordIp.windowSeconds,
      emailKey: redisKeys.rateLimitForgetPasswordEmail(email),
      emailLimit: rateLimitConfig.forgetPasswordEmail.max,
      emailWindowSeconds: rateLimitConfig.forgetPasswordEmail.windowSeconds,
    };
    const { status, retryAfterMs } =
      await client.rateLimitForgetPassword(payload);
    if (status === 'ipLimited') {
      return {
        status,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    return { status };
  }

  async hitGoogleOAuthStart(ip: string): Promise<RateLimitResult> {
    const client = this.redisService.getClient();

    const result = await client.rateLimitSignup({
      ipKey: redisKeys.rateLimitGoogleOAuthIp(ip),
      ipLimit: 20,
      ipWindowSeconds: 10 * 60,
    });

    return {
      allowed: result.allowed,
      retryAfterSeconds: Math.ceil(result.retryAfterMs / 1000),
    };
  }

  async refundLogin(email: string, ip: string): Promise<void> {
    const client = this.redisService.getClient();
    const payload = {
      emailIpKey: redisKeys.rateLimitLoginEmailIp(email, ip),
      ipKey: redisKeys.rateLimitLoginIp(ip),
      emailKey: redisKeys.rateLimitLoginEmail(email),
    };
    await client.rateLimitLoginRefund(payload);
  }
}
