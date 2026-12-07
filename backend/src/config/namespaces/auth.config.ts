import { registerAs } from '@nestjs/config';
import { getValidatedEnv } from '../env';

/** 密碼雜湊、帳號驗證、密碼重設及限流規則。寄信方式見 mail namespace。 */
export const authConfig = registerAs('auth', () => {
  const env = getValidatedEnv();

  return {
    saltRounds: env.SALT_ROUNDS,
    verifyMailExpireMinute: env.VERIFY_MAIL_EXPIRE_MINUTE,
    passwordResetExpireMinute: env.PASSWORD_RESET_EXPIRE_MINUTE,
    rateLimitVerifyEmailSeconds: env.RATE_LIMIT_VERIFY_EMAIL_SECONDS,
    rateLimit: {
      loginEmailIp: {
        max: env.RATE_LIMIT_LOGIN_EMAIL_IP_MAX,
        windowSeconds: env.RATE_LIMIT_LOGIN_EMAIL_IP_WINDOW_SECONDS,
      },
      loginIp: {
        max: env.RATE_LIMIT_LOGIN_IP_MAX,
        windowSeconds: env.RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS,
      },
      loginEmail: {
        max: env.RATE_LIMIT_LOGIN_EMAIL_MAX,
        windowSeconds: env.RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS,
      },
      signupIp: {
        max: env.RATE_LIMIT_SIGNUP_IP_MAX,
        windowSeconds: env.RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS,
      },
      forgetPasswordIp: {
        max: env.RATE_LIMIT_FORGET_PASSWORD_IP_MAX,
        windowSeconds: env.RATE_LIMIT_FORGET_PASSWORD_IP_WINDOW_SECONDS,
      },
      forgetPasswordEmail: {
        max: env.RATE_LIMIT_FORGET_PASSWORD_EMAIL_MAX,
        windowSeconds: env.RATE_LIMIT_FORGET_PASSWORD_EMAIL_WINDOW_SECONDS,
      },
    },
    googleOAuth: {
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
    },
  };
});
