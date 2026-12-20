<template>
  <Dialog :open="true" @update:open="handleOpenChange">
    <DialogContent
      :show-close-button="false"
      class="max-h-[calc(100dvh-2rem)] grid-cols-1 gap-5 overflow-y-auto rounded-surface border-0 bg-surface px-5 pt-4 pb-6 text-content-primary sm:max-w-[520px] sm:px-8 sm:pt-5"
      @close-auto-focus.prevent
    >
      <header class="flex h-15 items-center border-b border-border pb-4">
        <DialogTitle class="text-xl font-bold sm:text-2xl">封存這個欄位？</DialogTitle>
      </header>

      <DialogDescription as="div" class="text-sm leading-6 text-content-primary">
        <div
          class="mb-3 flex min-h-15 items-center gap-3 rounded-control border border-border bg-surface-subtle px-4 py-2 font-bold"
        >
          <span
            class="h-6 w-1.75 shrink-0 rounded-full"
            :class="boardColumnColorMap[colorKey].accentClass"
            aria-hidden="true"
          />
          <span class="text-base wrap-anywhere">{{ title }}</span>
          <span class="ml-auto flex shrink-0 items-center gap-2">
            <Captions class="size-5 text-content-secondary" aria-hidden="true" />
            {{ request.expectedActiveCardIds.length }} 張卡片
          </span>
        </div>
        <p>這個欄位和裡面的卡片會一起從看板隱藏。</p>
        <p>之後可從「封存管理」還原整欄，<br class="sm:hidden" />卡片會保留原本的順序。</p>
      </DialogDescription>

      <footer class="flex justify-end gap-3 sm:mt-2">
        <Button
          type="button"
          variant="outline"
          class="h-12 w-24 sm:h-11 sm:w-20"
          :disabled="isSaving"
          @click="emit('close')"
        >
          取消
        </Button>
        <Button
          type="button"
          variant="destructive"
          class="h-12 flex-1 bg-[#b94b36] sm:h-11 sm:w-30 sm:flex-none"
          :loading="isSaving"
          @click="handleArchive"
        >
          <Archive v-if="!isSaving" class="size-5" aria-hidden="true" />
          封存欄位
        </Button>
      </footer>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="關閉封存欄位視窗"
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
import { onBeforeUnmount, ref, watch } from 'vue';
import { isAxiosError } from 'axios';
import { Archive, Captions, X } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { ApiCode } from '@kanban/contracts/api';
import type {
  ArchiveBoardColumnRequest,
  ArchiveColumnResult,
  BoardColumnSnapshot,
} from '@kanban/contracts/board';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { boardColumnColorMap } from '@/constants/boardColumnColors';
import { archiveColumnApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';

const props = defineProps<{ column: BoardColumnSnapshot; archived?: boolean }>();
const emit = defineEmits<{
  close: [];
  archived: [result: ArchiveColumnResult];
  stale: [];
}>();

// 顯示與送出共用開啟當下的快照，避免 Socket 更新悄悄改變使用者確認的範圍。
const { id, title, colorKey, version, cards } = props.column;
const request: ArchiveBoardColumnRequest = {
  columnId: id,
  expectedVersion: version,
  expectedActiveCardIds: cards.map((card) => card.id),
};
const isSaving = ref(false);
// 自己的 Socket 也可能先抵達。已送出時由 HTTP 回應判斷是否首次封存。
const closeArchived = () => {
  toast.info('這個欄位已封存。');
  emit('close');
};
watch(
  () => props.archived,
  (archived) => {
    if (archived && !isSaving.value) closeArchived();
  },
);

let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
});

const handleOpenChange = (open: boolean) => {
  if (!open && !isSaving.value) emit('close');
};

const handleArchive = async () => {
  if (isSaving.value || props.archived) return;
  isSaving.value = true;
  const failureMessage = '封存欄位失敗，請稍後再試。';
  try {
    const { data } = await archiveColumnApi(request);
    if (disposed) return;
    if (data) emit('archived', data);
    else toast.error(failureMessage);
  } catch (error) {
    if (disposed) return;
    if (props.archived) return closeArchived();
    const apiError = getApiErrorResponse(error);
    if (apiError?.code === ApiCode.ColumnVersionConflict) {
      toast.error('欄位名稱或顏色已變更，請重新確認後再封存。');
    } else if (apiError?.code === ApiCode.ColumnCardsConflict) {
      toast.error('欄位內的卡片已變更，請重新確認後再封存。');
    } else if (
      apiError?.code === ApiCode.ResourceNotFound ||
      (isAxiosError(error) && error.response?.status === 403)
    ) {
      toast.error('無法封存欄位，正在重新確認專案權限。');
    } else {
      toast.error(apiError?.message ?? failureMessage);
      return;
    }
    emit('stale');
  } finally {
    isSaving.value = false;
  }
};
</script>
