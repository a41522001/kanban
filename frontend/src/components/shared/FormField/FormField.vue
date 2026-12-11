<template>
  <div class="flex flex-col gap-2">
    <label v-if="label" :for="inputId" class="font-bold text-content-primary">
      {{ label }}
      <span v-if="required" class="ml-1 text-feedback-danger" aria-hidden="true">*</span>
    </label>

    <slot :invalid="hasError" :described-by="describedBy" />

    <div v-if="reserveErrorSpace" class="min-h-5" data-slot="field-message">
      <p
        v-if="errorMessage"
        :id="errorId"
        class="text-sm leading-5 text-feedback-danger"
        role="alert"
      >
        {{ errorMessage }}
      </p>
      <p v-else-if="hint" :id="hintId" class="text-sm leading-5 text-content-secondary">
        {{ hint }}
      </p>
    </div>
    <template v-else>
      <p
        v-if="errorMessage"
        :id="errorId"
        class="text-sm text-feedback-danger"
        role="alert"
      >
        {{ errorMessage }}
      </p>
      <p v-else-if="hint" :id="hintId" class="text-sm text-content-secondary">
        {{ hint }}
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  inputId?: string;
  label?: string;
  required?: boolean;
  hint?: string;
  error?: string | string[];
  reserveErrorSpace?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  inputId: undefined,
  label: undefined,
  required: false,
  hint: undefined,
  error: undefined,
  reserveErrorSpace: false,
});

const errorMessage = computed(() => {
  if (Array.isArray(props.error)) {
    return props.error[0];
  }

  return props.error;
});

const hasError = computed(() => Boolean(errorMessage.value));
const hintId = computed(() => (props.inputId && props.hint ? `${props.inputId}-hint` : undefined));
const errorId = computed(() =>
  props.inputId && errorMessage.value ? `${props.inputId}-error` : undefined,
);
const describedBy = computed(() => errorId.value ?? hintId.value);
</script>
