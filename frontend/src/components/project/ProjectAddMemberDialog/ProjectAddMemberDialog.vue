<template>
  <Dialog :open="open" @update:open="handleOpenChange">
    <DialogContent
      class="project-add-member-dialog"
      :show-close-button="false"
      @escape-key-down="handleDismissAttempt"
      @pointer-down-outside="handleDismissAttempt"
    >
      <DialogHeader class="project-add-member-dialog__header">
        <div class="project-add-member-dialog__heading-copy">
          <DialogTitle class="project-add-member-dialog__title">
            {{ t('workspace.projectMembers.manageTitle') }}
          </DialogTitle>
          <DialogDescription class="project-add-member-dialog__description">
            {{ t('workspace.projectMembers.manageDescription', { workspace: workspaceName }) }}
          </DialogDescription>
        </div>
        <button
          type="button"
          class="project-add-member-dialog__close"
          :aria-label="t('workspace.projectMembers.close')"
          :disabled="isBusy"
          @click="closeDialog"
        >
          <X :size="20" aria-hidden="true" />
        </button>
      </DialogHeader>

      <section class="project-add-member-dialog__context">
        <span class="project-add-member-dialog__project-mark" aria-hidden="true">
          {{ project.name.trim().charAt(0).toUpperCase() || '?' }}
        </span>
        <span class="project-add-member-dialog__context-copy">
          <strong>{{ project.name }}</strong>
          <span>
            {{ t('workspace.projectMembers.currentCount', { count: effectiveMemberCount }) }}
          </span>
        </span>
      </section>

      <div class="project-add-member-dialog__tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="project-add-member-dialog__tab"
          :class="{ 'project-add-member-dialog__tab--active': activeTab === 'existing' }"
          :aria-selected="activeTab === 'existing'"
          :disabled="isBusy"
          @click="switchTab('existing')"
        >
          {{ t('workspace.projectMembers.existingTab', { count: effectiveMemberCount }) }}
        </button>
        <button
          type="button"
          role="tab"
          class="project-add-member-dialog__tab"
          :class="{ 'project-add-member-dialog__tab--active': activeTab === 'add' }"
          :aria-selected="activeTab === 'add'"
          :disabled="isBusy"
          @click="switchTab('add')"
        >
          {{ t('workspace.projectMembers.addTab') }}
        </button>
      </div>

      <!-- Tab 1: Existing Members -->
      <div
        v-if="activeTab === 'existing'"
        class="project-add-member-dialog__body"
        role="tabpanel"
        aria-live="polite"
      >
        <div class="project-add-member-dialog__section-bar">
          <p class="project-add-member-dialog__section-label">
            {{ t('workspace.projectMembers.existingMembers') }}
          </p>
          <span class="project-add-member-dialog__section-hint">
            {{ t('workspace.projectMembers.realtimeHint') }}
          </span>
        </div>

        <div v-if="membersLoading" class="project-add-member-dialog__member-list" aria-busy="true">
          <div v-for="index in 3" :key="index" class="project-add-member-dialog__skeleton-row">
            <Skeleton class="size-9 rounded-full" />
            <span>
              <Skeleton class="h-3 w-28" />
              <Skeleton class="mt-2 h-2 w-20" />
            </span>
          </div>
        </div>

        <p v-else-if="!members.length" class="project-add-member-dialog__state">
          {{ t('workspace.projects.noMembers') }}
        </p>

        <ul v-else class="project-add-member-dialog__member-list">
          <li
            v-for="member in members"
            :key="member.memberId"
            class="project-add-member-dialog__member-row"
            :class="{ 'project-add-member-dialog__member-row--self': member.isCurrentUser }"
          >
            <Avatar
              :name="member.displayName"
              :src="member.avatarUrl"
              :size="40"
              aria-hidden="true"
            />
            <span class="project-add-member-dialog__member-copy">
              <span class="project-add-member-dialog__member-name-line">
                <strong>{{ member.displayName }}</strong>
                <span v-if="member.isCurrentUser" class="project-add-member-dialog__self-badge">
                  {{ t('workspace.projects.currentUserTag') }}
                </span>
              </span>
              <small>{{ t(`workspace.projectMembers.roles.${member.role}.description`) }}</small>
            </span>

            <div class="project-add-member-dialog__member-controls">
              <template v-if="member.isCurrentUser">
                <span class="project-add-member-dialog__role-pill" :data-role="member.role">
                  {{ member.role }}
                </span>
                <span class="project-add-member-dialog__self-note">
                  {{ t('workspace.projectMembers.currentAccount') }}
                </span>
              </template>
              <template v-else>
                <select
                  class="project-add-member-dialog__role-select"
                  :value="member.role"
                  :aria-label="
                    t('workspace.projectMembers.roleSelectLabel', { name: member.displayName })
                  "
                  :disabled="updatingMemberIds.has(member.memberId) || isRemoving"
                  @change="handleRoleChange(member, $event)"
                >
                  <option
                    v-for="roleOption in allRoleOptions"
                    :key="roleOption"
                    :value="roleOption"
                  >
                    {{ roleOption }}
                  </option>
                </select>
                <button
                  type="button"
                  class="project-add-member-dialog__remove-button"
                  :aria-label="
                    t('workspace.projectMembers.removeMemberLabel', { name: member.displayName })
                  "
                  :disabled="updatingMemberIds.has(member.memberId) || isRemoving"
                  @click="openRemoveConfirm(member)"
                >
                  <Trash2 :size="15" aria-hidden="true" />
                  <span>{{ t('workspace.projectMembers.removeAction') }}</span>
                </button>
              </template>
            </div>
          </li>
        </ul>

        <p class="project-add-member-dialog__rule-hint">
          {{ t('workspace.projectMembers.ruleHint') }}
        </p>
      </div>

      <!-- Tab 2: Add Members -->
      <template v-else>
        <div class="project-add-member-dialog__search-section">
          <label for="project-member-search">{{
            t('workspace.projectMembers.workspaceMembers')
          }}</label>
          <div class="project-add-member-dialog__search">
            <Search :size="18" aria-hidden="true" />
            <input
              id="project-member-search"
              v-model="searchQuery"
              type="search"
              :placeholder="t('workspace.projectMembers.searchPlaceholder')"
              :disabled="isLoading || isSubmitting"
            />
          </div>
        </div>

        <div class="project-add-member-dialog__body" role="tabpanel" aria-live="polite">
          <template v-if="isLoading">
            <p class="project-add-member-dialog__section-label">
              {{ t('workspace.projectMembers.availableMembers') }}
            </p>
            <div class="project-add-member-dialog__candidate-list" aria-busy="true">
              <div v-for="index in 4" :key="index" class="project-add-member-dialog__skeleton-row">
                <Skeleton class="size-9 rounded-full" />
                <span>
                  <Skeleton class="h-3 w-28" />
                  <Skeleton class="mt-2 h-2 w-20" />
                </span>
              </div>
            </div>
            <p class="project-add-member-dialog__status">
              {{ t('workspace.projectMembers.loading') }}
            </p>
          </template>

          <div v-else-if="loadError" class="project-add-member-dialog__state" role="alert">
            <CircleAlert :size="28" aria-hidden="true" />
            <strong>{{ t('workspace.projectMembers.loadErrorTitle') }}</strong>
            <p>{{ t('workspace.projectMembers.loadErrorDescription') }}</p>
            <Button type="button" variant="outline" size="sm" @click="void loadCandidates()">
              {{ t('workspace.actions.retry') }}
            </Button>
          </div>

          <div v-else-if="!filteredCandidates.length" class="project-add-member-dialog__state">
            <SearchX :size="28" aria-hidden="true" />
            <strong>{{ t('workspace.projectMembers.emptyTitle') }}</strong>
            <p>{{ t('workspace.projectMembers.emptyDescription') }}</p>
          </div>

          <template v-else>
            <p class="project-add-member-dialog__section-label">
              {{ t('workspace.projectMembers.availableMembers') }}
            </p>
            <ul class="project-add-member-dialog__candidate-list">
              <li v-for="candidate in filteredCandidates" :key="candidate.workspaceMemberId">
                <button
                  type="button"
                  class="project-add-member-dialog__candidate"
                  :class="{
                    'project-add-member-dialog__candidate--selected':
                      selectedWorkspaceMemberId === candidate.workspaceMemberId,
                    'project-add-member-dialog__candidate--joined': candidate.projectRole,
                  }"
                  :disabled="Boolean(candidate.projectRole) || isSubmitting"
                  :aria-pressed="
                    candidate.projectRole
                      ? undefined
                      : selectedWorkspaceMemberId === candidate.workspaceMemberId
                  "
                  @click="selectedWorkspaceMemberId = candidate.workspaceMemberId"
                >
                  <!-- The name is shown next to it, so the avatar is decorative. -->
                  <Avatar
                    :name="candidate.displayName"
                    :src="candidate.avatarUrl"
                    :size="40"
                    aria-hidden="true"
                  />
                  <span class="project-add-member-dialog__candidate-copy">
                    <strong>{{ candidate.displayName }}</strong>
                    <small v-if="candidate.projectRole">
                      {{
                        t('workspace.projectMembers.joinedWithRole', {
                          role: getRoleLabel(candidate.projectRole),
                        })
                      }}
                    </small>
                    <small v-else>{{ t('workspace.projectMembers.workspaceMember') }}</small>
                  </span>
                  <span
                    v-if="candidate.projectRole"
                    class="project-add-member-dialog__joined-badge"
                  >
                    {{ t('workspace.projectMembers.joined') }}
                  </span>
                  <span v-else class="project-add-member-dialog__selection" aria-hidden="true">
                    <Check
                      v-if="selectedWorkspaceMemberId === candidate.workspaceMemberId"
                      :size="14"
                    />
                  </span>
                </button>
              </li>
            </ul>

            <fieldset class="project-add-member-dialog__roles" :disabled="isSubmitting">
              <legend>{{ t('workspace.projectMembers.projectRole') }}</legend>
              <label
                v-for="roleOption in assignableRoleOptions"
                :key="roleOption"
                class="project-add-member-dialog__role"
                :class="{ 'project-add-member-dialog__role--selected': role === roleOption }"
              >
                <span>
                  <strong>{{ roleOption }}</strong>
                  <small>{{ t(`workspace.projectMembers.roles.${roleOption}.description`) }}</small>
                </span>
                <input v-model="role" type="radio" name="project-role" :value="roleOption" />
              </label>
            </fieldset>
          </template>
        </div>

        <p v-if="submitError" class="project-add-member-dialog__submit-error" role="alert">
          <CircleAlert :size="18" aria-hidden="true" />
          <span>{{ submitError }}</span>
        </p>
      </template>

      <DialogFooter class="project-add-member-dialog__footer">
        <template v-if="activeTab === 'existing'">
          <Button type="button" :disabled="isBusy" @click="closeDialog">
            {{ t('workspace.actions.done') }}
          </Button>
        </template>
        <template v-else>
          <Button type="button" variant="outline" :disabled="isSubmitting" @click="closeDialog">
            {{ t('workspace.actions.cancel') }}
          </Button>
          <Button
            type="button"
            :loading="isSubmitting"
            :disabled="!canSubmit"
            @click="void handleSubmit()"
          >
            {{
              isSubmitting
                ? t('workspace.projectMembers.adding')
                : t('workspace.projectMembers.addAction')
            }}
          </Button>
        </template>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <AlertDialog :open="Boolean(memberPendingRemoval)" @update:open="handleRemoveConfirmOpenChange">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t('workspace.projectMembers.removeConfirmTitle') }}</AlertDialogTitle>
        <AlertDialogDescription>
          {{
            t('workspace.projectMembers.removeConfirmDescription', {
              name: memberPendingRemoval?.displayName ?? '',
            })
          }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="isRemoving">
          {{ t('workspace.actions.cancel') }}
        </AlertDialogCancel>
        <Button
          type="button"
          variant="destructive"
          :loading="isRemoving"
          :disabled="isRemoving"
          @click="void confirmRemoveMember()"
        >
          {{
            isRemoving
              ? t('workspace.projectMembers.removing')
              : t('workspace.projectMembers.removeAction')
          }}
        </Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { toast } from 'vue-sonner';
import { Check, CircleAlert, Search, SearchX, Trash2, X } from 'lucide-vue-next';
import { ApiCode } from '@kanban/contracts/api';
import type {
  AssignableProjectRole,
  MemberCandidate,
  ProjectListItemDto,
  ProjectMemberDto,
  ProjectRole,
} from '@kanban/contracts/project';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import Avatar from '@/components/shared/Avatar/Avatar.vue';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  addProjectMemberApi,
  getProjectMemberCandidatesApi,
  removeProjectMemberApi,
  updateProjectMemberRoleApi,
} from '@/services/project';
import { getApiErrorResponse } from '@/services/http';

type DialogTab = 'existing' | 'add';

const props = withDefaults(
  defineProps<{
    project: ProjectListItemDto;
    workspaceName: string;
    memberCount: number;
    members?: ProjectMemberDto[];
    membersLoading?: boolean;
  }>(),
  {
    members: () => [],
    membersLoading: false,
  },
);
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{
  added: [workspaceMemberId: string];
  'role-updated': [memberId: string, role: ProjectRole];
  'member-removed': [memberId: string];
}>();
const { t } = useI18n();

const allRoleOptions: ProjectRole[] = ['OWNER', 'EDITOR', 'VIEWER'];
const assignableRoleOptions: AssignableProjectRole[] = ['EDITOR', 'VIEWER'];

const activeTab = ref<DialogTab>('existing');
const candidates = ref<MemberCandidate[]>([]);
const hasLoadedCandidates = ref(false);
const searchQuery = ref('');
const selectedWorkspaceMemberId = ref<string | null>(null);
const role = ref<AssignableProjectRole>('EDITOR');
const isLoading = ref(false);
const loadError = ref(false);
const isSubmitting = ref(false);
const submitError = ref<string | null>(null);
const updatingMemberIds = ref<Set<string>>(new Set());
const memberPendingRemoval = ref<ProjectMemberDto | null>(null);
const isRemoving = ref(false);
let requestId = 0;

const effectiveMemberCount = computed(() =>
  props.members.length > 0 ? props.members.length : props.memberCount,
);
const isBusy = computed(
  () => isSubmitting.value || isRemoving.value || updatingMemberIds.value.size > 0,
);

const filteredCandidates = computed(() => {
  const query = searchQuery.value.trim().toLocaleLowerCase();
  if (!query) return candidates.value;
  return candidates.value.filter((candidate) =>
    candidate.displayName.toLocaleLowerCase().includes(query),
  );
});
const canSubmit = computed(
  () =>
    Boolean(selectedWorkspaceMemberId.value) &&
    !isLoading.value &&
    !loadError.value &&
    !isSubmitting.value,
);

const getRoleLabel = (projectRole: ProjectRole) =>
  t(`workspace.projectMembers.roles.${projectRole}.label`);

const resetAddState = () => {
  searchQuery.value = '';
  selectedWorkspaceMemberId.value = null;
  role.value = 'EDITOR';
  submitError.value = null;
  loadError.value = false;
};

const resetAll = () => {
  activeTab.value = 'existing';
  hasLoadedCandidates.value = false;
  candidates.value = [];
  memberPendingRemoval.value = null;
  updatingMemberIds.value = new Set();
  resetAddState();
};

const loadCandidates = async () => {
  const currentRequestId = ++requestId;
  isLoading.value = true;
  loadError.value = false;
  submitError.value = null;
  try {
    const response = await getProjectMemberCandidatesApi(props.project.id);
    if (currentRequestId !== requestId) return;
    candidates.value = response.data ?? [];
    hasLoadedCandidates.value = true;
    if (
      selectedWorkspaceMemberId.value &&
      !candidates.value.some(
        (candidate) =>
          candidate.workspaceMemberId === selectedWorkspaceMemberId.value &&
          candidate.projectRole === null,
      )
    ) {
      selectedWorkspaceMemberId.value = null;
    }
  } catch {
    if (currentRequestId === requestId) loadError.value = true;
  } finally {
    if (currentRequestId === requestId) isLoading.value = false;
  }
};

const switchTab = (tab: DialogTab) => {
  if (isBusy.value || activeTab.value === tab) return;
  activeTab.value = tab;
  if (tab === 'add') {
    void loadCandidates();
  }
};

const closeDialog = () => {
  if (isBusy.value) return;
  open.value = false;
  resetAll();
};
const handleOpenChange = (value: boolean) => {
  if (!value) closeDialog();
  else open.value = true;
};
const handleDismissAttempt = (event: Event) => {
  if (isBusy.value || memberPendingRemoval.value) event.preventDefault();
};

const handleRoleChange = async (member: ProjectMemberDto, event: Event) => {
  const select = event.target as HTMLSelectElement;
  const nextRole = select.value as ProjectRole;
  if (nextRole === member.role || updatingMemberIds.value.has(member.memberId)) return;

  updatingMemberIds.value = new Set(updatingMemberIds.value).add(member.memberId);
  try {
    await updateProjectMemberRoleApi({
      projectId: props.project.id,
      memberId: member.memberId,
      role: nextRole,
    });
    toast.success(t('workspace.projectMembers.roleUpdateSuccess'));
    emit('role-updated', member.memberId, nextRole);
    if (hasLoadedCandidates.value) void loadCandidates();
  } catch (error: unknown) {
    select.value = member.role;
    const apiError = getApiErrorResponse(error);
    toast.error(
      apiError?.code === ApiCode.ProjectLastOwnerConflict
        ? t('workspace.projectMembers.lastOwnerError')
        : (apiError?.message ?? t('workspace.projectMembers.roleUpdateError')),
    );
  } finally {
    const nextUpdating = new Set(updatingMemberIds.value);
    nextUpdating.delete(member.memberId);
    updatingMemberIds.value = nextUpdating;
  }
};

const openRemoveConfirm = (member: ProjectMemberDto) => {
  if (isRemoving.value || updatingMemberIds.value.has(member.memberId)) return;
  memberPendingRemoval.value = member;
};

const handleRemoveConfirmOpenChange = (value: boolean) => {
  if (!value && !isRemoving.value) {
    memberPendingRemoval.value = null;
  }
};

const confirmRemoveMember = async () => {
  const target = memberPendingRemoval.value;
  if (!target || isRemoving.value) return;

  isRemoving.value = true;
  try {
    await removeProjectMemberApi({ projectId: props.project.id, memberId: target.memberId });
    toast.success(t('workspace.projectMembers.removeSuccess'));
    memberPendingRemoval.value = null;
    emit('member-removed', target.memberId);
    if (hasLoadedCandidates.value) void loadCandidates();
  } catch (error: unknown) {
    const apiError = getApiErrorResponse(error);
    memberPendingRemoval.value = null;
    toast.error(
      apiError?.code === ApiCode.ProjectLastOwnerConflict
        ? t('workspace.projectMembers.lastOwnerError')
        : (apiError?.message ?? t('workspace.projectMembers.removeError')),
    );
  } finally {
    isRemoving.value = false;
  }
};

const handleSubmit = async () => {
  if (!canSubmit.value || !selectedWorkspaceMemberId.value) return;
  isSubmitting.value = true;
  submitError.value = null;
  try {
    const workspaceMemberId = selectedWorkspaceMemberId.value;
    await addProjectMemberApi({ projectId: props.project.id, workspaceMemberId, role: role.value });
    toast.success(t('workspace.projectMembers.addSuccess'));
    selectedWorkspaceMemberId.value = null;
    role.value = 'EDITOR';
    emit('added', workspaceMemberId);
    await loadCandidates();
  } catch (error: unknown) {
    submitError.value =
      getApiErrorResponse(error)?.message ?? t('workspace.projectMembers.addError');
  } finally {
    isSubmitting.value = false;
  }
};

watch(
  () => [open.value, props.project.id] as const,
  ([isOpen]) => {
    if (isOpen) {
      resetAll();
    } else {
      requestId += 1;
      memberPendingRemoval.value = null;
    }
  },
  { immediate: true },
);
</script>

<style scoped src="./ProjectAddMemberDialog.css"></style>
