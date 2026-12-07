import { ApiCode, type ApiResponse, type FieldErrors } from '@kanban/contracts/api';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouterView } from 'vue-router';
import { i18n } from '@/i18n';
import router from '@/router';
import { confirmGoogleSignupApi, getGoogleSignupDraftApi } from '@/services/auth';
import { getApiUrl } from '@/services/http';
import { getUserInfoApi } from '@/services/user';
import { useUserStore } from '@/stores/user';

vi.mock('@/services/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/auth')>()),
  confirmGoogleSignupApi: vi.fn(),
  getGoogleSignupDraftApi: vi.fn(),
}));
vi.mock('@/services/user', () => ({ getUserInfoApi: vi.fn() }));
vi.mock('@/services/socket', () => ({
  ensureConnected: vi.fn(),
  onNotificationCreated: vi.fn(),
  offNotificationCreated: vi.fn(),
}));
vi.mock('@/views/projectView/ProjectView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/views/workspaceView/WorkspaceView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('/img/google-logo.png', () => ({ default: 'google-logo.png' }));

const success = <T>(data: T): ApiResponse<T> => ({
  code: ApiCode.Success,
  data,
  message: '',
  time: '',
  error: null,
});
const apiError = (
  status: number,
  code = ApiCode.RequestError,
  error: FieldErrors | null = null,
) => ({
  isAxiosError: true,
  response: { status, data: { ...success(null), code, error } },
});
const draft = { email: 'fixture@gmail.com', displayName: 'Google Name' };

describe('Google 註冊確認', () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getGoogleSignupDraftApi).mockResolvedValue(success(draft));
  });
  afterEach(() => wrapper?.unmount());

  async function render() {
    const pinia = createPinia();
    await router.replace('/signup/google');
    wrapper = mount(RouterView, {
      attachTo: document.body,
      global: { plugins: [pinia, router, i18n] },
    });
    await flushPromises();
    return { view: wrapper, pinia };
  }

  async function submit(view: VueWrapper) {
    await view.get('form').trigger('submit');
    await flushPromises();
  }

  it('公開讀取草稿、唯讀顯示 Email，並以 Google 名稱預填可編輯的欄位', async () => {
    const { view } = await render();

    const email = view.get<HTMLInputElement>('input[name="email"]');
    const name = view.get<HTMLInputElement>('input[name="displayName"]');
    expect(router.currentRoute.value.meta.public).toBe(true);
    expect(getGoogleSignupDraftApi).toHaveBeenCalledOnce();
    expect(getUserInfoApi).not.toHaveBeenCalled();
    expect(email.element.value).toBe(draft.email);
    expect(email.element.readOnly).toBe(true);
    expect(name.element.value).toBe(draft.displayName);
    expect(name.element.readOnly).toBe(false);
    expect(view.get<HTMLInputElement>('input[name="acceptedTerms"]').element.checked).toBe(false);
  });

  it('名稱或條款無效時提供欄位提示，且保留草稿不送出 POST', async () => {
    const { view } = await render();
    const name = view.get<HTMLInputElement>('input[name="displayName"]');
    const terms = view.get<HTMLInputElement>('input[name="acceptedTerms"]');
    await name.setValue('   ');

    await submit(view);

    expect(name.attributes('aria-invalid')).toBe('true');
    expect(terms.attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(name.element);
    expect(confirmGoogleSignupApi).not.toHaveBeenCalled();
  });

  it('只送修改後的名稱和條款，成功時重新確認 Session 並進工作區', async () => {
    const { view, pinia } = await render();
    vi.mocked(getUserInfoApi).mockRejectedValueOnce(apiError(401));
    await useUserStore(pinia).initializeUser();
    vi.mocked(getUserInfoApi).mockResolvedValueOnce(
      success({ email: draft.email, displayName: '新名稱', avatar: null }),
    );
    vi.mocked(confirmGoogleSignupApi).mockResolvedValueOnce(success(null));
    await view.get('input[name="displayName"]').setValue('  新名稱  ');
    await view.get('input[name="acceptedTerms"]').setValue(true);

    await submit(view);

    expect(confirmGoogleSignupApi).toHaveBeenCalledExactlyOnceWith({
      displayName: '新名稱',
      acceptedTerms: true,
    });
    expect(getUserInfoApi).toHaveBeenCalledTimes(2);
    expect(router.currentRoute.value.name).toBe('workspace');
  });

  it('確認時收到 409，顯示帳號衝突並提供返回登入的入口', async () => {
    const { view } = await render();
    await view.get('input[name="acceptedTerms"]').setValue(true);
    vi.mocked(confirmGoogleSignupApi).mockRejectedValueOnce(apiError(409));

    await submit(view);

    expect(view.get('h1').text()).toBe('此帳號已註冊');
    expect(document.activeElement).toBe(view.get('h1').element);
    expect(view.find('form').exists()).toBe(false);
    expect(view.get('a[href="/login"]').text()).toBe('返回登入');
  });

  it.each(['讀取', '送出'])('草稿%s時收到 410，提供重新使用 Google 登入的入口', async (step) => {
    if (step === '讀取') {
      vi.mocked(getGoogleSignupDraftApi).mockRejectedValueOnce(apiError(410));
    }
    const { view } = await render();
    if (step === '送出') {
      await view.get('input[name="acceptedTerms"]').setValue(true);
      vi.mocked(confirmGoogleSignupApi).mockRejectedValueOnce(apiError(410));
      await submit(view);
    }

    expect(view.get('h1').text()).toBe('Google 註冊已失效');
    expect(view.find('form').exists()).toBe(false);
    const retry = view.findAll('a').find((link) => link.text() === '重新使用 Google 登入');
    expect(retry?.attributes('href')).toBe(getApiUrl('/auth/google/start'));
  });

  it('後端回 400 時保留輸入，並將欄位錯誤帶回表單', async () => {
    const { view } = await render();
    const name = view.get<HTMLInputElement>('input[name="displayName"]');
    const terms = view.get<HTMLInputElement>('input[name="acceptedTerms"]');
    await name.setValue('使用者輸入的名稱');
    await terms.setValue(true);
    vi.mocked(confirmGoogleSignupApi).mockRejectedValueOnce(
      apiError(400, ApiCode.ValidationError, {
        displayName: { value: '使用者輸入的名稱', messages: ['請修改顯示名稱'] },
      }),
    );

    await submit(view);

    expect(view.get('[role="alert"]').text()).toBe('請修改顯示名稱');
    expect(name.element.value).toBe('使用者輸入的名稱');
    expect(terms.element.checked).toBe(true);
    expect(document.activeElement).toBe(name.element);
  });
});
