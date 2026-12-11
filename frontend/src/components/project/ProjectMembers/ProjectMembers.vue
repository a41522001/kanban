<template>
  <div class="project-members">
    <div class="project-members__heading">
      <div>
        <p class="project-members__eyebrow">{{ t('workspace.projects.selectedProject') }}</p>
        <h3>{{ project.name }}</h3>
      </div>
      <span class="project-members__status" :data-status="project.status">
        {{ t(`workspace.projects.status.${project.status}`) }}
      </span>
    </div>

    <p class="project-members__description">
      {{ project.description || t('workspace.projects.noDescription') }}
    </p>

    <div class="project-members__section-heading">
      <h4>{{ t('workspace.projects.members') }}</h4>
      <span v-if="!loading">{{
        t('workspace.projects.memberCount', { count: members.length })
      }}</span>
    </div>

    <div v-if="loading" class="project-members__list" aria-busy="true">
      <Skeleton v-for="index in 3" :key="index" class="h-12 w-full" />
    </div>
    <p v-else-if="!members.length" class="project-members__empty">
      {{ t('workspace.projects.noMembers') }}
    </p>
    <ul v-else class="project-members__list">
      <li v-for="member in members" :key="member.memberId" class="project-members__item">
        <!-- The name is shown next to it, so the avatar is decorative. -->
        <Avatar
          :name="member.displayName"
          :src="member.avatarUrl"
          :size="32"
          aria-hidden="true"
        />
        <span class="project-members__identity">
          <span class="project-members__name">{{ member.displayName }}</span>
          <span v-if="member.isCurrentUser" class="project-members__self-tag">
            {{ t('workspace.projects.currentUserTag') }}
          </span>
        </span>
        <span class="project-members__role" :data-role="member.role">
          {{ member.role }}
        </span>
      </li>
    </ul>

    <div class="project-members__actions">
      <Button
        v-if="canManageMembers"
        variant="outline"
        @click="$emit('manage-members')"
      >
        <UserPlus :size="17" aria-hidden="true" />
        {{ t('workspace.actions.manageMembers') }}
      </Button>
      <Button @click="$emit('enter-board')">
        {{ t('workspace.actions.enterBoard') }}
        <ArrowRight :size="17" aria-hidden="true" />
      </Button>
    </div>

    <div class="project-members__leave">
      <Button
        type="button"
        variant="outline"
        class="project-members__leave-button"
        @click="$emit('leave-project')"
      >
        <LogOut :size="16" aria-hidden="true" />
        {{ t('workspace.actions.leaveProject') }}
      </Button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { ArrowRight, LogOut, UserPlus } from 'lucide-vue-next';
import type { ProjectListItemDto, ProjectMemberDto } from '@kanban/contracts/project';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import Avatar from '@/components/shared/Avatar/Avatar.vue';

defineProps<{
  project: ProjectListItemDto;
  members: ProjectMemberDto[];
  loading: boolean;
  canManageMembers?: boolean;
}>();
defineEmits<{ 'enter-board': []; 'manage-members': []; 'leave-project': [] }>();
const { t } = useI18n();
</script>

<style scoped src="./ProjectMembers.css"></style>
