import {
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import type { AppConfig } from '@/config';
import {
  type BoardEventPayloads,
  type ServerToClientEvents,
  type ClientToServerEvents,
  type CardDragPayload,
  CARD_DRAG_LOCK_TTL_MS,
  CardDragAckStatus,
  type ProjectMemberRemovedPayload,
  type ProjectRoleChangedPayload,
} from '@kanban/contracts/socket';
import { createAdapter } from '@socket.io/redis-adapter';
import { SessionService } from '@/modules/session/session.service';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
import type { PublicNotification } from '@kanban/contracts/notification';
import { LOG_EVENTS } from '@/common/constants/logEvents';
import { SocketRepository } from './socket.repository';
import { RedisLockService } from '@/infrastructure/redis/redisLock.service';
import {
  RedisService,
  type SocketAdapterRedisClients,
} from '@/infrastructure/redis/redis.service';
import { redisKeys } from '@/infrastructure/redis/redis.keys';

const DISCONNECT_USER_BROADCAST_TIMEOUT_MS = 1_000;
interface InterServerEvents {
  'auth:disconnectUser': (userId: string, ack: (ok: true) => void) => void;
  'project:evictUser': (
    payload: { userId: string; projectId: string },
    ack: (ok: true) => void,
  ) => void;
  'project:releaseDragLock': (
    payload: { userId: string; projectId: string },
    ack: (ok: true) => void,
  ) => void;
}

interface SocketData {
  userId: string;
  familyId: string;
  targetWorkspaceId: string | null;
  targetProjectId: string | null;
  draggingCard: { projectId: string; cardId: string } | null;
}
type AccountSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

@Injectable()
export class SocketService implements OnModuleDestroy {
  private io: Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  > | null = null;
  private adapterClients: SocketAdapterRedisClients | null = null;
  private readonly logger = new Logger(SocketService.name);
  private readonly socketsByUser = new Map<string, Set<AccountSocket>>();
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly sessionService: SessionService,
    private readonly socketRepository: SocketRepository,
    private readonly redisLockService: RedisLockService,
    private readonly redisService: RedisService,
  ) {}

  // #region room
  /** 取得user room */
  private getUserRoom = (userId: string): string => `user:${userId}`;
  /** 取得workspace room */
  private getWorkspaceRoom = (workspaceId: string): string =>
    `workspace:${workspaceId}`;
  /** 取得project room */
  private getProjectRoom = (projectId: string): string =>
    `project:${projectId}`;
  /** 取得family room */
  private getFamilyRoom = (familyId: string) => `family:${familyId}`;
  // #endregion

  /** 初始化 Socket.IO Server、掛載 Redis Adapter、驗證 middleware 與事件監聽。 */
  async initialize(httpServer: HttpServer): Promise<void> {
    if (this.io) {
      return;
    }
    const frontendURL = this.configService.get('app.frontendUrl', {
      infer: true,
    });
    const adapterClients = this.redisService.createSocketAdapterClients();

    try {
      await Promise.all([
        adapterClients.pubClient.connect(),
        adapterClients.subClient.connect(),
      ]);
    } catch (error) {
      await this.closeAdapterClients(adapterClients);
      throw error;
    }
    this.adapterClients = adapterClients;

    this.io = new Server<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >(httpServer, {
      cors: {
        origin: frontendURL,
        credentials: true,
      },
      adapter: createAdapter(
        adapterClients.pubClient,
        adapterClients.subClient,
        {
          requestsTimeout: DISCONNECT_USER_BROADCAST_TIMEOUT_MS,
        },
      ),
    });
    // socket middleware
    this.io.use((socket, next) => {
      void this.authenticateAndTrackSocket(socket)
        .then(() => next())
        .catch((error: unknown) => {
          next(error instanceof Error ? error : new Error('Socket 驗證失敗'));
        });
    });
    // 連線
    this.io.on('connection', async (socket) => {
      await socket.join(this.getUserRoom(socket.data.userId));
      await socket.join(this.getFamilyRoom(socket.data.familyId));
      this.logger.log(
        {
          event: LOG_EVENTS.socketConnectionConnected,
          userId: socket.data.userId,
        },
        'Socket 已連線',
      );
      socket.on('demo:echo', (payload) => {
        socket.emit('demo:echoed', {
          text: payload.text,
          serverTime: new Date().toISOString(),
        });
      });
      // 進入工作區
      socket.on('workspace:into', (payload) => {
        socket.data.targetWorkspaceId = payload.workspaceId;
        void this.authenticateWorkspace(socket, payload.workspaceId)
          .then(() => {
            if (payload.workspaceId !== socket.data.targetWorkspaceId) {
              return;
            }
            return socket.join(this.getWorkspaceRoom(payload.workspaceId));
          })
          .catch((error: unknown) => {
            this.logger.warn(
              {
                event: LOG_EVENTS.socketWorkspaceJoinRejected,
                err: error,
                workspaceId: payload.workspaceId,
              },
              '加入工作區失敗',
            );
          });
      });
      // 離開工作區
      socket.on('workspace:leave', (payload) => {
        void socket.leave(this.getWorkspaceRoom(payload.workspaceId));
        if (socket.data.targetWorkspaceId === payload.workspaceId) {
          socket.data.targetWorkspaceId = null;
        }
      });
      // 進入專案
      socket.on('project:into', (payload) => {
        socket.data.targetProjectId = payload.projectId;
        void this.authenticateProject(socket, payload.projectId)
          .then(() => {
            if (payload.projectId !== socket.data.targetProjectId) {
              return;
            }
            return socket.join(this.getProjectRoom(payload.projectId));
          })
          .catch((error: unknown) => {
            this.logger.warn(
              {
                event: LOG_EVENTS.socketProjectJoinRejected,
                err: error,
                projectId: payload.projectId,
              },
              '加入專案失敗',
            );
          });
      });
      // 離開專案
      socket.on('project:leave', (payload) => {
        void socket.leave(this.getProjectRoom(payload.projectId));
        if (socket.data.targetProjectId === payload.projectId) {
          socket.data.targetProjectId = null;
        }
      });
      // 離線
      socket.on('disconnect', () => {
        this.logger.log(
          {
            event: LOG_EVENTS.socketConnectionDisconnected,
            userId: socket.data.userId,
          },
          'Socket 已斷線',
        );
        this.releaseDraggingCard(socket).catch((error: unknown) => {
          this.logger.error(
            {
              event: LOG_EVENTS.socketCardDragLockFailed,
              err: error,
              userId: socket.data.userId,
            },
            '斷線時釋放卡片拖曳鎖失敗',
          );
        });
      });
      // 拖曳卡片開始
      socket.on('card:dragStart', (payload, ack) => {
        if (typeof ack !== 'function') return; // 沒帶 callback 的 emit，直接忽略
        void this.handleCardDragStart(socket, payload) // private async 方法：權限 → 釋放舊鎖 → acquire，回傳 status
          .then((status) => ack({ status }))
          .catch((error: unknown) => {
            this.logger.error(
              {
                event: LOG_EVENTS.socketCardDragLockFailed,
                err: error,
                projectId: payload.projectId,
                cardId: payload.cardId,
              },
              '取得卡片拖曳鎖失敗',
            );
            ack({ status: 'unavailable' });
          });
      });
      // 拖曳卡片結束
      socket.on('card:dragEnd', (payload) => {
        void this.handleCardDragEnd(socket, payload).catch((error: unknown) => {
          this.logger.error(
            {
              event: LOG_EVENTS.socketCardDragLockFailed,
              err: error,
              projectId: payload.projectId,
              cardId: payload.cardId,
            },
            '釋放卡片拖曳鎖失敗',
          );
        });
      });
    });
    this.io.on('auth:disconnectUser', (userId, ack) => {
      this.disconnectUserLocal(userId);
      ack(true);
    });
    this.io.on('project:evictUser', (payload, ack) => {
      void this.evictUserFromProjectLocal(payload.userId, payload.projectId)
        .catch((error: unknown) => {
          this.logger.error(
            {
              event: LOG_EVENTS.socketProjectEvictUserBroadcastFailed,
              err: error,
              userId: payload.userId,
              projectId: payload.projectId,
            },
            '處理跨實例移出專案成員失敗',
          );
        })
        .finally(() => ack(true));
    });
    this.io.on('project:releaseDragLock', (payload, ack) => {
      void this.releaseUserProjectDragLockLocal(
        payload.userId,
        payload.projectId,
      )
        .catch((error: unknown) => {
          this.logger.error(
            {
              event: LOG_EVENTS.socketProjectReleaseDragLockBroadcastFailed,
              err: error,
              userId: payload.userId,
              projectId: payload.projectId,
            },
            '處理跨實例釋放專案拖曳鎖失敗',
          );
        })
        .finally(() => ack(true));
    });
  }

  /** 登出後斷開同一次登入（family）的所有 Socket，包含輪轉前建立的連線 */
  disconnectFamily(familyId: string): void {
    this.io?.in(this.getFamilyRoom(familyId)).disconnectSockets(true);
  }

  /** 推播工作區成員改變 */
  emitWorkspaceMemberChanged(workspaceId: string): void {
    if (!this.io) {
      return;
    }
    this.io
      .to(this.getWorkspaceRoom(workspaceId))
      .emit('workspace:memberChanged', { workspaceId });
  }

  /** 推播通知 */
  emitNotificationCreated(
    inviteeId: string,
    notification: PublicNotification,
  ): void {
    if (!this.io) {
      return;
    }
    this.io
      ?.to(this.getUserRoom(inviteeId))
      .emit('notification:created', notification);
  }

  /** 推播看板事件給正在看這個專案的人；room 由 payload.projectId 決定 */
  emitToProject<E extends keyof BoardEventPayloads>(
    event: E,
    payload: BoardEventPayloads[E],
  ): void {
    if (!this.io) {
      return;
    }
    this.io
      .to(this.getProjectRoom(payload.projectId))
      .emit(event, ...([payload] as Parameters<ServerToClientEvents[E]>));
  }

  /** 推播專案成員已被移出或已離開事件給當事人所有連線 */
  emitProjectMemberRemoved(
    userId: string,
    payload: ProjectMemberRemovedPayload,
  ): void {
    if (!this.io) {
      return;
    }
    this.io.to(this.getUserRoom(userId)).emit('project:memberRemoved', payload);
  }

  /** 推播專案角色變更事件給當事人所有連線 */
  emitProjectRoleChanged(
    userId: string,
    payload: ProjectRoleChangedPayload,
  ): void {
    if (!this.io) {
      return;
    }
    this.io.to(this.getUserRoom(userId)).emit('project:roleChanged', payload);
  }

  /** 推播專案成員異動，通知同專案與同工作區內的其他連線刷新成員清單 */
  emitProjectMemberChanged(projectId: string, workspaceId: string): void {
    if (!this.io) {
      return;
    }
    this.io
      .to(this.getProjectRoom(projectId))
      .to(this.getWorkspaceRoom(workspaceId))
      .emit('project:memberChanged', { projectId });
  }

  /** 跨實例強制斷開指定使用者的所有 Socket 連線（本地斷線 + 廣播通知其他實例）。 */
  async disconnectUser(userId: string): Promise<void> {
    this.disconnectUserLocal(userId);
    if (!this.io) {
      return;
    }

    try {
      await this.io.serverSideEmitWithAck('auth:disconnectUser', userId);
    } catch (error: unknown) {
      this.logger.warn(
        {
          event: LOG_EVENTS.socketDisconnectUserBroadcastFailed,
          err: error,
          userId,
        },
        '跨實例斷開使用者 Socket 廣播失敗或逾時',
      );
    }
  }

  /** 跨實例將指定使用者移出專案 room 並釋放其於該專案的卡片拖曳鎖。 */
  async evictUserFromProject(userId: string, projectId: string): Promise<void> {
    await this.evictUserFromProjectLocal(userId, projectId);
    if (this.io === null) {
      return;
    }

    try {
      await this.io.serverSideEmitWithAck('project:evictUser', {
        userId,
        projectId,
      });
    } catch (error: unknown) {
      this.logger.warn(
        {
          event: LOG_EVENTS.socketProjectEvictUserBroadcastFailed,
          err: error,
          userId,
          projectId,
        },
        '跨實例移出專案成員廣播失敗或逾時',
      );
    }
  }

  /** 跨實例釋放指定使用者於專案內的卡片拖曳鎖（不移出 room，供降級為 VIEWER 使用）。 */
  async releaseUserProjectDragLock(
    userId: string,
    projectId: string,
  ): Promise<void> {
    await this.releaseUserProjectDragLockLocal(userId, projectId);
    if (this.io === null) {
      return;
    }

    try {
      await this.io.serverSideEmitWithAck('project:releaseDragLock', {
        userId,
        projectId,
      });
    } catch (error: unknown) {
      this.logger.warn(
        {
          event: LOG_EVENTS.socketProjectReleaseDragLockBroadcastFailed,
          err: error,
          userId,
          projectId,
        },
        '跨實例釋放專案拖曳鎖廣播失敗或逾時',
      );
    }
  }

  /** 斷開連在本實例記憶體中指定使用者的所有 Socket（含尚未完成握手者）。 */
  private disconnectUserLocal(userId: string): void {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) return;

    for (const socket of [...sockets]) {
      if (socket.connected) {
        socket.disconnect(true);
      } else {
        socket.conn.close();
      }
    }
  }

  /** 驗證socket */
  private authenticateSocket = async (
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
  ): Promise<void> => {
    const sessionId = this.getSessionIdFromCookie(
      socket.handshake.headers.cookie,
    );

    if (!sessionId) {
      throw new AppException({
        status: HttpStatus.UNAUTHORIZED,
        code: ApiCode.Unauthenticated,
        message: '登入已失效，請重新登入',
      });
    }

    const sessionResult =
      await this.sessionService.authenticateSocketSession(sessionId);

    if (sessionResult === null) {
      throw new AppException({
        status: HttpStatus.UNAUTHORIZED,
        code: ApiCode.Unauthenticated,
        message: '登入已失效，請重新登入',
      });
    }
    socket.data.familyId = sessionResult.familyId;
    socket.data.userId = sessionResult.userId;
    socket.data.targetWorkspaceId = null;
    socket.data.targetProjectId = null;
    socket.data.draggingCard = null;
  };

  /** 驗證工作區 */
  private authenticateWorkspace = async (
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
    workspaceId: string,
  ): Promise<void> => {
    const member = await this.socketRepository.findWorkspaceMembership(
      socket.data.userId,
      workspaceId,
    );
    if (!member || member.workspace.archivedAt !== null) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        code: ApiCode.RequestError,
        message: '你沒有存取此工作區的權限',
      });
    }
  };

  /** 驗證專案 */
  private authenticateProject = async (
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
    projectId: string,
  ): Promise<void> => {
    const member = await this.socketRepository.findProjectMembership(
      socket.data.userId,
      projectId,
    );

    if (
      member === null ||
      member.project.archivedAt !== null ||
      member.project.workspace.archivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        code: ApiCode.RequestError,
        message: '你沒有存取此專案的權限',
      });
    }
  };

  /** 從cookie取得sessionId */
  private getSessionIdFromCookie = (
    cookieHeader: string | undefined,
  ): string | null => {
    const sessionCookie = cookieHeader
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('sessionId='));
    if (!sessionCookie) {
      return null;
    }
    const sessionId = sessionCookie.slice('sessionId='.length);
    return sessionId.length > 0 ? sessionId : null;
  };

  /** 釋放這條連線目前持有的卡片拖曳鎖；確實刪到才廣播結束 */
  private async releaseDraggingCard(
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
  ): Promise<void> {
    const previous = socket.data.draggingCard;
    if (previous !== null) {
      socket.data.draggingCard = null;
      const releaseKey = redisKeys.cardDrag(
        previous.projectId,
        previous.cardId,
      );
      const released = await this.redisLockService.release(
        releaseKey,
        socket.id,
      );
      if (released) {
        socket
          .to(this.getProjectRoom(previous.projectId))
          .emit('board:cardDragEnded', {
            projectId: previous.projectId,
            cardId: previous.cardId,
          });
      }
    }
  }

  /** 檢查權限後取得卡片拖曳鎖（先釋放舊鎖），成功時廣播開始；回傳 ack 狀態 */
  private async handleCardDragStart(
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
    payload: CardDragPayload,
  ): Promise<CardDragAckStatus> {
    if (socket.data.targetProjectId !== payload.projectId) {
      this.logger.warn(
        {
          event: LOG_EVENTS.socketCardDragRejected,
          projectId: payload.projectId,
          cardId: payload.cardId,
          userId: socket.data.userId,
        },
        '拖曳卡片被拒絕：不是目前所在的專案',
      );
      return 'locked';
    }
    const member = await this.socketRepository.findProjectMembership(
      socket.data.userId,
      payload.projectId,
    );

    if (
      member === null ||
      member.project.archivedAt !== null ||
      member.project.workspace.archivedAt !== null ||
      member.role === 'VIEWER'
    ) {
      this.logger.warn(
        {
          event: LOG_EVENTS.socketCardDragRejected,
          projectId: payload.projectId,
          cardId: payload.cardId,
          userId: socket.data.userId,
        },
        '拖曳卡片被拒絕：沒有權限',
      );
      return 'locked';
    }

    await this.releaseDraggingCard(socket);

    const lockKey = redisKeys.cardDrag(payload.projectId, payload.cardId);
    const owner = socket.id;
    const acquired = await this.redisLockService.acquire(
      lockKey,
      owner,
      CARD_DRAG_LOCK_TTL_MS,
    );
    if (!acquired) {
      return 'locked';
    }
    if (!socket.connected) {
      await this.redisLockService.release(lockKey, socket.id);
      return 'locked';
    }
    socket.data.draggingCard = {
      projectId: payload.projectId,
      cardId: payload.cardId,
    };

    socket
      .to(this.getProjectRoom(payload.projectId))
      .emit('board:cardDragStarted', {
        projectId: payload.projectId,
        cardId: payload.cardId,
      });
    return 'acquired';
  }

  /** 拖曳結束：只在結束的是目前持有的卡片時才釋放鎖 */
  private async handleCardDragEnd(
    socket: Socket<
      ClientToServerEvents,
      ServerToClientEvents,
      InterServerEvents,
      SocketData
    >,
    payload: CardDragPayload,
  ): Promise<void> {
    const current = socket.data.draggingCard;
    if (
      current === null ||
      current.projectId !== payload.projectId ||
      current.cardId !== payload.cardId
    ) {
      return;
    }
    await this.releaseDraggingCard(socket);
  }

  /** 將已通過驗證的 Socket 登記到 socketsByUser，並在斷線／關閉時自動清除追蹤。 */
  private trackUserSocket(socket: AccountSocket): () => void {
    const { userId } = socket.data;
    const sockets = this.socketsByUser.get(userId) ?? new Set<AccountSocket>();
    this.socketsByUser.set(userId, sockets);
    sockets.add(socket);

    const untrack = () => {
      socket.off('disconnect', untrack);
      socket.conn.off('close', untrack);
      sockets.delete(socket);

      if (sockets.size === 0 && this.socketsByUser.get(userId) === sockets) {
        this.socketsByUser.delete(userId);
      }
    };

    socket.once('disconnect', untrack);
    socket.conn.once('close', untrack);
    return untrack;
  }

  /** 握手階段驗證 Session 並納入追蹤；登記後再驗證一次，避免與密碼重設全斷線產生競態。 */
  private async authenticateAndTrackSocket(
    socket: AccountSocket,
  ): Promise<void> {
    await this.authenticateSocket(socket);

    if (socket.conn.readyState !== 'open') {
      throw new Error('Socket 連線已關閉');
    }

    const { userId, familyId } = socket.data;
    const untrack = this.trackUserSocket(socket);

    try {
      await this.authenticateSocket(socket);

      if (
        socket.conn.readyState !== 'open' ||
        socket.data.userId !== userId ||
        socket.data.familyId !== familyId
      ) {
        throw new Error('登入已失效，請重新登入');
      }
    } catch (error) {
      untrack();
      throw error;
    }
  }

  /** 關閉 Socket.IO Redis Adapter 專用的 pub/sub Redis 連線。 */
  private async closeAdapterClients(
    clients: SocketAdapterRedisClients,
  ): Promise<void> {
    await Promise.allSettled([
      clients.pubClient.isOpen ? clients.pubClient.quit() : Promise.resolve(),
      clients.subClient.isOpen ? clients.subClient.quit() : Promise.resolve(),
    ]);
  }

  private async evictUserFromProjectLocal(
    userId: string,
    projectId: string,
  ): Promise<void> {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      return;
    }

    for (const socket of [...sockets]) {
      if (socket.data.targetProjectId === projectId) {
        socket.data.targetProjectId = null;
      }
      if (socket.data.draggingCard?.projectId === projectId) {
        try {
          await this.releaseDraggingCard(socket);
        } catch (error: unknown) {
          this.logger.error(
            {
              event: LOG_EVENTS.socketCardDragLockFailed,
              err: error,
              userId: socket.data.userId,
              projectId,
            },
            '釋放卡片拖曳鎖失敗',
          );
        }
      }
      await socket.leave(this.getProjectRoom(projectId));
    }
  }

  private async releaseUserProjectDragLockLocal(
    userId: string,
    projectId: string,
  ): Promise<void> {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) {
      return;
    }

    for (const socket of [...sockets]) {
      if (socket.data.draggingCard?.projectId === projectId) {
        try {
          await this.releaseDraggingCard(socket);
        } catch (error: unknown) {
          this.logger.error(
            {
              event: LOG_EVENTS.socketCardDragLockFailed,
              err: error,
              userId: socket.data.userId,
              projectId,
            },
            '釋放卡片拖曳鎖失敗',
          );
        }
      }
    }
  }

  /** 模組銷毀時依序關閉 Socket.IO Server 與 Redis Adapter 連線。 */
  async onModuleDestroy(): Promise<void> {
    if (this.io) {
      await this.io.close();
      this.io = null;
    }

    if (this.adapterClients) {
      const clients = this.adapterClients;
      this.adapterClients = null;
      await this.closeAdapterClients(clients);
    }
  }
}
