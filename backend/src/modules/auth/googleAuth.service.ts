import { createHash, randomBytes } from 'node:crypto';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { redisKeys } from '@/infrastructure/redis/redis.keys';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { z } from 'zod';
import { UserService } from '@/modules/user/user.service';
import { SessionService } from '@/modules/session/session.service';
import { isEmail, maxLength } from 'class-validator';
import { Prisma } from '@/generated/prisma/client';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
const STATE_TTL_SECONDS = 5 * 60;
const googleTokenResponseSchema = z.object({
  id_token: z.string().min(1),
});
const SIGNUP_DRAFT_TTL_SECONDS = 10 * 60;
export type GoogleSignupDraftError =
  'ineligible_email' | 'use_password' | 'email_in_use';

type GoogleSignupDraftResult =
  | { status: 'created'; draftId: string; maxAgeMs: number }
  | { status: GoogleSignupDraftError };
const googleSignupDraftSchema = z.object({
  googleSub: z.string().min(1),
  email: z.string().refine((email) => isEmail(email) && maxLength(email, 320)),
  displayName: z.string().refine((name) => maxLength(name, 100)),
});
@Injectable()
export class GoogleAuthService {
  private readonly logger = new Logger(GoogleAuthService.name);
  private readonly googleClient = new OAuth2Client({
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  });
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly redisService: RedisService,
    private readonly userService: UserService,
    private readonly sessionService: SessionService,
  ) {}

  async createAuthorizationRequest() {
    const googleOAuth = this.configService.get('auth.googleOAuth', {
      infer: true,
    });

    if (
      !googleOAuth.clientId ||
      !googleOAuth.clientSecret ||
      !googleOAuth.redirectUri
    ) {
      return null;
    }

    const state = randomBytes(32).toString('base64url');
    const codeVerifier = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    await this.redisService
      .getClient()
      .set(redisKeys.googleOAuthState(state), codeVerifier, {
        EX: STATE_TTL_SECONDS,
      });

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: googleOAuth.clientId,
      redirect_uri: googleOAuth.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    }).toString();

    return {
      state,
      url: url.toString(),
      maxAgeMs: STATE_TTL_SECONDS * 1000,
    };
  }

  async consumeAuthorizationState(state: string): Promise<string | null> {
    const client = this.redisService.getClient();
    return client.getDel(redisKeys.googleOAuthState(state));
  }

  async exchangeCodeForIdToken(
    code: string,
    codeVerifier: string,
  ): Promise<string | null> {
    const { clientId, clientSecret, redirectUri } = this.configService.get(
      'auth.googleOAuth',
      { infer: true },
    );

    if (!clientId || !clientSecret || !redirectUri) {
      return null;
    }

    const body = new URLSearchParams({
      code,
      code_verifier: codeVerifier,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });

    try {
      const response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        this.logger.warn(
          { httpStatus: response.status },
          'Google OAuth 換 token 失敗',
        );
        return null;
      }

      const payload: unknown = await response.json();
      return googleTokenResponseSchema.parse(payload).id_token;
    } catch {
      this.logger.warn('Google OAuth token 請求或回應解析失敗');
      return null;
    }
  }

  async verifyGoogleIdToken(idToken: string): Promise<TokenPayload | null> {
    const { clientId } = this.configService.get('auth.googleOAuth', {
      infer: true,
    });

    if (!clientId) {
      return null;
    }

    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: clientId,
      });

      const payload = ticket.getPayload();

      if (
        !payload ||
        typeof payload.sub !== 'string' ||
        payload.sub.trim().length === 0 ||
        !Number.isFinite(payload.exp) ||
        payload.exp <= Math.floor(Date.now() / 1000)
      ) {
        return null;
      }

      return payload;
    } catch {
      this.logger.warn('Google ID token 驗證失敗');
      return null;
    }
  }

  async loginExistingGoogleAccount(googleSub: string): Promise<string | null> {
    const user = await this.userService.getGoogleUserBySub(googleSub);
    if (user === null) {
      return null;
    }
    return this.sessionService.saveCurrentSession(user.id);
  }

  async createSignupDraft(
    identity: TokenPayload,
  ): Promise<GoogleSignupDraftResult> {
    if (
      identity.email_verified !== true ||
      typeof identity.email !== 'string'
    ) {
      return { status: 'ineligible_email' };
    }

    const email = identity.email.trim().toLowerCase();
    const isGmail = email.endsWith('@gmail.com');
    const isWorkspace =
      typeof identity.hd === 'string' && identity.hd.trim().length > 0;

    if (
      !isEmail(email) ||
      !maxLength(email, 320) ||
      (!isGmail && !isWorkspace)
    ) {
      return { status: 'ineligible_email' };
    }

    const existingUser = await this.userService.getByEmail(email);

    if (existingUser?.authProvider === 'LOCAL') {
      return { status: 'use_password' };
    }

    if (existingUser) {
      return { status: 'email_in_use' };
    }

    const name = typeof identity.name === 'string' ? identity.name.trim() : '';
    const draft = {
      googleSub: identity.sub,
      email,
      displayName: maxLength(name, 100) ? name : '',
    };

    const draftId = randomBytes(32).toString('base64url');
    const key = redisKeys.googleSignupDraft(draftId);
    await this.redisService
      .getClient()
      .multi()
      .hSet(key, draft)
      .expire(key, SIGNUP_DRAFT_TTL_SECONDS)
      .exec();

    return {
      status: 'created',
      draftId,
      maxAgeMs: SIGNUP_DRAFT_TTL_SECONDS * 1000,
    };
  }

  async getSignupDraft(
    draftId: string,
  ): Promise<z.infer<typeof googleSignupDraftSchema> | null> {
    const fields = await this.redisService
      .getClient()
      .hGetAll(redisKeys.googleSignupDraft(draftId));

    const result = googleSignupDraftSchema.safeParse(fields);
    return result.success ? result.data : null;
  }

  async consumeSignupDraft(
    draftId: string,
  ): Promise<z.infer<typeof googleSignupDraftSchema> | null> {
    const key = redisKeys.googleSignupDraft(draftId);
    const [fields, deletedCount]: unknown[] = await this.redisService
      .getClient()
      .multi()
      .hGetAll(key)
      .del(key)
      .exec();

    if (deletedCount !== 1) {
      return null;
    }

    const result = googleSignupDraftSchema.safeParse(fields);
    return result.success ? result.data : null;
  }

  async completeSignup(
    draft: z.infer<typeof googleSignupDraftSchema>,
    displayName: string,
  ): Promise<string> {
    let userId: string;

    try {
      const user = await this.userService.createUser({
        authProvider: 'GOOGLE',
        email: draft.email,
        googleSub: draft.googleSub,
        displayName,
        passwordHash: null,
        emailVerifiedAt: new Date(),
      });

      userId = user.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new AppException({
          status: HttpStatus.CONFLICT,
          code: ApiCode.RequestError,
          message: '此信箱或 Google 帳號已註冊，請使用原本的方式登入',
        });
      }

      throw error;
    }

    return this.sessionService.saveCurrentSession(userId);
  }
}
