import { nextTick, reactive } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'vue-sonner';
import type { AddColumnResult, UpdateColumnResult } from '@kanban/contracts/board';
import { ApiCode } from '@kanban/contracts/api';
import { addColumnApi, updateColumnApi } from '@/services/board';
import DialogColumnForm from './DialogColumnForm.vue';

vi.mock('@/services/board', () => ({
  addColumnApi: vi.fn<typeof addColumnApi>(),
  updateColumnApi: vi.fn<typeof updateColumnApi>(),
}));
vi.mock('vue-sonner', () => ({
  toast: {
    error: vi.fn<(message: string) => void>(),
    info: vi.fn<(message: string) => void>(),
  },
}));

const passthrough = { template: '<div><slot /></div>' };
const mountDialog = (column?: UpdateColumnResult['column']) =>
  mount(DialogColumnForm, {
    props: { projectId: 'project-1', column },
    global: {
      stubs: {
        Dialog: passthrough,
        DialogContent: passthrough,
        DialogTitle: passthrough,
        DialogDescription: passthrough,
      },
    },
  });

const result = {
  column: {
    id: 'column-1',
    title: '等待部署',
    colorKey: 'mint',
    position: 1024,
    version: 1,
    cards: [],
  },
  boardRevision: '1',
} satisfies AddColumnResult;
const success = {
  code: ApiCode.Success,
  data: result,
  message: 'ok',
  time: '',
  error: null,
};

describe('DialogColumnForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(addColumnApi).mockResolvedValue(success);
  });

  it('去除頭尾空白後只接受 1 到 80 字，包含非 BMP 字元', async () => {
    const wrapper = mountDialog();
    const input = wrapper.get('#column-title');
    const submit = wrapper.get<HTMLButtonElement>('button[type=submit]');
    await input.setValue('   ');
    expect(submit.element.disabled).toBe(true);
    await input.setValue('欄'.repeat(81));
    expect(wrapper.get('[role=alert]').text()).toContain('80');
    await wrapper.get('form').trigger('submit');
    expect(addColumnApi).not.toHaveBeenCalled();
    const title = '欄'.repeat(79) + '🚀';
    await input.setValue('  ' + title + '  ');
    expect(submit.element.disabled).toBe(false);
    await wrapper.get('form').trigger('submit');
    expect(addColumnApi).toHaveBeenCalledWith({ projectId: 'project-1', title, colorKey: 'coral' });
  });

  it('送出時鎖住表單與關閉按鈕，重複送出只建立一次', async () => {
    let finish!: (value: typeof success) => void;
    const pending = new Promise<typeof success>((resolve) => {
      finish = resolve;
    });
    vi.mocked(addColumnApi).mockReturnValueOnce(pending);
    const wrapper = mountDialog();
    await wrapper.get('#column-title').setValue('  等待部署 ');
    await wrapper.get('input[value=mint]').setValue(true);
    await wrapper.get('form').trigger('submit');
    await wrapper.get('form').trigger('submit');
    expect(addColumnApi).toHaveBeenCalledTimes(1);
    expect(addColumnApi).toHaveBeenCalledWith({
      projectId: 'project-1',
      title: '等待部署',
      colorKey: 'mint',
    });
    expect(wrapper.get('button[type=submit]').attributes('aria-busy')).toBe('true');
    expect(wrapper.findAll('button:disabled')).toHaveLength(3);
    expect(wrapper.get<HTMLInputElement>('#column-title').element.disabled).toBe(true);
    expect(wrapper.get<HTMLFieldSetElement>('fieldset').element.disabled).toBe(true);
    finish(success);
    await flushPromises();
    expect(wrapper.emitted('created')).toEqual([[result]]);
  });

  it('欄位驗證錯誤顯示在名稱下，修正後可重試，網路失敗保留名稱與顏色', async () => {
    vi.mocked(addColumnApi)
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 400,
          data: {
            code: ApiCode.ValidationError,
            message: '驗證失敗',
            time: '',
            error: { title: { messages: ['名稱格式錯誤'] } },
          },
        },
      })
      .mockRejectedValueOnce(new Error('offline'));
    const wrapper = mountDialog();
    const input = wrapper.get<HTMLInputElement>('#column-title');
    await input.setValue('待辦');
    await wrapper.get('input[value=violet]').setValue(true);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.get('[role=alert]').text()).toBe('名稱格式錯誤');
    expect(input.attributes('aria-describedby')).toBe('column-title-error');
    await input.setValue('待審核');
    expect(wrapper.find('[role=alert]').exists()).toBe(false);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(input.element.value).toBe('待審核');
    expect(wrapper.get<HTMLInputElement>('input[value=violet]').element.checked).toBe(true);
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(wrapper.emitted('created')).toBeUndefined();
  });

  it('失去編輯權限時要求看板重新確認權限', async () => {
    vi.mocked(addColumnApi).mockRejectedValueOnce({
      isAxiosError: true,
      response: { status: 403 },
    });
    const wrapper = mountDialog();
    await wrapper.get('#column-title').setValue('待審核');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.emitted('stale')).toHaveLength(1);
    expect(wrapper.emitted('created')).toBeUndefined();
  });

  it('編輯時略過未變動的名稱，單獨更換色票也會帶入原版本', async () => {
    const wrapper = mountDialog(result.column);
    const input = wrapper.get<HTMLInputElement>('#column-title');
    expect(input.element.value).toBe(result.column.title);
    expect(wrapper.get<HTMLInputElement>('input[value=mint]').element.checked).toBe(true);
    await input.setValue('  等待部署  ');
    await wrapper.get('form').trigger('submit');
    expect(updateColumnApi).not.toHaveBeenCalled();

    const updated: UpdateColumnResult = {
      column: { id: 'column-1', title: '等待部署', colorKey: 'violet', version: 2 },
      boardRevision: '2',
    };
    vi.mocked(updateColumnApi).mockResolvedValueOnce({ ...success, data: updated });
    await wrapper.get('input[value=violet]').setValue(true);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(updateColumnApi).toHaveBeenCalledWith({
      columnId: 'column-1',
      expectedVersion: 1,
      title: '等待部署',
      colorKey: 'violet',
    });
    expect(addColumnApi).not.toHaveBeenCalled();
    expect(wrapper.emitted('updated')).toEqual([[updated]]);
  });

  it('色票驗證失敗時在色票下方提示，改選後可再儲存', async () => {
    vi.mocked(updateColumnApi).mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          ...success,
          code: ApiCode.ValidationError,
          data: null,
          error: { colorKey: { messages: ['請重新選擇顏色'] } },
        },
      },
    });
    const wrapper = mountDialog(result.column);
    await wrapper.get('input[value=amber]').setValue(true);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.get('fieldset [role=alert]').text()).toBe('請重新選擇顏色');
    const submit = wrapper.get<HTMLButtonElement>('button[type=submit]');
    expect(submit.element.disabled).toBe(true);
    await wrapper.get('input[value=coral]').setValue(true);
    expect(wrapper.find('[role=alert]').exists()).toBe(false);
    expect(submit.element.disabled).toBe(false);
  });

  it('尚未修改時跟隨原地更新的版本，下一次儲存使用新版本', async () => {
    const column = reactive<UpdateColumnResult['column']>({ ...result.column });
    const wrapper = mountDialog(column);
    Object.assign(column, { version: 2, title: '驗收中', colorKey: 'amber' });
    await nextTick();
    const input = wrapper.get<HTMLInputElement>('#column-title');
    expect(input.element.value).toBe('驗收中');
    expect(wrapper.get<HTMLInputElement>('input[value=amber]').element.checked).toBe(true);
    expect(wrapper.find('[role=alert]').exists()).toBe(false);
    expect(wrapper.get<HTMLButtonElement>('button[type=submit]').element.disabled).toBe(true);

    const updated = { column: { ...column, title: '已驗收', version: 3 }, boardRevision: '3' };
    vi.mocked(updateColumnApi).mockResolvedValueOnce({ ...success, data: updated });
    await input.setValue('已驗收');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(updateColumnApi).toHaveBeenCalledWith({
      columnId: column.id,
      expectedVersion: 2,
      title: '已驗收',
      colorKey: 'amber',
    });
    expect(wrapper.emitted('updated')).toEqual([[updated]]);
  });

  it('只改色票也算草稿，多次更新後只能手動載入最新版本', async () => {
    const wrapper = mountDialog(result.column);
    await wrapper.get('input[value=violet]').setValue(true);
    await wrapper.setProps({ column: { ...result.column, title: '第一版修改', version: 2 } });
    await wrapper.setProps({ column: { ...result.column, title: '第二版修改', version: 3 } });
    const input = wrapper.get<HTMLInputElement>('#column-title');
    expect(input.element.value).toBe(result.column.title);
    expect(wrapper.get<HTMLInputElement>('input[value=violet]').element.checked).toBe(true);
    await wrapper.get('form').trigger('submit');
    expect(updateColumnApi).not.toHaveBeenCalled();
    await wrapper.get('[role=alert] button').trigger('click');
    expect(input.element.value).toBe('第二版修改');
    expect(wrapper.get<HTMLInputElement>('input[value=mint]').element.checked).toBe(true);
    expect(wrapper.emitted('reload')).toBeUndefined();
  });

  it('未修改時欄位被封存會提示並關閉', async () => {
    const wrapper = mountDialog(result.column);
    await wrapper.setProps({ column: undefined });
    expect(toast.info).toHaveBeenCalledWith('這個欄位已封存。');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('只改色票時被封存仍保留表單，不能送出或變成新增欄位', async () => {
    const wrapper = mountDialog(result.column);
    await wrapper.get('input[value=violet]').setValue(true);
    await wrapper.setProps({ column: undefined });
    expect(wrapper.get('[role=alert]').text()).toContain('已封存');
    expect(wrapper.get<HTMLInputElement>('input[value=violet]').element.checked).toBe(true);
    expect(wrapper.get<HTMLInputElement>('#column-title').element.readOnly).toBe(true);
    expect(wrapper.get<HTMLButtonElement>('button[type=submit]').element.disabled).toBe(true);
    await wrapper.get('form').trigger('submit');
    expect(wrapper.emitted('close')).toBeUndefined();
    expect(addColumnApi).not.toHaveBeenCalled();
    expect(updateColumnApi).not.toHaveBeenCalled();
  });

  it('編輯回 404 後保留名稱，重載確認已封存', async () => {
    const wrapper = mountDialog(result.column);
    await wrapper.get('#column-title').setValue('我的草稿');
    vi.mocked(updateColumnApi).mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 404,
        data: { code: ApiCode.ResourceNotFound, message: 'gone', time: '' },
      },
    });
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.emitted('reload')).toHaveLength(1);
    expect(wrapper.emitted('stale')).toBeUndefined();
    await wrapper.setProps({ column: undefined });
    expect(wrapper.get<HTMLInputElement>('#column-title').element.value).toBe('我的草稿');
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('編輯遇到 409 保留草稿，採用最新內容後才以新版本重試', async () => {
    vi.mocked(updateColumnApi)
      .mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            ...success,
            data: null,
            code: ApiCode.ColumnVersionConflict,
            message: '版本衝突',
          },
        },
      })
      .mockRejectedValueOnce(new Error('offline'));
    const wrapper = mountDialog(result.column);
    const input = wrapper.get<HTMLInputElement>('#column-title');
    const submit = wrapper.get<HTMLButtonElement>('button[type=submit]');
    await input.setValue('我的修改');
    await wrapper.get('input[value=coral]').setValue(true);
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.emitted('reload')).toHaveLength(1);
    expect(submit.element.disabled).toBe(true);
    await wrapper.setProps({
      column: { id: 'column-1', title: '別人的修改', colorKey: 'amber', version: 3 },
    });
    expect(input.element.value).toBe('我的修改');
    expect(wrapper.get<HTMLInputElement>('input[value=coral]').element.checked).toBe(true);
    await wrapper.get('form').trigger('submit');
    expect(updateColumnApi).toHaveBeenCalledTimes(1);
    await wrapper.get('[role=alert] button').trigger('click');
    expect(input.element.value).toBe('別人的修改');
    expect(wrapper.get<HTMLInputElement>('input[value=amber]').element.checked).toBe(true);
    expect(submit.element.disabled).toBe(true);
    await input.setValue('最終版本');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(updateColumnApi).toHaveBeenLastCalledWith({
      columnId: 'column-1',
      expectedVersion: 3,
      title: '最終版本',
      colorKey: 'amber',
    });
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(input.element.value).toBe('最終版本');
    expect(submit.element.disabled).toBe(false);
    expect(wrapper.emitted('updated')).toBeUndefined();
    expect(wrapper.emitted('close')).toBeUndefined();
  });
});
