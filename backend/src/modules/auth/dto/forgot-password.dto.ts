import type { ForgotPasswordRequest } from '@kanban/contracts/auth';
import { ApiProperty } from '@nestjs/swagger';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ForgotPasswordDto implements ForgotPasswordRequest {
  @ApiProperty({
    description: '要申請密碼重設的 Email',
    example: 'user@example.com',
    maxLength: 320,
  })
  @Transform((params: TransformFnParams): unknown => {
    const rawValue: unknown = params.value;
    return typeof rawValue === 'string'
      ? rawValue.trim().toLowerCase()
      : rawValue;
  })
  @IsEmail({}, { message: 'Email 格式不正確' })
  @MaxLength(320, { message: 'Email 長度不可超過 320 個字元' })
  @IsString({ message: 'Email 必須是字串' })
  @IsNotEmpty({ message: 'Email 不可為空' })
  email!: string;
}
