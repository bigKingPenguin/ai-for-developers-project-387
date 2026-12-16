<script setup lang="ts">
import { sectionPaths } from '../sectionPaths'

defineProps<{ section?: string, pending: boolean }>()
const emit = defineEmits<{ follow: [event: MouseEvent, path: string] }>()
const links = [
  { path: sectionPaths.catalog, label: 'Бронирование' },
  { path: sectionPaths.management, label: 'Управление' },
]
</script>

<template>
  <div class="grid h-dvh grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto] overflow-clip">
    <header class="border-b">
      <div class="page-container flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 sm:py-4">
        <a href="/" class="nav-link flex items-center gap-2 font-serif text-lg font-semibold" :aria-disabled="pending || undefined"
          @click="emit('follow', $event, '/')">
          <img src="/bao-dial.svg" width="32" height="32" alt="" />
          By Appointment Only
        </a>
        <nav aria-label="Основная навигация" class="ml-auto flex items-center gap-4 text-sm">
          <a v-for="link in links" :key="link.path" :href="link.path" :aria-disabled="pending || undefined"
            :aria-current="section === link.path ? 'location' : undefined"
            class="nav-link py-1 text-muted-foreground aria-[current=location]:font-medium aria-[current=location]:text-primary"
            @click="emit('follow', $event, link.path)">{{ link.label }}</a>
        </nav>
      </div>
    </header>

    <main class="flex min-h-0 flex-col">
      <slot name="heading" />
      <slot />
    </main>

    <footer class="border-t px-6 py-5 text-center font-serif text-sm italic text-muted-foreground">
      Exclusively by appointment.
    </footer>
  </div>
</template>
