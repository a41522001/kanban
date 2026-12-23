<template>
  <Dialog :open="true" @update:open="handleOpenChange">
    <DialogContent
      :show-close-button="false"
      class="max-h-[calc(100dvh-2rem)] gap-5.5 overflow-y-auto rounded-surface border-0 bg-surface px-5 pt-4 pb-7 text-content-primary sm:max-w-[520px] sm:gap-5 sm:px-8 sm:py-5"
      @close-auto-focus="handleCloseFocus"
    >
      <header class="flex h-15 items-center border-b border-border pb-4">
        <DialogTitle class="text-xl font-bold sm:text-2xl">{{ dialogTitle }}</DialogTitle>
        <DialogDescription class="sr-only">{{
          base ? '修改欄位名稱與顏色。' : '在看板最右側新增一個空白欄位。'
        }}</DialogDescription>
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
              :disabled="isSaving"
              :readonly="isArchived"
              :invalid="invalid"
              :aria-describedby="describedBy"
              @update:model-value="serverTitleError = undefined"
            />
          </template>
        </FormField>

        <fieldset
          :disabled="isSaving || isArchived"
          :aria-describedby="colorError ? 'column-color-error' : undefined"
          @change="colorError = undefined"
        >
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
          <p
            v-if="colorError"
            id="column-color-error"
            class="mt-1 text-feedback-danger"
            role="alert"
          >
            {{ colorError }}
          </p>
        </fieldset>

        <div
          v-if="hasConflict && !isSaving"
          role="alert"
          class="grid gap-2 rounded-control bg-flow-review-soft p-3"
        >
          <template v-if="column">
            欄位已被其他成員修改。載入最新內容會取代目前的輸入。
            <Button type="button" variant="outline" @click="loadLatest">
              {{ hasLatest ? '載入最新內容' : '重新取得欄位' }}
            </Button>
          </template>
          <template v-else>這個欄位已封存，無法儲存變更。請先複製需要保留的內容。</template>
        </div>

        <div class="mt-2 flex justify-end gap-3 sm:mt-0">
          <Button
            type="button"
            variant="outline"
            class="h-12 w-24 sm:h-11 sm:w-18"
            :disabled="isSaving"
            @click="emit('close')"
            >取消</Button
          >
          <Button
            type="submit"
            class="h-12 flex-1 sm:h-11 sm:flex-none"
            :disabled="!canSubmit"
            :loading="isSaving"
            >{{ base ? '儲存變更' : '新增欄位' }}</Button
          >
        </div>
      </form>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        :aria-label="'關閉' + dialogTitle + '視窗'"
        class="absolute top-4 right-5 bg-surface-subtle text-content-secondary sm:top-5 sm:right-8"
        :disabled="isSaving"
        @click="emit('close')"
      >
        <X class="size-5" aria-hidden="true" />
      </Button>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { isAxiosError } from 'axios';
import { Check, X } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { ApiCode } from '@kanban/contracts/api';
import type {
  AddColumnResult,
  BoardColumnColorKey,
  UpdateColumnResult,
} from '@kanban/contracts/board';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { boardColumnColorList, boardColumnColorMap } from '@/constants/boardColumnColors';
import { addColumnApi, updateColumnApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';

const props = defineProps<{ projectId: string; column?: UpdateColumnResult['column'] }>();
const emit = defineEmits<{
  close: [];
  created: [result: AddColumnResult];
  updated: [result: UpdateColumnResult];
  reload: [];
  stale: [];
}>();

// 看板會原地套用 Socket 更新，草稿必須保留開啟時的版本。
const base = shallowRef(props.column && { ...props.column });
const dialogTitle = base.value ? '編輯欄位' : '新增欄位';
const title = ref(base.value?.title ?? '');
const colorKey = ref<BoardColumnColorKey>(base.value?.colorKey ?? 'coral');
const serverConflict = ref(false);
const hasLatest = computed(
  () => !!base.value && !!props.column && props.column.version > base.value.version,
);
const isArchived = computed(() => !!base.value && !props.column);
const hasConflict = computed(() => serverConflict.value || hasLatest.value || isArchived.value);
const isSaving = ref(false);
const serverTitleError = ref<string>();
const colorError = ref<string>();
const trimmedTitle = computed(() => title.value.trim());
const titleError = computed(() =>
  Array.from(trimmedTitle.value).length > 80 ? '欄位名稱不可超過 80 字' : serverTitleError.value,
);
const hasChanges = computed(
  () =>
    !base.value ||
    trimmedTitle.value !== base.value.title ||
    colorKey.value !== base.value.colorKey,
);
const canSubmit = computed(
  () =>
    !!trimmedTitle.value &&
    !titleError.value &&
    !colorError.value &&
    hasChanges.value &&
    !hasConflict.value &&
    !isSaving.value,
);

watch(isArchived, (archived) => {
  if (!archived || hasChanges.value || isSaving.value) return;
  toast.info('這個欄位已封存。');
  emit('close');
});

const loadLatest = () => {
  if (!hasLatest.value || !props.column) {
    emit('reload');
    return;
  }
  base.value = { ...props.column };
  title.value = props.column.title;
  colorKey.value = props.column.colorKey;
  serverTitleError.value = undefined;
  colorError.value = undefined;
  serverConflict.value = false;
};

// 只在表單尚未修改時跟隨新版。若有草稿或正在儲存，保留原版本等使用者決定。
watch(
  () => props.column?.version,
  () => {
    if (hasLatest.value && !hasChanges.value && !isSaving.value && !serverConflict.value) {
      loadLatest();
    }
  },
);

let disposed = false;
let created = false;
onBeforeUnmount(() => {
  disposed = true;
});

const handleOpenChange = (open: boolean) => {
  if (!open && !isSaving.value) emit('close');
};

const handleCloseFocus = (event: Event) => {
  // 成功時由看板聚焦新欄位，取消時保留對話框預設的焦點還原。
  if (created) event.preventDefault();
};

const handleSubmit = async () => {
  if (!canSubmit.value) return;
  isSaving.value = true;
  const fields = { title: trimmedTitle.value, colorKey: colorKey.value };
  const failureMessage = dialogTitle + '失敗，請稍後再試。';
  try {
    if (base.value) {
      const { data } = await updateColumnApi({
        columnId: base.value.id,
        expectedVersion: base.value.version,
        ...fields,
      });
      if (disposed) return;
      if (data) emit('updated', data);
      else toast.error(failureMessage);
      return;
    }
    const { data } = await addColumnApi({ projectId: props.projectId, ...fields });
    if (disposed) return;
    if (!data) {
      toast.error(failureMessage);
      return;
    }
    created = true;
    emit('created', data);
  } catch (error) {
    if (disposed) return;
    const apiError = getApiErrorResponse(error);
    if (base.value && apiError?.code === ApiCode.ColumnVersionConflict) {
      serverConflict.value = true;
      if (!hasLatest.value) emit('reload');
    } else if (apiError?.code === ApiCode.ValidationError) {
      serverTitleError.value = apiError.error?.title?.messages[0];
      colorError.value = apiError.error?.colorKey?.messages[0];
      if (!serverTitleError.value && !colorError.value) toast.error(apiError.message);
    } else if (
      apiError?.code === ApiCode.ResourceNotFound ||
      (isAxiosError(error) && error.response?.status === 403)
    ) {
      if (isArchived.value) return;
      toast.error('無法' + dialogTitle + '，正在重新確認專案權限。');
      if (base.value) emit('reload');
      else emit('stale');
    } else {
      toast.error(apiError?.message ?? failureMessage);
    }
  } finally {
    isSaving.value = false;
  }
};
</script>
