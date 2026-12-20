<script setup lang="ts">
import { watch } from 'vue'
import { detailMessage, normalizeDetails, validateDetails, type BookingDetails, type DetailErrors } from '../lib/appointmentDetails'
import { Card } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Textarea } from './ui/textarea'

const details = defineModel<BookingDetails>({ required: true })
const errors = defineModel<DetailErrors>('errors', { required: true })

for (const field of ['topic', 'purpose'] as const) {
  watch(() => details.value[field], () => {
    if (!errors.value[field]) return
    errors.value = { ...errors.value, [field]: validateDetails(normalizeDetails(details.value))[field] }
  }, { flush: 'sync' })
}
</script>

<template>
  <Card class="grid gap-4 p-5">
    <div class="grid gap-2">
      <Label for="topic">Тема</Label>
      <Input id="topic" v-model="details.topic" name="topic" aria-required="true"
        @multiline-paste="errors.topic = detailMessage('topic', 'must_be_single_line')"
        :aria-invalid="!!errors.topic" :aria-describedby="errors.topic ? 'topic-error' : undefined" />
      <div id="topic-error" class="field-feedback"><span v-if="errors.topic" role="alert">{{ errors.topic }}</span></div>
    </div>
    <div class="grid gap-2">
      <Label for="purpose">Цель</Label>
      <Textarea id="purpose" v-model="details.purpose" name="purpose" rows="3"
        :aria-invalid="!!errors.purpose" :aria-describedby="errors.purpose ? 'purpose-error' : undefined" />
      <div id="purpose-error" class="field-feedback"><span v-if="errors.purpose" role="alert">{{ errors.purpose }}</span></div>
    </div>
  </Card>
</template>
