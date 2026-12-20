import type { ArchiveBoardColumnRequest } from '@kanban/contracts/board';
import { ApiProperty, PickType } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { UpdateBoardColumnDto } from './updateBoardColumn.dto';

export class ArchiveBoardColumnDto
  extends PickType(UpdateBoardColumnDto, [
    'columnId',
    'expectedVersion',
  ] as const)
  implements ArchiveBoardColumnRequest
{
  @ApiProperty({
    description: '開啟封存確認框時，欄位中所有未封存卡片的 ID。空欄傳空陣列。',
    type: 'array',
    items: { type: 'string', format: 'uuid' },
    uniqueItems: true,
  })
  @ArrayUnique(
    (id: unknown) => (typeof id === 'string' ? id.toLowerCase() : id),
    {
      message: '卡片 ID 不可重複',
    },
  )
  @IsUUID('4', { each: true, message: '卡片 ID 格式不正確' })
  @IsArray({ message: 'expectedActiveCardIds 必須是陣列' })
  expectedActiveCardIds!: string[];
}
