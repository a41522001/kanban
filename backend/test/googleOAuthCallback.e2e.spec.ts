import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import {
  OAuth2Client,
  type LoginTicket,
  type TokenPayload,
  type VerifyIdTokenOptions,
} from 'google-auth-library';
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request, { type Response } from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { GoogleAuthService } from '../src/modules/auth/googleAuth.service';

describe('Google OAuth callback (e2e)', () => {
  jest.setTimeout(30000);
  const originalEnv = process.env;
  let app: NestExpressApplication;
  let redis: RedisService;
  let prisma: PrismaService;
  let googleAuth: GoogleAuthService;
  let frontendUrl: string;
  let loginUrl: string;
  let workspaceUrl: string;

  const code = 'test-google-code';
  const idToken = 'test-google-id-token';
  const newState = () => randomBytes(32).toString('base64url');

  const seedState = async () => {
    const state = newState();
    const key = redisKeys.googleOAuthState(state);
    const verifier = newState();
    await redis.getClient().set(key, verifier, { EX: 300 });
    return { state, key, verifier };
  };

  const mockGoogleIdentity = (
    identity: Pick<
      TokenPayload,
      'sub' | 'email' | 'email_verified' | 'hd' | 'name'
    >,
  ) => {
    const now = Math.floor(Date.now() / 1000);
    const exchange = jest
      .spyOn(googleAuth, 'exchangeCodeForIdToken')
      .mockResolvedValue(idToken);
    jest.spyOn(googleAuth, 'verifyGoogleIdToken').mockResolvedValue({
      iss: 'https://accounts.google.com',
      aud: 'test-google-client',
      iat: now,
      exp: now + 300,
      ...identity,
    });
    return exchange;
  };

  const prepareReturningAccount = async () => {
    const googleSub = randomUUID();
    const user = await prisma.user.create({
      data: {
        email: `google-callback-${randomUUID()}@gmail.com`,
        googleSub,
        displayName: 'Google OAuth 測試',
        authProvider: 'GOOGLE',
        emailVerifiedAt: new Date(),
      },
    });
    const exchange = mockGoogleIdentity({ sub: googleSub });
    return { user, exchange };
  };

  const callbackClient = () => {
    const agent = request.agent(app.getHttpServer());
    return {
      callback: (state: string, cookieState: string) =>
        agent
          .get('/v1/api/auth/google/callback')
          .query({ state, code })
          .set('Cookie', `googleOAuthState=${cookieState}`),
      signupDraft: () => agent.get('/v1/api/auth/google/signup'),
      userInfo: () => agent.get('/v1/api/user/userInfo'),
    };
  };

  const responseCookie = (response: Response, name: string) => {
    const cookies: unknown = response.headers['set-cookie'];
    if (!Array.isArray(cookies)) return undefined;
    const prefix = `${name}=`;
    const cookie = cookies.find(
      (value: unknown): value is string =>
        typeof value === 'string' && value.startsWith(prefix),
    );
    return cookie?.split(';', 1)[0].slice(prefix.length);
  };

  const authorize = async (agent: ReturnType<typeof request.agent>) => {
    const start = await agent
      .get('/v1/api/auth/google/start')
      .redirects(0)
      .expect(302);
    const location = start.get('Location');
    if (!location) throw new Error('Google 授權回應缺少 Location');
    const googleUrl = new URL(location);
    expect(googleUrl.origin).toBe('https://accounts.google.com');
    const state = googleUrl.searchParams.get('state');
    if (!state) throw new Error('Google 授權導向缺少 state');
    return agent
      .get('/v1/api/auth/google/callback')
      .query({ state, code: randomUUID() })
      .expect(302);
  };

  const beginGoogleSignup = async (agent: ReturnType<typeof request.agent>) => {
    const response = await authorize(agent);
    expect(response.get('Location')).toBe(
      new URL('/signup/google', frontendUrl).href,
    );
    const draftId = responseCookie(response, 'googleSignupDraft');
    if (!draftId) throw new Error('首次 Google 註冊回應缺少草稿 Cookie');
    return draftId;
  };

  const listRedisKeys = async (pattern: string) => {
    const keys = new Set<string>();
    for await (const batch of redis
      .getClient()
      .scanIterator({ MATCH: pattern })) {
      for (const key of batch) keys.add(key);
    }
    return [...keys].sort();
  };

  const expectInvalidState = (response: Response): void => {
    expect(response.status).toBe(302);
    expect(response.get('Location')).toBe(loginUrl);
    expect(responseCookie(response, 'sessionId')).toBeUndefined();
  };

  const sessionCount = (userId: string) =>
    redis.getClient().zCard(redisKeys.userSessions(userId));

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');
    process.env = {
      ...originalEnv,
      GOOGLE_OAUTH_CLIENT_ID: 'test-google-client',
      GOOGLE_OAUTH_CLIENT_SECRET: 'test-google-secret',
      GOOGLE_OAUTH_REDIRECT_URI:
        'http://localhost:4001/v1/api/auth/google/callback',
    };
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('v1/api');
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    redis = app.get(RedisService);
    prisma = app.get(PrismaService);
    googleAuth = app.get(GoogleAuthService);

    frontendUrl = app.get(ConfigService).getOrThrow<string>('app.frontendUrl');
    loginUrl = new URL('/login?googleError=invalid_state', frontendUrl).href;
    workspaceUrl = new URL('/workspace', frontendUrl).href;
  });

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      process.env = originalEnv;
    }
  });

  it('同一個 state 同時送回 callback，只有一筆可換 token 並簽發 Session', async () => {
    // Arrange
    const { user, exchange } = await prepareReturningAccount();
    const { state, key, verifier } = await seedState();
    const clients = [callbackClient(), callbackClient()];

    // Act
    const responses = await Promise.all([
      clients[0].callback(state, state),
      clients[1].callback(state, state),
    ]);

    // Assert
    expect(
      responses.map((response) => response.get('Location')).sort(),
    ).toEqual([loginUrl, workspaceUrl]);
    const winner = responses[0].get('Location') === workspaceUrl ? 0 : 1;
    expect(responses[winner].status).toBe(302);
    expect(responseCookie(responses[winner], 'sessionId')).toBeTruthy();
    expectInvalidState(responses[1 - winner]);
    expect(exchange).toHaveBeenCalledTimes(1);
    expect(exchange).toHaveBeenCalledWith(code, verifier);
    expect(await redis.getClient().exists(key)).toBe(0);
    expect(await sessionCount(user.id)).toBe(1);
    await clients[winner].userInfo().expect(200);
    await clients[1 - winner].userInfo().expect(401);
  });

  it('state 在 Redis 到期後，Cookie 符合也會導回登入且不簽發 Session', async () => {
    // Arrange
    const { user, exchange } = await prepareReturningAccount();
    const { state, key } = await seedState();
    const client = callbackClient();
    const redisClient = redis.getClient();
    expect(await redisClient.pExpire(key, 1)).toBeTruthy();
    const deadline = performance.now() + 2000;
    while (await redisClient.exists(key)) {
      if (performance.now() >= deadline)
        throw new Error('等待 OAuth state 到期逾時');
      await delay(10);
    }

    // Act
    const response = await client.callback(state, state);

    // Assert
    expectInvalidState(response);
    expect(exchange).not.toHaveBeenCalled();
    expect(await sessionCount(user.id)).toBe(0);
    await client.userInfo().expect(401);
  });

  it('Cookie 和 query 的 state 不符時，會導回登入並保留有效 state', async () => {
    // Arrange
    const { user, exchange } = await prepareReturningAccount();
    const { state, key, verifier } = await seedState();
    const client = callbackClient();
    const differentCookieState = newState();

    // Act
    const response = await client.callback(state, differentCookieState);

    // Assert
    expectInvalidState(response);
    expect(exchange).not.toHaveBeenCalled();
    expect(await redis.getClient().get(key)).toBe(verifier);
    expect(await sessionCount(user.id)).toBe(0);
    await client.userInfo().expect(401);
  });

  it.each([
    {
      label: '取消授權',
      query: { error: 'access_denied' },
      hasStateCookie: true,
      tokenOutcome: 'skipped',
      googleError: 'cancelled',
    },
    {
      label: '缺少 state Cookie',
      query: { code },
      hasStateCookie: false,
      tokenOutcome: 'skipped',
      googleError: 'invalid_state',
    },
    {
      label: '交換 Google token 失敗',
      query: { code },
      hasStateCookie: true,
      tokenOutcome: 'exchange_failed',
      googleError: 'unavailable',
    },
    {
      label: 'Google ID token 驗證失敗',
      query: { code },
      hasStateCookie: true,
      tokenOutcome: 'verification_failed',
      googleError: 'unavailable',
    },
  ] as const)(
    '$label 時導回登入且不簽發 Session',
    async ({ query, hasStateCookie, tokenOutcome, googleError }) => {
      // Arrange
      const { state, key, verifier } = await seedState();
      const sessionPattern = redisKeys.session('*');
      const sessionsBefore = await listRedisKeys(sessionPattern);
      const agent = request.agent(app.getHttpServer());
      const callback = agent
        .get('/v1/api/auth/google/callback')
        .query({ state, ...query });
      if (hasStateCookie) callback.set('Cookie', `googleOAuthState=${state}`);

      const tokenResponse =
        tokenOutcome === 'exchange_failed'
          ? globalThis.Response.json(
              { error: 'invalid_grant' },
              { status: 400 },
            )
          : globalThis.Response.json({ id_token: idToken });
      const fetchToken = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(tokenResponse);
      const verifierClient: {
        verifyIdToken(options: VerifyIdTokenOptions): Promise<LoginTicket>;
      } = OAuth2Client.prototype;
      const verifyIdentity = jest
        .spyOn(verifierClient, 'verifyIdToken')
        .mockRejectedValue(new Error('E2E: Google ID token 無效'));

      // Act
      const response = await callback;

      // Assert
      expect(response.status).toBe(302);
      expect(response.get('Location')).toBe(
        new URL(`/login?googleError=${googleError}`, frontendUrl).href,
      );
      expect(responseCookie(response, 'sessionId')).toBeUndefined();
      expect(fetchToken).toHaveBeenCalledTimes(
        tokenOutcome === 'skipped' ? 0 : 1,
      );
      expect(verifyIdentity).toHaveBeenCalledTimes(
        tokenOutcome === 'verification_failed' ? 1 : 0,
      );
      expect(await redis.getClient().get(key)).toBe(
        hasStateCookie ? null : verifier,
      );
      expect(await listRedisKeys(sessionPattern)).toEqual(sessionsBefore);
      await agent.get('/v1/api/user/userInfo').expect(401);
    },
  );

  it.each([
    { provider: 'LOCAL', googleError: 'use_password' },
    { provider: 'GOOGLE', googleError: 'email_in_use' },
  ] as const)(
    '首次授權碰到同 Email 的 $provider 帳號時，拒絕註冊並保留原帳號',
    async ({ provider, googleError }) => {
      // Arrange
      const email = `google-conflict-${randomUUID()}@gmail.com`;
      const incomingSub = randomUUID();
      const originalUser = await prisma.user.create({
        data: {
          email,
          displayName: '原有帳號',
          authProvider: provider,
          googleSub: provider === 'GOOGLE' ? randomUUID() : null,
          passwordHash:
            provider === 'LOCAL' ? await bcrypt.hash('testtest', 4) : null,
          emailVerifiedAt: new Date(),
        },
      });
      mockGoogleIdentity({
        sub: incomingSub,
        email: email.toUpperCase(),
        email_verified: true,
      });
      const { state } = await seedState();
      const client = callbackClient();
      const draftPattern = redisKeys.googleSignupDraft('*');
      const sessionPattern = redisKeys.session('*');
      const [draftsBefore, sessionsBefore] = await Promise.all([
        listRedisKeys(draftPattern),
        listRedisKeys(sessionPattern),
      ]);

      // Act
      const response = await client.callback(state, state);

      // Assert
      expect(response.status).toBe(302);
      expect(response.get('Location')).toBe(
        new URL(`/login?googleError=${googleError}`, frontendUrl).href,
      );
      expect(responseCookie(response, 'googleSignupDraft')).toBeUndefined();
      expect(responseCookie(response, 'sessionId')).toBeUndefined();
      expect(await listRedisKeys(draftPattern)).toEqual(draftsBefore);
      expect(await listRedisKeys(sessionPattern)).toEqual(sessionsBefore);
      expect(
        await prisma.user.findMany({
          where: { OR: [{ email }, { googleSub: incomingSub }] },
        }),
      ).toEqual([originalUser]);
      await client.userInfo().expect(401);
    },
  );

  it('首次註冊建立帳號後 Session 寫入失敗，重新授權可登入原帳號', async () => {
    // Arrange
    const googleSub = randomUUID();
    const email = `google-recovery-${randomUUID()}@gmail.com`;
    const displayName = 'Google 註冊恢復';
    mockGoogleIdentity({
      sub: googleSub,
      email,
      email_verified: true,
      name: 'Google 預填名稱',
    });
    const agent = request.agent(app.getHttpServer());
    const draftId = await beginGoogleSignup(agent);
    const redisClient = redis.getClient();
    const writeSession = jest
      .spyOn(redisClient, 'createCurrentSession')
      .mockRejectedValueOnce(new Error('E2E: Redis Session 寫入失敗'));

    // Act
    const failed = await agent
      .post('/v1/api/auth/google/signup')
      .send({ displayName, acceptedTerms: true })
      .expect(500);
    const originalUser = await prisma.user.findUniqueOrThrow({
      where: { googleSub },
    });
    expect(originalUser).toMatchObject({
      email,
      displayName,
      authProvider: 'GOOGLE',
    });
    expect(writeSession).toHaveBeenCalledTimes(1);
    expect(writeSession.mock.calls[0][0].userId).toBe(originalUser.id);
    expect(responseCookie(failed, 'sessionId')).toBeUndefined();
    expect(await redisClient.exists(redisKeys.googleSignupDraft(draftId))).toBe(
      0,
    );
    expect(await sessionCount(originalUser.id)).toBe(0);
    await agent.get('/v1/api/user/userInfo').expect(401);

    const recovered = await authorize(agent);

    // Assert
    expect(recovered.get('Location')).toBe(workspaceUrl);
    expect(responseCookie(recovered, 'googleSignupDraft')).toBeUndefined();
    expect(responseCookie(recovered, 'sessionId')).toBeTruthy();
    expect(writeSession).toHaveBeenCalledTimes(2);
    expect(writeSession.mock.calls[1][0].userId).toBe(originalUser.id);
    expect(await sessionCount(originalUser.id)).toBe(1);
    const profile = await agent.get('/v1/api/user/userInfo').expect(200);
    expect(profile.body).toMatchObject({ data: { email, displayName } });
    expect(
      await prisma.user.findMany({
        where: { OR: [{ email }, { googleSub }] },
        select: { id: true },
      }),
    ).toEqual([{ id: originalUser.id }]);
  });

  it('草稿消耗後建帳號失敗，舊草稿回 410，重新授權後可完成註冊', async () => {
    // Arrange
    const googleSub = randomUUID();
    const email = `google-draft-recovery-${randomUUID()}@gmail.com`;
    const displayName = 'Google 草稿恢復';
    const details = { displayName, acceptedTerms: true };
    const identityFilter = { OR: [{ email }, { googleSub }] };
    mockGoogleIdentity({ sub: googleSub, email, email_verified: true });
    const agent = request.agent(app.getHttpServer());
    const draftId = await beginGoogleSignup(agent);
    const client = redis.getClient();
    const sessionPattern = redisKeys.session('*');
    const sessionsBefore = await listRedisKeys(sessionPattern);
    const createUser = jest
      .spyOn(prisma.user, 'create')
      .mockRejectedValueOnce(new Error('E2E: PostgreSQL 帳號寫入失敗'));

    // Act
    const failed = await agent
      .post('/v1/api/auth/google/signup')
      .send(details)
      .expect(500);
    expect(responseCookie(failed, 'sessionId')).toBeUndefined();
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(await client.exists(redisKeys.googleSignupDraft(draftId))).toBe(0);

    const replay = await request(app.getHttpServer())
      .post('/v1/api/auth/google/signup')
      .set('Cookie', `googleSignupDraft=${draftId}`)
      .send(details)
      .expect(410);
    expect(responseCookie(replay, 'sessionId')).toBeUndefined();
    expect(createUser).toHaveBeenCalledTimes(1);
    expect(await prisma.user.count({ where: identityFilter })).toBe(0);
    expect(await listRedisKeys(sessionPattern)).toEqual(sessionsBefore);
    await agent.get('/v1/api/user/userInfo').expect(401);

    const newDraftId = await beginGoogleSignup(agent);
    expect(newDraftId).not.toBe(draftId);
    const registered = await agent
      .post('/v1/api/auth/google/signup')
      .send(details)
      .expect(201);

    // Assert
    expect(responseCookie(registered, 'sessionId')).toBeTruthy();
    expect(createUser).toHaveBeenCalledTimes(2);
    expect(await client.exists(redisKeys.googleSignupDraft(newDraftId))).toBe(
      0,
    );
    expect(await prisma.user.count({ where: identityFilter })).toBe(1);
    const account = await prisma.user.findUniqueOrThrow({
      where: { googleSub },
    });
    expect(account).toMatchObject({
      email,
      displayName,
      authProvider: 'GOOGLE',
    });
    expect(await sessionCount(account.id)).toBe(1);
    const profile = await agent.get('/v1/api/user/userInfo').expect(200);
    expect(profile.body).toMatchObject({ data: { email, displayName } });
  });

  describe('首次註冊的信箱資格', () => {
    const displayName = 'Google 首次註冊';

    const prepareSignupIdentity = (
      domain: string,
      emailVerified: boolean,
      hd?: string,
    ) => {
      const sub = randomUUID();
      const email = `google-signup-${randomUUID()}@${domain}`;
      mockGoogleIdentity({
        sub,
        email,
        email_verified: emailVerified,
        hd,
        name: displayName,
      });
      return { sub, email };
    };

    it.each([
      { label: '已驗證的 Gmail', domain: 'gmail.com', hd: undefined },
      {
        label: '已驗證且帶有 hd 的 Google Workspace 信箱',
        domain: 'workspace.example.com',
        hd: 'workspace.example.com',
      },
    ])('$label 會建立草稿並導向註冊確認頁', async ({ domain, hd }) => {
      // Arrange
      const identity = prepareSignupIdentity(domain, true, hd);
      const { state } = await seedState();
      const client = callbackClient();

      // Act
      const response = await client.callback(state, state);

      // Assert
      expect(response.status).toBe(302);
      expect(response.get('Location')).toBe(
        new URL('/signup/google', frontendUrl).href,
      );
      expect(responseCookie(response, 'sessionId')).toBeUndefined();
      const draftId = responseCookie(response, 'googleSignupDraft');
      if (!draftId) throw new Error('首次 Google 註冊回應缺少草稿 Cookie');
      const draftKey = redisKeys.googleSignupDraft(draftId);

      try {
        expect(await redis.getClient().hGetAll(draftKey)).toEqual({
          googleSub: identity.sub,
          email: identity.email,
          displayName,
        });
        const draft = await client.signupDraft().expect(200);
        expect(draft.body).toMatchObject({
          data: { email: identity.email, displayName },
        });
        await client.userInfo().expect(401);
      } finally {
        await redis.getClient().del(draftKey);
      }
    });

    it.each([
      { label: '未驗證的 Gmail', domain: 'gmail.com', verified: false },
      {
        label: '帶有 hd 但未驗證的 Google Workspace 信箱',
        domain: 'workspace.example.com',
        verified: false,
        hd: 'workspace.example.com',
      },
      {
        label: '已驗證但沒有 hd 的第三方信箱',
        domain: 'example.net',
        verified: true,
      },
    ])(
      '$label 會導回登入且不建立草稿或 Session',
      async ({ domain, verified, hd }) => {
        // Arrange
        const { sub } = prepareSignupIdentity(domain, verified, hd);
        const { state } = await seedState();
        const client = callbackClient();
        const draftPattern = redisKeys.googleSignupDraft('*');
        const sessionPattern = redisKeys.session('*');
        const [draftsBefore, sessionsBefore] = await Promise.all([
          listRedisKeys(draftPattern),
          listRedisKeys(sessionPattern),
        ]);

        // Act
        const response = await client.callback(state, state);

        // Assert
        expect(response.status).toBe(302);
        expect(response.get('Location')).toBe(
          new URL('/login?googleError=ineligible_email', frontendUrl).href,
        );
        expect(responseCookie(response, 'googleSignupDraft')).toBeUndefined();
        expect(responseCookie(response, 'sessionId')).toBeUndefined();
        expect(await listRedisKeys(draftPattern)).toEqual(draftsBefore);
        expect(await listRedisKeys(sessionPattern)).toEqual(sessionsBefore);
        expect(
          await prisma.user.findUnique({ where: { googleSub: sub } }),
        ).toBeNull();
        await client.signupDraft().expect(410);
        await client.userInfo().expect(401);
      },
    );
  });
});
