import { test as base, expect, type Request } from '@playwright/test';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { BoardSnapshot } from '@kanban/contracts/board';
import type { ProjectListItemDto, ProjectMemberDto } from '@kanban/contracts/project';
import type { WorkspaceListItemDto } from '@kanban/contracts/workspaces';

export { expect };
export const time = '2026-01-01T00:00:00.000Z';
export const workspace: WorkspaceListItemDto = {
  id: 'b0000000-0000-4000-8000-000000000001',
  name: '產品工作區',
  currentUserRole: 'OWNER',
  createdAt: time,
  updatedAt: time,
};
export const project: ProjectListItemDto = {
  id: 'b0000000-0000-4000-8000-000000000002',
  workspaceId: workspace.id,
  name: '網站改版',
  currentUserRole: 'OWNER',
  description: null,
  status: 'ACTIVE',
  pinnedAt: null,
  createdAt: time,
  updatedAt: time,
};
export const owner: ProjectMemberDto = {
  memberId: 'b0000000-0000-4000-8000-000000000003',
  displayName: '小林',
  role: 'OWNER',
  avatarUrl: null,
  isCurrentUser: true,
};
export const editor: ProjectMemberDto = {
  memberId: 'b0000000-0000-4000-8000-000000000004',
  displayName: '小陳',
  role: 'EDITOR',
  avatarUrl: null,
  isCurrentUser: false,
};
export const user = { email: 'owner@example.test', displayName: owner.displayName, avatar: null };

export const columnId = 'b0000000-0000-4000-8000-000000000005';
export function createBoard(
  currentUserRole: BoardSnapshot['currentUserRole'] = 'OWNER',
  cards: BoardSnapshot['columns'][number]['cards'] = [],
): BoardSnapshot {
  return {
    boardRevision: '0',
    currentUserRole,
    categories: [],
    columns: [
      {
        id: columnId,
        title: '準備開始',
        colorKey: 'coral',
        position: 1024,
        version: 1,
        cards,
      },
    ],
  };
}

export function reply(
  data: unknown,
  options = { status: 200, code: ApiCode.Success, message: '成功' },
) {
  const json: ApiResponse<unknown> = {
    data,
    code: options.code,
    message: options.message,
    time,
    error: null,
  };
  return { status: options.status, json };
}

type Handler = (request: Request) => ReturnType<typeof reply>;
type MockApi = { on: (method: string, path: string, handler: Handler) => void };

export const test = base.extend<{ api: MockApi }>({
  api: async ({ context }, use) => {
    const handlers = new Map<string, Handler>();
    const on: MockApi['on'] = (method, path, handler) => {
      handlers.set(`${method} ${path}`, handler);
    };
    on('GET', '/user/userInfo', () => reply(user));
    on('GET', '/workspaces', () => reply([workspace]));
    on('GET', `/workspaces/${workspace.id}/members`, () => reply([owner, editor]));
    on('GET', `/project/${workspace.id}`, () => reply([project]));
    on('GET', `/project/${project.id}/members`, () => reply([owner, editor]));
    on('GET', `/project/${project.id}/memberCandidates`, () => reply([]));
    on('GET', `/board/${project.id}`, () => reply(createBoard()));
    on('GET', '/notifications', () => reply({ items: [], nextCursor: null }));
    on('GET', '/notifications/unreadCount', () => reply({ count: 0 }));

    const unexpected: string[] = [];
    await context.route('**/v1/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.slice('/v1/api'.length);
      const key = `${request.method()} ${path}`;
      const handler = handlers.get(key);
      if (!handler) {
        unexpected.push(key);
        await route.abort();
        return;
      }
      await route.fulfill(handler(request));
    });
    await context.routeWebSocket('**/socket.io/**', (socket) => socket.close());
    await use({ on });
    expect(unexpected, '前端送出了未設定的 mock API 請求').toEqual([]);
  },
});
