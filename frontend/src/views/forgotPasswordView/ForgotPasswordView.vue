<template>
  <main class="forgot-password">
    <PasswordRecoveryBrand />

    <section class="forgot-password__content" :aria-labelledby="titleId">
      <div class="forgot-password__panel">
        <Logo compact class="forgot-password__mobile-brand" />

        <div
          class="forgot-password__badge"
          :class="accepted ? 'bg-flow-active-soft' : 'bg-action-primary-soft'"
        >
          <img :src="accepted ? acceptedIcon : mailIcon" alt="" />
        </div>
        <h1 :id="titleId" ref="title" class="forgot-password__title" tabindex="-1">
          {{ t(accepted ? 'auth.forgotPassword.acceptedTitle' : 'auth.forgotPassword.title') }}
        </h1>

        <template v-if="accepted">
          <div class="forgot-password__description">
            <p>{{ t('auth.forgotPassword.acceptedDescription') }}</p>
            <p>{{ t('auth.forgotPassword.checkInbox') }}</p>
          </div>
          <div class="forgot-password__accepted-actions">
            <Button as-child class="forgot-password__primary h-13 w-full text-base text-overlay">
              <RouterLink :to="{ name: 'login' }">
                {{ t('auth.forgotPassword.backToLogin') }}
              </RouterLink>
            </Button>
            <button type="button" class="forgot-password__link" @click="editEmail">
              {{ t('auth.forgotPassword.editEmail') }}
            </button>
          </div>
        </template>

        <template v-else>
          <p class="forgot-password__description">{{ t('auth.forgotPassword.description') }}</p>
          <form class="forgot-password__form" novalidate @submit.prevent="submit">
            <FormField
              v-slot="{ invalid, describedBy }"
              class="forgot-password__field"
              :input-id="emailId"
              :label="t('auth.fields.email.label')"
              :error="emailErrors"
            >
              <Input
                :id="emailId"
                v-model="email"
                type="email"
                name="email"
                autocomplete="email"
                required
                :maxlength="AUTH_EMAIL_MAX_LENGTH"
                :invalid="invalid"
                :aria-describedby="describedBy"
                :placeholder="t('auth.fields.email.placeholder')"
                class="h-13 leading-5.5 placeholder:text-content-secondary"
                @blur="validateEmail"
                @update:model-value="emailErrors = undefined"
              />
            </FormField>

            <div v-if="isCoolingDown" class="forgot-password__cooldown">
              <span class="forgot-password__clock"><img :src="clockIcon" alt="" /></span>
              <p role="timer" aria-live="off">
                {{ t('auth.forgotPassword.retryCountdown', { time: countdown }) }}
              </p>
            </div>
            <p class="sr-only" role="status">
              {{ isCoolingDown ? t('auth.forgotPassword.retryAnnouncement') : '' }}
            </p>
            <p v-if="requestError" class="forgot-password__error" role="alert">
              {{ t(requestError) }}
            </p>

            <Button
              type="submit"
              :loading="isSubmitting"
              :disabled="isCoolingDown"
              :variant="isCoolingDown ? 'outline' : 'default'"
              class="forgot-password__primary h-13 w-full text-base"
              :class="
                isCoolingDown
                  ? 'border-auth-border bg-board-page text-content-secondary disabled:opacity-100'
                  : 'text-overlay'
              "
            >
              {{
                t(isSubmitting ? 'auth.forgotPassword.submitting' : 'auth.forgotPassword.submit')
              }}
            </Button>
          </form>
          <RouterLink class="forgot-password__link" :to="{ name: 'login' }">
            {{ t('auth.forgotPassword.backToLogin') }}
          </RouterLink>
        </template>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import axios from 'axios';
import { nextTick, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiCode } from '@kanban/contracts/api';
import acceptedIcon from '@/assets/password-recovery/mail-accepted.svg';
import clockIcon from '@/assets/password-recovery/clock.svg';
import mailIcon from '@/assets/password-recovery/mail.svg';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import Logo from '@/components/shared/Logo/Logo.vue';
import { Button } from '@/components/ui/button';
import { parseRetryAfterSeconds, useRetryCountdown } from '@/composables/useRetryCountdown';
import { forgotPasswordApi } from '@/services/auth';
import { getApiErrorResponse } from '@/services/http';
import { AUTH_EMAIL_MAX_LENGTH, validateAuthEmail } from '@/utils/validateAuthEmail';
import PasswordRecoveryBrand from './PasswordRecoveryBrand.vue';

const { t } = useI18n();
const titleId = useId();
const emailId = useId();
const title = ref<HTMLHeadingElement | null>(null);
const email = ref('');
const emailErrors = ref<string[]>();
const requestError = ref<'auth.forgotPassword.retryLater' | 'error.requestFailed'>();
const isSubmitting = ref(false);
const accepted = ref(false);
const { isActive: isCoolingDown, countdown, start } = useRetryCountdown();

const validateEmail = () => {
  emailErrors.value = validateAuthEmail(email.value, t);
};

const focusEmail = async () => {
  await nextTick();
  document.getElementById(emailId)?.focus();
};

const editEmail = async () => {
  accepted.value = false;
  await focusEmail();
};

const submit = async () => {
  if (isSubmitting.value || isCoolingDown.value) return;

  requestError.value = undefined;
  validateEmail();
  if (emailErrors.value) {
    await focusEmail();
    return;
  }

  isSubmitting.value = true;
  try {
    const response = await forgotPasswordApi({ email: email.value.trim() });
    if (response.code === ApiCode.Success) {
      accepted.value = true;
      await nextTick();
      title.value?.focus();
    } else {
      requestError.value = 'error.requestFailed';
    }
  } catch (error: unknown) {
    const response = getApiErrorResponse(error);
    if (axios.isAxiosError(error) && error.response?.status === 429) {
      const retryAfterSeconds = parseRetryAfterSeconds(response?.data);
      if (retryAfterSeconds !== null) start(retryAfterSeconds);
      else requestError.value = 'auth.forgotPassword.retryLater';
    } else if (
      response?.code === ApiCode.ValidationError &&
      response.error?.email?.messages.length
    ) {
      emailErrors.value = response.error.email.messages;
      await focusEmail();
    } else {
      requestError.value = 'error.requestFailed';
    }
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<style scoped src="./forgot-password-view.css"></style>
