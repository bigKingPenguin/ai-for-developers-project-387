<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from 'cn'
import { Skeleton } from './ui/skeleton'

const props = withDefaults(defineProps<{ itemClass?: HTMLAttributes['class'] }>(), {
  itemClass: 'h-24',
})
</script>

<template>
  <ul class="space-y-3" aria-hidden="true">
    <li v-for="item in 5" :key="item">
      <Skeleton :class="cn('w-full rounded-xl', props.itemClass)" />
    </li>
  </ul>
</template>
