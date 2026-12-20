<script setup lang="ts">
import LoadingState from './LoadingState.vue'
import SkeletonBlock from './SkeletonBlock.vue'
</script>

<template>
  <LoadingState status="Загружается доступное время">
    <SkeletonBlock class="availability-skeleton" />
  </LoadingState>
</template>

<style scoped>
.availability-skeleton {
  height: 557.28px;
}

@media (min-width: 382px) {
  .availability-skeleton { height: 537.28px; }
}

@media (min-width: 460px) {
  .availability-skeleton { height: 517.28px; }
}

@media (min-width: 640px) {
  .availability-skeleton { height: 533.28px; }
}

@media (min-width: 768px) {
  .availability-skeleton { height: 436.28px; }
}
</style>
