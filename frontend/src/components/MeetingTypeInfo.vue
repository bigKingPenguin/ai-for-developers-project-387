<script setup lang="ts">
import { Clock } from '@lucide/vue'
import type { MeetingType } from '../api/generated'

defineProps<{ meetingType: MeetingType }>()
</script>

<template>
  <div class="min-w-0">
    <div class="flex items-baseline justify-between gap-3">
      <h2 class="min-w-0 text-xl font-semibold whitespace-pre-wrap wrap-anywhere">{{ meetingType.title }}</h2>
      <div class="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
        <span class="inline-flex items-center gap-1.5">
          <Clock class="size-4" aria-hidden="true" />{{ meetingType.durationMinutes }} минут
        </span>
        <slot name="trailing" />
      </div>
    </div>
    <p class="mt-2 text-sm whitespace-pre-wrap text-muted-foreground wrap-anywhere">{{ meetingType.description }}</p>
  </div>
</template>
