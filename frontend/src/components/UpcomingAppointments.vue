<script setup lang="ts">
import { listUpcomingAppointments, type UpcomingAppointment } from '../api/generated'
import { trimMeetingText, usableMeetingType } from '../meetingType'
import { usablePurpose, usableTopic } from '../lib/appointmentDetails'
import { useList } from '../lib/useList'
import { calendarDateMillis, isWorkday, isWorkingSlot } from '../lib/calendarTime'
import { validateContacts } from '../lib/guestContacts'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { User } from '@lucide/vue'
import MeetingInterval from './MeetingInterval.vue'
import MeetingTypeInfo from './MeetingTypeInfo.vue'
import LoadingState from './LoadingState.vue'
import SkeletonList from './SkeletonList.vue'

const { state, load } = useList<UpcomingAppointment>(listUpcomingAppointments, usableUpcoming)

function usableUpcoming(item: UpcomingAppointment | null) {
  if (!item || typeof item.id !== 'string' || !item.id || !usableMeetingType(item.meetingType) || !usableTopic(item.topic) ||
    (item.purpose !== undefined && !usablePurpose(item.purpose)) ||
    typeof item.isCurrent !== 'boolean' || !isWorkday(calendarDateMillis(item.date))) return false
  if (typeof item.guestName !== 'string' || !trimMeetingText(item.guestName) || typeof item.guestEmail !== 'string') return false
  const errors = validateContacts(item)
  return !errors.guestName && !errors.guestEmail &&
    isWorkingSlot(item, item.meetingType.durationMinutes)
}

</script>

<template>
  <section>
    <LoadingState v-if="state.status === 'loading'" status="Загружаются предстоящие встречи">
      <SkeletonList item-class="h-[225px] min-[360px]:h-[197px] min-[481px]:h-[177px]" />
    </LoadingState>
    <div v-else-if="state.status === 'error'" class="list-state">
      <p role="alert">Не удалось загрузить предстоящие встречи</p>
      <Button class="mt-3" variant="outline" @click="load">Попробовать снова</Button>
    </div>
    <div v-else-if="!state.items.length" class="list-state" role="status">
      <p class="text-base font-semibold">Предстоящих встреч нет</p>
      <p class="text-sm text-muted-foreground">Здесь появятся встречи, которые забронируют гости.</p>
    </div>
    <ol v-else class="space-y-3">
      <li v-for="appointment in state.items" :key="appointment.id">
        <Card class="gap-4 p-5">
          <MeetingTypeInfo :meeting-type="appointment.meetingType" :topic="appointment.topic" :purpose="appointment.purpose" />
          <div class="space-y-2 border-t pt-4 text-sm">
            <MeetingInterval :date="appointment.date" :interval="appointment" :current="appointment.isCurrent" />
            <p class="flex items-start gap-2">
              <User class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span class="min-w-0 wrap-anywhere"><span class="whitespace-pre-wrap">{{ appointment.guestName }}</span> · <span class="text-muted-foreground">{{ appointment.guestEmail }}</span></span>
            </p>
          </div>
        </Card>
      </li>
    </ol>
  </section>
</template>
