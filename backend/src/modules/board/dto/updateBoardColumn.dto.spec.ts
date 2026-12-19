import { ApiCode } from '@kanban/contracts/api';
import {
  BOARD_COLUMN_COLOR_KEYS,
  type UpdateBoardColumnRequest,
} from '@kanban/contracts/board';
import { createValidationPipe } from '@/common/pipes/validation.pipe';
import { UpdateBoardColumnDto } from './updateBoardColumn.dto';

const input: UpdateBoardColumnRequest = {
  columnId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  title: '等待部署',
  colorKey: 'mint',
  expectedVersion: 3,
};

const validate = (body: unknown): Promise<unknown> =>
  createValidationPipe().transform(body, {
    type: 'body',
    metatype: UpdateBoardColumnDto,
  });

describe('UpdateBoardColumnDto', () => {
  it.each(BOARD_COLUMN_COLOR_KEYS)(
    '接受 %s，去除空白後最多 80 字',
    async (colorKey) => {
      const title = '欄'.repeat(80);
      const result = await validate({
        ...input,
        title: `  ${title}  `,
        colorKey,
      });
      expect(result).toBeInstanceOf(UpdateBoardColumnDto);
      expect(result).toEqual({ ...input, title, colorKey });
    },
  );

  it.each([
    ['columnId', 'invalid'],
    ['columnId', '7c9e6679-7425-10de-944b-e07fc1f90ae7'],
    ['title', '   '],
    ['title', '欄'.repeat(81)],
    ['title', 123],
    ['colorKey', 'red'],
    ['expectedVersion', 0],
    ['expectedVersion', -1],
    ['expectedVersion', 1.5],
    ['expectedVersion', '3'],
    ['expectedVersion', 2147483648],
    ['projectId', input.columnId],
    ['userId', input.columnId],
    ['position', 1024],
    ['version', 1],
  ] as const)('拒絕不合法或多餘的欄位 %s = %p', async (key, value) => {
    const body = { ...input, [key]: value };
    const messages: unknown = expect.any(Array);
    await expect(validate(body)).rejects.toMatchObject({
      code: ApiCode.ValidationError,
      errors: { [key]: { messages } },
    });
  });

  it.each(Object.keys(input))('缺少 %s 時拒絕更新', async (key) => {
    const body: Record<string, unknown> = { ...input };
    delete body[key];
    await expect(validate(body)).rejects.toHaveProperty(['errors', key]);
  });
});
