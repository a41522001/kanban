import { ApiCode } from '@kanban/contracts/api';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';

describe('PATCH /board/updateColumn (e2e)', () => {
  jest.setTimeout(30000);
  let app: NestExpressApplication;
  let prisma: PrismaService;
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

  it('OWNER 和 EDITOR 同時編輯同一版本，只儲存一筆且只增加一次 revision', async () => {
    // Arrange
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
    const saved = await prisma.project.findUniqueOrThrow({
      where: { id: project.id },
      select: { boardRevision: true, boardColumns: true },
    });
    expect(saved).toMatchObject({
      boardRevision: 1n,
      boardColumns: [{ ...column, position: 1024 }],
    });
  });
});
