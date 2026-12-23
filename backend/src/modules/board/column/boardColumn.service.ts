import { HttpStatus, Injectable } from '@nestjs/common';
import { BoardRepository } from '../board.repository';
import { AddBoardColumnDto } from '../dto/addBoardColumn.dto';
import type { ArchiveBoardColumnDto } from '../dto/archiveBoardColumn.dto';
import type { RestoreBoardColumnDto } from '../dto/restoreBoardColumn.dto';
import type { UpdateBoardColumnDto } from '../dto/updateBoardColumn.dto';
import { MoveBoardColumnDto } from '../dto/moveBoardColumn.dto';
import { SocketService } from '@/modules/socket/socket.service';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import type {
  AddColumnResult,
  ArchiveColumnResult,
  BoardColumnColorKey,
  MoveColumnResult,
  RestoreColumnResult,
  UpdateColumnResult,
} from '@kanban/contracts/board';
import type { Prisma } from '@/generated/prisma/client';
import { POSITION_STEP, positionBetween } from '../boardPosition';
import { toColumnSnapshot } from '../board.mappers';

const projectForbidden = () =>
  new AppException({
    status: HttpStatus.FORBIDDEN,
    message: '你沒有管理此專案的權限',
    code: ApiCode.RequestError,
  });

const columnNotFound = () =>
  new AppException({
    status: HttpStatus.NOT_FOUND,
    message: '找不到欄位或你沒有存取權限',
    code: ApiCode.ResourceNotFound,
  });

const columnVersionConflict = () =>
  new AppException({
    status: HttpStatus.CONFLICT,
    message: '欄位已被其他人修改，請重新載入後再試',
    code: ApiCode.ColumnVersionConflict,
  });

/** 看板欄位：新增、編輯、封存、還原、移動。 */
@Injectable()
export class BoardColumnService {
  constructor(
    private readonly boardRepository: BoardRepository,
    private readonly prismaService: PrismaService,
    private readonly socketService: SocketService,
  ) {}

  /** 創建看板欄 */
  async createBoardColumn(
    addBoardColumnDto: AddBoardColumnDto,
    userId: string,
  ): Promise<AddColumnResult> {
    const { projectId } = addBoardColumnDto;
    const project = await this.boardRepository.findEditableProject(
      projectId,
      userId,
    );
    if (!project) throw projectForbidden();

    const result = await this.prismaService.$transaction(async (tx) => {
      const revision = await this.boardRepository.lockEditableProject(
        projectId,
        userId,
        tx,
      );
      if (revision === null) throw projectForbidden();

      const boardRevision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      const position = await this.boardRepository.getBoardMaxPosition(
        projectId,
        tx,
      );
      const nextPosition = (position ?? 0) + 1024;
      const column = await this.boardRepository.createBoardColumn(
        addBoardColumnDto,
        nextPosition,
        tx,
      );

      return {
        column: {
          id: column.id,
          title: column.title,
          colorKey: column.colorKey as BoardColumnColorKey,
          position: column.position,
          version: column.version,
          cards: [],
        },
        boardRevision: boardRevision.toString(),
      };
    });

    const payload = {
      projectId,
      ...result,
    };
    this.socketService.emitToProject('board:columnCreated', payload);
    return result;
  }

  private async lockColumnForArchive(
    columnId: string,
    projectId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    const revision = await this.boardRepository.lockBoardRevision(
      projectId,
      tx,
    );
    if (revision === null) throw columnNotFound();
    // 等待專案鎖期間可能已失去權限，須先重驗再判斷是否為重試。
    const current = await this.boardRepository.findColumnForArchive(
      columnId,
      userId,
      tx,
    );
    if (current?.projectId !== projectId) throw columnNotFound();
    return { current, revision };
  }

  async archiveBoardColumn(
    dto: ArchiveBoardColumnDto,
    userId: string,
  ): Promise<ArchiveColumnResult> {
    const target = await this.boardRepository.findColumnForArchive(
      dto.columnId,
      userId,
    );
    if (!target) throw columnNotFound();
    const { id: columnId, projectId } = target;

    const result = await this.prismaService.$transaction(async (tx) => {
      const { current, revision } = await this.lockColumnForArchive(
        columnId,
        projectId,
        userId,
        tx,
      );
      if (current.archivedAt !== null) {
        return {
          columnId,
          changed: false,
          boardRevision: revision.toString(),
        } as const;
      }
      if (current.version !== dto.expectedVersion)
        throw columnVersionConflict();

      const activeIds = await this.boardRepository.findActiveCardIds(
        columnId,
        tx,
      );
      const expected = new Set(
        dto.expectedActiveCardIds.map((id) => id.toLowerCase()),
      );
      if (
        activeIds.length !== expected.size ||
        activeIds.some((id) => !expected.has(id))
      ) {
        throw new AppException({
          status: HttpStatus.CONFLICT,
          code: ApiCode.ColumnCardsConflict,
          message: '欄位中的卡片已變更，請重新確認後再封存',
        });
      }

      const count = await this.boardRepository.archiveColumn(
        columnId,
        projectId,
        dto.expectedVersion,
        tx,
      );
      if (count !== 1) throw columnVersionConflict();
      const nextRevision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      return {
        columnId,
        changed: true,
        boardRevision: nextRevision.toString(),
      } as const;
    });

    // 整欄封存只產生一個事件。重試取得的序號不代表新異動。
    if (result.changed) {
      this.socketService.emitToProject('board:columnArchived', {
        projectId,
        ...result,
      });
    }
    return result;
  }

  async restoreBoardColumn(
    dto: RestoreBoardColumnDto,
    userId: string,
  ): Promise<RestoreColumnResult> {
    const target = await this.boardRepository.findColumnForArchive(
      dto.columnId,
      userId,
    );
    if (!target) throw columnNotFound();
    const { id: columnId, projectId } = target;

    const result = await this.prismaService.$transaction(
      async (tx): Promise<RestoreColumnResult> => {
        const { current, revision } = await this.lockColumnForArchive(
          columnId,
          projectId,
          userId,
          tx,
        );
        if (current.archivedAt === null) {
          return {
            changed: false,
            columnId,
            boardRevision: revision.toString(),
          };
        }
        if (current.version !== dto.expectedVersion)
          throw columnVersionConflict();

        // 只改欄位本身，未單獨封存的卡片按原順序重新出現。
        const max = await this.boardRepository.getBoardMaxPosition(
          projectId,
          tx,
        );
        const column = await this.boardRepository.restoreColumn(
          columnId,
          projectId,
          dto.expectedVersion,
          (max ?? 0) + POSITION_STEP,
          tx,
        );
        if (!column) throw columnVersionConflict();
        const nextRevision = await this.boardRepository.incrementBoardRevision(
          projectId,
          tx,
        );
        return {
          changed: true,
          column: toColumnSnapshot(column),
          boardRevision: nextRevision.toString(),
        };
      },
    );
    // 一次還原只推進一個 revision，整欄快照已包含可見卡片。
    if (result.changed) {
      this.socketService.emitToProject('board:columnRestored', {
        projectId,
        ...result,
      });
    }
    return result;
  }

  async updateBoardColumn(
    dto: UpdateBoardColumnDto,
    userId: string,
  ): Promise<UpdateColumnResult> {
    const target = await this.boardRepository.findEditableColumn(
      dto.columnId,
      userId,
    );
    if (!target) throw columnNotFound();
    const { projectId } = target;

    const update = await this.prismaService.$transaction(async (tx) => {
      const revision = await this.boardRepository.lockBoardRevision(
        projectId,
        tx,
      );
      if (revision === null) throw columnNotFound();

      // 等待鎖期間可能發生降權、封存或其他編輯，必須重查。
      const current = await this.boardRepository.findEditableColumnContent(
        dto.columnId,
        projectId,
        userId,
        tx,
      );
      if (!current) throw columnNotFound();
      if (current.version !== dto.expectedVersion)
        throw columnVersionConflict();

      if (current.title === dto.title && current.colorKey === dto.colorKey) {
        return {
          changed: false,
          column: { ...current, colorKey: dto.colorKey },
          boardRevision: revision.toString(),
        };
      }

      // UPDATE 本身也比對版本，只有成功寫入才推進看板序號。
      const column = await this.boardRepository.updateColumnContent(
        dto,
        projectId,
        tx,
      );
      if (!column) throw columnVersionConflict();
      const nextRevision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      return {
        changed: true,
        column: { ...column, colorKey: dto.colorKey },
        boardRevision: nextRevision.toString(),
      };
    });

    const { changed, ...result } = update;
    if (changed) {
      this.socketService.emitToProject('board:columnUpdated', {
        projectId,
        ...result,
      });
    }
    return result;
  }

  /**
   * 移動欄位到 afterColumnId 後面（null 為最前面），Board 規格 §8.3。
   * 不檢查 boardRevision；afterColumnId 已不在同一專案或已封存時回 409 / ColumnMoveConflict。
   * 回傳專案內所有未封存欄位的最新 position，前端直接照順序重排（Q15）。
   */
  async moveBoardColumn(
    dto: MoveBoardColumnDto,
    userId: string,
  ): Promise<MoveColumnResult> {
    if (dto.afterColumnId === dto.columnId) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '不能把欄位放在自己後面',
        code: ApiCode.ValidationError,
      });
    }
    const targetColumn = await this.boardRepository.findEditableColumn(
      dto.columnId,
      userId,
    );
    if (targetColumn === null) {
      throw columnNotFound();
    }
    const projectId = targetColumn.projectId;

    const result = await this.prismaService.$transaction(async (tx) => {
      const locked = await this.boardRepository.lockBoardRevision(
        projectId,
        tx,
      );
      if (locked === null) throw columnNotFound();
      const current = await this.boardRepository.findEditableColumn(
        dto.columnId,
        userId,
        tx,
      );
      if (current?.projectId !== projectId) throw columnNotFound();

      const revision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );

      // 0 代表「第一欄之前」；實際的 position 一定 >= 1。
      let afterPosition = 0;
      if (dto.afterColumnId !== null) {
        const position = await this.boardRepository.findColumnPositionInProject(
          dto.afterColumnId,
          projectId,
          tx,
        );
        if (position === null) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            message: '看板已被其他人變更，請重新載入',
            code: ApiCode.ColumnMoveConflict,
          });
        }
        afterPosition = position;
      }

      const position = await this.calculateColumnPosition(
        projectId,
        dto.columnId,
        dto.afterColumnId,
        afterPosition,
        tx,
      );

      const count = await this.boardRepository.moveColumn(
        dto.columnId,
        position,
        tx,
      );
      // 欄位在權限檢查之後被封存；rollback 會讓 revision 維持不變。
      if (count === 0) {
        throw columnNotFound();
      }

      // 回傳全部欄位的順序：重新編號可能改到其他欄位的 position（Q15）。
      const columns = await this.boardRepository.findColumnPositions(
        projectId,
        tx,
      );
      return { columns, boardRevision: revision.toString() };
    });

    const payload = {
      projectId,
      ...result,
    };
    this.socketService.emitToProject('board:columnMoved', payload);
    return result;
  }

  /**
   * 算出欄位在專案中的新 position（Board 規格 §8.3）；結構與 calculateMovePosition 相同。
   * - afterPosition：前一欄的 position；放在最前面時為 0。
   * - 查下一欄時一律排除正在移動的欄位（它還佔著舊 position）。
   * 位置的三種情況見 positionBetween；相鄰時整個專案的欄位重新編號，再重新查 after 與下一欄的 position 後計算。
   */
  private async calculateColumnPosition(
    projectId: string,
    columnId: string,
    afterColumnId: string | null,
    afterPosition: number,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const nextPosition = await this.boardRepository.findNextColumnPosition(
      projectId,
      afterPosition,
      columnId,
      tx,
    );
    const position = positionBetween(afterPosition, nextPosition);
    if (position !== null) {
      return position;
    }

    // 前後兩欄相鄰（間距 1），重新編排整個專案的欄位 position
    await this.boardRepository.renumberProjectColumns(projectId, columnId, tx);

    let renumberAfterPosition: number | null = 0;
    if (afterColumnId !== null) {
      renumberAfterPosition =
        await this.boardRepository.findColumnPositionInProject(
          afterColumnId,
          projectId,
          tx,
        );
    }
    if (renumberAfterPosition === null) {
      // 正常流程不會發生：after 欄位已在同一個 transaction 中查到、project row 已被鎖住，
      // 且重新編號只改 position。若發生代表程式有 bug，因此丟 500 而不是 409。
      throw new Error('重新編號後找不到 after 欄位');
    }

    const renumberNextPosition =
      await this.boardRepository.findNextColumnPosition(
        projectId,
        renumberAfterPosition,
        columnId,
        tx,
      );

    const renumberedPosition = positionBetween(
      renumberAfterPosition,
      renumberNextPosition,
    );
    if (renumberedPosition === null) {
      // 重新編號後間距是 POSITION_STEP，不可能再相鄰；發生代表程式有 bug。
      throw new Error('重新編號後欄位仍然相鄰');
    }
    return renumberedPosition;
  }
}
