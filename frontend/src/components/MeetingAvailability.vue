<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { parseDate } from '@internationalized/date'
import { toast } from 'vue-sonner'
import { Calendar } from './ui/calendar'
import { Card } from './ui/card'
import { timePath } from '../sectionPaths'
import type { SubmissionState } from '../lib/pageNavigation'
import { createAppointment, getMeetingTypeAvailability, type CreateAppointmentInput, type AvailabilityDay, type MeetingType, type Slot } from '../api/generated'
import { Button } from './ui/button'
import GuestContactForm from './GuestContactForm.vue'
import BookingDetailsForm from './BookingDetailsForm.vue'
import MeetingTypeInfo from './MeetingTypeInfo.vue'
import MeetingInterval from './MeetingInterval.vue'
import LoadingState from './LoadingState.vue'
import SkeletonBlock from './SkeletonBlock.vue'
import ConfirmationSkeleton from './ConfirmationSkeleton.vue'
import { appointmentRecovery, usableAppointment } from '../lib/appointmentResult'
import type { Contacts, ContactErrors } from '../lib/guestContacts'
import { normalizeDetails, validateDetails, type BookingDetails, type DetailErrors } from '../lib/appointmentDetails'
import { isCodeOnly, isJson } from '../meetingType'
import { calendarDateMillis, displayDate, isWorkday, isWorkingSlot } from '../lib/calendarTime'

const props = defineProps<{ meetingType: MeetingType, confirming: boolean }>()
const emit = defineEmits<{ completed: [], missing: [], navigate: [path: string, replace?: boolean], submission: [state: SubmissionState] }>()
type AvailabilityState = { status: 'loading' } | { status: 'error' } | { status: 'ready', days: AvailabilityDay[] }
const state = ref<AvailabilityState>({ status: 'loading' })
const selectedDay = ref<AvailabilityDay>()
const selectedSlot = ref<Slot>()
const contacts = ref<Contacts>({ guestName: '', guestEmail: '' })
const contactErrors = ref<ContactErrors>({})
const details = ref<BookingDetails>({ topic: '', purpose: '' })
const detailErrors = ref<DetailErrors>({})
const result = ref<SubmissionState>('idle')
watch(result, value => emit('submission', value), { flush: 'sync' })
const reviewed = ref(false)
const path = timePath(props.meetingType.id)
const active = ref(true)
function guardStep() {
  if (!active.value) return
  if (result.value === 'unknown' && !props.confirming) emit('navigate', `${path}/confirm`, true)
  else if (props.confirming && !reviewed.value) emit('navigate', path, true)
}
watch(() => props.confirming, guardStep)
watch([selectedSlot, () => details.value.topic, () => details.value.purpose], () => { reviewed.value = false }, { flush: 'sync' })
onDeactivated(() => { active.value = false })
onActivated(() => {
  active.value = true
  emit('submission', result.value)
  guardStep()
})

async function confirm() {
  if (result.value !== 'idle' || !props.confirming || !reviewed.value || !selectedDay.value || !selectedSlot.value) return
  result.value = 'pending'
  try {
    const body: CreateAppointmentInput = {
      meetingTypeId: props.meetingType.id, date: selectedDay.value.date, start: selectedSlot.value.start,
      topic: details.value.topic, ...contacts.value,
      ...(details.value.purpose ? { purpose: details.value.purpose } : {}),
    }
    const { response, data, error } = await createAppointment({ body, redirect: 'error' })
    if (response?.status === 201 && isJson(response) &&
      usableAppointment(data, body, selectedSlot.value, props.meetingType.durationMinutes)) {
      toast.success('Встреча забронирована', {
        description: `${data.topic}${data.purpose ? `\n${data.purpose}` : ''}\n${displayDate(data.date)} · ${data.start}–${data.end} МСК`,
      })
      details.value = { topic: '', purpose: '' }
      detailErrors.value = {}
      contacts.value = { guestName: '', guestEmail: '' }
      contactErrors.value = {}
      selectedDay.value = undefined
      selectedSlot.value = undefined
      reviewed.value = false
      emit('completed')
      return
    }
    if (isJson(response) && response && error) {
      const recovery = appointmentRecovery(response.status, error)
      if (recovery?.step === 'catalog') {
        toast.error('Формат встречи недоступен')
        emit('missing')
        return
      }
      if (recovery) {
        result.value = 'idle'
        toast.error(recovery.message)
        const errors = recovery.errors ?? {}
        contactErrors.value = {}
        if (errors.guestName) contactErrors.value.guestName = errors.guestName
        if (errors.guestEmail) contactErrors.value.guestEmail = errors.guestEmail
        detailErrors.value = {}
        if (errors.topic) detailErrors.value.topic = errors.topic
        if (errors.purpose) detailErrors.value.purpose = errors.purpose
        if (recovery.step === 'booking') {
          reviewed.value = false
          emit('navigate', path, true)
        } else if (recovery.step === 'time') {
          emit('navigate', path, true)
          selectedSlot.value = undefined
          if (recovery.resetDate) selectedDay.value = undefined
          await load()
        }
        return
      }
    }
  } catch {
    // Потеря ответа не означает, что записи нет.
  }
  result.value = 'unknown'
  toast.error('Не удалось подтвердить результат бронирования')
}

function chooseDate(date?: string) {
  if (state.value.status !== 'ready' || selectedDay.value?.date === date) return
  selectedDay.value = state.value.days.find(day => day.date === date && day.slots.length)
  selectedSlot.value = undefined
}

function review() {
  const normalized = normalizeDetails(details.value)
  const validation = validateDetails(normalized)
  detailErrors.value = validation
  if (validation.topic || validation.purpose) return
  details.value = normalized
  reviewed.value = true
  emit('navigate', `${path}/confirm`)
}

async function load() {
  state.value = { status: 'loading' }
  try {
    const { data, error, response } = await getMeetingTypeAvailability({
      path: { meetingTypeId: props.meetingType.id },
      redirect: 'error',
    })
    if (response?.status === 404 && isJson(response) && error?.code === 'meeting_type_not_found' && isCodeOnly(error)) {
      if (active.value) emit('missing')
      else state.value = { status: 'error' }
      return
    }
    if (response?.status === 200 && isJson(response) &&
      Array.isArray(data?.days) && data.days.length === 14 && data.days.every(usableDay)) {
      state.value = { status: 'ready', days: data.days }
      selectedDay.value = data.days.find(day => day.date === selectedDay.value?.date && day.slots.length > 0)
      return
    }
  } catch {
    // У ответа нет пригодных для выбора дат и слотов.
  }
  state.value = { status: 'error' }
}

function usableSlot(slot: Slot | null, index: number, slots: Slot[]) {
  return !!slot && isWorkingSlot(slot, props.meetingType.durationMinutes) &&
    (index === 0 || slot.start > slots[index - 1].start)
}

function usableDay(day: AvailabilityDay | null, index: number, days: AvailabilityDay[]) {
  if (!day || !Array.isArray(day.slots)) return false
  const date = calendarDateMillis(day.date)
  return Number.isFinite(date) &&
    (index === 0 || date - Date.parse(days[index - 1].date) === 86_400_000) &&
    (day.slots.length === 0 || (isWorkday(date) && day.slots.every(usableSlot)))
}

onMounted(load)
</script>

<template>
  <section class="space-y-5">
    <ConfirmationSkeleton v-if="confirming && state.status === 'loading'" />
    <template v-else>
      <Card class="gap-2 p-5 wrap-anywhere">
        <MeetingTypeInfo :meeting-type="meetingType" :topic="confirming ? details.topic : undefined" :purpose="confirming ? details.purpose : undefined" />
        <template v-if="confirming && selectedDay && selectedSlot">
          <MeetingInterval class="mt-2 border-t pt-4" :date="selectedDay.date" :interval="selectedSlot" />
          <GuestContactForm v-model="contacts" v-model:errors="contactErrors" :result="result"
            @confirm="confirm" @back="emit('navigate', path)" />
          <p v-if="result === 'unknown'" role="alert" class="mt-4 rounded-lg border border-destructive p-3">Не удалось подтвердить результат бронирования. Возможно, встреча уже забронирована. Обратитесь к владельцу календаря, чтобы уточнить результат.</p>
        </template>
      </Card>
      <template v-if="!confirming">
        <BookingDetailsForm v-model="details" v-model:errors="detailErrors" />
        <LoadingState v-if="state.status === 'loading'" status="Загружается доступное время">
          <SkeletonBlock class="h-[557.28px] md:h-[436.28px]" />
        </LoadingState>
        <div v-else-if="state.status === 'error'" class="list-state">
          <p role="alert">Не удалось загрузить доступное время</p>
          <Button variant="outline" @click="load">Попробовать снова</Button>
        </div>
        <Card v-else class="grid gap-6 p-4 sm:p-6 md:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <div class="min-w-0">
          <h2 class="mb-5 text-lg font-semibold">Выберите дату</h2>
          <Calendar v-if="active" locale="ru-RU" weekday-format="short" :week-starts-on="1" prevent-deselect
            :default-placeholder="parseDate(selectedDay?.date ?? state.days[0].date)"
            :min-value="parseDate(state.days[0].date)" :max-value="parseDate(state.days[state.days.length - 1].date)"
            :is-date-disabled="date => state.status !== 'ready' || !state.days.some(day => day.date === date.toString() && day.slots.length)"
            :model-value="selectedDay ? parseDate(selectedDay.date) : undefined" @update:model-value="date => chooseDate(date?.toString())" />
        </div>
        <div class="border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          <div class="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 class="text-lg font-semibold">Доступное время</h2>
            <span class="text-sm whitespace-nowrap text-muted-foreground">МСК (UTC+3)</span>
          </div>
          <p v-if="state.days.every(day => !day.slots.length)" role="status" class="text-muted-foreground">Нет свободного времени. Выберите другой формат встречи.</p>
          <p v-else-if="!selectedDay" class="text-muted-foreground">Выберите дату, чтобы увидеть свободное время.</p>
          <template v-else>
            <p class="mb-3 text-sm text-muted-foreground">{{ displayDate(selectedDay.date) }}</p>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
              <Button v-for="slot in selectedDay.slots" :key="slot.start" :aria-pressed="selectedSlot?.start === slot.start"
                class="not-aria-pressed:hover:border-primary not-aria-pressed:hover:bg-primary/15"
                :variant="selectedSlot?.start === slot.start ? 'default' : 'outline'" @click="selectedSlot = slot">{{ slot.start }}</Button>
            </div>
          </template>
        </div>
      </Card>
        <Card v-if="selectedDay && selectedSlot" class="items-start gap-3 p-5">
          <p role="status">{{ displayDate(selectedDay.date) }} · {{ selectedSlot.start }}–{{ selectedSlot.end }} МСК. Время ещё не забронировано.</p>
          <Button @click="review">Продолжить</Button>
        </Card>
      </template>
    </template>
  </section>
</template>
