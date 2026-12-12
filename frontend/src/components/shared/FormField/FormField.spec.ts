import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import FormField from './FormField.vue';

describe('FormField', () => {
  it('預設不預留訊息區塊，避免影響緊湊表單排版', () => {
    const wrapper = mount(FormField, {
      props: {
        inputId: 'title',
        label: '標題',
      },
      slots: {
        default: ({ invalid, describedBy }) =>
          `<input id="title" data-invalid="${invalid}" aria-describedby="${describedBy ?? ''}" />`,
      },
    });

    expect(wrapper.find('[data-slot="field-message"]').exists()).toBe(false);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it('啟用 reserveErrorSpace 時預先佔位，僅在有錯誤時掛上 role="alert" 與 aria-describedby', async () => {
    const wrapper = mount(FormField, {
      props: {
        inputId: 'email',
        label: '電子郵件',
        reserveErrorSpace: true,
        error: undefined as string | string[] | undefined,
      },
      slots: {
        default: `
          <template #default="{ invalid, describedBy }">
            <input id="email" :aria-invalid="invalid || undefined" :aria-describedby="describedBy" />
          </template>
        `,
      },
    });

    const slot = wrapper.get('[data-slot="field-message"]');
    expect(slot.classes()).toContain('min-h-5');
    expect(slot.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('#email').attributes('aria-describedby')).toBeUndefined();
    expect(wrapper.get('#email').attributes('aria-invalid')).toBeUndefined();

    await wrapper.setProps({ error: ['請輸入有效的電子郵件'] });

    const alert = slot.get('[role="alert"]');
    expect(alert.text()).toBe('請輸入有效的電子郵件');
    expect(alert.attributes('id')).toBe('email-error');
    expect(wrapper.get('#email').attributes('aria-describedby')).toBe('email-error');
    expect(wrapper.get('#email').attributes('aria-invalid')).toBe('true');

    await wrapper.setProps({ error: undefined });

    expect(wrapper.find('[data-slot="field-message"]').exists()).toBe(true);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('#email').attributes('aria-describedby')).toBeUndefined();
  });
});
