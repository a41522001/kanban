import { ApiCode } from '@kanban/contracts/api';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { randomInt, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { RedisService } from '../src/infrastructure/redis/redis.service';

describe('Google OAuth start rate limit (e2e)', () => {
  jest.setTimeout(30000);
  const originalEnv = process.env;
  const newIp = () =>
    `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
  const ip = newIp();
  const rateLimitKey = redisKeys.rateLimitGoogleOAuthIp(ip);
  const cleanupKeys = new Set([rateLimitKey]);
  let app: NestExpressApplication;
  let redis: RedisService;
  let loginUrl: string;

  const start = (clientIp = ip) =>
    request(app.getHttpServer())
      .get('/v1/api/auth/google/start')
      .set('X-Forwarded-For', clientIp)
      .redirects(0);

  const googleState = (response: Response) => {
    const locationHeader = response.get('Location');
    if (!locationHeader) throw new Error('Google 授權回應缺少 Location');
    const location = new URL(locationHeader);
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.pathname).toBe('/o/oauth2/v2/auth');
    const state = location.searchParams.get('state');
    if (!state) throw new Error('Google 授權導向缺少 state');
    cleanupKeys.add(redisKeys.googleOAuthState(state));
    return state;
  };

  const listStateKeys = async () => {
    const keys = new Set<string>();
    for await (const batch of redis
      .getClient()
      .scanIterator({ MATCH: redisKeys.googleOAuthState('*') })) {
      for (const key of batch) keys.add(key);
    }
    return [...keys].sort();
  };

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');

    process.env = {
      ...originalEnv,
      TRUST_PROXY_HOPS: '1',
      RATE_LIMIT_LOGIN_IP_MAX: '1',
      RATE_LIMIT_SIGNUP_IP_MAX: '1',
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

    const frontendUrl = app
      .get(ConfigService)
      .getOrThrow<string>('app.frontendUrl');
    loginUrl = new URL('/login?googleError=rate_limited', frontendUrl).href;
  });

  afterAll(async () => {
    try {
      if (redis?.getClient().isOpen)
        await redis.getClient().del([...cleanupKeys]);
    } finally {
      process.env = originalEnv;
      await app?.close();
    }
  });

  it('同 IP 前 20 次導向 Google，第 21 次回登入且不建立 state 或 Cookie', async () => {
    // Arrange
    const client = redis.getClient();
    const allowed: Response[] = [];

    // Act
    for (let attempt = 0; attempt < 20; attempt++) {
      allowed.push(await start());
    }
    const keysBeforeLimit = await listStateKeys();
    const countBeforeLimit = await client.get(rateLimitKey);
    const blocked = await start();

    // Assert
    const issuedStateKeys = new Set<string>();
    for (const response of allowed) {
      expect(response.status).toBe(302);
      const state = googleState(response);
      const key = redisKeys.googleOAuthState(state);
      issuedStateKeys.add(key);
      expect(keysBeforeLimit).toContain(key);
      const cookies: unknown = response.headers['set-cookie'];
      if (!Array.isArray(cookies) || typeof cookies[0] !== 'string')
        throw new Error('Google 授權回應缺少 Cookie');
      expect(cookies[0].split(';')[0]).toBe(`googleOAuthState=${state}`);
    }
    expect(issuedStateKeys.size).toBe(20);
    expect(countBeforeLimit).toBe('20');
    expect(blocked.status).toBe(302);
    expect(blocked.get('Location')).toBe(loginUrl);
    expect(blocked.headers['set-cookie']).toBeUndefined();
    expect(await listStateKeys()).toEqual(keysBeforeLimit);
  });

  it('同 IP 的 Google 授權、密碼登入與一般註冊各自計數', async () => {
    // Arrange
    const isolationIp = newIp();
    const signupEmail = `oauth-limit-signup-${randomUUID()}@example.com`;
    const loginEmail = `oauth-limit-missing-${randomUUID()}@example.com`;
    const keys = [
      redisKeys.rateLimitGoogleOAuthIp(isolationIp),
      redisKeys.rateLimitLoginIp(isolationIp),
      redisKeys.rateLimitSignupIp(isolationIp),
    ];
    for (const key of [
      ...keys,
      redisKeys.rateLimitLoginEmailIp(loginEmail, isolationIp),
      redisKeys.rateLimitLoginEmail(loginEmail),
      redisKeys.rateLimitEmailVerify(signupEmail),
    ]) {
      cleanupKeys.add(key);
    }
    const readCounters = () => redis.getClient().mGet(keys);
    const login = () =>
      request(app.getHttpServer())
        .post('/v1/api/auth/login')
        .set('X-Forwarded-For', isolationIp)
        .send({ email: loginEmail, password: 'wrong-password' });
    const signup = () =>
      request(app.getHttpServer())
        .post('/v1/api/auth/signup')
        .set('X-Forwarded-For', isolationIp)
        .send({
          email: signupEmail,
          password: 'testtest',
          name: '限流隔離測試',
        });

    // Act
    const firstGoogle = await start(isolationIp);
    const afterGoogle = await readCounters();
    const firstSignup = await signup();
    const afterSignup = await readCounters();
    const firstLogin = await login();
    const afterLogin = await readCounters();
    const blockedSignup = await signup();
    const blockedLogin = await login();
    const lastGoogle = await start(isolationIp);

    // Assert
    expect(firstGoogle.status).toBe(302);
    expect(lastGoogle.status).toBe(302);
    expect(googleState(firstGoogle)).not.toBe(googleState(lastGoogle));
    expect(firstSignup.status).toBe(201);
    expect(firstLogin.status).toBe(401);
    expect(blockedSignup.status).toBe(429);
    expect(blockedSignup.body).toMatchObject({
      code: ApiCode.SignupRateLimited,
    });
    expect(blockedLogin.status).toBe(429);
    expect(blockedLogin.body).toMatchObject({ code: ApiCode.LoginRateLimited });
    expect(afterGoogle).toEqual(['1', null, null]);
    expect(afterSignup).toEqual(['1', null, '1']);
    expect(afterLogin).toEqual(['1', '1', '1']);
    expect(await readCounters()).toEqual(['2', '1', '1']);
  });
});
