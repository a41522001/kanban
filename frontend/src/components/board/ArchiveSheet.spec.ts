import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCode } from '@kanban/contracts/api';
import { toast } from 'vue-sonner';
import {
  getArchivedCardsApi,
  getArchivedColumnsApi,
  restoreColumnApi,
  restoreCardApi,
} from '@/services/board';
import ArchiveSheet from './ArchiveSheet.vue';

vi.mock('@/services/board', () => ({
  getArchivedCardsApi: vi.fn<typeof getArchivedCardsApi>(),
  getArchivedColumnsApi: vi.fn<typeof getArchivedColumnsApi>(),
  restoreCardApi: vi.fn<typeof restoreCardApi>(),
  restoreColumnApi: vi.fn<typeof restoreColumnApi>(),
}));

vi.mock('vue-sonner', () => ({
  toast: { info: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() },
}));

enableAutoUnmount(afterEach);

const columns = vi.mocked(getArchivedColumnsApi);
const cards = vi.mocked(getArchivedCardsApi);
const column = {
  id: 'column-1',
  title: '待檢查',
  version: 2,
  colorKey: 'mint',
  archivedAt: '2026-12-13T08:40:00.000Z',
  activeCardCount: 3,
} as const;
const card = {
  id: 'card-1',
  title: '準備文件',
  archivedAt: column.archivedAt,
  version: 5,
  column: { ...column, archived: false },
};
const success = <T>(data: T) => ({
  code: ApiCode.Success,
  message: 'ok',
  error: null,
  time: '',
  data,
});
const page = <T>(items: T[], nextCursor: string | null = null) => success({ items, nextCursor });
const pendingResponse = <T>() => {
  let resolve!: (response: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
const pendingColumns = () => pendingResponse<Awaited<ReturnType<typeof getArchivedColumnsApi>>>();
const restoredColumn = {
  changed: true as const,
  boardRevision: '4',
  column: { ...column, cards: [], version: 3, position: 2048 },
};
const apiError = (code: ApiCode) => ({
  isAxiosError: true,
  response: {
    status: code === ApiCode.ResourceNotFound ? 404 : 409,
    data: { code, message: 'error', time: '' },
  },
});

const mountSheet = async () => {
  const wrapper = mount(ArchiveSheet, {
    props: { projectId: 'project-1', refreshKey: 0 },
    attachTo: document.body,
  });
  await flushPromises();
  const dialog = new DOMWrapper(document.body).get('[role="dialog"]');
  return { wrapper, dialog };
};

describe('ArchiveSheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(restoreColumnApi).mockReset();
    vi.mocked(restoreCardApi).mockReset();
    columns.mockReset().mockResolvedValue(page([column]));
    cards.mockReset().mockResolvedValue(page([]));
  });
  afterEach(() => vi.useRealTimers());

  it('只查目前分頁，切到卡片後清空搜尋並忽略晚到的欄位回應', async () => {
    const pending = pendingColumns();
    columns.mockReturnValueOnce(pending.promise);
    cards.mockResolvedValueOnce(page([{ ...card, column: { ...column, archived: true } }]));
    const { dialog } = await mountSheet();
    expect(dialog.text()).toContain('載入中');
    expect(cards).not.toHaveBeenCalled();
    await dialog.get('input').setValue('文件');
    await dialog.get('[role="tab"][aria-selected="false"]').trigger('mousedown', { button: 0 });
    await flushPromises();
    expect(cards).toHaveBeenCalledWith({ projectId: 'project-1' });
    expect(dialog.get<HTMLInputElement>('input').element.value).toBe('');
    pending.resolve(page([column]));
    await flushPromises();
    expect(dialog.text()).toContain('準備文件');
    expect(dialog.text()).toContain('原欄位已封存');
    expect(dialog.get<HTMLButtonElement>('li button').element.disabled).toBe(true);
    expect(restoreCardApi).not.toHaveBeenCalled();
    expect(dialog.text()).toContain(column.title);
    expect(dialog.text()).not.toContain('3 張卡片');
  });

  it('搜尋去除前後空白並等 300ms，舊回應不能蓋過新搜尋', async () => {
    const { dialog } = await mountSheet();
    expect(dialog.text()).toContain('3 張卡片');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = pendingColumns();
    columns.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(page([]));
    await dialog.get('input').setValue(' 檢查 ');
    await vi.advanceTimersByTimeAsync(299);
    expect(columns).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(columns).toHaveBeenLastCalledWith({ projectId: 'project-1', keyword: '檢查' });
    await dialog.get('input').setValue('其他');
    await vi.advanceTimersByTimeAsync(300);
    pending.resolve(page([column]));
    await flushPromises();
    expect(dialog.text()).toContain('找不到符合的結果');
    expect(dialog.text()).not.toContain(column.title);
    await dialog.get('input').setValue('');
    await flushPromises();
    expect(dialog.text()).toContain(column.title);
  });

  it('載入更多失敗保留第一頁，重試後背景更新依新游標重取兩頁', async () => {
    const second = { ...column, id: 'column-2', title: '已完成' };
    columns
      .mockResolvedValueOnce(page([column], 'old'))
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(page([second]))
      .mockResolvedValueOnce(page([second], 'new'))
      .mockResolvedValueOnce(page([{ ...column, title: '待驗收' }]));
    const { dialog, wrapper } = await mountSheet();
    await dialog.get('[role="tabpanel"] div[aria-busy] > button').trigger('click');
    await flushPromises();
    expect(dialog.text()).toContain(column.title);
    await dialog.get('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(columns).toHaveBeenLastCalledWith({ projectId: 'project-1', cursor: 'old' });
    expect(dialog.findAll('li')).toHaveLength(2);
    await wrapper.setProps({ refreshKey: 1 });
    await flushPromises();
    expect(columns).toHaveBeenNthCalledWith(4, { projectId: 'project-1' });
    expect(columns).toHaveBeenLastCalledWith({ projectId: 'project-1', cursor: 'new' });
    expect(dialog.findAll('h3').map((row) => row.text())).toEqual(['已完成', '待驗收']);
    expect(dialog.text()).not.toContain('載入更多');
  });

  it('背景更新失敗仍顯示原清單，重試後能更新為空狀態', async () => {
    const { wrapper, dialog } = await mountSheet();
    columns.mockRejectedValueOnce(new Error()).mockResolvedValueOnce(page([]));
    await wrapper.setProps({ refreshKey: 1 });
    await flushPromises();
    expect(dialog.text()).toContain(column.title);
    await dialog.get('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(dialog.text()).toContain('目前沒有封存的欄位');
    expect(dialog.findAll('li')).toHaveLength(0);
  });

  it('關閉後不處理晚到回應，也不繼續背景更新', async () => {
    const pending = pendingColumns();
    columns.mockReturnValueOnce(pending.promise);
    const { wrapper } = await mountSheet();
    await wrapper.setProps({ refreshKey: 1 });
    wrapper.unmount();
    pending.resolve(page([column], 'next'));
    await flushPromises();
    expect(columns).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain(column.title);
  });

  it('查詢回 404 通知看板重驗權限', async () => {
    columns.mockRejectedValueOnce(apiError(ApiCode.ResourceNotFound));
    const { wrapper } = await mountSheet();
    expect(wrapper.emitted('accessLost')).toHaveLength(1);
  });

  it('還原使用點擊當下的版本，送出期間不可關閉或重送，成功只移除目標列', async () => {
    columns.mockResolvedValueOnce(page([column, { ...column, id: 'other' }]));
    const pending = pendingResponse<Awaited<ReturnType<typeof restoreColumnApi>>>();
    vi.mocked(restoreColumnApi).mockReturnValueOnce(pending.promise);
    const { wrapper, dialog } = await mountSheet();
    const restore = dialog.get('li button');
    await restore.trigger('click');
    await restore.trigger('click');
    expect(restoreColumnApi).toHaveBeenCalledTimes(1);
    expect(restoreColumnApi).toHaveBeenCalledWith({ columnId: column.id, expectedVersion: 2 });
    expect(dialog.get<HTMLButtonElement>('[aria-label="關閉封存管理"]').element.disabled).toBe(
      true,
    );
    expect(dialog.findAll('li')).toHaveLength(2);
    pending.resolve(success(restoredColumn));
    await flushPromises();
    expect(wrapper.emitted('restored')).toEqual([[restoredColumn]]);
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(dialog.findAll('li')).toHaveLength(1);
  });

  it('還原卡片使用卡片版本，失敗可重試，重複還原交給看板重載', async () => {
    const result = { changed: false as const, cardId: card.id, boardRevision: '9' };
    cards.mockResolvedValueOnce(page([card]));
    vi.mocked(restoreCardApi)
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(success(result));
    const { wrapper, dialog } = await mountSheet();
    await dialog.get('[role="tab"][aria-selected="false"]').trigger('mousedown', { button: 0 });
    await flushPromises();
    await dialog.get('li button').trigger('click');
    await flushPromises();
    expect(restoreCardApi).toHaveBeenCalledWith({ cardId: card.id, expectedVersion: card.version });
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('restored')).toBeUndefined();
    await dialog.get('li button').trigger('click');
    await flushPromises();
    expect(wrapper.emitted('restored')).toEqual([[result]]);
    expect(dialog.findAll('li')).toHaveLength(0);
  });

  it.each([
    ApiCode.ColumnVersionConflict,
    ApiCode.CardVersionConflict,
    ApiCode.CardRestoreColumnArchived,
  ])('遇到衝突 %i 時提示並要求重載，不自動重送', async (code) => {
    cards.mockResolvedValueOnce(page([card]));
    vi.mocked(restoreColumnApi).mockRejectedValueOnce(apiError(code));
    vi.mocked(restoreCardApi).mockRejectedValueOnce(apiError(code));
    const { wrapper, dialog } = await mountSheet();
    if (code !== ApiCode.ColumnVersionConflict) {
      await dialog.get('[role="tab"][aria-selected="false"]').trigger('mousedown', { button: 0 });
      await flushPromises();
    }
    await dialog.get('li button').trigger('click');
    await flushPromises();
    expect(toast.info).toHaveBeenCalledWith(
      expect.stringContaining(
        code === ApiCode.CardRestoreColumnArchived ? '原欄位已封存' : '封存資料已變更',
      ),
    );
    expect(wrapper.emitted('reload')).toHaveLength(1);
    expect(wrapper.emitted('restored')).toBeUndefined();
    expect(
      vi.mocked(restoreColumnApi).mock.calls.length + vi.mocked(restoreCardApi).mock.calls.length,
    ).toBe(1);
  });

  it('還原回 404 時重驗權限', async () => {
    vi.mocked(restoreColumnApi).mockRejectedValueOnce(apiError(ApiCode.ResourceNotFound));
    const { wrapper, dialog } = await mountSheet();
    await dialog.get('li button').trigger('click');
    await flushPromises();
    expect(wrapper.emitted('accessLost')).toHaveLength(1);
    expect(wrapper.emitted('restored')).toBeUndefined();
  });

  it('晚到的清單不能放回已還原的舊版，重新封存的新版仍可見', async () => {
    const pending = pendingColumns();
    const newer = { ...column, version: 4 };
    columns
      .mockResolvedValueOnce(page([column]))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(page([newer]));
    vi.mocked(restoreColumnApi).mockResolvedValueOnce(success(restoredColumn));
    const { wrapper, dialog } = await mountSheet();
    await wrapper.setProps({ refreshKey: 1 });
    await dialog.get('li button').trigger('click');
    await flushPromises();
    pending.resolve(page([column]));
    await flushPromises();
    expect(dialog.findAll('li')).toHaveLength(0);
    await wrapper.setProps({ refreshKey: 2 });
    await flushPromises();
    expect(dialog.findAll('li')).toHaveLength(1);
  });

  it('Socket 先更新清單後，較晚回來的還原結果不能移除已再次封存的新版', async () => {
    const pending = pendingResponse<Awaited<ReturnType<typeof restoreColumnApi>>>();
    vi.mocked(restoreColumnApi).mockReturnValueOnce(pending.promise);
    const { wrapper, dialog } = await mountSheet();
    await dialog.get('li button').trigger('click');
    columns.mockResolvedValueOnce(page([{ ...column, version: 4, title: '重新封存' }]));
    await wrapper.setProps({ refreshKey: 1 });
    await flushPromises();
    pending.resolve(success(restoredColumn));
    await flushPromises();
    expect(dialog.text()).toContain('重新封存');
    expect(wrapper.emitted('restored')).toEqual([[restoredColumn]]);
  });

  it('降權卸載後忽略晚到的還原回應', async () => {
    const pending = pendingResponse<Awaited<ReturnType<typeof restoreColumnApi>>>();
    vi.mocked(restoreColumnApi).mockReturnValueOnce(pending.promise);
    const { wrapper, dialog } = await mountSheet();
    await dialog.get('li button').trigger('click');
    wrapper.unmount();
    pending.resolve(success(restoredColumn));
    await flushPromises();
    expect(wrapper.emitted('restored')).toBeUndefined();
  });
});
