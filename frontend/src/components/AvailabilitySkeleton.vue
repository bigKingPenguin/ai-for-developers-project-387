<script setup lang="ts">
import LoadingState from './LoadingState.vue'
import SkeletonBlock from './SkeletonBlock.vue'
</script>

<template>
  <LoadingState status="Загружается доступное время">
    <SkeletonBlock class="h-[557.28px] min-[390px]:h-[537.28px] sm:h-[533.28px] md:h-[436.28px]" />
  </LoadingState>
</template>
