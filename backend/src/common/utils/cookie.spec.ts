import type { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { AppConfig } from '@/config';
import { clearCookie, getCookieOptions } from './cookie';

const createConfigService = (nodeEnv: string) =>
  ({
    get: jest.fn((key: string) =>
      key === 'app.nodeEnv' ? nodeEnv : undefined,
    ),
  }) as unknown as ConfigService<AppConfig, true>;

describe('cookie utils', () => {
  describe('getCookieOptions', () => {
    it('production 環境應啟用 secure 並使用 sameSite lax', () => {
      const configService = createConfigService('production');

      expect(getCookieOptions(configService)).toEqual({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
    });

    it('非 production 環境應關閉 secure 並使用 sameSite lax', () => {
      const configService = createConfigService('development');

      expect(getCookieOptions(configService)).toEqual({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
      });
    });
  });

  describe('clearCookie', () => {
    it('應以與 getCookieOptions 一致的屬性清除指定 Cookie', () => {
      const configService = createConfigService('production');
      const clearCookieMock = jest.fn();
      const response = {
        clearCookie: clearCookieMock,
      } as unknown as Response;

      clearCookie(configService, response, 'sessionId');

      expect(clearCookieMock).toHaveBeenCalledTimes(1);
      expect(clearCookieMock).toHaveBeenCalledWith('sessionId', {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
      });
    });
  });
});
