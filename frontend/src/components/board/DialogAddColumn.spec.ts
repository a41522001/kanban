import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'vue-sonner';
import type { AddColumnResult } from '@kanban/contracts/board';
import { ApiCode } from '@kanban/contracts/api';
import { addColumnApi } from '@/services/board';
import DialogAddColumn from './DialogAddColumn.vue';

vi.mock('@/services/board', () => ({ addColumnApi: vi.fn<typeof addColumnApi>() }));
vi.mock('vue-sonner', () => ({ toast: { error: vi.fn<(message: string) => void>() } }));

const passthrough = { template: '<div><slot /></div>' };
const mountDialog = () =>
  mount(DialogAddColumn, {
    props: { projectId: 'project-1' },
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
  column: { id: 'column-1', title: '等待部署', colorKey: 'mint', position: 1024, version: 1, cards: [] },
  boardRevision: '1',
} satisfies AddColumnResult;
const success = {
  code: ApiCode.Success,
  data: result,
  message: 'ok',
  time: '',
  error: null,
};

describe('DialogAddColumn', () => {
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
});
