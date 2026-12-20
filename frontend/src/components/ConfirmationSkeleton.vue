<script setup lang="ts">
import LoadingState from './LoadingState.vue'
import SkeletonBlock from './SkeletonBlock.vue'
</script>

<template>
  <LoadingState status="Загружаются данные для подтверждения бронирования">
    <SkeletonBlock class="confirmation-skeleton w-full rounded-xl" />
  </LoadingState>
</template>

<style scoped>
.confirmation-skeleton {
  height: 642px;
}

@media (min-width: 360px) {
  .confirmation-skeleton { height: 594px; }
}

@media (min-width: 390px) {
  .confirmation-skeleton { height: 574px; }
}

@media (min-width: 640px) {
  .confirmation-skeleton { height: 490px; }
}

@media (min-width: 800px) {
  .confirmation-skeleton { height: 470px; }
}
</style>
