<template>
  <DialogRoot :open="true" @update:open="!$event && !restoringId && emit('close')">
    <DialogPortal>
      <DialogOverlay />
      <DialogContent
        class="fixed inset-y-0 right-0 z-50 flex h-dvh w-full flex-col bg-surface px-5 pt-5 text-content-primary shadow-xl motion-safe:animate-in motion-safe:slide-in-from-right sm:max-w-[31rem] sm:px-7 sm:pt-6"
      >
        <div class="flex items-center justify-between">
          <DialogTitle class="text-xl font-bold">封存管理</DialogTitle>
          <DialogDescription class="sr-only">搜尋已封存的欄位或單獨封存的卡片。</DialogDescription>
          <DialogClose as-child>
            <Button
              variant="ghost"
              size="icon"
              class="bg-surface-subtle"
              aria-label="關閉封存管理"
              :disabled="!!restoringId"
            >
              <X class="size-5" aria-hidden="true" />
            </Button>
          </DialogClose>
        </div>
        <TabsRoot
          :model-value="tab"
          class="mt-3 flex min-h-0 flex-1 flex-col"
          @update:model-value="switchTab"
        >
          <TabsList class="flex border-b border-border" aria-label="封存類型">
            <TabsTrigger
              v-for="option in tabs"
              :key="option.value"
              :value="option.value"
              class="flex h-13 flex-1 items-center justify-center gap-2 border-b-3 border-transparent text-[15px] font-bold text-content-secondary hover:bg-surface-subtle focus-visible:outline-action-primary data-[state=active]:border-action-primary data-[state=active]:text-content-primary"
            >
              <component :is="option.icon" class="size-5" aria-hidden="true" />
              {{ option.label }}
            </TabsTrigger>
          </TabsList>
          <TabsContent :key="tab" :value="tab" class="flex min-h-0 flex-1 flex-col pt-5">
            <label class="relative">
              <Search
                class="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-content-secondary"
                aria-hidden="true"
              />
              <input
                v-model="search"
                type="search"
                maxlength="200"
                :aria-label="searchLabel"
                :placeholder="searchLabel"
                class="h-11.5 w-full rounded-control border border-border pr-3 pl-11 placeholder:text-content-secondary focus-visible:outline-action-primary"
              />
            </label>
            <p class="my-3 text-[13px] text-content-secondary">
              {{
                tab === 'columns'
                  ? '還原後，欄位會出現在看板最右側。'
                  : '還原後，卡片會回到原欄位的最下方。'
              }}
            </p>
            <div
              :key="keyword"
              class="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-border pb-6"
              :aria-busy="!!loading"
            >
              <ul v-if="items.length" class="divide-y divide-border border-b border-border">
                <li
                  v-for="item in items"
                  :key="item.id"
                  class="flex flex-wrap items-center gap-x-3 gap-y-3 py-4 sm:py-5"
                >
                  <span
                    v-if="'activeCardCount' in item"
                    class="h-10.5 w-1.75 shrink-0 rounded-full"
                    :class="boardColumnColorMap[item.colorKey].accentClass"
                    aria-hidden="true"
                  />
                  <div class="min-w-0 flex-1 space-y-1 text-[13px] text-content-secondary">
                    <div class="flex flex-wrap items-baseline gap-x-3">
                      <h3 class="text-base font-bold wrap-anywhere text-content-primary">
                        {{ item.title }}
                      </h3>
                      <span v-if="'activeCardCount' in item"
                        >{{ item.activeCardCount }} 張卡片</span
                      >
                    </div>
                    <p
                      v-if="'column' in item"
                      class="flex items-center gap-2 font-semibold wrap-anywhere"
                    >
                      <span
                        class="size-2.5 shrink-0 rounded-full"
                        :class="boardColumnColorMap[item.column.colorKey].accentClass"
                        aria-hidden="true"
                      />
                      {{ item.column.title }}
                    </p>
                    <time class="block" :datetime="item.archivedAt"
                      >封存於 {{ dateFormat.format(new Date(item.archivedAt)) }}</time
                    >
                  </div>
                  <Button
                    variant="outline"
                    class="w-21 border-border-strong disabled:bg-surface-subtle sm:w-23"
                    :aria-label="`還原${'column' in item ? '卡片' : '欄位'}「${item.title}」`"
                    :loading="restoringId === item.id"
                    :disabled="!!restoringId || ('column' in item && item.column.archived)"
                    @click="restore(item)"
                  >
                    <RotateCcw v-if="restoringId !== item.id" aria-hidden="true" />
                    還原
                  </Button>
                  <p
                    v-if="'column' in item && item.column.archived"
                    class="flex basis-full items-center gap-2 rounded-md bg-flow-review-soft px-2.5 py-2 text-[13px] text-content-primary"
                  >
                    <Info class="size-4 shrink-0" aria-hidden="true" />
                    原欄位已封存，請先到「欄位」還原。
                  </p>
                </li>
              </ul>
              <div v-if="failed" role="alert" class="space-y-3 py-6 text-center text-sm">
                <p class="text-feedback-danger">
                  {{ failed === 'refresh' ? '封存清單更新失敗。' : '無法載入封存清單。' }}
                </p>
                <Button variant="outline" @click="load(failed)">重試</Button>
              </div>
              <p
                v-else-if="!items.length"
                role="status"
                class="py-12 text-center text-sm text-content-secondary"
              >
                {{ emptyMessage }}
              </p>
              <Button
                v-else-if="nextCursor"
                variant="outline"
                class="mt-5 w-full"
                :disabled="!!loading"
                @click="load('more')"
              >
                {{ loading === 'more' ? '載入中…' : '載入更多' }}
              </Button>
            </div>
          </TabsContent>
        </TabsRoot>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { toast } from 'vue-sonner';
import { isAxiosError } from 'axios';
import { ApiCode } from '@kanban/contracts/api';
import type { RestoreCardResult, RestoreColumnResult } from '@kanban/contracts/board';
import { restoreCardApi, restoreColumnApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';
import { Columns2, CreditCard, Info, RotateCcw, Search, X } from 'lucide-vue-next';
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  TabsContent,
  TabsList,
  TabsRoot,
  TabsTrigger,
} from 'reka-ui';
import { Button } from '@/components/ui/button';
import { DialogOverlay } from '@/components/ui/dialog';
import { boardColumnColorMap } from '@/constants/boardColumnColors';
import { type ArchiveItem, useArchiveList } from './useArchiveList';

const props = defineProps<{ projectId: string; refreshKey: number }>();
const emit = defineEmits<{
  close: [];
  accessLost: [];
  restored: [result: RestoreColumnResult | RestoreCardResult];
  reload: [];
}>();
const { tab, search, keyword, items, nextCursor, loading, failed, load, removeRestored } =
  useArchiveList(props, () => emit('accessLost'));
const restoringId = ref<string | null>(null);
let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
});

const restore = async (item: ArchiveItem) => {
  const isCard = 'column' in item;
  if (restoringId.value || (isCard && item.column.archived)) return;
  const projectId = props.projectId;
  const { id, version: expectedVersion } = item;
  restoringId.value = id;
  const failure = isCard ? '還原卡片失敗，請稍後再試。' : '還原欄位失敗，請稍後再試。';
  try {
    const { data } = isCard
      ? await restoreCardApi({ cardId: id, expectedVersion })
      : await restoreColumnApi({ columnId: id, expectedVersion });
    if (disposed || projectId !== props.projectId) return;
    if (!data) {
      toast.error(failure);
      return;
    }
    removeRestored(item);
    emit('restored', data);
  } catch (error) {
    if (disposed || projectId !== props.projectId) return;
    const code = getApiErrorResponse(error)?.code;
    if (
      code === ApiCode.ResourceNotFound ||
      (isAxiosError(error) && error.response?.status === 403)
    ) {
      toast.error('無法還原，正在重新確認專案權限。');
      emit('accessLost');
      return;
    }
    if (code === ApiCode.CardRestoreColumnArchived) {
      toast.info('原欄位已封存，請先到「欄位」還原。');
    } else if (code === ApiCode.ColumnVersionConflict || code === ApiCode.CardVersionConflict) {
      toast.info('封存資料已變更，更新清單後請重新確認。');
    } else {
      toast.error(failure);
      return;
    }
    emit('reload');
  } finally {
    restoringId.value = null;
  }
};

const tabs = [
  { value: 'columns', label: '欄位', icon: Columns2 },
  { value: 'cards', label: '卡片', icon: CreditCard },
] as const;
const searchLabel = computed(() => (tab.value === 'columns' ? '搜尋欄位名稱' : '搜尋卡片標題'));
const emptyMessage = computed(() => {
  if (loading.value) return '載入中…';
  if (keyword.value) return '找不到符合的結果。';
  return tab.value === 'columns' ? '目前沒有封存的欄位。' : '目前沒有單獨封存的卡片。';
});
const switchTab = (value: string | number) => {
  if (value !== tab.value && (value === 'columns' || value === 'cards')) {
    search.value = '';
    tab.value = value;
  }
};
const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
</script>
