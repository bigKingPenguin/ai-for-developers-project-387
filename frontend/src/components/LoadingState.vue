<script setup lang="ts">
defineProps<{ status: string }>()
</script>

<template>
  <div aria-busy="true">
    <span role="status" class="sr-only">{{ status }}</span>
    <slot />
  </div>
</template>
