import type { LeaveProjectRequest } from '@kanban/contracts/project';
import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class LeaveProjectDto implements LeaveProjectRequest {
  @ApiProperty({
    description: '要離開的專案 UUID',
    example: '550e8400-e29b-41d4-a716-446655440000',
    format: 'uuid',
  })
  @IsUUID('4', { message: 'projectId 格式不正確' })
  projectId!: string;
}
