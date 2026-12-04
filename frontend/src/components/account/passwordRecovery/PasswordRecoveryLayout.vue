<template>
  <main class="password-recovery-layout">
    <PasswordRecoveryBrand />
    <section class="password-recovery-layout__content" :aria-labelledby="titleId">
      <div class="password-recovery-layout__panel">
        <Logo compact class="password-recovery-layout__mobile-brand" />
        <div class="password-recovery-layout__badge" :class="badgeColors[tone]">
          <img :src="icon" alt="" />
        </div>
        <h1 :id="titleId" ref="heading" class="password-recovery-layout__title" tabindex="-1">
          {{ title }}
        </h1>
        <slot />
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { useId, useTemplateRef } from 'vue';
import Logo from '@/components/shared/Logo/Logo.vue';
import PasswordRecoveryBrand from './PasswordRecoveryBrand.vue';

const badgeColors = {
  action: 'bg-action-primary-soft',
  success: 'bg-flow-active-soft',
  danger: 'bg-feedback-danger-soft',
};

defineProps<{ title: string; icon: string; tone: keyof typeof badgeColors }>();

const titleId = useId();
const heading = useTemplateRef('heading');
defineExpose({ focusTitle: () => heading.value?.focus() });
</script>

<style scoped src="./password-recovery-layout.css"></style>
