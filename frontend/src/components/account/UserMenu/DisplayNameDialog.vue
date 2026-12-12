<template>
  <Dialog :open="open" @update:open="handleOpenChange">
    <DialogContent
      class="rounded-surface border-border bg-surface text-content-primary sm:max-w-md"
      :show-close-button="false"
      @close-auto-focus="emit('closeAutoFocus', $event)"
      @escape-key-down="handleDismissAttempt"
      @pointer-down-outside="handleDismissAttempt"
    >
      <DialogHeader>
        <DialogTitle>{{ t('userMenu.changeDisplayName') }}</DialogTitle>
        <DialogDescription>{{ t('displayNameDialog.description') }}</DialogDescription>
      </DialogHeader>

      <form ref="form" class="grid gap-2" novalidate @submit.prevent="handleSubmit">
        <FormField
          :input-id="nameId"
          :label="t('auth.fields.name.label')"
          :error="nameError"
          required
          reserve-error-space
        >
          <template #default="{ invalid, describedBy }">
            <Input
              :id="nameId"
              v-model="displayName"
              name="displayName"
              autocomplete="nickname"
              enterkeyhint="done"
              required
              :readonly="isSaving"
              :invalid="invalid"
              :aria-describedby="describedBy"
              @update:model-value="nameError = undefined"
            />
          </template>
        </FormField>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            :disabled="isSaving"
            @click="handleOpenChange(false)"
          >
            {{ t('displayNameDialog.cancel') }}
          </Button>
          <Button type="submit" :loading="isSaving">
            {{ isSaving ? t('displayNameDialog.saving') : t('displayNameDialog.save') }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { ApiCode } from '@kanban/contracts/api';
import { nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { toast } from 'vue-sonner';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getApiErrorResponse } from '@/services/http';
import { updateDisplayNameApi } from '@/services/user';
import { useUserStore } from '@/stores/user';

const open = defineModel<boolean>('open', { required: true });
const emit = defineEmits<{ closeAutoFocus: [event: Event] }>();
const { t } = useI18n();
const userStore = useUserStore();
const nameId = useId();
const form = useTemplateRef<HTMLFormElement>('form');
const displayName = ref('');
const nameError = ref<string>();
const isSaving = ref(false);

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      displayName.value = userStore.user?.displayName ?? '';
      nameError.value = undefined;
    }
  },
  { immediate: true },
);

const handleOpenChange = (value: boolean) => {
  if (!isSaving.value) open.value = value;
};

const handleDismissAttempt = (event: Event) => {
  if (isSaving.value) event.preventDefault();
};

const showNameError = async (message: string) => {
  nameError.value = message;
  await nextTick();
  form.value?.querySelector<HTMLInputElement>('[name="displayName"]')?.focus();
};

const handleSubmit = async () => {
  const accountEmail = userStore.user?.email;
  if (!open.value || isSaving.value || !accountEmail) return;

  const name = displayName.value.trim();
  if (!name) {
    await showNameError(t('validation.required'));
    return;
  }
  if (Array.from(name).length > 100) {
    await showNameError(t('validation.displayNameMaxLength'));
    return;
  }

  nameError.value = undefined;
  isSaving.value = true;
  try {
    const { data } = await updateDisplayNameApi({ displayName: name });
    if (userStore.user?.email !== accountEmail) return;
    if (!data) throw new Error('Missing display name response');

    userStore.setDisplayName(data.displayName);
    toast.success(t('displayNameDialog.saved'));
    open.value = false;
  } catch (error: unknown) {
    if (userStore.user?.email !== accountEmail) return;

    const response = getApiErrorResponse(error);
    const fieldError = response?.error?.displayName?.messages[0];
    if (response?.code === ApiCode.ValidationError && fieldError) {
      await showNameError(fieldError);
    } else {
      toast.error(t('error.requestFailed'));
    }
  } finally {
    isSaving.value = false;
  }
};
</script>
