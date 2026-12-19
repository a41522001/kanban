import type { WebSocketRoute } from '@playwright/test';
import { ApiCode } from '@kanban/contracts/api';
import type { BoardCardSnapshot, BoardColumnSnapshot } from '@kanban/contracts/board';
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
  await expect(page.getByRole('button', { name: '新增欄位' })).toHaveCount(0);
});

const column: BoardColumnSnapshot = {
  id: 'b0000000-0000-4000-8000-000000000009',
  title: '等待部署',
  colorKey: 'mint',
  cards: [],
  position: 8192,
  version: 1,
};

test('手機空看板可新增第一欄，取消後重開會重設名稱和色票', async ({ page, api }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const board = createBoard('OWNER');
  board.columns = [];
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('POST', '/board/addColumn', (request) => {
    expect(request.postDataJSON()).toEqual({
      projectId: project.id,
      title: column.title,
      colorKey: 'mint',
    });
    board.columns.push(column);
    board.boardRevision = '1';
    return reply(
      { column, boardRevision: '1' },
      { status: 201, code: ApiCode.Success, message: '成功' },
    );
  });
  await page.goto(`/projects/${project.id}`);
  const open = page.getByRole('button', { name: '新增欄位' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: '新增欄位' });
  const title = dialog.getByRole('textbox', { name: '欄位名稱' });
  await expect(title).toBeFocused();
  await expect(dialog).toHaveCSS('width', '358px');
  await expect(dialog.getByRole('radio')).toHaveCount(4);
  await title.fill('草稿');
  await dialog.getByLabel('紫羅蘭').check();
  await dialog.getByRole('button', { name: '取消' }).click();
  await open.click();
  await expect(title).toHaveValue('');
  await expect(dialog.getByRole('radio', { name: '珊瑚橘' })).toBeChecked();
  await expect(dialog.getByRole('button', { name: '新增欄位', exact: true })).toBeDisabled();
  await title.fill('  等待部署 ');
  await dialog.getByRole('radio', { name: '珊瑚橘' }).press('ArrowRight');
  await expect(dialog.getByRole('radio', { name: '薄荷綠' })).toBeChecked();
  await dialog.getByRole('button', { name: '新增欄位', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(column.title)).toBeInViewport();
  await expect(page.getByText('已新增欄位')).toHaveCount(1);
  await page.reload();
  await expect(page.getByText(column.title)).toBeVisible();
});

// 用 Socket.IO 的握手與事件封包，讓兩個分頁共用模擬的專案房間。
const joinBoard = (socket: WebSocketRoute, peers: Set<WebSocketRoute>) => {
  socket.send(
    '0{"sid":"test","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
  );
  socket.onMessage((packet) => {
    if (typeof packet !== 'string') return;
    if (packet.startsWith('40')) socket.send('40{"sid":"test"}');
    if (packet.startsWith('42["project:into"') && packet.includes(project.id)) peers.add(socket);
  });
};

test('同帳號雙分頁，Socket 先到時同名欄位只新增一次，只有發起分頁捲動', async ({
  page,
  context,
  api,
}) => {
  const board = createBoard('EDITOR');
  board.columns = Array.from({ length: 7 }, (_, i) => ({
    ...column,
    id: `existing-${i}`,
    position: (i + 1) * 1024,
    title: i === 0 ? column.title : `階段 ${i}`,
  }));
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const other = await context.newPage();
  const peers = new Set<WebSocketRoute>();
  for (const tab of [page, other]) {
    await tab.routeWebSocket('**/socket.io/**', (socket) => joinBoard(socket, peers));
    await tab.goto(`/projects/${project.id}`);
    await expect(tab.getByText('階段 1')).toBeVisible();
  }
  await expect.poll(() => peers.size).toBe(2);
  const result = { column, boardRevision: '1' };
  const selector = `[data-board-column-id="${column.id}"]`;
  const created = page.locator(selector);
  const response = Promise.withResolvers<void>();
  await page.route('**/board/addColumn', async (route) => {
    for (const socket of peers) {
      socket.send(
        '42' + JSON.stringify(['board:columnCreated', { projectId: project.id, ...result }]),
      );
    }
    await response.promise;
    await route.fulfill(reply(result, { status: 201, code: ApiCode.Success, message: '成功' }));
  });

  await page.getByRole('button', { name: '新增欄位' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('width', '520px');
  await dialog.getByRole('textbox').fill(column.title);
  await dialog.getByRole('radio', { name: '薄荷綠' }).check();
  await page.locator('.board__columns').evaluate((el) => {
    el.scrollLeft = 0;
  });
  await dialog.getByRole('button', { name: '新增欄位', exact: true }).click();
  try {
    await expect(created).toHaveCount(1);
    await expect(other.locator(selector)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await expect(created).not.toBeInViewport();
  } finally {
    response.resolve();
  }
  await expect(dialog).toBeHidden();
  await expect(created).toBeInViewport();
  await expect(created).toBeFocused();
  await expect(page.getByText(column.title, { exact: true })).toHaveCount(2);
  await expect(page.getByText('已新增欄位')).toHaveCount(1);
  await expect(other.getByText('已新增欄位')).toHaveCount(0);
  await expect(other.locator('.board__columns')).toHaveJSProperty('scrollLeft', 0);

  // 降權時，即使表單已經開啟也不能送出。
  await page.getByRole('button', { name: '新增欄位' }).click();
  await expect(dialog).toBeVisible();
  for (const socket of peers) {
    socket.send(
      '42' + JSON.stringify(['project:roleChanged', { projectId: project.id, role: 'VIEWER' }]),
    );
  }
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: '新增欄位' })).toHaveCount(0);
});

test('手機捲到末端新增時遇到版本跳號，重新載入後仍定位到新欄', async ({ page, api }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const board = createBoard('EDITOR');
  board.columns.push({ ...column, title: '進行中', id: 'second', position: 2048 });
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('POST', '/board/addColumn', () => {
    board.boardRevision = '2';
    board.columns.push(column);
    return reply({ column, boardRevision: board.boardRevision });
  });
  await page.goto(`/projects/${project.id}`);
  const open = page.getByRole('button', { name: '新增欄位' });
  await expect(open).toBeVisible();
  await expect(open).not.toBeInViewport();
  await open.scrollIntoViewIfNeeded();
  await open.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(column.title);
  await dialog.getByRole('radio', { name: '薄荷綠' }).check();
  await dialog.getByRole('button', { name: '新增欄位', exact: true }).click();
  const created = page.locator(`[data-board-column-id="${column.id}"]`);
  await expect(created).toBeFocused();
  await expect(created).toBeInViewport({ ratio: 0.99 });
  await expect(created.getByText('尚無卡片')).toBeVisible();
});
