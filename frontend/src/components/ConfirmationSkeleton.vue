<script setup lang="ts">
import LoadingState from './LoadingState.vue'
import SkeletonBlock from './SkeletonBlock.vue'
</script>

<template>
  <LoadingState status="Загружаются данные для подтверждения бронирования">
    <SkeletonBlock class="h-[594px] md:h-[470px]" />
  </LoadingState>
</template>
