<script setup lang="ts">
import { ArrowLeft, ArrowRight, CalendarDays, SlidersHorizontal } from '@lucide/vue'
import { computed, ref, watch, watchEffect } from 'vue'
import { usePageNavigation, type SubmissionState } from './lib/pageNavigation'
import { Toaster } from './components/ui/sonner'
import { Button } from './components/ui/button'
import AppLayout from './components/AppLayout.vue'
import PageContent from './components/PageContent.vue'
import MeetingCatalog from './components/MeetingCatalog.vue'
import MeetingManagement from './components/MeetingManagement.vue'
import { sectionPaths, timePath } from './sectionPaths'

const sections = [
  {
    path: sectionPaths.catalog,
    sectionTitle: 'Забронировать встречу',
    description: 'Выберите формат встречи и удобное время',
    icon: CalendarDays,
  },
  {
    path: sectionPaths.management,
    sectionTitle: 'Управление встречами',
    description: 'Создавайте форматы встреч и просматривайте бронирования.',
    icon: SlidersHorizontal,
  },
] as const

const submission = ref<SubmissionState>('idle')
const { route, navigate, follow } = usePageNavigation(submission)
const currentSection = computed(() => sections.find(section => section.path === route.value?.root))
const title = computed(() => route.value?.confirm ? 'Подтверждение бронирования'
  : route.value?.id ? 'Выберите дату и время' : currentSection.value?.sectionTitle)
const heading = ref<HTMLElement>()
const back = computed(() => route.value?.confirm && route.value.id && submission.value !== 'unknown'
  ? { href: timePath(route.value.id), text: 'К дате и времени' }
  : route.value?.id ? { href: '/book', text: 'К форматам встреч' } : { href: '/', text: 'На главную' })

watch(route, (to, from) => {
  if (to?.managementSection && from?.managementSection) return
  heading.value?.focus({ preventScroll: true })
}, { flush: 'post' })
watchEffect(() => { document.title = title.value ? `${title.value} — By Appointment Only` : 'By Appointment Only' })
</script>

<template>
  <AppLayout :section="route?.root" :pending="submission === 'pending'" @follow="follow">
    <template v-if="currentSection" #heading>
      <div class="page-container page-heading shrink-0 pt-5 pb-2 sm:pt-8">
        <Button as="a" :href="back.href" variant="ghost" class="-ml-2.5 mb-4 text-muted-foreground" :aria-disabled="submission === 'pending'" @click="follow($event, back.href)">
          <ArrowLeft aria-hidden="true" /> {{ back.text }}
        </Button>
        <h1 ref="heading" tabindex="-1" class="flex items-center gap-3 font-serif text-3xl font-semibold tracking-tight outline-none sm:text-4xl">
          <component :is="currentSection.icon" class="size-6 shrink-0 text-primary sm:size-8" aria-hidden="true" />
          <span>{{ title }}</span>
        </h1>
        <p v-if="!route?.id" class="mt-2 text-muted-foreground">{{ currentSection.description }}</p>
      </div>
    </template>
    <MeetingManagement v-if="currentSection?.path === sectionPaths.management" :upcoming="route?.managementSection === 'upcoming'" @follow="follow" />
    <PageContent v-else-if="currentSection" :reset-on="route">
      <div class="page-container pt-4 pb-6">
        <MeetingCatalog :id="route?.id" :confirming="route?.confirm"
          @navigate="navigate" @submission="submission = $event" />
      </div>
    </PageContent>
    <PageContent v-else class="flex flex-col">
      <div class="home-heading m-auto w-full px-6 py-6 text-center">
        <img src="/bao-dial.svg" width="112" height="112" class="mx-auto mb-6" alt="" />
        <h1 class="font-serif text-4xl font-semibold tracking-tight sm:text-6xl">By Appointment Only</h1>
        <p class="mt-4 text-pretty leading-relaxed text-muted-foreground sm:text-lg">
          У важных людей нет свободного времени. У них есть слоты.
        </p>
        <Button as="a" href="/book" size="lg" class="mt-7" @click="follow($event, sectionPaths.catalog)">
          Забронировать встречу <ArrowRight aria-hidden="true" />
        </Button>
        <p class="mt-3 text-sm text-muted-foreground">Выберите формат встречи и удобное время</p>
      </div>
    </PageContent>
  </AppLayout>
  <Toaster position="top-right" theme="light" :duration="4500" :offset="{ top: '4.75rem' }" :mobile-offset="{ top: '6rem' }" />
</template>
