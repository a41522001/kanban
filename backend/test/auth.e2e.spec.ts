import { Test, TestingModule } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { WorkerModule } from '../src/worker/worker.module';
import { EmailService } from '../src/infrastructure/email/email.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { UserService } from '../src/modules/user/user.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { SignupRequest, SignupResult } from '@kanban/contracts/auth';

describe('Auth + Queue + Worker (e2e)', () => {
  jest.setTimeout(30000);
  let app: INestApplication<App>;
  let worker: TestingModule;
  let redis: RedisService;
  let prisma: PrismaService;
  let cooldownSeconds: number;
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
  const waitForPasswordResetUrl = (email: string): Promise<string> =>
    waitForEmail(
      () =>
        emailService.sendPasswordResetEmail.mock.calls.find(
          ([recipient]) => recipient === email,
        )?.[1],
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
    await app.listen(0);
    redis = app.get(RedisService);
    prisma = app.get(PrismaService);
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
    await app?.close();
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

  it('重設 token 清理失敗時，Worker 仍寄出密碼變更通知', async () => {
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
