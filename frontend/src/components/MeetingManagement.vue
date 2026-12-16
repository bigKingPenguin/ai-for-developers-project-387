<script setup lang="ts">
import { ref, watch } from 'vue'
import MeetingCatalog from './MeetingCatalog.vue'
import PageContent from './PageContent.vue'
import UpcomingAppointments from './UpcomingAppointments.vue'
import CreateMeetingType from './CreateMeetingType.vue'
import { Button } from './ui/button'
import { Dialog, DialogTrigger } from './ui/dialog'
import { sectionPaths } from '../sectionPaths'

const props = defineProps<{ upcoming: boolean }>()
const emit = defineEmits<{ follow: [event: MouseEvent, path: string] }>()
const tabs = [
  { path: sectionPaths.formats, label: 'Форматы встреч' },
  { path: sectionPaths.upcoming, label: 'Предстоящие встречи' },
]
const editing = ref(false)
watch(() => props.upcoming, () => { editing.value = false })
const revision = ref(0)

function created() {
  editing.value = false
  revision.value++
}
</script>

<template>
  <div class="page-container management-toolbar shrink-0 pt-4">
    <div class="flex flex-wrap items-end gap-2 border-b">
      <nav aria-label="Раздел управления" class="flex min-w-min flex-[1_1_min-content]">
        <a v-for="tab in tabs" :key="tab.path" :href="tab.path"
          :aria-current="tab.path === (upcoming ? sectionPaths.upcoming : sectionPaths.formats) ? 'page' : undefined"
          class="group inline-flex min-h-11 items-center whitespace-nowrap border-b-2 border-transparent px-1 py-2 text-sm font-medium text-muted-foreground outline-none hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground sm:px-2"
          @click="emit('follow', $event, tab.path)">
          <span class="rounded-sm group-focus-visible:outline group-focus-visible:outline-1 group-focus-visible:outline-offset-2 group-focus-visible:outline-current">{{ tab.label }}</span>
        </a>
      </nav>
      <Dialog v-if="!upcoming" v-model:open="editing">
        <DialogTrigger as-child><Button class="mb-1.5 ml-auto h-9">Создать формат</Button></DialogTrigger>
        <CreateMeetingType v-if="editing" @close="editing = false" @created="created" />
      </Dialog>
    </div>
  </div>
  <PageContent :reset-on="upcoming">
    <div class="page-container py-5">
      <UpcomingAppointments v-if="upcoming" />
      <MeetingCatalog v-else :key="revision" owner />
    </div>
  </PageContent>
</template>
