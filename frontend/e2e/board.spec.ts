import type { BoardCardSnapshot } from '@kanban/contracts/board';
import { columnId, createBoard, expect, project, reply, test, time } from './fixtures';

const card = {
  id: 'b0000000-0000-4000-8000-000000000008',
  columnId,
  title: '確認登入流程',
  description: '檢查返回工作區',
  categoryId: null,
  position: 1024,
  version: 1,
  createdAt: time,
  updatedAt: time,
} satisfies BoardCardSnapshot;

test('建立卡片後顯示在目標欄位，重新整理仍可開啟', async ({ page, api }) => {
  const cards: BoardCardSnapshot[] = [];
  const board = createBoard('EDITOR', cards);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('POST', '/board/addCard', (request) => {
    expect(request.postDataJSON()).toEqual({
      columnId: card.columnId,
      title: card.title,
      description: card.description,
    });
    cards.push(card);
    board.boardRevision = '1';
    return reply({ card, boardRevision: board.boardRevision });
  });

  await page.goto(`/projects/${project.id}`);
  await page.getByRole('button', { name: '新增卡片' }).click();
  const dialog = page.getByRole('dialog', { name: '新增卡片' });
  await dialog.getByLabel(/卡片標題/).fill(card.title);
  await dialog.getByLabel('描述').fill(card.description);
  await dialog.getByRole('button', { name: '建立', exact: true }).click();
  await expect(dialog).toBeHidden();
  const created = page.getByRole('button', { name: card.title, exact: true });
  await expect(created).toBeVisible();
  await page.reload();
  await created.click();
  await expect(page.getByRole('dialog', { name: '卡片詳情' }).getByLabel('描述')).toHaveValue(
    card.description,
  );
});

test('檢視者能開啟卡片詳情且只顯示唯讀內容', async ({ page, api }) => {
  const board = createBoard('VIEWER', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));

  await page.goto(`/projects/${project.id}`);
  await page.getByRole('button', { name: card.title, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '卡片詳情' });
  await expect(dialog.getByText('檢視者 · 只能查看')).toBeVisible();
  await expect(dialog.getByText(card.description)).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(page.getByRole('button', { name: '新增卡片' })).toHaveCount(0);
});
