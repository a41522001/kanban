import type { UpdateBoardColumnRequest } from '@kanban/contracts/board';
import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { AddBoardColumnDto } from './addBoardColumn.dto';

export class UpdateBoardColumnDto
  extends PickType(AddBoardColumnDto, ['title', 'colorKey'] as const)
  implements UpdateBoardColumnRequest
{
  @ApiProperty({
    description: '要編輯的欄位 UUID',
    example: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'columnId 格式不正確' })
  columnId!: string;

  @ApiProperty({
    description: '開啟編輯表單時的欄位版本',
    example: 3,
    minimum: 1,
    maximum: 2147483647,
  })
  @Max(2147483647, { message: 'expectedVersion 超出欄位版本範圍' })
  @Min(1, { message: 'expectedVersion 必須大於 0' })
  @IsInt({ message: 'expectedVersion 必須是整數' })
  expectedVersion!: number;
}
