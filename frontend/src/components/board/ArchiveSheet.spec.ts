import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCode } from '@kanban/contracts/api';
import { getArchivedCardsApi, getArchivedColumnsApi } from '@/services/board';
import ArchiveSheet from './ArchiveSheet.vue';

vi.mock('@/services/board', () => ({
  getArchivedCardsApi: vi.fn<typeof getArchivedCardsApi>(),
  getArchivedColumnsApi: vi.fn<typeof getArchivedColumnsApi>(),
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
});
