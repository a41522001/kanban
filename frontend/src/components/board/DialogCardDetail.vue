<template>
  <Dialog :open="open" @update:open="handleOpenChange">
    <DialogContent class="card-dialog card-dialog--detail" :show-close-button="false">
      <DialogHeader class="card-dialog__header">
        <p class="card-dialog__eyebrow">
          {{ card ? '卡片 · 位於「' + columnTitle + '」' : '卡片 · 未儲存的草稿' }}
        </p>
        <DialogTitle class="card-dialog__title">卡片詳情</DialogTitle>
        <DialogDescription class="sr-only">查看或修改卡片內容。</DialogDescription>
      </DialogHeader>

      <DialogClose aria-label="關閉卡片詳情視窗" class="card-dialog__close" :disabled="isBusy">
        <X :size="18" aria-hidden="true" />
      </DialogClose>

      <template v-if="card || canEdit">
        <!-- VIEWER: plain text, no inputs, save or archive. -->
        <div v-if="!canEdit && card" class="card-dialog__read-only" data-testid="read-only">
          <span class="card-dialog__viewer-badge">
            <Eye :size="16" aria-hidden="true" />
            檢視者 · 只能查看
          </span>
          <h3 class="card-dialog__read-title">{{ card.title }}</h3>
          <div class="card-dialog__read-row">
            <h4 class="card-dialog__section-label">類別</h4>
            <CategoryChip
              v-if="currentCategory"
              :name="currentCategory.name"
              :color-key="currentCategory.colorKey"
            />
            <p v-else class="card-dialog__meta">沒有類別</p>
          </div>
          <section class="card-dialog__read-section">
            <h4 class="card-dialog__section-label">描述</h4>
            <p v-if="card.description" class="card-dialog__read-description">
              {{ card.description }}
            </p>
            <p v-else class="card-dialog__meta">沒有描述</p>
          </section>
          <p class="card-dialog__meta">{{ metaText }}</p>
          <DialogFooter class="card-dialog__footer">
            <Button type="button" variant="outline" @click="handleOpenChange(false)">關閉</Button>
          </DialogFooter>
        </div>

        <form v-else class="card-dialog__form" novalidate @submit.prevent="handleSave">
          <p v-if="!card" class="rounded-control bg-flow-review-soft p-3 text-sm" role="alert">
            {{ archivedMessage }}無法儲存變更，請先複製需要保留的內容。
          </p>
          <div v-else-if="hasConflict" class="card-dialog__conflict" role="alert">
            <CircleAlert :size="20" aria-hidden="true" class="card-dialog__conflict-icon" />
            <div class="card-dialog__conflict-text">
              <p class="card-dialog__conflict-title">這張卡片已被其他成員修改</p>
              <p class="card-dialog__conflict-detail">
                你這次的修改沒有儲存。重新載入後會顯示最新內容。
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              class="card-dialog__conflict-button"
              @click="handleConflictReload"
            >
              重新載入
            </Button>
          </div>

          <!-- Board spec §6.1: dragging must not be the only way to move a card. -->
          <div v-if="card" class="card-dialog__move-row">
            <p class="card-dialog__meta">目前位於「{{ columnTitle }}」</p>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button
                  type="button"
                  variant="outline"
                  class="card-dialog__move-button"
                  :disabled="isBusy || !hasMoveTarget"
                >
                  <ArrowRight :size="16" aria-hidden="true" />
                  移動至…
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-60">
                <DropdownMenuLabel class="card-dialog__move-label">
                  移到欄位的最下面
                </DropdownMenuLabel>
                <DropdownMenuItem
                  v-for="column in columns"
                  :key="column.id"
                  :disabled="column.id === card.columnId"
                  @select="emit('move', column.id)"
                >
                  {{ column.title
                  }}<span v-if="column.id === card.columnId" class="card-dialog__move-current"
                    >（目前位置）</span
                  >
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <FormField
            input-id="card-detail-title"
            label="卡片標題"
            required
            reserve-error-space
            :error="titleError"
          >
            <template #default="{ invalid, describedBy }">
              <Input
                id="card-detail-title"
                v-model="title"
                :readonly="!card"
                :maxlength="TITLE_MAX_LENGTH"
                :invalid="invalid"
                :aria-describedby="describedBy"
              />
              <span class="card-dialog__counter">
                {{ title.trim().length }} / {{ TITLE_MAX_LENGTH }}
              </span>
            </template>
          </FormField>

          <FormField input-id="card-category" label="類別" hint="選填">
            <CategorySelect
              :key="card ? 'active' : 'archived'"
              v-model="categoryId"
              :project-id="projectId"
              :categories="categories"
              :disabled="isBusy || !card"
              @created="emit('categoryCreated', $event)"
            />
          </FormField>

          <FormField input-id="card-detail-description" label="描述" hint="選填，清空即移除描述">
            <textarea
              id="card-detail-description"
              v-model="description"
              :readonly="!card"
              class="card-dialog__textarea card-dialog__textarea--tall"
              :maxlength="DESCRIPTION_MAX_LENGTH"
              placeholder="補充背景、驗收條件或相關連結"
              rows="7"
            />
            <span class="card-dialog__counter">
              {{ description.length }} / {{ DESCRIPTION_MAX_LENGTH }}
            </span>
          </FormField>

          <p class="card-dialog__meta">{{ metaText }}</p>

          <DialogFooter class="card-dialog__footer">
            <Button
              v-if="card"
              type="button"
              variant="ghost"
              class="card-dialog__archive-button"
              :disabled="isBusy"
              @click="isArchiveConfirmOpen = true"
            >
              <Archive :size="16" aria-hidden="true" />
              封存卡片
            </Button>
            <Button
              type="button"
              variant="outline"
              :disabled="isBusy"
              @click="handleOpenChange(false)"
            >
              取消
            </Button>
            <Button
              type="submit"
              :loading="isSaving"
              :disabled="!card || hasConflict || isArchiving"
            >
              儲存
            </Button>
          </DialogFooter>
        </form>
      </template>
    </DialogContent>
  </Dialog>

  <AlertDialog :open="isArchiveConfirmOpen" @update:open="handleArchiveConfirmChange">
    <AlertDialogContent class="card-dialog__confirm">
      <AlertDialogHeader class="text-left">
        <AlertDialogTitle class="card-dialog__confirm-title">封存這張卡片？</AlertDialogTitle>
        <AlertDialogDescription class="card-dialog__confirm-description">
          「{{ card?.title }}」會從看板上隱藏。<br />之後可從「封存管理」的「卡片」分頁還原。
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter class="gap-3">
        <AlertDialogCancel :disabled="isArchiving">取消</AlertDialogCancel>
        <!-- A plain Button, because AlertDialogAction closes before the request finishes. -->
        <Button type="button" :disabled="isArchiving" @click="handleArchive">
          {{ isArchiving ? '封存中…' : '封存' }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Archive, ArrowRight, CircleAlert, Eye, X } from 'lucide-vue-next';
import { toast } from 'vue-sonner';
import { ApiCode } from '@kanban/contracts/api';
import type {
  AddCategoryResult,
  ArchiveCardResult,
  BoardCardSnapshot,
  BoardColumnSnapshot,
  CardCategorySnapshot,
  CardMutationResult,
  UpdateCardRequest,
} from '@kanban/contracts/board';
import FormField from '@/components/shared/FormField/FormField.vue';
import Input from '@/components/shared/Input/Input.vue';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { archiveCardApi, updateCardApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';
import CategoryChip from './CategoryChip.vue';
import CategorySelect from './CategorySelect.vue';

const TITLE_MAX_LENGTH = 200;
const DESCRIPTION_MAX_LENGTH = 5000;

const props = defineProps<{
  card: BoardCardSnapshot | null;
  columnTitle: string;
  canEdit: boolean;
  projectId: string;
  categories: CardCategorySnapshot[];
  // Targets for the "移動至…" menu, in board order.
  columns: Pick<BoardColumnSnapshot, 'id' | 'title'>[];
}>();
const emit = defineEmits<{
  updated: [result: CardMutationResult];
  // The parent moves the card to the bottom of this column and saves it (same flow as dragging).
  move: [toColumnId: string];
  archived: [result: ArchiveCardResult];
  // 409: the parent reloads the board; the dialog then reopens with the latest card.
  reload: [];
  // 404: the card is gone or the user lost edit access.
  stale: [];
  categoryCreated: [result: AddCategoryResult];
}>();
const open = defineModel<boolean>('open', { required: true });

const title = ref('');
const description = ref('');
const categoryId = ref<string | null>(null);
const hasTriedSubmit = ref(false);
const serverTitleError = ref<string | undefined>(undefined);
const hasConflict = ref(false);
const isSaving = ref(false);
const isArchiving = ref(false);
const isArchiveConfirmOpen = ref(false);
const isBusy = computed(() => isSaving.value || isArchiving.value);
let disposed = false;
onBeforeUnmount(() => {
  disposed = true;
});

const dateFormatter = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const metaText = computed(() => {
  if (!props.card) return '';
  const createdAt = dateFormatter.format(new Date(props.card.createdAt));
  const updatedAt = dateFormatter.format(new Date(props.card.updatedAt));
  return `建立於 ${createdAt}　·　最後更新 ${updatedAt}`;
});

const titleError = computed<string | undefined>(() => {
  if (serverTitleError.value) return serverTitleError.value;
  if (!hasTriedSubmit.value) return undefined;
  const trimmed = title.value.trim();
  if (!trimmed) return '卡片標題不可為空';
  if (trimmed.length > TITLE_MAX_LENGTH) return `卡片標題不可超過 ${TITLE_MAX_LENGTH} 字`;
  return undefined;
});

// The card the form was filled from; edits are compared against it to tell whether the user
// has changed anything.
let baseCard: BoardCardSnapshot | null = null;
// Set by the conflict banner's "重新載入": take the next version even if the form was edited.
let isReloadRequested = false;

const fillForm = () => {
  baseCard = props.card;
  isReloadRequested = false;
  title.value = props.card?.title ?? '';
  description.value = props.card?.description ?? '';
  categoryId.value = props.card?.categoryId ?? null;
  hasTriedSubmit.value = false;
  serverTitleError.value = undefined;
  hasConflict.value = false;
};

/** Whether the form shows exactly this card's content (same rules as buildChanges). */
const formMatches = (card: BoardCardSnapshot | null) =>
  card !== null &&
  title.value.trim() === card.title &&
  description.value.trim() === (card.description ?? '') &&
  categoryId.value === card.categoryId;

// Close any open archive confirmation if the dialog closes or the user loses edit permission (e.g. demoted to VIEWER).
watch([open, () => props.canEdit], ([isOpen, editable]) => {
  if (!isOpen || !editable) {
    isArchiveConfirmOpen.value = false;
  }
});

// 卡片可能先移動再被封存，最後所在欄位與草稿的起始版本分開記錄。
const lastColumnId = ref(props.card?.columnId);
watch(
  () => props.card?.columnId,
  (id) => {
    if (id) lastColumnId.value = id;
  },
);
const archivedMessage = computed(() =>
  props.columns.some((column) => column.id === lastColumnId.value)
    ? '這張卡片已封存。'
    : '這張卡片所在的欄位已封存。',
);

// 送出期間先等 HTTP 結果，避免自己的封存廣播先到時誤報。草稿留在原表單供複製。
watch([() => props.card, isBusy], ([card, busy]) => {
  if (!open.value || card || busy) return;
  isArchiveConfirmOpen.value = false;
  if (props.canEdit && !formMatches(baseCard)) return;
  toast.info(archivedMessage.value);
  open.value = false;
});

watch(
  [open, () => props.card?.id],
  ([isOpen, id], [wasOpen]) => {
    if (isOpen && id && (!wasOpen || id !== baseCard?.id)) fillForm();
  },
  { immediate: true },
);

// A newer version arrived while the dialog is open (Board spec §7.3 Q7). Moving a card does not
// change its version, so a move only updates the "目前位於…" row and never lands here.
watch(
  () => props.card?.version,
  () => {
    if (!open.value || !props.card || props.card.version === baseCard?.version) return;
    // Unedited form, our own save arriving as an event first, or the user asked for the latest.
    if (isReloadRequested || formMatches(baseCard) || formMatches(props.card)) {
      fillForm();
      return;
    }
    // Someone else changed the card while the user was editing: keep their input, show the conflict.
    hasConflict.value = true;
  },
);

// Conflict banner: if the newer card is already here, take it; otherwise ask the parent to reload
// and take whatever version arrives next.
const handleConflictReload = () => {
  if (props.card && props.card.version !== baseCard?.version) {
    fillForm();
    return;
  }
  isReloadRequested = true;
  emit('reload');
};

const handleOpenChange = (value: boolean) => {
  if (isBusy.value) return;
  open.value = value;
};

const handleArchiveConfirmChange = (value: boolean) => {
  if (isArchiving.value) return;
  isArchiveConfirmOpen.value = value;
};

const hasMoveTarget = computed(() =>
  props.columns.some((column) => column.id !== props.card?.columnId),
);

const currentCategory = computed(
  () => props.categories.find((category) => category.id === props.card?.categoryId) ?? null,
);

/** Only send fields that actually changed; '' clears the description, null removes the category. */
const buildChanges = (
  card: BoardCardSnapshot,
): Pick<UpdateCardRequest, 'title' | 'description' | 'categoryId'> => {
  const nextTitle = title.value.trim();
  const nextDescription = description.value.trim();
  return {
    ...(nextTitle !== card.title ? { title: nextTitle } : {}),
    ...(nextDescription !== (card.description ?? '') ? { description: nextDescription } : {}),
    ...(categoryId.value !== card.categoryId ? { categoryId: categoryId.value } : {}),
  };
};

const handleStale = () => {
  isArchiveConfirmOpen.value = false;
  if (!props.card) return;
  toast.error('無法操作卡片，正在重新確認卡片與專案權限。');
  if (formMatches(baseCard)) open.value = false;
  emit('stale');
};

const handleSave = async () => {
  const card = props.card;
  hasTriedSubmit.value = true;
  serverTitleError.value = undefined;
  if (!props.canEdit || !card || isBusy.value || hasConflict.value || titleError.value) return;

  const changes = buildChanges(card);
  if (Object.keys(changes).length === 0) {
    handleOpenChange(false);
    return;
  }

  isSaving.value = true;
  try {
    const response = await updateCardApi({
      cardId: card.id,
      expectedVersion: card.version,
      ...changes,
    });
    if (disposed || !response.data) return;
    emit('updated', response.data);
    isSaving.value = false;
    handleOpenChange(false);
  } catch (error) {
    if (disposed || !props.card) return;
    const apiError = getApiErrorResponse(error);
    if (apiError?.code === ApiCode.CardVersionConflict) {
      hasConflict.value = true;
    } else if (apiError?.code === ApiCode.ValidationError) {
      serverTitleError.value = apiError.message;
    } else if (apiError?.code === ApiCode.ResourceNotFound) {
      isSaving.value = false;
      handleStale();
    } else {
      toast.error(apiError?.message ?? '儲存卡片失敗，請稍後再試。');
    }
  } finally {
    isSaving.value = false;
  }
};

const handleArchive = async () => {
  const card = props.card;
  if (!props.canEdit || !card || isBusy.value) return;

  isArchiving.value = true;
  try {
    const response = await archiveCardApi({ cardId: card.id, expectedVersion: card.version });
    if (disposed || !response.data) return;
    isArchiving.value = false;
    isArchiveConfirmOpen.value = false;
    open.value = false;
    emit('archived', response.data);
  } catch (error) {
    if (disposed || !props.card) return;
    const apiError = getApiErrorResponse(error);
    isArchiving.value = false;
    if (apiError?.code === ApiCode.CardVersionConflict) {
      isArchiveConfirmOpen.value = false;
      hasConflict.value = true;
    } else if (apiError?.code === ApiCode.ResourceNotFound) {
      handleStale();
    } else {
      toast.error(apiError?.message ?? '封存卡片失敗，請稍後再試。');
    }
  } finally {
    isArchiving.value = false;
  }
};
</script>

<style scoped src="./card-dialog.css"></style>
