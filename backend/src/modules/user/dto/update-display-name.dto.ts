import { ApiProperty } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpdateDisplayNameDto {
  @ApiProperty({
    description: '顯示名稱',
    example: 'Jeffery',
    maxLength: 100,
  })
  @Transform((params: TransformFnParams): unknown => {
    const rawValue: unknown = params.value;
    return typeof rawValue === 'string' ? rawValue.trim() : rawValue;
  })
  @IsString({ message: '名稱必須是字串' })
  @IsNotEmpty({ message: '名稱不可為空' })
  @MaxLength(100, { message: '名稱不可超過 100 個字元' })
  displayName!: string;
}
