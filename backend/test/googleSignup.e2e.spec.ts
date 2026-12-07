import { ApiCode } from '@kanban/contracts/api';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { RedisService } from '../src/infrastructure/redis/redis.service';

type GoogleIdentity = { email: string; googleSub: string };

describe('Google signup (e2e)', () => {
  jest.setTimeout(30000);
  let app: NestExpressApplication;
  let redis: RedisService;
  let prisma: PrismaService;

  const suggestedName = 'Google 預填名稱';
  const newIdentity = (): GoogleIdentity => ({
    email: `google-${randomUUID()}@gmail.com`,
    googleSub: randomUUID(),
  });

  const seedDraft = async (identity: GoogleIdentity): Promise<string> => {
    // Start at signup confirmation with the draft a successful callback stores.
    const draftId = randomBytes(32).toString('base64url');
    const key = redisKeys.googleSignupDraft(draftId);
    await redis
      .getClient()
      .multi()
      .hSet(key, { ...identity, displayName: suggestedName })
      .expire(key, 600)
      .exec();
    return draftId;
  };

  const signupClient = () => {
    const agent = request.agent(app.getHttpServer());
    return {
      read: (draftId: string) =>
        agent
          .get('/v1/api/auth/google/signup')
          .set('Cookie', `googleSignupDraft=${draftId}`),
      confirm: (draftId: string, displayName: string, acceptedTerms = true) =>
        agent
          .post('/v1/api/auth/google/signup')
          .set('Cookie', `googleSignupDraft=${draftId}`)
          .send({ displayName, acceptedTerms }),
      userInfo: () => agent.get('/v1/api/user/userInfo'),
    };
  };

  const accountCount = ({ email, googleSub }: GoogleIdentity) =>
    prisma.user.count({ where: { OR: [{ email }, { googleSub }] } });

  const expectOnlyGoogleAccount = async (
    identities: GoogleIdentity[],
    winner: GoogleIdentity,
    displayName: string,
  ): Promise<void> => {
    const accounts = await prisma.user.findMany({
      where: {
        OR: [
          { email: { in: identities.map(({ email }) => email) } },
          { googleSub: { in: identities.map(({ googleSub }) => googleSub) } },
        ],
      },
    });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      ...winner,
      displayName,
      authProvider: 'GOOGLE',
      passwordHash: null,
    });
    expect(accounts[0].emailVerifiedAt).toBeInstanceOf(Date);
  };

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('v1/api');
    configureApp(app);
    // Keep the server open until both concurrent requests have finished.
    await app.listen(0, '127.0.0.1');
    redis = app.get(RedisService);
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('同一份有效草稿可重讀，確認送出前不建立帳號或 Session', async () => {
    // Arrange
    const identity = newIdentity();
    const draftId = await seedDraft(identity);
    const draftKey = redisKeys.googleSignupDraft(draftId);
    const client = signupClient();

    // Act
    const first = await client.read(draftId);
    const refreshed = await client.read(draftId);

    // Assert
    for (const response of [first, refreshed]) {
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        data: { email: identity.email, displayName: suggestedName },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(await redis.getClient().hGetAll(draftKey)).toEqual({
      ...identity,
      displayName: suggestedName,
    });
    expect(await accountCount(identity)).toBe(0);
    await client.userInfo().expect(401);
  });

  it('草稿在 Redis 到期後，讀取與送出都回 410', async () => {
    // Arrange
    const identity = newIdentity();
    const draftId = await seedDraft(identity);
    const draftKey = redisKeys.googleSignupDraft(draftId);
    const client = signupClient();
    const redisClient = redis.getClient();
    await client.read(draftId).expect(200);
    expect(await redisClient.pExpire(draftKey, 1)).toBeTruthy();
    const deadline = performance.now() + 2000;
    while (await redisClient.exists(draftKey)) {
      if (performance.now() >= deadline) throw new Error('等待草稿到期逾時');
      await delay(10);
    }

    // Act
    const read = await client.read(draftId);
    const confirm = await client.confirm(draftId, '新的顯示名稱');

    // Assert
    expect(read.status).toBe(410);
    expect(confirm.status).toBe(410);
    expect(confirm.headers['set-cookie']).toBeUndefined();
    expect(await accountCount(identity)).toBe(0);
    await client.userInfo().expect(401);
  });

  it('欄位錯誤回 400 時保留草稿與到期時間，修正後可用同一份草稿註冊', async () => {
    // Arrange
    const identity = newIdentity();
    const draftId = await seedDraft(identity);
    const draftKey = redisKeys.googleSignupDraft(draftId);
    const client = signupClient();
    const redisClient = redis.getClient();
    const originalExpiry = await redisClient.pExpireTime(draftKey);
    expect(originalExpiry).toBeGreaterThan(0);

    // Act
    const invalid = await client.confirm(draftId, '   ', false);

    // Assert
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({
      code: ApiCode.ValidationError,
      error: { displayName: {}, acceptedTerms: {} },
    });
    expect(invalid.headers['set-cookie']).toBeUndefined();
    expect(await redisClient.hGetAll(draftKey)).toEqual({
      ...identity,
      displayName: suggestedName,
    });
    expect(await redisClient.pExpireTime(draftKey)).toBe(originalExpiry);
    expect(await accountCount(identity)).toBe(0);
    await client.userInfo().expect(401);

    const displayName = '修正後的顯示名稱';
    await client.confirm(draftId, displayName).expect(201);
    expect(await redisClient.exists(draftKey)).toBe(0);
    await expectOnlyGoogleAccount([identity], identity, displayName);
    await client.userInfo().expect(200);
  });

  it('並行送出同一份草稿時，一筆回 201，另一筆回 410', async () => {
    // Arrange
    const identity = newIdentity();
    const draftId = await seedDraft(identity);
    const clients = [signupClient(), signupClient()];
    const displayNames = ['第一份確認', '第二份確認'];

    // Act
    const responses = await Promise.all([
      clients[0].confirm(draftId, displayNames[0]),
      clients[1].confirm(draftId, displayNames[1]),
    ]);

    // Assert
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 410]);
    const winner = responses[0].status === 201 ? 0 : 1;
    await expectOnlyGoogleAccount([identity], identity, displayNames[winner]);
    await clients[winner].userInfo().expect(200);
    await clients[1 - winner].userInfo().expect(401);
    expect(
      await redis.getClient().exists(redisKeys.googleSignupDraft(draftId)),
    ).toBe(0);
  });

  it.each(['email', 'googleSub'] as const)(
    '並行送出兩份草稿而 %s 衝突時，一筆回 201，另一筆回 409',
    async (field) => {
      // Arrange
      const firstIdentity = newIdentity();
      const secondIdentity = {
        ...newIdentity(),
        [field]: firstIdentity[field],
      };
      const identities = [firstIdentity, secondIdentity];
      const [firstDraft, secondDraft] = await Promise.all(
        identities.map(seedDraft),
      );
      const clients = [signupClient(), signupClient()];
      const displayNames = ['第一個帳號', '第二個帳號'];

      // Act
      const responses = await Promise.all([
        clients[0].confirm(firstDraft, displayNames[0]),
        clients[1].confirm(secondDraft, displayNames[1]),
      ]);

      // Assert
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const winner = responses[0].status === 201 ? 0 : 1;
      await expectOnlyGoogleAccount(
        identities,
        identities[winner],
        displayNames[winner],
      );
      await clients[winner].userInfo().expect(200);
      await clients[1 - winner].userInfo().expect(401);
      expect(
        await redis
          .getClient()
          .exists([
            redisKeys.googleSignupDraft(firstDraft),
            redisKeys.googleSignupDraft(secondDraft),
          ]),
      ).toBe(0);
    },
  );
});
