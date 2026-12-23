import { ApiCode } from '@kanban/contracts/api';
import { expect, project, reply, test, workspace } from './fixtures';

test('贊助未開放時停用按鈕，直接開啟付款頁會返回工作區', async ({ page, api }) => {
  api.on('GET', '/workspaces', () => reply([]));
  await page.goto('/donate');
  await expect(page).toHaveURL('/workspace');
  await expect(page.getByRole('button', { name: '支持 Flowboard' })).toBeDisabled();
  await expect(page.getByRole('link', { name: '支持 Flowboard' })).toHaveCount(0);
});

test('贊助未開放時訪客直接開啟付款頁會前往登入', async ({ page, api }) => {
  api.on('GET', '/user/userInfo', () =>
    reply(null, { status: 401, code: ApiCode.Unauthenticated, message: '尚未登入' }),
  );
  await page.goto('/donate');
  await expect(page).toHaveURL('/login');
});

test('切換工作區後能進入對應專案，點 Logo 返回工作區', async ({ page, api }) => {
  const otherWorkspace = {
    ...workspace,
    id: 'b0000000-0000-4000-8000-000000000006',
    name: '設計工作區',
  };
  const otherProject = {
    ...project,
    id: 'b0000000-0000-4000-8000-000000000007',
    workspaceId: otherWorkspace.id,
    name: '設計規範',
  };
  api.on('GET', '/workspaces', () => reply([workspace, otherWorkspace]));
  api.on('GET', `/workspaces/${otherWorkspace.id}/members`, () => reply([]));
  api.on('GET', `/project/${otherWorkspace.id}`, () => reply([otherProject]));
  api.on('GET', `/project/${otherProject.id}/members`, () => reply([]));
  api.on('GET', `/board/${otherProject.id}`, () =>
    reply({
      boardRevision: '0',
      currentUserRole: 'OWNER',
      categories: [],
      columns: [],
    }),
  );

  await page.goto('/workspace');
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(otherWorkspace.name) }).click();
  await expect(page.getByRole('heading', { name: otherProject.name, exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '進入 Board' }).click();
  await expect(page).toHaveURL(`/projects/${otherProject.id}?workspaceId=${otherWorkspace.id}`);
  await expect(page.getByText('目前沒有可顯示的欄位。')).toBeVisible();
  await page.getByRole('link', { name: 'Flowboard' }).click();
  await expect(page).toHaveURL('/workspace');
  await expect(page.getByRole('button', { name: '進入 Board' })).toBeVisible();
});
