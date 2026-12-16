<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{ resetOn?: unknown }>()
const viewport = ref<HTMLElement>()

watch(() => props.resetOn, () => {
  if (viewport.value) viewport.value.scrollTop = 0
}, { flush: 'post' })
</script>

<template>
  <div ref="viewport" data-slot="page-content" class="relative min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-gutter:stable_both-edges]">
    <slot />
  </div>
</template>
