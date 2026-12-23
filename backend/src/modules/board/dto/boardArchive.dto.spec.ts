import { createValidationPipe } from '@/common/pipes/validation.pipe';
import { BoardArchiveQueryDto } from './boardArchiveQuery.dto';
import { RestoreBoardColumnDto } from './restoreBoardColumn.dto';
import { RestoreCardDto } from './restoreCard.dto';

const id = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

describe('BoardArchiveQueryDto', () => {
  const cursor = `2026-12-20T03:04:05.006Z|${id}`;
  const validate = (query: unknown): Promise<unknown> =>
    createValidationPipe().transform(query, {
      type: 'query',
      metatype: BoardArchiveQueryDto,
    });

  it('第一頁只需要專案 ID，後續可帶搜尋詞與游標', async () => {
    await expect(validate({ projectId: id })).resolves.toEqual({
      projectId: id,
    });
    await expect(
      validate({ projectId: id, keyword: ' 事項 ', cursor }),
    ).resolves.toEqual({
      projectId: id,
      keyword: '事項',
      cursor,
    });
  });

  it.each([
    ['projectId', undefined],
    ['projectId', 'invalid'],
    ['keyword', ['A', 'B']],
    ['keyword', 'a'.repeat(201)],
    ['keyword', 'a\0b'],
    ['cursor', ''],
    ['cursor', null],
    ['cursor', [cursor]],
    ['cursor', cursor.replace('12-20', '02-31')],
    ['cursor', cursor.replace(id, 'invalid')],
    ['cursor', cursor + '|'],
    ['limit', '100'],
    ['userId', id],
  ] as const)('拒絕 %s = %p', async (key, value) => {
    await expect(
      validate({ projectId: id, [key]: value }),
    ).rejects.toHaveProperty(['errors', key]);
  });
});

describe.each([
  { key: 'columnId', metatype: RestoreBoardColumnDto },
  { key: 'cardId', metatype: RestoreCardDto },
])('還原 $key', ({ key, metatype }) => {
  const validate = (body: unknown): Promise<unknown> =>
    createValidationPipe().transform(body, { type: 'body', metatype });
  const input = { [key]: id, expectedVersion: 2 };

  it('接受目標 ID 與清單版本', async () => {
    await expect(validate(input)).resolves.toEqual(input);
  });

  it.each([
    [key, undefined],
    [key, 'invalid'],
    ['expectedVersion', undefined],
    ['expectedVersion', '1'],
    ['expectedVersion', 0],
    ['expectedVersion', 1.5],
    ['expectedVersion', 2147483648],
    ['targetColumnId', id],
    ['position', 1024],
  ] as const)('拒絕 %s = %p', async (field, value) => {
    await expect(validate({ ...input, [field]: value })).rejects.toHaveProperty(
      ['errors', field],
    );
  });
});
