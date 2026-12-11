import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { Server } from 'socket.io';
import {
  io as connectClient,
  type Socket as ClientSocket,
} from 'socket.io-client';
import type {
  CardDragStartAck,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@kanban/contracts/socket';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { LoginRequest } from '@kanban/contracts/auth';
import type { CardMutationResult } from '@kanban/contracts/board';
import { AppModule } from '../src/app.module';
import { EmailService } from '../src/infrastructure/email/email.service';
import { PrismaService } from '../src/infrastructure/prisma/prisma.service';
import { RateLimitService } from '../src/infrastructure/redis/rateLimit.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { redisKeys } from '../src/infrastructure/redis/redis.keys';
import { SessionService } from '../src/modules/session/session.service';
import { SocketService } from '../src/modules/socket/socket.service';
import { UserService } from '../src/modules/user/user.service';
import { WorkerModule } from '../src/worker/worker.module';
import { verifyTestUser } from './helpers/verify-test-user';

type Client = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

interface ApiInstance {
  app: INestApplication<App>;
  baseUrl: string;
  io: Server;
}

/**
 * Multi-Instance E2E (docs/architecture/multi-instance.md §8.2):
 * boots two independent NestJS API instances (appA, appB) backed by the same
 * isolated PostgreSQL and Redis to verify cross-instance broadcasts, drag locks,
 * logout family revocation, password-reset disconnect + handshake race, and
 * distributed Redis account locking.
 */
describe('Multi-Instance (e2e)', () => {
  jest.setTimeout(60000);

  let instanceA: ApiInstance;
  let instanceB: ApiInstance;
  let worker: TestingModule;
  let prisma: PrismaService;
  let redis: RedisService;
  const openClients: Client[] = [];
  const pendingResetLinks = new Map<string, (url: string) => void>();

  const users = {
    owner: { email: '', password: 'ownerowner', name: 'multi owner', id: '' },
    editor: {
      email: '',
      password: 'editoreditor',
      name: 'multi editor',
      id: '',
    },
    invitee: {
      email: '',
      password: 'inviteeinvitee',
      name: 'multi invitee',
      id: '',
    },
  };
  type UserKey = keyof typeof users;

  const fixture = {
    workspaceId: '',
    projectId: '',
    columnAId: '',
    columnBId: '',
    cardId: '',
  };

  // ---- helpers ----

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

  const bootApiInstance = async (): Promise<ApiInstance> => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = module.createNestApplication<INestApplication<App>>();
    await app.listen(0);
    const httpServer = app.getHttpServer() as unknown as HttpServer;
    const socketService = app.get(SocketService);
    await socketService.initialize(httpServer);
    const io = (socketService as unknown as { io: Server }).io;
    const baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    return { app, baseUrl, io };
  };

  const sessionCookieFrom = (header: string | string[] | undefined): string => {
    const cookies = Array.isArray(header) ? header : header ? [header] : [];
    const session = cookies.find((cookie) => cookie.startsWith('sessionId='));
    if (!session) throw new Error('response did not set a sessionId cookie');
    return session.split(';')[0];
  };

  const loginOn = async (
    instance: ApiInstance,
    { email, password }: LoginRequest,
  ): Promise<string> => {
    const response = await request(instance.app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return sessionCookieFrom(response.headers['set-cookie']);
  };

  const connectTo = (instance: ApiInstance, cookie?: string): Promise<Client> =>
    new Promise((resolve, reject) => {
      const client: Client = connectClient(instance.baseUrl, {
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        extraHeaders: cookie ? { Cookie: cookie } : {},
      });
      openClients.push(client);
      client.once('connect', () => resolve(client));
      client.once('connect_error', reject);
    });

  const waitForRoom = async (
    instance: ApiInstance,
    client: Client,
    room: string,
    expected: boolean,
  ) => {
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const [serverSocket] = await instance.io.in(client.id!).fetchSockets();
      const joined = new Set(serverSocket?.rooms ?? []).has(room);
      if (joined === expected) return;
      await delay(25);
    }
    throw new Error(`${room} membership did not become ${expected}`);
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

  const nextDisconnect = (client: Client) =>
    new Promise<string>((resolve) => client.once('disconnect', resolve));

  const prepareResetAccount = async () => {
    const credentials = {
      email: `multi-reset-${randomUUID()}@example.com`,
      password: 'test-password',
    };
    const httpA = request(instanceA.app.getHttpServer());
    await httpA
      .post('/auth/signup')
      .send({ ...credentials, name: 'Multi reset user' })
      .expect(201);
    await verifyTestUser(instanceA.app, credentials.email);
    const { id: userId } = await prisma.user.findUniqueOrThrow({
      where: { email: credentials.email },
      select: { id: true },
    });

    const link = deferred<string>();
    pendingResetLinks.set(credentials.email, link.resolve);
    try {
      await httpA
        .post('/auth/forgot-password')
        .send({ email: credentials.email })
        .expect(202);
      const url = await waitFor(link.promise, 'Worker 寄出重設信');
      const token = new URL(url).pathname.slice('/resetPassword/'.length);
      return { credentials, token, userId, userRoom: `user:${userId}` };
    } finally {
      pendingResetLinks.delete(credentials.email);
    }
  };

  // ---- lifecycle ----

  beforeAll(async () => {
    if (process.env.E2E_ENV !== 'true') {
      throw new Error('只能使用隔離的 E2E 環境');
    }

    [instanceA, instanceB] = await Promise.all([
      bootApiInstance(),
      bootApiInstance(),
    ]);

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

    prisma = instanceA.app.get(PrismaService);
    redis = instanceA.app.get(RedisService);

    for (const key of Object.keys(users) as UserKey[]) {
      const user = users[key];
      user.email = `multi-${key}-${randomUUID()}@example.com`;
      await request(instanceA.app.getHttpServer())
        .post('/auth/signup')
        .send({ email: user.email, password: user.password, name: user.name })
        .expect(201);
      await verifyTestUser(instanceA.app, user.email);
      user.id = (
        await prisma.user.findUniqueOrThrow({ where: { email: user.email } })
      ).id;
    }

    const workspace = await prisma.workspace.create({
      data: {
        name: 'Multi workspace',
        createdById: users.owner.id,
        members: {
          create: [
            { userId: users.owner.id, role: 'OWNER' },
            { userId: users.editor.id, role: 'MEMBER' },
          ],
        },
      },
    });
    const project = await prisma.project.create({
      data: {
        workspaceId: workspace.id,
        name: 'Multi project',
        createdById: users.owner.id,
        members: {
          create: [
            { userId: users.owner.id, role: 'OWNER' },
            { userId: users.editor.id, role: 'EDITOR' },
          ],
        },
        boardColumns: {
          create: [
            { title: 'Todo', colorKey: 'coral', position: 1024 },
            { title: 'Doing', colorKey: 'blue', position: 2048 },
          ],
        },
      },
      include: { boardColumns: { orderBy: { position: 'asc' } } },
    });
    const card = await prisma.card.create({
      data: {
        columnId: project.boardColumns[0].id,
        title: 'Multi card',
        position: 1024,
        createdById: users.owner.id,
      },
    });

    Object.assign(fixture, {
      workspaceId: workspace.id,
      projectId: project.id,
      columnAId: project.boardColumns[0].id,
      columnBId: project.boardColumns[1].id,
      cardId: card.id,
    });
  });

  afterEach(async () => {
    for (const client of openClients.splice(0)) {
      client.disconnect();
    }
    await redis
      .getClient()
      .del(redisKeys.cardDrag(fixture.projectId, fixture.cardId));
  });

  afterAll(async () => {
    await worker?.close();
    await Promise.all([instanceA?.app.close(), instanceB?.app.close()]);
  });

  // ---- 1. Board 跨台廣播 ----

  describe('Board 跨實例廣播', () => {
    it('Client 連 appA，透過 appB 編輯與移動卡片，appA 收到連續 boardRevision 事件', async () => {
      // Arrange
      const ownerCookie = await loginOn(instanceA, users.owner);
      const editorCookie = await loginOn(instanceB, users.editor);
      const clientOnA = await connectTo(instanceA, ownerCookie);
      clientOnA.emit('project:into', { projectId: fixture.projectId });
      await waitForRoom(
        instanceA,
        clientOnA,
        `project:${fixture.projectId}`,
        true,
      );
      const cardBefore = await prisma.card.findUniqueOrThrow({
        where: { id: fixture.cardId },
      });

      // Act 1: 經由 appB 編輯卡片
      const updatedEvent = nextEvent(clientOnA, 'board:cardUpdated');
      const updateRes = await request(instanceB.app.getHttpServer())
        .patch('/board/updateCard')
        .set('Cookie', editorCookie)
        .send({
          cardId: fixture.cardId,
          title: 'Cross-instance title',
          expectedVersion: cardBefore.version,
        })
        .expect(200);
      const updateBody = updateRes.body as ApiResponse<CardMutationResult>;

      // Assert 1
      await expect(updatedEvent).resolves.toEqual({
        projectId: fixture.projectId,
        ...updateBody.data,
      });

      // Act 2: 經由 appB 移動卡片到第二欄
      const movedEvent = nextEvent(clientOnA, 'board:cardMoved');
      const moveRes = await request(instanceB.app.getHttpServer())
        .patch('/board/moveCard')
        .set('Cookie', editorCookie)
        .send({
          cardId: fixture.cardId,
          toColumnId: fixture.columnBId,
          afterCardId: null,
        })
        .expect(200);
      const moveBody = moveRes.body as ApiResponse<CardMutationResult>;

      // Assert 2: 跨台事件與 boardRevision 連續遞增
      const movedPayload = await movedEvent;
      expect(movedPayload).toEqual({
        projectId: fixture.projectId,
        ...moveBody.data,
      });
      expect(
        BigInt(movedPayload.boardRevision) -
          BigInt(updateBody.data!.boardRevision),
      ).toBe(1n);
    });
  });

  // ---- 2. 卡片拖曳鎖跨台互斥與廣播 ----

  describe('卡片拖曳鎖跨實例互斥與廣播', () => {
    const dragStart = (client: Client) =>
      client.timeout(3000).emitWithAck('card:dragStart', {
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      }) as Promise<CardDragStartAck>;

    it('appA 取得拖曳鎖時 appB 收到開始並被拒搶鎖；appA 斷線時 appB 收到結束並釋放 Redis 鎖', async () => {
      // Arrange
      const ownerCookie = await loginOn(instanceA, users.owner);
      const editorCookie = await loginOn(instanceB, users.editor);
      const clientOnA = await connectTo(instanceA, ownerCookie);
      const clientOnB = await connectTo(instanceB, editorCookie);
      clientOnA.emit('project:into', { projectId: fixture.projectId });
      clientOnB.emit('project:into', { projectId: fixture.projectId });
      await Promise.all([
        waitForRoom(instanceA, clientOnA, `project:${fixture.projectId}`, true),
        waitForRoom(instanceB, clientOnB, `project:${fixture.projectId}`, true),
      ]);

      // Act 1: appA 取得鎖
      const startedOnB = nextEvent(clientOnB, 'board:cardDragStarted');
      const ackA = await dragStart(clientOnA);

      // Assert 1: appB 收到開始事件，且在 appB 搶鎖回 locked
      expect(ackA).toEqual({ status: 'acquired' });
      await expect(startedOnB).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(dragStart(clientOnB)).resolves.toEqual({ status: 'locked' });

      // Act 2: appA 連線中斷
      const endedOnB = nextEvent(clientOnB, 'board:cardDragEnded');
      clientOnA.disconnect();

      // Assert 2: appB 收到結束事件，且 Redis 鎖已清除
      await expect(endedOnB).resolves.toEqual({
        projectId: fixture.projectId,
        cardId: fixture.cardId,
      });
      await expect(
        redis
          .getClient()
          .exists(redisKeys.cardDrag(fixture.projectId, fixture.cardId)),
      ).resolves.toBe(0);
    });
  });

  // ---- 3. Notification & Workspace 異動跨台推播 ----

  describe('Notification 與 Workspace 異動跨實例推播', () => {
    it('邀請與接受邀請打在 appB，連在 appA 的受邀者與工作區成員皆收到即時推播', async () => {
      // Arrange
      const ownerCookie = await loginOn(instanceB, users.owner);
      const inviteeCookie = await loginOn(instanceB, users.invitee);
      const ownerOnA = await connectTo(instanceA, ownerCookie);
      const inviteeOnA = await connectTo(instanceA, inviteeCookie);
      ownerOnA.emit('workspace:into', { workspaceId: fixture.workspaceId });
      await Promise.all([
        waitForRoom(
          instanceA,
          ownerOnA,
          `workspace:${fixture.workspaceId}`,
          true,
        ),
        waitForRoom(instanceA, inviteeOnA, `user:${users.invitee.id}`, true),
      ]);

      // Act 1: 透過 appB 發送邀請
      const notificationOnA = nextEvent(inviteeOnA, 'notification:created');
      await request(instanceB.app.getHttpServer())
        .post('/workspaceInvitation/invite')
        .set('Cookie', ownerCookie)
        .send({
          workspaceId: fixture.workspaceId,
          email: users.invitee.email,
        })
        .expect(201);

      // Assert 1: 連在 appA 的受邀者收到邀請通知
      const notification = await notificationOnA;
      expect(notification.type).toBe('WORKSPACE_INVITED');
      expect(notification.resourceId).toBeTruthy();

      // Act 2: 透過 appB 接受邀請
      const memberChangedOnA = nextEvent(ownerOnA, 'workspace:memberChanged');
      await request(instanceB.app.getHttpServer())
        .post('/workspaceInvitation/accept')
        .set('Cookie', inviteeCookie)
        .send({ invitationId: notification.resourceId })
        .expect(200);

      // Assert 2: 連在 appA 的 Workspace 成員收到異動訊號
      await expect(memberChangedOnA).resolves.toEqual({
        workspaceId: fixture.workspaceId,
      });
    });
  });

  // ---- 4. 輪轉後登出跨台斷線（§7.2） ----

  describe('輪轉後登出跨實例斷線（socketio-auth.md §7.2）', () => {
    it('Socket 連 appA → 經由 appB 輪轉並登出 → appA 連線被斷開，另一登入家族不受影響', async () => {
      // Arrange
      const cookieA = await loginOn(instanceA, users.editor);
      const otherLoginCookie = await loginOn(instanceB, users.editor);
      const socketOnA = await connectTo(instanceA, cookieA);
      const otherSocketOnB = await connectTo(instanceB, otherLoginCookie);

      const rawIdA = cookieA.slice('sessionId='.length);
      const hashA = createHash('sha256').update(rawIdA).digest('hex');
      await redis.getClient().hSet(redisKeys.session(hashA), 'rotateAtMs', '1');

      // 經由 appB 觸發 Session 輪轉成 B
      const rotated = await request(instanceB.app.getHttpServer())
        .get('/user/userInfo')
        .set('Cookie', cookieA)
        .expect(200);
      const cookieB = sessionCookieFrom(rotated.headers['set-cookie']);
      expect(cookieB).not.toBe(cookieA);

      // Act: 經由 appB 以新 Cookie B 登出
      const disconnectedA = nextDisconnect(socketOnA);
      await request(instanceB.app.getHttpServer())
        .post('/auth/logout')
        .set('Cookie', cookieB)
        .expect(200);

      // Assert: appA 上的既有 Socket 立即被斷開，A/B 都不能重連，appB 上的另一登入仍連線
      await expect(waitFor(disconnectedA, 'appA 舊連線斷開')).resolves.toBe(
        'io server disconnect',
      );
      await expect(connectTo(instanceA, cookieA)).rejects.toThrow();
      await expect(connectTo(instanceB, cookieB)).rejects.toThrow();
      expect(otherSocketOnB.connected).toBe(true);
    });
  });

  // ---- 5. 忘記密碼跨台全裝置撤銷 + 跨台帳號鎖 ----

  describe('忘記密碼跨實例撤銷與跨實例帳號鎖', () => {
    it('重設密碼打在 appB，同時斷開連在 appA 與 appB 的舊裝置，其他帳號不受影響', async () => {
      // Arrange
      const { credentials, token, userRoom } = await prepareResetAccount();
      const deviceACookie = await loginOn(instanceA, credentials);
      const deviceBCookie = await loginOn(instanceB, credentials);
      const otherUserCookie = await loginOn(instanceA, users.owner);

      const socketOnA = await connectTo(instanceA, deviceACookie);
      const socketOnB = await connectTo(instanceB, deviceBCookie);
      const otherUserOnA = await connectTo(instanceA, otherUserCookie);
      await Promise.all([
        waitForRoom(instanceA, socketOnA, userRoom, true),
        waitForRoom(instanceB, socketOnB, userRoom, true),
      ]);

      const bothDisconnected = Promise.all([
        nextDisconnect(socketOnA),
        nextDisconnect(socketOnB),
      ]);
      const newPassword = 'new-multi-password';

      // Act: 透過 appB 送出重設密碼
      const response = await request(instanceB.app.getHttpServer())
        .post('/auth/reset-password')
        .send({ token, password: newPassword });

      // Assert
      expect(response.status).toBe(200);
      await expect(
        waitFor(bothDisconnected, 'appA 與 appB 舊裝置皆斷線'),
      ).resolves.toEqual(['io server disconnect', 'io server disconnect']);
      expect(otherUserOnA.connected).toBe(true);

      const newCookie = await loginOn(instanceA, {
        email: credentials.email,
        password: newPassword,
      });
      const reconnectedOnA = await connectTo(instanceA, newCookie);
      await waitForRoom(instanceA, reconnectedOnA, userRoom, true);
      expect(reconnectedOnA.connected).toBe(true);
    });

    it('重設密碼打在 appB，能拒絕在 appA 剛通過首次驗證、尚未完成登記的舊 Socket 握手', async () => {
      // Arrange
      const { credentials, token, userId, userRoom } =
        await prepareResetAccount();
      const cookie = await loginOn(instanceA, credentials);
      const sessionServiceA = instanceA.app.get(SessionService);
      const originalAuth =
        SessionService.prototype.authenticateSocketSession.bind(
          sessionServiceA,
        ) as SessionService['authenticateSocketSession'];
      const firstValidationDone = deferred<string | undefined>();
      const releaseHandshake = deferred<void>();
      const spy = jest
        .spyOn(sessionServiceA, 'authenticateSocketSession')
        .mockImplementationOnce(async (sessionId) => {
          const result = await originalAuth(sessionId);
          firstValidationDone.resolve(result?.userId);
          await releaseHandshake.promise;
          return result;
        });

      try {
        const connectOutcome = connectTo(instanceA, cookie).catch(
          (error: unknown) => error,
        );
        await expect(
          waitFor(firstValidationDone.promise, 'appA 首次握手驗證'),
        ).resolves.toBe(userId);

        // Act: 透過 appB 完成重設密碼，接著放行 appA 握手
        const response = await request(instanceB.app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password: 'new-multi-password' });
        releaseHandshake.resolve();

        // Assert
        expect(response.status).toBe(200);
        await expect(
          waitFor(connectOutcome, 'appA 舊握手遭拒'),
        ).resolves.toMatchObject({
          message: '登入已失效，請重新登入',
        });
        await expect(
          instanceA.io.in(userRoom).fetchSockets(),
        ).resolves.toHaveLength(0);
      } finally {
        releaseHandshake.resolve();
        spy.mockRestore();
      }
    });

    it('跨實例帳號鎖：appA 登入過 bcrypt 後遇到 appB 重設密碼，appA 回 401 且不簽發 Session', async () => {
      // Arrange
      const { credentials, token } = await prepareResetAccount();
      const rateLimitA = instanceA.app.get(RateLimitService);
      const originalRefund = RateLimitService.prototype.refundLogin.bind(
        rateLimitA,
      ) as RateLimitService['refundLogin'];
      const passedBcrypt = deferred<void>();
      const releaseLogin = deferred<void>();
      const refundSpy = jest
        .spyOn(rateLimitA, 'refundLogin')
        .mockImplementationOnce(async (email, ip) => {
          await originalRefund(email, ip);
          passedBcrypt.resolve();
          await releaseLogin.promise;
        });

      try {
        // Act: appA 先登入（驗過舊密碼後停在進鎖前），接著 appB 重設密碼，最後放行 appA
        const pendingLogin = request(instanceA.app.getHttpServer())
          .post('/auth/login')
          .send(credentials)
          .then((res) => res);
        await waitFor(passedBcrypt.promise, 'appA 登入通過 bcrypt');

        await request(instanceB.app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password: 'new-multi-password' })
          .expect(200);
        releaseLogin.resolve();

        const loginRes = await waitFor(pendingLogin, 'appA 登入回應');

        // Assert
        expect(loginRes.status).toBe(401);
        expect(loginRes.headers['set-cookie']).toBeUndefined();
      } finally {
        releaseLogin.resolve();
        refundSpy.mockRestore();
      }
    });

    it('跨實例帳號鎖逾時：appB 持鎖超過 2 秒時，appA 同帳號登入回 503 且不簽發 Session', async () => {
      // Arrange
      const { credentials, token } = await prepareResetAccount();
      const userServiceB = instanceB.app.get(UserService);
      const originalUpdate =
        UserService.prototype.updatePasswordIfUnchanged.bind(
          userServiceB,
        ) as UserService['updatePasswordIfUnchanged'];
      const lockHeldOnB = deferred<void>();
      const releaseResetOnB = deferred<void>();
      const updateSpy = jest
        .spyOn(userServiceB, 'updatePasswordIfUnchanged')
        .mockImplementationOnce(async (...args) => {
          lockHeldOnB.resolve();
          await releaseResetOnB.promise;
          return originalUpdate(...args);
        });

      try {
        const pendingReset = request(instanceB.app.getHttpServer())
          .post('/auth/reset-password')
          .send({ token, password: 'new-multi-password' })
          .then((res) => res);
        await waitFor(lockHeldOnB.promise, 'appB 持有 Redis 帳號鎖');

        // Act: appA 嘗試登入同帳號，等待 Redis 鎖達 2 秒上限
        const startedAt = performance.now();
        const loginRes = await request(instanceA.app.getHttpServer())
          .post('/auth/login')
          .send(credentials);
        const elapsedMs = performance.now() - startedAt;

        releaseResetOnB.resolve();
        const resetRes = await waitFor(pendingReset, 'appB 重設完成');

        // Assert
        expect(loginRes.status).toBe(503);
        expect((loginRes.body as ApiResponse<null>).code).toBe(
          ApiCode.RequestError,
        );
        expect(loginRes.headers['set-cookie']).toBeUndefined();
        expect(elapsedMs).toBeGreaterThanOrEqual(1_900);
        expect(resetRes.status).toBe(200);
      } finally {
        releaseResetOnB.resolve();
        updateSpy.mockRestore();
      }
    });
  });

  // ---- 5. 專案成員跨實例驅逐與降級 ----

  describe('專案成員跨實例驅逐與角色變更', () => {
    const createIsolatedProject = async () => {
      const project = await prisma.project.create({
        data: {
          workspaceId: fixture.workspaceId,
          name: `Multi member project ${randomUUID().slice(0, 6)}`,
          createdById: users.owner.id,
          members: {
            create: [
              { userId: users.owner.id, role: 'OWNER' },
              { userId: users.editor.id, role: 'EDITOR' },
            ],
          },
          boardColumns: {
            create: [{ title: 'Todo', colorKey: 'coral', position: 1024 }],
          },
        },
        include: {
          members: true,
          boardColumns: true,
        },
      });
      const card = await prisma.card.create({
        data: {
          columnId: project.boardColumns[0].id,
          title: 'Drag target card',
          position: 1024,
          createdById: users.owner.id,
        },
      });
      const editorMember = project.members.find(
        (m) => m.userId === users.editor.id,
      )!;
      return {
        projectId: project.id,
        columnId: project.boardColumns[0].id,
        cardId: card.id,
        editorMemberId: editorMember.id,
      };
    };

    it('appA 移除成員時，跨實例釋放 appB 拖曳鎖、將其移出 project room 並推送 memberRemoved', async () => {
      // Arrange
      const { projectId, columnId, cardId, editorMemberId } =
        await createIsolatedProject();
      const ownerCookie = await loginOn(instanceA, users.owner);
      const editorCookie = await loginOn(instanceB, users.editor);
      const ownerSocket = await connectTo(instanceA, ownerCookie);
      const editorSocket = await connectTo(instanceB, editorCookie);
      const projectRoom = `project:${projectId}`;

      ownerSocket.emit('project:into', { projectId });
      editorSocket.emit('project:into', { projectId });
      await Promise.all([
        waitForRoom(instanceA, ownerSocket, projectRoom, true),
        waitForRoom(instanceB, editorSocket, projectRoom, true),
      ]);

      // Editor 在 appB 拿到卡片拖曳鎖
      const dragAck = (await editorSocket
        .timeout(3000)
        .emitWithAck('card:dragStart', {
          projectId,
          cardId,
        })) as CardDragStartAck;
      expect(dragAck.status).toBe('acquired');

      const dragEndedOnOwner = nextEvent(ownerSocket, 'board:cardDragEnded');
      const memberRemovedOnEditor = nextEvent(
        editorSocket,
        'project:memberRemoved',
      );
      const memberChangedOnOwner = nextEvent(
        ownerSocket,
        'project:memberChanged',
      );

      // Act: OWNER 在 appA 移除 editor
      await request(instanceA.app.getHttpServer())
        .post('/project/removeMember')
        .set('Cookie', ownerCookie)
        .send({ projectId, memberId: editorMemberId })
        .expect(200);

      // Assert: 跨實例拖曳鎖釋放、通知到達、editor 已離開 project room
      expect(await waitFor(dragEndedOnOwner, 'owner 收到拖曳鎖解除')).toEqual({
        projectId,
        cardId,
      });
      expect(
        await waitFor(memberRemovedOnEditor, 'editor 收到 memberRemoved'),
      ).toEqual({ projectId, reason: 'removed' });
      expect(
        await waitFor(memberChangedOnOwner, 'owner 收到 memberChanged'),
      ).toEqual({ projectId });
      await waitForRoom(instanceB, editorSocket, projectRoom, false);

      // 後續在該專案新增卡片時，已移出的 editor 不會再收到 board:cardCreated
      let leakedCardEvent = false;
      editorSocket.once('board:cardCreated', () => {
        leakedCardEvent = true;
      });
      const ownerCreatedEvent = nextEvent(ownerSocket, 'board:cardCreated');
      await request(instanceA.app.getHttpServer())
        .post('/board/addCard')
        .set('Cookie', ownerCookie)
        .send({ columnId, title: 'After eviction' })
        .expect(201);
      await waitFor(ownerCreatedEvent, 'owner 收到新增卡片');
      await delay(150);
      expect(leakedCardEvent).toBe(false);
    });

    it('appA 將成員降級為 VIEWER 時，跨實例釋放 appB 拖曳鎖、推播 roleChanged，但保留在 project room', async () => {
      // Arrange
      const { projectId, columnId, cardId, editorMemberId } =
        await createIsolatedProject();
      const ownerCookie = await loginOn(instanceA, users.owner);
      const editorCookie = await loginOn(instanceB, users.editor);
      const ownerSocket = await connectTo(instanceA, ownerCookie);
      const editorSocket = await connectTo(instanceB, editorCookie);
      const projectRoom = `project:${projectId}`;

      ownerSocket.emit('project:into', { projectId });
      editorSocket.emit('project:into', { projectId });
      await Promise.all([
        waitForRoom(instanceA, ownerSocket, projectRoom, true),
        waitForRoom(instanceB, editorSocket, projectRoom, true),
      ]);

      const dragAck = (await editorSocket
        .timeout(3000)
        .emitWithAck('card:dragStart', {
          projectId,
          cardId,
        })) as CardDragStartAck;
      expect(dragAck.status).toBe('acquired');

      const dragEndedOnOwner = nextEvent(ownerSocket, 'board:cardDragEnded');
      const roleChangedOnEditor = nextEvent(
        editorSocket,
        'project:roleChanged',
      );

      // Act: OWNER 在 appA 將 editor 降級為 VIEWER
      await request(instanceA.app.getHttpServer())
        .patch('/project/updateMemberRole')
        .set('Cookie', ownerCookie)
        .send({ projectId, memberId: editorMemberId, role: 'VIEWER' })
        .expect(200);

      // Assert
      expect(await waitFor(dragEndedOnOwner, 'owner 收到拖曳鎖解除')).toEqual({
        projectId,
        cardId,
      });
      expect(
        await waitFor(roleChangedOnEditor, 'editor 收到 roleChanged'),
      ).toEqual({ projectId, role: 'VIEWER' });
      await waitForRoom(instanceB, editorSocket, projectRoom, true);

      // 降為 VIEWER 後仍留在 room，應照常收到新卡片廣播
      const viewerCardEvent = nextEvent(editorSocket, 'board:cardCreated');
      await request(instanceA.app.getHttpServer())
        .post('/board/addCard')
        .set('Cookie', ownerCookie)
        .send({ columnId, title: 'Visible to viewer' })
        .expect(201);
      const received = await waitFor(viewerCardEvent, 'viewer 收到新增卡片');
      expect(received.card.title).toBe('Visible to viewer');
    });
  });
});
