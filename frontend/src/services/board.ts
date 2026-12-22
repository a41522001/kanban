import type { ApiResponse } from '@kanban/contracts/api';
import type {
  AddBoardColumnRequest,
  AddCardRequest,
  AddColumnResult,
  AddCategoryRequest,
  AddCategoryResult,
  ArchiveBoardColumnRequest,
  ArchiveCardRequest,
  ArchiveCardResult,
  ArchiveColumnResult,
  ArchivedCardItem,
  ArchivedColumnItem,
  BoardArchivePage,
  BoardArchiveQuery,
  BoardSnapshot,
  CardMutationResult,
  MoveBoardColumnRequest,
  MoveCardRequest,
  MoveColumnResult,
  RestoreBoardColumnRequest,
  RestoreCardRequest,
  RestoreCardResult,
  RestoreColumnResult,
  UpdateBoardColumnRequest,
  UpdateCardRequest,
  UpdateColumnResult,
} from '@kanban/contracts/board';
import api from './http';

/** 取得整個看板：未封存的欄位與卡片，以及目前的 boardRevision。 */
export const getBoardSnapshotApi = async (
  projectId: string,
): Promise<ApiResponse<BoardSnapshot>> => {
  const response = await api<ApiResponse<BoardSnapshot>>({
    url: `/board/${projectId}`,
    method: 'get',
  });

  return response.data;
};

const archiveQuery = ({ projectId, keyword, cursor }: BoardArchiveQuery) => {
  const params = new URLSearchParams({ projectId });
  if (keyword) params.set('keyword', keyword);
  if (cursor) params.set('cursor', cursor);
  return params.toString();
};

export const getArchivedColumnsApi = async (query: BoardArchiveQuery) => {
  const response = await api<ApiResponse<BoardArchivePage<ArchivedColumnItem>>>({
    url: `/board/archivedColumns?${archiveQuery(query)}`,
    method: 'get',
  });
  return response.data;
};

export const getArchivedCardsApi = async (query: BoardArchiveQuery) => {
  const response = await api<ApiResponse<BoardArchivePage<ArchivedCardItem>>>({
    url: `/board/archivedCards?${archiveQuery(query)}`,
    method: 'get',
  });
  return response.data;
};

export const restoreColumnApi = async (payload: RestoreBoardColumnRequest) => {
  const response = await api<ApiResponse<RestoreColumnResult>, RestoreBoardColumnRequest>({
    url: '/board/restoreColumn',
    method: 'patch',
    data: payload,
  });
  return response.data;
};

export const restoreCardApi = async (payload: RestoreCardRequest) => {
  const response = await api<ApiResponse<RestoreCardResult>, RestoreCardRequest>({
    url: '/board/restoreCard',
    method: 'patch',
    data: payload,
  });
  return response.data;
};

export const addColumnApi = async (
  payload: AddBoardColumnRequest,
): Promise<ApiResponse<AddColumnResult>> => {
  const response = await api<ApiResponse<AddColumnResult>, AddBoardColumnRequest>({
    url: '/board/addColumn',
    method: 'post',
    data: payload,
  });

  return response.data;
};

export const updateColumnApi = async (
  payload: UpdateBoardColumnRequest,
): Promise<ApiResponse<UpdateColumnResult>> => {
  const response = await api<ApiResponse<UpdateColumnResult>, UpdateBoardColumnRequest>({
    url: '/board/updateColumn',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

export const archiveColumnApi = async (
  payload: ArchiveBoardColumnRequest,
): Promise<ApiResponse<ArchiveColumnResult>> => {
  const response = await api<ApiResponse<ArchiveColumnResult>, ArchiveBoardColumnRequest>({
    url: '/board/archiveColumn',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

/** 在指定欄位最下面新增卡片，回傳新卡片與新的 boardRevision。 */
export const addCardApi = async (
  payload: AddCardRequest,
): Promise<ApiResponse<CardMutationResult>> => {
  const response = await api<ApiResponse<CardMutationResult>, AddCardRequest>({
    url: '/board/addCard',
    method: 'post',
    data: payload,
  });

  return response.data;
};

/** 修改卡片標題或描述；expectedVersion 不符時後端回 409。 */
export const updateCardApi = async (
  payload: UpdateCardRequest,
): Promise<ApiResponse<CardMutationResult>> => {
  const response = await api<ApiResponse<CardMutationResult>, UpdateCardRequest>({
    url: '/board/updateCard',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

/** 封存卡片；expectedVersion 不符時後端回 409。 */
export const archiveCardApi = async (
  payload: ArchiveCardRequest,
): Promise<ApiResponse<ArchiveCardResult>> => {
  const response = await api<ApiResponse<ArchiveCardResult>, ArchiveCardRequest>({
    url: '/board/archiveCard',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

/**
 * 移動卡片到 toColumnId，放在 afterCardId 後面（null 為最上面）；position 由後端計算。
 * afterCardId 已不在目標欄位時回 409 / CardMoveConflict。
 */
export const moveCardApi = async (
  payload: MoveCardRequest,
): Promise<ApiResponse<CardMutationResult>> => {
  const response = await api<ApiResponse<CardMutationResult>, MoveCardRequest>({
    url: '/board/moveCard',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

/**
 * 移動欄位到 afterColumnId 後面（null 為最前面），Board 規格 §8.3。
 * 回傳專案內所有欄位的最新 position；afterColumnId 已不在專案時回 409 / ColumnMoveConflict。
 */
export const moveColumnApi = async (
  payload: MoveBoardColumnRequest,
): Promise<ApiResponse<MoveColumnResult>> => {
  const response = await api<ApiResponse<MoveColumnResult>, MoveBoardColumnRequest>({
    url: '/board/moveColumn',
    method: 'patch',
    data: payload,
  });

  return response.data;
};

/** 建立類別；名稱已存在（不分大小寫）時回傳既有的那一筆，boardRevision 不變。 */
export const addCategoryApi = async (
  payload: AddCategoryRequest,
): Promise<ApiResponse<AddCategoryResult>> => {
  const response = await api<ApiResponse<AddCategoryResult>, AddCategoryRequest>({
    url: '/board/addCategory',
    method: 'post',
    data: payload,
  });

  return response.data;
};
