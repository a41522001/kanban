import { editor, expect, owner, project, reply, test } from './fixtures';

test('專案擁有者修改角色，重新開啟成員管理仍顯示新角色', async ({ page, api }) => {
  const member = { ...editor };
  api.on('GET', `/project/${project.id}/members`, () => reply([owner, member]));
  api.on('PATCH', '/project/updateMemberRole', (request) => {
    expect(request.postDataJSON()).toEqual({
      projectId: project.id,
      memberId: editor.memberId,
      role: 'VIEWER',
    });
    member.role = 'VIEWER';
    return reply({ memberId: member.memberId, role: member.role });
  });

  await page.goto('/workspace');
  const manage = page.getByRole('button', { name: '管理成員', exact: true });
  await manage.click();
  const dialog = page.getByRole('dialog', { name: '管理專案成員' });
  const role = dialog.getByRole('combobox', { name: `調整「${editor.displayName}」的專案角色` });
  await expect(role).toHaveValue('EDITOR');
  await role.selectOption('VIEWER');
  await expect(page.getByText('已更新成員角色', { exact: true })).toBeVisible();
  await page.reload();
  await manage.click();
  await expect(role).toHaveValue('VIEWER');
});

test('移除專案成員可取消，確認後只移除指定成員', async ({ page, api }) => {
  let members = [owner, editor];
  let removals = 0;
  api.on('GET', `/project/${project.id}/members`, () => reply(members));
  api.on('POST', '/project/removeMember', (request) => {
    expect(request.postDataJSON()).toEqual({ projectId: project.id, memberId: editor.memberId });
    removals++;
    members = [owner];
    return reply(null);
  });

  await page.goto('/workspace');
  await page.getByRole('button', { name: '管理成員', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '管理專案成員' });
  const remove = dialog.getByRole('button', { name: `移除成員「${editor.displayName}」` });
  const confirm = page.getByRole('alertdialog', { name: '確定要移除成員？' });
  await remove.click();
  await confirm.getByRole('button', { name: '取消', exact: true }).click();
  await expect(confirm).toBeHidden();
  await expect(remove).toBeVisible();
  expect(removals).toBe(0);

  await remove.click();
  await confirm.getByRole('button', { name: '移除', exact: true }).click();
  await expect(remove).toBeHidden();
  await expect(dialog.getByText(owner.displayName, { exact: true })).toBeVisible();
  expect(removals).toBe(1);
});
