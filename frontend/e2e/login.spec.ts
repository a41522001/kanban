import { ApiCode } from '@kanban/contracts/api';
import { expect, reply, test, user } from './fixtures';

test('訪客開啟工作區，登入並確認後能看到專案', async ({ page, api }) => {
  let signedIn = false;
  const credentials = { email: user.email, password: 'Example123!' };
  api.on('GET', '/user/userInfo', () =>
    signedIn
      ? reply(user)
      : reply(null, {
          status: 401,
          code: ApiCode.Unauthenticated,
          message: '尚未登入',
        }),
  );
  api.on('POST', '/auth/login', (request) => {
    expect(request.postDataJSON()).toEqual(credentials);
    signedIn = true;
    return reply(null);
  });

  await page.goto('/workspace');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel(/電子郵件/).fill(credentials.email);
  await page.getByLabel(/^密碼/).fill(credentials.password);
  await page.getByRole('button', { name: '登入 Flowboard' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '確認' }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByRole('button', { name: '進入 Board' })).toBeVisible();
});

test('密碼錯誤時顯示 API 錯誤，確認後仍可重新登入', async ({ page, api }) => {
  api.on('POST', '/auth/login', () =>
    reply(null, {
      status: 401,
      code: ApiCode.InvalidCredentials,
      message: '帳號或密碼錯誤',
    }),
  );

  await page.goto('/login');
  await page.getByLabel(/電子郵件/).fill(user.email);
  await page.getByLabel(/^密碼/).fill('WrongPassword1!');
  const submit = page.getByRole('button', { name: '登入 Flowboard' });
  await submit.click();
  const alert = page.getByRole('alertdialog');
  await expect(alert).toContainText('帳號或密碼錯誤');
  await alert.getByRole('button', { name: '確認' }).click();
  await expect(alert).toBeHidden();
  await expect(page).toHaveURL(/\/login$/);
  await expect(submit).toBeEnabled();
});
