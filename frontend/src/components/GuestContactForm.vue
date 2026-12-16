<script setup lang="ts">
import { computed, watch } from 'vue'
import { contactMessage, validateContacts, type Contacts, type ContactErrors } from '../lib/guestContacts'
import { trimMeetingText } from '../meetingType'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Label } from './ui/label'
import type { SubmissionState } from '../lib/pageNavigation'

const props = defineProps<{ result: SubmissionState }>()
const contacts = defineModel<Contacts>({ required: true })
const errors = defineModel<ContactErrors>('errors', { required: true })
const emit = defineEmits<{ confirm: [], back: [] }>()
const normalized = computed(() => ({
  guestName: trimMeetingText(contacts.value.guestName),
  guestEmail: trimMeetingText(contacts.value.guestEmail),
}))
for (const field of ['guestName', 'guestEmail'] as const) {
  watch(() => contacts.value[field], () => {
    if (errors.value[field]) errors.value = { ...errors.value, [field]: validateContacts(normalized.value)[field] }
  }, { flush: 'sync' })
}
function submit() {
  if (props.result !== 'idle') return
  const validation = validateContacts(normalized.value)
  errors.value = validation
  if (validation.guestName || validation.guestEmail) return
  contacts.value = normalized.value
  emit('confirm')
}
</script>

<template>
  <form class="mt-4" aria-labelledby="guest-contacts" @submit.prevent="submit">
    <h2 id="guest-contacts" class="text-lg font-semibold">Ваши контакты</h2>
    <p class="mt-1 text-sm text-muted-foreground">Это демоверсия сервиса. Пожалуйста, используйте вымышленные контактные данные.</p>
    <fieldset :disabled="result !== 'idle'" class="mt-4 grid w-full max-w-md gap-2">
      <Label for="guestName">Имя</Label>
      <Input id="guestName" v-model="contacts.guestName" name="guestName" autocomplete="name"
        @multiline-paste="errors.guestName = contactMessage('guestName', 'must_be_single_line')"
        aria-required="true" :aria-invalid="!!errors.guestName" :aria-describedby="errors.guestName ? 'name-error' : undefined" />
      <div id="name-error" class="field-feedback"><span v-if="errors.guestName" role="alert">{{ errors.guestName }}</span></div>
      <Label for="guestEmail">Email</Label>
      <Input id="guestEmail" v-model="contacts.guestEmail" name="guestEmail" inputmode="email" autocomplete="email"
        @multiline-paste="errors.guestEmail = contactMessage('guestEmail', 'invalid_email')"
        aria-required="true" :aria-invalid="!!errors.guestEmail" :aria-describedby="errors.guestEmail ? 'email-error' : undefined" />
      <div id="email-error" class="field-feedback"><span v-if="errors.guestEmail" role="alert">{{ errors.guestEmail }}</span></div>
    </fieldset>
    <div v-if="result !== 'unknown'" class="mt-4 flex flex-wrap items-center justify-end gap-3 border-t pt-4">
      <Button type="button" variant="ghost" :disabled="result === 'pending'" @click="emit('back')">Изменить дату и время</Button>
      <Button type="submit" :disabled="result === 'pending'">{{ result === 'pending' ? 'Подтверждаем бронирование…' : 'Подтвердить бронирование' }}</Button>
    </div>
  </form>
</template>
