import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { envSchema } from './env';
import { type AppConfig, configNamespaces } from '.';
import { appConfig } from './namespaces/app.config';
import { authConfig } from './namespaces/auth.config';
import { avatarConfig } from './namespaces/avatar.config';
import { databaseConfig } from './namespaces/database.config';
import { gcsConfig } from './namespaces/gcs.config';
import { loggerConfig } from './namespaces/logger.config';
import { mailConfig } from './namespaces/mail.config';
import { redisConfig } from './namespaces/redis.config';
import { sessionConfig } from './namespaces/session.config';

// process.env 的值一律是字串，模擬 .env 或 Docker 傳入的原始內容。
const baseEnv: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '4001',
  FRONTEND_URL: 'http://localhost:5173',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/kanban',
  REDIS_URL: 'redis://localhost:6379',
  SALT_ROUNDS: '12',
  SESSION_EXPIRE_DAY: '7',
  SESSION_ROTATE_MINUTE: '15',
  MAX_DEVICE: '5',
  EMAIL_TRANSPORT: 'smtp',
  SMTP_USER: 'mailer@example.com',
  SMTP_PASSWORD: 'secret',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '465',
  MAIL_FROM: 'Flowboard <mailer@example.com>',
  VERIFY_MAIL_EXPIRE_MINUTE: '30',
  PASSWORD_RESET_EXPIRE_MINUTE: '17',
  RATE_LIMIT_VERIFY_EMAIL_SECONDS: '60',
  AVATAR_STORAGE_ROOT: './storage/media',
  AVATAR_TEMP_ROOT: './storage/temp',
  AVATAR_PUBLIC_BASE_URL: 'http://localhost:4001/media',
  SEQ_URL: 'http://localhost:5341',
  // Every rate-limit value is distinct, so swapping two fields fails the mapping test.
  RATE_LIMIT_LOGIN_EMAIL_IP_MAX: '11',
  RATE_LIMIT_LOGIN_EMAIL_IP_WINDOW_SECONDS: '12',
  RATE_LIMIT_LOGIN_IP_MAX: '21',
  RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS: '22',
  RATE_LIMIT_LOGIN_EMAIL_MAX: '31',
  RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS: '32',
  RATE_LIMIT_SIGNUP_IP_MAX: '41',
  RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS: '42',
  RATE_LIMIT_FORGET_PASSWORD_IP_MAX: '51',
  RATE_LIMIT_FORGET_PASSWORD_IP_WINDOW_SECONDS: '52',
  RATE_LIMIT_FORGET_PASSWORD_EMAIL_MAX: '61',
  RATE_LIMIT_FORGET_PASSWORD_EMAIL_WINDOW_SECONDS: '62',
  TRUST_PROXY_HOPS: '1',
};

const rateLimitEnvKeys = Object.keys(baseEnv).filter(
  (key) =>
    key.startsWith('RATE_LIMIT_LOGIN') ||
    key.startsWith('RATE_LIMIT_SIGNUP') ||
    key.startsWith('RATE_LIMIT_FORGET_PASSWORD'),
);

const googleOAuthEnv = {
  GOOGLE_OAUTH_CLIENT_ID: 'test-client-id',
  GOOGLE_OAUTH_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_OAUTH_REDIRECT_URI:
    'http://localhost:4001/v1/api/auth/google/callback',
};

describe('config namespaces', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...baseEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('factory', () => {
    it('每個環境變數對應到正確的路徑，數字欄位為 number', () => {
      // Act & Assert
      expect(appConfig()).toEqual({
        nodeEnv: 'test',
        port: 4001,
        frontendUrl: 'http://localhost:5173',
        trustProxyHops: 1,
      });
      expect(databaseConfig()).toEqual({
        url: 'postgresql://user:pass@localhost:5432/kanban',
      });
      expect(redisConfig()).toEqual({ url: 'redis://localhost:6379' });
      expect(sessionConfig()).toEqual({
        expireDay: 7,
        rotateMinute: 15,
        maxDevice: 5,
      });
      expect(authConfig()).toStrictEqual({
        saltRounds: 12,
        verifyMailExpireMinute: 30,
        passwordResetExpireMinute: 17,
        rateLimitVerifyEmailSeconds: 60,
        rateLimit: {
          loginEmailIp: { max: 11, windowSeconds: 12 },
          loginIp: { max: 21, windowSeconds: 22 },
          loginEmail: { max: 31, windowSeconds: 32 },
          signupIp: { max: 41, windowSeconds: 42 },
          forgetPasswordIp: { max: 51, windowSeconds: 52 },
          forgetPasswordEmail: { max: 61, windowSeconds: 62 },
        },
        googleOAuth: {
          clientId: undefined,
          clientSecret: undefined,
          redirectUri: undefined,
        },
      });
      expect(mailConfig()).toEqual({
        transport: 'smtp',
        smtpHost: 'smtp.example.com',
        smtpPort: 465,
        smtpUser: 'mailer@example.com',
        smtpPassword: 'secret',
        from: 'Flowboard <mailer@example.com>',
      });
      expect(avatarConfig()).toEqual({
        storageRoot: './storage/media',
        tempRoot: './storage/temp',
        publicBaseUrl: 'http://localhost:4001/media',
        storageDriver: 'local',
        mediaBucket: undefined,
        tempBucket: undefined,
      });
      expect(gcsConfig()).toEqual({
        clientEmail: undefined,
        privateKey: undefined,
      });
      expect(loggerConfig()).toEqual({ seqUrl: 'http://localhost:5341' });
    });

    it('未設定的變數套用 envSchema 的預設值', () => {
      // Arrange
      delete process.env.SESSION_EXPIRE_DAY;
      delete process.env.SALT_ROUNDS;
      delete process.env.PASSWORD_RESET_EXPIRE_MINUTE;
      delete process.env.AVATAR_STORAGE_ROOT;

      // Act
      const session = sessionConfig();
      const auth = authConfig();
      const avatar = avatarConfig();

      // Assert
      expect(session.expireDay).toBe(7);
      expect(auth.saltRounds).toBe(10);
      expect(auth.passwordResetExpireMinute).toBe(15);
      expect(avatar.storageRoot).toBe('./storage/media');
    });

    it('限流與 TRUST_PROXY_HOPS 未設定時套用規格的預設值', () => {
      // Arrange: an existing .env.prod without the new keys must still boot.
      for (const key of rateLimitEnvKeys) delete process.env[key];
      delete process.env.TRUST_PROXY_HOPS;

      // Act
      const auth = authConfig();
      const app = appConfig();

      // Assert
      expect(auth.rateLimit).toEqual({
        loginEmailIp: { max: 5, windowSeconds: 900 },
        loginIp: { max: 50, windowSeconds: 900 },
        loginEmail: { max: 100, windowSeconds: 3600 },
        signupIp: { max: 20, windowSeconds: 3600 },
        forgetPasswordIp: { max: 20, windowSeconds: 3600 },
        forgetPasswordEmail: { max: 1, windowSeconds: 60 },
      });
      // 0 trusts no proxy header, so an unset value can never let clients spoof their IP.
      expect(app.trustProxyHops).toBe(0);
    });

    it.each([
      ['TRUST_PROXY_HOPS 為負數', 'TRUST_PROXY_HOPS', '-1'],
      ['TRUST_PROXY_HOPS 不是整數', 'TRUST_PROXY_HOPS', '1.5'],
      ['限流上限為 0', 'RATE_LIMIT_LOGIN_IP_MAX', '0'],
      ['限流視窗不是數字', 'RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS', 'one-hour'],
      ['密碼重設期限為 0', 'PASSWORD_RESET_EXPIRE_MINUTE', '0'],
      ['忘記密碼 IP 上限為 0', 'RATE_LIMIT_FORGET_PASSWORD_IP_MAX', '0'],
      [
        '忘記密碼 Email 視窗不是整數',
        'RATE_LIMIT_FORGET_PASSWORD_EMAIL_WINDOW_SECONDS',
        '1.5',
      ],
    ])('%s時 factory 丟出錯誤', (_case, key, value) => {
      // Arrange
      process.env[key] = value;

      // Act & Assert
      expect(() =>
        key === 'TRUST_PROXY_HOPS' ? appConfig() : authConfig(),
      ).toThrow();
    });

    it('選填的 SEQ_URL 未設定時 logger.seqUrl 為 undefined', () => {
      // Arrange
      delete process.env.SEQ_URL;

      // Act
      const logger = loggerConfig();

      // Assert
      expect(logger.seqUrl).toBeUndefined();
    });

    it.each([
      [
        '只設定一項',
        { GOOGLE_OAUTH_CLIENT_ID: googleOAuthEnv.GOOGLE_OAUTH_CLIENT_ID },
      ],
      [
        '只設定兩項',
        {
          GOOGLE_OAUTH_CLIENT_ID: googleOAuthEnv.GOOGLE_OAUTH_CLIENT_ID,
          GOOGLE_OAUTH_CLIENT_SECRET: googleOAuthEnv.GOOGLE_OAUTH_CLIENT_SECRET,
        },
      ],
    ])('Google OAuth %s時拒絕載入 auth namespace', (_case, values) => {
      // Arrange
      Object.assign(process.env, values);

      // Act & Assert
      expect(() => authConfig()).toThrow('必須一起設定');
    });

    it('Google OAuth 的 Redirect URI 必須使用 HTTP 或 HTTPS', () => {
      // Arrange
      Object.assign(process.env, googleOAuthEnv, {
        GOOGLE_OAUTH_REDIRECT_URI: 'ftp://localhost/auth/google/callback',
      });

      // Act & Assert
      expect(() => authConfig()).toThrow('GOOGLE_OAUTH_REDIRECT_URI');
    });

    it('環境變數不合法時 factory 丟出錯誤', () => {
      // Arrange
      process.env.REDIS_URL = 'http://localhost:6379';

      // Act & Assert
      expect(() => redisConfig()).toThrow();
    });
  });

  describe('ConfigModule 載入後', () => {
    it('ConfigService 以點路徑讀到轉型後的值', async () => {
      // Arrange
      Object.assign(process.env, googleOAuthEnv);
      const module = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({
            ignoreEnvFile: true,
            validate: (config) => envSchema.parse(config),
            load: configNamespaces,
          }),
        ],
      }).compile();
      const configService =
        module.get<ConfigService<AppConfig, true>>(ConfigService);

      // Act
      const expireDay = configService.get('session.expireDay', {
        infer: true,
      });
      const mail = configService.get('mail', { infer: true });
      const googleOAuth = configService.get('auth.googleOAuth', {
        infer: true,
      });

      // Assert
      expect(expireDay).toBe(7);
      expect(mail.smtpPort).toBe(465);
      expect(googleOAuth).toEqual({
        clientId: googleOAuthEnv.GOOGLE_OAUTH_CLIENT_ID,
        clientSecret: googleOAuthEnv.GOOGLE_OAUTH_CLIENT_SECRET,
        redirectUri: googleOAuthEnv.GOOGLE_OAUTH_REDIRECT_URI,
      });
      expect(configService.get('app.port', { infer: true })).toBe(4001);
      // A whole rule is read in one call and handed to RateLimitService as is.
      expect(
        configService.get('auth.rateLimit.loginIp', { infer: true }),
      ).toEqual({
        max: 21,
        windowSeconds: 22,
      });
      expect(configService.get('app.trustProxyHops', { infer: true })).toBe(1);
    });
  });
});
