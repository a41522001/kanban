<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        ref="menuTrigger"
        type="button"
        class="rounded-full focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-action-primary/20"
        :aria-label="t('userMenu.open')"
      >
        <Avatar :name="user.displayName" :src="smallAvatarUrl" :size="32" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-72" @close-auto-focus="handleMenuCloseAutoFocus">
      <DropdownMenuLabel class="flex items-center gap-3 px-3 py-2">
        <Avatar :name="user.displayName" :src="smallAvatarUrl" :size="40" />
        <span class="min-w-0">
          <p class="truncate text-sm font-semibold text-content-primary">{{ user.displayName }}</p>
          <p class="mt-0.5 truncate text-xs font-normal text-content-secondary">{{ user.email }}</p>
        </span>
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="isDisplayNameDialogOpen = true">
        <Pencil :size="16" aria-hidden="true" />
        {{ t('userMenu.changeDisplayName') }}
      </DropdownMenuItem>
      <DropdownMenuItem @select="isAvatarDialogOpen = true">
        <ImageIcon :size="16" aria-hidden="true" />
        {{ t('userMenu.changeAvatar') }}
      </DropdownMenuItem>
      <DropdownMenuItem disabled>
        <Settings :size="16" aria-hidden="true" />
        {{ t('userMenu.accountSettings') }}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" :disabled="isLoggingOut" @select="handleLogout">
        <LogOut :size="16" aria-hidden="true" />
        {{ isLoggingOut ? t('userMenu.loggingOut') : t('userMenu.logout') }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
  <DisplayNameDialog v-model:open="isDisplayNameDialogOpen" @close-auto-focus="restoreMenuFocus" />
  <AvatarSettingsDialog v-model:open="isAvatarDialogOpen" />
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { Image as ImageIcon, LogOut, Pencil, Settings } from 'lucide-vue-next';
import type { PublicUser } from '@kanban/contracts/user';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import Avatar from '@/components/shared/Avatar/Avatar.vue';
import AvatarSettingsDialog from '@/components/account/AvatarSettingsDialog/AvatarSettingsDialog.vue';
import DisplayNameDialog from './DisplayNameDialog.vue';
import { logoutApi } from '@/services/auth';
import { useNotificationStore } from '@/stores/notification';
import { useProjectStore } from '@/stores/project';
import { useUserStore } from '@/stores/user';
import { useWorkspaceStore } from '@/stores/workspace';
import { disconnect } from '@/services/socket';
interface Props {
  user: PublicUser;
}

const props = defineProps<Props>();

const { t } = useI18n();
const menuTrigger = useTemplateRef<HTMLButtonElement>('menuTrigger');
const isDisplayNameDialogOpen = ref(false);
const isAvatarDialogOpen = ref(false);

const handleMenuCloseAutoFocus = (event: Event) => {
  if (isDisplayNameDialogOpen.value) event.preventDefault();
};

const restoreMenuFocus = (event: Event) => {
  event.preventDefault();
  menuTrigger.value?.focus();
};

// 32/40px displays use the 64px variant, falling back to 128px until the worker finishes.
const smallAvatarUrl = computed(() => {
  const avatar = props.user.avatar;
  return avatar ? (avatar.smallUrl ?? avatar.mediumUrl) : null;
});
const router = useRouter();
const notificationStore = useNotificationStore();
const projectStore = useProjectStore();
const userStore = useUserStore();
const workspaceStore = useWorkspaceStore();
const isLoggingOut = ref(false);

const handleLogout = async () => {
  if (isLoggingOut.value) {
    return;
  }

  isLoggingOut.value = true;

  try {
    await logoutApi();
  } catch {
    // Request 無法送達時仍清除本機登入狀態，避免受保護頁面繼續可用。
  } finally {
    userStore.resetUser();
    workspaceStore.resetWorkspaces();
    projectStore.resetProjects();
    await router.replace({ name: 'login' });
    isLoggingOut.value = false;
    notificationStore.stopRealtime();
    notificationStore.resetNotifications();
    disconnect();
  }
};
</script>
