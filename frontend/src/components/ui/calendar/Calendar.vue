<script lang="ts" setup>
import type { CalendarRootEmits, CalendarRootProps } from 'reka-ui'
import { isSameMonth } from '@internationalized/date'
import { CalendarRoot, useForwardPropsEmits } from 'reka-ui'
import { CalendarCell, CalendarCellTrigger, CalendarGrid, CalendarGridBody, CalendarGridHead, CalendarGridRow, CalendarHeadCell, CalendarHeader, CalendarHeading, CalendarNextButton, CalendarPrevButton } from '.'

defineOptions({ name: 'UiCalendar' })
const props = defineProps<CalendarRootProps>()
const emits = defineEmits<CalendarRootEmits>()
const forwarded = useForwardPropsEmits(props, emits)
</script>

<template>
  <CalendarRoot v-slot="{ grid, weekDays }" v-bind="forwarded" data-slot="calendar" class="w-full max-w-96">
    <CalendarHeader class="min-h-9 pt-0 px-10">
      <CalendarHeading class="text-base" />
      <nav v-if="!minValue || !maxValue || !isSameMonth(minValue, maxValue)" aria-label="Выбор месяца"
        class="pointer-events-none absolute inset-x-0 flex items-center justify-between">
        <CalendarPrevButton aria-label="Предыдущий месяц">
          <slot name="calendar-prev-icon" />
        </CalendarPrevButton>
        <CalendarNextButton aria-label="Следующий месяц">
          <slot name="calendar-next-icon" />
        </CalendarNextButton>
      </nav>
    </CalendarHeader>

    <div class="flex flex-col gap-y-4 mt-4 sm:flex-row sm:gap-x-4 sm:gap-y-0">
      <CalendarGrid v-for="month in grid" :key="month.value.toString()">
        <CalendarGridHead>
          <CalendarGridRow>
            <CalendarHeadCell
              v-for="day in weekDays" :key="day"
            >
              {{ day }}
            </CalendarHeadCell>
          </CalendarGridRow>
        </CalendarGridHead>
        <CalendarGridBody>
          <CalendarGridRow v-for="(weekDates, index) in month.rows" :key="`weekDate-${index}`" class="mt-2.5 w-full">
            <CalendarCell
              v-for="weekDate in weekDates"
              :key="weekDate.toString()"
              :date="weekDate"
            >
              <CalendarCellTrigger
                :day="weekDate"
                :month="month.value"
              />
            </CalendarCell>
          </CalendarGridRow>
        </CalendarGridBody>
      </CalendarGrid>
    </div>
  </CalendarRoot>
</template>
