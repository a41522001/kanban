import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { CreateProjectDto } from './dto/createProject.dto';
import type { Prisma, Project, ProjectMember } from '@/generated/prisma/client';
import type {
  AddProjectMemberParams,
  ProjectListItemRecord,
} from './project.type';
import type { MemberCandidate, ProjectRole } from '@kanban/contracts/project';
import { DEFAULT_BOARD_COLUMNS } from '@kanban/contracts/board';
type ProjectMemberResponse = Prisma.ProjectMemberGetPayload<{
  select: {
    id: true;
    userId: true;
    role: true;
    user: {
      select: {
        displayName: true;
        avatar: {
          select: {
            smallUrl: true;
            mediumUrl: true;
          };
        };
      };
    };
  };
}>;

@Injectable()
export class ProjectRepository {
  constructor(private readonly prismaService: PrismaService) {}

  /** 取得新增成員的候選 */
  async getMemberCandidates(projectId: string): Promise<MemberCandidate[]> {
    return this.prismaService.$queryRaw<MemberCandidate[]>`
      SELECT
        wm.id AS "workspaceMemberId",
        u.display_name AS "displayName",
        pm.role AS "projectRole",
        COALESCE(a.small_url, a.medium_url) AS "avatarUrl"
      FROM projects AS p
      JOIN workspaces AS w
        ON w.id = p.workspace_id
        AND w.archived_at IS NULL
      JOIN workspace_members AS wm
        ON wm.workspace_id = p.workspace_id
      JOIN users AS u
        ON u.id = wm.user_id
      LEFT JOIN project_members AS pm
        ON pm.project_id = p.id
        AND pm.user_id = wm.user_id
      LEFT JOIN avatars AS a
        ON a.user_id = u.id
      WHERE p.id = ${projectId}::uuid
        AND p.archived_at IS NULL
      ORDER BY
        CASE WHEN pm.id IS NULL THEN 0 ELSE 1 END,
        u.display_name ASC
    `;
  }
  /** 創建專案 */
  async createProject(
    createProjectDto: CreateProjectDto,
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<Project> {
    const db = tx ?? this.prismaService;
    const { name, description, workspaceId } = createProjectDto;
    const boardColumnsData = [...DEFAULT_BOARD_COLUMNS];
    const result = await db.project.create({
      data: {
        name,
        description,
        workspaceId,
        createdById: userId,
        boardColumns: {
          createMany: {
            data: boardColumnsData,
          },
        },
      },
    });
    return result;
  }

  /** 取得所有專案by workspaceId & userId */
  async getProjectsByWorkspaceIdAndUserId(
    workspaceId: string,
    userId: string,
  ): Promise<ProjectListItemRecord[]> {
    const result = await this.prismaService.projectMember.findMany({
      where: {
        userId,
        project: {
          workspaceId,
          archivedAt: null,
          workspace: {
            archivedAt: null,
          },
        },
      },
      select: {
        pinnedAt: true,
        project: true,
        role: true,
      },
      orderBy: [
        {
          pinnedAt: {
            sort: 'desc',
            nulls: 'last',
          },
        },
        {
          project: {
            updatedAt: 'desc',
          },
        },
        {
          project: {
            id: 'desc',
          },
        },
      ],
    });
    return result.map(({ project, pinnedAt, role }) => ({
      ...project,
      pinnedAt,
      role,
    }));
  }

  /** 取得所有專案及底下的成員by workspaceId */
  async getProjectsWithMembersByWorkspaceId(workspaceId: string) {
    const result = await this.prismaService.project.findMany({
      where: {
        workspaceId,
        archivedAt: null,
        workspace: {
          archivedAt: null,
        },
      },
      select: {
        id: true,
        workspaceId: true,
        name: true,
        description: true,
        status: true,
        createdById: true,
        createdAt: true,
        updatedAt: true,
        members: {
          select: {
            userId: true,
            role: true,
            joinedAt: true,
            user: {
              select: {
                displayName: true,
              },
            },
          },
          orderBy: [{ joinedAt: 'asc' }, { userId: 'asc' }],
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    return result;
  }

  /** 新增專案成員 */
  async addProjectMember(
    data: AddProjectMemberParams,
    tx?: Prisma.TransactionClient,
  ): Promise<ProjectMember> {
    const db = tx ?? this.prismaService;
    const result = await db.projectMember.create({
      data,
    });
    return result;
  }

  /** 找尋成員關係 */
  async findMembership(
    userId: string,
    projectId: string,
    tx?: Prisma.TransactionClient,
  ) {
    const db = tx ?? this.prismaService;
    return db.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      select: {
        id: true,
        role: true,
        project: {
          select: {
            name: true,
            archivedAt: true,
            workspaceId: true,
            workspace: {
              select: {
                archivedAt: true,
              },
            },
          },
        },
        user: {
          select: {
            displayName: true,
          },
        },
      },
    });
  }

  async getProjectMemberAddedNotificationDetail(
    projectId: string,
    userId: string,
  ) {
    return this.prismaService.projectMember.findUnique({
      where: {
        projectId_userId: {
          projectId,
          userId,
        },
      },
      select: {
        role: true,
        joinedAt: true,
        project: {
          select: {
            id: true,
            name: true,
            archivedAt: true,
            workspaceId: true,
            workspace: {
              select: {
                id: true,
                name: true,
                archivedAt: true,
              },
            },
          },
        },
      },
    });
  }

  /** 取得單一專案的所有成員 */
  async getSingleProjectMember(
    projectId: string,
  ): Promise<ProjectMemberResponse[]> {
    const result = await this.prismaService.projectMember.findMany({
      where: {
        projectId,
      },
      select: {
        id: true,
        userId: true,
        role: true,
        user: {
          select: {
            displayName: true,
            avatar: {
              select: {
                smallUrl: true,
                mediumUrl: true,
              },
            },
          },
        },
      },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
    });
    return result;
  }

  /** 切換置頂狀態 */
  async switchPinnedStatus(
    projectId: string,
    userId: string,
    pinnedAt: Date | null,
  ): Promise<number> {
    const result = await this.prismaService.projectMember.updateMany({
      data: {
        pinnedAt,
      },
      where: {
        userId,
        projectId,
      },
    });
    return result.count;
  }

  /** 鎖住未封存專案的 projects 列（FOR UPDATE OF p），序列化會影響 OWNER 數量的併發異動。 */
  async lockProjectRow(
    projectId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; workspaceId: string } | null> {
    const rows = await tx.$queryRaw<Array<{ id: string; workspaceId: string }>>`
      SELECT 
        p.id AS "id",
        w.id AS "workspaceId"
      FROM projects AS p
      INNER JOIN workspaces AS w ON p.workspace_id = w.id
      WHERE p.id = ${projectId}::uuid AND p.archived_at IS NULL AND w.archived_at IS NULL
      FOR UPDATE OF p
    `;
    return rows[0] ?? null;
  }

  /** 依 projectId 與 memberId 查詢單一專案成員，同時限制 project scope 防止跨專案存取。 */
  async findMemberById(
    projectId: string,
    memberId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ id: string; userId: string; role: ProjectRole } | null> {
    const db = tx ?? this.prismaService;
    return db.projectMember.findFirst({
      where: { id: memberId, projectId },
      select: { id: true, userId: true, role: true },
    });
  }

  /** 計算指定專案目前的 OWNER 人數，供守住 ownerCount >= 1 不變量。 */
  async countOwners(
    projectId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prismaService;
    return db.projectMember.count({
      where: {
        projectId,
        role: 'OWNER',
      },
    });
  }

  /** 更新指定專案成員的角色，回傳受影響筆數。 */
  async updateMemberRole(
    projectId: string,
    memberId: string,
    role: ProjectRole,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prismaService;
    const result = await db.projectMember.updateMany({
      where: {
        id: memberId,
        projectId,
      },
      data: {
        role,
      },
    });
    return result.count;
  }

  /** 刪除指定專案成員，回傳受影響筆數。 */
  async deleteMember(
    projectId: string,
    memberId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const db = tx ?? this.prismaService;
    const result = await db.projectMember.deleteMany({
      where: {
        id: memberId,
        projectId,
      },
    });
    return result.count;
  }
}
