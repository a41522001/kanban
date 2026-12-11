import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { ApiResponse } from '@kanban/contracts/api';
import { ApiCode } from '@kanban/contracts/api';
import type {
  AddProjectMemberRequest,
  MemberCandidate,
  ProjectListItemDto,
  ProjectMemberDto,
  RemoveProjectMemberRequest,
  UpdateProjectMemberRoleRequest,
  UpdateProjectMemberRoleResult,
} from '@kanban/contracts/project';
import ProjectAddMemberDialog from './ProjectAddMemberDialog.vue';
import { i18n } from '@/i18n';
import {
  addProjectMemberApi,
  getProjectMemberCandidatesApi,
  removeProjectMemberApi,
  updateProjectMemberRoleApi,
} from '@/services/project';

vi.mock('@/services/project', () => ({
  addProjectMemberApi: vi.fn<(data: AddProjectMemberRequest) => Promise<ApiResponse<null>>>(),
  getProjectMemberCandidatesApi:
    vi.fn<(projectId: string) => Promise<ApiResponse<MemberCandidate[]>>>(),
  updateProjectMemberRoleApi:
    vi.fn<
      (data: UpdateProjectMemberRoleRequest) => Promise<ApiResponse<UpdateProjectMemberRoleResult>>
    >(),
  removeProjectMemberApi: vi.fn<(data: RemoveProjectMemberRequest) => Promise<ApiResponse<null>>>(),
}));
vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() },
}));

const apiResponse = <T>(data: T): ApiResponse<T> => ({
  code: ApiCode.Success,
  data,
  message: 'ok',
  time: '',
  error: null,
});
const project: ProjectListItemDto = {
  id: 'project-1',
  workspaceId: 'workspace-1',
  name: 'Flowboard',
  description: null,
  status: 'ACTIVE',
  createdAt: '2026-09-18T00:00:00.000Z',
  updatedAt: '2026-09-18T00:00:00.000Z',
  pinnedAt: null,
  currentUserRole: 'OWNER',
};
const members: ProjectMemberDto[] = [
  {
    memberId: 'member-owner',
    displayName: 'Jeffery',
    role: 'OWNER',
    avatarUrl: '/media/avatars/jeffery/sm.webp',
    isCurrentUser: true,
  },
  {
    memberId: 'member-alex',
    displayName: 'Alex',
    role: 'EDITOR',
    avatarUrl: null,
    isCurrentUser: false,
  },
];
const candidates: MemberCandidate[] = [
  {
    workspaceMemberId: 'workspace-member-owner',
    displayName: 'Jeffery',
    projectRole: 'OWNER',
    avatarUrl: '/media/avatars/jeffery/sm.webp',
  },
  {
    workspaceMemberId: 'workspace-member-mina',
    displayName: 'Mina',
    projectRole: null,
    avatarUrl: null,
  },
];

const passthroughStub = { template: '<div><slot /></div>' };
const alertDialogStub = {
  props: ['open'],
  template: '<div v-if="open" data-testid="remove-confirm"><slot /></div>',
};
const mountDialog = () =>
  mount(ProjectAddMemberDialog, {
    props: {
      open: true,
      project,
      workspaceName: 'Jeffery 的工作區',
      memberCount: members.length,
      members,
    },
    global: {
      plugins: [i18n],
      stubs: {
        Dialog: passthroughStub,
        DialogContent: passthroughStub,
        DialogHeader: passthroughStub,
        DialogTitle: passthroughStub,
        DialogDescription: passthroughStub,
        DialogFooter: passthroughStub,
        AlertDialog: alertDialogStub,
        AlertDialogContent: passthroughStub,
        AlertDialogHeader: passthroughStub,
        AlertDialogTitle: passthroughStub,
        AlertDialogDescription: passthroughStub,
        AlertDialogFooter: passthroughStub,
        AlertDialogCancel: { template: '<button type="button"><slot /></button>' },
      },
    },
  });

describe('ProjectAddMemberDialog', () => {
  beforeEach(() => {
    vi.mocked(getProjectMemberCandidatesApi).mockReset();
    vi.mocked(addProjectMemberApi).mockReset();
    vi.mocked(updateProjectMemberRoleApi).mockReset();
    vi.mocked(removeProjectMemberApi).mockReset();
    vi.mocked(getProjectMemberCandidatesApi).mockResolvedValue(apiResponse(candidates));
    vi.mocked(addProjectMemberApi).mockResolvedValue(apiResponse(null));
    vi.mocked(updateProjectMemberRoleApi).mockResolvedValue(
      apiResponse({ memberId: 'member-alex', role: 'OWNER' }),
    );
    vi.mocked(removeProjectMemberApi).mockResolvedValue(apiResponse(null));
  });

  it('開啟時預設顯示既有成員分頁，本人列為唯讀、其他成員可調整角色與移除', async () => {
    const wrapper = mountDialog();
    await flushPromises();

    const rows = wrapper.findAll('.project-add-member-dialog__member-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.find('select').exists()).toBe(false);
    expect(rows[0]!.find('.project-add-member-dialog__remove-button').exists()).toBe(false);
    expect(rows[1]!.find('select').exists()).toBe(true);
    expect(rows[1]!.find('.project-add-member-dialog__remove-button').exists()).toBe(true);

    const select = rows[1]!.get('select');
    await select.setValue('OWNER');
    await flushPromises();

    expect(updateProjectMemberRoleApi).toHaveBeenCalledWith({
      projectId: 'project-1',
      memberId: 'member-alex',
      role: 'OWNER',
    });
    expect(wrapper.emitted('role-updated')).toEqual([['member-alex', 'OWNER']]);
  });

  it('點移除成員會先開啟確認對話框，確認後才呼叫 removeProjectMemberApi', async () => {
    const wrapper = mountDialog();
    await flushPromises();

    await wrapper.get('.project-add-member-dialog__remove-button').trigger('click');
    expect(wrapper.find('[data-testid="remove-confirm"]').exists()).toBe(true);
    expect(removeProjectMemberApi).not.toHaveBeenCalled();

    const confirmButtons = wrapper.findAll('[data-testid="remove-confirm"] button');
    await confirmButtons[confirmButtons.length - 1]!.trigger('click');
    await flushPromises();

    expect(removeProjectMemberApi).toHaveBeenCalledWith({
      projectId: 'project-1',
      memberId: 'member-alex',
    });
    expect(wrapper.emitted('member-removed')).toEqual([['member-alex']]);
  });

  it('切到新增成員分頁後載入候選人，新增成功後留在該分頁並重新載入候選清單', async () => {
    const wrapper = mountDialog();
    await flushPromises();

    const [, addTab] = wrapper.findAll('[role="tab"]');
    await addTab!.trigger('click');
    await flushPromises();

    const candidateButtons = wrapper.findAll('.project-add-member-dialog__candidate');
    expect(candidateButtons).toHaveLength(2);
    expect(candidateButtons[0]?.attributes('disabled')).toBeDefined();
    expect(candidateButtons[0]?.text()).toContain('已是專案成員');

    await candidateButtons[1]?.trigger('click');
    await wrapper.get('input[value="VIEWER"]').setValue(true);
    await wrapper.get('.project-add-member-dialog__footer button:last-child').trigger('click');
    await flushPromises();

    expect(addProjectMemberApi).toHaveBeenCalledWith({
      projectId: 'project-1',
      workspaceMemberId: 'workspace-member-mina',
      role: 'VIEWER',
    });
    expect(wrapper.emitted('added')).toEqual([['workspace-member-mina']]);
    expect(getProjectMemberCandidatesApi).toHaveBeenCalledTimes(2);
    expect(addTab!.attributes('aria-selected')).toBe('true');
  });

  it('新增成員分頁載入失敗時顯示可重試狀態', async () => {
    vi.mocked(getProjectMemberCandidatesApi).mockRejectedValueOnce(new Error('offline'));
    const wrapper = mountDialog();
    const [, addTab] = wrapper.findAll('[role="tab"]');
    await addTab!.trigger('click');
    await flushPromises();

    expect(wrapper.get('[role="alert"]').text()).toContain('無法載入成員');
    await wrapper.get('[role="alert"] button').trigger('click');
    await flushPromises();

    expect(getProjectMemberCandidatesApi).toHaveBeenCalledTimes(2);
    expect(wrapper.findAll('.project-add-member-dialog__candidate')).toHaveLength(2);
  });

  it('切回既有成員再切到新增成員時，會重新抓取最新候選清單', async () => {
    const wrapper = mountDialog();
    await flushPromises();

    const [existingTab, addTab] = wrapper.findAll('[role="tab"]');
    await addTab!.trigger('click');
    await flushPromises();
    expect(getProjectMemberCandidatesApi).toHaveBeenCalledTimes(1);

    await existingTab!.trigger('click');
    await addTab!.trigger('click');
    await flushPromises();
    expect(getProjectMemberCandidatesApi).toHaveBeenCalledTimes(2);
  });
});
