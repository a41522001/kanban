import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCode } from '@kanban/contracts/api';
import api from '@/services/http';
import {
  addCardApi,
  addCategoryApi,
  addColumnApi,
  archiveCardApi,
  archiveColumnApi,
  getArchivedCardsApi,
  getArchivedColumnsApi,
  getBoardSnapshotApi,
  moveCardApi,
  moveColumnApi,
  restoreCardApi,
  restoreColumnApi,
  updateCardApi,
  updateColumnApi,
} from '@/services/board';

vi.mock('@/services/http', () => ({
  default: vi.fn<typeof api>(),
}));

const mockedApi = vi.mocked(api);

describe('board service', () => {
  beforeEach(() => {
    mockedApi.mockReset();
    mockedApi.mockResolvedValue({
      data: {
        code: ApiCode.Success,
        data: null,
        message: 'ok',
        time: '2026-09-22T00:00:00.000Z',
        error: null,
      },
    } as Awaited<ReturnType<typeof api>>);
  });

  it('以 projectId 取得整個看板', async () => {
    await getBoardSnapshotApi('project-1');

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/project-1',
      method: 'get',
    });
  });

  it('封存清單首批省略選填參數，搜尋與游標正確編碼', async () => {
    await getArchivedColumnsApi({ projectId: 'project-1' });
    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/archivedColumns?projectId=project-1',
      method: 'get',
    });
    await getArchivedCardsApi({ projectId: 'project-1', keyword: 'a&b+%', cursor: '12:00|id' });
    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/archivedCards?projectId=project-1&keyword=a%26b%2B%25&cursor=12%3A00%7Cid',
      method: 'get',
    });
  });

  it('還原欄位與卡片各自帶入封存項目的 ID 和版本', async () => {
    const column = { columnId: 'column-1', expectedVersion: 4 };
    const card = { cardId: 'card-1', expectedVersion: 7 };
    await restoreColumnApi(column);
    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/restoreColumn',
      method: 'patch',
      data: column,
    });
    await restoreCardApi(card);
    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/restoreCard',
      method: 'patch',
      data: card,
    });
  });

  it('在看板新增指定名稱與顏色的欄位', async () => {
    const data = { projectId: 'project-1', title: '等待部署', colorKey: 'mint' } as const;
    await addColumnApi(data);
    expect(mockedApi).toHaveBeenCalledWith({ url: '/board/addColumn', method: 'post', data });
  });

  it('編輯欄位帶入原始版本，只送欄位 ID、名稱、色票與版本', async () => {
    const data = {
      columnId: 'column-1',
      title: '待驗收',
      colorKey: 'amber',
      expectedVersion: 3,
    } as const;
    await updateColumnApi(data);
    expect(mockedApi).toHaveBeenCalledWith({ url: '/board/updateColumn', method: 'patch', data });
  });

  it('封存欄位送出確認時的版本和未封存卡片 ID', async () => {
    const data = {
      columnId: 'column-1',
      expectedVersion: 3,
      expectedActiveCardIds: ['card-1', 'card-2'],
    };
    await archiveColumnApi(data);
    expect(mockedApi).toHaveBeenCalledWith({ url: '/board/archiveColumn', method: 'patch', data });
  });

  it('新增卡片', async () => {
    await addCardApi({ columnId: 'column-1', title: '標題' });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/addCard',
      method: 'post',
      data: { columnId: 'column-1', title: '標題' },
    });
  });

  it('以 afterCardId 移動卡片（null 代表放在最上面）', async () => {
    await moveCardApi({ cardId: 'card-1', toColumnId: 'column-2', afterCardId: null });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/moveCard',
      method: 'patch',
      data: { cardId: 'card-1', toColumnId: 'column-2', afterCardId: null },
    });
  });

  it('以 afterColumnId 移動欄位（null 代表放在最前面）', async () => {
    await moveColumnApi({ columnId: 'column-2', afterColumnId: null });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/moveColumn',
      method: 'patch',
      data: { columnId: 'column-2', afterColumnId: null },
    });
  });

  it('以 expectedVersion 修改卡片', async () => {
    await updateCardApi({ cardId: 'card-1', title: '新標題', expectedVersion: 2 });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/updateCard',
      method: 'patch',
      data: { cardId: 'card-1', title: '新標題', expectedVersion: 2 },
    });
  });

  it('以 expectedVersion 封存卡片', async () => {
    await archiveCardApi({ cardId: 'card-1', expectedVersion: 3 });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/archiveCard',
      method: 'patch',
      data: { cardId: 'card-1', expectedVersion: 3 },
    });
  });

  it('建立類別', async () => {
    await addCategoryApi({ projectId: 'project-1', name: '後端', colorKey: 'mint' });

    expect(mockedApi).toHaveBeenCalledWith({
      url: '/board/addCategory',
      method: 'post',
      data: { projectId: 'project-1', name: '後端', colorKey: 'mint' },
    });
  });
});
