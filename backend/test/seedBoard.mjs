import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './board/dist/generated/prisma/client.js';

const url = new URL(process.env.DATABASE_URL);
if (
  process.env.E2E_ENV !== 'true' ||
  url.host !== 'localhost:5433' ||
  url.pathname !== '/kanban_e2e'
) {
  throw new Error('只能在隔離的看板 E2E 環境建立測試資料');
}
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.href }),
});
const password = 'test-password';
const passwordHash = await bcrypt.hash(password, 4);
const createUser = (displayName) =>
  db.user.create({
    data: {
      email: randomUUID() + '@example.com',
      displayName,
      emailVerifiedAt: new Date(),
      authProvider: 'LOCAL',
      passwordHash,
    },
  });

try {
  const owner = await createUser('小林');
  const editor = await createUser('小陳');
  const workspace = await db.workspace.create({
    data: {
      name: '產品工作區',
      createdById: owner.id,
      members: {
        create: [
          { userId: owner.id, role: 'OWNER' },
          { userId: editor.id, role: 'MEMBER' },
        ],
      },
    },
  });
  const memberId = randomUUID();
  const columnId = randomUUID();
  const project = await db.project.create({
    data: {
      name: '網站改版',
      workspaceId: workspace.id,
      createdById: owner.id,
      members: {
        create: [
          { userId: owner.id, role: 'OWNER' },
          { id: memberId, userId: editor.id, role: 'EDITOR' },
        ],
      },
      boardColumns: {
        create: {
          id: columnId,
          title: '待辦',
          colorKey: 'coral',
          position: 1024,
          cards: {
            create: ['確認首頁文案', '整理回饋'].map((title, index) => ({
              title,
              position: 1024 * (index + 1),
              createdById: owner.id,
            })),
          },
        },
      },
    },
  });
  console.log(
    JSON.stringify({
      owner: owner.email,
      editor: editor.email,
      password,
      projectId: project.id,
      memberId,
      columnId,
    }),
  );
} finally {
  await db.$disconnect();
}
