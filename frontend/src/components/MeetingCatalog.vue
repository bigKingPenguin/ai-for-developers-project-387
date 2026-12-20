<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { Button } from './ui/button'
import { Card } from './ui/card'
import MeetingAvailability from './MeetingAvailability.vue'
import MeetingTypeInfo from './MeetingTypeInfo.vue'
import LoadingState from './LoadingState.vue'
import SkeletonList from './SkeletonList.vue'
import SkeletonBlock from './SkeletonBlock.vue'
import ConfirmationSkeleton from './ConfirmationSkeleton.vue'
import { listMeetingTypes, type MeetingType } from '../api/generated'
import { usableMeetingType } from '../meetingType'
import { useList } from '../lib/useList'
import { timePath } from '../sectionPaths'
import { isPlainLinkClick, type SubmissionState } from '../lib/pageNavigation'

const props = defineProps<{ owner?: boolean, id?: string, confirming?: boolean }>()
const emit = defineEmits<{ navigate: [path: string, replace?: boolean], submission: [state: SubmissionState] }>()

const { state, load } = useList<MeetingType>(listMeetingTypes, usableMeetingType)
const selectedType = computed(() => state.value.status === 'ready' ? state.value.items.find(type => type.id === props.id) : undefined)
const typeMissing = ref(false)
const draftCacheKey = ref(0)

function choose(event: MouseEvent, type: MeetingType) {
  if (!isPlainLinkClick(event)) return
  event.preventDefault()
  typeMissing.value = false
  draftCacheKey.value++
  emit('navigate', timePath(type.id))
}

function returnToCatalog(missing = false) {
  draftCacheKey.value++
  typeMissing.value = missing
  emit('submission', 'idle')
  emit('navigate', '/book', true)
}

watch(() => props.id, (id, was) => {
  if (!id && was) load()
})
watch([() => props.id, state], () => {
  if (props.id && state.value.status === 'ready' && !selectedType.value) returnToCatalog(true)
})
</script>

<template>
  <div class="w-full">
    <p v-if="!id && typeMissing" role="status">Этот формат встречи недоступен. Выберите другой формат встречи.</p>
    <KeepAlive :key="draftCacheKey" :max="1">
      <MeetingAvailability v-if="selectedType" :key="selectedType.id" :meeting-type="selectedType" :confirming="!!confirming"
        @navigate="(path, replace) => emit('navigate', path, replace)" @submission="emit('submission', $event)"
        @completed="returnToCatalog()" @missing="returnToCatalog(true)" />
    </KeepAlive>
    <ConfirmationSkeleton v-if="state.status === 'loading' && id && confirming" />
    <LoadingState v-else-if="state.status === 'loading' && id" status="Загружается доступное время">
      <SkeletonBlock class="h-[557.28px] md:h-[436.28px]" />
    </LoadingState>
    <LoadingState v-else-if="state.status === 'loading'" status="Загружаются форматы встреч">
      <SkeletonList />
    </LoadingState>
    <div v-else-if="state.status === 'error'" class="list-state">
      <p role="alert">Не удалось загрузить форматы встреч</p>
      <Button class="mt-3" variant="outline" @click="load">Попробовать снова</Button>
    </div>
    <div v-else-if="!id && !state.items.length" class="list-state" role="status">
      <p class="text-base font-semibold">{{ owner ? 'Вы ещё не создали ни одного формата встречи' : 'Пока нет форматов встреч' }}</p>
      <p class="max-w-md text-sm text-muted-foreground">{{ owner ? 'Нажмите «Создать формат», чтобы добавить первый формат встречи в каталог.' : 'Когда владелец добавит форматы встреч, здесь можно будет выбрать время для бронирования.' }}</p>
    </div>
    <ul v-else-if="!id" class="space-y-3">
      <li v-for="type in state.items" :key="type.id">
        <Card v-if="owner" class="p-5">
          <MeetingTypeInfo :meeting-type="type" />
        </Card>
        <a v-else :href="timePath(type.id)" :aria-label="`${type.title}, ${type.description}, ${type.durationMinutes} минут`"
          class="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          @click="choose($event, type)">
          <Card class="p-5 transition-colors group-hover:bg-muted/50 group-hover:ring-foreground/25 group-active:bg-muted">
            <MeetingTypeInfo :meeting-type="type">
              <template #trailing><ChevronRight class="size-4" aria-hidden="true" /></template>
            </MeetingTypeInfo>
          </Card>
        </a>
      </li>
    </ul>
  </div>
</template>
