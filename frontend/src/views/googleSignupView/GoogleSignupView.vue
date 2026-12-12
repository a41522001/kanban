<template>
  <main class="grid min-h-full place-items-center bg-auth-page px-4 py-8 sm:px-8 sm:py-12">
    <section
      :aria-labelledby="titleId"
      class="w-full min-w-0 max-w-md rounded-2xl border border-border bg-surface p-6 shadow-sm sm:p-9"
    >
      <Logo compact class="text-content-primary" />
      <h1
        :id="titleId"
        ref="heading"
        tabindex="-1"
        class="mt-6 text-2xl font-bold tracking-tight text-content-primary sm:text-3xl"
      >
        {{ t(issue ? `auth.googleSignup.${issue}.title` : 'auth.googleSignup.title') }}
      </h1>

      <p v-if="state === 'loading'" class="mt-5 text-content-secondary" role="status">
        {{ t('auth.googleSignup.loading') }}
      </p>

      <form
        v-else-if="state === 'form'"
        ref="form"
        class="mt-6 grid gap-3"
        method="post"
        novalidate
        @submit.prevent="submit"
      >
        <FormField
          v-slot="{ describedBy }"
          :input-id="emailId"
          :label="t('auth.fields.email.label')"
          :hint="t('auth.googleSignup.emailHint')"
        >
          <Input
            :id="emailId"
            :model-value="email"
            name="email"
            type="email"
            autocomplete="email"
            readonly
            :aria-describedby="describedBy"
          />
        </FormField>
        <FormField
          v-slot="{ invalid, describedBy }"
          :input-id="nameId"
          :label="t('auth.fields.name.label')"
          :error="nameError"
          required
          reserve-error-space
        >
          <Input
            :id="nameId"
            v-model="displayName"
            name="displayName"
            autocomplete="name"
            required
            :readonly="isSubmitting"
            :invalid="invalid"
            :aria-describedby="describedBy"
            @update:model-value="nameError = undefined"
          />
        </FormField>
        <div>
          <label class="flex min-h-12 items-center gap-3 text-sm leading-6 text-content-primary">
            <input
              v-model="acceptedTerms"
              name="acceptedTerms"
              type="checkbox"
              required
              class="size-4 shrink-0 accent-content-primary"
              :disabled="isSubmitting"
              :aria-invalid="Boolean(termsError) || undefined"
              :aria-describedby="termsError ? termsErrorId : undefined"
              @change="termsError = undefined"
            />
            <span>{{ t('auth.signup.agreeToPolicy') }}</span>
          </label>
          <div class="min-h-5" data-slot="field-message">
            <p
              v-if="termsError"
              :id="termsErrorId"
              class="text-sm leading-5 text-feedback-danger"
              role="alert"
            >
              {{ termsError }}
            </p>
          </div>
        </div>
        <p v-if="formError" class="text-sm text-feedback-danger" role="alert">
          {{ formError }}
        </p>
        <Button
          type="submit"
          class="min-h-12 w-full text-base text-white"
          :loading="isSubmitting"
        >
          {{ t(isSubmitting ? 'auth.signup.submitting' : 'auth.signup.submit') }}
        </Button>
      </form>

      <div v-else-if="issue" class="mt-3">
        <p class="leading-6 text-content-secondary">
          {{ t(`auth.googleSignup.${issue}.description`) }}
        </p>
        <Button
          v-if="issue === 'loadError'"
          type="button"
          class="mt-6 min-h-12 w-full text-base text-overlay"
          @click="loadDraft"
        >
          {{ t('auth.googleSignup.retryLoad') }}
        </Button>
        <Button
          v-else-if="issue === 'expired'"
          as="a"
          :href="googleOAuthStartUrl"
          class="mt-6 min-h-12 w-full text-base text-overlay"
        >
          {{ t('auth.googleSignup.retryGoogle') }}
        </Button>
      </div>

      <Button
        v-if="issue === 'conflict' || issue === 'submitError'"
        as-child
        class="mt-6 min-h-12 w-full text-base text-overlay"
      >
        <RouterLink :to="{ name: 'login' }" replace>{{ t('auth.signup.signIn') }}</RouterLink>
      </Button>
      <Button v-else as-child variant="link" class="mt-2 min-h-12 w-full text-content-primary">
        <RouterLink :to="{ name: 'login' }" replace>{{ t('auth.signup.signIn') }}</RouterLink>
      </Button>
    </section>
  </main>
</template>

<script setup lang="ts">
import { isAxiosError } from 'axios';
import { computed, nextTick, onMounted, onScopeDispose, ref, useId, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { ApiCode } from '@kanban/contracts/api';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import Logo from '@/components/shared/Logo/Logo.vue';
import { Button } from '@/components/ui/button';
import { confirmGoogleSignupApi, getGoogleSignupDraftApi } from '@/services/auth';
import { getApiErrorResponse, getApiUrl } from '@/services/http';
import { useUserStore } from '@/stores/user';

type SignupIssue = 'expired' | 'conflict' | 'loadError' | 'submitError';

const { t } = useI18n();
const router = useRouter();
const userStore = useUserStore();
const state = ref<'loading' | 'form' | SignupIssue>('loading');
const email = ref('');
const displayName = ref('');
const acceptedTerms = ref(false);
const nameError = ref<string>();
const termsError = ref<string>();
const formError = ref<string>();
const isSubmitting = ref(false);
const titleId = useId();
const emailId = useId();
const nameId = useId();
const termsErrorId = useId();
const form = useTemplateRef<HTMLFormElement>('form');
const heading = useTemplateRef<HTMLElement>('heading');
const googleOAuthStartUrl = getApiUrl('/auth/google/start');
const issue = computed(() =>
  state.value === 'form' || state.value === 'loading' ? null : state.value,
);

let active = true;
onScopeDispose(() => {
  active = false;
});

async function showIssue(nextIssue: SignupIssue) {
  state.value = nextIssue;
  await nextTick();
  heading.value?.focus();
}

async function loadDraft() {
  state.value = 'loading';

  try {
    const { data } = await getGoogleSignupDraftApi();
    if (!active) return;

    if (!data) {
      await showIssue('loadError');
      return;
    }

    email.value = data.email;
    displayName.value = data.displayName;
    state.value = 'form';
  } catch (error: unknown) {
    if (!active) return;
    await showIssue(
      isAxiosError(error) && error.response?.status === 410 ? 'expired' : 'loadError',
    );
  }
}

async function focusInvalidField() {
  await nextTick();
  form.value?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
}

async function submit() {
  if (state.value !== 'form' || isSubmitting.value) return;

  const name = displayName.value.trim();
  nameError.value = undefined;
  if (!name) {
    nameError.value = t('validation.required');
  } else if (Array.from(name).length > 100) {
    nameError.value = t('validation.displayNameMaxLength');
  }
  termsError.value = acceptedTerms.value ? undefined : t('validation.policyRequired');
  formError.value = undefined;

  if (nameError.value || termsError.value) {
    await focusInvalidField();
    return;
  }

  isSubmitting.value = true;
  try {
    await confirmGoogleSignupApi({ displayName: name, acceptedTerms: true });
    if (!active) return;

    userStore.resetUser();
    await router.replace({ name: 'workspace' });
  } catch (error: unknown) {
    if (!active) return;

    const status = isAxiosError(error) ? error.response?.status : undefined;
    if (status === 409 || status === 410) {
      await showIssue(status === 409 ? 'conflict' : 'expired');
      return;
    }

    const response = getApiErrorResponse(error);
    if (response?.code === ApiCode.ValidationError) {
      nameError.value = response.error?.displayName?.messages[0];
      termsError.value = response.error?.acceptedTerms?.messages[0];
      if (nameError.value || termsError.value) {
        isSubmitting.value = false;
        await focusInvalidField();
      } else {
        formError.value = t('error.requestFailed');
      }
      return;
    }

    await showIssue('submitError');
  } finally {
    isSubmitting.value = false;
  }
}

onMounted(loadDraft);
</script>
