import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import type {
  EmailJobData,
  SendPasswordResetEmailData,
  SendVerificationEmailData,
} from '@/common/types/queue';
import { Job, Worker } from 'bullmq';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { EmailService } from '@/infrastructure/email/email.service';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { redisKeys } from '@/infrastructure/redis/redis.keys';
import { jobLogFields } from './jobLogFields';
import { LOG_EVENTS } from '@/common/constants/logEvents';
import { createHash, randomUUID } from 'node:crypto';
import { UserService } from '@/modules/user/user.service';
import type { ActivatePasswordResetTokenInput } from '@/infrastructure/redis/scripts/passwordReset.script';
@Injectable()
export class EmailWorkerService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly redisService: RedisService,
    private readonly emailService: EmailService,
    private readonly userService: UserService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}
  private readonly logger = new Logger(EmailWorkerService.name);
  private emailWorker!: Worker<EmailJobData>;
  onModuleInit() {
    this.emailWorker = new Worker<EmailJobData>(
      'email',
      async (job) => {
        switch (job.name) {
          case 'send-verification-email':
            await this.handleSendVerificationEmail(
              job.data as SendVerificationEmailData,
            );
            break;
          case 'send-password-reset-email':
            await this.handleSendPasswordResetEmail(
              job as Job<SendPasswordResetEmailData>,
            );
            break;
          case 'send-password-changed-email':
            await this.emailService.sendPasswordChangedEmail(job.data.email);
            break;
        }
      },
      {
        connection: this.redisService.createBullMQConnection(),
      },
    );

    this.emailWorker.on('completed', (job) => {
      this.logger.log(
        { event: LOG_EVENTS.queueJobCompleted, ...jobLogFields(job) },
        'job 完成',
      );
    });

    this.emailWorker.on('failed', (job, error) => {
      if (job === undefined) {
        return;
      }
      this.logger.error(
        { event: LOG_EVENTS.queueJobFailed, err: error, ...jobLogFields(job) },
        'job 失敗',
      );
    });
  }

  async onModuleDestroy() {
    await this.emailWorker?.close();
  }

  async handleSendVerificationEmail(data: SendVerificationEmailData) {
    const { userId, email, token } = data;
    const redisClient = this.redisService.getClient();
    const redisKey = redisKeys.verifyEmail(token);
    const expireSeconds =
      this.configService.get('auth.verifyMailExpireMinute', {
        infer: true,
      }) * 60;
    const host = this.configService.get('app.frontendUrl', { infer: true });
    const url = `${host}/verifyEmail/${token}`;
    await redisClient
      .multi()
      .hSet(redisKey, {
        userId,
        email,
      })
      .expire(redisKey, expireSeconds)
      .exec();
    await this.emailService.sendVerifyEmail(email, url);
  }

  async handleSendPasswordResetEmail(job: Job<SendPasswordResetEmailData>) {
    const { email } = job.data;

    const user = await this.userService.getByEmail(email);
    if (
      user === null ||
      user.authProvider !== 'LOCAL' ||
      user.emailVerifiedAt === null ||
      user.passwordHash === null
    ) {
      return;
    }
    if (job.id === undefined) {
      throw new Error('Password reset job is missing its ID');
    }
    const passwordFingerprint = this.sha256(user.passwordHash);
    let prepared = job.data.prepared;
    if (prepared === undefined) {
      const expireMinutes = this.configService.get(
        'auth.passwordResetExpireMinute',
        { infer: true },
      );

      prepared = {
        token: randomUUID(),
        expiresAtMs: Date.now() + expireMinutes * 60_000,
        userId: user.id,
        passwordFingerprint,
      };

      // 先寫回 BullMQ。下一次 attempt 會從 job.data 讀到同一組值。
      await job.updateData({ ...job.data, prepared });
    }

    // 已重複的queue
    if (
      prepared.expiresAtMs <= Date.now() ||
      prepared.userId !== user.id ||
      prepared.passwordFingerprint !== passwordFingerprint
    ) {
      return;
    }

    const activated = await this.activatePasswordResetToken({
      jobId: job.id,
      tokenHash: this.sha256(prepared.token),
      userId: prepared.userId,
      passwordFingerprint: prepared.passwordFingerprint,
      expiresAtMs: prepared.expiresAtMs,
    });

    if (!activated || prepared.expiresAtMs <= Date.now()) {
      return;
    }

    const host = this.configService.get('app.frontendUrl', { infer: true });
    const url = `${host}/resetPassword/${prepared.token}`;
    await this.emailService.sendPasswordResetEmail(email, url);
  }

  private activatePasswordResetToken(
    input: Omit<ActivatePasswordResetTokenInput, 'tokenKey' | 'latestKey'>,
  ): Promise<boolean> {
    return this.redisService.getClient().activatePasswordResetToken({
      ...input,
      tokenKey: redisKeys.resetPassword(input.tokenHash),
      latestKey: redisKeys.resetPasswordLatest(input.userId),
    });
  }

  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
