import { ApiCode } from '@kanban/contracts/api';
import type { ArchiveBoardColumnRequest } from '@kanban/contracts/board';
import { createValidationPipe } from '@/common/pipes/validation.pipe';
import { ArchiveBoardColumnDto } from './archiveBoardColumn.dto';

const cardId = '0ce92f6d-f827-41a8-b41b-38810dc16492';
const input: ArchiveBoardColumnRequest = {
  columnId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  expectedVersion: 3,
  expectedActiveCardIds: [cardId],
};
const validate = (body: unknown): Promise<unknown> =>
  createValidationPipe().transform(body, {
    type: 'body',
    metatype: ArchiveBoardColumnDto,
  });

describe('ArchiveBoardColumnDto', () => {
  it.each([input, { ...input, expectedActiveCardIds: [] }])(
    '接受封存確認快照 %p',
    async (body) => {
      const result = await validate(body);
      expect(result).toBeInstanceOf(ArchiveBoardColumnDto);
      expect(result).toEqual(body);
    },
  );

  it.each(Object.keys(input))('缺少 %s 時拒絕封存', async (key) => {
    const body: Record<string, unknown> = { ...input };
    delete body[key];
    await expect(validate(body)).rejects.toHaveProperty(['errors', key]);
  });

  it.each([
    ['columnId', 'invalid'],
    ['expectedVersion', 0],
    ['expectedVersion', '1'],
    ['expectedVersion', 1.5],
    ['expectedVersion', 2147483648],
    ['expectedActiveCardIds', null],
    ['expectedActiveCardIds', cardId],
    ['expectedActiveCardIds', [cardId, 'invalid']],
    ['expectedActiveCardIds', [cardId, null]],
    ['expectedActiveCardIds', [cardId, cardId]],
    ['expectedActiveCardIds', [cardId, cardId.toUpperCase()]],
    ['title', '待辦'],
    ['projectId', input.columnId],
    ['userId', input.columnId],
    ['archivedAt', null],
  ] as const)('拒絕無效或多餘的 %s = %p', async (key, value) => {
    const result = validate({ ...input, [key]: value });
    const messages: unknown = expect.any(Array);
    await expect(result).rejects.toMatchObject({
      code: ApiCode.ValidationError,
      errors: { [key]: { messages } },
    });
  });
});
