import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouterView, type RouteLocationRaw } from 'vue-router';
import { i18n } from '@/i18n';
import router from '@/router';
import { getApiUrl } from '@/services/http';

vi.mock('@/views/projectView/ProjectView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/views/workspaceView/WorkspaceView.vue', () => ({ default: { template: '<div />' } }));
vi.mock('/img/google-logo.png', () => ({ default: 'google-logo.png' }));

describe('Google 授權入口', () => {
  let wrapper: VueWrapper | undefined;

  afterEach(() => {
    wrapper?.unmount();
    i18n.global.locale.value = 'zh-TW';
  });

  async function render(location: RouteLocationRaw) {
    await router.replace(location);
    wrapper = mount(RouterView, { global: { plugins: [createPinia(), router, i18n] } });
    return wrapper;
  }

  it('註冊頁和登入頁的 Google 連結使用相同的授權入口', async () => {
    const view = await render('/signup');
    const startUrl = getApiUrl('/auth/google/start');
    expect(view.get('a.signup__google-button').attributes('href')).toBe(startUrl);

    await router.replace('/login');
    await flushPromises();

    expect(view.get('a.login__google-button').attributes('href')).toBe(startUrl);
  });

  it.each([
    ['rate_limited', 'Google 登入嘗試次數過多，請稍後再試。'],
    ['unavailable', '目前無法完成 Google 登入，請稍後再試。'],
    ['invalid_state', '這次 Google 登入已失效，請重新點選「使用 Google 繼續」。'],
    ['cancelled', '你已取消 Google 授權。需要時可以再試一次。'],
    ['ineligible_email', '請使用已驗證的 Gmail 或 Google Workspace 信箱，或改用電子郵件註冊。'],
    ['use_password', '此電子郵件已註冊，請使用電子郵件和密碼登入。'],
    ['email_in_use', '此電子郵件已被使用，請使用原本的帳號登入。'],
  ])('登入頁收到 %s 時顯示對應提示', async (googleError, message) => {
    const view = await render({ name: 'login', query: { googleError } });

    const alert = view.get('.login__google-error');
    expect(view.get('[role="alert"]').text()).toBe(message);
    expect(view.get('a.login__google-button').attributes('aria-describedby')).toBe(
      alert.attributes('id'),
    );
  });

  it('英文介面使用現有 i18n 語言設定', async () => {
    i18n.global.locale.value = 'en';
    const view = await render({ name: 'login', query: { googleError: 'rate_limited' } });

    expect(view.get('[role="alert"]').text()).toBe(
      'Too many Google sign-in attempts. Try again later.',
    );
  });

  it('忽略未知或重複的錯誤參數', async () => {
    const view = await render({ name: 'login', query: { googleError: 'constructor' } });

    expect(view.find('.login__google-error').exists()).toBe(false);
    await router.replace({ name: 'login', query: { googleError: ['unavailable', 'cancelled'] } });
    await flushPromises();

    expect(view.find('.login__google-error').exists()).toBe(false);
    expect(view.get('a.login__google-button').attributes('aria-describedby')).toBeUndefined();
  });
});
