import { nextTick, reactive } from 'vue';
import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'vue-sonner';
import { ApiCode } from '@kanban/contracts/api';
import type { BoardColumnSnapshot } from '@kanban/contracts/board';
import { archiveColumnApi } from '@/services/board';
import DialogArchiveColumn from './DialogArchiveColumn.vue';

vi.mock('@/services/board', () => ({ archiveColumnApi: vi.fn<typeof archiveColumnApi>() }));
vi.mock('vue-sonner', () => ({
  toast: { error: vi.fn<(message: string) => void>(), info: vi.fn<(message: string) => void>() },
}));

enableAutoUnmount(afterEach);

const success = {
  code: ApiCode.Success,
  data: { columnId: 'column-1', changed: true, boardRevision: '8' },
  message: 'ok',
  time: '',
  error: null,
};

const mountDialog = async (ids: string[] = []) => {
  const column = reactive<BoardColumnSnapshot>({
    id: 'column-1',
    title: '等待檢視',
    colorKey: 'amber',
    version: 3,
    position: 1024,
    cards: ids.map((id, index) => ({
      id,
      columnId: 'column-1',
      title: id,
      description: null,
      categoryId: null,
      version: 1,
      position: index + 1,
      createdAt: '',
      updatedAt: '',
    })),
  });
  const wrapper = mount(DialogArchiveColumn, { props: { column }, attachTo: document.body });
  await flushPromises();
  const dialog = new DOMWrapper(document.body).get('[role="dialog"]');
  const submit = dialog.get<HTMLButtonElement>('button[data-variant="destructive"]');
  return { column, wrapper, dialog, submit };
};

describe('DialogArchiveColumn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(archiveColumnApi).mockResolvedValue(success);
  });

  it('確認前欄位已被其他人封存，提示並關閉，不再送出', async () => {
    const { wrapper } = await mountDialog();
    await wrapper.setProps({ archived: true });
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(archiveColumnApi).not.toHaveBeenCalled();
  });

  it('確認空欄時可取消，不送出請求', async () => {
    const { dialog, wrapper } = await mountDialog();
    expect(dialog.text()).toContain('0 張卡片');
    await dialog.get('button[data-variant="outline"]').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(archiveColumnApi).not.toHaveBeenCalled();
  });

  it('同張數換卡與欄位改名不改變開啟時的確認內容與版本', async () => {
    const { column, dialog, submit, wrapper } = await mountDialog(['a', 'b']);
    column.title = '其他名稱';
    column.colorKey = 'mint';
    column.version++;
    column.cards = column.cards.map((card) => ({ ...card, id: card.id + '-new' }));
    await nextTick();
    expect(dialog.text()).toContain('等待檢視');
    expect(dialog.text()).toContain('2 張卡片');
    await submit.trigger('click');
    await flushPromises();
    expect(archiveColumnApi).toHaveBeenCalledWith({
      columnId: 'column-1',
      expectedVersion: 3,
      expectedActiveCardIds: ['a', 'b'],
    });
    expect(wrapper.emitted('archived')).toEqual([[success.data]]);
  });

  it('送出空欄時鎖定操作，卸載後忽略遲到的回應', async () => {
    let finish!: (value: typeof success) => void;
    vi.mocked(archiveColumnApi).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { dialog, submit, wrapper } = await mountDialog();
    await submit.trigger('click');
    await submit.trigger('click');
    await wrapper.setProps({ archived: true });
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(toast.info).not.toHaveBeenCalled();
    expect(dialog.findAll('button:disabled')).toHaveLength(3);
    expect(archiveColumnApi).toHaveBeenCalledTimes(1);
    expect(archiveColumnApi).toHaveBeenCalledWith({
      columnId: 'column-1',
      expectedVersion: 3,
      expectedActiveCardIds: [],
    });
    wrapper.unmount();
    finish(success);
    await flushPromises();
    expect(wrapper.emitted('archived')).toBeUndefined();
  });

  it.each([
    [409, ApiCode.ColumnCardsConflict],
    [409, ApiCode.ColumnVersionConflict],
    [404, ApiCode.ResourceNotFound],
  ])('遇到 %i / %i 要求重載，不自動重試', async (status, code) => {
    vi.mocked(archiveColumnApi).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: { code, message: 'error', time: '' } },
    });
    const { wrapper, submit } = await mountDialog();
    await submit.trigger('click');
    await flushPromises();
    expect(archiveColumnApi).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('stale')).toHaveLength(1);
    expect(wrapper.emitted('archived')).toBeUndefined();
  });

  it('網路錯誤後可重試，保留後端回傳的已封存結果', async () => {
    const data = { ...success.data, changed: false };
    vi.mocked(archiveColumnApi)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...success, data });
    const { wrapper, submit } = await mountDialog();
    await submit.trigger('click');
    await flushPromises();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted('stale')).toBeUndefined();
    expect(submit.element.disabled).toBe(false);
    await submit.trigger('click');
    await flushPromises();
    expect(wrapper.emitted('archived')).toEqual([[data]]);
  });
});
