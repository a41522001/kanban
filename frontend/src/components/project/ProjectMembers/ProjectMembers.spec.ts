import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import type { ProjectListItemDto, ProjectMemberDto } from '@kanban/contracts/project';
import { i18n } from '@/i18n';
import ProjectMembers from './ProjectMembers.vue';

const project: ProjectListItemDto = {
  id: 'project-1',
  workspaceId: 'workspace-1',
  name: 'Flowboard',
  description: null,
  status: 'ACTIVE',
  createdAt: '2026-10-24T00:00:00.000Z',
  updatedAt: '2026-10-24T00:00:00.000Z',
  pinnedAt: null,
  currentUserRole: 'OWNER',
};

const mountMembers = (members: ProjectMemberDto[], canManageMembers = false) =>
  mount(ProjectMembers, {
    props: { project, members, loading: false, canManageMembers },
    global: { plugins: [i18n] },
  });

describe('ProjectMembers', () => {
  it('顯示成員頭像、名稱、角色標籤與本人標記', () => {
    const wrapper = mountMembers([
      {
        memberId: 'member-1',
        displayName: 'Ada',
        role: 'OWNER',
        avatarUrl: '/media/avatars/ada/sm.webp',
        isCurrentUser: true,
      },
      {
        memberId: 'member-2',
        displayName: 'bob',
        role: 'EDITOR',
        avatarUrl: null,
        isCurrentUser: false,
      },
    ]);
    const [first, second] = wrapper.findAll('li');

    expect(first!.get('img').attributes('src')).toBe('/media/avatars/ada/sm.webp');
    expect(first!.text()).toContain('Ada');
    expect(first!.text()).toContain('OWNER');
    expect(first!.find('.project-members__self-tag').exists()).toBe(true);
    expect(second!.find('img').exists()).toBe(false);
    expect(second!.text()).toContain('B');
    expect(second!.text()).toContain('bob');
    expect(second!.text()).toContain('EDITOR');
    expect(second!.find('.project-members__self-tag').exists()).toBe(false);
  });

  it('頭像是裝飾用途，不讓螢幕閱讀器重複念出名稱', () => {
    const wrapper = mountMembers([
      {
        memberId: 'member-1',
        displayName: 'Ada',
        role: 'OWNER',
        avatarUrl: '/media/avatars/ada/sm.webp',
        isCurrentUser: true,
      },
    ]);

    expect(wrapper.get('.shared-avatar').attributes('aria-hidden')).toBe('true');
  });

  it('點擊離開專案按鈕發出 leave-project 事件，且所有角色都能點擊', async () => {
    const wrapper = mountMembers(
      [
        {
          memberId: 'member-1',
          displayName: 'Ada',
          role: 'OWNER',
          avatarUrl: null,
          isCurrentUser: true,
        },
      ],
      false,
    );

    const leaveButton = wrapper.get('.project-members__leave-button');
    expect(leaveButton.attributes('disabled')).toBeUndefined();
    await leaveButton.trigger('click');

    expect(wrapper.emitted('leave-project')).toHaveLength(1);
  });
});
