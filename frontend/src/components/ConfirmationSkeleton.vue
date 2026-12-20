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

@media (min-width: 323px) {
  .confirmation-skeleton { height: 622px; }
}

@media (min-width: 360px) {
  .confirmation-skeleton { height: 594px; }
}

@media (min-width: 370px) {
  .confirmation-skeleton { height: 574px; }
}

@media (min-width: 467px) {
  .confirmation-skeleton { height: 554px; }
}

@media (min-width: 518px) {
  .confirmation-skeleton { height: 534px; }
}

@media (min-width: 548px) {
  .confirmation-skeleton { height: 490px; }
}

@media (min-width: 775px) {
  .confirmation-skeleton { height: 470px; }
}
</style>
