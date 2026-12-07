import {
  Controller,
  Get,
  Res,
  Req,
  Query,
  Logger,
  HttpStatus,
  Header,
  Body,
  Post,
  HttpCode,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '@/config';
import { getCookieOptions } from '@/common/utils/cookie';
import { GoogleAuthService } from './googleAuth.service';
import type { Response, Request } from 'express';
import { getClientIp } from '@/common/utils';
import type { TokenPayload } from 'google-auth-library';
import { RateLimitService } from '@/infrastructure/redis/rateLimit.service';
import { ApiCode, type ApiResult } from '@kanban/contracts/api';
import { AppException } from '@/common/exceptions/app.exception';
import { ConfirmGoogleSignupDto } from './dto/confirm-google-signup.dto';
@Controller('auth/google')
export class GoogleAuthController {
  private readonly logger = new Logger(GoogleAuthController.name);
  constructor(
    private readonly googleAuthService: GoogleAuthService,
    private readonly rateLimitService: RateLimitService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  @Get('start')
  async start(@Req() req: Request, @Res() res: Response): Promise<void> {
    const rateLimit = await this.rateLimitService.hitGoogleOAuthStart(
      getClientIp(req),
    );

    if (!rateLimit.allowed) {
      this.redirectToLogin(res, 'rate_limited');
      return;
    }

    const authorization =
      await this.googleAuthService.createAuthorizationRequest();

    if (!authorization) {
      this.redirectToLogin(res, 'unavailable');
      return;
    }

    res.cookie('googleOAuthState', authorization.state, {
      ...getCookieOptions(this.configService),
      sameSite: 'lax',
      maxAge: authorization.maxAgeMs,
    });

    res.redirect(302, authorization.url);
  }

  @Get('callback')
  async callback(
    @Query('state') state: unknown,
    @Query('code') code: unknown,
    @Query('error') googleError: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const cookieState: unknown = req.cookies?.googleOAuthState;

    if (
      typeof state !== 'string' ||
      state.length === 0 ||
      typeof cookieState !== 'string' ||
      state !== cookieState
    ) {
      this.redirectToLogin(res, 'invalid_state');
      return;
    }

    const codeVerifier =
      await this.googleAuthService.consumeAuthorizationState(state);

    res.clearCookie('googleOAuthState', {
      ...getCookieOptions(this.configService),
      sameSite: 'lax',
    });

    if (codeVerifier === null) {
      this.redirectToLogin(res, 'invalid_state');
      return;
    }

    if (googleError === 'access_denied') {
      this.redirectToLogin(res, 'cancelled');
      return;
    }

    if (
      googleError !== undefined ||
      typeof code !== 'string' ||
      code.length === 0
    ) {
      this.redirectToLogin(res, 'unavailable');
      return;
    }

    const idToken = await this.googleAuthService.exchangeCodeForIdToken(
      code,
      codeVerifier,
    );

    if (idToken === null) {
      this.redirectToLogin(res, 'unavailable');
      return;
    }

    const identity = await this.googleAuthService.verifyGoogleIdToken(idToken);
    if (identity === null) {
      this.redirectToLogin(res, 'unavailable');
      return;
    }

    let sessionId: string | null;

    try {
      sessionId = await this.googleAuthService.loginExistingGoogleAccount(
        identity.sub,
      );
      if (sessionId === null) {
        await this.redirectToGoogleSignup(identity, res);
        return;
      }
    } catch {
      this.logger.error('Google 帳號查詢或 Session 簽發失敗');
      this.redirectToLogin(res, 'unavailable');
      return;
    }

    const expireDay = this.configService.get('session.expireDay', {
      infer: true,
    });
    const frontendUrl = this.configService.get('app.frontendUrl', {
      infer: true,
    });
    const workspaceUrl = new URL('/workspace', frontendUrl);

    res.cookie('sessionId', sessionId, {
      ...getCookieOptions(this.configService),
      maxAge: expireDay * 24 * 60 * 60 * 1000,
    });

    res.redirect(302, workspaceUrl.toString());
  }

  private redirectToLogin(
    res: Response,
    googleError:
      | 'rate_limited'
      | 'unavailable'
      | 'invalid_state'
      | 'cancelled'
      | 'ineligible_email'
      | 'use_password'
      | 'email_in_use',
  ): void {
    const frontendUrl = this.configService.get('app.frontendUrl', {
      infer: true,
    });
    const loginUrl = new URL('/login', frontendUrl);
    loginUrl.searchParams.set('googleError', googleError);

    res.redirect(302, loginUrl.toString());
  }

  private async redirectToGoogleSignup(
    identity: TokenPayload,
    res: Response,
  ): Promise<void> {
    const draft = await this.googleAuthService.createSignupDraft(identity);

    if (draft.status !== 'created') {
      this.redirectToLogin(res, draft.status);
      return;
    }

    const frontendUrl = this.configService.get('app.frontendUrl', {
      infer: true,
    });
    const signupUrl = new URL('/signup/google', frontendUrl);

    res.cookie('googleSignupDraft', draft.draftId, {
      ...getCookieOptions(this.configService),
      sameSite: 'lax',
      maxAge: draft.maxAgeMs,
    });

    res.redirect(302, signupUrl.toString());
  }

  @Get('signup')
  @Header('Cache-Control', 'no-store')
  async getSignupDraft(
    @Req() req: Request,
  ): Promise<ApiResult<{ email: string; displayName: string }>> {
    const draftId: unknown = req.cookies?.googleSignupDraft;

    const draft =
      typeof draftId === 'string' && /^[A-Za-z0-9_-]{43}$/.test(draftId)
        ? await this.googleAuthService.getSignupDraft(draftId)
        : null;

    if (draft === null) {
      throw new AppException({
        status: HttpStatus.GONE,
        code: ApiCode.RequestError,
        message: 'Google 註冊草稿已失效，請重新使用 Google 登入',
      });
    }

    return {
      data: {
        email: draft.email,
        displayName: draft.displayName,
      },
    };
  }

  @Post('signup')
  @HttpCode(HttpStatus.CREATED)
  async confirmGoogleSignup(
    @Body() dto: ConfirmGoogleSignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ApiResult<void>> {
    const draftId: unknown = req.cookies?.googleSignupDraft;

    const draft =
      typeof draftId === 'string' && /^[A-Za-z0-9_-]{43}$/.test(draftId)
        ? await this.googleAuthService.consumeSignupDraft(draftId)
        : null;

    if (draft === null) {
      throw new AppException({
        status: HttpStatus.GONE,
        code: ApiCode.RequestError,
        message: 'Google 註冊草稿已失效，請重新使用 Google 登入',
      });
    }
    res.clearCookie('googleSignupDraft', {
      ...getCookieOptions(this.configService),
      sameSite: 'lax',
    });

    const sessionId = await this.googleAuthService.completeSignup(
      draft,
      dto.displayName,
    );

    const expireDay = this.configService.get('session.expireDay', {
      infer: true,
    });

    res.cookie('sessionId', sessionId, {
      ...getCookieOptions(this.configService),
      maxAge: expireDay * 24 * 60 * 60 * 1000,
    });
    return { message: '註冊成功' };
  }
}
