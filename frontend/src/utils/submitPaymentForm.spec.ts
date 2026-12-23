import type { NewebPayCheckout } from '@kanban/contracts/donation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { submitPaymentForm } from './submitPaymentForm';

const checkout: NewebPayCheckout = {
  url: 'https://ccore.newebpay.com/MPG/mpg_gateway',
  method: 'POST',
  fields: { MerchantID: 'MS_TEST', TradeInfo: 'abc123', TradeSha: 'ABC123', Version: '2.3' },
};

const submittedForm = () => document.querySelector('form') as HTMLFormElement;

describe('submitPaymentForm', () => {
  beforeEach(() => {
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it.each([
    'https://ccore.newebpay.com/MPG/mpg_gateway',
    'https://core.newebpay.com/MPG/mpg_gateway',
  ])('使用合法藍新網址提交四個指定欄位：%s', (url) => {
    submitPaymentForm({ ...checkout, url });

    const form = submittedForm();
    expect(form.action).toBe(url);
    expect(form.method).toBe('post');
    expect(form.target).toBe('_self');
    expect(form.enctype).toBe('application/x-www-form-urlencoded');
    expect([...new FormData(form)]).toEqual(Object.entries(checkout.fields));
    expect(HTMLFormElement.prototype.submit).toHaveBeenCalledOnce();
  });

  it.each([
    'javascript:alert(1)',
    'https://example.com/MPG/mpg_gateway',
    'https://ccore.newebpay.com.example.com/MPG/mpg_gateway',
    'http://ccore.newebpay.com/MPG/mpg_gateway',
  ])('拒絕非白名單網址：%s', (url) => {
    expect(() => submitPaymentForm({ ...checkout, url })).toThrow();
    expect(document.querySelector('form')).toBeNull();
    expect(HTMLFormElement.prototype.submit).not.toHaveBeenCalled();
  });

  it('將欄位值當作一般字串，且忽略額外欄位', () => {
    const value = '<script>alert(1)</script>';
    const fields = { ...checkout.fields, MerchantID: value, submit: 'unexpected' };
    submitPaymentForm({ ...checkout, fields });

    const form = submittedForm();
    expect(new FormData(form).get('MerchantID')).toBe(value);
    expect(new FormData(form).has('submit')).toBe(false);
    expect(form.querySelector('script')).toBeNull();
    expect(HTMLFormElement.prototype.submit).toHaveBeenCalledOnce();
  });

  it('拒絕缺少付款欄位的資料', () => {
    expect(() =>
      submitPaymentForm({ ...checkout, fields: { ...checkout.fields, TradeSha: '' } }),
    ).toThrow();
    expect(document.querySelector('form')).toBeNull();
    expect(HTMLFormElement.prototype.submit).not.toHaveBeenCalled();
  });
});
