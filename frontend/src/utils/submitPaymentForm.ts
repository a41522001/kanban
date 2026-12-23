import type { NewebPayCheckout } from '@kanban/contracts/donation';

const allowedPaymentUrls = new Set([
  'https://ccore.newebpay.com/MPG/mpg_gateway',
  'https://core.newebpay.com/MPG/mpg_gateway',
]);

const paymentFieldNames = ['MerchantID', 'TradeInfo', 'TradeSha', 'Version'] as const;

export const submitPaymentForm = (checkout: NewebPayCheckout): void => {
  if (!allowedPaymentUrls.has(checkout.url) || checkout.method !== 'POST') {
    throw new Error('Invalid payment destination.');
  }

  const form = document.createElement('form');
  form.action = checkout.url;
  form.method = 'POST';
  form.enctype = 'application/x-www-form-urlencoded';
  form.target = '_self';
  form.hidden = true;

  for (const name of paymentFieldNames) {
    const value = checkout.fields[name];
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error('Invalid payment form field.');
    }

    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }

  document.body.appendChild(form);
  try {
    form.submit();
  } catch (error) {
    form.remove();
    throw error;
  }
};
