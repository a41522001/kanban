import { execFileSync } from 'node:child_process';
import { expect, test as base, type Page } from '@playwright/test';
import { ApiCode } from '@kanban/contracts/api';

const api = 'http://127.0.0.1:41840/v1/api';
interface Board {
  projectId: string;
  memberId: string;
  columnId: string;
  owner: string;
  editor: string;
  password: string;
}

async function openBoard(page: Page, board: Board, email: string) {
  const login = await page.request.post(api + '/auth/login', {
    data: { email, password: board.password },
  });
  await expect(login).toBeOK();
  // Observe the real Socket.IO subscription before the other user starts writing.
  const joined = page
    .waitForEvent('websocket', (socket) => socket.url().includes('/socket.io/'))
    .then((socket) =>
      socket.waitForEvent(
        'framesent',
        (frame) =>
          String(frame.payload).includes('project:into') &&
          String(frame.payload).includes(board.projectId),
      ),
    );
  await Promise.all([joined, page.goto('/projects/' + board.projectId)]);
  await expect(page.getByRole('button', { name: '欄位「待辦」選單' })).toBeVisible();
}

const test = base.extend<{ board: Board; editor: Page }>({
  board: async ({ page }, use) => {
    const board: Board = JSON.parse(
      execFileSync(process.execPath, ['../backend/test/seedBoard.mjs'], { encoding: 'utf8' }),
    );
    await openBoard(page, board, board.owner);
    await use(board);
  },
  editor: async ({ browser, board }, use) => {
    const editor = await browser.newPage();
    try {
      await openBoard(editor, board, board.editor);
      await use(editor);
    } finally {
      await editor.close();
    }
  },
});

async function columnAction(page: Page, name: '編輯欄位' | '封存欄位') {
  await page.getByRole('button', { name: '欄位「待辦」選單' }).click();
  await page.getByRole('menuitem', { name }).click();
  return page.getByRole('dialog');
}

async function capture(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  });
}

test('F：另一位成員儲存後保留草稿，載入最新內容才替換名稱與顏色', async ({ page, editor }) => {
  const draft = await columnAction(page, '編輯欄位');
  const title = draft.getByRole('textbox');
  const save = draft.getByRole('button', { name: '儲存變更' });
  await title.fill('我的草稿');
  await expect(save).toBeEnabled();
  const form = await columnAction(editor, '編輯欄位');
  await form.getByRole('textbox').fill('待確認');
  await form.getByRole('radio', { name: '琥珀黃' }).click();
  await capture(editor, '編輯欄位');
  await form.getByRole('button', { name: '儲存變更' }).click();
  await expect(form).toBeHidden();
  await expect(draft.getByRole('alert')).toContainText('取代目前的輸入');
  await expect(title).toHaveValue('我的草稿');
  await expect(save).toBeDisabled();
  await capture(page, '草稿衝突');
  await draft.getByRole('button', { name: '載入最新內容' }).click();
  await expect(title).toHaveValue('待確認');
  await expect(draft.getByRole('radio', { name: '琥珀黃' })).toBeChecked();
  await title.fill('已確認');
  await save.click();
  await expect(editor.getByRole('button', { name: '欄位「已確認」選單' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: '欄位「已確認」選單' })).toBeVisible();
  await expect(page.locator('.board__card-button')).toHaveText(['確認首頁文案', '整理回饋']);
});

test('G：確認封存期間新增卡片，舊快照收到 409，重新確認包含新卡片', async ({ page, editor }) => {
  const dialog = await columnAction(page, '封存欄位');
  await expect(dialog).toContainText('2 張卡片');
  await editor.getByRole('button', { name: '新增卡片' }).click();
  const add = editor.getByRole('dialog', { name: '新增卡片' });
  await add.getByLabel(/卡片標題/).fill('新需求');
  await add.getByRole('button', { name: '建立', exact: true }).click();
  await expect(editor.getByRole('button', { name: '新需求', exact: true })).toBeVisible();
  await expect(page.locator('.board__card-button')).toHaveCount(3);
  await expect(dialog).toContainText('2 張卡片');
  const result = page.waitForResponse(
    (r) => r.url().endsWith('/board/archiveColumn') && r.request().method() === 'PATCH',
  );
  await dialog.getByRole('button', { name: '封存欄位', exact: true }).click();
  const response = await result;
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({ code: ApiCode.ColumnCardsConflict });
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: '新需求', exact: true })).toBeVisible();
  await expect(await columnAction(page, '封存欄位')).toContainText('3 張卡片');
});

test('H/I：桌面封存最後一欄，手機先還原欄位再還原單張卡片至最下方', async ({ page, editor }) => {
  await editor.setViewportSize({ width: 390, height: 844 });
  await editor.getByRole('button', { name: '看板選單' }).click();
  await editor.getByRole('menuitem', { name: '封存管理' }).click();
  const sheet = editor.getByRole('dialog', { name: '封存管理' });
  await expect(sheet.getByText('目前沒有封存的欄位。')).toBeVisible();
  await page.getByRole('button', { name: '確認首頁文案', exact: true }).click();
  await page.getByRole('button', { name: '封存卡片' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '封存', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '卡片詳情' })).toBeHidden();
  const cards = page.locator('.board__card-button');
  await expect(cards).toHaveText(['整理回饋']);
  const dialog = await columnAction(page, '封存欄位');
  await expect(dialog).toContainText('1 張卡片');
  await capture(page, '確認封存');
  await dialog.getByRole('button', { name: '封存欄位', exact: true }).click();
  await expect(page.getByText('目前沒有可顯示的欄位。')).toBeVisible();
  await expect(sheet.getByText('1 張卡片')).toBeVisible();
  await capture(editor, '封存欄位');
  const cardTab = sheet.getByRole('tab', { name: '卡片' });
  await cardTab.click();
  const restore = sheet.getByRole('button', { name: '還原卡片「確認首頁文案」' });
  await expect(restore).toBeDisabled();
  await capture(editor, '必須先還原欄位');
  await sheet.getByRole('tab', { name: '欄位' }).click();
  await sheet.getByRole('button', { name: '還原欄位「待辦」' }).click();
  await expect(cards).toHaveText(['整理回饋']);
  await cardTab.click();
  await expect(restore).toBeEnabled();
  await capture(editor, '可以還原卡片');
  await restore.click();
  await expect(sheet.getByText('目前沒有單獨封存的卡片。')).toBeVisible();
  const restored = ['整理回饋', '確認首頁文案'];
  await expect(cards).toHaveText(restored);
  await page.reload();
  await expect(cards).toHaveText(restored);
  await capture(page, '重新整理後的順序');
});

test('I：兩人封存同一張卡片只增加一次 revision，兩邊看板同步', async ({ page, editor }) => {
  await page.getByRole('button', { name: '確認首頁文案', exact: true }).click();
  await page.getByRole('button', { name: '封存卡片' }).click();
  // 只控制送出順序。兩筆 PATCH 都由真實後端處理，瀏覽器收到原始回應。
  let first: unknown;
  await page.route('**/board/archiveCard', async (route) => {
    const request = route.request();
    if (request.method() === 'PATCH') {
      const response = await editor.request.patch(request.url(), { data: request.postDataJSON() });
      first = await response.json();
    }
    await route.continue();
  });
  const duplicate = page.waitForResponse(
    (r) => r.url().endsWith('/board/archiveCard') && r.request().method() === 'PATCH',
  );
  await page.getByRole('alertdialog').getByRole('button', { name: '封存', exact: true }).click();
  const result = await duplicate;
  expect(result.status()).toBe(200);
  expect(first).toMatchObject({ data: { changed: true, boardRevision: '1' } });
  expect(await result.json()).toMatchObject({ data: { changed: false, boardRevision: '1' } });
  await expect(page.locator('.board__card-button')).toHaveText(['整理回饋']);
  await expect(editor.locator('.board__card-button')).toHaveText(['整理回饋']);
});

test('I：編輯者降權後關閉表單、拒絕寫入，移出專案後返回工作區', async ({ page, editor, board }) => {
  const dialog = await columnAction(editor, '編輯欄位');
  await dialog.getByRole('textbox').fill('未完成的修改');
  const member = { projectId: board.projectId, memberId: board.memberId };
  await expect(
    await page.request.patch(api + '/project/updateMemberRole', {
      data: { ...member, role: 'VIEWER' },
    }),
  ).toBeOK();
  await expect(dialog).toBeHidden();
  await expect(editor.getByRole('button', { name: '欄位「待辦」選單' })).toHaveCount(0);
  await expect(editor.getByRole('button', { name: '封存管理' })).toHaveCount(0);
  const denied = await editor.request.patch(api + '/board/updateColumn', {
    data: { columnId: board.columnId, title: '不可修改', colorKey: 'amber', expectedVersion: 1 },
  });
  expect(denied.status()).toBe(404);
  await expect(await page.request.post(api + '/project/removeMember', { data: member })).toBeOK();
  await expect(editor).toHaveURL(/\/workspace$/);
});
