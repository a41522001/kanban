import { Test, TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { WorkerModule } from '../src/worker/worker.module';
import { EmailService } from '../src/infrastructure/email/email.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RateLimitService } from '../src/infrastructure/redis/rateLimit.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { SessionService } from '../src/modules/session/session.service';
import { UserService } from '../src/modules/user/user.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import type { EmailJobData } from '../src/common/types/queue';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { SignupRequest, SignupResult } from '@kanban/contracts/auth';

describe('Auth + Queue + Worker (e2e)', () => {
  jest.setTimeout(30000);
  let app: INestApplication<App>;
  let worker: TestingModule;
  let redis: RedisService;
  let prisma: PrismaService;
  let cooldownSeconds: number;
  let emailQueue: Queue<EmailJobData>;
  const emails = new Map<string, string[]>();
  // 真的跑 BullMQ Worker，在 SMTP 邊界攔下信件，測試不寄出真實 Email。
  const emailService = {
    sendVerifyEmail: jest.fn((email: string, url: string) => {
      emails.set(email, [...(emails.get(email) ?? []), url]);
      return Promise.resolve();
    }),
    sendPasswordResetEmail: jest
      .fn<Promise<void>, [email: string, url: string]>()
      .mockResolvedValue(undefined),
    sendPasswordChangedEmail: jest
      .fn<Promise<void>, [email: string]>()
      .mockResolvedValue(undefined),
  };
  const newAccount = (): SignupRequest => ({
    email: 'auth-' + randomUUID() + '@example.com',
    password: 'testtest',
    name: 'Auth test',
  });
  const waitForEmail = async <T>(read: () => T | undefined): Promise<T> => {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const received = read();
      if (received !== undefined) return received;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Worker 未在期限內寄出信件');
  };
  const waitForToken = async (email: string, index = 0): Promise<string> => {
    const url = await waitForEmail(() => emails.get(email)?.[index]);
    return new URL(url).pathname.split('/').at(-1)!;
  };
  const waitForPasswordResetUrl = (email: string, index = 0): Promise<string> =>
    waitForEmail(
      () =>
        emailService.sendPasswordResetEmail.mock.calls.filter(
          ([recipient]) => recipient === email,
        )[index]?.[1],
    );
  const waitForPasswordChangedEmail = (email: string): Promise<[string]> =>
    waitForEmail(() =>
      emailService.sendPasswordChangedEmail.mock.calls.find(
        ([recipient]) => recipient === email,
      ),
    );
  const createVerifiedAccount = async (): Promise<SignupRequest> => {
    const user = newAccount();
    const http = request(app.getHttpServer());
    await http.post('/auth/signup').send(user).expect(201);
    const verificationToken = await waitForToken(user.email);
    await http.patch(`/auth/verify/${verificationToken}`).expect(200);
    return user;
  };
  const preparePasswordReset = async () => {
    const user = await createVerifiedAccount();
    const http = request(app.getHttpServer());
    await http
      .post('/auth/forgot-password')
      .send({ email: user.email })
      .expect(202);
    const resetUrl = await waitForPasswordResetUrl(user.email);
    const token = new URL(resetUrl).pathname.slice('/resetPassword/'.length);
    return { user, token };
  };
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((settle) => {
      resolve = settle;
    });
    return { promise, resolve };
  };
  const cookiePrefix = 'sessionId=';
  const sessionCookieFrom = (header: string | string[] | undefined) => {
    const cookies = Array.isArray(header) ? header : header ? [header] : [];
    const session = cookies.find((cookie) => cookie.startsWith(cookiePrefix));
    if (!session) throw new Error('回應缺少 sessionId Cookie');
    return session.split(';')[0];
  };
  const sessionHash = (cookie: string) =>
    createHash('sha256')
      .update(cookie.slice(cookiePrefix.length))
      .digest('hex');

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue(emailService)
      .compile();
    app = module.createNestApplication();
    // Listen once so concurrent supertest requests share the server; otherwise the first
    // request to finish closes it and resets the others.
    await app.listen(0, '127.0.0.1');
    redis = app.get(RedisService);
    prisma = app.get(PrismaService);
    emailQueue = new Queue<EmailJobData>('email', {
      connection: redis.createBullMQConnection(),
    });
    cooldownSeconds = app
      .get(ConfigService)
      .getOrThrow<number>('RATE_LIMIT_VERIFY_EMAIL_SECONDS');
    worker = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(EmailService)
      .useValue(emailService)
      .compile();
    await worker.init();
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await worker?.close();
    await emailQueue?.close();
    await app?.close();
  });

  describe('忘記密碼申請與 Worker 驗收', () => {
    const resetIpKey = redisKeys.rateLimitForgetPasswordIp('127.0.0.1');
    const sha256 = (value: string) =>
      createHash('sha256').update(value).digest('hex');
    const dedupJobId = (email: string) =>
      emailQueue.getDeduplicationJobId(`reset-${sha256(email)}`);
    const applyForReset = (email: string) =>
      request(app.getHttpServer())
        .post('/auth/forgot-password')
        .send({ email })
        .timeout(5000);
    const waitForQueue = async (
      check: () => Promise<boolean>,
      description: string,
    ) => {
      const deadline = performance.now() + 8000;
      while (performance.now() < deadline) {
        if (await check()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error(`等待 BullMQ ${description}逾時`);
    };
    const waitForResetJobEnd = (email: string) =>
      waitForQueue(
        async () => (await dedupJobId(email)) === null,
        '重設信工作結束',
      );
    const resetIdentity = async (email: string) => {
      const account = await prisma.user.findUniqueOrThrow({
        where: { email },
        select: { id: true, passwordHash: true },
      });
      if (account.passwordHash === null)
        throw new Error('測試帳號缺少密碼 hash');
      return {
        userId: account.id,
        passwordFingerprint: sha256(account.passwordHash),
      };
    };
    const submitReset = (token: string) =>
      request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, password: 'new-password-123' })
        .timeout(8000);
    const tokenFromUrl = (url: string) =>
      new URL(url).pathname.slice('/resetPassword/'.length);
    const resetEmailCooldown = async (email: string) => {
      expect(
        await redis
          .getClient()
          .pExpire(redisKeys.rateLimitForgetPasswordEmail(email), 0),
      ).toBeTruthy();
    };

    beforeEach(async () => {
      // 所有 local HTTP 請求共用固定 IP，隔離各案例的申請配額。
      await redis.getClient().del(resetIpKey);
    });

    afterEach(async () => {
      await emailQueue.resume();
      await redis.getClient().del(resetIpKey);
      emailService.sendPasswordResetEmail
        .mockReset()
        .mockResolvedValue(undefined);
      emailService.sendPasswordChangedEmail
        .mockReset()
        .mockResolvedValue(undefined);
    });

    it('帳號資格與 Email 冷卻均回相同的 202，只有符合資格者收到信', async () => {
      const verified = await createVerifiedAccount();
      const pending = newAccount();
      const google = newAccount();
      const missing = newAccount();
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send(pending)
        .expect(201);
      await prisma.user.create({
        data: {
          email: google.email,
          displayName: google.name,
          authProvider: 'GOOGLE',
          emailVerifiedAt: new Date(),
        },
      });

      await emailQueue.pause();
      const recipients = [
        verified.email,
        pending.email,
        google.email,
        missing.email,
      ];
      const responses = await Promise.all(
        recipients.map((email) => applyForReset(email).expect(202)),
      );
      const cooling = await applyForReset(verified.email).expect(202);
      const publicBody = ({
        code,
        message,
        data,
        error,
      }: ApiResponse<null>) => ({ code, message, data, error });
      for (const { body } of [...responses, cooling]) {
        expect(publicBody(body as ApiResponse<null>)).toEqual(
          publicBody(responses[0].body as ApiResponse<null>),
        );
      }
      for (const email of recipients) {
        expect(await dedupJobId(email)).not.toBeNull();
      }

      await emailQueue.resume();
      await Promise.all(recipients.map(waitForResetJobEnd));
      expect(
        emailService.sendPasswordResetEmail.mock.calls
          .filter(([email]) => recipients.includes(email))
          .map(([email]) => email),
      ).toEqual([verified.email]);
    });

    it('同一正規化 Email 並行申請，冷卻結束前後都只有一個未結束的 BullMQ 工作', async () => {
      const { email } = await createVerifiedAccount();
      const variant = `  ${email.toUpperCase()}  `;
      const finishSend = deferred<void>();
      emailService.sendPasswordResetEmail.mockImplementationOnce(
        () => finishSend.promise,
      );
      const enqueue = jest.spyOn(
        app.get(QueueService),
        'addPasswordResetEmailQueue',
      );
      try {
        await Promise.all([
          applyForReset(email).expect(202),
          applyForReset(variant).expect(202),
        ]);
        await waitForPasswordResetUrl(email);
        expect(enqueue.mock.calls).toEqual([[{ email }]]);
        const originalJobId = await dedupJobId(email);
        expect(originalJobId).not.toBeNull();

        // 讓第二次真正到 Queue，驗證去重也涵蓋 Email 冷卻已結束的情況。
        await resetEmailCooldown(email);
        await applyForReset(variant).expect(202);
        expect(enqueue.mock.calls).toEqual([[{ email }], [{ email }]]);
        const jobs = (
          await emailQueue.getJobs(['waiting', 'active', 'delayed'])
        ).filter(
          (job) =>
            job.name === 'send-password-reset-email' &&
            job.data.email === email,
        );
        expect(jobs.map((job) => job.id)).toEqual([originalJobId]);
        expect(await dedupJobId(email)).toBe(originalJobId);
      } finally {
        finishSend.resolve();
      }
      await waitForResetJobEnd(email);
      expect(
        emailService.sendPasswordResetEmail.mock.calls.filter(
          ([recipient]) => recipient === email,
        ),
      ).toHaveLength(1);
    });

    it('同 IP 忘記密碼第 21 次回 429，冷卻中的申請仍計數且不影響登入與註冊', async () => {
      const user = await createVerifiedAccount();
      const http = request(app.getHttpServer());
      await http
        .post('/auth/login')
        .send({ email: user.email, password: 'wrong-password' })
        .expect(401);
      const client = redis.getClient();
      const otherCounters = [
        redisKeys.rateLimitLoginIp('127.0.0.1'),
        redisKeys.rateLimitSignupIp('127.0.0.1'),
      ];
      const before = await client.mGet(otherCounters);
      expect(before.every((count) => count !== null && Number(count) > 0)).toBe(
        true,
      );
      const email = newAccount().email;
      for (let attempt = 1; attempt <= 20; attempt++) {
        await applyForReset(email).expect(202);
      }
      const limited = await applyForReset(email).expect(429);
      const body = limited.body as ApiResponse<{ retryAfterSeconds: number }>;
      expect(body.code).toBe(ApiCode.RequestError);
      expect(body.data?.retryAfterSeconds).toBeGreaterThan(0);
      expect(body.data?.retryAfterSeconds).toBeLessThanOrEqual(3600);
      expect(await client.get(resetIpKey)).toBe('20');
      expect(
        await client.get(redisKeys.rateLimitForgetPasswordEmail(email)),
      ).toBe('1');
      expect(await client.mGet(otherCounters)).toEqual(before);
      await http
        .post('/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(200);
      await http.post('/auth/signup').send(newAccount()).expect(201);
    });

    it('BullMQ 自動重試沿用同一 token 與期限，重試等待期間維持去重', async () => {
      const { email } = await createVerifiedAccount();
      const client = redis.getClient();
      emailService.sendPasswordResetEmail.mockImplementationOnce(async () => {
        // 暫停領取工作，讓 retry 即使到達排程時間也要等驗收完才繼續。
        await emailQueue.pause();
        throw new Error('E2E: 重設信 SMTP 首次失敗');
      });

      await applyForReset(email).expect(202);
      const firstUrl = await waitForPasswordResetUrl(email);
      const jobId = await dedupJobId(email);
      if (jobId === null) throw new Error('BullMQ 未保留重試中的工作');
      await waitForQueue(
        async () => (await emailQueue.getJob(jobId))?.attemptsMade === 1,
        '第一次失敗',
      );
      const tokenKey = redisKeys.resetPassword(sha256(tokenFromUrl(firstUrl)));
      const originalExpiry = await client.pExpireTime(tokenKey);
      expect(originalExpiry).toBeGreaterThan(Date.now());

      await resetEmailCooldown(email);
      await applyForReset(email).expect(202);
      expect(await dedupJobId(email)).toBe(jobId);
      await emailQueue.resume();
      expect(await waitForPasswordResetUrl(email, 1)).toBe(firstUrl);
      await waitForResetJobEnd(email);
      expect(await client.pExpireTime(tokenKey)).toBe(originalExpiry);
      expect(
        emailService.sendPasswordResetEmail.mock.calls.filter(
          ([recipient]) => recipient === email,
        ),
      ).toHaveLength(2);
    });

    it('新重設信耗盡重試後，晚執行的舊工作仍無法啟用舊連結', async () => {
      const { user, token } = await preparePasswordReset();
      await waitForResetJobEnd(user.email);
      const identity = await resetIdentity(user.email);
      const client = redis.getClient();
      const latestKey = redisKeys.resetPasswordLatest(identity.userId);
      const oldTokenHash = sha256(token);
      const oldExpiry = await client.pExpireTime(
        redisKeys.resetPassword(oldTokenHash),
      );
      expect(oldExpiry).toBeGreaterThan(Date.now());

      // 用較早入列的已準備工作重現晚到情況，讓新的正式 job 先被 Worker 領取。
      const staleJob = await emailQueue.add(
        'send-password-reset-email',
        {
          email: user.email,
          prepared: { ...identity, token, expiresAtMs: oldExpiry },
        },
        { delay: 60000, removeOnComplete: true },
      );
      try {
        emailService.sendPasswordResetEmail.mockImplementation(
          async (email) => {
            if (email === user.email)
              throw new Error('E2E: 重設信 SMTP 持續失敗');
          },
        );
        await resetEmailCooldown(user.email);
        await applyForReset(user.email).expect(202);
        const newUrl = await waitForPasswordResetUrl(user.email, 1);
        const newTokenHash = sha256(tokenFromUrl(newUrl));
        expect(newTokenHash).not.toBe(oldTokenHash);
        expect(await waitForPasswordResetUrl(user.email, 2)).toBe(newUrl);
        await waitForResetJobEnd(user.email);
        const latestJobId = await client.hGet(latestKey, 'jobId');
        expect(Number(latestJobId)).toBeGreaterThan(Number(staleJob.id));

        await staleJob.promote();
        const staleId = staleJob.id;
        if (staleId === undefined) throw new Error('舊工作缺少 BullMQ ID');
        await waitForQueue(
          async () => (await emailQueue.getJob(staleId)) === undefined,
          '舊工作結束',
        );
        expect(await client.hGet(latestKey, 'jobId')).toBe(latestJobId);
        expect(await client.hGet(latestKey, 'tokenHash')).toBe(newTokenHash);
        expect(
          emailService.sendPasswordResetEmail.mock.calls.filter(
            ([email]) => email === user.email,
          ),
        ).toHaveLength(3);
        const rejected = await submitReset(token).expect(400);
        expect((rejected.body as ApiResponse<null>).code).toBe(
          ApiCode.PasswordResetTokenInvalid,
        );
      } finally {
        if (await staleJob.isDelayed()) await staleJob.remove();
      }
    });

    it('已到期的重設信工作會結束，而且不啟用 Redis token 或寄信', async () => {
      const { email } = await createVerifiedAccount();
      const identity = await resetIdentity(email);
      const token = randomUUID();
      const job = await emailQueue.add('send-password-reset-email', {
        email,
        prepared: { ...identity, token, expiresAtMs: Date.now() - 60000 },
      });
      await waitForQueue(() => job.isCompleted(), '過期工作結束');
      expect(
        await redis
          .getClient()
          .exists([
            redisKeys.resetPassword(sha256(token)),
            redisKeys.resetPasswordLatest(identity.userId),
          ]),
      ).toBe(0);
      expect(
        emailService.sendPasswordResetEmail.mock.calls.some(
          ([recipient]) => recipient === email,
        ),
      ).toBe(false);
    });

    it.each(['Worker 先啟用新連結', 'API 先通過舊連結驗證'] as const)(
      '新舊連結交錯：%s',
      async (order) => {
        const { user, token } = await preparePasswordReset();
        await waitForResetJobEnd(user.email);
        const client = redis.getClient();
        const { userId } = await resetIdentity(user.email);
        const latestKey = redisKeys.resetPasswordLatest(userId);
        const oldHash = sha256(token);
        await emailQueue.pause();
        await resetEmailCooldown(user.email);
        await applyForReset(user.email).expect(202);
        expect(await dedupJobId(user.email)).not.toBeNull();
        expect(await client.hGet(latestKey, 'tokenHash')).toBe(oldHash);

        const checkpoint = deferred<void>();
        const continueReset = deferred<void>();
        if (order === 'Worker 先啟用新連結') {
          const validate = client.validatePasswordResetToken.bind(client);
          jest
            .spyOn(client, 'validatePasswordResetToken')
            .mockImplementationOnce(async (input) => {
              checkpoint.resolve();
              await continueReset.promise;
              return validate(input);
            });
        } else {
          const users = app.get(UserService);
          const update = users.updatePasswordIfUnchanged.bind(users);
          jest
            .spyOn(users, 'updatePasswordIfUnchanged')
            .mockImplementationOnce(async (...args) => {
              checkpoint.resolve();
              await continueReset.promise;
              return update(...args);
            });
        }
        const pendingReset = submitReset(token).then((response) => response);

        try {
          await Promise.race([
            checkpoint.promise,
            pendingReset.then(({ status }) => {
              throw new Error(`重設在預定檢查點前已回應 ${status}`);
            }),
          ]);
          await emailQueue.resume();
          const newToken = tokenFromUrl(
            await waitForPasswordResetUrl(user.email, 1),
          );
          const newHash = sha256(newToken);
          expect(newHash).not.toBe(oldHash);
          expect(await client.hGet(latestKey, 'tokenHash')).toBe(newHash);
          await waitForResetJobEnd(user.email);

          continueReset.resolve();
          const result = await pendingReset;
          if (order === 'Worker 先啟用新連結') {
            expect(result.status).toBe(400);
            expect((result.body as ApiResponse<null>).code).toBe(
              ApiCode.PasswordResetTokenInvalid,
            );
            await submitReset(newToken).expect(200);
          } else {
            expect(result.status).toBe(200);
            expect(await client.exists(redisKeys.resetPassword(newHash))).toBe(
              1,
            );
            const rejected = await submitReset(newToken).expect(400);
            expect((rejected.body as ApiResponse<null>).code).toBe(
              ApiCode.PasswordResetTokenInvalid,
            );
          }
        } finally {
          continueReset.resolve();
          await pendingReset.catch(() => undefined);
        }
      },
    );

    it('密碼變更通知耗盡 SMTP 重試，仍能用新密碼登入', async () => {
      const { user, token } = await preparePasswordReset();
      const errorMessage = 'E2E: 密碼變更通知 SMTP 持續失敗';
      emailService.sendPasswordChangedEmail.mockImplementation(
        async (email) => {
          if (email === user.email) throw new Error(errorMessage);
        },
      );

      await submitReset(token).expect(200);
      const failedNotice = async () =>
        (await emailQueue.getJobs('failed')).find(
          (job) =>
            job.name === 'send-password-changed-email' &&
            job.data.email === user.email,
        );
      await waitForQueue(
        async () => (await failedNotice()) !== undefined,
        '通知重試耗盡',
      );
      expect(await failedNotice()).toMatchObject({
        attemptsMade: 3,
        failedReason: errorMessage,
      });
      expect(
        emailService.sendPasswordChangedEmail.mock.calls.filter(
          ([email]) => email === user.email,
        ),
      ).toHaveLength(3);
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: user.email, password: 'new-password-123' })
        .expect(200);
    });
  });

  it('註冊、冷卻、Worker 寄信、重寄、驗證、登入與登出', async () => {
    const user = newAccount();
    const credentials = { email: user.email, password: user.password };
    const agent = request.agent(app.getHttpServer());
    const signup = await agent.post('/auth/signup').send(user).expect(201);
    expect(signup.body as ApiResponse<SignupResult>).toMatchObject({
      code: ApiCode.Success,
      data: {
        accountCreated: true,
        emailQueued: true,
        retryAfterSeconds: cooldownSeconds,
      },
      error: null,
    });
    const denied = await agent
      .post('/auth/login')
      .send(credentials)
      .expect(403);
    expect(denied.body as ApiResponse<unknown>).toMatchObject({
      code: ApiCode.EmailVerificationRequired,
      data: { email: user.email },
    });
    expect(denied.headers['set-cookie']).toBeUndefined();
    await agent.get('/user/userInfo').expect(401);
    await agent
      .post('/auth/login')
      .send({ ...credentials, password: 'wrongpassword' })
      .expect(401);

    const cooldown = await agent
      .post('/auth/resend-verification-email')
      .send({ email: user.email })
      .expect(429);
    const cooldownBody = cooldown.body as ApiResponse<{
      retryAfterSeconds: number;
    }>;
    expect(cooldownBody.code).toBe(ApiCode.EmailVerificationCooldown);
    expect(cooldownBody.data!.retryAfterSeconds).toBeGreaterThan(0);
    expect(cooldown.headers['retry-after']).toBeUndefined();
    const token = await waitForToken(user.email);
    expect(
      await redis.getClient().ttl(redisKeys.verifyEmail(token)),
    ).toBeGreaterThan(0);

    // 測試中直接讓 Redis 冷卻過期，避免每次等 60 秒。
    await redis.getClient().del(redisKeys.rateLimitEmailVerify(user.email));
    const resend = await agent
      .post('/auth/resend-verification-email')
      .send({ email: user.email })
      .expect(202);
    expect(resend.body as ApiResponse<unknown>).toMatchObject({
      data: { retryAfterSeconds: cooldownSeconds },
    });
    const secondToken = await waitForToken(user.email, 1);
    await agent.patch('/auth/verify/' + token).expect(200);
    const verified = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });
    expect(verified.emailVerifiedAt).not.toBeNull();
    expect(await redis.getClient().exists(redisKeys.verifyEmail(token))).toBe(
      0,
    );
    await agent.patch('/auth/verify/' + secondToken).expect(200);
    const after = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });
    expect(after.emailVerifiedAt).toEqual(verified.emailVerifiedAt);
    await agent.patch('/auth/verify/' + token).expect(400);

    const login = await agent.post('/auth/login').send(credentials).expect(200);
    expect(login.headers['set-cookie']).toBeDefined();
    await agent.get('/user/userInfo').expect(200);
    await agent.post('/auth/logout').expect(200);
    await agent.get('/user/userInfo').expect(401);
  });

  it('註冊入列失敗保留帳號，前端可透過重寄恢復', async () => {
    const user = newAccount();
    jest
      .spyOn(app.get(QueueService), 'addVerificationEmailQueue')
      .mockRejectedValueOnce(new Error('Queue unavailable'));
    const response = await request(app.getHttpServer())
      .post('/auth/signup')
      .send(user)
      .expect(201);
    expect(response.body as ApiResponse<SignupResult>).toMatchObject({
      code: ApiCode.SignupEmailQueueFailed,
      data: { accountCreated: true, emailQueued: false },
    });
    expect(
      await prisma.user.findUnique({ where: { email: user.email } }),
    ).not.toBeNull();
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send(user)
      .expect(409);
    await redis.getClient().del(redisKeys.rateLimitEmailVerify(user.email));
    await request(app.getHttpServer())
      .post('/auth/resend-verification-email')
      .send({ email: user.email })
      .expect(202);
    const token = await waitForToken(user.email);
    await request(app.getHttpServer())
      .patch('/auth/verify/' + token)
      .expect(200);
  });

  it('忘記密碼回 202，Worker 寄出重設信並以 token hash 和設定的期限寫入 Redis', async () => {
    // Arrange
    const user = newAccount();
    const http = request(app.getHttpServer());
    await http.post('/auth/signup').send(user).expect(201);
    const verificationToken = await waitForToken(user.email);
    await http.patch(`/auth/verify/${verificationToken}`).expect(200);
    const account = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });
    const configuredTtlMs =
      worker
        .get(ConfigService)
        .getOrThrow<number>('PASSWORD_RESET_EXPIRE_MINUTE') * 60_000;

    // Act
    const requestedAtMs = Date.now();
    const response = await http
      .post('/auth/forgot-password')
      .send({ email: user.email })
      .expect(202);
    const resetUrl = await waitForPasswordResetUrl(user.email);
    const receivedAtMs = Date.now();

    // Assert
    expect(response.body as ApiResponse<null>).toMatchObject({
      code: ApiCode.Success,
      data: null,
      error: null,
    });
    const pathname = new URL(resetUrl).pathname;
    expect(pathname).toMatch(/^\/resetPassword\/[^/]+$/);
    const rawToken = pathname.slice('/resetPassword/'.length);
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const tokenKey = redisKeys.resetPassword(tokenHash);
    const client = redis.getClient();
    const [record, ttlMs, expiresAtMs, latestTokenHash, rawTokenKeyExists] =
      await Promise.all([
        client.get(tokenKey),
        client.pTTL(tokenKey),
        client.pExpireTime(tokenKey),
        client.hGet(redisKeys.resetPasswordLatest(account.id), 'tokenHash'),
        client.exists(redisKeys.resetPassword(rawToken)),
      ]);

    expect(record && JSON.parse(record)).toMatchObject({
      userId: account.id,
      expiresAtMs,
    });
    expect(latestTokenHash).toBe(tokenHash);
    expect(rawTokenKeyExists).toBe(0);
    expect(ttlMs).toBeGreaterThan(0);
    // 驗證絕對到期時間，避免 Redis 和 Node 的時鐘差影響相對 TTL 比對。
    expect(expiresAtMs).toBeGreaterThanOrEqual(requestedAtMs + configuredTtlMs);
    expect(expiresAtMs).toBeLessThanOrEqual(receivedAtMs + configuredTtlMs);
  });

  it('成功重設後寄出密碼變更通知，新密碼可登入且舊 Session 與連結失效', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const http = request(app.getHttpServer());
    const oldDevice = request.agent(app.getHttpServer());
    const oldCredentials = { email: user.email, password: user.password };
    const password = 'new-password-123';
    await oldDevice.post('/auth/login').send(oldCredentials).expect(200);
    await oldDevice.get('/user/userInfo').expect(200);

    // Act
    const response = await http
      .post('/auth/reset-password')
      .send({ token, password });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body as ApiResponse<null>).toMatchObject({
      code: ApiCode.Success,
      data: null,
      error: null,
    });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(await waitForPasswordChangedEmail(user.email)).toEqual([user.email]);
    await oldDevice.get('/user/userInfo').expect(401);
    await http.post('/auth/login').send(oldCredentials).expect(401);
    await http
      .post('/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    const replay = await http
      .post('/auth/reset-password')
      .send({ token, password })
      .expect(400);
    expect(replay.body as ApiResponse<null>).toMatchObject({
      code: ApiCode.PasswordResetTokenInvalid,
      data: null,
      error: null,
    });
  });

  it('兩個請求並行使用同一個重設 token 時，只有一個能變更密碼', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const http = request(app.getHttpServer());
    const client = redis.getClient();
    const tokenKey = redisKeys.resetPassword(
      createHash('sha256').update(token).digest('hex'),
    );
    const redisGet = client.get.bind(client);
    const tokenRecords: (string | null)[] = [];
    let releaseTokenReads!: () => void;
    const bothRead = new Promise<void>((resolve) => {
      releaseTokenReads = resolve;
    });
    const getSpy = jest.spyOn(client, 'get').mockImplementation(async (key) => {
      const record = await redisGet(key);
      if (key === tokenKey) {
        // 兩個請求都從 Redis 讀到 token 後，才讓它們繼續重設。
        tokenRecords.push(record);
        if (tokenRecords.length === 2) releaseTokenReads();
        await bothRead;
      }
      return record;
    });

    // Act
    const attempts = await Promise.all(
      ['parallel-password-a', 'parallel-password-b'].map(async (password) => {
        const response = await http
          .post('/auth/reset-password')
          .send({ token, password })
          .timeout(5000);
        return { password, response };
      }),
    ).finally(() => {
      releaseTokenReads();
      getSpy.mockRestore();
    });

    // Assert
    expect(tokenRecords).toHaveLength(2);
    expect(tokenRecords[0]).not.toBeNull();
    expect(tokenRecords[1]).toBe(tokenRecords[0]);

    const [successful, rejected] = attempts.sort(
      (a, b) => a.response.status - b.response.status,
    );
    expect(successful.response.status).toBe(200);
    expect((successful.response.body as ApiResponse<null>).code).toBe(
      ApiCode.Success,
    );
    expect(rejected.response.status).toBe(400);
    expect((rejected.response.body as ApiResponse<null>).code).toBe(
      ApiCode.PasswordResetTokenInvalid,
    );

    await http
      .post('/auth/login')
      .send({ email: user.email, password: successful.password })
      .expect(200);
    await http
      .post('/auth/login')
      .send({ email: user.email, password: rejected.password })
      .expect(401);
  });

  it('舊密碼通過 bcrypt 後若遇到密碼重設，登入回 401 且不簽發 Session', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const http = request(app.getHttpServer());
    const account = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
      select: { id: true },
    });
    const newPassword = 'new-password-123';
    const rateLimit = app.get(RateLimitService);
    const refundLogin = rateLimit.refundLogin.bind(rateLimit);
    const saveSession = jest.spyOn(
      app.get(SessionService),
      'saveCurrentSession',
    );
    let markPasswordVerified!: () => void;
    const passwordVerified = new Promise<void>((resolve) => {
      markPasswordVerified = resolve;
    });
    let resumeLogin!: () => void;
    const resetFinished = new Promise<void>((resolve) => {
      resumeLogin = resolve;
    });
    jest
      .spyOn(rateLimit, 'refundLogin')
      .mockImplementationOnce(async (email, ip) => {
        await refundLogin(email, ip);
        // 登入已通過 bcrypt，停在進入帳號鎖之前。
        markPasswordVerified();
        await resetFinished;
      });

    // Act
    const pendingLogin = http
      .post('/auth/login')
      .send({ email: user.email, password: user.password })
      .timeout(10000)
      .then((response) => response);

    try {
      await Promise.race([
        passwordVerified,
        pendingLogin.then(({ status }) => {
          throw new Error(`舊密碼登入在重設前已回應 ${status}`);
        }),
      ]);
      await http
        .post('/auth/reset-password')
        .send({ token, password: newPassword })
        .timeout(5000)
        .expect(200);
      resumeLogin();

      // Assert
      const response = await pendingLogin;
      expect(response.status).toBe(401);
      expect((response.body as ApiResponse<null>).code).toBe(
        ApiCode.InvalidCredentials,
      );
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(saveSession).not.toHaveBeenCalled();
      expect(
        await redis.getClient().exists(redisKeys.userSessions(account.id)),
      ).toBe(0);
    } finally {
      resumeLogin();
      await pendingLogin.catch(() => undefined);
    }

    await http
      .post('/auth/login')
      .send({ email: user.email, password: newPassword })
      .expect(200);
  });

  it('重設持有帳號鎖時，同帳號登入逾時回 503，其他帳號仍可登入', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const otherUser = await createVerifiedAccount();
    const account = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
      select: { id: true },
    });
    const http = request(app.getHttpServer());
    const otherDevice = request.agent(app.getHttpServer());
    const saveSession = jest.spyOn(
      app.get(SessionService),
      'saveCurrentSession',
    );
    const userService = app.get(UserService);
    const updatePassword =
      userService.updatePasswordIfUnchanged.bind(userService);
    let markLockHeld!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      markLockHeld = resolve;
    });
    let resumeReset!: () => void;
    const loginChecksFinished = new Promise<void>((resolve) => {
      resumeReset = resolve;
    });
    jest
      .spyOn(userService, 'updatePasswordIfUnchanged')
      .mockImplementationOnce(async (...args) => {
        // 重設已取得帳號鎖，停在寫入新密碼之前，讓登入仍可驗證舊密碼。
        markLockHeld();
        await loginChecksFinished;
        return updatePassword(...args);
      });

    // Act
    const pendingReset = http
      .post('/auth/reset-password')
      .send({ token, password: 'new-password-123' })
      .timeout(15000)
      .then((response) => response);

    try {
      await Promise.race([
        lockHeld,
        pendingReset.then(({ status }) => {
          throw new Error(`重設在取得帳號鎖的檢查點前已回應 ${status}`);
        }),
      ]);
      const startedAt = performance.now();
      const [{ response, elapsedMs }] = await Promise.all([
        http
          .post('/auth/login')
          .send({ email: user.email, password: user.password })
          .timeout(7000)
          .then((response) => ({
            response,
            elapsedMs: performance.now() - startedAt,
          })),
        otherDevice
          .post('/auth/login')
          .send({ email: otherUser.email, password: otherUser.password })
          .timeout(7000)
          .expect(200),
      ]);

      // Assert
      expect(response.status).toBe(503);
      expect((response.body as ApiResponse<null>).code).toBe(
        ApiCode.RequestError,
      );
      expect(elapsedMs).toBeGreaterThanOrEqual(2000);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(saveSession).not.toHaveBeenCalledWith(account.id);
      expect(
        await redis.getClient().exists(redisKeys.userSessions(account.id)),
      ).toBe(0);
      await otherDevice.get('/user/userInfo').timeout(3000).expect(200);

      resumeReset();
      expect((await pendingReset).status).toBe(200);
    } finally {
      resumeReset();
      await pendingReset.catch(() => undefined);
    }
  });

  it('重設密碼撤銷同帳號兩個裝置的 Current 與輪轉前的 Grace，保留其他帳號的 Session', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const otherUser = await createVerifiedAccount();
    const account = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
      select: { id: true },
    });
    const http = request(app.getHttpServer());
    const client = redis.getClient();
    const login = async ({ email, password }: SignupRequest) => {
      const response = await http
        .post('/auth/login')
        .send({ email, password })
        .expect(200);
      return sessionCookieFrom(response.headers['set-cookie']);
    };
    const userInfo = (cookie: string) =>
      http.get('/user/userInfo').set('Cookie', cookie);

    const deviceOneGrace = await login(user);
    const deviceTwoCurrent = await login(user);
    const otherUserCurrent = await login(otherUser);
    const graceHash = sessionHash(deviceOneGrace);
    const graceKey = redisKeys.session(graceHash);
    const deviceTwoHash = sessionHash(deviceTwoCurrent);
    const userSessionsKey = redisKeys.userSessions(account.id);
    await client.hSet(graceKey, 'rotateAtMs', '1');
    const rotation = await userInfo(deviceOneGrace).expect(200);
    const deviceOneCurrent = sessionCookieFrom(rotation.headers['set-cookie']);
    const deviceOneHash = sessionHash(deviceOneCurrent);
    const deviceOneKey = redisKeys.session(deviceOneHash);

    expect(await client.hGet(graceKey, 'state')).toBe('grace');
    expect(await client.hGet(deviceOneKey, 'previousSessionIdHash')).toBe(
      graceHash,
    );
    expect(new Set(await client.zRange(userSessionsKey, 0, -1))).toEqual(
      new Set([deviceOneHash, deviceTwoHash]),
    );
    // 讓 Grace 在測試期間保持有效，確保 401 來自撤銷。
    expect(await client.pExpire(graceKey, 60_000)).toBeTruthy();
    const revokedCookies = [deviceOneCurrent, deviceOneGrace, deviceTwoCurrent];
    for (const cookie of [...revokedCookies, otherUserCurrent]) {
      await userInfo(cookie).expect(200);
    }

    // Act
    const response = await http
      .post('/auth/reset-password')
      .send({ token, password: 'new-password-123' });

    // Assert
    expect(response.status).toBe(200);
    for (const cookie of revokedCookies) {
      await userInfo(cookie).expect(401);
    }
    expect(
      await client.exists([
        deviceOneKey,
        graceKey,
        redisKeys.session(deviceTwoHash),
        userSessionsKey,
      ]),
    ).toBe(0);
    const unaffected = await userInfo(otherUserCurrent).expect(200);
    expect(
      (unaffected.body as ApiResponse<{ email: string }>).data?.email,
    ).toBe(otherUser.email);
  });

  it.each(['輪轉先完成', '撤銷先完成'] as const)(
    'Session 輪轉與重設撤銷交錯：%s',
    async (order) => {
      const { user, token } = await preparePasswordReset();
      const http = request(app.getHttpServer());
      const login = await http
        .post('/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(200);
      const oldCookie = sessionCookieFrom(login.headers['set-cookie']);
      const oldKey = redisKeys.session(sessionHash(oldCookie));
      const client = redis.getClient();
      await client.hSet(oldKey, 'rotateAtMs', '1');

      const rotationReady = deferred<string>();
      const revocationReady = deferred<string>();
      const allowRotation = deferred<void>();
      const allowRevocation = deferred<void>();
      const rotate = client.rotateSession.bind(client);
      const revoke = client.revokeAllSessionsForUser.bind(client);
      // 兩個請求都先到達各自的 Redis 指令，再指定執行先後。
      jest
        .spyOn(client, 'rotateSession')
        .mockImplementationOnce(async (input) => {
          rotationReady.resolve(input.newSessionKey);
          await allowRotation.promise;
          return rotate(input);
        });
      jest
        .spyOn(client, 'revokeAllSessionsForUser')
        .mockImplementationOnce(async (input) => {
          revocationReady.resolve(input.userSessionsKey);
          await allowRevocation.promise;
          return revoke(input);
        });
      const userInfo = (cookie: string) =>
        http.get('/user/userInfo').set('Cookie', cookie).timeout(8000);
      const pendingRotation = userInfo(oldCookie).then((response) => response);
      const pendingReset = http
        .post('/auth/reset-password')
        .send({ token, password: 'new-password-123' })
        .timeout(8000)
        .then((response) => response);

      try {
        const [newKey, indexKey] = await Promise.all([
          Promise.race([
            rotationReady.promise,
            pendingRotation.then(({ status }) => {
              throw new Error(`輪轉在到達 Redis 前已回應 ${status}`);
            }),
          ]),
          Promise.race([
            revocationReady.promise,
            pendingReset.then(({ status }) => {
              throw new Error(`重設在到達撤銷指令前已回應 ${status}`);
            }),
          ]),
        ]);

        if (order === '輪轉先完成') {
          allowRotation.resolve();
          const rotated = await pendingRotation;
          expect(rotated.status).toBe(200);
          const newCookie = sessionCookieFrom(rotated.headers['set-cookie']);
          expect(redisKeys.session(sessionHash(newCookie))).toBe(newKey);
          expect(await client.hGet(oldKey, 'state')).toBe('grace');
          expect(await client.hGet(newKey, 'state')).toBe('current');

          allowRevocation.resolve();
          expect((await pendingReset).status).toBe(200);
          await userInfo(newCookie).expect(401);
        } else {
          allowRevocation.resolve();
          expect((await pendingReset).status).toBe(200);

          allowRotation.resolve();
          const rejected = await pendingRotation;
          expect(rejected.status).toBe(401);
          expect(rejected.headers['set-cookie']).toBeUndefined();
        }
        await userInfo(oldCookie).expect(401);
        expect(await client.exists([oldKey, newKey, indexKey])).toBe(0);
      } finally {
        allowRotation.resolve();
        allowRevocation.resolve();
        await Promise.allSettled([pendingRotation, pendingReset]);
      }
    },
  );

  it('重設時 Redis 撤銷失敗，保留舊密碼並可重送原連結', async () => {
    const { user, token } = await preparePasswordReset();
    const http = request(app.getHttpServer());
    const oldDevice = request.agent(app.getHttpServer());
    const credentials = { email: user.email, password: user.password };
    await oldDevice.post('/auth/login').send(credentials).expect(200);
    const updatePassword = jest.spyOn(
      app.get(UserService),
      'updatePasswordIfUnchanged',
    );
    jest
      .spyOn(redis.getClient(), 'revokeAllSessionsForUser')
      .mockRejectedValueOnce(new Error('E2E: Redis 撤銷指令未執行'));
    const reset = () =>
      http
        .post('/auth/reset-password')
        .send({ token, password: 'new-password-123' });

    const failure = await reset().expect(500);
    expect((failure.body as ApiResponse<null>).code).toBe(
      ApiCode.InternalError,
    );
    expect(updatePassword).not.toHaveBeenCalled();
    await oldDevice.get('/user/userInfo').expect(200);
    await http.post('/auth/login').send(credentials).expect(200);

    await reset().expect(200);
    await oldDevice.get('/user/userInfo').expect(401);
  });

  it('密碼寫入明確回滾時，舊密碼與原重設連結仍可使用', async () => {
    const { user, token } = await preparePasswordReset();
    const http = request(app.getHttpServer());
    const oldDevice = request.agent(app.getHttpServer());
    const credentials = { email: user.email, password: user.password };
    const password = 'new-password-123';
    await oldDevice.post('/auth/login').send(credentials).expect(200);
    let rolledBackCount: number | undefined;
    jest
      .spyOn(app.get(UserService), 'updatePasswordIfUnchanged')
      .mockImplementationOnce((id, passwordHash, newPasswordHash) =>
        prisma.$transaction(async (tx) => {
          // 先執行實際 PostgreSQL 寫入，再讓這筆測試交易明確回滾。
          const updated = await tx.user.updateMany({
            where: { id, passwordHash },
            data: { passwordHash: newPasswordHash },
          });
          rolledBackCount = updated.count;
          throw new Error('E2E: 主動回滾密碼更新交易');
        }),
      );
    const reset = () =>
      http.post('/auth/reset-password').send({ token, password });

    const failure = await reset().expect(500);
    expect((failure.body as ApiResponse<null>).code).toBe(
      ApiCode.InternalError,
    );
    expect(rolledBackCount).toBe(1);
    await oldDevice.get('/user/userInfo').expect(401);
    await http.post('/auth/login').send(credentials).expect(200);
    await http
      .post('/auth/login')
      .send({ email: user.email, password })
      .expect(401);

    await reset().expect(200);
    await http
      .post('/auth/login')
      .send({ email: user.email, password })
      .expect(200);
  });

  it('重設 token 已過期時回 400，保留原 Session', async () => {
    const { user, token } = await preparePasswordReset();
    const oldDevice = request.agent(app.getHttpServer());
    await oldDevice
      .post('/auth/login')
      .send({ email: user.email, password: user.password })
      .expect(200);
    const client = redis.getClient();
    const tokenKey = redisKeys.resetPassword(
      createHash('sha256').update(token).digest('hex'),
    );
    expect(await client.pExpire(tokenKey, 0)).toBeTruthy();

    const response = await oldDevice
      .post('/auth/reset-password')
      .send({ token, password: 'new-password-123' })
      .expect(400);

    expect((response.body as ApiResponse<null>).code).toBe(
      ApiCode.PasswordResetTokenInvalid,
    );
    await oldDevice.get('/user/userInfo').expect(200);
  });

  it('重設 token 清理失敗時，Worker 仍寄信且重送舊 token 不影響新 Session', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const client = redis.getClient();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const tokenKey = redisKeys.resetPassword(tokenHash);
    const cleanup = jest
      .spyOn(client, 'del')
      .mockRejectedValueOnce(new Error('Reset token cleanup unavailable'));

    // Act
    const response = await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({ token, password: 'new-password-123' });

    // Assert
    expect(response.status).toBe(200);
    expect(cleanup).toHaveBeenCalledWith(tokenKey);
    expect(await client.exists(tokenKey)).toBe(1);
    expect(await waitForPasswordChangedEmail(user.email)).toEqual([user.email]);

    const newDevice = request.agent(app.getHttpServer());
    await newDevice
      .post('/auth/login')
      .send({ email: user.email, password: 'new-password-123' })
      .expect(200);
    const replay = await newDevice
      .post('/auth/reset-password')
      .send({ token, password: 'replay-password-123' })
      .expect(400);
    expect((replay.body as ApiResponse<null>).code).toBe(
      ApiCode.PasswordResetTokenInvalid,
    );
    await newDevice.get('/user/userInfo').expect(200);
  });

  it('密碼變更通知入列失敗時，重設 API 仍回 200 且新密碼可登入', async () => {
    // Arrange
    const { user, token } = await preparePasswordReset();
    const password = 'new-password-123';
    const http = request(app.getHttpServer());
    const enqueue = jest
      .spyOn(app.get(QueueService), 'addPasswordChangedEmailQueue')
      .mockRejectedValueOnce(
        new Error('Password changed email queue unavailable'),
      );

    // Act
    const response = await http
      .post('/auth/reset-password')
      .send({ token, password });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body as ApiResponse<null>).toMatchObject({
      code: ApiCode.Success,
      data: null,
      error: null,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({ email: user.email });
    await http
      .post('/auth/login')
      .send({ email: user.email, password })
      .expect(200);
  });

  it('重設請求格式錯誤回 400，欄位錯誤遮蔽 token 與密碼', async () => {
    // Arrange
    const body = { token: 'invalid-token-fixture', password: 'short' };

    // Act
    const response = await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send(body);

    // Assert
    expect(response.status).toBe(400);
    expect(response.body as ApiResponse<null>).toMatchObject({
      code: ApiCode.ValidationError,
      error: {
        token: { value: null },
        password: { value: null },
      },
    });
  });

  it('無效或過期 token 回 400，DB / Redis 故障回 500，故障後可重試', async () => {
    const user = newAccount();
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send(user)
      .expect(201);
    const token = await waitForToken(user.email);
    const invalid = await request(app.getHttpServer())
      .patch('/auth/verify/missing-token')
      .expect(400);
    expect(invalid.body as ApiResponse<unknown>).toMatchObject({
      code: ApiCode.AuthVerifyFail,
    });

    const update = jest
      .spyOn(app.get(UserService), 'updateUserToVerifiedAccount')
      .mockRejectedValueOnce(new Error('DB unavailable'));
    const failed = await request(app.getHttpServer())
      .patch('/auth/verify/' + token)
      .expect(500);
    expect(failed.body as ApiResponse<unknown>).toMatchObject({
      code: ApiCode.InternalError,
      data: null,
    });
    expect(await redis.getClient().exists(redisKeys.verifyEmail(token))).toBe(
      1,
    );
    update.mockRestore();
    jest
      .spyOn(redis.getClient(), 'hGetAll')
      .mockRejectedValueOnce(new Error('Redis unavailable'));
    await request(app.getHttpServer())
      .patch('/auth/verify/' + token)
      .expect(500);
    await request(app.getHttpServer())
      .patch('/auth/verify/' + token)
      .expect(200);

    const expired = randomUUID();
    await redis.getClient().hSet(redisKeys.verifyEmail(expired), {
      userId: 'unused',
      email: user.email,
    });
    await redis.getClient().expire(redisKeys.verifyEmail(expired), 0);
    await request(app.getHttpServer())
      .patch('/auth/verify/' + expired)
      .expect(400);
  });

  it('重寄驗證輸入、正規化信箱，不存在帳號也有一致冷卻', async () => {
    await request(app.getHttpServer())
      .post('/auth/resend-verification-email')
      .send({ email: 'invalid' })
      .expect(400);
    const email = 'missing-' + randomUUID() + '@example.com';
    const spy = jest.spyOn(app.get(QueueService), 'addVerificationEmailQueue');
    const accepted = await request(app.getHttpServer())
      .post('/auth/resend-verification-email')
      .send({ email: ' ' + email.toUpperCase() + ' ' })
      .expect(202);
    expect(accepted.body as ApiResponse<unknown>).toMatchObject({
      data: { retryAfterSeconds: cooldownSeconds },
    });
    await request(app.getHttpServer())
      .post('/auth/resend-verification-email')
      .send({ email })
      .expect(429);
    expect(spy).not.toHaveBeenCalled();
  });

  it('並行驗證只保留第一次的驗證時間', async () => {
    const user = newAccount();
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send(user)
      .expect(201);
    const token = await waitForToken(user.email);
    const row = await prisma.user.findUniqueOrThrow({
      where: { email: user.email },
    });
    const secondToken = randomUUID();
    await redis.getClient().hSet(redisKeys.verifyEmail(secondToken), {
      userId: row.id,
      email: user.email,
    });
    await redis.getClient().expire(redisKeys.verifyEmail(secondToken), 60);
    await Promise.all(
      [token, secondToken].map((value) =>
        request(app.getHttpServer())
          .patch('/auth/verify/' + value)
          .expect(200),
      ),
    );
    const firstTime = (
      await prisma.user.findUniqueOrThrow({ where: { id: row.id } })
    ).emailVerifiedAt;
    await app.get(UserService).updateUserToVerifiedAccount(row.id);
    expect(
      (await prisma.user.findUniqueOrThrow({ where: { id: row.id } }))
        .emailVerifiedAt,
    ).toEqual(firstTime);
  });
});
