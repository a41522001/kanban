import { verifyTestUser } from './helpers/verify-test-user';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import TestAgent from 'supertest/lib/agent';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { ApiCode, type ApiResponse } from '@kanban/contracts/api';
import type { WorkspaceDto } from '@kanban/contracts/workspaces';
import type { FindByRecipientResponse } from '@kanban/contracts/notification';
import type {
  MemberCandidate,
  ProjectListItemDto,
  ProjectMemberAddedNotificationDetail,
  ProjectMemberDto,
  UpdateProjectMemberRoleResult,
} from '@kanban/contracts/project';

describe('Project (e2e)', () => {
  let app: INestApplication<App>;
  const workspaceOwner = {
    email: 'owner@gmail.com',
    password: 'ownerowner',
    name: 'owner',
  };
  const workspaceMember1 = {
    email: 'member1@gmail.com',
    password: 'member1mebmer1',
    name: 'member1',
  };
  const workspaceMember2 = {
    email: 'member2@gmail.com',
    password: 'member2mebmer2',
    name: 'member2',
  };
  const workspaceMember3 = {
    email: 'member3@gmail.com',
    password: 'member3mebmer3',
    name: 'member3',
  };

  let workspaceId: string = '';
  let projectId: string = '';
  let ownerAgent: TestAgent;
  let member1Agent: TestAgent;
  let member2Agent: TestAgent;
  let member3Agent: TestAgent;
  let memberCandidate: MemberCandidate[] = [];
  const projectDetail = {
    name: 'kanban',
    description: '這是測試專案',
    workspaceId: '',
  };
  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    ownerAgent = request.agent(app.getHttpServer());
    member1Agent = request.agent(app.getHttpServer());
    member2Agent = request.agent(app.getHttpServer());
    member3Agent = request.agent(app.getHttpServer());
    // 註冊
    await ownerAgent.post('/auth/signup').send(workspaceOwner).expect(201);
    await verifyTestUser(app, workspaceOwner.email);
    await member1Agent.post('/auth/signup').send(workspaceMember1).expect(201);
    await verifyTestUser(app, workspaceMember1.email);
    await member2Agent.post('/auth/signup').send(workspaceMember2).expect(201);
    await verifyTestUser(app, workspaceMember2.email);
    await member3Agent.post('/auth/signup').send(workspaceMember3).expect(201);
    await verifyTestUser(app, workspaceMember3.email);
    // 邀請人登入
    await ownerAgent
      .post('/auth/login')
      .send({
        email: workspaceOwner.email,
        password: workspaceOwner.password,
      })
      .expect(200);
    // 建立工作區
    const createWorkspaceResponse = await ownerAgent.post('/workspaces/').send({
      name: '測試工作區',
    });
    const createWorkspaceResponseBody =
      createWorkspaceResponse.body as ApiResponse<WorkspaceDto>;
    workspaceId = createWorkspaceResponseBody.data!.id;
    projectDetail.workspaceId = createWorkspaceResponseBody.data!.id;
    // 邀請成員進工作區
    await ownerAgent
      .post('/workspaceInvitation/invite')
      .send({
        workspaceId,
        email: workspaceMember1.email,
      })
      .expect(201);
    await ownerAgent
      .post('/workspaceInvitation/invite')
      .send({
        workspaceId,
        email: workspaceMember2.email,
      })
      .expect(201);
    await ownerAgent
      .post('/workspaceInvitation/invite')
      .send({
        workspaceId,
        email: workspaceMember3.email,
      })
      .expect(201);
    // 成員1, 2, 3登入並接受工作區邀請
    // 成員1
    await member1Agent
      .post('/auth/login')
      .send({
        email: workspaceMember1.email,
        password: workspaceMember1.password,
      })
      .expect(200);
    const member1GetNotificationResponseBody = (
      await member1Agent.get('/notifications/').expect(200)
    ).body as ApiResponse<FindByRecipientResponse>;
    await member1Agent
      .post('/workspaceInvitation/accept')
      .send({
        invitationId:
          member1GetNotificationResponseBody.data!.items[0].resourceId!,
      })
      .expect(200);
    // 成員2
    await member2Agent
      .post('/auth/login')
      .send({
        email: workspaceMember2.email,
        password: workspaceMember2.password,
      })
      .expect(200);
    const member2GetNotificationResponseBody = (
      await member2Agent.get('/notifications/').expect(200)
    ).body as ApiResponse<FindByRecipientResponse>;
    await member2Agent
      .post('/workspaceInvitation/accept')
      .send({
        invitationId:
          member2GetNotificationResponseBody.data!.items[0].resourceId!,
      })
      .expect(200);
    // 成員3
    await member3Agent
      .post('/auth/login')
      .send({
        email: workspaceMember3.email,
        password: workspaceMember3.password,
      })
      .expect(200);
    const member3GetNotificationResponseBody = (
      await member3Agent.get('/notifications/').expect(200)
    ).body as ApiResponse<FindByRecipientResponse>;
    await member3Agent
      .post('/workspaceInvitation/accept')
      .send({
        invitationId:
          member3GetNotificationResponseBody.data!.items[0].resourceId!,
      })
      .expect(200);
  });

  it('在邀請專案成員列表會看到4位候選人', async () => {
    // 建立專案
    await ownerAgent.post('/project/').send(projectDetail).expect(201);
    const projectResponseBody = (
      await ownerAgent.get(`/project/${workspaceId}`).expect(200)
    ).body as ApiResponse<ProjectListItemDto[]>;
    if (!projectResponseBody.data) {
      throw new Error('取得專案成功，但 response data 為 null');
    }
    expect(projectResponseBody.data).toHaveLength(1);
    projectId = projectResponseBody.data[0].id;

    // 取得候選人
    const memberCandidatesBody = (
      await ownerAgent
        .get(`/project/${projectId}/memberCandidates/`)
        .expect(200)
    ).body as ApiResponse<MemberCandidate[]>;
    if (!memberCandidatesBody.data) {
      throw new Error('取得候選人成功，但 response data 為 null');
    }
    expect(memberCandidatesBody.data).toHaveLength(4);
    memberCandidate = memberCandidatesBody.data;
  });

  it('增加工作區成員1至測試專案', async () => {
    const targetCandidate = memberCandidate.find(
      (c) => c.displayName === workspaceMember1.name,
    );
    await ownerAgent
      .post('/project/addMember/')
      .send({
        projectId,
        workspaceMemberId: targetCandidate!.workspaceMemberId,
        role: 'EDITOR',
      })
      .expect(201);
  });

  it('成員1取得通知後可找到新增至Project的詳細資訊', async () => {
    const member1GetNotificationResponseBody = (
      await member1Agent.get('/notifications/').expect(200)
    ).body as ApiResponse<FindByRecipientResponse>;
    const notification = member1GetNotificationResponseBody.data!.items;
    expect(notification[0].type).toBe('PROJECT_MEMBER_ADDED');
    const notificationDetailBody = (
      await member1Agent.get(
        `/project/notificationDetail/${notification[0].id}/`,
      )
    ).body as ApiResponse<ProjectMemberAddedNotificationDetail>;
    if (!notificationDetailBody.data) {
      throw new Error('取得notification detail成功，但 response data 為 null');
    }
    expect(notificationDetailBody.data.projectName).toBe(projectDetail.name);
    expect(notificationDetailBody.data.projectId).toBe(projectId);
    expect(notificationDetailBody.data.workspaceId).toBe(workspaceId);
    expect(notificationDetailBody.data.role).toBe('EDITOR');
    expect(notificationDetailBody.data.inviterName).toBe(workspaceOwner.name);
  });

  it('重複將成員1加入專案應拋出 409 Conflict', async () => {
    const targetCandidate = memberCandidate.find(
      (c) => c.displayName === workspaceMember1.name,
    );
    await ownerAgent
      .post('/project/addMember/')
      .send({
        projectId,
        workspaceMemberId: targetCandidate!.workspaceMemberId,
        role: 'EDITOR',
      })
      .expect(409);
  });

  describe('專案成員查詢、修改角色、移除與離開', () => {
    const getMembers = async (agent: TestAgent) => {
      const res = await agent.get(`/project/${projectId}/members`).expect(200);
      return (res.body as ApiResponse<ProjectMemberDto[]>).data!;
    };

    it('GET /project/:workspaceId 應帶 currentUserRole；GET /project/:projectId/members 應帶 isCurrentUser 並拒絕非成員', async () => {
      // Arrange & Act
      const ownerProjectsRes = await ownerAgent
        .get(`/project/${workspaceId}`)
        .expect(200);
      const member1ProjectsRes = await member1Agent
        .get(`/project/${workspaceId}`)
        .expect(200);
      const ownerMembers = await getMembers(ownerAgent);
      const nonMemberRes = await member3Agent
        .get(`/project/${projectId}/members`)
        .expect(404);

      // Assert
      const ownerProjects = (
        ownerProjectsRes.body as ApiResponse<ProjectListItemDto[]>
      ).data!;
      const member1Projects = (
        member1ProjectsRes.body as ApiResponse<ProjectListItemDto[]>
      ).data!;
      expect(ownerProjects[0].currentUserRole).toBe('OWNER');
      expect(member1Projects[0].currentUserRole).toBe('EDITOR');
      expect(
        ownerMembers.find((m) => m.displayName === workspaceOwner.name),
      ).toMatchObject({ role: 'OWNER', isCurrentUser: true });
      expect(
        ownerMembers.find((m) => m.displayName === workspaceMember1.name),
      ).toMatchObject({ role: 'EDITOR', isCurrentUser: false });
      expect((nonMemberRes.body as ApiResponse<null>).code).toBe(
        ApiCode.ResourceNotFound,
      );
    });

    it('最後一位 OWNER 嘗試離開專案應回 409 ProjectLastOwnerConflict (8001)', async () => {
      // Act
      const res = await ownerAgent
        .post('/project/leave')
        .send({ projectId })
        .expect(409);

      // Assert
      expect((res.body as ApiResponse<null>).code).toBe(
        ApiCode.ProjectLastOwnerConflict,
      );
    });

    it('OWNER 可將成員1升級為 OWNER 再降級為 VIEWER；不可改自己角色；非 OWNER 不可改角色', async () => {
      // Arrange
      const members = await getMembers(ownerAgent);
      const ownerMember = members.find(
        (m) => m.displayName === workspaceOwner.name,
      )!;
      const member1 = members.find(
        (m) => m.displayName === workspaceMember1.name,
      )!;

      // Act & Assert: 不可修改自己角色
      const selfRes = await ownerAgent
        .patch('/project/updateMemberRole')
        .send({ projectId, memberId: ownerMember.memberId, role: 'EDITOR' })
        .expect(400);
      expect((selfRes.body as ApiResponse<null>).code).toBe(
        ApiCode.RequestError,
      );

      // Act & Assert: 非 OWNER 不可改角色
      await member1Agent
        .patch('/project/updateMemberRole')
        .send({ projectId, memberId: ownerMember.memberId, role: 'VIEWER' })
        .expect(403);

      // Act & Assert: OWNER 升級 member1 → OWNER
      const promoteRes = await ownerAgent
        .patch('/project/updateMemberRole')
        .send({ projectId, memberId: member1.memberId, role: 'OWNER' })
        .expect(200);
      expect(
        (promoteRes.body as ApiResponse<UpdateProjectMemberRoleResult>).data,
      ).toEqual({ memberId: member1.memberId, role: 'OWNER' });

      // Act & Assert: 同角色冪等回 200
      await ownerAgent
        .patch('/project/updateMemberRole')
        .send({ projectId, memberId: member1.memberId, role: 'OWNER' })
        .expect(200);

      // Act & Assert: 降級回 VIEWER
      const demoteRes = await ownerAgent
        .patch('/project/updateMemberRole')
        .send({ projectId, memberId: member1.memberId, role: 'VIEWER' })
        .expect(200);
      expect(
        (demoteRes.body as ApiResponse<UpdateProjectMemberRoleResult>).data,
      ).toEqual({ memberId: member1.memberId, role: 'VIEWER' });

      const updatedMembers = await getMembers(ownerAgent);
      expect(
        updatedMembers.find((m) => m.memberId === member1.memberId)?.role,
      ).toBe('VIEWER');
    });

    it('兩位 OWNER 同時互相移除對方時，行鎖保證至少保留一位 OWNER（1 個 200、1 個 403/409）', async () => {
      // Arrange: 建一個獨立專案並把 member2 加為第二位 OWNER
      const createRes = await ownerAgent
        .post('/project/')
        .send({ name: 'Concurrent Owner Project', workspaceId })
        .expect(201);
      expect(createRes.status).toBe(201);
      const listRes = await ownerAgent
        .get(`/project/${workspaceId}`)
        .expect(200);
      const concurrentProject = (
        listRes.body as ApiResponse<ProjectListItemDto[]>
      ).data!.find((p) => p.name === 'Concurrent Owner Project')!;
      const member2Candidate = memberCandidate.find(
        (c) => c.displayName === workspaceMember2.name,
      )!;
      await ownerAgent
        .post('/project/addMember/')
        .send({
          projectId: concurrentProject.id,
          workspaceMemberId: member2Candidate.workspaceMemberId,
          role: 'EDITOR',
        })
        .expect(201);
      const initialMembers = (
        await ownerAgent
          .get(`/project/${concurrentProject.id}/members`)
          .expect(200)
      ).body as ApiResponse<ProjectMemberDto[]>;
      const ownerRow = initialMembers.data!.find(
        (m) => m.displayName === workspaceOwner.name,
      )!;
      const member2Row = initialMembers.data!.find(
        (m) => m.displayName === workspaceMember2.name,
      )!;
      await ownerAgent
        .patch('/project/updateMemberRole')
        .send({
          projectId: concurrentProject.id,
          memberId: member2Row.memberId,
          role: 'OWNER',
        })
        .expect(200);

      // Act: 兩位 OWNER 同時互相移除對方
      const [resA, resB] = await Promise.all([
        ownerAgent.post('/project/removeMember').send({
          projectId: concurrentProject.id,
          memberId: member2Row.memberId,
        }),
        member2Agent.post('/project/removeMember').send({
          projectId: concurrentProject.id,
          memberId: ownerRow.memberId,
        }),
      ]);

      // Assert: 恰好一位成功（200），另一位被鎖內重驗擋下（403 或 409）
      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses[0]).toBe(200);
      expect([403, 409]).toContain(statuses[1]);
    });

    it('OWNER 移除自己回 400；移除他人成功後對方無法再讀取成員；EDITOR 可自行離開專案', async () => {
      // Arrange: 加入 member2 為 EDITOR
      const member2Candidate = memberCandidate.find(
        (c) => c.displayName === workspaceMember2.name,
      )!;
      await ownerAgent
        .post('/project/addMember/')
        .send({
          projectId,
          workspaceMemberId: member2Candidate.workspaceMemberId,
          role: 'EDITOR',
        })
        .expect(201);
      const members = await getMembers(ownerAgent);
      const ownerRow = members.find(
        (m) => m.displayName === workspaceOwner.name,
      )!;
      const member1Row = members.find(
        (m) => m.displayName === workspaceMember1.name,
      )!;

      // Act & Assert: 禁止在 removeMember 移除自己
      await ownerAgent
        .post('/project/removeMember')
        .send({ projectId, memberId: ownerRow.memberId })
        .expect(400);

      // Act & Assert: OWNER 移除 member1 成功，且 member1 無法再查成員
      await ownerAgent
        .post('/project/removeMember')
        .send({ projectId, memberId: member1Row.memberId })
        .expect(200);
      await member1Agent.get(`/project/${projectId}/members`).expect(404);

      // Act & Assert: member2 自行離開專案成功，再次離開回 404 ResourceNotFound
      await member2Agent.post('/project/leave').send({ projectId }).expect(200);
      const leaveAgain = await member2Agent
        .post('/project/leave')
        .send({ projectId })
        .expect(404);
      expect((leaveAgain.body as ApiResponse<null>).code).toBe(
        ApiCode.ResourceNotFound,
      );
    });
  });

  afterAll(async () => {
    await app.close();
  });
});
