<template>
  <Dialog :open="true" @update:open="handleOpenChange">
    <DialogContent
      :show-close-button="false"
      class="max-h-[calc(100dvh-2rem)] gap-5.5 overflow-y-auto rounded-surface border-0 bg-surface px-5 pt-4 pb-7 text-content-primary sm:max-w-[520px] sm:gap-5 sm:px-8 sm:py-5"
      @close-auto-focus="handleCloseFocus"
    >
      <header class="flex h-15 items-center border-b border-border pb-4">
        <DialogTitle class="text-xl font-bold sm:text-2xl">新增欄位</DialogTitle>
        <DialogDescription class="sr-only">在看板最右側新增一個空白欄位。</DialogDescription>
      </header>

      <form class="grid gap-5 text-sm" novalidate @submit.prevent="handleSubmit">
        <FormField
          input-id="column-title"
          label="欄位名稱"
          required
          :error="titleError"
          class="gap-1!"
        >
          <template #default="{ invalid, describedBy }">
            <Input
              id="column-title"
              v-model="title"
              required
              class="h-12 text-base sm:text-sm"
              placeholder="例如：等待部署"
              :disabled="isCreating"
              :invalid="invalid"
              :aria-describedby="describedBy"
              @update:model-value="serverError = undefined"
            />
          </template>
        </FormField>

        <fieldset :disabled="isCreating">
          <legend class="mb-1 font-bold">欄位顏色</legend>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label v-for="color in boardColumnColorList" :key="color.value" class="relative">
              <input
                v-model="colorKey"
                type="radio"
                name="column-color"
                :value="color.value"
                :aria-label="color.title"
                class="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0 disabled:cursor-wait"
              />
              <span
                class="relative grid h-12 place-items-center rounded-control border border-border peer-hover:border-action-primary peer-checked:border-action-primary-hover peer-checked:bg-action-primary-soft peer-focus-visible:ring-3 peer-focus-visible:ring-action-primary/30 sm:h-15"
              >
                <span
                  class="size-6 rounded-full sm:size-7"
                  :class="boardColumnColorMap[color.value].accentClass"
                />
                <Check
                  v-if="colorKey === color.value"
                  aria-hidden="true"
                  :size="16"
                  :stroke-width="3"
                  class="absolute right-3 sm:top-2 sm:right-2"
                />
              </span>
            </label>
          </div>
        </fieldset>

        <div class="mt-2 flex justify-end gap-3 sm:mt-0">
          <Button
            type="button"
            variant="outline"
            class="h-12 w-24 sm:h-11 sm:w-18"
            :disabled="isCreating"
            @click="emit('close')"
            >取消</Button
          >
          <Button
            type="submit"
            class="h-12 flex-1 sm:h-11 sm:flex-none"
            :disabled="!canSubmit"
            :loading="isCreating"
            >新增欄位</Button
          >
        </div>
      </form>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="關閉新增欄位視窗"
        class="absolute top-4 right-5 bg-surface-subtle text-content-secondary sm:top-5 sm:right-8"
        :disabled="isCreating"
        @click="emit('close')"
      >
        <X class="size-5" aria-hidden="true" />
      </Button>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { isAxiosError } from 'axios';
import { Check, X } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { ApiCode } from '@kanban/contracts/api';
import type { AddColumnResult, BoardColumnColorKey } from '@kanban/contracts/board';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { boardColumnColorList, boardColumnColorMap } from '@/constants/boardColumnColors';
import { addColumnApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';

const props = defineProps<{ projectId: string }>();
const emit = defineEmits<{
  close: [];
  created: [result: AddColumnResult];
  stale: [];
}>();

const title = ref('');
const colorKey = ref<BoardColumnColorKey>('coral');
const isCreating = ref(false);
const serverError = ref<string>();
const trimmedTitle = computed(() => title.value.trim());
const titleError = computed(() =>
  Array.from(trimmedTitle.value).length > 80 ? '欄位名稱不可超過 80 字' : serverError.value,
);
const canSubmit = computed(() => !!trimmedTitle.value && !titleError.value && !isCreating.value);
let disposed = false;
let created = false;
onBeforeUnmount(() => {
  disposed = true;
});

const handleOpenChange = (open: boolean) => {
  if (!open && !isCreating.value) emit('close');
};

const handleCloseFocus = (event: Event) => {
  // 成功時由看板聚焦新欄位，取消時保留對話框預設的焦點還原。
  if (created) event.preventDefault();
};

const handleSubmit = async () => {
  if (!canSubmit.value) return;
  isCreating.value = true;
  try {
    const { data } = await addColumnApi({
      projectId: props.projectId,
      title: trimmedTitle.value,
      colorKey: colorKey.value,
    });
    if (disposed) return;
    if (!data) {
      toast.error('新增欄位失敗，請稍後再試。');
      return;
    }
    created = true;
    emit('created', data);
  } catch (error) {
    if (disposed) return;
    const apiError = getApiErrorResponse(error);
    if (apiError?.code === ApiCode.ValidationError) {
      serverError.value = apiError.error?.title?.messages[0] ?? apiError.message;
    } else if (
      apiError?.code === ApiCode.ResourceNotFound ||
      (isAxiosError(error) && error.response?.status === 403)
    ) {
      toast.error('無法新增欄位，正在重新確認專案權限。');
      emit('stale');
    } else {
      toast.error(apiError?.message ?? '新增欄位失敗，請稍後再試。');
    }
  } finally {
    isCreating.value = false;
  }
};
</script>
