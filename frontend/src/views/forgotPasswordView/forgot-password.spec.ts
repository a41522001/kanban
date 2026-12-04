import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { RouterView } from 'vue-router';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import { i18n } from '@/i18n';
import router from '@/router';
import { forgotPasswordApi } from '@/services/auth';
import { getUserInfoApi } from '@/services/user';

vi.mock('@/services/auth', () => ({ forgotPasswordApi: vi.fn() }));
vi.mock('@/services/user', () => ({ getUserInfoApi: vi.fn() }));
vi.mock('@/services/socket', () => ({ ensureConnected: vi.fn() }));
vi.mock('@/views/projectView/ProjectView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/views/workspaceView/WorkspaceView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('/img/google-logo.png', () => ({ default: 'google-logo.png' }));

const response = (code: ApiCode, data: unknown = null) => ({
  code,
  data,
  message: '',
  time: '',
  error: null,
});
const accepted = { ...response(ApiCode.Success), data: null } satisfies ApiResponse<null>;

describe('忘記密碼申請', () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
  });

  const render = async (path = '/forgotPassword') => {
    await router.replace(path);
    wrapper = mount(RouterView, {
      attachTo: document.body,
      global: { plugins: [createPinia(), router, i18n] },
    });
    return wrapper;
  };

  it('從登入頁進入公開申請頁', async () => {
    const view = await render('/login');

    await view.get('a[href="/forgotPassword"]').trigger('click');
    await vi.dynamicImportSettled();
    await flushPromises();

    expect(view.get('h1').text()).toBe('忘記密碼');
    expect(getUserInfoApi).not.toHaveBeenCalled();
  });

  it('申請受理後顯示一致提示，修改 Email 時回到表單', async () => {
    vi.mocked(forgotPasswordApi).mockResolvedValueOnce(accepted);
    const view = await render();
    await view.get('input[type="email"]').setValue('member@example.com');

    await view.get('form').trigger('submit');
    await flushPromises();

    expect(forgotPasswordApi).toHaveBeenCalledWith({ email: 'member@example.com' });
    expect(view.get('h1').text()).toBe('申請已受理');
    expect(view.text()).toContain('若此信箱符合重設條件，我們會寄送重設連結。');
    expect(view.text()).not.toContain('member@example.com');
    expect(view.get('a[href="/login"]').text()).toBe('返回登入');
    expect(document.activeElement).toBe(view.get('h1').element);

    await view.get('button[type="button"]').trigger('click');
    await flushPromises();
    expect(view.get('input').element.value).toBe('member@example.com');
    expect(document.activeElement).toBe(view.get('input[type="email"]').element);
  });

  it('依照 429 的秒數倒數，保留 Email 並阻止重複送出', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.mocked(forgotPasswordApi).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 429, data: response(ApiCode.RequestError, { retryAfterSeconds: 2 }) },
    });
    const view = await render();
    await view.get('input[type="email"]').setValue('member@example.com');

    await view.get('form').trigger('submit');
    await flushPromises();

    expect(view.get('[role="timer"]').text()).toContain('00:02');
    expect(view.get('button').element.disabled).toBe(true);
    expect(view.get('input').element.value).toBe('member@example.com');

    await view.get('form').trigger('submit');
    expect(forgotPasswordApi).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    await flushPromises();

    expect(view.find('[role="timer"]').exists()).toBe(false);
    expect(view.get('button').element.disabled).toBe(false);
  });

  it('欄位錯誤會標示在 Email 欄位下方，修正前不送出 API', async () => {
    const view = await render();
    const input = view.get('input[type="email"]');
    await input.setValue('not-an-email');

    await view.get('form').trigger('submit');
    await flushPromises();

    expect(forgotPasswordApi).not.toHaveBeenCalled();
    expect(input.attributes('aria-invalid')).toBe('true');
    expect(view.get('[role="alert"]').attributes('id')).toBe(input.attributes('aria-describedby'));
    expect(document.activeElement).toBe(input.element);
  });
});
