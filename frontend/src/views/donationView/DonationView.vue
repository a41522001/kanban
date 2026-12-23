<template>
  <main class="min-h-full bg-auth-page text-content-primary">
    <header class="bg-content-primary px-4 sm:px-6 lg:px-8">
      <div class="mx-auto flex min-h-16 max-w-[1440px] items-center justify-between gap-3">
        <RouterLink :to="{ name: 'workspace' }" class="rounded-control text-content-on-dark">
          <Logo compact />
        </RouterLink>
        <RouterLink
          :to="{ name: 'workspace' }"
          :aria-label="t('donation.back')"
          class="flex items-center gap-2 rounded-control px-2 py-2 text-sm font-medium text-content-on-dark-muted hover:text-content-on-dark focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-action-primary/40"
        >
          <ArrowLeft class="size-4" aria-hidden="true" />
          <span class="hidden min-[360px]:inline">{{ t('donation.back') }}</span>
        </RouterLink>
      </div>
    </header>

    <section
      class="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-16"
      aria-labelledby="donation-title"
    >
      <div class="overflow-hidden rounded-frame border border-border bg-surface shadow-card">
        <div class="border-b border-border px-6 py-7 sm:px-9 sm:py-9">
          <div
            class="mb-4 inline-flex size-12 items-center justify-center rounded-surface bg-action-primary-soft text-action-primary-hover"
          >
            <Heart class="size-6" aria-hidden="true" />
          </div>
          <h1 id="donation-title" class="text-2xl font-bold sm:text-3xl">
            {{ t('donation.title') }}
          </h1>
          <p class="mt-3 text-sm leading-7 text-content-secondary sm:text-base">
            {{ t('donation.description') }}
          </p>
        </div>

        <form
          class="space-y-6 px-6 py-7 sm:px-9 sm:py-9"
          novalidate
          @submit.prevent="handleCheckout"
        >
          <fieldset :disabled="isSubmitting" class="space-y-5">
            <legend class="mb-3 font-bold">{{ t('donation.chooseAmount') }}</legend>
            <div class="grid grid-cols-3 gap-2.5 sm:gap-3">
              <button
                v-for="preset in presets"
                :key="preset"
                :value="preset"
                type="button"
                :aria-pressed="amount === preset"
                class="flex min-h-18 flex-col items-center justify-center gap-1 rounded-surface border px-2 py-3 font-bold transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-action-primary/25 disabled:opacity-50"
                :class="
                  amount === preset
                    ? 'border-action-primary bg-action-primary-soft text-action-primary-hover'
                    : 'border-border bg-surface text-content-primary hover:bg-surface-subtle'
                "
                @click="amount = preset"
              >
                <span class="text-xs">NT$</span>
                <span class="text-lg sm:text-xl">{{ preset }}</span>
              </button>
            </div>

            <div>
              <label for="donation-amount" class="mb-2 block text-sm font-bold">{{
                t('donation.amountLabel')
              }}</label>
              <div class="relative">
                <span
                  class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-medium text-content-secondary"
                  >NT$</span
                >
                <input
                  id="donation-amount"
                  v-model.number="amount"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max="2147483647"
                  step="1"
                  aria-describedby="donation-amount-hint"
                  :aria-invalid="!isValidAmount"
                  class="h-12 w-full rounded-control border border-border bg-surface pl-13 pr-3 text-base font-medium outline-none focus-visible:border-action-primary focus-visible:ring-3 focus-visible:ring-action-primary/20 disabled:opacity-50"
                />
              </div>
              <p id="donation-amount-hint" class="mt-2 text-xs text-content-secondary">
                {{ t('donation.amountHint') }}
              </p>
            </div>
          </fieldset>

          <p
            v-if="errorMessage"
            role="alert"
            class="rounded-control bg-feedback-danger-soft px-3 py-2 text-sm text-feedback-danger"
          >
            {{ errorMessage }}
          </p>

          <div class="space-y-3">
            <Button
              type="submit"
              size="lg"
              :loading="isSubmitting"
              :disabled="!isValidAmount"
              class="w-full text-base"
            >
              {{ isSubmitting ? t('donation.processing') : t('donation.checkout') }}
              <ArrowUpRight v-if="!isSubmitting" aria-hidden="true" />
            </Button>
            <p class="text-center text-xs leading-5 text-content-secondary">
              {{ t('donation.paymentNotice') }}
            </p>
          </div>
        </form>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ArrowLeft, ArrowUpRight, Heart } from 'lucide-vue-next';
import { ApiCode } from '@kanban/contracts/api';
import Logo from '@/components/shared/Logo/Logo.vue';
import { Button } from '@/components/ui/button';
import { createDonationCheckoutApi } from '@/services/donation';
import { submitPaymentForm } from '@/utils/submitPaymentForm';

const { t } = useI18n();
const presets = [100, 200, 500];
const amount = ref<number | string>(100);
const isSubmitting = ref(false);
const errorMessage = ref('');
const isValidAmount = computed(
  () =>
    typeof amount.value === 'number' &&
    Number.isInteger(amount.value) &&
    amount.value > 0 &&
    amount.value <= 2147483647,
);

const handleCheckout = async () => {
  const selectedAmount = amount.value;
  if (isSubmitting.value || !isValidAmount.value || typeof selectedAmount !== 'number') return;

  errorMessage.value = '';
  isSubmitting.value = true;
  try {
    const response = await createDonationCheckoutApi(selectedAmount);
    if (response.code !== ApiCode.Success || !response.data) {
      throw new Error('Checkout response is missing.');
    }
    submitPaymentForm(response.data.checkout);
  } catch {
    errorMessage.value = t('donation.checkoutFailed');
    isSubmitting.value = false;
  }
};

const handlePageShow = (event: PageTransitionEvent) => {
  if (event.persisted) isSubmitting.value = false;
};

onMounted(() => window.addEventListener('pageshow', handlePageShow));
onUnmounted(() => window.removeEventListener('pageshow', handlePageShow));
</script>
