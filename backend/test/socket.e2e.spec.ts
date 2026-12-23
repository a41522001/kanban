import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { Server } from 'socket.io';
import {
  io as connectClient,
  type Socket as ClientSocket,
} from 'socket.io-client';
import type {
  BoardEventPayloads,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@kanban/contracts/socket';
import type { ApiResponse } from '@kanban/contracts/api';
import type { LoginRequest } from '@kanban/contracts/auth';
import type {
  CardMutationResult,
  RestoreCardResult,
  RestoreColumnResult,
} from '@kanban/contracts/board';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/infrastructure/email/email.service';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { SessionService } from '../src/modules/session/session.service';
import { SocketService } from '../src/modules/socket/socket.service';
import { WorkerModule } from '../src/worker/worker.module';
import { verifyTestUser } from './helpers/verify-test-user';

type Client = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Socket.IO with real clients (docs/architecture/socketio-auth.md §9, Board spec §7):
 * handshake, project room authorization, board broadcasts after commit, and 7.2
 * (logout after rotation disconnects the whole login family).
 */
describe('Socket.IO (e2e)', () => {
  jest.setTimeout(30000);
  let app: INestApplication<App>;
  let baseUrl: string;
  let serverIo: Server;
  let prisma: PrismaService;
  let redis: RedisService;
  const openClients: Client[] = [];

  const users = {
    owner: { email: '', password: 'ownerowner', name: 'socket owner', id: '' },
    viewer: {
      email: '',
      password: 'viewerviewer',
      name: 'socket viewer',
      id: '',
    },
    outsider: {
      email: '',
      password: 'outsideroutsider',
      name: 'socket outsider',
      id: '',
    },
    stranger: {
      email: '',
      password: 'strangerstranger',
      name: 'socket stranger',
      id: '',
    },
  };
  type UserKey = keyof typeof users;
  const fixture = {
    workspaceId: '',
    projectId: '',
    otherProjectId: '',
    columnId: '',
    cardId: '',
  };

  // ---- helpers ----

  const loginWithCredentials = async ({
    email,
    password,
  }: LoginRequest): Promise<string> => {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return sessionCookieFrom(response.headers['set-cookie']);
  };
  const login = (key: UserKey) => loginWithCredentials(users[key]);

  const sessionCookieFrom = (header: string | string[] | undefined): string => {
    const cookies = Array.isArray(header) ? header : header ? [header] : [];
    const session = cookies.find((cookie) => cookie.startsWith('sessionId='));
    if (!session) throw new Error('response did not set a sessionId cookie');
    return session.split(';')[0];
  };

  const connect = (cookie?: string): Promise<Client> =>
    new Promise((resolve, reject) => {
      const client: Client = connectClient(baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: cookie ? { Cookie: cookie } : {},
      });
      openClients.push(client);
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
    });

  const roomsOf = async (client: Client): Promise<Set<string>> => {
    const [serverSocket] = await serverIo.in(client.id!).fetchSockets();
    return new Set(serverSocket?.rooms ?? []);
  };

  /** project:into has no ack, so poll the server until the room membership settles. */
  const waitForRoom = async (
    client: Client,
    room: string,
    expected: boolean,
  ) => {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      if ((await roomsOf(client)).has(room) === expected) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`${room} membership did not become ${expected}`);
  };

  /** A rejected join only logs a warning; give the membership query time to finish. */
  const expectNeverJoins = async (client: Client, room: string) => {
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await roomsOf(client)).has(room)).toBe(false);
  };

  const nextEvent = <E extends keyof ServerToClientEvents>(
    client: Client,
    event: E,
  ) =>
    new Promise<Parameters<ServerToClientEvents[E]>[0]>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`no ${event} within 3s`)),
        3000,
      );
      client.once(event, ((payload: Parameters<ServerToClientEvents[E]>[0]) => {
        clearTimeout(timer);
        resolve(payload);
      }) as never);
    });

  const recordEvents = (client: Client) => {
    const received: string[] = [];
    client.onAny((event: string) => received.push(event));
    return received;
  };

  /** Updates the fixture card through HTTP with its current version; returns the response. */
  const updateCardTitle = async (cookie: string, title: string) => {
    const card = await prisma.card.findUniqueOrThrow({
      where: { id: fixture.cardId },
    });
    return request(app.getHttpServer())
      .patch('/board/updateCard')
      .set('Cookie', cookie)
      .send({ cardId: fixture.cardId, title, expectedVersion: card.version })
      .expect(200);
  };

  // ---- setup ----

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true')
      throw new Error('只能使用隔離的 E2E 環境');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    await app.listen(0);
    // main.ts attaches Socket.IO to the HTTP server after listen; do the same here.
    const httpServer = app.getHttpServer() as unknown as HttpServer;
    const socketService = app.get(SocketService);
    await socketService.initialize(httpServer);
    // The server instance is private; tests read it only to inspect room membership.
    serverIo = (socketService as unknown as { io: Server }).io;
    baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    prisma = app.get(PrismaService);
    redis = app.get(RedisService);

    for (const key of Object.keys(users) as UserKey[]) {
      const user = users[key];
      user.email = `socket-${key}-${randomUUID()}@example.com`;
      await request(app.getHttpServer())
        .post('/auth/signup')
        .send({ email: user.email, password: user.password, name: user.name })
        .expect(201);
      await verifyTestUser(app, user.email);
      user.id = (
        await prisma.user.findUniqueOrThrow({ where: { email: user.email } })
      ).id;
    }

    // Fixtures are written directly: the HTTP flows that create them have their own suites.
    const workspace = await prisma.workspace.create({
      data: {
        name: 'Socket workspace',
        createdById: users.owner.id,
        members: {
          create: [
            { userId: users.owner.id, role: 'OWNER' },
            { userId: users.viewer.id, role: 'MEMBER' },
            { userId: users.outsider.id, role: 'MEMBER' },
          ],
        },
      },
    });
    const project = await prisma.project.create({
      data: {
        workspaceId: workspace.id,
        name: 'Socket project',
        createdById: users.owner.id,
        members: {
          create: [
            { userId: users.owner.id, role: 'OWNER' },
            { userId: users.viewer.id, role: 'VIEWER' },
          ],
        },
        boardColumns: {
          create: { title: 'Todo', colorKey: 'coral', position: 1024 },
        },
      },
      include: { boardColumns: true },
    });
    const otherProject = await prisma.project.create({
      data: {
        workspaceId: workspace.id,
        name: 'Other project',
        createdById: users.owner.id,
        members: {
          create: [
            { userId: users.owner.id, role: 'OWNER' },
            { userId: users.outsider.id, role: 'EDITOR' },
          ],
        },
      },
    });
    const card = await prisma.card.create({
      data: {
        columnId: project.boardColumns[0].id,
        title: 'Socket card',
        position: 1024,
        createdById: users.owner.id,
      },
    });
    Object.assign(fixture, {
      workspaceId: workspace.id,
      projectId: project.id,
      otherProjectId: otherProject.id,
      columnId: project.boardColumns[0].id,
      cardId: card.id,
    });
  });

  afterEach(() => {
    while (openClients.length > 0) openClients.pop()!.disconnect();
  });

  afterAll(async () => {
    await app?.close();
  });

  // ---- tests ----

  describe('handshake', () => {
    it('沒有 Session Cookie 時拒絕連線', async () => {
      await expect(connect()).rejects.toThrow();
    });

    it('Session Cookie 無效時拒絕連線', async () => {
      await expect(connect(`sessionId=${randomUUID()}`)).rejects.toThrow();
    });

    it('有效 Session 可連線，加入 user 與 family room，room 名稱不含原始 Session ID', async () => {
      const cookie = await login('viewer');
      const rawSessionId = cookie.slice('sessionId='.length);

      const client = await connect(cookie);
      const rooms = [...(await roomsOf(client))];

      expect(rooms).toContain(`user:${users.viewer.id}`);
      expect(rooms.some((room) => room.startsWith('family:'))).toBe(true);
      expect(rooms.some((room) => room.includes(rawSessionId))).toBe(false);
    });
  });

  describe('project room 權限', () => {
    it('Project VIEWER 可以加入 project room', async () => {
      const client = await connect(await login('viewer'));

      client.emit('project:into', { projectId: fixture.projectId });

      await waitForRoom(client, `project:${fixture.projectId}`, true);
    });

    it('同 Workspace 但不是 Project 成員時不能加入', async () => {
      const client = await connect(await login('outsider'));

      client.emit('project:into', { projectId: fixture.projectId });

      await expectNeverJoins(client, `project:${fixture.projectId}`);
    });

    it('不在 Workspace 的使用者不能加入', async () => {
      const client = await connect(await login('stranger'));

      client.emit('project:into', { projectId: fixture.projectId });

      await expectNeverJoins(client, `project:${fixture.projectId}`);
    });

    it('Workspace 成員可以加入 workspace room，非成員不能', async () => {
      const member = await connect(await login('outsider'));
      const stranger = await connect(await login('stranger'));

      member.emit('workspace:into', { workspaceId: fixture.workspaceId });
      stranger.emit('workspace:into', { workspaceId: fixture.workspaceId });

      await waitForRoom(member, `workspace:${fixture.workspaceId}`, true);
      await expectNeverJoins(stranger, `workspace:${fixture.workspaceId}`);
    });

    it('快速 into(A) → leave(A) → into(B)：最後只在 B', async () => {
      const client = await connect(await login('owner'));

      client.emit('project:into', { projectId: fixture.projectId });
      client.emit('project:leave', { projectId: fixture.projectId });
      client.emit('project:into', { projectId: fixture.otherProjectId });

      await waitForRoom(client, `project:${fixture.otherProjectId}`, true);
      await expectNeverJoins(client, `project:${fixture.projectId}`);
    });
  });

  describe('看板事件廣播（Board 規格 §7.2）', () => {
    const joinProject = async (session: string, projectId: string) => {
      const client = await connect(session);
      client.emit('project:into', { projectId });
      await waitForRoom(client, `project:${projectId}`, true);
      return client;
    };

    // 同一連線的封包依序抵達，等 echo 回來再檢查之前收到的廣播。
    const flushEvents = async (clients: Client[]) => {
      await Promise.all(
        clients.map(async (client) => {
          const echoed = nextEvent(client, 'demo:echoed');
          client.emit('demo:echo', { text: 'after-column-write' });
          await echoed;
        }),
      );
    };

    it('編輯欄位只向同專案的發起者和 VIEWER 各廣播一次', async () => {
      // Arrange
      const cookie = await login('owner');
      const subscribe = async (session: string, projectId: string) => {
        const client = await joinProject(session, projectId);
        const events: BoardEventPayloads['board:columnUpdated'][] = [];
        client.on('board:columnUpdated', (payload) => events.push(payload));
        return { client, events };
      };
      const owner = await subscribe(cookie, fixture.projectId);
      const viewer = await subscribe(await login('viewer'), fixture.projectId);
      const other = await subscribe(
        await login('outsider'),
        fixture.otherProjectId,
      );
      const { version, project } = await prisma.boardColumn.findUniqueOrThrow({
        where: { id: fixture.columnId },
        select: { version: true, project: { select: { boardRevision: true } } },
      });
      const draft = { title: '待驗收', colorKey: 'mint' };

      // Act
      const response = await request(app.getHttpServer())
        .patch('/board/updateColumn')
        .set('Cookie', cookie)
        .send({
          columnId: fixture.columnId,
          expectedVersion: version,
          ...draft,
        });
      await flushEvents([owner.client, viewer.client, other.client]);

      // Assert
      expect(response.status).toBe(200);
      const result = {
        column: { id: fixture.columnId, ...draft, version: version + 1 },
        boardRevision: (project.boardRevision + 1n).toString(),
      };
      expect(response.body).toHaveProperty('data', result);
      expect(owner.events).toEqual([
        { projectId: fixture.projectId, ...result },
      ]);
      expect(viewer.events).toEqual(owner.events);
      expect(other.events).toEqual([]);
    });

    it('封存非空欄與重試只向同專案廣播一次整欄事件，不逐張封存卡片', async () => {
      // Arrange
      const { projectId, otherProjectId } = fixture;
      const column = await prisma.boardColumn.create({
        data: {
          projectId,
          title: '待封存',
          colorKey: 'mint',
          position: 2048,
          cards: {
            create: {
              title: '保留卡片',
              createdById: users.owner.id,
              position: 1024,
            },
          },
        },
        include: { cards: true, project: { select: { boardRevision: true } } },
      });
      const cookie = await login('owner');
      const owner = await joinProject(cookie, projectId);
      const viewer = await joinProject(await login('viewer'), projectId);
      const other = await joinProject(await login('outsider'), otherProjectId);
      const clients = [owner, viewer, other];
      const events = clients.map((client) => {
        const received: BoardEventPayloads['board:columnArchived'][] = [];
        client.on('board:columnArchived', (payload) => received.push(payload));
        return received;
      });
      const allEvents = clients.map(recordEvents);
      const archive = () =>
        request(app.getHttpServer())
          .patch('/board/archiveColumn')
          .set('Cookie', cookie)
          .send({
            columnId: column.id,
            expectedVersion: column.version,
            expectedActiveCardIds: column.cards.map(({ id }) => id),
          });

      // Act
      const response = await archive();
      const retry = await archive();
      await flushEvents(clients);

      // Assert
      const data = {
        columnId: column.id,
        changed: true,
        boardRevision: (column.project.boardRevision + 1n).toString(),
      };
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('data', data);
      expect(retry.status).toBe(200);
      expect(retry.body).toHaveProperty('data', { ...data, changed: false });
      const event = { projectId, ...data };
      expect(events).toEqual([[event], [event], []]);
      expect(allEvents.flat()).not.toContain('board:cardArchived');
    });

    it('還原整欄再還原單卡，發起者與同專案 VIEWER 各收到兩次異動，重試不重播', async () => {
      // Arrange
      const { projectId, otherProjectId } = fixture;
      const archivedAt = new Date();
      const cardId = randomUUID();
      const column = await prisma.boardColumn.create({
        data: {
          projectId,
          title: '待還原',
          colorKey: 'mint',
          position: 4096,
          archivedAt,
          version: 2,
          cards: {
            create: [
              {
                title: '隨欄還原',
                createdById: users.owner.id,
                position: 1024,
              },
              {
                id: cardId,
                title: '單獨封存',
                createdById: users.owner.id,
                position: 2048,
                version: 4,
                archivedAt,
              },
            ],
          },
        },
        include: { project: { select: { boardRevision: true } } },
      });
      const cookie = await login('owner');
      const clients = [
        await joinProject(cookie, projectId),
        await joinProject(await login('viewer'), projectId),
        await joinProject(await login('outsider'), otherProjectId),
      ];
      const events = clients.map((client) => {
        const received: unknown[] = [];
        client.onAny((name: string, payload: unknown) => {
          if (name.startsWith('board:')) received.push({ name, payload });
        });
        return received;
      });
      const restoreColumn = () =>
        request(app.getHttpServer())
          .patch('/board/restoreColumn')
          .set('Cookie', cookie)
          .send({ columnId: column.id, expectedVersion: column.version });
      const restoreCard = () =>
        request(app.getHttpServer())
          .patch('/board/restoreCard')
          .set('Cookie', cookie)
          .send({ cardId, expectedVersion: 4 });

      // Act
      const columnResponse = await restoreColumn();
      const columnRetry = await restoreColumn();
      const cardResponse = await restoreCard();
      const cardRetry = await restoreCard();
      await flushEvents(clients);

      // Assert
      for (const response of [
        columnResponse,
        columnRetry,
        cardResponse,
        cardRetry,
      ]) {
        expect(response.status).toBe(200);
        expect(response.body).not.toHaveProperty('data.projectId');
      }
      const columnData = (
        columnResponse.body as ApiResponse<RestoreColumnResult>
      ).data;
      const cardData = (cardResponse.body as ApiResponse<RestoreCardResult>)
        .data;
      const first = (column.project.boardRevision + 1n).toString();
      const second = (column.project.boardRevision + 2n).toString();
      expect(columnData).toMatchObject({
        changed: true,
        boardRevision: first,
        column: { id: column.id, version: 3, cards: [{ title: '隨欄還原' }] },
      });
      expect(cardData).toMatchObject({
        changed: true,
        boardRevision: second,
        card: { id: cardId, columnId: column.id, position: 2048, version: 5 },
      });
      expect(columnRetry.body).toHaveProperty('data', {
        columnId: column.id,
        changed: false,
        boardRevision: first,
      });
      expect(cardRetry.body).toHaveProperty('data', {
        cardId,
        changed: false,
        boardRevision: second,
      });
      const expected = [
        { name: 'board:columnRestored', payload: { projectId, ...columnData } },
        { name: 'board:cardRestored', payload: { projectId, ...cardData } },
      ];
      expect(events).toEqual([expected, expected, []]);
    });

    it('修改卡片後，room 內的人收到帶 projectId 的事件；HTTP 回應不含 projectId', async () => {
      const ownerCookie = await login('owner');
      const viewer = await connect(await login('viewer'));
      viewer.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(viewer, `project:${fixture.projectId}`, true);

      const eventPromise = nextEvent(viewer, 'board:cardUpdated');
      const response = await updateCardTitle(ownerCookie, '廣播測試');
      const event = await eventPromise;

      const body = (response.body as ApiResponse<CardMutationResult>).data!;
      expect(event).toEqual({ ...body, projectId: fixture.projectId });
      expect(body).not.toHaveProperty('projectId');
    });

    it('發出修改的人自己也會收到事件（Q4）', async () => {
      const ownerCookie = await login('owner');
      const owner = await connect(ownerCookie);
      owner.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(owner, `project:${fixture.projectId}`, true);

      const eventPromise = nextEvent(owner, 'board:cardUpdated');
      await updateCardTitle(ownerCookie, '自己也收到');

      expect((await eventPromise).card.title).toBe('自己也收到');
    });

    it('其他專案 room、沒加入 room 的連線都收不到', async () => {
      const ownerCookie = await login('owner');
      const viewer = await connect(await login('viewer'));
      const otherProjectMember = await connect(await login('outsider'));
      const notInAnyRoom = await connect(await login('stranger'));
      viewer.emit('project:into', { projectId: fixture.projectId });
      otherProjectMember.emit('project:into', {
        projectId: fixture.otherProjectId,
      });
      await waitForRoom(viewer, `project:${fixture.projectId}`, true);
      await waitForRoom(
        otherProjectMember,
        `project:${fixture.otherProjectId}`,
        true,
      );
      const otherReceived = recordEvents(otherProjectMember);
      const strangerReceived = recordEvents(notInAnyRoom);

      const viewerEvent = nextEvent(viewer, 'board:cardUpdated');
      await updateCardTitle(ownerCookie, '隔離測試');
      await viewerEvent;
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(otherReceived).toEqual([]);
      expect(strangerReceived).toEqual([]);
    });

    it('離開 project room 後不再收到事件', async () => {
      const ownerCookie = await login('owner');
      const viewer = await connect(await login('viewer'));
      viewer.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(viewer, `project:${fixture.projectId}`, true);
      viewer.emit('project:leave', { projectId: fixture.projectId });
      await waitForRoom(viewer, `project:${fixture.projectId}`, false);
      const received = recordEvents(viewer);

      await updateCardTitle(ownerCookie, '離開後');
      await new Promise((resolve) => setTimeout(resolve, 300));

      expect(received).toEqual([]);
    });

    it('版本衝突（409）時 transaction rollback，不廣播', async () => {
      const ownerCookie = await login('owner');
      const viewer = await connect(await login('viewer'));
      viewer.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(viewer, `project:${fixture.projectId}`, true);
      const received = recordEvents(viewer);
      const card = await prisma.card.findUniqueOrThrow({
        where: { id: fixture.cardId },
      });

      await request(app.getHttpServer())
        .patch('/board/updateCard')
        .set('Cookie', ownerCookie)
        .send({
          cardId: fixture.cardId,
          title: '過期版本',
          expectedVersion: card.version - 1,
        })
        .expect(409);
      await new Promise((resolve) => setTimeout(resolve, 300));

      expect(received).toEqual([]);
    });
  });

  describe('卡片拖曳鎖（Board 規格 §8.2）', () => {
    const lockKey = () => redisKeys.cardDrag(fixture.projectId, fixture.cardId);

    const joinProject = async (client: Client) => {
      client.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(client, `project:${fixture.projectId}`, true);
    };

    const dragStart = (client: Client, projectId = fixture.projectId) =>
      client
        .timeout(3000)
        .emitWithAck('card:dragStart', { projectId, cardId: fixture.cardId });

    afterEach(async () => {
      await redis.getClient().del(lockKey());
    });

    it('A 取得鎖 → 其他人收到開始、A 自己收不到；B 拿不到；A 結束後其他人收到結束，B 可以取得', async () => {
      const ownerCookie = await login('owner');
      const tabA = await connect(ownerCookie);
      const tabB = await connect(ownerCookie);
      const viewer = await connect(await login('viewer'));
      await Promise.all([tabA, tabB, viewer].map(joinProject));
      const receivedByA = recordEvents(tabA);

      const started = nextEvent(viewer, 'board:cardDragStarted');
      await expect(dragStart(tabA)).resolves.toEqual({ status: 'acquired' });
      await expect(started).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(redis.getClient().get(lockKey())).resolves.toBe(tabA.id);

      await expect(dragStart(tabB)).resolves.toEqual({ status: 'locked' });

      const ended = nextEvent(viewer, 'board:cardDragEnded');
      tabA.emit('card:dragEnd', {
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(ended).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(redis.getClient().exists(lockKey())).resolves.toBe(0);
      // socket.to(room) excludes the sender: A never hears about its own drag.
      expect(receivedByA).toEqual([]);

      const startedForA = nextEvent(tabA, 'board:cardDragStarted');
      await expect(dragStart(tabB)).resolves.toEqual({ status: 'acquired' });
      // Same user, different tab: A is another connection, so it is notified (§8.2).
      await expect(startedForA).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
    });

    it('VIEWER 拿不到鎖（Q17），其他人不會收到開始', async () => {
      const owner = await connect(await login('owner'));
      const viewer = await connect(await login('viewer'));
      await Promise.all([owner, viewer].map(joinProject));
      const receivedByOwner = recordEvents(owner);

      await expect(dragStart(viewer)).resolves.toEqual({ status: 'locked' });
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(receivedByOwner).toEqual([]);
      await expect(redis.getClient().exists(lockKey())).resolves.toBe(0);
    });

    it('沒有進入該專案時拿不到鎖', async () => {
      const owner = await connect(await login('owner'));

      await expect(dragStart(owner)).resolves.toEqual({ status: 'locked' });
      await expect(redis.getClient().exists(lockKey())).resolves.toBe(0);
    });

    it('持有鎖的連線斷線：釋放鎖，其他人收到結束', async () => {
      const ownerCookie = await login('owner');
      const tabA = await connect(ownerCookie);
      const viewer = await connect(await login('viewer'));
      await Promise.all([tabA, viewer].map(joinProject));
      await expect(dragStart(tabA)).resolves.toEqual({ status: 'acquired' });

      const ended = nextEvent(viewer, 'board:cardDragEnded');
      tabA.disconnect();

      await expect(ended).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(redis.getClient().exists(lockKey())).resolves.toBe(0);
    });
  });

  describe('輪轉後登出（socketio-auth.md §7.2）', () => {
    /** Makes the next HTTP request rotate this session (normally after 15 minutes). */
    const forceRotation = async (cookie: string) => {
      const rawId = cookie.slice('sessionId='.length);
      const hash = createHash('sha256').update(rawId).digest('hex');
      await redis.getClient().hSet(redisKeys.session(hash), 'rotateAtMs', '1');
    };

    it('A 連線 → HTTP 輪轉成 B → 以 B 登出：A 的 Socket 被斷開，A、B 都不能再連線；同使用者的另一次登入不受影響', async () => {
      const cookieA = await login('viewer');
      const otherLogin = await login('viewer');
      const socketA = await connect(cookieA);
      const otherSocket = await connect(otherLogin);

      await forceRotation(cookieA);
      const rotated = await request(app.getHttpServer())
        .get('/user/userInfo')
        .set('Cookie', cookieA)
        .expect(200);
      const cookieB = sessionCookieFrom(rotated.headers['set-cookie']);
      expect(cookieB).not.toBe(cookieA);

      const disconnected = new Promise<string>((resolve) =>
        socketA.once('disconnect', resolve),
      );
      await request(app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', cookieB)
        .expect(200);

      expect(await disconnected).toBe('io server disconnect');
      await expect(connect(cookieA)).rejects.toThrow();
      await expect(connect(cookieB)).rejects.toThrow();
      expect(otherSocket.connected).toBe(true);
    });
  });

  describe('重設密碼撤銷 Socket', () => {
    let worker: TestingModule;
    const pendingResetLinks = new Map<string, (url: string) => void>();

    const deferred = <T>() => {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((settle) => {
        resolve = settle;
      });
      return { promise, resolve };
    };

    const waitFor = async <T>(operation: Promise<T>, description: string) => {
      const timer = new AbortController();
      try {
        return await Promise.race([
          operation,
          delay(5000, undefined, { signal: timer.signal }).then(() => {
            throw new Error(`等候逾時：${description}`);
          }),
        ]);
      } finally {
        timer.abort();
      }
    };

    beforeAll(async () => {
      worker = await Test.createTestingModule({ imports: [WorkerModule] })
        .overrideProvider(EmailService)
        .useValue({
          sendVerifyEmail: () => Promise.resolve(),
          sendPasswordChangedEmail: () => Promise.resolve(),
          sendPasswordResetEmail: (email: string, url: string) => {
            pendingResetLinks.get(email)?.(url);
            return Promise.resolve();
          },
        })
        .compile();
      await worker.init();
    });

    afterAll(async () => {
      await worker?.close();
    });

    const prepareReset = async () => {
      const credentials = {
        email: `socket-reset-${randomUUID()}@example.com`,
        password: 'test-password',
      };
      const http = request(app.getHttpServer());
      await http
        .post('/auth/signup')
        .send({ ...credentials, name: 'Socket reset test' })
        .expect(201);
      await verifyTestUser(app, credentials.email);
      const { id: userId } = await prisma.user.findUniqueOrThrow({
        where: { email: credentials.email },
        select: { id: true },
      });
      const link = deferred<string>();
      pendingResetLinks.set(credentials.email, link.resolve);
      try {
        await http
          .post('/auth/forgot-password')
          .send({ email: credentials.email })
          .expect(202);
        const url = await waitFor(link.promise, 'Worker 寄出重設信');
        const token = new URL(url).pathname.slice('/resetPassword/'.length);
        return { credentials, token, userRoom: `user:${userId}`, userId };
      } finally {
        pendingResetLinks.delete(credentials.email);
      }
    };

    const nextDisconnect = (client: Client) =>
      new Promise<string>((resolve) => client.once('disconnect', resolve));

    it('重設後同帳號的兩個裝置都斷線，新密碼登入後可重新連線', async () => {
      // Arrange
      const { credentials, token, userRoom } = await prepareReset();
      const firstCookie = await loginWithCredentials(credentials);
      const secondCookie = await loginWithCredentials(credentials);
      expect(firstCookie).not.toBe(secondCookie);
      const [first, second, otherAccount] = await Promise.all([
        connect(firstCookie),
        connect(secondCookie),
        login('outsider').then(connect),
      ]);
      await Promise.all([
        waitForRoom(first, userRoom, true),
        waitForRoom(second, userRoom, true),
      ]);
      const disconnected = Promise.all([
        nextDisconnect(first),
        nextDisconnect(second),
      ]);
      const newPassword = 'new-password-123';

      // Act
      const response = await request(app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, password: newPassword });

      // Assert
      expect(response.status).toBe(200);
      await expect(waitFor(disconnected, '兩個舊裝置斷線')).resolves.toEqual([
        'io server disconnect',
        'io server disconnect',
      ]);
      await expect(serverIo.in(userRoom).fetchSockets()).resolves.toHaveLength(
        0,
      );
      expect(otherAccount.connected).toBe(true);

      const newCookie = await loginWithCredentials({
        email: credentials.email,
        password: newPassword,
      });
      const reconnected = await connect(newCookie);
      await waitForRoom(reconnected, userRoom, true);
      expect(reconnected.connected).toBe(true);
    });

    it('重設拒絕已通過首次驗證、尚未登記的舊 Socket 握手', async () => {
      // Arrange
      const { credentials, token, userId, userRoom } = await prepareReset();
      const cookie = await loginWithCredentials(credentials);
      const sessionId = cookie.slice('sessionId='.length);
      const sessionService = app.get(SessionService);
      const authenticate = sessionService.authenticateSocketSession.bind(
        sessionService,
      ) as SessionService['authenticateSocketSession'];
      const firstValidation = deferred<string | undefined>();
      const finishHandshake = deferred<void>();
      const validation = jest
        .spyOn(sessionService, 'authenticateSocketSession')
        .mockImplementationOnce(async (id) => {
          const result = await authenticate(id);
          firstValidation.resolve(result?.userId);
          // 暫停在第一次 Redis 驗證完成後，Socket middleware 尚未登記連線。
          await finishHandshake.promise;
          return result;
        });

      try {
        const outcome = connect(cookie).catch((error: unknown) => error);
        await expect(
          waitFor(firstValidation.promise, '首次 Socket 驗證'),
        ).resolves.toBe(userId);
        await expect(
          serverIo.in(userRoom).fetchSockets(),
        ).resolves.toHaveLength(0);

        // Act
        const response = await request(app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password: 'new-password-123' });
        finishHandshake.resolve();

        // Assert
        expect(response.status).toBe(200);
        await expect(
          waitFor(outcome, '舊 Socket 握手遭拒'),
        ).resolves.toMatchObject({
          message: '登入已失效，請重新登入',
        });
        expect(validation.mock.calls).toEqual([[sessionId], [sessionId]]);
        await expect(
          serverIo.in(userRoom).fetchSockets(),
        ).resolves.toHaveLength(0);
      } finally {
        finishHandshake.resolve();
        validation.mockRestore();
      }
    });
  });
});
