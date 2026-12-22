import type { Page, WebSocketRoute } from '@playwright/test';
import { ApiCode } from '@kanban/contracts/api';
import type { BoardEventPayloads } from '@kanban/contracts/socket';
import type {
  BoardCardSnapshot,
  BoardColumnSnapshot,
  UpdateColumnResult,
} from '@kanban/contracts/board';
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
  await expect(page.getByText('準備開始', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /欄位「.+」選單/ })).toHaveCount(0);
  await page.getByRole('button', { name: card.title, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '卡片詳情' });
  await expect(dialog.getByText('檢視者 · 只能查看')).toBeVisible();
  await expect(dialog.getByText(card.description)).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveCount(0);
  await dialog.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(page.getByRole('button', { name: '新增卡片' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '新增欄位' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '封存管理' })).toHaveCount(0);
});

const column: BoardColumnSnapshot = {
  id: 'b0000000-0000-4000-8000-000000000009',
  title: '等待部署',
  colorKey: 'mint',
  cards: [],
  position: 8192,
  version: 1,
};

for (const { role, device, viewport } of [
  { role: 'OWNER', device: '桌面', viewport: { width: 1280, height: 720 } },
  { role: 'EDITOR', device: '手機', viewport: { width: 390, height: 844 } },
] as const) {
  test(`${device} ${role} 編輯欄位後原地保留卡片和欄位順序`, async ({ page, api }) => {
    await page.setViewportSize(viewport);
    const board = createBoard(role, [card]);
    board.columns.push(column);
    api.on('GET', `/board/${project.id}`, () => reply(board));
    api.on('PATCH', '/board/updateColumn', (request) => {
      expect(request.postDataJSON()).toEqual({
        columnId,
        expectedVersion: 1,
        title: '待確認',
        colorKey: 'amber',
      });
      return reply({
        column: { id: columnId, title: '待確認', colorKey: 'amber', version: 2 },
        boardRevision: '1',
      });
    });

    await page.goto(`/projects/${project.id}`);
    const first = page.locator('.board__column').first();
    const open = first.getByRole('button', { name: /欄位「.+」選單/ });
    const edit = page.getByRole('menuitem', { name: '編輯欄位' });
    const dialog = page.getByRole('dialog', { name: '編輯欄位' });
    const title = dialog.getByRole('textbox', { name: '欄位名稱' });
    const save = dialog.getByRole('button', { name: '儲存變更' });
    await open.click();
    await edit.click();
    await expect(title).toBeFocused();
    await expect(title).toHaveValue('準備開始');
    await expect(dialog.getByRole('radio', { name: '珊瑚橘' })).toBeChecked();
    await expect(save).toBeDisabled();
    await title.fill('  待確認  ');
    await dialog.getByRole('radio', { name: '琥珀黃' }).click();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(first).toHaveAttribute('data-board-column-id', columnId);
    await expect(first.locator('.board__column-title')).toHaveText('待確認');
    await expect(first.locator('.board__column-accent')).toHaveClass(/bg-flow-review/);
    await expect(first.getByRole('button', { name: card.title, exact: true })).toBeVisible();
    await expect(page.getByText('已更新欄位')).toHaveCount(1);

    await open.click();
    await edit.click();
    await title.fill('未儲存');
    await title.press('Escape');
    await expect(open).toBeFocused();
    await open.press('Enter');
    await edit.click();
    await expect(title).toHaveValue('待確認');
    await expect(dialog.getByRole('radio', { name: '琥珀黃' })).toBeChecked();
    await expect(save).toBeDisabled();
  });
}

test('欄位版本衝突後保留草稿，確認載入後才替換內容', async ({ page, api }) => {
  const board = createBoard();
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('PATCH', '/board/updateColumn', () => {
    board.columns = [{ ...column, id: columnId, version: 2 }];
    board.boardRevision = '1';
    return reply(null, { status: 409, code: ApiCode.ColumnVersionConflict, message: '欄位已更新' });
  });

  await page.goto(`/projects/${project.id}`);
  await page.getByRole('button', { name: '欄位「準備開始」選單' }).click();
  await page.getByRole('menuitem', { name: '編輯欄位' }).click();
  const dialog = page.getByRole('dialog', { name: '編輯欄位' });
  const title = dialog.getByRole('textbox');
  const save = dialog.getByRole('button', { name: '儲存變更' });
  await title.fill('我的草稿');
  await save.click();
  await expect(dialog.getByRole('alert')).toContainText('取代目前的輸入');
  await expect(title).toHaveValue('我的草稿');
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: '載入最新內容' }).click();
  await expect(title).toHaveValue(column.title);
  await expect(dialog.getByRole('radio', { name: '薄荷綠' })).toBeChecked();
  await expect(save).toBeDisabled();
});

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
  board.currentUserRole = 'VIEWER';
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

const openEditor = async (page: Page) => {
  const peers = new Set<WebSocketRoute>();
  await page.routeWebSocket('**/socket.io/**', (socket) => joinBoard(socket, peers));
  await page.goto(`/projects/${project.id}`);
  await expect.poll(() => peers.size).toBe(1);
  await page.getByRole('button', { name: '欄位「準備開始」選單' }).click();
  await page.getByRole('menuitem', { name: '編輯欄位' }).click();
  const dialog = page.getByRole('dialog', { name: '編輯欄位' });
  const title = dialog.getByRole('textbox');
  await expect(title).toHaveValue('準備開始');
  const socket = [...peers][0]!;
  const update = (result: UpdateColumnResult) =>
    socket.send(
      '42' + JSON.stringify(['board:columnUpdated', { projectId: project.id, ...result }]),
    );
  return {
    dialog,
    title,
    socket,
    update,
    save: dialog.getByRole('button', { name: '儲存變更' }),
    header: page.locator(`[data-board-column-id="${columnId}"] .board__column-title`),
  };
};

test('降權立即停止編輯並取得唯讀看板，遲到的儲存回應不再提示成功', async ({ page, api }) => {
  const board = createBoard('EDITOR', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const { dialog, title, save, socket } = await openEditor(page);
  const pending = Promise.withResolvers<void>();
  await page.route('**/board/updateColumn', async (route) => {
    await pending.promise;
    await route.fulfill(
      reply({
        column: { id: columnId, title: '送出時的名稱', colorKey: 'coral', version: 2 },
        boardRevision: '1',
      }),
    );
  });
  await title.fill('送出時的名稱');
  await Promise.all([page.waitForRequest('**/board/updateColumn'), save.click()]);
  const response = page.waitForResponse('**/board/updateColumn');
  try {
    board.currentUserRole = 'VIEWER';
    board.boardRevision = '2';
    board.columns = [{ ...column, id: columnId, title: '唯讀快照', version: 3, cards: [card] }];
    socket.send(
      '42' + JSON.stringify(['project:roleChanged', { projectId: project.id, role: 'VIEWER' }]),
    );
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: /欄位「.+」選單/ })).toHaveCount(0);
    await expect(page.getByText('唯讀快照')).toBeVisible();
  } finally {
    pending.resolve();
    await response;
  }
  await expect(page.getByText('已更新欄位')).toHaveCount(0);
  await expect(page.getByText('唯讀快照')).toBeVisible();
});

const editResult = {
  column: { id: columnId, title: '待審核', colorKey: 'amber', version: 2 },
  boardRevision: '1',
} satisfies UpdateColumnResult;
const newerResult = {
  column: { id: columnId, title: '已審核', colorKey: 'mint', version: 3 },
  boardRevision: '2',
} satisfies UpdateColumnResult;

test('雙分頁 Socket 先到，後到的 HTTP 不回退新版，另一分頁保留草稿', async ({
  page,
  context,
  api,
}) => {
  const board = createBoard('EDITOR', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const writer = await openEditor(page);
  const other = await context.newPage();
  const reader = await openEditor(other);
  await reader.title.fill('尚未送出的名稱');
  await reader.dialog.getByRole('radio', { name: '紫羅蘭' }).check();
  const pending = Promise.withResolvers<void>();
  await page.route('**/board/updateColumn', async (route) => {
    writer.update(editResult);
    reader.update(editResult);
    await pending.promise;
    await route.fulfill(reply(editResult));
  });
  await writer.title.fill('待審核');
  await writer.dialog.getByRole('radio', { name: '琥珀黃' }).check();
  await writer.save.click();
  try {
    await expect(writer.header).toHaveText('待審核');
    await expect(reader.header).toHaveText('待審核');
    await expect(writer.dialog.getByRole('alert')).toHaveCount(0);
    await expect(writer.save).toBeDisabled();
    await expect(page.getByText('已更新欄位')).toHaveCount(0);
    writer.update(newerResult);
    reader.update(newerResult);
    await expect(writer.header).toHaveText('已審核');
  } finally {
    pending.resolve();
  }
  await expect(writer.dialog).toBeHidden();
  await expect(writer.header).toHaveText('已審核');
  await expect(page.getByText('已更新欄位')).toHaveCount(1);
  await expect(other.getByText('已更新欄位')).toHaveCount(0);
  await expect(reader.header).toHaveText('已審核');
  await expect(reader.title).toHaveValue('尚未送出的名稱');
  await expect(reader.dialog.getByRole('radio', { name: '紫羅蘭' })).toBeChecked();
  await expect(reader.save).toBeDisabled();
  await reader.dialog.getByRole('button', { name: '載入最新內容' }).click();
  await expect(reader.title).toHaveValue('已審核');
  await expect(reader.dialog.getByRole('radio', { name: '薄荷綠' })).toBeChecked();
});

test('HTTP 先到，忽略遲到的舊事件，拖曳只改順序且草稿沿用最新欄位版本', async ({ page, api }) => {
  const board = createBoard('EDITOR', [card]);
  board.columns.push(column);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const editor = await openEditor(page);
  api.on('PATCH', '/board/updateColumn', () => reply(editResult));
  await editor.title.fill('待審核');
  await editor.dialog.getByRole('radio', { name: '琥珀黃' }).check();
  await editor.save.click();
  await expect(editor.dialog).toBeHidden();
  await expect(editor.header).toHaveText('待審核');
  await expect(page.getByText('已更新欄位')).toHaveCount(1);
  await page.getByRole('button', { name: '欄位「待審核」選單' }).click();
  await page.getByRole('menuitem', { name: '編輯欄位' }).click();
  await expect(editor.title).toHaveValue('待審核');
  editor.update(newerResult);
  await expect(editor.title).toHaveValue('已審核');
  await expect(editor.dialog.getByRole('radio', { name: '薄荷綠' })).toBeChecked();
  await editor.title.fill('我的草稿');
  editor.update(editResult);
  editor.socket.send(
    '42' +
      JSON.stringify([
        'board:columnMoved',
        {
          projectId: project.id,
          boardRevision: '3',
          columns: [
            { id: column.id, position: 1024 },
            { id: columnId, position: 2048 },
          ],
        },
      ]),
  );
  await expect(page.locator('.board__column-title')).toHaveText([column.title, '已審核']);
  await expect(editor.title).toHaveValue('我的草稿');
  await expect(editor.dialog.getByRole('alert')).toHaveCount(0);
  api.on('PATCH', '/board/updateColumn', (request) => {
    expect(request.postDataJSON()).toEqual({
      columnId,
      expectedVersion: 3,
      title: '我的草稿',
      colorKey: 'mint',
    });
    return reply({
      column: { ...newerResult.column, title: '我的草稿', version: 4 },
      boardRevision: '4',
    });
  });
  await editor.save.click();
  await expect(editor.dialog).toBeHidden();
  await expect(page.locator('.board__column-title')).toHaveText([column.title, '我的草稿']);
  await expect(page.locator('.board__column').last().getByText(card.title)).toBeVisible();
});

test('重連後從快照取得漏掉的更新，保留編輯中的草稿', async ({ page, api }) => {
  const board = createBoard('EDITOR', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const { title, socket, header, dialog, save } = await openEditor(page);
  await title.fill('離線草稿');
  board.boardRevision = '2';
  board.columns = [{ ...board.columns[0]!, ...newerResult.column }];
  await socket.close();
  await expect(header).toHaveText('已審核', { timeout: 10000 });
  await expect(title).toHaveValue('離線草稿');
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: '載入最新內容' }).click();
  await expect(title).toHaveValue('已審核');
  await expect(dialog.getByRole('radio', { name: '薄荷綠' })).toBeChecked();
});

test('看板序號跳號時重載快照，重放載入期間的新事件並保留草稿', async ({ page, api }) => {
  const board = createBoard('EDITOR', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  const { title, header, update, save, dialog } = await openEditor(page);
  await title.fill('尚未儲存');
  const pending = Promise.withResolvers<void>();
  await page.route(
    `**/board/${project.id}`,
    async (route) => {
      await pending.promise;
      await route.fulfill(
        reply({
          ...board,
          boardRevision: '2',
          columns: [{ ...board.columns[0]!, ...newerResult.column }],
        }),
      );
    },
    { times: 1 },
  );
  const reload = page.waitForRequest(`**/board/${project.id}`);
  update(newerResult);
  try {
    await reload;
    await expect(title).toHaveValue('尚未儲存');
    update({
      column: { ...newerResult.column, title: '重新確認', version: 4 },
      boardRevision: '3',
    });
    update(editResult);
  } finally {
    pending.resolve();
  }
  await expect(header).toHaveText('重新確認');
  await expect(title).toHaveValue('尚未儲存');
  await expect(save).toBeDisabled();
  await dialog.getByRole('button', { name: '載入最新內容' }).click();
  await expect(title).toHaveValue('重新確認');
});

test('編輯欄位時被移出專案會關閉表單並回到工作區', async ({ page, api }) => {
  api.on('GET', `/board/${project.id}`, () => reply(createBoard('EDITOR')));
  const { title, socket, dialog } = await openEditor(page);
  await title.fill('未完成的修改');
  socket.send(
    '42' + JSON.stringify(['project:memberRemoved', { projectId: project.id, reason: 'removed' }]),
  );
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(dialog).toBeHidden();
});

const confirmCardArchive = async (page: Page) => {
  await page.getByRole('button', { name: card.title, exact: true }).click();
  await page.getByRole('button', { name: '封存卡片' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('之後可從「封存管理」的「卡片」分頁還原');
  await dialog.getByRole('button', { name: '封存', exact: true }).click();
};

test('重複封存卡片時重讀看板，保留其他人在此期間的更新', async ({ page, api }) => {
  const board = createBoard('EDITOR', [card]);
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('PATCH', '/board/archiveCard', () => {
    board.columns = [{ ...column, id: columnId, version: 2 }];
    board.boardRevision = '2';
    return reply({ cardId: card.id, columnId, boardRevision: '2', changed: false });
  });

  await page.goto(`/projects/${project.id}`);
  await confirmCardArchive(page);
  await expect(page.getByText('這張卡片已封存。')).toBeVisible();
  await expect(page.getByText(column.title, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: card.title, exact: true })).toHaveCount(0);
});

test('桌面封存最後一欄，手機分頁先還原整欄，再還原單獨封存的卡片', async ({
  page,
  context,
  api,
}) => {
  const kept = { ...card, id: 'b0000000-0000-4000-8000-000000000010', title: '整理回饋' };
  const board = createBoard('EDITOR', [kept, { ...card, position: 2048 }]);
  const parent = board.columns[0]!;
  const peers = new Set<WebSocketRoute>();
  const broadcast = <K extends keyof BoardEventPayloads>(
    event: K,
    result: Omit<BoardEventPayloads[K], 'projectId'>,
  ) => {
    board.boardRevision = result.boardRevision;
    for (const socket of peers) {
      socket.send('42' + JSON.stringify([event, { projectId: project.id, ...result }]));
    }
    return reply(result);
  };

  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('GET', '/board/archivedColumns', () =>
    reply({
      items: board.columns.length
        ? []
        : [{ ...parent, archivedAt: time, version: 2, activeCardCount: 1 }],
      nextCursor: null,
    }),
  );
  api.on('GET', '/board/archivedCards', () =>
    reply({
      items: parent.cards.some((item) => item.id === card.id)
        ? []
        : [
            {
              id: card.id,
              title: card.title,
              archivedAt: time,
              version: 2,
              column: {
                id: columnId,
                title: parent.title,
                colorKey: parent.colorKey,
                archived: !board.columns.length,
              },
            },
          ],
      nextCursor: null,
    }),
  );
  api.on('PATCH', '/board/archiveCard', (request) => {
    expect(request.postDataJSON()).toEqual({ cardId: card.id, expectedVersion: 1 });
    parent.cards = [kept];
    return broadcast('board:cardArchived', {
      cardId: card.id,
      columnId,
      changed: true,
      boardRevision: '1',
    });
  });
  api.on('PATCH', '/board/archiveColumn', (request) => {
    expect(request.postDataJSON()).toEqual({
      columnId,
      expectedVersion: 1,
      expectedActiveCardIds: [kept.id],
    });
    board.columns = [];
    return broadcast('board:columnArchived', { columnId, changed: true, boardRevision: '2' });
  });
  api.on('PATCH', '/board/restoreColumn', (request) => {
    expect(request.postDataJSON()).toEqual({ columnId, expectedVersion: 2 });
    parent.version = 3;
    board.columns = [parent];
    return broadcast('board:columnRestored', { column: parent, changed: true, boardRevision: '3' });
  });
  api.on('PATCH', '/board/restoreCard', (request) => {
    expect(request.postDataJSON()).toEqual({ cardId: card.id, expectedVersion: 2 });
    const restored = { ...card, version: 3, position: 2048 };
    parent.cards.push(restored);
    return broadcast('board:cardRestored', { card: restored, changed: true, boardRevision: '4' });
  });

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  for (const tab of [page, mobile]) {
    await tab.routeWebSocket('**/socket.io/**', (socket) => joinBoard(socket, peers));
    await tab.goto(`/projects/${project.id}`);
  }
  await expect.poll(() => peers.size).toBe(2);
  await mobile.getByRole('button', { name: '看板選單' }).click();
  await mobile.getByRole('menuitem', { name: '封存管理' }).click();
  const sheet = mobile.getByRole('dialog', { name: '封存管理' });
  await expect(sheet.getByText('目前沒有封存的欄位。')).toBeVisible();

  await confirmCardArchive(page);
  const titles = page.locator('.board__card-button');
  await expect(titles).toHaveCount(1);
  await page.getByRole('button', { name: '欄位「準備開始」選單' }).click();
  await page.getByRole('menuitem', { name: '封存欄位' }).click();
  await page
    .getByRole('dialog', { name: '封存這個欄位？' })
    .getByRole('button', { name: '封存欄位', exact: true })
    .click();
  await expect(page.getByText('目前沒有可顯示的欄位。')).toBeVisible();
  await expect(sheet.getByText('1 張卡片')).toBeVisible();
  const cards = sheet.getByRole('tab', { name: '卡片' });
  const restore = sheet.getByRole('button', { name: `還原卡片「${card.title}」` });
  await cards.click();
  await expect(restore).toBeDisabled();
  await sheet.getByRole('tab', { name: '欄位' }).click();
  await sheet.getByRole('button', { name: '還原欄位「準備開始」' }).click();
  await expect(titles).toContainText([kept.title]);
  await expect(titles).toHaveCount(1);
  await cards.click();
  await restore.click();
  await expect(sheet.getByText('目前沒有單獨封存的卡片。')).toBeVisible();
  await expect(titles).toHaveCount(2);
  await expect(titles).toContainText([kept.title, card.title]);
  await sheet.getByRole('button', { name: '關閉封存管理' }).click();
  await expect(mobile.locator('.board__card-button')).toHaveCount(2);
});

test('重連後更新已開啟的封存清單，降為檢視者時關閉並移除入口', async ({ page, api }) => {
  const board = createBoard('EDITOR');
  const peers = new Set<WebSocketRoute>();
  api.on('GET', `/board/${project.id}`, () => reply(board));
  api.on('GET', '/board/archivedColumns', () =>
    reply({
      items: board.columns.length
        ? []
        : [
            {
              id: columnId,
              title: '準備開始',
              colorKey: 'coral',
              version: 2,
              activeCardCount: 0,
              archivedAt: time,
            },
          ],
      nextCursor: null,
    }),
  );
  await page.routeWebSocket('**/socket.io/**', (socket) => joinBoard(socket, peers));
  await page.goto(`/projects/${project.id}`);
  await expect.poll(() => peers.size).toBe(1);
  const open = page.getByRole('button', { name: '封存管理', exact: true });
  await open.click();
  const sheet = page.getByRole('dialog', { name: '封存管理' });
  await expect(sheet.getByText('目前沒有封存的欄位。')).toBeVisible();

  await [...peers][0]!.close();
  board.columns = [];
  board.boardRevision = '1';
  await expect.poll(() => peers.size).toBe(2);
  await expect(sheet.getByRole('button', { name: '還原欄位「準備開始」' })).toBeEnabled();

  board.currentUserRole = 'VIEWER';
  [...peers][1]!.send(
    '42' + JSON.stringify(['project:roleChanged', { projectId: project.id, role: 'VIEWER' }]),
  );
  await expect(sheet).toBeHidden();
  await expect(page.getByText('目前沒有可顯示的欄位。')).toBeVisible();
  await expect(open).toHaveCount(0);
});
