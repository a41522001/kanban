import type { RemoveProjectMemberRequest } from '@kanban/contracts/project';
import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class RemoveProjectMemberDto implements RemoveProjectMemberRequest {
  @ApiProperty({
    description: '所屬專案 UUID',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'projectId 格式不正確' })
  projectId!: string;

  @ApiProperty({
    description: '要移除的專案成員 ProjectMember UUID',
    example: '550e8400-e29b-41d4-a716-446655440001',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'memberId 格式不正確' })
  memberId!: string;
}
