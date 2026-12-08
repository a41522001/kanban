import { ApiCode } from '@kanban/contracts/api';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { User } from '../src/generated/prisma/client';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { GoogleAuthService } from '../src/modules/auth/googleAuth.service';

describe('User display name (e2e)', () => {
  jest.setTimeout(30000);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  let googleAuth: GoogleAuthService;
  let workspaceUrl: string;

  const password = 'test-password';
  const displayNamePath = '/v1/api/user/display-name';
  const userInfoPath = '/v1/api/user/userInfo';

  const seedAccount = async (authProvider: User['authProvider']) =>
    prisma.user.create({
      data: {
        email: `display-name-${randomUUID()}@gmail.com`,
        displayName: '原本的名稱',
        emailVerifiedAt: new Date(),
        authProvider,
        passwordHash:
          authProvider === 'LOCAL' ? await bcrypt.hash(password, 4) : null,
        googleSub: authProvider === 'GOOGLE' ? randomUUID() : null,
      },
    });

  const signIn = async (
    agent: ReturnType<typeof request.agent>,
    account: User,
  ) => {
    if (account.authProvider === 'LOCAL') {
      await agent
        .post('/v1/api/auth/login')
        .send({ email: account.email, password })
        .expect(200);
      return;
    }

    if (!account.googleSub) throw new Error('Google 測試帳號缺少 sub');
    const now = Math.floor(Date.now() / 1000);
    jest
      .spyOn(googleAuth, 'exchangeCodeForIdToken')
      .mockResolvedValue('test-google-id-token');
    jest.spyOn(googleAuth, 'verifyGoogleIdToken').mockResolvedValue({
      sub: account.googleSub,
      email: account.email,
      email_verified: true,
      iss: 'https://accounts.google.com',
      aud: 'test-google-client',
      iat: now,
      exp: now + 300,
    });

    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    await redis.getClient().set(redisKeys.googleOAuthState(state), verifier, {
      EX: 300,
    });
    await agent
      .get('/v1/api/auth/google/callback')
      .query({ state, code: randomUUID() })
      .set('Cookie', `googleOAuthState=${state}`)
      .expect(302)
      .expect('Location', workspaceUrl);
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
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);
    googleAuth = app.get(GoogleAuthService);
    const frontendUrl = app
      .get(ConfigService)
      .getOrThrow<string>('app.frontendUrl');
    workspaceUrl = new URL('/workspace', frontendUrl).href;
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
  });

  it.each(['LOCAL', 'GOOGLE'] as const)(
    '%s 帳號只更新自己的名稱，登出後重新登入仍保留',
    async (provider) => {
      // Arrange
      const [account, other] = await Promise.all([
        seedAccount(provider),
        seedAccount(provider === 'LOCAL' ? 'GOOGLE' : 'LOCAL'),
      ]);
      const agent = request.agent(app.getHttpServer());
      const displayName = '修改後的顯示名稱';
      await signIn(agent, account);

      // Act
      const updated = await agent
        .patch(displayNamePath)
        .send({ displayName: `  ${displayName}  ` });

      // Assert
      expect(updated.status).toBe(200);
      expect(updated.body).toMatchObject({
        code: ApiCode.Success,
        data: { displayName },
      });
      const [savedAccount, savedOther] = await Promise.all([
        prisma.user.findUniqueOrThrow({ where: { id: account.id } }),
        prisma.user.findUniqueOrThrow({ where: { id: other.id } }),
      ]);
      expect(savedAccount.displayName).toBe(displayName);
      expect(savedOther.displayName).toBe(other.displayName);

      await agent.post('/v1/api/auth/logout').expect(200);
      await agent.get(userInfoPath).expect(401);
      await signIn(agent, account);
      const profile = await agent.get(userInfoPath).expect(200);
      expect(profile.body).toMatchObject({
        data: { email: account.email, displayName },
      });
    },
  );

  it('已登入但在 body 帶入他人的 userId 時回 400，兩人的名稱都維持原值', async () => {
    // Arrange
    const [account, other] = await Promise.all([
      seedAccount('LOCAL'),
      seedAccount('GOOGLE'),
    ]);
    const agent = request.agent(app.getHttpServer());
    await signIn(agent, account);

    // Act
    const response = await agent.patch(displayNamePath).send({
      userId: other.id,
      displayName: '不應套用的名稱',
    });

    // Assert
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      code: ApiCode.ValidationError,
      error: { userId: {} },
    });
    const [savedAccount, savedOther] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: account.id } }),
      prisma.user.findUniqueOrThrow({ where: { id: other.id } }),
    ]);
    expect(savedAccount.displayName).toBe(account.displayName);
    expect(savedOther.displayName).toBe(other.displayName);
  });

  it('未登入時送出有效名稱會回 401', async () => {
    // Arrange
    const http = request(app.getHttpServer());

    // Act
    const response = await http
      .patch(displayNamePath)
      .send({ displayName: '未登入的名稱' });

    // Assert
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ApiCode.Unauthenticated });
  });
});
