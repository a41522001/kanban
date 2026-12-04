import type { ResetPasswordRequest } from '@kanban/contracts/auth';
import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto implements ResetPasswordRequest {
  @ApiProperty({
    description: '重設連結中的 token',
    format: 'uuid',
    writeOnly: true,
  })
  @IsUUID('4', { message: '重設 token 格式不正確' })
  token!: string;

  @ApiProperty({
    description: '新密碼',
    minLength: 8,
    maxLength: 72,
    format: 'password',
    writeOnly: true,
  })
  @IsString({ message: '密碼必須是字串' })
  @MinLength(8, { message: '密碼至少需要 8 個字元' })
  @MaxLength(72, { message: '密碼不可超過 72 個字元' })
  password!: string;
}
