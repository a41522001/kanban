import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { RouterView } from 'vue-router';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import { i18n } from '@/i18n';
import router from '@/router';
import { resetPasswordApi } from '@/services/auth';
import { getUserInfoApi } from '@/services/user';

vi.mock('@/services/auth', () => ({ resetPasswordApi: vi.fn(), forgotPasswordApi: vi.fn() }));
vi.mock('@/services/user', () => ({ getUserInfoApi: vi.fn() }));
vi.mock('@/services/socket', () => ({ ensureConnected: vi.fn() }));
vi.mock('@/views/projectView/ProjectView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/views/workspaceView/WorkspaceView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('/img/google-logo.png', () => ({ default: 'google-logo.png' }));

const token = '00000000-0000-4000-8000-000000000001';
const success = {
  code: ApiCode.Success,
  data: null,
  message: '',
  time: '',
  error: null,
} satisfies ApiResponse<null>;
const apiError = (status: number, code: ApiCode) => ({
  isAxiosError: true,
  response: { status, data: { ...success, code } },
});

describe('重設密碼', () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => vi.resetAllMocks());
  afterEach(() => wrapper?.unmount());

  const render = async (path = `/resetPassword/${token}`) => {
    await router.replace(path);
    wrapper = mount(RouterView, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, i18n] },
    });
    return wrapper;
  };

  const fill = async (view: VueWrapper, password = 'test-password', confirmation = password) => {
    await view.get('input[name="password"]').setValue(password);
    await view.get('input[name="confirmPassword"]').setValue(confirmation);
  };

  const submit = async (view: VueWrapper) => {
    await view.get('form').trigger('submit');
    await flushPromises();
  };

  it.each(['/resetPassword', '/resetPassword/malformed'])(
    '開啟 %s 顯示連結失效，無須登入',
    async (path) => {
      const view = await render(path);

      expect(view.get('h1').text()).toBe('此重設連結已無法使用');
      expect(view.find('form').exists()).toBe(false);
      expect(router.currentRoute.value.meta.public).toBe(true);
      expect(getUserInfoApi).not.toHaveBeenCalled();
      expect(resetPasswordApi).not.toHaveBeenCalled();
    },
  );

  it('確認密碼不一致時將焦點移到欄位，且不發出 API 請求', async () => {
    const view = await render();
    await fill(view, 'test-password', 'different-password');

    await submit(view);

    const confirmation = view.get('input[name="confirmPassword"]');
    expect(view.get('[role="alert"]').text()).toBe('兩次輸入的密碼不一致');
    expect(confirmation.attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(confirmation.element);
    expect(resetPasswordApi).not.toHaveBeenCalled();
  });

  it('只送 token 與原樣的新密碼，成功後可返回登入', async () => {
    vi.mocked(resetPasswordApi).mockResolvedValueOnce(success);
    const view = await render();
    const password = ' new-password! ';
    await fill(view, password);

    expect(resetPasswordApi).not.toHaveBeenCalled();
    await submit(view);

    expect(resetPasswordApi).toHaveBeenCalledExactlyOnceWith({ token, password });
    expect(view.get('h1').text()).toBe('密碼已重設');
    expect(document.activeElement).toBe(view.get('h1').element);
    expect(view.find('form').exists()).toBe(false);

    await view.get('a[href="/login"]').trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('login');
  });

  it('收到 2011 時顯示失效狀態並可前往重新申請', async () => {
    vi.mocked(resetPasswordApi).mockRejectedValueOnce(
      apiError(400, ApiCode.PasswordResetTokenInvalid),
    );
    const view = await render();
    await fill(view);

    await submit(view);

    expect(view.get('h1').text()).toBe('此重設連結已無法使用');
    expect(view.find('form').exists()).toBe(false);
    await view.get('a[href="/forgotPassword"]').trigger('click');
    await vi.dynamicImportSettled();
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('forgotPassword');
  });

  it('收到 503 時保留已輸入的密碼，讓使用者重試', async () => {
    vi.mocked(resetPasswordApi)
      .mockRejectedValueOnce(apiError(503, ApiCode.RequestError))
      .mockResolvedValueOnce(success);
    const view = await render();
    await fill(view);

    await submit(view);

    expect(view.get('[role="alert"]').text()).toBe('帳號處理中，請稍後再試。');
    expect(view.findAll('input').map((field) => field.element.value)).toEqual([
      'test-password',
      'test-password',
    ]);
    expect(view.get('button').element.disabled).toBe(false);

    await submit(view);
    expect(view.get('h1').text()).toBe('密碼已重設');
  });
});
