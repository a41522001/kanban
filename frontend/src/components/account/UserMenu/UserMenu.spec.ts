import { ApiCode, type ApiResponse, type FieldErrors } from '@kanban/contracts/api';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError, AxiosHeaders } from 'axios';
import { createPinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import { i18n } from '@/i18n';
import api from '@/services/http';
import { useUserStore } from '@/stores/user';
import UserMenu from './UserMenu.vue';

vi.mock('@/services/http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/http')>()),
  default: vi.fn<typeof api>(),
}));
vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const user = {
  email: 'user@example.com',
  displayName: '原本的名稱',
  avatar: { smallUrl: null, mediumUrl: '/avatar.webp', largeUrl: null },
};

type HttpResponse = Awaited<ReturnType<typeof api>>;

const responseData = <T>(data: T): ApiResponse<T> => ({
  code: ApiCode.Success,
  data,
  message: 'ok',
  time: '',
  error: null,
});

const savedResponse = (displayName: string): HttpResponse => ({
  data: responseData({ displayName }),
  status: 200,
  statusText: 'OK',
  headers: {},
  config: { headers: new AxiosHeaders() },
});

const validationError = (error: FieldErrors) =>
  new AxiosError('Bad request', undefined, undefined, undefined, {
    status: 400,
    statusText: 'Bad request',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { ...responseData(null), code: ApiCode.ValidationError, error },
  });

describe('使用者選單修改顯示名稱', () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    vi.resetAllMocks();
    i18n.global.locale.value = 'zh-TW';
  });

  afterEach(() => wrapper?.unmount());

  async function render() {
    const pinia = createPinia();
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { render: () => null } }],
    });
    await router.push('/');
    const store = useUserStore(pinia);
    store.user = { ...user };
    const host = defineComponent({
      setup: () => () => (store.user ? h(UserMenu, { user: store.user }) : null),
    });
    const view = mount(host, {
      attachTo: document.body,
      global: { plugins: [pinia, router, i18n], stubs: { AvatarSettingsDialog: true } },
    });
    wrapper = view;
    const trigger = view.get<HTMLButtonElement>('button[aria-label="開啟帳號選單"]');
    return { store, trigger };
  }

  const page = new DOMWrapper(document.body);
  const menu = () => page.get('[role="menu"]');
  const dialog = () => page.get('[role="dialog"]');
  const nameInput = () => dialog().get<HTMLInputElement>('[name="displayName"]');

  async function openEditor() {
    const item = menu()
      .findAll('[role="menuitem"]')
      .find((entry) => entry.text() === '修改顯示名稱');
    if (!item) throw new Error('找不到修改顯示名稱入口');
    await item.trigger('click');
    await flushPromises();
  }

  async function submit() {
    await dialog().get('form').trigger('submit');
    await flushPromises();
  }

  it('從選單開啟、預填目前名稱，儲存後立即顯示 API 回傳的名稱', async () => {
    vi.mocked(api).mockResolvedValue(savedResponse('伺服器儲存的名稱'));
    const { store, trigger } = await render();
    trigger.element.focus();
    await trigger.trigger('click');
    expect(menu().text()).toContain(user.displayName);
    await openEditor();

    expect(nameInput().element.value).toBe(user.displayName);
    await nameInput().setValue('  新的顯示名稱  ');
    await submit();

    expect(api).toHaveBeenCalledExactlyOnceWith({
      url: '/user/display-name',
      method: 'patch',
      data: { displayName: '新的顯示名稱' },
    });
    expect(store.user).toEqual({ ...user, displayName: '伺服器儲存的名稱' });
    expect(toast.success).toHaveBeenCalledWith('顯示名稱已更新');
    await vi.waitFor(() => expect(page.find('[role="dialog"]').exists()).toBe(false));
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger.element));
    await trigger.trigger('click');
    expect(menu().text()).toContain('伺服器儲存的名稱');
  });

  it.each([
    ['   ', '此欄位為必填'],
    ['字'.repeat(101), '名稱不可超過 100 個字元'],
  ])('名稱不符合限制時顯示欄位提示', async (name, message) => {
    const { store, trigger } = await render();
    await trigger.trigger('click');
    await openEditor();
    await nameInput().setValue(name);
    await submit();

    expect(dialog().get('[role="alert"]').text()).toBe(message);
    expect(nameInput().attributes('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(nameInput().element);
    expect(api).not.toHaveBeenCalled();
    expect(store.user?.displayName).toBe(user.displayName);
  });

  it('後端回欄位錯誤時保留輸入，修正後可以再次儲存', async () => {
    vi.mocked(api)
      .mockRejectedValueOnce(
        validationError({ displayName: { value: '未儲存的名稱', messages: ['請修改顯示名稱'] } }),
      )
      .mockResolvedValueOnce(savedResponse('修正後的名稱'));
    const { store, trigger } = await render();
    await trigger.trigger('click');
    await openEditor();
    await nameInput().setValue('未儲存的名稱');
    await submit();

    expect(dialog().get('[role="alert"]').text()).toBe('請修改顯示名稱');
    expect(nameInput().element.value).toBe('未儲存的名稱');
    expect(store.user?.displayName).toBe(user.displayName);
    await nameInput().setValue('修正後的名稱');
    expect(dialog().find('[role="alert"]').exists()).toBe(false);
    await submit();

    expect(api).toHaveBeenCalledTimes(2);
    expect(store.user?.displayName).toBe('修正後的名稱');
  });

  it('儲存中防止重複送出，一般錯誤保留輸入並顯示提示', async () => {
    let rejectRequest!: (error: Error) => void;
    const pending = new Promise<HttpResponse>((_, reject) => {
      rejectRequest = reject;
    });
    vi.mocked(api).mockReturnValueOnce(pending);
    const { store, trigger } = await render();
    await trigger.trigger('click');
    await openEditor();
    await nameInput().setValue('尚未儲存');
    await submit();
    await submit();

    expect(api).toHaveBeenCalledTimes(1);
    expect(dialog().get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(true);
    rejectRequest(new Error('Request failed'));
    await flushPromises();

    expect(toast.error).toHaveBeenCalledWith('目前無法完成請求，請稍後再試。');
    expect(nameInput().element.value).toBe('尚未儲存');
    expect(store.user?.displayName).toBe(user.displayName);
    expect(dialog().get<HTMLButtonElement>('button[type="submit"]').element.disabled).toBe(false);
  });
});
