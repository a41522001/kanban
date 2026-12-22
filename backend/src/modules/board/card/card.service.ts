import { HttpStatus, Injectable } from '@nestjs/common';
import { BoardRepository } from '../board.repository';
import { CardCategoryService } from '../category/cardCategory.service';
import { SocketService } from '@/modules/socket/socket.service';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import type {
  ArchiveCardResult,
  CardMutationResult,
  RestoreCardResult,
} from '@kanban/contracts/board';
import { AddCardDto } from '../dto/addCard.dto';
import { UpdateCardDto } from '../dto/updateCard.dto';
import { ArchiveCardDto } from '../dto/archiveCard.dto';
import type { RestoreCardDto } from '../dto/restoreCard.dto';
import { MoveCardDto } from '../dto/moveCard.dto';
import type { Prisma } from '@/generated/prisma/client';
import { POSITION_STEP, positionBetween } from '../boardPosition';
import { toCardSnapshot } from '../board.mappers';

const cardNotFound = () =>
  new AppException({
    status: HttpStatus.NOT_FOUND,
    message: '找不到卡片或你沒有存取權限',
    code: ApiCode.ResourceNotFound,
  });

const columnNotFound = () =>
  new AppException({
    status: HttpStatus.NOT_FOUND,
    message: '找不到欄位或你沒有存取權限',
    code: ApiCode.ResourceNotFound,
  });

const cardVersionConflict = () =>
  new AppException({
    status: HttpStatus.CONFLICT,
    message: '卡片已被其他人修改，請重新載入',
    code: ApiCode.CardVersionConflict,
  });

/** 卡片：新增、編輯、封存、還原、移動（Board 規格 §4、§5、§10）。 */
@Injectable()
export class CardService {
  constructor(
    private readonly boardRepository: BoardRepository,
    private readonly cardCategoryService: CardCategoryService,
    private readonly prismaService: PrismaService,
    private readonly socketService: SocketService,
  ) {}

  /** 創建卡片 */
  async createCard(
    dto: AddCardDto,
    userId: string,
  ): Promise<CardMutationResult> {
    const projectAuth = await this.boardRepository.findEditableColumn(
      dto.columnId,
      userId,
    );
    if (!projectAuth) throw columnNotFound();
    const projectId = projectAuth.projectId;
    if (dto.categoryId) {
      await this.cardCategoryService.assertCategoryInProject(
        dto.categoryId,
        projectId,
      );
    }
    const result = await this.prismaService.$transaction(async (tx) => {
      const revisionBefore = await this.boardRepository.lockBoardRevision(
        projectId,
        tx,
      );
      if (revisionBefore === null) throw columnNotFound();
      await this.assertEditableColumn(dto.columnId, projectId, userId, tx);

      const revision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      const maxPosition = await this.boardRepository.getCardMaxPosition(
        dto.columnId,
        tx,
      );
      const card = await this.boardRepository.createCard(
        {
          columnId: dto.columnId,
          title: dto.title,
          description: dto.description || null,
          categoryId: dto.categoryId ?? null,
          userId,
          position: (maxPosition ?? 0) + 1024,
        },
        tx,
      );
      return {
        boardRevision: revision.toString(),
        card: toCardSnapshot(card),
      };
    });
    const payload = {
      projectId,
      ...result,
    };
    this.socketService.emitToProject('board:cardCreated', payload);
    return result;
  }

  /** 編輯卡片標題／描述／類別；版本不符時回 409 */
  async updateCard(
    dto: UpdateCardDto,
    userId: string,
  ): Promise<CardMutationResult> {
    if (
      dto.title === undefined &&
      dto.description === undefined &&
      dto.categoryId === undefined
    ) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '請至少修改標題、描述或類別其中一項',
        code: ApiCode.ValidationError,
      });
    }

    const projectId = await this.getCardProjectId(dto.cardId, userId);
    // null removes the category; only a real id needs the same-project check.
    if (dto.categoryId) {
      await this.cardCategoryService.assertCategoryInProject(
        dto.categoryId,
        projectId,
      );
    }

    const result = await this.prismaService.$transaction(async (tx) => {
      await this.lockAndRecheckCard(dto.cardId, projectId, userId, tx);

      const revision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      const count = await this.boardRepository.updateCardContent(
        dto.cardId,
        dto.expectedVersion,
        {
          title: dto.title,
          description:
            dto.description === undefined ? undefined : dto.description || null,
          categoryId: dto.categoryId,
        },
        tx,
      );

      if (count === 0) throw cardVersionConflict();
      const card = await this.boardRepository.findCardSnapshot(dto.cardId, tx);
      return {
        boardRevision: revision.toString(),
        card: toCardSnapshot(card),
      };
    });

    const payload = {
      projectId,
      ...result,
    };
    this.socketService.emitToProject('board:cardUpdated', payload);
    return result;
  }

  /** 封存與還原共用同一把專案鎖。等鎖期間，權限、卡片位置或封存狀態都可能改變。 */
  private async lockArchiveTarget(
    cardId: string,
    projectId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    const revision = await this.boardRepository.lockBoardRevision(
      projectId,
      tx,
    );
    if (revision === null) throw cardNotFound();
    const current = await this.boardRepository.findCardForArchiveChange(
      cardId,
      userId,
      tx,
    );
    if (current?.column.projectId !== projectId) throw cardNotFound();
    return { current, revision };
  }

  private async getArchiveTarget(id: string, userId: string) {
    const target = await this.boardRepository.findCardForArchiveChange(
      id,
      userId,
    );
    if (!target) throw cardNotFound();
    return { cardId: target.id, projectId: target.column.projectId };
  }

  async archiveCard(
    dto: ArchiveCardDto,
    userId: string,
  ): Promise<ArchiveCardResult> {
    const { cardId, projectId } = await this.getArchiveTarget(
      dto.cardId,
      userId,
    );
    const result = await this.prismaService.$transaction(async (tx) => {
      const { current, revision } = await this.lockArchiveTarget(
        cardId,
        projectId,
        userId,
        tx,
      );
      const { columnId } = current;
      if (current.archivedAt !== null) {
        return {
          changed: false,
          cardId,
          columnId,
          boardRevision: revision.toString(),
        };
      }
      // 隨整欄隱藏的卡片仍未單獨封存，不可在背景改變它的狀態。
      if (current.column.archivedAt !== null) throw cardNotFound();

      const count = await this.boardRepository.archiveCard(
        cardId,
        dto.expectedVersion,
        tx,
      );
      if (count === 0) throw cardVersionConflict();
      const nextRevision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );
      return {
        changed: true,
        cardId,
        columnId,
        boardRevision: nextRevision.toString(),
      };
    });

    if (result.changed) {
      this.socketService.emitToProject('board:cardArchived', {
        ...result,
        changed: true,
        projectId,
      });
    }
    return result;
  }

  async restoreCard(
    dto: RestoreCardDto,
    userId: string,
  ): Promise<RestoreCardResult> {
    const { cardId, projectId } = await this.getArchiveTarget(
      dto.cardId,
      userId,
    );
    const result = await this.prismaService.$transaction(
      async (tx): Promise<RestoreCardResult> => {
        const { current, revision } = await this.lockArchiveTarget(
          cardId,
          projectId,
          userId,
          tx,
        );
        if (current.archivedAt === null) {
          return { changed: false, cardId, boardRevision: revision.toString() };
        }
        if (current.version !== dto.expectedVersion)
          throw cardVersionConflict();
        if (current.column.archivedAt !== null) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            code: ApiCode.CardRestoreColumnArchived,
            message: '原欄位已封存，請先還原欄位',
          });
        }

        const { columnId } = current;
        const max = await this.boardRepository.getCardMaxPosition(columnId, tx);
        const card = await this.boardRepository.restoreCard(
          cardId,
          columnId,
          dto.expectedVersion,
          (max ?? 0) + POSITION_STEP,
          tx,
        );
        if (!card) throw cardVersionConflict();
        const nextRevision = await this.boardRepository.incrementBoardRevision(
          projectId,
          tx,
        );
        return {
          changed: true,
          card: toCardSnapshot(card),
          boardRevision: nextRevision.toString(),
        };
      },
    );
    if (result.changed) {
      this.socketService.emitToProject('board:cardRestored', {
        projectId,
        ...result,
      });
    }
    return result;
  }

  /**
   * 移動卡片到目標欄位的 afterCardId 後面（null 為最上面），Board 規格 §4.3、§5.3。
   * 不檢查也不改變 version；afterCardId 已不在目標欄位時回 409 / CardMoveConflict。
   */
  async moveCard(
    dto: MoveCardDto,
    userId: string,
  ): Promise<CardMutationResult> {
    if (dto.afterCardId === dto.cardId) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '不能把卡片放在自己後面',
        code: ApiCode.ValidationError,
      });
    }

    const projectId = await this.getCardProjectId(dto.cardId, userId);

    // 與 addCard 使用同一個查詢；屬於其他專案的欄位視為不存在。
    const targetColumn = await this.boardRepository.findEditableColumn(
      dto.toColumnId,
      userId,
    );
    if (targetColumn?.projectId !== projectId) throw columnNotFound();

    const result = await this.prismaService.$transaction(async (tx) => {
      await this.lockAndRecheckCard(dto.cardId, projectId, userId, tx);
      await this.assertEditableColumn(dto.toColumnId, projectId, userId, tx);

      const revision = await this.boardRepository.incrementBoardRevision(
        projectId,
        tx,
      );

      // 0 代表「第一張卡片之上」；實際的 position 一定 >= 1。
      let afterPosition = 0;
      if (dto.afterCardId !== null) {
        const position = await this.boardRepository.findCardPositionInColumn(
          dto.afterCardId,
          dto.toColumnId,
          tx,
        );
        if (position === null) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            message: '看板已被其他人變更，請重新載入',
            code: ApiCode.CardMoveConflict,
          });
        }
        afterPosition = position;
      }

      const position = await this.calculateMovePosition(
        dto.cardId,
        dto.toColumnId,
        dto.afterCardId,
        afterPosition,
        tx,
      );

      const count = await this.boardRepository.moveCard(
        dto.cardId,
        dto.toColumnId,
        position,
        tx,
      );
      if (count === 0) throw cardNotFound();

      const card = await this.boardRepository.findCardSnapshot(dto.cardId, tx);
      return {
        boardRevision: revision.toString(),
        card: toCardSnapshot(card),
      };
    });

    const payload = {
      projectId,
      ...result,
    };
    this.socketService.emitToProject('board:cardMoved', payload);
    return result;
  }

  private async getCardProjectId(cardId: string, userId: string) {
    const card = await this.boardRepository.findEditableCard(cardId, userId);
    if (!card) throw cardNotFound();
    return card.column.projectId;
  }

  /** 等鎖時卡片可能已移欄。依目前的來源欄驗權，允許同專案內的合法移動。 */
  private async lockAndRecheckCard(
    cardId: string,
    projectId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    const revision = await this.boardRepository.lockBoardRevision(
      projectId,
      tx,
    );
    if (revision === null) throw cardNotFound();
    const card = await this.boardRepository.findEditableCard(
      cardId,
      userId,
      tx,
    );
    if (card?.column.projectId !== projectId) throw cardNotFound();
    return card;
  }

  private async assertEditableColumn(
    columnId: string,
    projectId: string,
    userId: string,
    tx: Prisma.TransactionClient,
  ) {
    const column = await this.boardRepository.findEditableColumn(
      columnId,
      userId,
      tx,
    );
    if (column?.projectId !== projectId) throw columnNotFound();
  }

  /**
   * 算出卡片在目標欄位的新 position（Board 規格 §4.3）。
   * - afterPosition：前一張卡片的 position；放在最上面時為 0。
   * - 查下一張時一律排除正在移動的卡片（同欄移動時它還佔著舊 position）。
   * 位置的三種情況見 positionBetween；相鄰時整欄重新編號，再重新查 after 與下一張的 position 後計算。
   */
  private async calculateMovePosition(
    cardId: string,
    toColumnId: string,
    afterCardId: string | null,
    afterPosition: number,
    tx: Prisma.TransactionClient,
  ): Promise<number> {
    const nextPosition = await this.boardRepository.findNextCardPosition(
      toColumnId,
      afterPosition,
      cardId,
      tx,
    );
    const position = positionBetween(afterPosition, nextPosition);
    if (position !== null) {
      return position;
    }

    // 前後兩張相鄰（間距 1），重新編排整個 column 的 position
    await this.boardRepository.renumberColumnCards(toColumnId, cardId, tx);

    let renumberAfterPosition: number | null = 0;
    if (afterCardId !== null) {
      renumberAfterPosition =
        await this.boardRepository.findCardPositionInColumn(
          afterCardId,
          toColumnId,
          tx,
        );
    }

    if (renumberAfterPosition === null) {
      // 正常流程不會發生：after 卡片已在同一個 transaction 中查到、project row 已被鎖住，
      // 且重新編號只改 position。若發生代表程式有 bug，因此丟 500 而不是 409。
      throw new Error('重新編號後找不到 after卡片');
    }
    const renumberNextPosition =
      await this.boardRepository.findNextCardPosition(
        toColumnId,
        renumberAfterPosition,
        cardId,
        tx,
      );

    const renumberedPosition = positionBetween(
      renumberAfterPosition,
      renumberNextPosition,
    );
    if (renumberedPosition === null) {
      // 重新編號後間距是 POSITION_STEP，不可能再相鄰；發生代表程式有 bug。
      throw new Error('重新編號後卡片仍然相鄰');
    }
    return renumberedPosition;
  }
}
