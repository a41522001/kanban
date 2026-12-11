import { HttpStatus, Injectable } from '@nestjs/common';
import { ProjectRepository } from './project.repository';
import { CreateProjectDto } from './dto/createProject.dto';
import { WorkspacesService } from '@/modules/workspaces/workspaces.service';
import { AppException } from '@/common/exceptions/app.exception';
import { ApiCode } from '@kanban/contracts/api';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { AddProjectMemberDto } from './dto/addProjectMember.dto';
import { FindMembershipResponse } from './project.type';
import { NotificationService } from '@/modules/notification/notification.service';
import { SocketService } from '@/modules/socket/socket.service';
import { Prisma, type Notification } from '@/generated/prisma/client';
import type {
  MemberCandidate,
  ProjectListItemDto,
  ProjectMemberAddedNotificationDetail,
  ProjectMemberDto,
  UpdateProjectMemberRoleResult,
} from '@kanban/contracts/project';
import { DateTime } from 'luxon';
import { UpdateProjectMemberRoleDto } from './dto/updateProjectMemberRole.dto';
import { RemoveProjectMemberDto } from './dto/removeProjectMember.dto';
import { LeaveProjectDto } from './dto/leaveProject.dto';
@Injectable()
export class ProjectService {
  constructor(
    private readonly workspaceService: WorkspacesService,
    private readonly notificationService: NotificationService,
    private readonly prismaService: PrismaService,
    private readonly socketService: SocketService,
    private readonly projectRepository: ProjectRepository,
  ) {}

  /** 取得所有專案by workspaceId & userId*/
  async getProjectsByWorkspaceIdAndUserId(
    workspaceId: string,
    userId: string,
  ): Promise<ProjectListItemDto[]> {
    const workspace = await this.workspaceService.findMembership(
      userId,
      workspaceId,
    );
    if (workspace === null) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        message: '找不到此工作區',
        code: ApiCode.ResourceNotFound,
      });
    }
    if (workspace.workspaceArchivedAt !== null) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '此工作區已被封存',
        code: ApiCode.RequestError,
      });
    }
    const projects =
      await this.projectRepository.getProjectsByWorkspaceIdAndUserId(
        workspaceId,
        userId,
      );
    return projects.map((item) => {
      const {
        name,
        id,
        workspaceId,
        description,
        status,
        createdAt,
        updatedAt,
        pinnedAt,
        role,
      } = item;
      return {
        name,
        id,
        workspaceId,
        description,
        status,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        pinnedAt: pinnedAt?.toISOString() ?? null,
        currentUserRole: role,
      };
    });
  }

  /** 找尋成員 */
  async findMembership(
    userId: string,
    projectId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<null | FindMembershipResponse> {
    const result = await this.projectRepository.findMembership(
      userId,
      projectId,
      tx,
    );
    if (result === null) {
      return null;
    }

    return {
      memberId: result.id,
      memberName: result.user.displayName,
      role: result.role,
      projectName: result.project.name,
      projectArchivedAt: result.project.archivedAt,
      workspaceArchivedAt: result.project.workspace.archivedAt,
      workspaceId: result.project.workspaceId,
    };
  }

  /** 取得同 Workspace 中可加入目前 Project 的成員候選。 */
  async getMemberCandidates(
    userId: string,
    projectId: string,
  ): Promise<MemberCandidate[]> {
    await this.assertProjectOwnerInActiveWorkspace(userId, projectId);

    const candidates =
      await this.projectRepository.getMemberCandidates(projectId);

    return candidates.map(
      ({ workspaceMemberId, displayName, projectRole, avatarUrl }) => ({
        workspaceMemberId,
        displayName,
        projectRole,
        avatarUrl,
      }),
    );
  }

  /** 新增專案成員 */
  async addProjectMember(
    addProjectMemberDto: AddProjectMemberDto,
    inviterId: string,
  ) {
    const { projectId, workspaceMemberId, role } = addProjectMemberDto;
    const inviter = await this.findMembership(inviterId, projectId);

    if (
      inviter === null ||
      inviter.projectArchivedAt !== null ||
      inviter.workspaceArchivedAt !== null ||
      inviter.role !== 'OWNER'
    ) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        message: '你沒有邀請此專案成員的權限',
        code: ApiCode.RequestError,
      });
    }
    // 操作者與目標 membership 都必須仍屬於 Project 所在的有效 Workspace。
    const [workspaceInviterMember, workspaceInviteeMember] = await Promise.all([
      this.workspaceService.findMembership(inviterId, inviter.workspaceId),
      this.workspaceService.findMembershipById(workspaceMemberId),
    ]);
    if (
      !workspaceInviterMember ||
      !workspaceInviteeMember ||
      workspaceInviteeMember.workspaceId !== inviter.workspaceId ||
      workspaceInviterMember.workspaceArchivedAt !== null ||
      workspaceInviteeMember.workspaceArchivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        message: '找不到此工作區成員',
        code: ApiCode.ResourceNotFound,
      });
    }

    let newNotification: Notification;
    try {
      newNotification = await this.prismaService.$transaction(async (tx) => {
        const projectMember = await this.projectRepository.addProjectMember(
          {
            projectId,
            role,
            userId: workspaceInviteeMember.userId,
          },
          tx,
        );

        return this.notificationService.createNotification(
          {
            recipientUserId: workspaceInviteeMember.userId,
            actorUserId: inviterId,
            type: 'PROJECT_MEMBER_ADDED',
            resourceType: 'PROJECT',
            resourceId: projectId,
            dedupeKey: `projectMemberAdded:${projectMember.id}`,
            expiresAt: null,
          },
          tx,
        );
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new AppException({
          status: HttpStatus.CONFLICT,
          message: '此使用者已是專案成員',
          code: ApiCode.RequestError,
        });
      }

      throw error;
    }

    // 推播socket
    this.socketService.emitNotificationCreated(
      workspaceInviteeMember.userId,
      this.notificationService.toPublicNotification(newNotification),
    );
    this.socketService.emitProjectMemberChanged(projectId, inviter.workspaceId);
  }

  /** 創建專案 */
  async createProject(createProjectDto: CreateProjectDto, userId: string) {
    const workspaceMember = await this.workspaceService.findMembership(
      userId,
      createProjectDto.workspaceId,
    );
    if (workspaceMember === null) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        message: '找不到此工作區',
        code: ApiCode.ResourceNotFound,
      });
    }
    if (workspaceMember.workspaceArchivedAt !== null) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '此工作區已被封存',
        code: ApiCode.RequestError,
      });
    }

    await this.prismaService.$transaction(async (tx) => {
      const project = await this.projectRepository.createProject(
        createProjectDto,
        userId,
        tx,
      );
      await this.projectRepository.addProjectMember(
        {
          projectId: project.id,
          role: 'OWNER',
          userId: userId,
        },
        tx,
      );
    });
  }

  /** 取得單一專案的所有成員 */
  async getSingleProjectMember(
    userId: string,
    projectId: string,
  ): Promise<ProjectMemberDto[]> {
    const membership = await this.findMembership(userId, projectId);

    if (
      !membership ||
      membership.projectArchivedAt ||
      membership.workspaceArchivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        code: ApiCode.ResourceNotFound,
        message: '找不到專案或你沒有存取權限',
      });
    }

    const result =
      await this.projectRepository.getSingleProjectMember(projectId);
    return result.map(({ id, role, user, userId: memberUserId }) => {
      const { displayName, avatar } = user;
      return {
        memberId: id,
        role: role,
        displayName: displayName,
        avatarUrl: avatar ? (avatar.smallUrl ?? avatar.mediumUrl) : null,
        isCurrentUser: memberUserId === userId,
      };
    });
  }

  /** 取得新增專案成員通知詳細資訊 */
  async getProjectMemberAddedNotificationDetail(
    notificationId: string,
    recipientUserId: string,
  ): Promise<ProjectMemberAddedNotificationDetail> {
    const notification =
      await this.notificationService.getNotificationDetailByIdForRecipient(
        notificationId,
        recipientUserId,
      );

    const projectId = notification?.resourceId;

    if (
      !notification ||
      notification.type !== 'PROJECT_MEMBER_ADDED' ||
      notification.resourceType !== 'PROJECT' ||
      !projectId
    ) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        message: '找不到此專案成員通知',
        code: ApiCode.ResourceNotFound,
      });
    }

    const projectMember =
      await this.projectRepository.getProjectMemberAddedNotificationDetail(
        projectId,
        recipientUserId,
      );

    if (
      !projectMember ||
      projectMember.project.archivedAt !== null ||
      projectMember.project.workspace.archivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.NOT_FOUND,
        message: '找不到此專案成員通知',
        code: ApiCode.ResourceNotFound,
      });
    }

    return {
      role: projectMember.role,
      projectName: projectMember.project.name,
      projectId: projectMember.project.id,
      workspaceName: projectMember.project.workspace.name,
      workspaceId: projectMember.project.workspace.id,
      inviterName: notification.actorUserDisplayName,
      joinedAt: projectMember.joinedAt.toISOString(),
    };
  }

  /** 切換置頂狀態 */
  async switchPinnedStatus(projectId: string, userId: string, pinned: boolean) {
    const projectMembership = await this.findMembership(userId, projectId);

    if (
      !projectMembership ||
      projectMembership.projectArchivedAt !== null ||
      projectMembership.workspaceArchivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        message: '你沒有管理此專案成員的權限',
        code: ApiCode.RequestError,
      });
    }
    const pinnedAt: Date | null = pinned ? DateTime.utc().toJSDate() : null;
    const result = await this.projectRepository.switchPinnedStatus(
      projectId,
      userId,
      pinnedAt,
    );
    if (result === 0) {
      throw new AppException({
        status: HttpStatus.BAD_REQUEST,
        message: '更新失敗請重試',
        code: ApiCode.RequestError,
      });
    }
  }

  async updateProjectMemberRole(
    dto: UpdateProjectMemberRoleDto,
    operatorId: string,
  ): Promise<UpdateProjectMemberRoleResult> {
    await this.assertProjectOwnerInActiveWorkspace(operatorId, dto.projectId);

    const result = await this.prismaService.$transaction(async (tx) => {
      const lockProjectResult = await this.projectRepository.lockProjectRow(
        dto.projectId,
        tx,
      );
      if (lockProjectResult === null) {
        throw new AppException({
          status: HttpStatus.FORBIDDEN,
          message: '你沒有管理此專案成員的權限',
          code: ApiCode.RequestError,
        });
      }
      const membershipResult = await this.findMembership(
        operatorId,
        dto.projectId,
        tx,
      );
      if (membershipResult === null || membershipResult.role !== 'OWNER') {
        throw new AppException({
          status: HttpStatus.FORBIDDEN,
          message: '你沒有管理此專案成員的權限',
          code: ApiCode.RequestError,
        });
      }
      const target = await this.projectRepository.findMemberById(
        dto.projectId,
        dto.memberId,
        tx,
      );
      if (target === null) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案成員',
          code: ApiCode.ResourceNotFound,
        });
      }
      if (target.userId === operatorId) {
        throw new AppException({
          status: HttpStatus.BAD_REQUEST,
          message: '不可修改自己的專案角色',
          code: ApiCode.RequestError,
        });
      }
      if (target.role === dto.role) {
        return {
          changed: false,
          targetUserId: target.userId,
          workspaceId: lockProjectResult.workspaceId,
        };
      }
      if (target.role === 'OWNER' && dto.role !== 'OWNER') {
        const ownerCount = await this.projectRepository.countOwners(
          dto.projectId,
          tx,
        );
        if (ownerCount <= 1) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            message: '專案至少須保留一位 OWNER，無法降級最後一位 OWNER',
            code: ApiCode.ProjectLastOwnerConflict,
          });
        }
      }
      const updateCount = await this.projectRepository.updateMemberRole(
        dto.projectId,
        dto.memberId,
        dto.role,
        tx,
      );
      if (updateCount === 0) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案成員',
          code: ApiCode.ResourceNotFound,
        });
      }
      return {
        changed: true,
        targetUserId: target.userId,
        workspaceId: lockProjectResult.workspaceId,
      };
    });

    if (result.changed) {
      if (dto.role === 'VIEWER') {
        await this.socketService.releaseUserProjectDragLock(
          result.targetUserId,
          dto.projectId,
        );
      }
      this.socketService.emitProjectRoleChanged(result.targetUserId, {
        projectId: dto.projectId,
        role: dto.role,
      });
      this.socketService.emitProjectMemberChanged(
        dto.projectId,
        result.workspaceId,
      );
    }

    return {
      memberId: dto.memberId,
      role: dto.role,
    };
  }

  /** 移除專案成員（僅專案 OWNER 可移除其他成員，且操作後須至少保留一位 OWNER）。 */
  async removeProjectMember(
    dto: RemoveProjectMemberDto,
    operatorId: string,
  ): Promise<void> {
    await this.assertProjectOwnerInActiveWorkspace(operatorId, dto.projectId);

    const result = await this.prismaService.$transaction(async (tx) => {
      const lockProjectResult = await this.projectRepository.lockProjectRow(
        dto.projectId,
        tx,
      );
      if (lockProjectResult === null) {
        throw new AppException({
          status: HttpStatus.FORBIDDEN,
          message: '你沒有管理此專案成員的權限',
          code: ApiCode.RequestError,
        });
      }
      const membershipResult = await this.findMembership(
        operatorId,
        dto.projectId,
        tx,
      );
      if (membershipResult === null || membershipResult.role !== 'OWNER') {
        throw new AppException({
          status: HttpStatus.FORBIDDEN,
          message: '你沒有管理此專案成員的權限',
          code: ApiCode.RequestError,
        });
      }
      const target = await this.projectRepository.findMemberById(
        dto.projectId,
        dto.memberId,
        tx,
      );
      if (target === null) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案成員',
          code: ApiCode.ResourceNotFound,
        });
      }
      if (target.userId === operatorId) {
        throw new AppException({
          status: HttpStatus.BAD_REQUEST,
          message: '不可透過移除成員移除自己，請改用離開專案',
          code: ApiCode.RequestError,
        });
      }
      if (target.role === 'OWNER') {
        const ownerCount = await this.projectRepository.countOwners(
          dto.projectId,
          tx,
        );
        if (ownerCount <= 1) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            message: '專案至少須保留一位 OWNER，無法移除最後一位 OWNER',
            code: ApiCode.ProjectLastOwnerConflict,
          });
        }
      }
      const deleteCount = await this.projectRepository.deleteMember(
        dto.projectId,
        dto.memberId,
        tx,
      );
      if (deleteCount === 0) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案成員',
          code: ApiCode.ResourceNotFound,
        });
      }
      return {
        targetUserId: target.userId,
        workspaceId: lockProjectResult.workspaceId,
      };
    });

    await this.socketService.evictUserFromProject(
      result.targetUserId,
      dto.projectId,
    );
    this.socketService.emitProjectMemberRemoved(result.targetUserId, {
      projectId: dto.projectId,
      reason: 'removed',
    });
    this.socketService.emitProjectMemberChanged(
      dto.projectId,
      result.workspaceId,
    );
  }

  /** 自行離開專案（非最後一位 OWNER 皆可離開）。 */
  async leaveProject(dto: LeaveProjectDto, userId: string): Promise<void> {
    const result = await this.prismaService.$transaction(async (tx) => {
      const lockProjectResult = await this.projectRepository.lockProjectRow(
        dto.projectId,
        tx,
      );
      if (lockProjectResult === null) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案或你沒有存取權限',
          code: ApiCode.ResourceNotFound,
        });
      }
      const self = await this.findMembership(userId, dto.projectId, tx);
      if (self === null) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案或你沒有存取權限',
          code: ApiCode.ResourceNotFound,
        });
      }
      if (self.role === 'OWNER') {
        const ownerCount = await this.projectRepository.countOwners(
          dto.projectId,
          tx,
        );
        if (ownerCount <= 1) {
          throw new AppException({
            status: HttpStatus.CONFLICT,
            message:
              '你是此專案唯一的 OWNER，請先指派其他成員為 OWNER 後再離開',
            code: ApiCode.ProjectLastOwnerConflict,
          });
        }
      }
      const deleteCount = await this.projectRepository.deleteMember(
        dto.projectId,
        self.memberId,
        tx,
      );
      if (deleteCount === 0) {
        throw new AppException({
          status: HttpStatus.NOT_FOUND,
          message: '找不到此專案或你沒有存取權限',
          code: ApiCode.ResourceNotFound,
        });
      }
      return {
        workspaceId: lockProjectResult.workspaceId,
      };
    });

    await this.socketService.evictUserFromProject(userId, dto.projectId);
    this.socketService.emitProjectMemberRemoved(userId, {
      projectId: dto.projectId,
      reason: 'left',
    });
    this.socketService.emitProjectMemberChanged(
      dto.projectId,
      result.workspaceId,
    );
  }

  /** 驗證操作者為未封存專案的 OWNER，且仍為未封存工作區的有效成員。 */
  private async assertProjectOwnerInActiveWorkspace(
    operatorId: string,
    projectId: string,
  ): Promise<FindMembershipResponse> {
    const projectMembership = await this.findMembership(operatorId, projectId);

    if (
      !projectMembership ||
      projectMembership.role !== 'OWNER' ||
      projectMembership.projectArchivedAt !== null ||
      projectMembership.workspaceArchivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        message: '你沒有管理此專案成員的權限',
        code: ApiCode.RequestError,
      });
    }

    const workspaceMembership = await this.workspaceService.findMembership(
      operatorId,
      projectMembership.workspaceId,
    );

    if (
      !workspaceMembership ||
      workspaceMembership.workspaceArchivedAt !== null
    ) {
      throw new AppException({
        status: HttpStatus.FORBIDDEN,
        message: '你已不是此工作區的有效成員',
        code: ApiCode.RequestError,
      });
    }

    return projectMembership;
  }
}
