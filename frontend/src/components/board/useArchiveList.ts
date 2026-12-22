import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { ApiCode } from '@kanban/contracts/api';
import type { ArchivedCardItem, ArchivedColumnItem } from '@kanban/contracts/board';
import { getArchivedCardsApi, getArchivedColumnsApi } from '@/services/board';
import { getApiErrorResponse } from '@/services/http';

export type ArchiveItem = ArchivedColumnItem | ArchivedCardItem;
type LoadMode = 'initial' | 'more' | 'refresh';

export const useArchiveList = (
  props: { projectId: string; refreshKey: number },
  onAccessLost: () => void,
) => {
  const tab = ref<'columns' | 'cards'>('columns');
  const search = ref('');
  const keyword = computed(() => search.value.trim());
  const items = shallowRef<ArchiveItem[]>([]);
  const nextCursor = ref<string | null>(null);
  const loading = ref<LoadMode | null>(null);
  const failed = ref<LoadMode | null>(null);
  let pageCount = 0;
  let generation = 0;
  let refreshPending = false;

  // 還原時可能已有清單請求在途。略過舊版回應中的該列，但保留之後重新封存的新版。
  const restoredVersions = new Map<string, number>();
  const removeRestored = (item: ArchiveItem) => {
    if (tab.value !== ('column' in item ? 'cards' : 'columns')) return;
    if (loading.value) restoredVersions.set(item.id, item.version);
    items.value = items.value.filter((row) => row.id !== item.id || row.version > item.version);
  };

  const load = async (mode: LoadMode) => {
    restoredVersions.clear();
    const current = generation;
    const query = { projectId: props.projectId, keyword: keyword.value || undefined };
    const fetchPage = tab.value === 'columns' ? getArchivedColumnsApi : getArchivedCardsApi;
    loading.value = mode;
    failed.value = null;
    try {
      // 封存或還原會改變分頁邊界。從頭取得新的游標鏈，整批成功後才替換畫面。
      const pages = mode === 'refresh' ? Math.max(pageCount, 1) : 1;
      const rows = mode === 'more' ? [...items.value] : [];
      let cursor = mode === 'more' ? nextCursor.value : null;
      let loaded = mode === 'more' ? pageCount : 0;
      for (let i = 0; i < pages; i++) {
        const { data } = await fetchPage({ ...query, cursor: cursor ?? undefined });
        if (current !== generation) return;
        if (!data) throw new Error('封存清單缺少資料');
        rows.push(...data.items);
        loaded++;
        cursor = data.nextCursor;
        if (!cursor) break;
      }
      items.value = rows.filter((row) => row.version > (restoredVersions.get(row.id) ?? -1));
      nextCursor.value = cursor;
      pageCount = loaded;
    } catch (error) {
      if (current !== generation) return;
      if (getApiErrorResponse(error)?.code === ApiCode.ResourceNotFound) {
        refreshPending = false;
        onAccessLost();
        return;
      }
      failed.value = mode;
    } finally {
      if (current === generation) {
        loading.value = null;
        if (refreshPending) {
          refreshPending = false;
          void load('refresh');
        }
      }
    }
  };

  watch(
    [tab, keyword, () => props.projectId],
    ([active, term], previous, onCleanup) => {
      generation++;
      refreshPending = false;
      items.value = [];
      pageCount = 0;
      nextCursor.value = null;
      failed.value = null;
      loading.value = 'initial';
      if (active === previous[0] && term) {
        const timer = setTimeout(() => void load('initial'), 300);
        onCleanup(() => clearTimeout(timer));
      } else {
        void load('initial');
      }
    },
    { immediate: true },
  );

  watch(
    () => props.refreshKey,
    () => {
      if (loading.value) refreshPending = true;
      else void load('refresh');
    },
  );
  onBeforeUnmount(() => generation++);

  return { tab, search, keyword, items, nextCursor, loading, failed, load, removeRestored };
};
