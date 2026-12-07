import { ApiProperty } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import { Equals, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConfirmGoogleSignupDto {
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

  @ApiProperty({
    description: '是否已同意服務條款',
    example: true,
  })
  @Equals(true, { message: '請先同意服務條款' })
  acceptedTerms!: true;
}
