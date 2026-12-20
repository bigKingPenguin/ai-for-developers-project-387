<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from 'cn'
import { Skeleton } from './ui/skeleton'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <Skeleton :class="cn('w-full rounded-xl', props.class)" />
</template>
