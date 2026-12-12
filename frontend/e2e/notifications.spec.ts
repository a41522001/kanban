import type { PublicNotification } from '@kanban/contracts/notification';
import { expect, project, reply, test, time, workspace } from './fixtures';

test('單筆標記後只減少一則未讀，全部設為已讀後徽章消失', async ({ page, api }) => {
  const first: PublicNotification = {
    id: 'b0000000-0000-4000-8000-000000000009',
    type: 'PROJECT_MEMBER_ADDED',
    resourceType: 'PROJECT',
    resourceId: project.id,
    createdAt: time,
    expiresAt: null,
    readAt: null,
  };
  const second: PublicNotification = {
    ...first,
    id: 'b0000000-0000-4000-8000-000000000010',
    type: 'WORKSPACE_MEMBER_JOINED',
    resourceType: 'WORKSPACE',
    resourceId: workspace.id,
  };
  const items = [first, second];
  const unreadCount = () => items.filter((item) => item.readAt === null).length;
  api.on('GET', '/notifications', () => reply({ items, nextCursor: null }));
  api.on('GET', '/notifications/unreadCount', () => reply({ count: unreadCount() }));
  api.on('PATCH', '/notifications/read', (request) => {
    expect(request.postDataJSON()).toEqual({ notificationId: first.id });
    first.readAt = time;
    return reply(null);
  });
  api.on('PATCH', '/notifications/readAll', () => {
    const count = unreadCount();
    items.forEach((item) => {
      item.readAt = time;
    });
    return reply(count);
  });

  await page.goto('/workspace');
  const bell = page.getByRole('button', { name: '開啟通知選單' });
  await expect(bell).toHaveText('2');
  await bell.click();
  const single = page.getByRole('button', { name: '標記為已讀', exact: true });
  await expect(single).toHaveCount(2);
  await page
    .getByRole('article')
    .filter({ has: page.getByRole('button', { name: '開啟新增專案成員通知詳細資訊' }) })
    .getByRole('button', { name: '標記為已讀' })
    .click();
  await expect(page.getByText('1 則未讀', { exact: true })).toBeVisible();
  await expect(single).toHaveCount(1);
  await page.getByRole('button', { name: '全部設為已讀' }).click();
  await expect(page.getByText('0 則未讀', { exact: true })).toBeVisible();
  await expect(single).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(bell).toHaveText('');
  await page.reload();
  await bell.click();
  await expect(page.getByRole('listitem').filter({ has: page.getByRole('article') })).toHaveCount(
    2,
  );
  await expect(single).toHaveCount(0);
});
