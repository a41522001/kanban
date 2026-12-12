<template>
  <PasswordRecoveryLayout
    ref="layout"
    :title="t(appearance.title)"
    :icon="appearance.icon"
    :tone="appearance.tone"
  >
    <template v-if="state === 'form'">
      <form class="reset-password__form" novalidate @submit.prevent="submit">
        <FormField
          v-slot="{ invalid, describedBy }"
          class="reset-password__field"
          :input-id="passwordId"
          :label="t('auth.resetPassword.password')"
          reserve-error-space
          :hint="t('auth.resetPassword.passwordHint')"
          :error="passwordError"
        >
          <Input
            :id="passwordId"
            v-model="password"
            class="h-13 leading-5.5"
            type="password"
            name="password"
            autocomplete="new-password"
            required
            :readonly="isSubmitting"
            :invalid="invalid"
            :aria-describedby="describedBy"
            @blur="validatePassword"
            @update:model-value="clearPasswordErrors"
          />
        </FormField>
        <FormField
          v-slot="{ invalid, describedBy }"
          class="reset-password__field reset-password__confirmation"
          :input-id="confirmationId"
          :label="t('auth.resetPassword.confirmation')"
          reserve-error-space
          :error="confirmationError"
        >
          <Input
            :id="confirmationId"
            v-model="confirmation"
            class="h-13 leading-5.5"
            type="password"
            name="confirmPassword"
            autocomplete="new-password"
            required
            :readonly="isSubmitting"
            :invalid="invalid"
            :aria-describedby="describedBy"
            @blur="validateConfirmation"
            @update:model-value="confirmationError = undefined"
          />
        </FormField>
        <div class="reset-password__notice" :id="noticeId">
          <span class="reset-password__notice-icon"><img :src="signOutIcon" alt="" /></span>
          <p>{{ t('auth.resetPassword.signOutNotice') }}</p>
        </div>
        <p v-if="requestError" class="reset-password__error" role="alert">
          {{ t(requestError) }}
        </p>
        <Button
          type="submit"
          class="reset-password__submit h-13 w-full text-base leading-5.5 text-overlay"
          :loading="isSubmitting"
          :aria-describedby="noticeId"
        >
          {{ t(isSubmitting ? 'auth.resetPassword.submitting' : 'auth.resetPassword.submit') }}
        </Button>
      </form>
      <RouterLink class="reset-password__link" :to="{ name: 'login' }" replace>
        {{ t('auth.resetPassword.backToLogin') }}
      </RouterLink>
    </template>

    <template v-else>
      <p class="reset-password__description">
        {{
          t(
            state === 'invalid'
              ? 'auth.resetPassword.invalidDescription'
              : 'auth.resetPassword.successDescription',
          )
        }}
      </p>
      <div class="reset-password__actions">
        <Button as-child class="h-13 w-full text-base leading-5.5 text-overlay">
          <RouterLink :to="{ name: state === 'invalid' ? 'forgotPassword' : 'login' }" replace>
            {{
              t(
                state === 'invalid'
                  ? 'auth.resetPassword.requestNewLink'
                  : 'auth.resetPassword.goToLogin',
              )
            }}
          </RouterLink>
        </Button>
        <RouterLink
          v-if="state === 'invalid'"
          class="reset-password__link"
          :to="{ name: 'login' }"
          replace
        >
          {{ t('auth.resetPassword.backToLogin') }}
        </RouterLink>
      </div>
    </template>
  </PasswordRecoveryLayout>
</template>

<script setup lang="ts">
import axios from 'axios';
import { computed, nextTick, onScopeDispose, ref, useId, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { ApiCode } from '@kanban/contracts/api';
import invalidIcon from '@/assets/password-recovery/reset-invalid.svg';
import lockIcon from '@/assets/password-recovery/reset-lock.svg';
import successIcon from '@/assets/password-recovery/reset-success.svg';
import signOutIcon from '@/assets/password-recovery/sign-out-lock.svg';
import PasswordRecoveryLayout from '@/components/account/passwordRecovery/PasswordRecoveryLayout.vue';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { Button } from '@/components/ui/button';
import { resetPasswordApi } from '@/services/auth';
import { getApiErrorResponse } from '@/services/http';

const screens = {
  form: { title: 'auth.resetPassword.title', icon: lockIcon, tone: 'action' },
  invalid: { title: 'auth.resetPassword.invalidTitle', icon: invalidIcon, tone: 'danger' },
  success: { title: 'auth.resetPassword.successTitle', icon: successIcon, tone: 'success' },
} as const;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const { t } = useI18n();
const route = useRoute();
const layout = useTemplateRef('layout');
const passwordId = useId();
const confirmationId = useId();
const noticeId = useId();
const password = ref('');
const confirmation = ref('');
const passwordError = ref<string | string[]>();
const confirmationError = ref<string>();
const requestError = ref<'auth.resetPassword.retryLater' | 'error.requestFailed'>();
const isSubmitting = ref(false);
const state = ref<keyof typeof screens>('form');
const appearance = computed(() => screens[state.value]);
const token = computed(() => {
  const value = route.params.token;
  return typeof value === 'string' && UUID_V4.test(value) ? value : null;
});
let submissionId = 0;

const clearPasswordErrors = () => {
  passwordError.value = undefined;
  confirmationError.value = undefined;
};

const clearForm = () => {
  password.value = '';
  confirmation.value = '';
  clearPasswordErrors();
  requestError.value = undefined;
};

watch(
  token,
  (value) => {
    submissionId += 1;
    clearForm();
    isSubmitting.value = false;
    state.value = value === null ? 'invalid' : 'form';
  },
  { immediate: true },
);

onScopeDispose(() => {
  submissionId += 1;
});

const validatePassword = () => {
  // Count Unicode characters the same way as the backend's class-validator decorators.
  const length = [...password.value.replace(/([^\uFE0E\uFE0F])[\uFE0E\uFE0F]/gu, '$1')].length;
  if (length === 0) passwordError.value = t('validation.required');
  else if (length < 8) passwordError.value = t('validation.passwordMinLength');
  else if (length > 72) passwordError.value = t('validation.passwordMaxLength');
  else passwordError.value = undefined;
};

const validateConfirmation = () => {
  if (confirmation.value === '') confirmationError.value = t('validation.required');
  else if (confirmation.value !== password.value)
    confirmationError.value = t('validation.passwordMismatch');
  else confirmationError.value = undefined;
};

const focusField = async (id: string) => {
  await nextTick();
  document.getElementById(id)?.focus();
};

const showResult = async (result: 'invalid' | 'success') => {
  clearForm();
  state.value = result;
  await nextTick();
  layout.value?.focusTitle();
};

const submit = async () => {
  const currentToken = token.value;
  if (currentToken === null || state.value !== 'form' || isSubmitting.value) return;
  requestError.value = undefined;
  validatePassword();
  validateConfirmation();
  if (passwordError.value || confirmationError.value) {
    await focusField(passwordError.value ? passwordId : confirmationId);
    return;
  }

  isSubmitting.value = true;
  const currentSubmission = ++submissionId;
  try {
    const response = await resetPasswordApi({ token: currentToken, password: password.value });
    if (currentSubmission !== submissionId) return;

    if (response.code === ApiCode.Success) await showResult('success');
    else requestError.value = 'error.requestFailed';
  } catch (error: unknown) {
    if (currentSubmission !== submissionId) return;

    const response = getApiErrorResponse(error);
    const fieldErrors = response?.code === ApiCode.ValidationError ? response.error : null;
    if (response?.code === ApiCode.PasswordResetTokenInvalid || fieldErrors?.token) {
      await showResult('invalid');
    } else if (fieldErrors?.password?.messages.length) {
      passwordError.value = fieldErrors.password.messages;
      await focusField(passwordId);
    } else {
      requestError.value =
        axios.isAxiosError(error) && error.response?.status === 503
          ? 'auth.resetPassword.retryLater'
          : 'error.requestFailed';
    }
  } finally {
    if (currentSubmission === submissionId) isSubmitting.value = false;
  }
};
</script>

<style scoped src="./reset-password-view.css"></style>
