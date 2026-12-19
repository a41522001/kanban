import { ApiCode } from '@kanban/contracts/api';
import type {
  UpdateBoardColumnRequest,
  UpdateColumnResult,
} from '@kanban/contracts/board';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import type { App } from 'supertest/types';
import { HttpExceptionFilter } from '@/common/filters/httpException.filter';
import { WrapResponseInterceptor } from '@/common/interceptors/wrapResponse.interceptor';
import { createValidationPipe } from '@/common/pipes/validation.pipe';
import { SessionService } from '@/modules/session/session.service';
import { BoardController } from './board.controller';
import { BoardService } from './board.service';
import { BoardColumnService } from './column/boardColumn.service';
import { CardService } from './card/card.service';
import { CardCategoryService } from './category/cardCategory.service';

describe('BoardController PATCH /board/updateColumn', () => {
  let app: INestApplication<App>;
  const userId = '3d45b069-6f4e-4fdc-89c2-aaa4a1d77520';
  const input: UpdateBoardColumnRequest = {
    columnId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    title: '等待部署',
    colorKey: 'mint',
    expectedVersion: 3,
  };
  const updateBoardColumn: jest.MockedFunction<
    BoardColumnService['updateBoardColumn']
  > = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [BoardController],
      providers: [
        { provide: BoardService, useValue: {} },
        { provide: BoardColumnService, useValue: { updateBoardColumn } },
        { provide: CardService, useValue: {} },
        { provide: CardCategoryService, useValue: {} },
        { provide: ConfigService, useValue: { get: () => 7 } },
        {
          provide: SessionService,
          useValue: {
            authenticateSession: (id: string) =>
              Promise.resolve(id === 'test-session' ? { userId } : null),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(createValidationPipe());
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new WrapResponseInterceptor());
    await app.init();
  });

  beforeEach(() => {
    updateBoardColumn.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  const patch = () => request(app.getHttpServer()).patch('/board/updateColumn');

  it('將整理後的 DTO 和 Session 使用者交給 Service，回傳更新結果', async () => {
    // Arrange
    const result: UpdateColumnResult = {
      column: {
        id: input.columnId,
        title: input.title,
        colorKey: input.colorKey,
        version: 4,
      },
      boardRevision: '12',
    };
    updateBoardColumn.mockResolvedValueOnce(result);

    // Act
    const response = await patch()
      .set('Cookie', 'sessionId=test-session')
      .send({ ...input, title: '  等待部署  ' });

    // Assert
    expect(response.status).toBe(200);
    expect(updateBoardColumn).toHaveBeenCalledTimes(1);
    expect(updateBoardColumn).toHaveBeenCalledWith(input, userId);
    expect(response.body).toMatchObject({
      code: ApiCode.Success,
      data: result,
    });
  });

  it('未登入時回 401，不呼叫更新', async () => {
    const response = await patch().send(input);
    expect(response.status).toBe(401);
    expect(updateBoardColumn).not.toHaveBeenCalled();
  });

  it('不能用 body 指定使用者，回 400 且不呼叫更新', async () => {
    const response = await patch()
      .set('Cookie', 'sessionId=test-session')
      .send({ ...input, userId });
    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: ApiCode.ValidationError });
    expect(updateBoardColumn).not.toHaveBeenCalled();
  });
});
