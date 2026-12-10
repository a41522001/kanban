import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type {
  AuthRateLimitedData,
  EmailVerificationRequiredData,
  LoginRequest,
  ResendVerificationEmailResult,
  SignupRequest,
  SignupResult,
} from '@kanban/contracts/auth';
import { ApiCode } from '@kanban/contracts/api';
import { AppException } from '@/common/exceptions/app.exception';
import { decodePassword, saltPassword } from '@/common/utils';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { SessionService } from '@/modules/session/session.service';
import { UserService } from '@/modules/user/user.service';
import { SocketService } from '@/modules/socket/socket.service';
import { QueueService } from '@/infrastructure/queue/queue.service';
import { createHash, randomBytes } from 'node:crypto';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { redisKeys } from '@/infrastructure/redis/redis.keys';
import { LOG_EVENTS } from '@/common/constants/logEvents';
import { RateLimitService } from '@/infrastructure/redis/rateLimit.service';
import { z } from 'zod';
import { RedisLockService } from '@/infrastructure/redis/redisLock.service';
const resetTokenOwnerSchema = z.object({
  userId: z.string().uuid(),
});
const ACCOUNT_LOCK_TTL_MS = 10_000;
const ACCOUNT_LOCK_WAIT_MS = 2_000;
const ACCOUNT_LOCK_RETRY_INTERVAL_MS = 50;
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly rateLimitEmailVerifySeconds: number;
  // 要在開發環境測試送信時記得改成false
  private readonly devAutoVerifyEmail: boolean = true;
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly sessionService: SessionService,
    private readonly userService: UserService,
    private readonly socketService: SocketService,
    private readonly queueService: QueueService,
    private readonly redisService: RedisService,
    private readonly redisLockService: RedisLockService,
    private readonly rateLimitService: RateLimitService,
  ) {
    this.rateLimitEmailVerifySeconds = this.configService.get(
      'auth.rateLimitVerifyEmailSeconds',
      { infer: true },
    );
  }

  /** 註冊 */
  async signup(dto: SignupRequest, ip: string): Promise<SignupResult | false> {
    const { allowed, retryAfterSeconds } =
      await this.rateLimitService.hitSignup(ip);
    if (!allowed) {
      this.logger.warn(
        { event: LOG_EVENTS.authSignupRateLimited, ip, retryAfterSeconds },
        '註冊嘗試次數過多',
      );
      const data: AuthRateLimitedData = { retryAfterSeconds };
      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiCode.SignupRateLimited,
        message: '嘗試次數過多，請稍後再試',
        data,
      });
    }

    const nodeEnv = this.configService.get('app.nodeEnv', { infer: true });
    const { email, password, name } = dto;
    const user = await this.userService.getByEmail(email);
    if (user) {
      return false;
    }
    const passwordHash = await saltPassword(password, this.configService);
    const newUser = await this.userService.createUser({
      email,
      passwordHash,
      displayName: name,
    });
    const payload = {
      userId: newUser.id,
      email: email,
      token: randomBytes(32).toString('base64url'),
    };

    // TODO: 開發環境先跳過信箱驗證並直接更改user為已驗證
    if (nodeEnv === 'development' && this.devAutoVerifyEmail) {
      await this.userService.updateUserToVerifiedAccount(newUser.id);
      return {
        accountCreated: true,
        emailQueued: true,
        retryAfterSeconds: 0,
      };
    }

    const key = redisKeys.rateLimitEmailVerify(email);
    const redisClient = this.redisService.getClient();
    try {
      // 首次寄信先設定 Redis 冷卻，避免註冊後立刻重寄。
      await redisClient.set(key, '1', {
        EX: this.rateLimitEmailVerifySeconds,
      });
      // BullMQ 入列完成只代表工作已被接受，寄信由 Worker 執行。
      await this.queueService.addVerificationEmailQueue(payload);
      return {
        accountCreated: true,
        emailQueued: true,
        retryAfterSeconds: this.rateLimitEmailVerifySeconds,
      };
    } catch (error) {
      // 接住後不再丟出（回傳 emailQueued: false），所以由這裡記錄。
      this.logger.error(
        {
          event: LOG_EVENTS.authSignupEmailEnqueueFailed,
          err: error,
          userId: newUser.id,
        },
        '帳號已建立，但驗證信無法入列',
      );
      // 帳號已寫入 DB，前端應提供重寄，而不是要求重新註冊。
      return {
        accountCreated: true,
        emailQueued: false,
        retryAfterSeconds: await this.getRemainingCooldown(email),
      };
    }
  }

  /** 登入 */
  async login(dto: LoginRequest, ip: string): Promise<string | null> {
    const { email, password } = dto;
    const { allowed, retryAfterSeconds } = await this.rateLimitService.hitLogin(
      email,
      ip,
    );
    if (!allowed) {
      this.logger.warn(
        { event: LOG_EVENTS.authLoginRateLimited, ip, retryAfterSeconds },
        '登入嘗試次數過多',
      );
      const data: AuthRateLimitedData = { retryAfterSeconds };
      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiCode.LoginRateLimited,
        message: '嘗試次數過多，請稍後再試',
        data,
      });
    }
    const user = await this.userService.getByEmail(email);
    if (!user) {
      return null;
    }
    if (user.authProvider !== 'LOCAL' || user.passwordHash === null) {
      return null;
    }

    const verifiedPasswordHash = user.passwordHash;
    if (!(await decodePassword(password, verifiedPasswordHash))) {
      return null;
    }

    await this.rateLimitService.refundLogin(email, ip);
    return this.withAccountLock(user.id, async () => {
      const currentUser = await this.userService.getById(user.id);
      if (
        currentUser === null ||
        currentUser.authProvider !== 'LOCAL' ||
        currentUser.passwordHash !== verifiedPasswordHash
      ) {
        return null;
      }

      if (currentUser.emailVerifiedAt === null) {
        const data: EmailVerificationRequiredData = { email: user.email };
        throw new AppException({
          code: ApiCode.EmailVerificationRequired,
          message: '請先驗證信箱',
          status: HttpStatus.FORBIDDEN,
          data,
        });
      }
      return await this.sessionService.saveCurrentSession(currentUser.id);
    });
  }

  /** 登出 */
  async logout(sessionId: string): Promise<void> {
    const familyId = await this.sessionService.revokeSession(sessionId);
    if (familyId !== null) {
      this.socketService.disconnectFamily(familyId);
    }
  }
  /** 驗證信箱 */
  async verifyEmail(token: string) {
    const redisClient = this.redisService.getClient();
    const redisKey = redisKeys.verifyEmail(token);
    const data = await redisClient.hGetAll(redisKey);
    if (!data.userId || !data.email) {
      return false;
    }
    // Redis / DB 故障向外拋出，交給既有 filter 回傳 500。
    const user = await this.userService.getByEmail(data.email);
    if (
      user === null ||
      user.id !== data.userId ||
      user.authProvider !== 'LOCAL'
    ) {
      return false;
    }
    if (user.emailVerifiedAt === null) {
      await this.userService.updateUserToVerifiedAccount(data.userId);
    }
    // DB 更新成功後才刪 Redis token；其他仍有效的舊信不會重寫驗證時間。
    await redisClient.del(redisKey);
    return true;
  }

  /** 重寄驗證信 */
  async resendVerificationEmail(
    email: string,
  ): Promise<ResendVerificationEmailResult> {
    const key = redisKeys.rateLimitEmailVerify(email);
    const redisClient = this.redisService.getClient();
    // NX + EX 在 Redis 內一次完成檢查與設定，避免同時請求重複入列。
    // 所有 Email 都套用冷卻，公開 API 使用一致的受理與倒數行為。
    const acquired = await redisClient.set(key, '1', {
      NX: true,
      EX: this.rateLimitEmailVerifySeconds,
    });

    if (acquired === null) {
      throw new AppException({
        code: ApiCode.EmailVerificationCooldown,
        message: '冷卻中，請稍後再試',
        status: HttpStatus.TOO_MANY_REQUESTS,
        data: { retryAfterSeconds: Math.max(0, await redisClient.ttl(key)) },
      });
    }

    const user = await this.userService.getByEmail(email);
    if (user?.authProvider === 'LOCAL' && user.emailVerifiedAt === null) {
      try {
        // 只有尚未驗證的 LOCAL 帳號才建立 BullMQ 寄信工作。
        await this.queueService.addVerificationEmailQueue({
          userId: user.id,
          email,
          token: randomBytes(32).toString('base64url'),
        });
      } catch (error) {
        // 丟出 503，由全域 HttpExceptionFilter 統一記錄（含 cause）。
        throw new AppException({
          code: ApiCode.VerificationEmailQueueFailed,
          message: '暫時無法安排寄送驗證信，請稍後重試',
          status: HttpStatus.SERVICE_UNAVAILABLE,
          data: { retryAfterSeconds: await this.getRemainingCooldown(email) },
          cause: error,
          event: LOG_EVENTS.authResendEmailEnqueueFailed,
        });
      }
    }
    return { retryAfterSeconds: this.rateLimitEmailVerifySeconds };
  }

  /** 忘記密碼 */
  async forgetPassword(email: string, ip: string) {
    const result = await this.rateLimitService.hitForgetPassword(email, ip);
    if (result.status === 'ipLimited') {
      const data: AuthRateLimitedData = {
        retryAfterSeconds: result.retryAfterSeconds,
      };

      throw new AppException({
        status: HttpStatus.TOO_MANY_REQUESTS,
        code: ApiCode.RequestError,
        message: '嘗試次數過多，請稍後再試',
        data,
      });
    }

    if (result.status === 'emailCooldown') {
      return;
    }
    await this.queueService.addPasswordResetEmailQueue({ email });
  }

  /** 重設密碼 */
  async resetPassword(rawToken: string, password: string): Promise<boolean> {
    const candidate = await this.findResetTokenCandidate(rawToken);
    if (candidate === null) {
      return false;
    }
    const { userId, tokenHash } = candidate;
    const newPasswordHash = await saltPassword(password, this.configService);
    const recipientEmail = await this.withAccountLock<string | null>(
      userId,
      async () => {
        // 拿到鎖後才執行
        const user = await this.userService.getById(userId);

        if (
          user === null ||
          user.authProvider !== 'LOCAL' ||
          user.emailVerifiedAt === null ||
          user.passwordHash === null
        ) {
          return null;
        }

        const passwordFingerprint = createHash('sha256')
          .update(user.passwordHash)
          .digest('hex');

        const valid = await this.redisService
          .getClient()
          .validatePasswordResetToken({
            tokenKey: redisKeys.resetPassword(tokenHash),
            latestKey: redisKeys.resetPasswordLatest(userId),
            userId,
            tokenHash,
            passwordFingerprint,
          });

        if (!valid) {
          return null;
        }

        // 先完成撤銷，才送出密碼更新。
        await this.sessionService.revokeAllForUser(userId);
        await this.socketService.disconnectUser(userId);

        const updated = await this.userService.updatePasswordIfUnchanged(
          userId,
          user.passwordHash,
          newPasswordHash,
        );
        return updated ? user.email : null;
      },
    );

    if (recipientEmail === null) {
      return false;
    }

    try {
      await this.redisService
        .getClient()
        .del(redisKeys.resetPassword(tokenHash));
    } catch {
      this.logger.warn(
        { event: LOG_EVENTS.authResetPasswordTokenCleanupFailed, userId },
        '密碼已更新，但重設 token 清理失敗',
      );
    }

    try {
      await this.queueService.addPasswordChangedEmailQueue({
        email: recipientEmail,
      });
    } catch {
      this.logger.warn(
        { event: LOG_EVENTS.authPasswordChangedEmailEnqueueFailed, userId },
        '密碼已更新，但變更通知入列失敗',
      );
    }
    return true;
  }

  private async getRemainingCooldown(email: string): Promise<number> {
    try {
      const ttl = await this.redisService
        .getClient()
        .ttl(redisKeys.rateLimitEmailVerify(email));
      return Math.max(0, ttl);
    } catch {
      // 入列失敗時 Redis 也可能故障，仍要讓前端知道帳號已建立。
      return this.rateLimitEmailVerifySeconds;
    }
  }

  private async findResetTokenCandidate(
    rawToken: string,
  ): Promise<{ userId: string; tokenHash: string } | null> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');

    const redis = this.redisService.getClient();
    const raw = await redis.get(redisKeys.resetPassword(tokenHash));

    if (raw === null) {
      return null;
    }

    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }

    const owner = resetTokenOwnerSchema.safeParse(data);
    if (!owner.success) {
      return null;
    }

    return { userId: owner.data.userId, tokenHash };
  }

  private async withAccountLock<T>(
    userId: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const outcome = await this.redisLockService.withLock(
      redisKeys.authAccountLock(userId),
      ACCOUNT_LOCK_TTL_MS,
      work,
      {
        waitMs: ACCOUNT_LOCK_WAIT_MS,
        retryIntervalMs: ACCOUNT_LOCK_RETRY_INTERVAL_MS,
      },
    );

    if (!outcome.acquired) {
      throw new AppException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ApiCode.RequestError,
        message: '帳號處理中，請稍後再試',
      });
    }

    return outcome.result;
  }
}
