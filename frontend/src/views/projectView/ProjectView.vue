<template>
  <main class="board">
    <header class="board__header">
      <div class="board__header-content">
        <div class="board__header-left">
          <RouterLink class="board__logo" :to="{ name: 'workspace' }">
            <Logo class="max-[23rem]:[&>h1]:sr-only max-[26rem]:[&>h1]:text-xl" />
          </RouterLink>
          <span class="board__header-divider" aria-hidden="true" />
          <RouterLink class="board__back-link" :to="{ name: 'workspace' }">
            <ArrowLeft :size="16" aria-hidden="true" />
            <span class="max-[32rem]:sr-only">{{ t('board.backToWorkspace') }}</span>
          </RouterLink>
        </div>
        <div ref="boardActions" class="flex shrink-0 items-center gap-2 sm:gap-4">
          <template v-if="canEdit && !isLoading && !loadError">
            <Button
              variant="ghost"
              size="sm"
              class="hidden text-content-on-dark hover:bg-content-on-dark/10 sm:inline-flex"
              aria-haspopup="dialog"
              @click="openArchive($event.currentTarget)"
            >
              <Archive aria-hidden="true" />
              封存管理
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  class="grid size-11 place-items-center rounded-control text-content-on-dark hover:bg-content-on-dark/10 sm:hidden"
                  aria-label="看板選單"
                >
                  <Ellipsis aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                @close-auto-focus="isArchiveOpen && $event.preventDefault()"
              >
                <DropdownMenuItem class="min-h-11" @select="openArchive(null)">
                  <Archive aria-hidden="true" />
                  封存管理
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </template>
          <UserMenu v-if="userStore.user" :user="userStore.user" />
        </div>
      </div>
    </header>

    <!-- Board spec Q11: saving still works over HTTP; only live updates are paused. -->
    <p v-if="!isConnected && !isLoading" class="board__sync-banner" role="status">
      <WifiOff :size="16" aria-hidden="true" />
      即時同步已中斷，正在重新連線…
    </p>

    <div v-if="isLoading" class="board__columns" aria-busy="true" aria-label="載入看板欄位中">
      <div v-for="index in 4" :key="index" class="board__column board__column--skeleton" />
    </div>

    <div v-else-if="loadError" class="board__state" role="alert">
      <p>無法載入看板欄位。</p>
      <Button variant="outline" @click="reloadBoard">重新載入</Button>
    </div>

    <div v-else-if="boardColumns.length === 0" ref="emptyBoard" class="board__state" role="status">
      <p>目前沒有可顯示的欄位。</p>
      <Button v-if="canEdit" @click="columnDialog = { mode: 'add' }">
        <Plus aria-hidden="true" />
        新增欄位
      </Button>
      <Button
        v-if="canEdit"
        variant="outline"
        aria-haspopup="dialog"
        @click="openArchive($event.currentTarget)"
      >
        <Archive aria-hidden="true" />
        封存管理
      </Button>
    </div>

    <template v-else>
      <!-- Board spec §8.3 (Q16): columns are reordered on the board itself, like Trello. -->
      <VueDraggable
        v-model="boardColumns"
        class="board__columns"
        tag="div"
        :animation="columnDragAnimation"
        :delay="150"
        draggable=".board__column"
        direction="horizontal"
        handle=".board__column-handle"
        :delay-on-touch-only="true"
        :disabled="!canEdit"
        chosen-class="board__column--chosen"
        ghost-class="board__column--ghost"
        drag-class="board__column--dragging"
        @start="handleColumnDragStart"
        @end="handleColumnDragEnd"
      >
        <section
          v-for="column in boardColumns"
          :key="column.id"
          ref="columnElements"
          tabindex="-1"
          class="board__column"
          :data-board-column-id="column.id"
        >
          <div class="board__column-header">
            <button
              v-if="canEdit"
              type="button"
              class="board__column-handle"
              :aria-label="`拖曳欄位「${column.title}」`"
            >
              <GripVertical :size="18" aria-hidden="true" />
            </button>
            <span
              class="board__column-accent"
              :class="boardColumnColorMap[column.colorKey].accentClass"
            ></span>
            <span class="board__column-title">{{ column.title }}</span>
            <DropdownMenu v-if="canEdit">
              <DropdownMenuTrigger as-child>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  class="board__column-menu -my-2.5 -mr-2.5 ml-auto text-content-secondary"
                  :aria-label="`欄位「${column.title}」選單`"
                >
                  <Ellipsis class="size-5" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                @close-auto-focus="columnDialog && $event.preventDefault()"
              >
                <DropdownMenuItem
                  class="min-h-11 cursor-pointer"
                  @select="columnDialog = { mode: 'edit', id: column.id }"
                >
                  <Pencil aria-hidden="true" />
                  編輯欄位
                </DropdownMenuItem>
                <DropdownMenuItem
                  class="min-h-11 cursor-pointer text-feedback-danger"
                  @select="columnDialog = { mode: 'archive', column }"
                >
                  <Archive class="text-feedback-danger" aria-hidden="true" />
                  封存欄位
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div class="board__cards-area">
            <!-- Board spec §6: only the handle drags; mobile needs a 220ms long press. -->
            <VueDraggable
              v-model="column.cards"
              class="board__cards"
              :class="{ 'board__cards--drop-target': dragOverColumnId === column.id }"
              :data-column-id="column.id"
              tag="div"
              group="board-cards"
              draggable=".board__card"
              handle=".board__card-handle"
              :delay="220"
              :delay-on-touch-only="true"
              :animation="dragAnimation"
              :disabled="!canEdit"
              filter=".board__card--locked"
              :prevent-on-filter="false"
              chosen-class="board__card--chosen"
              ghost-class="board__card--ghost"
              drag-class="board__card--dragging"
              @start="handleCardDragStart"
              @move="handleCardDragMove"
              @end="handleCardDragEnd"
            >
              <!-- Board spec §8.2 (Q8): a card someone else is dragging cannot be picked up. -->
              <div
                v-for="card in column.cards"
                :key="card.id"
                class="board__card"
                :class="{
                  'board__card--editable': canEdit,
                  'board__card--locked': remoteDragLocks.isLocked(card.id),
                }"
                :data-card-id="card.id"
              >
                <button
                  type="button"
                  class="board__card-button"
                  :class="{
                    'board__card-button--selected': isCardOpen && card.id === selectedCardId,
                  }"
                  @click="openCard(card)"
                >
                  <BoardCard :card="card" :category="findCategory(card.categoryId)" />
                </button>
                <button
                  v-if="canEdit"
                  type="button"
                  class="board__card-handle"
                  :disabled="remoteDragLocks.isLocked(card.id)"
                  :aria-label="`拖曳卡片「${card.title}」`"
                >
                  <GripVertical :size="18" aria-hidden="true" />
                </button>
                <!-- Q6: only says that someone is moving it, not who. -->
                <p v-if="remoteDragLocks.isLocked(card.id)" class="board__card-lock" role="status">
                  <Move :size="14" aria-hidden="true" />
                  有人正在移動
                </p>
              </div>
            </VueDraggable>
            <p v-if="column.cards.length === 0" class="board__empty-cards">尚無卡片</p>
          </div>
          <Button
            v-if="canEdit"
            variant="ghost"
            class="board__add-card-button"
            @click="openAddCard(column)"
          >
            <Plus :size="16" />
            <span>新增卡片</span>
          </Button>
        </section>
        <Button
          v-if="canEdit"
          variant="outline"
          class="h-12 w-48 self-start border-dashed border-border-strong bg-auth-page text-content-secondary hover:border-action-primary hover:text-action-primary-hover"
          @click="columnDialog = { mode: 'add' }"
        >
          <Plus aria-hidden="true" />
          新增欄位
        </Button>
      </VueDraggable>
    </template>

    <ArchiveSheet
      v-if="isArchiveOpen && canEdit"
      :project-id="projectId"
      :refresh-key="archiveRefreshKey"
      @close="closeArchive"
      @access-lost="handleArchiveAccessLost"
      @restored="handleRestored"
      @reload="loadBoard({ silent: true })"
    />
    <DialogArchiveColumn
      v-if="canEdit && columnDialog?.mode === 'archive'"
      :column="columnDialog.column"
      :archived="!dialogColumn"
      @close="columnDialog = null"
      @archived="handleColumnArchived"
      @stale="closeColumnDialogAndReload"
    />
    <DialogColumnForm
      v-else-if="columnDialog && canEdit"
      :column="dialogColumn"
      :project-id="projectId"
      @close="columnDialog = null"
      @created="handleColumnCreated"
      @updated="handleColumnUpdated"
      @reload="loadBoard({ silent: true })"
      @stale="closeColumnDialogAndReload"
    />
    <DialogAddCard
      v-if="isAddCardOpen && canEdit"
      v-model:open="isAddCardOpen"
      :initial-column-id="addCardColumnId"
      :columns="boardColumns"
      :project-id="projectId"
      :categories="categories"
      @category-created="handleCategoryCreated"
      @created="handleCardCreated"
      @stale="loadBoard({ silent: true })"
    />
    <DialogCardDetail
      v-if="isCardOpen"
      v-model:open="isCardOpen"
      :card="selectedCard?.card ?? null"
      :column-title="selectedCard?.column.title ?? ''"
      :can-edit="canEdit"
      :project-id="projectId"
      :categories="categories"
      :columns="boardColumns"
      @category-created="handleCategoryCreated"
      @move="handleMoveFromDialog"
      @updated="handleCardUpdated"
      @archived="handleCardArchived"
      @reload="loadBoard({ silent: true })"
      @stale="loadBoard({ silent: true })"
    />
  </main>
</template>

<script setup lang="ts">
import Logo from '@/components/shared/Logo/Logo.vue';
import ArchiveSheet from '@/components/board/ArchiveSheet.vue';
import BoardCard from '@/components/board/BoardCard.vue';
import DialogArchiveColumn from '@/components/board/DialogArchiveColumn.vue';
import DialogColumnForm from '@/components/board/DialogColumnForm.vue';
import DialogAddCard from '@/components/board/DialogAddCard.vue';
import DialogCardDetail from '@/components/board/DialogCardDetail.vue';
import UserMenu from '@/components/account/UserMenu/UserMenu.vue';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useUserStore } from '@/stores/user';
import { useProjectStore } from '@/stores/project';
import { useI18n } from 'vue-i18n';
import type {
  AddCategoryResult,
  AddColumnResult,
  ArchiveCardResult,
  ArchiveColumnResult,
  BoardCardSnapshot,
  BoardColumnSnapshot,
  CardCategorySnapshot,
  CardMutationResult,
  RestoreCardResult,
  RestoreColumnResult,
  UpdateColumnResult,
} from '@kanban/contracts/board';
import type { ProjectRole } from '@kanban/contracts/project';
import { boardColumnColorMap } from '@/constants/boardColumnColors';
import { getBoardSnapshotApi, moveCardApi, moveColumnApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';
import { ApiCode } from '@kanban/contracts/api';
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  useTemplateRef,
  watch,
  watchPostEffect,
} from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import {
  Archive,
  ArrowLeft,
  Ellipsis,
  GripVertical,
  Move,
  Pencil,
  Plus,
  WifiOff,
} from 'lucide-vue-next';
import { VueDraggable, type MoveEvent, type SortableEvent } from 'vue-draggable-plus';
import { findCardLocation, getAfterCardId, moveCardToColumnEnd } from './cardMove';
import { getAfterColumnId } from './columnMove';
import { applyBoardChange, createBoardSync, type BoardChange } from './boardSync';
import { createRemoteCardDragLocks, resolveCardDrop } from './cardDragLock';
import type {
  CardDragAckStatus,
  CardDragPayload,
  ProjectMemberRemovedPayload,
  ProjectRoleChangedPayload,
} from '@kanban/contracts/socket';
import {
  emitCardDragEnd,
  emitCardDragStart,
  emitProjectInto,
  emitProjectLeave,
  isConnected,
  offBoardEvents,
  offCardDragEvents,
  offProjectMemberRemoved,
  offProjectRoleChanged,
  offReconnected,
  onBoardEvents,
  onCardDragEvents,
  onProjectMemberRemoved,
  onProjectRoleChanged,
  onReconnected,
  type BoardEventHandlers,
  type CardDragEventHandlers,
} from '@/services/socket';
const { t } = useI18n();
const userStore = useUserStore();
const projectStore = useProjectStore();
const route = useRoute();
const router = useRouter();
const boardColumns = ref<BoardColumnSnapshot[]>([]);
// Revision of what is on screen; every change is checked against it (Board spec §7.3).
const boardRevision = ref<string | null>(null);
const categories = ref<CardCategorySnapshot[]>([]);
// Cards only carry categoryId; look the category up once per render instead of scanning the array.
const categoryById = computed(
  () => new Map(categories.value.map((category) => [category.id, category])),
);
const findCategory = (categoryId: string | null) =>
  categoryId ? (categoryById.value.get(categoryId) ?? null) : null;

// A reused category returns the current revision without changing anything, so it must not
// advance boardRevision; only a category we do not have yet goes through the sync.
const handleCategoryCreated = (result: AddCategoryResult) => {
  if (categoryById.value.has(result.category.id)) return;
  receiveChange({ kind: 'categoryCreated', result });
};
const currentUserRole = ref<ProjectRole | null>(null);
// VIEWER can only read the board; the backend also rejects their mutations with 404.
const canEdit = computed<boolean>(
  () => currentUserRole.value === 'OWNER' || currentUserRole.value === 'EDITOR',
);
const isLoading = ref<boolean>(true);
const loadError = ref<boolean>(false);
let loadSequence = 0;
const boardActions = useTemplateRef<HTMLElement>('boardActions');
const isArchiveOpen = ref(false);
const archiveRefreshKey = ref(0);
let archiveTrigger: HTMLElement | null = null;

const openArchive = (trigger: EventTarget | null) => {
  archiveTrigger = trigger instanceof HTMLElement ? trigger : null;
  isArchiveOpen.value = true;
};

const closeArchive = async () => {
  isArchiveOpen.value = false;
  await nextTick();
  // 手機選項會隨選單卸載，空看板入口也可能因其他人還原欄位而消失。
  const trigger = archiveTrigger?.offsetWidth
    ? archiveTrigger
    : Array.from(boardActions.value?.querySelectorAll('button') ?? []).find(
        (button) => button.offsetWidth,
      );
  trigger?.focus({ preventScroll: true });
  archiveTrigger = null;
};

const handleArchiveAccessLost = () => {
  isArchiveOpen.value = false;
  currentUserRole.value = null;
  void loadBoard({ silent: true });
};

const projectId = computed<string>(() => {
  const value = route.params.projectId;
  return typeof value === 'string' ? value : '';
});

/**
 * Loads the whole board. Changes received meanwhile wait in the sync queue and are replayed
 * against the new snapshot (Board spec Q5). `silent` keeps the current board on screen, so a
 * background reload (missed change, reconnect) does not reset scrolling or close dialogs.
 */
const loadBoard = async ({ silent = false }: { silent?: boolean } = {}) => {
  const requestId = ++loadSequence;
  const currentProjectId = projectId.value;
  sync.pause('loading');

  if (!currentProjectId) {
    boardColumns.value = [];
    boardRevision.value = null;
    currentUserRole.value = null;
    categories.value = [];
    isLoading.value = false;
    sync.clear();
    sync.resume('loading');
    return;
  }

  if (!silent || boardRevision.value === null) isLoading.value = true;
  loadError.value = false;
  try {
    const response = await getBoardSnapshotApi(currentProjectId);
    if (requestId !== loadSequence) {
      return;
    }
    boardColumns.value = response.data?.columns ?? [];
    boardRevision.value = response.data?.boardRevision ?? null;
    currentUserRole.value = response.data?.currentUserRole ?? null;
    categories.value = response.data?.categories ?? [];
    if (isArchiveOpen.value) archiveRefreshKey.value++;
  } catch (error) {
    if (requestId === loadSequence) {
      if (getApiErrorResponse(error)?.code === ApiCode.ResourceNotFound) {
        handleProjectAccessLost('removed');
        return;
      }
      loadError.value = true;
      // Replaying against a board that failed to load would only trigger more reloads.
      sync.clear();
    }
  } finally {
    // Only the latest request resumes; an older one was superseded and still counts as loading.
    if (requestId === loadSequence) {
      isLoading.value = false;
      sync.resume('loading');
    }
  }
};

const reloadBoard = () => {
  void loadBoard();
};

// 已封存的卡片也會顯示原欄位目前的名稱和顏色。
const archiveChanges = new Set<BoardChange['kind']>([
  'columnArchived',
  'columnRestored',
  'cardArchived',
  'cardRestored',
  'columnUpdated',
]);

const sync = createBoardSync({
  getProjectId: () => projectId.value,
  getRevision: () => boardRevision.value,
  setRevision: (revision) => {
    boardRevision.value = revision;
  },
  apply: (change) => {
    const applied = applyBoardChange(
      { columns: boardColumns.value, categories: categories.value },
      change,
    );
    if (applied && isArchiveOpen.value && archiveChanges.has(change.kind)) {
      archiveRefreshKey.value++;
    }
    return applied;
  },
  reload: () => {
    void loadBoard({ silent: true });
  },
});

/**
 * Our own HTTP results go through the same path as Socket events: whichever arrives first is
 * applied and the other is dropped as stale (Board spec Q4).
 */
const receiveChange = (change: BoardChange) => {
  sync.receive(projectId.value, change);
};

const handleRestored = (result: RestoreColumnResult | RestoreCardResult) => {
  if (!result.changed) {
    // 重複還原沒有事件快照，不能直接推進本地 revision。
    toast.info('columnId' in result ? '這個欄位已還原。' : '這張卡片已還原。');
    void loadBoard({ silent: true });
    return;
  }
  if ('column' in result) {
    receiveChange({ kind: 'columnRestored', result });
    toast.success('已還原欄位');
  } else {
    receiveChange({ kind: 'cardRestored', result });
    toast.success('已還原卡片');
  }
};

const boardEventHandlers: BoardEventHandlers = {
  'board:columnCreated': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'columnCreated', result }),
  'board:columnUpdated': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'columnUpdated', result }),
  'board:columnArchived': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'columnArchived', result }),
  'board:columnRestored': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'columnRestored', result }),
  'board:cardCreated': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'cardCreated', result }),
  'board:cardUpdated': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'cardUpdated', result }),
  'board:cardMoved': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'cardMoved', result }),
  'board:cardArchived': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'cardArchived', result }),
  'board:cardRestored': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'cardRestored', result }),
  'board:categoryCreated': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'categoryCreated', result }),
  'board:columnMoved': ({ projectId: eventProjectId, ...result }) =>
    sync.receive(eventProjectId, { kind: 'columnMoved', result }),
};

type ColumnDialog =
  { mode: 'add' } | { mode: 'edit'; id: string } | { mode: 'archive'; column: BoardColumnSnapshot };
const columnDialog = ref<ColumnDialog | null>(null);
const dialogColumn = computed(() => {
  const dialog = columnDialog.value;
  if (!dialog || dialog.mode === 'add') return undefined;
  const id = dialog.mode === 'edit' ? dialog.id : dialog.column.id;
  return boardColumns.value.find((column) => column.id === id);
});
const pendingColumnId = ref<string | null>(null);
const columnElements = useTemplateRef<HTMLElement[]>('columnElements');
const emptyBoard = useTemplateRef<HTMLElement>('emptyBoard');

// 原欄已封存時將焦點交給其他欄位，空看板則聚焦「新增欄位」。
watch(
  columnDialog,
  (current, previous) => {
    if (current || !previous || previous.mode === 'add') return;
    const id = previous.mode === 'edit' ? previous.id : previous.column.id;
    const target = columnElements.value?.find((element) => element.dataset.boardColumnId === id);
    const button =
      (target ?? columnElements.value?.[0])?.querySelector<HTMLButtonElement>(
        '.board__column-menu',
      ) ?? emptyBoard.value?.querySelector('button');
    button?.focus({ preventScroll: true });
  },
  { flush: 'post' },
);

const handleColumnCreated = (result: AddColumnResult) => {
  columnDialog.value = null;
  receiveChange({ kind: 'columnCreated', result });
  pendingColumnId.value = result.column.id;
  toast.success('已新增欄位');
};

const handleColumnUpdated = (result: UpdateColumnResult) => {
  columnDialog.value = null;
  receiveChange({ kind: 'columnUpdated', result });
  toast.success('已更新欄位');
};

// 只有本分頁的 HTTP 成功才設定目標。Socket 可能先抵達，也可能正在等快照重新載入。
watchPostEffect(() => {
  const id = pendingColumnId.value;
  if (!id || !boardColumns.value.some((column) => column.id === id)) return;
  const target = columnElements.value?.find((element) => element.dataset.boardColumnId === id);
  if (!target) return;
  pendingColumnId.value = null;
  target.focus({ preventScroll: true });
  target.scrollIntoView({
    block: 'nearest',
    inline: 'nearest',
    behavior: prefersReducedMotion ? 'instant' : 'smooth',
  });
});

const closeColumnDialogAndReload = () => {
  columnDialog.value = null;
  void loadBoard({ silent: true });
};

const handleColumnArchived = (result: ArchiveColumnResult) => {
  if (!result.changed) {
    // 已封存的回應沒有新事件，不能用它的 revision 跳過其他異動。
    toast.info('這個欄位已封存。');
    closeColumnDialogAndReload();
    return;
  }
  columnDialog.value = null;
  receiveChange({ kind: 'columnArchived', result: { ...result, changed: true } });
  toast.success('已封存欄位');
};

const isAddCardOpen = ref(false);
const addCardColumnId = ref('');
const isCardOpen = ref(false);
const selectedCardId = ref<string | null>(null);

// 封存由各表單依草稿狀態處理。切換專案或失去寫入權限時，則結束原本的編輯。
watch([projectId, canEdit], ([id, editable], [previousId]) => {
  columnDialog.value = null;
  pendingColumnId.value = null;
  if (id !== previousId || !editable) {
    isArchiveOpen.value = false;
    isAddCardOpen.value = false;
    isCardOpen.value = false;
    selectedCardId.value = null;
  }
});

// 版本衝突後若快照暫時無法載入，保留編輯草稿，讓使用者可重試。
watch(loadError, (failed) => {
  if (!failed) return;
  if (columnDialog.value?.mode === 'edit' || isAddCardOpen.value || isCardOpen.value) {
    toast.error('無法取得最新看板，請稍後再試。');
  } else columnDialog.value = null;
  pendingColumnId.value = null;
});

const openAddCard = (column: BoardColumnSnapshot) => {
  addCardColumnId.value = column.id;
  isAddCardOpen.value = true;
};

// Q14: apply the returned card directly instead of re-fetching the whole board.
const handleCardCreated = (result: CardMutationResult) => {
  receiveChange({ kind: 'cardCreated', result });
};

// Derived from boardColumns, so a reload automatically hands the dialog the latest card.
const selectedCard = computed(() => {
  for (const column of boardColumns.value) {
    const card = column.cards.find((item) => item.id === selectedCardId.value);
    if (card) return { card, column };
  }
  return null;
});

const openCard = (card: BoardCardSnapshot) => {
  selectedCardId.value = card.id;
  isCardOpen.value = true;
};

const handleCardUpdated = (result: CardMutationResult) => {
  receiveChange({ kind: 'cardUpdated', result });
};

const handleCardArchived = (result: ArchiveCardResult) => {
  if (result.changed === false) {
    // 重試回傳的是目前的 revision，期間可能還有其他異動。
    toast.info('這張卡片已封存。');
    void loadBoard({ silent: true });
    return;
  }
  receiveChange({ kind: 'cardArchived', result: { ...result, changed: true } });
};

// ---- Moving cards (Board spec B-2, §6) ----
// The board is already updated locally (by the drag library or the dialog menu); this only
// saves it. Any failure reloads the whole board instead of trying to roll back (spec §6).
const saveCardMove = async (cardId: string) => {
  const location = findCardLocation(boardColumns.value, cardId);
  if (!location) return;
  const { column, index } = location;
  const card = column.cards[index];
  // A card dragged across columns still carries its old columnId until the response arrives.
  if (card && card.columnId !== column.id) column.cards[index] = { ...card, columnId: column.id };

  try {
    const response = await moveCardApi({
      cardId,
      toColumnId: column.id,
      afterCardId: getAfterCardId(column, index),
    });
    if (!response.data) return;
    // The card is already in place locally; the result fixes its position and revision.
    receiveChange({ kind: 'cardMoved', result: response.data });
  } catch (error) {
    const apiError = getApiErrorResponse(error);
    if (apiError?.code === ApiCode.ResourceNotFound) {
      await loadBoard({ silent: true });
      if (!hasExitedCurrentProject) {
        toast.error('這張卡片已不存在，或你沒有編輯權限。看板已重新載入。');
      }
      return;
    }
    toast.error(
      apiError?.code === ApiCode.CardMoveConflict
        ? '看板已被其他人變更，已重新載入。'
        : '移動卡片失敗，已重新載入看板。',
    );
    void loadBoard({ silent: true });
  }
};

const prefersReducedMotion =
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const dragAnimation = prefersReducedMotion ? 0 : 200;
const draggingCardId = ref<string | null>(null);
const dragOverColumnId = ref<string | null>(null);

// ---- Card drag lock (Board spec D-4, §8.2) ----
// Other people's drags: the card shows a hint and cannot be picked up until they finish.
const remoteDragLocks = createRemoteCardDragLocks();

const cardDragEventHandlers: CardDragEventHandlers = {
  'board:cardDragStarted': ({ projectId: eventProjectId, cardId }) => {
    if (eventProjectId === projectId.value) remoteDragLocks.lock(cardId);
  },
  'board:cardDragEnded': ({ projectId: eventProjectId, cardId }) => {
    if (eventProjectId === projectId.value) remoteDragLocks.release(cardId);
  },
};

// Our own drag: the lock request goes out when the drag starts and is only awaited on drop,
// so picking the card up never waits for the server.
let dragLock: { payload: CardDragPayload; status: Promise<CardDragAckStatus> } | null = null;

const handleCardDragStart = (event: SortableEvent) => {
  draggingCardId.value = event.item.dataset.cardId ?? null;
  // Changing column.cards mid-drag would confuse the drag library (Board spec Q6).
  sync.pause('dragging');
  if (draggingCardId.value && projectId.value) {
    const payload = { projectId: projectId.value, cardId: draggingCardId.value };
    dragLock = { payload, status: emitCardDragStart(payload) };
  }
};

/**
 * Finishes our own drop: a `locked` ack reloads the board instead of saving (someone else got
 * the card first); otherwise save as before. dragEnd goes out only after the save, so others
 * receive the new position before their handle is enabled again (Q9).
 */
const finishCardDrop = async (cardId: string, moved: boolean) => {
  const lock = dragLock?.payload.cardId === cardId ? dragLock : null;
  dragLock = null;
  const status = lock ? await lock.status : 'unavailable';
  const action = resolveCardDrop(status, moved);

  try {
    if (action.restore) {
      toast.error('這張卡片正在被其他人移動');
      await loadBoard({ silent: true });
    }
    if (action.save) await saveCardMove(cardId);
  } finally {
    if (lock && action.sendDragEnd) emitCardDragEnd(lock.payload);
  }
};

const handleCardDragMove = (event: MoveEvent) => {
  dragOverColumnId.value = event.to.dataset.columnId ?? null;
};

// By the time `end` fires, the library has already updated column.cards.
const handleCardDragEnd = (event: SortableEvent) => {
  const cardId = draggingCardId.value;
  draggingCardId.value = null;
  dragOverColumnId.value = null;
  if (!cardId) {
    sync.resume('dragging');
    return;
  }
  const moved = !(event.from === event.to && event.oldIndex === event.newIndex);
  // Queued changes are replayed only after our own move has been saved (or reloaded).
  void finishCardDrop(cardId, moved).finally(() => sync.resume('dragging'));
};

// ---- Moving columns (Board spec D-2, §8.3) ----
// Same flow as cards: the drag library has already reordered boardColumns; this saves it, and
// any failure reloads the board instead of rolling back.
const saveColumnMove = async (columnId: string) => {
  const afterColumnId = getAfterColumnId(boardColumns.value, columnId);
  if (afterColumnId === undefined) return;

  try {
    const response = await moveColumnApi({ columnId, afterColumnId });
    if (!response.data) return;
    // The result carries every column's position (renumbering included).
    receiveChange({ kind: 'columnMoved', result: response.data });
  } catch (error) {
    const apiError = getApiErrorResponse(error);
    if (apiError?.code === ApiCode.ResourceNotFound) {
      await loadBoard({ silent: true });
      if (!hasExitedCurrentProject) {
        toast.error('這個欄位已不存在，或你沒有編輯權限。看板已重新載入。');
      }
      return;
    }
    toast.error(
      apiError?.code === ApiCode.ColumnMoveConflict
        ? '看板已被其他人變更，已重新載入。'
        : '移動欄位失敗，已重新載入看板。',
    );
    void loadBoard({ silent: true });
  }
};

const columnDragAnimation = prefersReducedMotion ? 0 : 250;
let draggingColumnId: string | null = null;

const handleColumnDragStart = (event: SortableEvent) => {
  draggingColumnId = event.item.dataset.boardColumnId ?? null;
  sync.pause('dragging');
};

const handleColumnDragEnd = (event: SortableEvent) => {
  const columnId = draggingColumnId;
  draggingColumnId = null;
  if (!columnId || event.oldIndex === event.newIndex) {
    sync.resume('dragging');
    return;
  }
  void saveColumnMove(columnId).finally(() => sync.resume('dragging'));
};

const handleMoveFromDialog = (toColumnId: string) => {
  if (!selectedCardId.value) return;
  const cardId = selectedCardId.value;
  if (!moveCardToColumnEnd(boardColumns.value, cardId, toColumnId)) return;
  void saveCardMove(cardId);
};

let hasExitedCurrentProject = false;

const handleProjectAccessLost = (reason: ProjectMemberRemovedPayload['reason']) => {
  if (hasExitedCurrentProject) return;
  hasExitedCurrentProject = true;
  const lostProjectId = projectId.value;
  isArchiveOpen.value = false;
  columnDialog.value = null;
  pendingColumnId.value = null;
  isAddCardOpen.value = false;
  isCardOpen.value = false;
  selectedCardId.value = null;
  draggingCardId.value = null;
  dragOverColumnId.value = null;
  dragLock = null;
  remoteDragLocks.clear();
  sync.clear();
  if (lostProjectId) {
    projectStore.removeProjectFromState(lostProjectId);
  }
  toast.info(
    reason === 'left'
      ? t('workspace.projectMembers.leftGenericNotice')
      : t('workspace.projectMembers.removedGenericNotice'),
  );
  void router.replace({ name: 'workspace' });
};

const handleProjectMemberRemoved = ({
  projectId: eventProjectId,
  reason,
}: ProjectMemberRemovedPayload) => {
  if (eventProjectId !== projectId.value) return;
  handleProjectAccessLost(reason);
};

const handleProjectRoleChanged = ({
  projectId: eventProjectId,
  role,
}: ProjectRoleChangedPayload) => {
  if (eventProjectId !== projectId.value) return;
  currentUserRole.value = role;
  projectStore.updateProjectCurrentUserRole(eventProjectId, role);

  if (role === 'VIEWER') {
    dragLock = null;
    toast.info(t('workspace.projectMembers.roleChangedToViewerNotice'));
    // 先停止編輯，再用最新快照取代降權前可能仍在傳輸中的看板。
    void loadBoard({ silent: true });
    return;
  }
  toast.info(
    t('workspace.projectMembers.roleChangedNotice', {
      role: t(`workspace.projectMembers.roles.${role}.label`),
    }),
  );
};

// Board events sent while disconnected are lost, so reload after reconnecting (Board spec §7.4).
// Drag hints from before the disconnect may be stale; the server still blocks a real conflict.
const handleReconnected = () => {
  remoteDragLocks.clear();
  void loadBoard({ silent: true });
};

onMounted(() => {
  onReconnected(handleReconnected);
  onBoardEvents(boardEventHandlers);
  onCardDragEvents(cardDragEventHandlers);
  onProjectMemberRemoved(handleProjectMemberRemoved);
  onProjectRoleChanged(handleProjectRoleChanged);
  void loadBoard();
});

watch(projectId, () => {
  hasExitedCurrentProject = false;
  remoteDragLocks.clear();
  void loadBoard();
});

// The room this view joined. Kept separately because on unmount the route may already point elsewhere.
let joinedProjectId: string | null = null;

// The route can switch projects without remounting, so follow projectId rather than mount/unmount only.
watch(
  projectId,
  (nextProjectId) => {
    if (joinedProjectId === nextProjectId) return;
    if (joinedProjectId) emitProjectLeave(joinedProjectId);
    joinedProjectId = nextProjectId || null;
    if (joinedProjectId) emitProjectInto(joinedProjectId);
  },
  { immediate: true },
);

onUnmounted(() => {
  offReconnected(handleReconnected);
  offBoardEvents(boardEventHandlers);
  offCardDragEvents(cardDragEventHandlers);
  offProjectMemberRemoved(handleProjectMemberRemoved);
  offProjectRoleChanged(handleProjectRoleChanged);
  remoteDragLocks.clear();
  if (joinedProjectId) emitProjectLeave(joinedProjectId);
  joinedProjectId = null;
});
</script>

<style scoped src="./project-view.css"></style>
