import type { ProjectRole } from './project.js';

/** BoardColumn 可持久化並跨前後端傳遞的色票 key。 */
export const BOARD_COLUMN_COLOR_KEYS = ['coral', 'mint', 'amber', 'violet'] as const;

export type BoardColumnColorKey = (typeof BOARD_COLUMN_COLOR_KEYS)[number];

/** CardCategory 可持久化並跨前後端傳遞的色票 key（Board 規格 §4.5）；順序即建立類別時色票的顯示順序。 */
export const CARD_CATEGORY_COLOR_KEYS = [
  'coral',
  'rose',
  'orange',
  'mint',
  'amber',
  'lime',
  'teal',
  'cyan',
  'lavender',
  'indigo',
  'violet',
  'pink',
  'blue',
  'slate',
] as const;

export type CardCategoryColorKey = (typeof CARD_CATEGORY_COLOR_KEYS)[number];

export interface DefaultBoardColumn {
  title: string;
  colorKey: BoardColumnColorKey;
  position: number;
}

export const DEFAULT_BOARD_COLUMNS = [
  {
    title: '準備開始',
    colorKey: 'coral',
    position: 1024,
  },
  {
    title: '正在進行',
    colorKey: 'mint',
    position: 2048,
  },
  {
    title: '等待檢視',
    colorKey: 'amber',
    position: 3072,
  },
  {
    title: '已完成',
    colorKey: 'violet',
    position: 4096,
  },
] as const satisfies ReadonlyArray<DefaultBoardColumn>;

export interface AddBoardColumnRequest {
  projectId: string;
  title: string;
  colorKey: BoardColumnColorKey;
}

/** 新增欄位的回傳：新欄位（cards 為空陣列）與新的 boardRevision。 */
export interface AddColumnResult {
  column: BoardColumnSnapshot;
  boardRevision: string;
}

/** 看板上的一張卡片；已封存的卡片不會出現在看板上。 */
export interface BoardCardSnapshot {
  id: string;
  columnId: string;
  title: string;
  description: string | null;
  /** 沒有類別時為 null；類別內容從 BoardSnapshot.categories 以 id 查找（Board 規格 Q10）。 */
  categoryId: string | null;
  position: number;
  /** 編輯內容時 +1，編輯與封存需帶回作為 expectedVersion。 */
  version: number;
  /** ISO 8601 */
  createdAt: string;
  /** ISO 8601 */
  updatedAt: string;
}

/** 看板上的一個欄位，含未封存的卡片（依 position 排序）。 */
export interface BoardColumnSnapshot {
  id: string;
  title: string;
  colorKey: BoardColumnColorKey;
  position: number;
  /** 欄位的內容版本。拖曳欄位或移動卡片不改變此值。 */
  version: number;
  cards: BoardCardSnapshot[];
}

/** 編輯欄位，帶回開啟表單時的版本。 */
export interface UpdateBoardColumnRequest {
  columnId: string;
  title: string;
  colorKey: BoardColumnColorKey;
  expectedVersion: number;
}

/** 只合併欄位內容，保留看板上的位置與卡片。 */
export interface UpdateColumnResult {
  column: Pick<BoardColumnSnapshot, 'id' | 'title' | 'colorKey' | 'version'>;
  boardRevision: string;
}

/** 開啟封存確認框時固定此快照，送出時不可從最新看板重建。 */
export interface ArchiveBoardColumnRequest {
  columnId: string;
  expectedVersion: number;
  /** 未封存的卡片 ID，忽略順序，空欄傳 []。 */
  expectedActiveCardIds: string[];
}

export interface ArchiveColumnResult {
  columnId: string;
  /** false 表示欄位先前已封存；此時 boardRevision 不是新事件的序號。 */
  changed: boolean;
  boardRevision: string;
}

/** 封存管理兩個分頁共用。切換分頁或搜尋詞時，從第一頁重新查詢。 */
export interface BoardArchiveQuery {
  projectId: string;
  keyword?: string;
  cursor?: string;
}

export interface BoardArchivePage<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ArchivedColumnItem
  extends Pick<BoardColumnSnapshot, 'id' | 'title' | 'colorKey' | 'version'> {
  archivedAt: string;
  /** 整欄還原後會出現的卡片數，不含單獨封存的卡片。 */
  activeCardCount: number;
}

export interface ArchivedCardItem
  extends Pick<BoardCardSnapshot, 'id' | 'title' | 'version'> {
  archivedAt: string;
  column: Pick<BoardColumnSnapshot, 'id' | 'title' | 'colorKey'> & {
    archived: boolean;
  };
}

export type RestoreBoardColumnRequest = Pick<
  UpdateBoardColumnRequest,
  'columnId' | 'expectedVersion'
>;

export interface RestoreCardRequest {
  cardId: string;
  expectedVersion: number;
}

/** 只有實際還原會產生新事件。重試回傳的 revision 不可直接推進本地看板。 */
export type RestoreColumnResult =
  | ({ changed: true } & AddColumnResult)
  | { changed: false; columnId: string; boardRevision: string };

export type RestoreCardResult =
  | ({ changed: true } & CardMutationResult)
  | { changed: false; cardId: string; boardRevision: string };

/** `GET /board/:projectId` 的回傳。 */
export interface BoardSnapshot {
  /** Project.boardRevision；BigInt 無法直接 JSON 序列化，以字串傳輸。 */
  boardRevision: string;
  /** 目前使用者在此專案的角色；VIEWER 在前端只能查看。 */
  currentUserRole: ProjectRole;
  /** 專案內所有類別，依 normalizedName 排序；類別選單與卡片 chip 共用（Board 規格 Q10、Q15）。 */
  categories: CardCategorySnapshot[];
  columns: BoardColumnSnapshot[];
}

export interface AddCardRequest {
  columnId: string;
  title: string;
  description?: string;
  /** 必須屬於卡片所在專案，否則 404；不送代表沒有類別。 */
  categoryId?: string;
}

/** 新增、編輯卡片的回傳：完整卡片與新的 boardRevision（Board 規格 Q14）。 */
export interface CardMutationResult {
  card: BoardCardSnapshot;
  boardRevision: string;
}

/** 編輯卡片；title、description、categoryId 只送要改的欄位，至少要送一個。 */
export interface UpdateCardRequest {
  cardId: string;
  /** 不送代表不改；有送時不可為空。 */
  title?: string;
  /** 不送代表不改；空字串或只有空白代表清空。 */
  description?: string;
  /** 不送代表不改；null 代表移除類別；必須屬於卡片所在專案，否則 404。 */
  categoryId?: string | null;
  /** 使用者開始編輯時看到的 version；與目前版本不符時回 409 / CardVersionConflict。 */
  expectedVersion: number;
}

/** 封存卡片。 */
export interface ArchiveCardRequest {
  cardId: string;
  /** 使用者看到的 version；與目前版本不符時回 409 / CardVersionConflict。 */
  expectedVersion: number;
}

/** 封存卡片的回傳：前端用 cardId、columnId 把卡片從畫面上移除。 */
export interface ArchiveCardResult {
  changed: boolean;
  cardId: string;
  columnId: string;
  boardRevision: string;
}

/**
 * 移動卡片（Board 規格 §5.2、§5.3）；回傳 CardMutationResult。
 * 不檢查也不改變 version：拖曳不應讓正在編輯內容的人收到 409。
 */
export interface MoveCardRequest {
  cardId: string;
  /** 目標欄位；可以是卡片目前所在的欄位（同欄內調整順序）。必須屬於同一專案，否則 404。 */
  toColumnId: string;
  /**
   * 放在這張卡片後面；null 代表放在目標欄位最上面。不可等於 cardId（400）；
   * 已不在目標欄位（被移走或封存）時回 409 / CardMoveConflict。
   */
  afterCardId: string | null;
}

/** 卡片類別（Board 規格 §4.5）；同一專案內共用，名稱不分大小寫不可重複。 */
export interface CardCategorySnapshot {
  id: string;
  name: string;
  colorKey: CardCategoryColorKey;
}

/** 建立類別；名稱已存在（trim 後不分大小寫）時回傳既有的那一筆。 */
export interface AddCategoryRequest {
  projectId: string;
  /** trim 後 1–20 字。 */
  name: string;
  colorKey: CardCategoryColorKey;
}

/** 建立類別的回傳；沿用既有類別時 boardRevision 不變。 */
export interface AddCategoryResult {
  category: CardCategorySnapshot;
  boardRevision: string;
}

/**
 * 移動欄位（Board 規格 §8.3）；回傳 MoveColumnResult。
 * 不檢查 boardRevision：任何人修改卡片都會讓它 +1，檢查的話拖曳欄位會一直 409。
 */
export interface MoveBoardColumnRequest {
  columnId: string;
  /**
   * 放在這個欄位後面；null 代表放在最前面。不可等於 columnId（400）；
   * 已不在同一專案或已封存時回 409 / ColumnMoveConflict。
   */
  afterColumnId: string | null;
}

/** 移動欄位的回傳：專案內所有未封存欄位的最新 position（依 position 排序）。 */
export interface MoveColumnResult {
  columns: Array<{ id: string; position: number }>;
  boardRevision: string;
}
