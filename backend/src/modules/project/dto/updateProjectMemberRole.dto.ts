import type {
  ProjectRole,
  UpdateProjectMemberRoleRequest,
} from '@kanban/contracts/project';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';

export class UpdateProjectMemberRoleDto implements UpdateProjectMemberRoleRequest {
  @ApiProperty({
    description: '所屬專案 UUID',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'projectId 格式不正確' })
  projectId!: string;

  @ApiProperty({
    description: '目標專案成員的 ProjectMember UUID',
    example: '550e8400-e29b-41d4-a716-446655440001',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'memberId 格式不正確' })
  memberId!: string;

  @ApiProperty({
    description: '要調整的新專案角色',
    enum: ['OWNER', 'EDITOR', 'VIEWER'],
    example: 'EDITOR',
  })
  @IsIn(['OWNER', 'EDITOR', 'VIEWER'], {
    message: 'role 必須為 OWNER、EDITOR 或 VIEWER',
  })
  role!: ProjectRole;
}
