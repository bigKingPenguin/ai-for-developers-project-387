<script setup lang="ts">
import { watch } from 'vue'
import { detailMessage, normalizeDetails, validateDetails, type BookingDetails, type DetailErrors } from '../lib/appointmentDetails'
import { Card } from './ui/card'
import { Input } from './ui/input'
import { Label } from './ui/label'

const details = defineModel<BookingDetails>({ required: true })
const errors = defineModel<DetailErrors>('errors', { required: true })

watch(() => details.value.topic, () => {
  if (!errors.value.topic) return
  errors.value = { ...errors.value, topic: validateDetails(normalizeDetails(details.value)).topic }
}, { flush: 'sync' })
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
  </Card>
</template>
