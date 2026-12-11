<template>
  <main class="signup">
    <aside class="signup__sidebar">
      <Logo class="signup__sidebar-logo" />

      <div class="signup__sidebar-content">
        <p class="signup__sidebar-title">
          {{ t('auth.sidebar.signup.titleLineOne') }}
        </p>
        <p class="signup__sidebar-title signup__sidebar-title--spaced">
          {{ t('auth.sidebar.signup.titleLineTwo') }}
        </p>
        <p class="signup__sidebar-description">{{ t('auth.sidebar.signup.description') }}</p>
        <ol class="signup__timeline">
          <li class="signup__timeline-item">
            <span class="signup__timeline-step signup__timeline-step--primary"> 01 </span>

            <div class="signup__timeline-content">
              <p class="signup__timeline-title">
                {{ t('auth.sidebar.timeline.setup.title') }}
              </p>
              <p class="signup__timeline-description">
                {{ t('auth.sidebar.timeline.setup.description') }}
              </p>
            </div>
          </li>

          <li class="signup__timeline-item">
            <span class="signup__timeline-step signup__timeline-step--active"> 02 </span>

            <div class="signup__timeline-content">
              <p class="signup__timeline-title">
                {{ t('auth.sidebar.timeline.sync.title') }}
              </p>
              <p class="signup__timeline-description">
                {{ t('auth.sidebar.timeline.sync.description') }}
              </p>
            </div>
          </li>

          <li class="signup__timeline-item">
            <span class="signup__timeline-step signup__timeline-step--pending"> 03 </span>

            <div class="signup__timeline-content">
              <p class="signup__timeline-title">
                {{ t('auth.sidebar.timeline.progress.title') }}
              </p>
              <p class="signup__timeline-description">
                {{ t('auth.sidebar.timeline.progress.description') }}
              </p>
            </div>
          </li>
        </ol>
      </div>

      <p class="signup__tagline">
        {{ t('brand.tagline') }}
      </p>
    </aside>

    <section class="signup__content">
      <div class="signup__panel">
        <div class="signup__mobile-brand">
          <Logo class="signup__mobile-logo" />
          <span class="signup__mobile-accent" />
        </div>

        <p class="signup__eyebrow">{{ t('auth.signup.eyebrow') }}</p>
        <h1 class="signup__title">
          {{ t('auth.signup.title') }}
        </h1>
        <p class="signup__description">{{ t('auth.signup.description') }}</p>

        <form class="signup__form" novalidate @submit.prevent="handleSignup">
          <FormField
            v-slot="{ invalid, describedBy }"
            class="signup__field"
            input-id="name"
            :label="t('auth.fields.name.label')"
            required
            reserve-error-space
            :error="fieldErrors.displayName"
          >
            <Input
              v-model="signupForm.displayName"
              id="name"
              type="text"
              autocomplete="name"
              required
              maxlength="100"
              :invalid="invalid"
              :aria-describedby="describedBy"
              :placeholder="t('auth.fields.name.placeholder')"
              @update:model-value="clearFieldError('displayName')"
              @blur="validateField('displayName')"
            />
          </FormField>
          <FormField
            v-slot="{ invalid, describedBy }"
            class="signup__field"
            input-id="email"
            :label="t('auth.fields.email.label')"
            required
            reserve-error-space
            :error="fieldErrors.email"
          >
            <Input
              v-model="signupForm.email"
              id="email"
              type="email"
              autocomplete="email"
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
            class="signup__field"
            input-id="password"
            :label="t('auth.fields.password.label')"
            required
            reserve-error-space
            :error="fieldErrors.password"
          >
            <Input
              v-model="signupForm.password"
              id="password"
              type="password"
              autocomplete="new-password"
              required
              minlength="8"
              maxlength="72"
              :invalid="invalid"
              :aria-describedby="describedBy"
              :placeholder="t('auth.fields.password.placeholder')"
              @update:model-value="clearPasswordErrors"
              @blur="validatePasswordFields"
            />
          </FormField>
          <FormField
            v-slot="{ invalid, describedBy }"
            class="signup__field"
            input-id="confirmPassword"
            :label="t('auth.fields.confirmPassword.label')"
            required
            reserve-error-space
            :error="fieldErrors.confirmPassword"
          >
            <Input
              v-model="signupForm.confirmPassword"
              id="confirmPassword"
              type="password"
              autocomplete="new-password"
              required
              minlength="8"
              maxlength="72"
              :invalid="invalid"
              :aria-describedby="describedBy"
              :placeholder="t('auth.fields.confirmPassword.placeholder')"
              @update:model-value="clearFieldError('confirmPassword')"
              @blur="validateField('confirmPassword')"
            />
          </FormField>
          <div class="signup__policy">
            <div class="signup__policy-choice">
              <input
                v-model="signupForm.checkPolicy"
                id="policy"
                type="checkbox"
                :class="[
                  'signup__policy-checkbox',
                  { 'signup__policy-checkbox--invalid': fieldErrors.checkPolicy },
                ]"
                :aria-invalid="Boolean(fieldErrors.checkPolicy) || undefined"
                :aria-describedby="fieldErrors.checkPolicy ? 'policy-error' : undefined"
                @change="validateField('checkPolicy')"
              />
              <label for="policy" class="signup__policy-label">{{
                t('auth.signup.agreeToPolicy')
              }}</label>
            </div>
            <div class="signup__policy-message" data-slot="field-message">
              <p
                v-if="fieldErrors.checkPolicy"
                id="policy-error"
                class="signup__policy-error"
                role="alert"
              >
                {{ fieldErrors.checkPolicy[0] }}
              </p>
            </div>
          </div>
          <Button
            type="submit"
            :disabled="isSubmitDisabled"
            :loading="isSubmitting"
            :aria-describedby="rateLimit.isActive.value ? 'signup-rate-limit' : undefined"
          >
            {{ t('auth.signup.submit') }}
          </Button>
          <p
            v-if="rateLimit.isActive.value"
            id="signup-rate-limit"
            class="signup__rate-limit"
            role="status"
          >
            {{ t('auth.common.rateLimited', { time: rateLimit.countdown.value }) }}
          </p>
        </form>
        <div class="signup__divider">
          <span class="signup__divider-line"></span>
          <span class="signup__divider-text">{{ t('auth.common.divider') }}</span>
          <span class="signup__divider-line"></span>
        </div>
        <Button
          as="a"
          :href="googleOAuthStartUrl"
          variant="secondary"
          class="signup__google-button"
        >
          <span class="signup__google-icon"><img :src="googleLogo" alt="" /></span>
          <span>{{ t('auth.common.googleSignIn') }}</span>
        </Button>
        <div class="signup__login-prompt">
          <span class="signup__login-text">{{ t('auth.signup.hasAccount') }}</span>
          <button type="button" class="signup__login-link" @click="goLoginPage">
            {{ t('auth.signup.signIn') }}
          </button>
        </div>
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import googleLogo from '/img/google-logo.png';
import Logo from '@/components/shared/Logo/Logo.vue';
import { Button } from '@/components/ui/button';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { computed, ref } from 'vue';
import { ApiCode } from '@kanban/contracts/api';
import { signupApi } from '@/services/auth';
import { getApiErrorResponse, getApiUrl } from '@/services/http';
import { useAlertStore } from '@/stores/alert';
import { useLoadingStore } from '@/stores/loading';
import { useEmailVerificationStore } from '@/stores/emailVerification';
import { parseRetryAfterSeconds, useRetryCountdown } from '@/composables/useRetryCountdown';
import {
  createSignupForm,
  mapSignupFieldErrors,
  toSignupRequest,
  validateSignupField,
  validateSignupForm,
  type SignupFieldMessages,
  type SignupFieldName,
} from './signup';

const { t } = useI18n();
const router = useRouter();
const googleOAuthStartUrl = getApiUrl('/auth/google/start');
const alertStore = useAlertStore();
const loadingStore = useLoadingStore();
const verification = useEmailVerificationStore();
const signupForm = ref(createSignupForm());
const fieldErrors = ref<SignupFieldMessages>({});
const isSubmitting = ref(false);
// Counts down after a 429 so the user does not spend more attempts from this IP.
const rateLimit = useRetryCountdown();

const isSubmitDisabled = computed(() => {
  return isSubmitting.value || rateLimit.isActive.value;
});

const goLoginPage = () => {
  router.push({ name: 'login' });
};

const clearFieldError = (field: SignupFieldName) => {
  delete fieldErrors.value[field];
};

const clearPasswordErrors = () => {
  clearFieldError('password');
  clearFieldError('confirmPassword');
};

const validateField = (field: SignupFieldName) => {
  const messages = validateSignupField(field, signupForm.value, t);

  if (messages) {
    fieldErrors.value[field] = messages;
    return;
  }

  clearFieldError(field);
};

const validatePasswordFields = () => {
  validateField('password');

  if (signupForm.value.confirmPassword !== '') {
    validateField('confirmPassword');
  }
};

const handleSignup = async () => {
  if (isSubmitDisabled.value) {
    return;
  }

  fieldErrors.value = validateSignupForm(signupForm.value, t);

  if (Object.keys(fieldErrors.value).length > 0) {
    return;
  }

  isSubmitting.value = true;

  try {
    const request = toSignupRequest(signupForm.value);
    const response = await loadingStore.withLoading(
      () => signupApi(request),
      t('auth.signup.submitting'),
    );

    signupForm.value.password = '';
    signupForm.value.confirmPassword = '';
    if (!response.data) {
      alertStore.openAlert({ content: t('auth.signup.resultUnknown') });
      return;
    }
    const queueFailed =
      response.code === ApiCode.SignupEmailQueueFailed || response.data.emailQueued === false;
    verification.setSignupResult(
      request.email.toLowerCase(),
      !queueFailed,
      response.data.retryAfterSeconds,
    );
    await router.push({ name: 'checkEmail' });
    if (queueFailed) {
      alertStore.openAlert({ content: t('auth.signup.emailQueueFailed') });
    }
  } catch (error: unknown) {
    const response = getApiErrorResponse(error);

    const retryAfterSeconds =
      response?.code === ApiCode.SignupRateLimited ? parseRetryAfterSeconds(response.data) : null;
    if (retryAfterSeconds !== null) {
      rateLimit.start(retryAfterSeconds);
      return;
    }

    fieldErrors.value = mapSignupFieldErrors(response?.error ?? null);
    if (response?.code === ApiCode.EmailAlreadyRegistered) {
      fieldErrors.value.email = [t('auth.signup.emailAlreadyRegistered')];
      return;
    }

    if (response?.code === ApiCode.ValidationError) {
      return;
    }

    alertStore.openAlert({
      content: t('auth.signup.resultUnknown'),
      confirmText: t('auth.common.confirm'),
    });
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<style scoped src="./signup-view.css"></style>
