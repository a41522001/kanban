import type { RestoreCardRequest } from '@kanban/contracts/board';
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class RestoreCardDto implements RestoreCardRequest {
  @ApiProperty({ description: '要還原的卡片 UUID', format: 'uuid' })
  @IsUUID('4', { message: 'cardId 格式不正確' })
  cardId!: string;

  @ApiProperty({
    description: '封存清單中的卡片版本',
    minimum: 1,
    maximum: 2147483647,
  })
  @IsInt({ message: 'expectedVersion 必須是整數' })
  @Min(1, { message: 'expectedVersion 必須大於 0' })
  @Max(2147483647, { message: 'expectedVersion 超出卡片版本範圍' })
  expectedVersion!: number;
}
