<template>
  <aside class="recovery-brand">
    <Logo compact class="text-content-on-dark" />

    <div class="recovery-brand__illustration" aria-hidden="true">
      <div class="recovery-brand__board">
        <div class="recovery-brand__toolbar"><i /><i /><i /></div>
      </div>
      <div class="recovery-brand__placeholder recovery-brand__placeholder--left" />
      <div class="recovery-brand__placeholder recovery-brand__placeholder--right" />
      <img :src="connectionIcon" class="recovery-brand__connection" alt="" />

      <div class="recovery-brand__card recovery-brand__card--mail">
        <div class="recovery-brand__marker bg-action-primary-soft">
          <img :src="mailIcon" alt="" />
        </div>
        <i /><i />
      </div>
      <div class="recovery-brand__card recovery-brand__card--lock">
        <div class="recovery-brand__marker bg-flow-active-soft"><img :src="lockIcon" alt="" /></div>
        <i /><i />
      </div>
    </div>
  </aside>
</template>

<script setup lang="ts">
import Logo from '@/components/shared/Logo/Logo.vue';
import connectionIcon from '@/assets/password-recovery/board-connection.svg';
import lockIcon from '@/assets/password-recovery/lock.svg';
import mailIcon from '@/assets/password-recovery/mail.svg';
</script>

<style scoped src="./password-recovery-brand.css"></style>
