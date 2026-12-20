import { HttpStatus, Injectable } from '@nestjs/common';
import { ARCHIVE_PAGE_SIZE, BoardRepository } from './board.repository';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import type { Prisma } from '@/generated/prisma/client';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
import type {
  ArchivedCardItem,
  ArchivedColumnItem,
  BoardArchivePage,
  BoardArchiveQuery,
  BoardColumnColorKey,
  BoardSnapshot,
} from '@kanban/contracts/board';
import { toCardSnapshot, toCategorySnapshot } from './board.mappers';
import { encodeArchiveCursor } from './archiveCursor';

const projectNotFound = () =>
  new AppException({
    status: HttpStatus.NOT_FOUND,
    message: '找不到專案或你沒有存取權限',
    code: ApiCode.ResourceNotFound,
  });

const archivePage = <T extends { id: string; archivedAt: string }>(
  rows: T[],
): BoardArchivePage<T> => {
  const items = rows.slice(0, ARCHIVE_PAGE_SIZE);
  const last = items.at(-1);
  const nextCursor =
    rows.length > ARCHIVE_PAGE_SIZE && last
      ? encodeArchiveCursor(last.archivedAt, last.id)
      : null;
  return { items, nextCursor };
};

/** 讀取一般看板與封存清單。 */
@Injectable()
export class BoardService {
  constructor(
    private readonly boardRepository: BoardRepository,
    private readonly prismaService: PrismaService,
  ) {}

  private readArchive<T>(
    projectId: string,
    userId: string,
    read: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // 權限、清單及原欄狀態來自同一份快照，不取得寫入用的專案鎖。
    return this.prismaService.$transaction(
      async (tx) => {
        const project = await this.boardRepository.findEditableProject(
          projectId,
          userId,
          tx,
        );
        if (!project) throw projectNotFound();
        return read(tx);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async getArchivedColumns(
    query: BoardArchiveQuery,
    userId: string,
  ): Promise<BoardArchivePage<ArchivedColumnItem>> {
    const rows = await this.readArchive(query.projectId, userId, (tx) =>
      this.boardRepository.findArchivedColumns(query, tx),
    );
    return archivePage(
      rows.map(({ id, title, version, archivedAt, colorKey, _count }) => ({
        id,
        title,
        version,
        archivedAt: archivedAt!.toISOString(),
        colorKey: colorKey as BoardColumnColorKey,
        activeCardCount: _count.cards,
      })),
    );
  }

  async getArchivedCards(
    query: BoardArchiveQuery,
    userId: string,
  ): Promise<BoardArchivePage<ArchivedCardItem>> {
    const rows = await this.readArchive(query.projectId, userId, (tx) =>
      this.boardRepository.findArchivedCards(query, tx),
    );
    return archivePage(
      rows.map(({ id, title, version, archivedAt, column }) => ({
        id,
        title,
        version,
        archivedAt: archivedAt!.toISOString(),
        column: {
          id: column.id,
          title: column.title,
          colorKey: column.colorKey as BoardColumnColorKey,
          archived: column.archivedAt !== null,
        },
      })),
    );
  }

  /** 取得看板欄 */
  async getBoardColumn(
    projectId: string,
    userId: string,
  ): Promise<BoardSnapshot> {
    const result = await this.boardRepository.getAllBoardColumn(
      projectId,
      userId,
    );
    if (result === null) throw projectNotFound();
    return {
      boardRevision: result.boardRevision.toString(),
      currentUserRole: result.members[0].role,
      categories: result.cardCategories.map(toCategorySnapshot),
      columns: result.boardColumns.map(({ cards, ...column }) => ({
        id: column.id,
        title: column.title,
        colorKey: column.colorKey as BoardColumnColorKey,
        position: column.position,
        version: column.version,
        cards: cards.map(toCardSnapshot),
      })),
    };
  }
}
