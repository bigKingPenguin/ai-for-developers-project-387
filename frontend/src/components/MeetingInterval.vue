<script setup lang="ts">
import { CalendarDays } from '@lucide/vue'
import type { Slot } from '../api/generated'
import { displayDate } from '../lib/calendarTime'

defineProps<{ date: string, interval: Slot, current?: boolean }>()
</script>

<template>
  <p class="flex items-start gap-2 text-sm">
    <CalendarDays class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span>{{ displayDate(date) }} · <span class="whitespace-nowrap">{{ interval.start }}–{{ interval.end }}</span> <span class="whitespace-nowrap text-muted-foreground">МСК (UTC+3)</span>
      <strong v-if="current" class="ml-1">Сейчас</strong>
    </span>
  </p>
</template>
