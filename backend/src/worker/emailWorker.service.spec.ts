import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import type { Job } from 'bullmq';
import { LOG_EVENTS } from '@/common/constants/logEvents';
import type {
  EmailJobData,
  SendPasswordResetEmailData,
} from '@/common/types/queue';
import { EmailService } from '@/infrastructure/email/email.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { UserService } from '@/modules/user/user.service';
import { EmailWorkerService } from './emailWorker.service';

type Processor = (job: Job<EmailJobData>) => Promise<void>;
type FailedListener = (
  job: Job<EmailJobData> | undefined,
  error: Error,
) => void;
type CompletedListener = (job: Job<EmailJobData>) => void;

// 攔截 `new Worker(...)`，不需要 Redis 就能驅動處理函式與事件監聽。
const workerMock = {
  name: '',
  processor: undefined as Processor | undefined,
  failedListener: undefined as FailedListener | undefined,
  completedListener: undefined as CompletedListener | undefined,
  close: jest.fn().mockResolvedValue(undefined),
};
jest.mock('bullmq', () => ({
  ...jest.requireActual<typeof import('bullmq')>('bullmq'),
  Worker: jest.fn((name: string, processor: Processor) => {
    workerMock.name = name;
    workerMock.processor = processor;
    return {
      on: (event: string, listener: FailedListener | CompletedListener) => {
        if (event === 'failed') {
          workerMock.failedListener = listener as FailedListener;
        }
        if (event === 'completed') {
          workerMock.completedListener = listener as CompletedListener;
        }
      },
      close: workerMock.close,
    };
  }),
}));

const token = 'secret-verify-token';
const verifiedAt = new Date('2026-12-01T00:00:00Z');
const verifiedLocalUser: NonNullable<
  Awaited<ReturnType<UserService['getByEmail']>>
> = {
  id: 'user-1',
  email: 'user@example.com',
  displayName: 'Test User',
  authProvider: 'LOCAL',
  emailVerifiedAt: verifiedAt,
  passwordHash: 'fixture-hash',
  googleSub: null,
  createdAt: verifiedAt,
  updatedAt: verifiedAt,
};
const createJob = (
  overrides: Partial<Job<EmailJobData>> = {},
): Job<EmailJobData> =>
  ({
    id: '42',
    queueName: 'email',
    name: 'send-verification-email',
    attemptsStarted: 1,
    data: { userId: 'user-1', email: 'user@example.com', token },
    updateData: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  }) as Job<EmailJobData>;

describe('EmailWorkerService', () => {
  let sendVerifyEmail: jest.Mock;
  let sendPasswordResetEmail: jest.MockedFunction<
    EmailService['sendPasswordResetEmail']
  >;
  let activatePasswordResetToken: jest.MockedFunction<
    ReturnType<RedisService['getClient']>['activatePasswordResetToken']
  >;
  let getByEmail: jest.MockedFunction<UserService['getByEmail']>;
  let multi: {
    hSet: jest.Mock;
    expire: jest.Mock;
    exec: jest.Mock;
  };
  let loggerLog: jest.SpyInstance;
  let loggerError: jest.SpyInstance;
  let service: EmailWorkerService;

  beforeEach(async () => {
    loggerLog = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    sendVerifyEmail = jest.fn().mockResolvedValue(undefined);
    sendPasswordResetEmail = jest.fn().mockResolvedValue(undefined);
    activatePasswordResetToken = jest.fn().mockResolvedValue(true);
    getByEmail = jest.fn().mockResolvedValue(null);
    multi = {
      hSet: jest.fn(),
      expire: jest.fn(),
      exec: jest.fn().mockResolvedValue([]),
    };
    multi.hSet.mockReturnValue(multi);
    multi.expire.mockReturnValue(multi);

    const configValues: Record<string, number | string> = {
      'auth.verifyMailExpireMinute': 30,
      'auth.passwordResetExpireMinute': 17,
      'app.frontendUrl': 'http://app.test',
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailWorkerService,
        {
          provide: RedisService,
          useValue: {
            getClient: () => ({
              multi: () => multi,
              activatePasswordResetToken,
            }),
            createBullMQConnection: () => ({}),
          },
        },
        {
          provide: EmailService,
          useValue: { sendVerifyEmail, sendPasswordResetEmail },
        },
        { provide: UserService, useValue: { getByEmail } },
        {
          provide: ConfigService,
          useValue: { get: (key: string) => configValues[key] },
        },
      ],
    }).compile();

    service = module.get(EmailWorkerService);
    service.onModuleInit();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    workerMock.close.mockClear();
  });

  it('監聽 email queue', () => {
    expect(workerMock.name).toBe('email');
  });

  describe('處理 job', () => {
    it('寄驗證信：token 寫入 Redis 並寄出含驗證連結的信，過程中不記錄 job 資料', async () => {
      // Act
      await workerMock.processor!(createJob());

      // Assert
      expect(multi.hSet).toHaveBeenCalledWith(`verify:email:${token}`, {
        userId: 'user-1',
        email: 'user@example.com',
      });
      expect(multi.expire).toHaveBeenCalledWith(`verify:email:${token}`, 1800);
      expect(sendVerifyEmail).toHaveBeenCalledWith(
        'user@example.com',
        `http://app.test/verifyEmail/${token}`,
      );
      const logged = JSON.stringify([
        loggerLog.mock.calls,
        loggerError.mock.calls,
      ]);
      expect(logged).not.toContain(token);
      expect(logged).not.toContain('user@example.com');
    });

    it('寄重設信：SMTP 失敗後重試沿用同一個 token 與絕對到期時間', async () => {
      // Arrange
      const { email } = verifiedLocalUser;
      const nowMs = Date.parse('2026-12-03T02:00:00Z');
      const clock = jest.spyOn(Date, 'now').mockReturnValue(nowMs);
      const expiresAtMs = nowMs + 17 * 60_000;
      const smtpError = new Error('SMTP timeout');
      getByEmail.mockResolvedValue(verifiedLocalUser);
      sendPasswordResetEmail.mockRejectedValueOnce(smtpError);
      const updateData = jest
        .fn<Promise<void>, [SendPasswordResetEmailData]>()
        .mockResolvedValue(undefined);
      const job = createJob({
        name: 'send-password-reset-email',
        data: { email },
        updateData,
      });

      // Act
      await expect(workerMock.processor!(job)).rejects.toBe(smtpError);
      const [[persistedData]] = updateData.mock.calls;
      clock.mockReturnValue(nowMs + 1000);
      const retryJob = createJob({
        id: job.id,
        name: job.name,
        attemptsStarted: 2,
        data: persistedData,
        updateData,
      });
      await workerMock.processor!(retryJob);

      // Assert
      expect(updateData).toHaveBeenCalledTimes(1);
      expect(persistedData.prepared).toMatchObject({
        token: expect.any(String),
        expiresAtMs,
      });
      expect(activatePasswordResetToken).toHaveBeenCalledTimes(2);
      const [firstActivation, retryActivation] =
        activatePasswordResetToken.mock.calls;
      expect(firstActivation[0]).toMatchObject({ jobId: job.id, expiresAtMs });
      expect(retryActivation).toEqual(firstActivation);
      const resetUrl = `http://app.test/resetPassword/${persistedData.prepared?.token}`;
      expect(sendPasswordResetEmail.mock.calls).toEqual([
        [email, resetUrl],
        [email, resetUrl],
      ]);
      expect(sendVerifyEmail).not.toHaveBeenCalled();
    });

    it('寄重設信：Lua 回傳 false 時跳過寄信', async () => {
      // Arrange
      const { email } = verifiedLocalUser;
      getByEmail.mockResolvedValue(verifiedLocalUser);
      activatePasswordResetToken.mockResolvedValue(false);
      const job = createJob({
        name: 'send-password-reset-email',
        data: { email },
      });

      // Act
      await workerMock.processor!(job);

      // Assert
      expect(activatePasswordResetToken).toHaveBeenCalledTimes(1);
      expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('找不到帳號時結束重設工作，略過寫入 Redis 和寄信', async () => {
      // Arrange
      const email = 'unknown@example.com';
      const job = createJob({
        name: 'send-password-reset-email',
        data: { email },
      });

      // Act
      await workerMock.processor!(job);

      // Assert
      expect(getByEmail).toHaveBeenCalledWith(email);
      expect(job.updateData).not.toHaveBeenCalled();
      expect(activatePasswordResetToken).not.toHaveBeenCalled();
      expect(sendPasswordResetEmail).not.toHaveBeenCalled();
    });

    it('其他 job name 不處理', async () => {
      // Act
      await workerMock.processor!(createJob({ name: 'unknown-job' }));

      // Assert
      expect(sendVerifyEmail).not.toHaveBeenCalled();
    });
  });

  describe('事件 log', () => {
    it('completed 記錄 queue.job.completed，帶 queue、jobId，不含 job 資料', () => {
      // Act
      workerMock.completedListener!(createJob());

      // Assert
      expect(loggerLog).toHaveBeenCalledWith(
        expect.objectContaining({
          event: LOG_EVENTS.queueJobCompleted,
          queue: 'email',
          jobName: 'send-verification-email',
          jobId: '42',
          attempt: 1,
        }),
        'job 完成',
      );
      expect(JSON.stringify(loggerLog.mock.calls)).not.toContain(token);
    });

    it('failed 記錄 queue.job.failed，帶 err 與 queue、jobId', () => {
      // Arrange
      const error = new Error('SMTP timeout');

      // Act
      workerMock.failedListener!(createJob({ attemptsStarted: 2 }), error);

      // Assert
      expect(loggerError).toHaveBeenCalledWith(
        expect.objectContaining({
          event: LOG_EVENTS.queueJobFailed,
          err: error,
          queue: 'email',
          jobId: '42',
          attempt: 2,
        }),
        'job 失敗',
      );
    });

    it('拿不到 job 時不記錄', () => {
      // Act
      workerMock.failedListener!(undefined, new Error('boom'));

      // Assert
      expect(loggerError).not.toHaveBeenCalled();
    });
  });

  it('關閉時關閉 Worker', async () => {
    // Act
    await service.onModuleDestroy();

    // Assert
    expect(workerMock.close).toHaveBeenCalledTimes(1);
  });
});
