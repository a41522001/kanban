import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { DonationCheckoutResult } from '@kanban/contracts/donation';
import { flushPromises, mount, RouterLinkStub, type VueWrapper } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '@/i18n';
import { createDonationCheckoutApi } from '@/services/donation';
import { submitPaymentForm } from '@/utils/submitPaymentForm';
import DonationView from './DonationView.vue';

vi.mock('@/services/donation', () => ({ createDonationCheckoutApi: vi.fn() }));
vi.mock('@/utils/submitPaymentForm', () => ({ submitPaymentForm: vi.fn() }));

const response: ApiResponse<DonationCheckoutResult> = {
  code: ApiCode.Success,
  message: '',
  time: '',
  error: null,
  data: {
    id: '7cc9524d-12cf-4ab7-a161-e9f114886390',
    amount: 200,
    status: 'pending',
    checkout: {
      url: 'https://ccore.newebpay.com/MPG/mpg_gateway',
      method: 'POST',
      fields: { MerchantID: 'MS_TEST', TradeInfo: 'abc123', TradeSha: 'ABC123', Version: '2.3' },
    },
  },
};

let wrapper: VueWrapper | undefined;
const renderPage = () => {
  wrapper = mount(DonationView, {
    global: { plugins: [i18n], stubs: { RouterLink: RouterLinkStub } },
  });
  return wrapper;
};

describe('DonationView', () => {
  beforeEach(() => {
    vi.mocked(createDonationCheckoutApi).mockReset().mockResolvedValue(response);
    vi.mocked(submitPaymentForm).mockReset();
  });

  afterEach(() => wrapper?.unmount());

  it('選擇預設金額後建立訂單並提交付款表單，防止重複送出', async () => {
    const page = renderPage();
    await page.get('button[value="200"]').trigger('click');
    await page.get('form').trigger('submit');
    await page.get('form').trigger('submit');
    await flushPromises();

    expect(createDonationCheckoutApi).toHaveBeenCalledOnce();
    expect(createDonationCheckoutApi).toHaveBeenCalledWith(200);
    expect(submitPaymentForm).toHaveBeenCalledWith(response.data!.checkout);
    expect(page.get('button[type="submit"]').attributes()).toHaveProperty('disabled');
  });

  it('允許自訂金額，並拒絕 0 元', async () => {
    const page = renderPage();
    await page.get('#donation-amount').setValue('0');
    await page.get('form').trigger('submit');
    expect(createDonationCheckoutApi).not.toHaveBeenCalled();
    expect(page.get('button[type="submit"]').attributes()).toHaveProperty('disabled');

    await page.get('#donation-amount').setValue('250');
    await page.get('form').trigger('submit');
    await flushPromises();
    expect(createDonationCheckoutApi).toHaveBeenCalledWith(250);
  });

  it('建立訂單失敗時顯示錯誤並允許重試', async () => {
    vi.mocked(createDonationCheckoutApi).mockRejectedValueOnce(new Error('Unavailable'));
    const page = renderPage();
    await page.get('form').trigger('submit');
    await flushPromises();

    expect(page.get('[role="alert"]').text()).toContain('暫時無法建立');
    expect(page.get('button[type="submit"]').attributes()).not.toHaveProperty('disabled');
    expect(submitPaymentForm).not.toHaveBeenCalled();
  });
});
