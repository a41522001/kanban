import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type {
  ArchiveCardResult,
  ArchivedCardItem,
  ArchivedColumnItem,
  BoardArchivePage,
  RestoreCardResult,
  RestoreColumnResult,
} from '@kanban/contracts/board';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import type { Prisma } from '../src/generated/prisma/client';
import { SocketService } from '../src/modules/socket/socket.service';

describe('BoardColumn (e2e)', () => {
  jest.setTimeout(30000);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let emitToProject: jest.SpiedFunction<SocketService['emitToProject']>;
  const path = '/v1/api/board/updateColumn';

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('v1/api');
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
  });

  // 這裡檢查 HTTP 交易是否觸發廣播，實際 room 收件範圍由 socket.e2e.spec.ts 驗證。
  beforeEach(() => {
    emitToProject = jest.spyOn(app.get(SocketService), 'emitToProject');
  });

  afterEach(() => {
    emitToProject.mockRestore();
  });

  afterAll(async () => {
    await app?.close();
  });

  const signIn = async () => {
    const password = 'test-password';
    const user = await prisma.user.create({
      data: {
        email: `column-${randomUUID()}@example.com`,
        displayName: '欄位編輯者',
        emailVerifiedAt: new Date(),
        authProvider: 'LOCAL',
        passwordHash: await bcrypt.hash(password, 4),
      },
    });
    const agent = request.agent(app.getHttpServer());
    await agent
      .post('/v1/api/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    return { id: user.id, agent };
  };

  const createBoard = async () => {
    const [owner, editor] = await Promise.all([signIn(), signIn()]);
    const workspace = await prisma.workspace.create({
      data: {
        name: '測試工作區',
        createdById: owner.id,
        members: {
          create: [
            { userId: owner.id, role: 'OWNER' },
            { userId: editor.id, role: 'MEMBER' },
          ],
        },
      },
    });
    const columnId = randomUUID();
    const project = await prisma.project.create({
      data: {
        name: '測試看板',
        workspaceId: workspace.id,
        createdById: owner.id,
        members: {
          create: [
            { userId: owner.id, role: 'OWNER' },
            { userId: editor.id, role: 'EDITOR' },
          ],
        },
        boardColumns: {
          create: {
            id: columnId,
            title: '待辦',
            colorKey: 'coral',
            position: 1024,
          },
        },
      },
    });
    return {
      owner,
      editor,
      workspaceId: workspace.id,
      projectId: project.id,
      columnId,
      memberWhere: {
        projectId_userId: { projectId: project.id, userId: editor.id },
      },
    };
  };

  const readColumn = (id: string) =>
    prisma.boardColumn.findUniqueOrThrow({
      where: { id },
      include: {
        project: { select: { boardRevision: true } },
        cards: { orderBy: { id: 'asc' } },
      },
    });

  const waitForBlockedWriter = async (tx: Prisma.TransactionClient) => {
    // 確認另一條連線正在等本交易釋放鎖，避免靠固定延遲猜測請求進度。
    const deadline = Date.now() + 3000;
    while (true) {
      const waiting = await tx.$queryRaw<{ pid: number }[]>`
          SELECT pid FROM pg_locks
          WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
        `;
      if (waiting.length) break;
      if (Date.now() >= deadline) throw new Error('欄位操作沒有等待專案鎖');
      await delay(20);
    }
  };

  const draft = { title: '開發中', colorKey: 'mint', expectedVersion: 1 };

  it('沒有 Session 時回 401，不修改欄位', async () => {
    // Arrange
    const { columnId } = await createBoard();
    const before = await readColumn(columnId);

    // Act
    const response = await request(app.getHttpServer())
      .patch(path)
      .send({ columnId, ...draft });

    // Assert
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: ApiCode.Unauthenticated });
    expect(await readColumn(columnId)).toEqual(before);
    expect(emitToProject).not.toHaveBeenCalled();
  });

  it.each([
    { title: '  ' },
    { colorKey: 'red' },
    { position: 2048 },
    { expectedVersion: '1' },
  ])('不合法的編輯內容 %j 回 400，不寫入或廣播', async (invalid) => {
    // Arrange
    const { editor, columnId } = await createBoard();
    const before = await readColumn(columnId);

    // Act
    const response = await editor.agent
      .patch(path)
      .send({ columnId, ...draft, ...invalid });

    // Assert
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: ApiCode.ValidationError });
    expect(await readColumn(columnId)).toEqual(before);
    expect(emitToProject).not.toHaveBeenCalled();
  });

  it('OWNER 和 EDITOR 同時編輯同一版本，只儲存一筆且只增加一次 revision', async () => {
    // Arrange
    const { owner, editor, columnId, projectId } = await createBoard();
    const drafts = [
      { title: '開發中', colorKey: 'mint' },
      { title: '待驗收', colorKey: 'amber' },
    ];

    // Act
    const responses = await Promise.all(
      [owner, editor].map(({ agent }, i) =>
        agent.patch(path).send({ columnId, expectedVersion: 1, ...drafts[i] }),
      ),
    );

    // Assert
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = responses.findIndex(({ status }) => status === 200);
    const column = { id: columnId, ...drafts[winner], version: 2 };
    expect(responses[winner].body).toHaveProperty('data', {
      column,
      boardRevision: '1',
    });
    expect(responses.find(({ status }) => status === 409)?.body).toMatchObject({
      code: ApiCode.ColumnVersionConflict,
    });
    expect(emitToProject).toHaveBeenCalledTimes(1);
    expect(emitToProject).toHaveBeenCalledWith('board:columnUpdated', {
      projectId,
      column,
      boardRevision: '1',
    });
    const saved = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { boardRevision: true, boardColumns: true },
    });
    expect(saved).toMatchObject({
      boardRevision: 1n,
      boardColumns: [{ ...column, position: 1024 }],
    });
  });

  it('OWNER 移動欄位後，EDITOR 仍能用原版本改成同名欄位，位置和卡片不變', async () => {
    // Arrange
    const { owner, editor, columnId, projectId } = await createBoard();
    const after = await prisma.boardColumn.create({
      data: { projectId, title: '待驗收', colorKey: 'amber', position: 2048 },
    });
    await prisma.card.create({
      data: {
        columnId,
        title: '保留的卡片',
        createdById: owner.id,
        position: 1024,
      },
    });
    await owner.agent
      .patch('/v1/api/board/moveColumn')
      .send({ columnId, afterColumnId: after.id })
      .expect(200);
    const moved = await readColumn(columnId);
    expect(moved.position).toBeGreaterThan(after.position);
    expect(moved.version).toBe(1);

    // Act
    const response = await editor.agent.patch(path).send({
      columnId,
      title: '  待驗收  ',
      colorKey: 'coral',
      expectedVersion: 1,
    });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('data', {
      column: {
        id: columnId,
        title: after.title,
        colorKey: 'coral',
        version: 2,
      },
      boardRevision: '2',
    });
    const saved = await readColumn(columnId);
    expect(saved.position).toBe(moved.position);
    expect(saved.cards).toEqual(moved.cards);
    const snapshot = await owner.agent
      .get(`/v1/api/board/${projectId}`)
      .expect(200);
    expect(snapshot.body).toMatchObject({
      data: {
        boardRevision: '2',
        columns: [
          { id: after.id, version: 1 },
          { id: columnId, title: after.title, version: 2 },
        ],
      },
    });
  });

  it('OWNER 只改色票也會更新版本，超過 JS 安全整數的 revision 仍完整回傳', async () => {
    // Arrange
    const { owner, projectId, columnId } = await createBoard();
    const revision = 9007199254740992n;
    await prisma.project.update({
      where: { id: projectId },
      data: { boardRevision: revision },
    });

    // Act
    const response = await owner.agent.patch(path).send({
      columnId,
      title: '待辦',
      colorKey: 'violet',
      expectedVersion: 1,
    });

    // Assert
    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('data', {
      column: { id: columnId, title: '待辦', colorKey: 'violet', version: 2 },
      boardRevision: '9007199254740993',
    });
    expect(await readColumn(columnId)).toMatchObject({
      colorKey: 'violet',
      version: 2,
      project: { boardRevision: revision + 1n },
    });
  });

  it.each([
    ['目前版本', 2, 200, ApiCode.Success],
    ['過期版本', 1, 409, ApiCode.ColumnVersionConflict],
  ] as const)(
    '相同內容以%s（v%i）送出回 %i，資料不變',
    async (_, expectedVersion, status, code) => {
      // Arrange
      const { editor, columnId } = await createBoard();
      await editor.agent
        .patch(path)
        .send({ columnId, ...draft })
        .expect(200);
      emitToProject.mockClear();
      const before = await readColumn(columnId);

      // Act
      const response = await editor.agent.patch(path).send({
        columnId,
        ...draft,
        title: '  開發中  ',
        expectedVersion,
      });

      // Assert
      expect(response.status).toBe(status);
      expect(response.body).toMatchObject({ code });
      if (status === 200) {
        expect(response.body).toHaveProperty('data', {
          column: {
            id: columnId,
            title: draft.title,
            colorKey: draft.colorKey,
            version: 2,
          },
          boardRevision: '1',
        });
      }
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    },
  );

  it('EDITOR 等待專案鎖期間被降為 VIEWER，取得鎖後回 404', async () => {
    // Arrange
    const { editor, projectId, columnId, memberWhere } = await createBoard();
    const before = await readColumn(columnId);

    // Act
    const { pending } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
      const pending = editor.agent
        .patch(path)
        .send({ columnId, ...draft })
        .then((res) => res);

      await waitForBlockedWriter(tx);
      await tx.projectMember.update({
        where: memberWhere,
        data: { role: 'VIEWER' },
      });
      return { pending };
    });
    const response = await pending;

    // Assert
    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ code: ApiCode.ResourceNotFound });
    expect(await readColumn(columnId)).toEqual(before);
    expect(emitToProject).not.toHaveBeenCalled();
  });

  it('欄位已寫入後若看板序號遞增失敗，整筆交易回滾', async () => {
    // Arrange
    const { owner, projectId, columnId } = await createBoard();
    // 讓 PostgreSQL 在第二次寫入時拒絕 bigint 溢位。
    await prisma.project.update({
      where: { id: projectId },
      data: { boardRevision: 9223372036854775807n },
    });
    const before = await readColumn(columnId);

    // Act
    const response = await owner.agent.patch(path).send({ columnId, ...draft });

    // Assert
    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({ code: ApiCode.InternalError });
    expect(await readColumn(columnId)).toEqual(before);
    expect(emitToProject).not.toHaveBeenCalled();
  });

  const unavailable = [
    'VIEWER',
    '已移出專案',
    '專案封存',
    '工作區封存',
    '欄位不存在',
  ] as const;
  const prepareUnavailableColumn = async (
    scenario: (typeof unavailable)[number] | '欄位封存',
  ) => {
    const { editor, columnId, projectId, workspaceId, memberWhere } =
      await createBoard();
    const data = { archivedAt: new Date() };
    switch (scenario) {
      case 'VIEWER':
        await prisma.projectMember.update({
          where: memberWhere,
          data: { role: 'VIEWER' },
        });
        break;
      case '已移出專案':
        await prisma.projectMember.delete({ where: memberWhere });
        break;
      case '欄位封存':
        await prisma.boardColumn.update({ where: { id: columnId }, data });
        break;
      case '專案封存':
        await prisma.project.update({ where: { id: projectId }, data });
        break;
      case '工作區封存':
        await prisma.workspace.update({ where: { id: workspaceId }, data });
        break;
    }
    const targetId = scenario === '欄位不存在' ? randomUUID() : columnId;
    return { editor, columnId, targetId };
  };

  it.each([...unavailable, '欄位封存'] as const)(
    '%s 時回 404，不寫入也不透露版本',
    async (scenario) => {
      // Arrange
      const { editor, columnId, targetId } =
        await prepareUnavailableColumn(scenario);
      const before = await readColumn(columnId);

      // Act
      const response = await editor.agent.patch(path).send({
        columnId: targetId,
        ...draft,
        expectedVersion: 99,
      });

      // Assert
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        code: ApiCode.ResourceNotFound,
        data: null,
      });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    },
  );

  describe('既有寫入等待專案鎖', () => {
    const prepareWrite = async () => {
      const board = await createBoard();
      const { projectId, columnId, owner, editor } = board;
      const target = await prisma.boardColumn.create({
        data: { projectId, title: '進行中', colorKey: 'mint', position: 2048 },
      });
      const { id: cardId } = await prisma.card.create({
        data: {
          columnId,
          title: '原卡片',
          createdById: owner.id,
          position: 1024,
        },
      });
      const api = '/v1/api/board/';
      const writes = {
        addCard: () =>
          editor.agent
            .post(api + 'addCard')
            .send({ columnId, title: '新卡片' }),
        updateCard: () =>
          editor.agent
            .patch(api + 'updateCard')
            .send({ cardId, title: '已更新', expectedVersion: 1 }),
        archiveCard: () =>
          editor.agent
            .patch(api + 'archiveCard')
            .send({ cardId, expectedVersion: 1 }),
        moveCard: () =>
          editor.agent
            .patch(api + 'moveCard')
            .send({ cardId, toColumnId: target.id, afterCardId: null }),
        moveColumn: () =>
          editor.agent
            .patch(api + 'moveColumn')
            .send({ columnId, afterColumnId: target.id }),
        addColumn: () =>
          editor.agent
            .post(api + 'addColumn')
            .send({ projectId, title: '新欄位', colorKey: 'mint' }),
        addCategory: () =>
          editor.agent
            .post(api + 'addCategory')
            .send({ projectId, name: 'Backend', colorKey: 'mint' }),
      };
      return { ...board, cardId, targetId: target.id, writes };
    };

    const readBoard = (db: Prisma.TransactionClient, projectId: string) =>
      db.project.findUniqueOrThrow({
        where: { id: projectId },
        select: {
          boardRevision: true,
          boardColumns: { orderBy: { id: 'asc' }, include: { cards: true } },
          cardCategories: true,
        },
      });

    const writeAfter = async (
      projectId: string,
      write: () => request.Test,
      change: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) => {
      const { pending, before } = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        const pending = write().then((res) => res);
        await waitForBlockedWriter(tx);
        await change(tx);
        return { pending, before: await readBoard(tx, projectId) };
      });
      return { response: await pending, before };
    };

    it.each([
      ['addCard', '來源欄', 404, ApiCode.ResourceNotFound],
      ['updateCard', '來源欄', 404, ApiCode.ResourceNotFound],
      ['archiveCard', '來源欄', 404, ApiCode.ResourceNotFound],
      ['moveCard', '來源欄', 404, ApiCode.ResourceNotFound],
      ['moveCard', '目標欄', 404, ApiCode.ResourceNotFound],
      ['moveColumn', '來源欄', 404, ApiCode.ResourceNotFound],
      ['moveColumn', '前一欄', 409, ApiCode.ColumnMoveConflict],
    ] as const)(
      '%s 等鎖時%s被封存，拒絕寫入',
      async (operation, side, status, code) => {
        // Arrange
        const { projectId, columnId, targetId, writes } = await prepareWrite();
        const id = side === '來源欄' ? columnId : targetId;

        // Act
        const { response, before } = await writeAfter(
          projectId,
          writes[operation],
          async (tx) => {
            await tx.boardColumn.update({
              where: { id },
              data: { archivedAt: new Date(), version: { increment: 1 } },
            });
            await tx.project.update({
              where: { id: projectId },
              data: { boardRevision: { increment: 1 } },
            });
          },
        );

        // Assert
        expect(response.status).toBe(status);
        expect(response.body).toMatchObject({ code });
        expect(await readBoard(prisma, projectId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      },
    );

    it.each([
      'addCard',
      'updateCard',
      'archiveCard',
      'moveCard',
      'moveColumn',
      'addColumn',
      'addCategory',
    ] as const)('%s 等鎖時被降為 VIEWER，不寫入也不廣播', async (operation) => {
      // Arrange
      const { projectId, memberWhere, writes } = await prepareWrite();

      // Act
      const { response, before } = await writeAfter(
        projectId,
        writes[operation],
        (tx) =>
          tx.projectMember.update({
            where: memberWhere,
            data: { role: 'VIEWER' },
          }),
      );

      // Assert
      expect(response.status).toBe(operation === 'addColumn' ? 403 : 404);
      expect(response.body).toMatchObject({
        code:
          operation === 'addColumn'
            ? ApiCode.RequestError
            : ApiCode.ResourceNotFound,
      });
      expect(await readBoard(prisma, projectId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it.each(['專案', '工作區', '卡片'] as const)(
      '編輯卡片等鎖時%s被封存，回 404 並保留已提交的狀態',
      async (resource) => {
        // Arrange
        const { projectId, workspaceId, cardId, writes } = await prepareWrite();
        const data = { archivedAt: new Date() };

        // Act
        const { response, before } = await writeAfter(
          projectId,
          writes.updateCard,
          async (tx) => {
            if (resource === '專案') {
              await tx.project.update({ where: { id: projectId }, data });
            } else if (resource === '工作區') {
              await tx.workspace.update({ where: { id: workspaceId }, data });
            } else {
              await tx.card.update({
                where: { id: cardId },
                data: { ...data, version: { increment: 1 } },
              });
              await tx.project.update({
                where: { id: projectId },
                data: { boardRevision: { increment: 1 } },
              });
            }
          },
        );

        // Assert
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({ code: ApiCode.ResourceNotFound });
        expect(await readBoard(prisma, projectId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      },
    );

    it('同名類別已由另一人建立，沿用該類別與序號，不重複廣播', async () => {
      // Arrange
      const { projectId, writes } = await prepareWrite();
      const category = { id: randomUUID(), name: 'backend', colorKey: 'teal' };

      // Act
      const { response, before } = await writeAfter(
        projectId,
        writes.addCategory,
        async (tx) => {
          await tx.cardCategory.create({
            data: { ...category, projectId, normalizedName: category.name },
          });
          await tx.project.update({
            where: { id: projectId },
            data: { boardRevision: { increment: 1 } },
          });
        },
      );

      // Assert
      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        data: { category, boardRevision: '1' },
      });
      expect(await readBoard(prisma, projectId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('兩人同時封存同一卡片，只寫入與廣播一次，舊版本重試也能辨識已封存', async () => {
      // Arrange
      const { owner, columnId, cardId, writes } = await prepareWrite();
      const data = { cardId, columnId, boardRevision: '1' };

      // Act
      const responses = await Promise.all([
        writes.archiveCard(),
        owner.agent
          .patch('/v1/api/board/archiveCard')
          .send({ cardId, expectedVersion: 1 }),
      ]);

      // Assert
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      const results = responses.map(
        ({ body }) => (body as ApiResponse<ArchiveCardResult>).data,
      );
      expect(results).toEqual(
        expect.arrayContaining([
          { ...data, changed: true },
          { ...data, changed: false },
        ]),
      );
      const saved = await readColumn(columnId);
      expect(saved.cards[0].version).toBe(2);
      expect(saved.cards[0].archivedAt).toBeInstanceOf(Date);
      expect(saved.project.boardRevision).toBe(1n);
      expect(emitToProject).toHaveBeenCalledTimes(1);
      const retry = await writes.archiveCard().expect(200);
      expect(retry.body).toMatchObject({ data: { ...data, changed: false } });
      expect(await readColumn(columnId)).toEqual(saved);
      expect(emitToProject).toHaveBeenCalledTimes(1);
    });

    it('封存卡片等鎖時被移到其他可見欄位，回應與廣播使用目前的欄位', async () => {
      // Arrange
      const { projectId, cardId, targetId, writes } = await prepareWrite();

      // Act
      const { response } = await writeAfter(
        projectId,
        writes.archiveCard,
        async (tx) => {
          await tx.card.update({
            where: { id: cardId },
            data: { columnId: targetId },
          });
          await tx.project.update({
            where: { id: projectId },
            data: { boardRevision: { increment: 1 } },
          });
        },
      );

      // Assert
      const data = {
        cardId,
        columnId: targetId,
        changed: true,
        boardRevision: '2',
      };
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ data });
      expect(emitToProject).toHaveBeenCalledTimes(1);
      expect(emitToProject).toHaveBeenCalledWith('board:cardArchived', {
        ...data,
        projectId,
      });
      const saved = await readColumn(targetId);
      expect(saved.cards[0].archivedAt).toBeInstanceOf(Date);
      expect(saved.project.boardRevision).toBe(2n);
    });
  });

  describe('GET /board/archivedColumns、archivedCards', () => {
    const columns = '/v1/api/board/archivedColumns';
    const cards = '/v1/api/board/archivedCards';
    const archivedAt = new Date('2026-12-19T12:00:00.123Z');

    it('只計入隨欄隱藏的卡片，單獨封存的卡片保留原欄狀態', async () => {
      // Arrange
      const { owner, editor, projectId, columnId } = await createBoard();
      const other = await createBoard();
      const title = 'Review%_\\事項';
      const card = { title, position: 1024, createdById: owner.id };
      const archivedColumn = {
        title,
        colorKey: 'mint',
        position: 2048,
        archivedAt,
      };
      const hiddenCardId = randomUUID();
      const hidden = await prisma.boardColumn.create({
        data: {
          ...archivedColumn,
          projectId,
          version: 3,
          cards: {
            create: [
              card,
              {
                ...card,
                id: hiddenCardId,
                position: 2048,
                version: 4,
                archivedAt,
              },
            ],
          },
        },
      });
      const standalone = await prisma.card.create({
        data: {
          ...card,
          columnId,
          archivedAt: new Date(archivedAt.getTime() + 1),
        },
      });
      await prisma.boardColumn.create({
        data: {
          ...archivedColumn,
          projectId: other.projectId,
          cards: {
            create: { ...card, createdById: other.owner.id, archivedAt },
          },
        },
      });
      await prisma.boardColumn.create({
        data: {
          ...archivedColumn,
          projectId,
          title: 'ReviewABC\\事項',
          position: 3072,
          cards: {
            create: {
              ...card,
              title: 'ReviewABC\\事項',
              description: title,
              archivedAt,
            },
          },
        },
      });
      const query = { projectId, keyword: ' view%_\\ ' };

      // Act
      const columnPage = await editor.agent
        .get(columns)
        .query(query)
        .expect(200);
      const cardPage = await owner.agent.get(cards).query(query).expect(200);

      // Assert
      expect(
        (columnPage.body as ApiResponse<BoardArchivePage<ArchivedColumnItem>>)
          .data,
      ).toEqual({
        items: [
          {
            id: hidden.id,
            title,
            version: 3,
            colorKey: 'mint',
            activeCardCount: 1,
            archivedAt: archivedAt.toISOString(),
          },
        ],
        nextCursor: null,
      });
      expect(
        (cardPage.body as ApiResponse<BoardArchivePage<ArchivedCardItem>>).data,
      ).toEqual({
        items: [
          {
            id: standalone.id,
            title,
            version: 1,
            archivedAt: new Date(archivedAt.getTime() + 1).toISOString(),
            column: {
              id: columnId,
              title: '待辦',
              colorKey: 'coral',
              archived: false,
            },
          },
          {
            id: hiddenCardId,
            title,
            version: 4,
            archivedAt: archivedAt.toISOString(),
            column: { id: hidden.id, title, colorKey: 'mint', archived: true },
          },
        ],
        nextCursor: null,
      });
      expect((await readColumn(columnId)).project.boardRevision).toBe(0n);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    describe.each([columns, cards])('%s', (endpoint) => {
      it('同時間按 ID 降冪分頁，游標所在列還原後仍能接續', async () => {
        // Arrange
        const { editor, owner, columnId, projectId } = await createBoard();
        const ids = Array.from({ length: 21 }, () => randomUUID())
          .sort()
          .reverse();
        const older = randomUUID();
        const rows = [...ids, older].map((id, index) => ({
          id,
          title: '封存項目',
          position: (index + 2) * 1024,
          archivedAt:
            id === older ? new Date(archivedAt.getTime() - 1) : archivedAt,
        }));
        if (endpoint === columns) {
          await prisma.boardColumn.createMany({
            data: rows.map((row) => ({ ...row, projectId, colorKey: 'amber' })),
          });
        } else {
          await prisma.card.createMany({
            data: rows.map((row) => ({
              ...row,
              columnId,
              createdById: owner.id,
            })),
          });
        }
        const page = async (cursor?: string) => {
          const response = await editor.agent
            .get(endpoint)
            .query({ projectId, cursor })
            .expect(200);
          const { data } = response.body as ApiResponse<
            BoardArchivePage<ArchivedColumnItem | ArchivedCardItem>
          >;
          if (!data) throw new Error('缺少封存頁面');
          return data;
        };

        // Act
        const first = await page();
        if (!first.nextCursor) throw new Error('缺少下一頁游標');
        const restore = { where: { id: ids[19] }, data: { archivedAt: null } };
        if (endpoint === columns) await prisma.boardColumn.update(restore);
        else await prisma.card.update(restore);
        const second = await page(first.nextCursor);

        // Assert
        expect(first.items.map((item) => item.id)).toEqual(ids.slice(0, 20));
        expect(second.items.map((item) => item.id)).toEqual([ids[20], older]);
        expect(second.nextCursor).toBeNull();
      });

      it('每次查詢都驗證 Session、游標及最新的專案角色', async () => {
        // Arrange
        const { projectId, editor, memberWhere } = await createBoard();
        const query = { projectId };

        // Act & Assert
        await request(app.getHttpServer())
          .get(endpoint)
          .query(query)
          .expect(401);
        await editor.agent
          .get(endpoint)
          .query({ ...query, cursor: 'invalid' })
          .expect(400);
        const result = await editor.agent
          .get(endpoint)
          .query(query)
          .expect(200);
        expect(result.body).toMatchObject({
          data: { items: [], nextCursor: null },
        });
        await prisma.projectMember.update({
          where: memberWhere,
          data: { role: 'VIEWER' },
        });
        await editor.agent.get(endpoint).query(query).expect(404);
        await prisma.projectMember.delete({ where: memberWhere });
        await editor.agent.get(endpoint).query(query).expect(404);
      });

      it.each(['project', 'workspace'])(
        '%s 已封存時連 OWNER 也無法列出資料',
        async (target) => {
          // Arrange
          const { owner, projectId, workspaceId } = await createBoard();
          if (target === 'project')
            await prisma.project.update({
              where: { id: projectId },
              data: { archivedAt },
            });
          else
            await prisma.workspace.update({
              where: { id: workspaceId },
              data: { archivedAt },
            });

          // Act
          const result = await owner.agent.get(endpoint).query({ projectId });

          // Assert
          expect(result.status).toBe(404);
          expect(result.body).toMatchObject({ code: ApiCode.ResourceNotFound });
        },
      );
    });
  });

  describe('PATCH /board/restoreColumn、restoreCard', () => {
    const archivedAt = new Date('2026-12-19T10:00:00Z');
    const columnPath = '/v1/api/board/restoreColumn';
    const cardPath = '/v1/api/board/restoreCard';
    const restoredData = ({ body }: { body: unknown }) => {
      const { data } = body as ApiResponse<
        RestoreColumnResult | RestoreCardResult
      >;
      if (!data) throw new Error('缺少還原結果');
      return data;
    };

    const createArchive = async (parentArchived: boolean) => {
      const board = await createBoard();
      const { owner, columnId, projectId } = board;
      const cardId = randomUUID();
      const card = { createdById: owner.id, columnId };
      await prisma.card.createMany({
        data: [
          { ...card, title: '第二張', position: 1500, version: 5 },
          { ...card, title: '第一張', position: 300 },
          {
            ...card,
            id: cardId,
            title: '單獨封存',
            description: '保留內容',
            position: 9000,
            archivedAt,
            version: 2,
          },
        ],
      });
      if (parentArchived) {
        await prisma.boardColumn.update({
          where: { id: columnId },
          data: { archivedAt, version: 2, position: 8000 },
        });
        await prisma.boardColumn.create({
          data: {
            projectId,
            title: '可見欄位',
            colorKey: 'mint',
            position: 500,
          },
        });
      }
      return { ...board, cardId };
    };

    it('整欄追加至最右，回傳有序的可見卡片，所有子卡片保持原狀', async () => {
      // Arrange
      const { editor, columnId } = await createArchive(true);
      const before = await readColumn(columnId);

      // Act
      const response = await editor.agent
        .patch(columnPath)
        .send({ columnId, expectedVersion: 2 });

      // Assert
      const saved = await readColumn(columnId);
      expect(saved).toMatchObject({
        archivedAt: null,
        version: 3,
        position: 1524,
        project: { boardRevision: 1n },
      });
      expect(saved.cards).toEqual(before.cards);
      expect(response.status).toBe(200);
      expect(restoredData(response)).toMatchObject({
        changed: true,
        boardRevision: '1',
        column: {
          id: columnId,
          title: '待辦',
          colorKey: 'coral',
          position: 1524,
          version: 3,
          cards: [
            { title: '第一張', position: 300 },
            { title: '第二張', position: 1500, version: 5 },
          ],
        },
      });
    });

    it('原欄封存時拒絕還原單卡，保留原欄及卡片版本', async () => {
      // Arrange
      const { owner, cardId, columnId } = await createArchive(true);
      const before = await readColumn(columnId);

      // Act
      const response = await owner.agent
        .patch(cardPath)
        .send({ cardId, expectedVersion: 2 });

      // Assert
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: ApiCode.CardRestoreColumnArchived,
        data: null,
      });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('還原原欄後，兩人同時還原不同卡片時依序追加到原欄底部', async () => {
      // Arrange
      const { owner, editor, columnId, cardId } = await createArchive(true);
      const other = await prisma.card.create({
        data: {
          columnId,
          title: '另一張封存卡',
          position: 7000,
          createdById: owner.id,
          version: 4,
          archivedAt,
        },
      });
      await owner.agent
        .patch(columnPath)
        .send({ columnId, expectedVersion: 2 })
        .expect(200);

      // Act
      const responses = await Promise.all([
        owner.agent.patch(cardPath).send({ cardId, expectedVersion: 2 }),
        editor.agent
          .patch(cardPath)
          .send({ cardId: other.id, expectedVersion: 4 }),
      ]);

      // Assert
      expect(responses.map((row) => row.status)).toEqual([200, 200]);
      const results = responses.map(restoredData);
      expect(results.find((row) => row.boardRevision === '2')).toMatchObject({
        changed: true,
        card: { columnId, position: 2524 },
      });
      expect(results.find((row) => row.boardRevision === '3')).toMatchObject({
        changed: true,
        card: { columnId, position: 3548 },
      });
      const saved = await readColumn(columnId);
      expect(saved.project.boardRevision).toBe(3n);
      expect(
        saved.cards
          .filter((card) => !card.archivedAt)
          .map((card) => card.position)
          .sort((a, b) => a - b),
      ).toEqual([300, 1500, 2524, 3548]);
    });

    describe.each(['column', 'card'] as const)('%s', (kind) => {
      const path = kind === 'column' ? columnPath : cardPath;
      const event =
        kind === 'column' ? 'board:columnRestored' : 'board:cardRestored';
      const arrangeRestore = async () => {
        const board = await createArchive(kind === 'column');
        const { columnId, cardId } = board;
        const target = kind === 'column' ? { columnId } : { cardId };
        // 立即送出 HTTP 請求，讓等鎖案例能在另一個交易提交前觀察到寫入。
        const restore = async (
          { agent }: Awaited<ReturnType<typeof signIn>>,
          expectedVersion = 2,
        ) => agent.patch(path).send({ ...target, expectedVersion });
        return { ...board, restore, target };
      };

      it('拒絕未登入、偽造目標欄位與無權限的請求，資料和事件均不變', async () => {
        // Arrange
        const { owner, columnId, restore, target } = await arrangeRestore();
        const outsider = await signIn();
        const before = await readColumn(columnId);
        const body = { ...target, expectedVersion: 2 };

        // Act
        const anonymous = await request(app.getHttpServer())
          .patch(path)
          .send(body);
        const invalid = await owner.agent
          .patch(path)
          .send({ ...body, targetColumnId: randomUUID() });
        const forbidden = await restore(outsider);

        // Assert
        expect(anonymous.status).toBe(401);
        expect(invalid.status).toBe(400);
        expect(invalid.body).toMatchObject({ code: ApiCode.ValidationError });
        expect(forbidden.status).toBe(404);
        expect(forbidden.body).toMatchObject({
          code: ApiCode.ResourceNotFound,
        });
        expect(await readColumn(columnId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      });

      it('兩人同時還原只寫入一次，重試優先於舊版本檢查', async () => {
        // Arrange
        const { owner, editor, projectId, columnId, cardId, restore } =
          await arrangeRestore();

        // Act
        const responses = await Promise.all([restore(owner), restore(editor)]);

        // Assert
        expect(responses.map((row) => row.status)).toEqual([200, 200]);
        const results = responses.map(restoredData);
        const saved = await readColumn(columnId);
        expect(saved.project.boardRevision).toBe(1n);
        expect(results.find((row) => !row.changed)).toEqual({
          changed: false,
          boardRevision: '1',
          ...(kind === 'column' ? { columnId } : { cardId }),
        });
        const changed = results.find((row) => row.changed);
        expect(changed).toMatchObject({ changed: true, boardRevision: '1' });
        expect(changed).not.toHaveProperty('projectId');
        expect(emitToProject).toHaveBeenCalledTimes(1);
        expect(emitToProject).toHaveBeenCalledWith(event, {
          projectId,
          ...changed,
        });
        if (kind === 'column') {
          expect(saved).toMatchObject({
            version: 3,
            archivedAt: null,
            position: 1524,
          });
        } else {
          const card = {
            id: cardId,
            columnId,
            version: 3,
            position: 2524,
            description: '保留內容',
          };
          expect(changed).toMatchObject({ card });
          expect(saved.cards.find((row) => row.id === cardId)).toMatchObject({
            ...card,
            archivedAt: null,
          });
          expect(saved.version).toBe(1);
        }
      });

      it('仍在封存中且版本過期時不修改資料', async () => {
        // Arrange
        const { owner, columnId, restore } = await arrangeRestore();
        const before = await readColumn(columnId);

        // Act
        const response = await restore(owner, 1);

        // Assert
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
          data: null,
          code:
            kind === 'column'
              ? ApiCode.ColumnVersionConflict
              : ApiCode.CardVersionConflict,
        });
        expect(await readColumn(columnId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      });

      it('等鎖時降為 VIEWER，取得鎖後拒絕還原', async () => {
        // Arrange
        const { editor, projectId, memberWhere, columnId, restore } =
          await arrangeRestore();
        const before = await readColumn(columnId);

        // Act
        const { pending } = await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
          const pending = restore(editor);
          await waitForBlockedWriter(tx);
          await tx.projectMember.update({
            where: memberWhere,
            data: { role: 'VIEWER' },
          });
          return { pending };
        });

        const response = await pending;

        // Assert
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({
          code: ApiCode.ResourceNotFound,
          data: null,
        });
        expect(await readColumn(columnId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      });

      it('看板序號溢位時回滾封存時間、位置與版本', async () => {
        // Arrange
        const { owner, columnId, projectId, restore } = await arrangeRestore();
        await prisma.project.update({
          where: { id: projectId },
          data: { boardRevision: 9223372036854775807n },
        });
        const before = await readColumn(columnId);

        // Act
        const response = await restore(owner);

        // Assert
        expect(response.status).toBe(500);
        expect(response.body).toMatchObject({ code: ApiCode.InternalError });
        expect(await readColumn(columnId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      });
    });
  });

  describe('PATCH /board/archiveColumn', () => {
    const archivePath = '/v1/api/board/archiveColumn';
    // 立即啟動請求，等鎖案例才能在另一個交易提交前觀察到等待中的寫入。
    const archive = async (
      { agent }: Awaited<ReturnType<typeof signIn>>,
      columnId: string,
      expectedActiveCardIds: string[] = [],
      expectedVersion = 1,
    ) =>
      agent
        .patch(archivePath)
        .send({ columnId, expectedVersion, expectedActiveCardIds });

    it('沒有 Session 時回 401，不封存也不廣播', async () => {
      // Arrange
      const { columnId } = await createBoard();
      const before = await readColumn(columnId);

      // Act
      const response = await request(app.getHttpServer())
        .patch(archivePath)
        .send({ columnId, expectedVersion: 1, expectedActiveCardIds: [] });

      // Assert
      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ code: ApiCode.Unauthenticated });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it.each([
      { expectedVersion: 1 },
      { expectedVersion: 1, expectedActiveCardIds: [randomUUID(), 'invalid'] },
      { expectedVersion: 1, expectedActiveCardIds: [], userId: randomUUID() },
      {
        expectedVersion: 1,
        expectedActiveCardIds: [],
        projectId: randomUUID(),
      },
    ])('確認資料不合法或夾帶身分與專案時回 400 %p', async (body) => {
      // Arrange
      const { owner, columnId } = await createBoard();
      const before = await readColumn(columnId);

      // Act
      const response = await owner.agent
        .patch(archivePath)
        .send({ columnId, ...body });

      // Assert
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ code: ApiCode.ValidationError });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('可封存最後一欄，忽略卡片順序並保留所有卡片與各自的封存狀態', async () => {
      // Arrange
      const { owner, editor, columnId, projectId } = await createBoard();
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      await prisma.card.createMany({
        data: ids.map((id, index) => ({
          id,
          columnId,
          createdById: owner.id,
          title: '卡片' + index,
          position: (index + 1) * 1024,
          archivedAt: index === 2 ? new Date() : null,
        })),
      });
      const before = await readColumn(columnId);

      // Act
      const response = await archive(editor, columnId, [
        ids[1].toUpperCase(),
        ids[0],
      ]);

      // Assert
      const data = { columnId, changed: true, boardRevision: '1' };
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ code: ApiCode.Success });
      expect(response.body).toHaveProperty('data', data);
      expect(emitToProject).toHaveBeenCalledTimes(1);
      expect(emitToProject).toHaveBeenCalledWith('board:columnArchived', {
        projectId,
        ...data,
      });
      const saved = await readColumn(columnId);
      expect(saved.archivedAt).toBeInstanceOf(Date);
      expect(saved.version).toBe(2);
      expect(saved.position).toBe(before.position);
      expect(saved.cards).toEqual(before.cards);
      const snapshot = await owner.agent
        .get(`/v1/api/board/${projectId}`)
        .expect(200);
      expect(snapshot.body).toMatchObject({
        data: { boardRevision: '1', columns: [] },
      });
    });

    it('兩人同時封存空欄只變更一次，過期的重試不再比對版本和卡片', async () => {
      // Arrange
      const { owner, editor, columnId } = await createBoard();

      // Act
      const results = await Promise.all([
        archive(owner, columnId),
        archive(editor, columnId),
      ]);

      // Assert
      expect(results.map(({ status }) => status)).toEqual([200, 200]);
      expect(results.map(({ body }) => body as unknown)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            data: { columnId, changed: true, boardRevision: '1' },
          }),
          expect.objectContaining({
            data: { columnId, changed: false, boardRevision: '1' },
          }),
        ]),
      );
      const saved = await readColumn(columnId);
      expect(saved.archivedAt).toBeInstanceOf(Date);
      expect(saved.version).toBe(2);
      expect(saved.project.boardRevision).toBe(1n);
      const retry = await archive(owner, columnId, [randomUUID()]);
      expect(retry.status).toBe(200);
      expect(retry.body).toHaveProperty('data', {
        columnId,
        changed: false,
        boardRevision: '1',
      });
      expect(await readColumn(columnId)).toEqual(saved);
      expect(emitToProject).toHaveBeenCalledTimes(1);
    });

    it('等待專案鎖時換入另一張卡片，即使總數相同仍拒絕原確認', async () => {
      // Arrange
      const { owner, columnId, projectId } = await createBoard();
      const initial = { columnId, createdById: owner.id, position: 1024 };
      const card = await prisma.card.create({
        data: { ...initial, title: '原卡片' },
      });

      // Act
      const { pending } = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        const pending = archive(owner, columnId, [card.id]);
        await waitForBlockedWriter(tx);
        await tx.card.update({
          where: { id: card.id },
          data: { archivedAt: new Date() },
        });
        await tx.card.create({ data: { ...initial, title: '新卡片' } });
        await tx.project.update({
          where: { id: projectId },
          data: { boardRevision: { increment: 1 } },
        });
        return { pending };
      });

      const response = await pending;

      // Assert
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: ApiCode.ColumnCardsConflict,
        data: null,
      });
      expect(await readColumn(columnId)).toMatchObject({
        archivedAt: null,
        version: 1,
        project: { boardRevision: 1n },
      });
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('確認時的最後一張卡片已離開，不能直接封存現在的空欄', async () => {
      // Arrange
      const { owner, columnId } = await createBoard();
      const before = await readColumn(columnId);

      // Act
      const response = await archive(owner, columnId, [randomUUID()]);

      // Assert
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: ApiCode.ColumnCardsConflict,
        data: null,
      });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it.each(unavailable)(
      '%s 回 404，不透露版本或封存狀態',
      async (scenario) => {
        // Arrange
        const { editor, columnId, targetId } =
          await prepareUnavailableColumn(scenario);
        const before = await readColumn(columnId);

        // Act
        const response = await archive(editor, targetId, [], 99);

        // Assert
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({
          code: ApiCode.ResourceNotFound,
          data: null,
        });
        expect(await readColumn(columnId)).toEqual(before);
        expect(emitToProject).not.toHaveBeenCalled();
      },
    );

    it('版本不同回 409，不修改欄位或看板序號', async () => {
      // Arrange
      const { owner, columnId } = await createBoard();
      const before = await readColumn(columnId);

      // Act
      const response = await archive(owner, columnId, [], 2);

      // Assert
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: ApiCode.ColumnVersionConflict,
        data: null,
      });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('等鎖期間被降權，取得鎖後即使已封存也不可取得成功回應', async () => {
      // Arrange
      const { editor, projectId, columnId, memberWhere } = await createBoard();
      await prisma.boardColumn.update({
        where: { id: columnId },
        data: { archivedAt: new Date() },
      });
      const before = await readColumn(columnId);

      // Act
      const { pending } = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        const pending = archive(editor, columnId);
        await waitForBlockedWriter(tx);
        await tx.projectMember.update({
          where: memberWhere,
          data: { role: 'VIEWER' },
        });
        return { pending };
      });

      const response = await pending;

      // Assert
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        code: ApiCode.ResourceNotFound,
        data: null,
      });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });

    it('看板序號溢位時回滾欄位封存時間與版本', async () => {
      // Arrange
      const { owner, columnId, projectId } = await createBoard();
      await prisma.project.update({
        where: { id: projectId },
        data: { boardRevision: 9223372036854775807n },
      });
      const before = await readColumn(columnId);

      // Act
      const response = await archive(owner, columnId);

      // Assert
      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({ code: ApiCode.InternalError });
      expect(await readColumn(columnId)).toEqual(before);
      expect(emitToProject).not.toHaveBeenCalled();
    });
  });
});
