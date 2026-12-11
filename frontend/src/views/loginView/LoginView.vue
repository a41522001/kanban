<template>
  <main class="login">
    <aside class="login__sidebar">
      <Logo class="login__sidebar-logo" />

      <div class="login__sidebar-content">
        <p class="login__sidebar-title">
          {{ t('auth.sidebar.login.titleLineOne') }}
        </p>
        <p class="login__sidebar-title login__sidebar-title--spaced">
          {{ t('auth.sidebar.login.titleLineTwo') }}
        </p>
        <p class="login__sidebar-description">
          {{ t('auth.sidebar.login.description') }}
        </p>
        <ol class="login__timeline">
          <li class="login__timeline-item">
            <span class="login__timeline-step login__timeline-step--primary"> 01 </span>

            <div class="login__timeline-content">
              <p class="login__timeline-title">
                {{ t('auth.sidebar.timeline.setup.title') }}
              </p>
              <p class="login__timeline-description">
                {{ t('auth.sidebar.timeline.setup.description') }}
              </p>
            </div>
          </li>

          <li class="login__timeline-item">
            <span class="login__timeline-step login__timeline-step--active"> 02 </span>

            <div class="login__timeline-content">
              <p class="login__timeline-title">
                {{ t('auth.sidebar.timeline.sync.title') }}
              </p>
              <p class="login__timeline-description">
                {{ t('auth.sidebar.timeline.sync.description') }}
              </p>
            </div>
          </li>

          <li class="login__timeline-item">
            <span class="login__timeline-step login__timeline-step--pending"> 03 </span>

            <div class="login__timeline-content">
              <p class="login__timeline-title">
                {{ t('auth.sidebar.timeline.progress.title') }}
              </p>
              <p class="login__timeline-description">
                {{ t('auth.sidebar.timeline.progress.description') }}
              </p>
            </div>
          </li>
        </ol>
      </div>

      <p class="login__tagline">
        {{ t('brand.tagline') }}
      </p>
    </aside>

    <section class="login__content">
      <div class="login__panel">
        <div class="login__mobile-brand">
          <Logo class="login__mobile-logo" />
          <span class="login__mobile-accent" />
        </div>

        <p class="login__eyebrow">{{ t('auth.login.eyebrow') }}</p>
        <h1 class="login__title">
          {{ t('auth.login.title') }}
        </h1>
        <p class="login__description">{{ t('auth.login.description') }}</p>

        <form class="login__form" novalidate @submit.prevent="handleLogin">
          <FormField
            v-slot="{ invalid, describedBy }"
            class="login__field"
            input-id="email"
            :label="t('auth.fields.email.label')"
            required
            reserve-error-space
            :error="fieldErrors.email"
          >
            <Input
              v-model="loginForm.email"
              id="email"
              type="email"
              autocomplete="email"
              clearable
              required
              maxlength="320"
              :invalid="invalid"
              :aria-describedby="describedBy"
              :placeholder="t('auth.fields.email.placeholder')"
              @update:model-value="clearFieldError('email')"
              @blur="validateField('email')"
            />
          </FormField>
          <FormField
            v-slot="{ invalid, describedBy }"
            class="login__field"
            input-id="password"
            :label="t('auth.fields.password.label')"
            required
            reserve-error-space
            :error="fieldErrors.password"
          >
            <Input
              v-model="loginForm.password"
              id="password"
              type="password"
              autocomplete="current-password"
              required
              minlength="8"
              maxlength="72"
              :invalid="invalid"
              :aria-describedby="describedBy"
              :placeholder="t('auth.fields.password.placeholder')"
              @update:model-value="clearFieldError('password')"
              @blur="validateField('password')"
            />
          </FormField>
          <RouterLink :to="{ name: 'forgotPassword' }" class="login__forgot-password">
            {{ t('auth.login.forgotPassword') }}
          </RouterLink>
          <Button
            type="submit"
            :disabled="isSubmitDisabled"
            :loading="isSubmitting"
            :aria-describedby="rateLimit.isActive.value ? 'login-rate-limit' : undefined"
          >
            {{ t('auth.login.submit') }}
          </Button>
          <p
            v-if="rateLimit.isActive.value"
            id="login-rate-limit"
            class="login__rate-limit"
            role="status"
          >
            {{ t('auth.common.rateLimited', { time: rateLimit.countdown.value }) }}
          </p>
        </form>
        <div class="login__divider">
          <span class="login__divider-line"></span>
          <span class="login__divider-text">{{ t('auth.common.divider') }}</span>
          <span class="login__divider-line"></span>
        </div>
        <div role="alert">
          <p v-if="googleErrorMessage" :id="googleErrorId" class="login__google-error">
            {{ googleErrorMessage }}
          </p>
        </div>
        <Button
          as="a"
          :href="googleOAuthStartUrl"
          variant="secondary"
          class="login__google-button hover:bg-action-primary-soft"
          :aria-describedby="googleErrorMessage ? googleErrorId : undefined"
        >
          <span class="login__google-icon"><img :src="googleLogo" alt="" /></span>
          <span>{{ t('auth.common.googleContinue') }}</span>
        </Button>
        <div class="login__signup-prompt">
          <span class="login__signup-text">{{ t('auth.login.noAccount') }}</span>
          <button type="button" class="login__signup-link" @click="goSignupPage">
            {{ t('auth.login.createAccount') }}
          </button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import googleLogo from '/img/google-logo.png';
import { Button } from '@/components/ui/button';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import Logo from '@/components/shared/Logo/Logo.vue';
import { computed, ref, useId } from 'vue';
import { ApiCode } from '@kanban/contracts/api';
import { loginApi } from '@/services/auth';
import { getApiErrorResponse, getApiUrl } from '@/services/http';
import { useAlertStore } from '@/stores/alert';
import { useLoadingStore } from '@/stores/loading';
import { useUserStore } from '@/stores/user';
import { useEmailVerificationStore } from '@/stores/emailVerification';
import { parseRetryAfterSeconds, useRetryCountdown } from '@/composables/useRetryCountdown';
import {
  createLoginForm,
  mapLoginFieldErrors,
  toLoginRequest,
  validateLoginField,
  validateLoginForm,
  type LoginFieldMessages,
  type LoginFieldName,
} from './login';

const googleErrorKeys = new Map([
  ['rate_limited', 'auth.login.googleErrors.rateLimited'],
  ['unavailable', 'auth.login.googleErrors.unavailable'],
  ['invalid_state', 'auth.login.googleErrors.invalidState'],
  ['cancelled', 'auth.login.googleErrors.cancelled'],
  ['ineligible_email', 'auth.login.googleErrors.ineligibleEmail'],
  ['use_password', 'auth.login.googleErrors.usePassword'],
  ['email_in_use', 'auth.login.googleErrors.emailInUse'],
]);

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const googleErrorId = useId();
const googleOAuthStartUrl = getApiUrl('/auth/google/start');
const googleErrorMessage = computed(() => {
  const error = route.query.googleError;
  const key = typeof error === 'string' ? googleErrorKeys.get(error) : undefined;
  return key ? t(key) : undefined;
});
const loadingStore = useLoadingStore();
const alertStore = useAlertStore();
const userStore = useUserStore();
const verification = useEmailVerificationStore();
const loginForm = ref(createLoginForm());
const fieldErrors = ref<LoginFieldMessages>({});
const isSubmitting = ref(false);
// Counts down after a 429; the server rejects every attempt until then, even a correct password.
const rateLimit = useRetryCountdown();

const isSubmitDisabled = computed(() => {
  return isSubmitting.value || rateLimit.isActive.value;
});

const goSignupPage = () => {
  router.push({ name: 'signup' });
};

const goWorkspacePage = () => {
  verification.clear();
  userStore.resetUser();
  void router.push({ name: 'workspace' });
};

const clearFieldError = (field: LoginFieldName) => {
  delete fieldErrors.value[field];
};

const validateField = (field: LoginFieldName) => {
  const messages = validateLoginField(field, loginForm.value, t);

  if (messages) {
    fieldErrors.value[field] = messages;
    return;
  }

  clearFieldError(field);
};

const handleLogin = async () => {
  if (isSubmitDisabled.value) {
    return;
  }

  fieldErrors.value = validateLoginForm(loginForm.value, t);

  if (Object.keys(fieldErrors.value).length > 0) {
    return;
  }

  isSubmitting.value = true;

  try {
    const response = await loadingStore.withLoading(
      () => loginApi(toLoginRequest(loginForm.value)),
      t('auth.login.submitting'),
    );

    alertStore.openAlert({
      content: response.message,
      confirm: goWorkspacePage,
    });
  } catch (error: unknown) {
    const response = getApiErrorResponse(error);

    const data = response?.data;
    if (
      response?.code === ApiCode.EmailVerificationRequired &&
      typeof data === 'object' &&
      data !== null &&
      'email' in data &&
      typeof data.email === 'string' &&
      data.email.trim()
    ) {
      loginForm.value.password = '';
      verification.setEmail(data.email);
      await router.push({ name: 'checkEmail' });
      return;
    }

    const retryAfterSeconds =
      response?.code === ApiCode.LoginRateLimited ? parseRetryAfterSeconds(data) : null;
    if (retryAfterSeconds !== null) {
      // The password was not checked, so keep it for the retry after the countdown.
      rateLimit.start(retryAfterSeconds);
      return;
    }

    fieldErrors.value = mapLoginFieldErrors(response?.error ?? null);

    if (response?.code === ApiCode.ValidationError) {
      return;
    }

    alertStore.openAlert({
      content: response?.message ?? t('error.requestFailed'),
    });
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<style scoped src="./login-view.css"></style>
