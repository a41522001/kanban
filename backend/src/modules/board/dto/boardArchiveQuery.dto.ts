import type { BoardArchiveQuery } from '@kanban/contracts/board';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsString,
  IsUUID,
  MaxLength,
  NotContains,
  ValidateBy,
  ValidateIf,
} from 'class-validator';
import { parseArchiveCursor } from '../archiveCursor';
import { trimString } from './transforms';

export class BoardArchiveQueryDto implements BoardArchiveQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4', { message: 'projectId 格式不正確' })
  projectId!: string;

  @ApiPropertyOptional({
    description: '欄位名稱或卡片標題的部分文字',
    maxLength: 200,
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trimString)
  @NotContains('\0', { message: '搜尋關鍵字不可含空字元' })
  @IsString({ message: '搜尋關鍵字必須是字串' })
  @MaxLength(200, { message: '搜尋關鍵字不可超過 200 個字元' })
  keyword?: string;

  @ApiPropertyOptional({ description: '上一頁的 nextCursor，第一頁省略' })
  @ValidateIf((_, value) => value !== undefined)
  @ValidateBy(
    {
      name: 'isArchiveCursor',
      validator: {
        validate: (value: unknown) => parseArchiveCursor(value) !== null,
      },
    },
    { message: '封存清單游標格式不正確' },
  )
  cursor?: string;
}
