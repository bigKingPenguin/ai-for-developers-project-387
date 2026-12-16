<script setup lang="ts">
import { reactive, ref } from 'vue'
import { toast } from 'vue-sonner'
import { createMeetingType, type MeetingTypeFieldError, type MeetingTypeInput } from '../api/generated'
import { durationOptions, hasLineBreak, isCodeOnly, isJson, trimMeetingText, usableMeetingType } from '../meetingType'
import { Button } from './ui/button'
import { DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { Textarea } from './ui/textarea'

const emit = defineEmits<{ close: [], created: [] }>()
const form = reactive<MeetingTypeInput>({ title: '', description: '', durationMinutes: 30 })
const saving = ref(false)
type Field = MeetingTypeFieldError['field']
const errors = ref<Partial<Record<Field, string>>>({})
const required = 'Заполните поле'
const invalidType = 'Проверьте значение поля'
const hints: Record<Field, Partial<Record<MeetingTypeFieldError['code'], string>>> = {
  title: { required, invalid_type: invalidType, too_long: 'Введите не более 100 символов', must_be_single_line: 'Введите название в одну строку' },
  description: { required, invalid_type: invalidType, too_long: 'Введите не более 500 символов' },
  durationMinutes: { required, invalid_type: invalidType, unsupported_duration: 'Выберите 15, 30 или 60 минут' },
}

function showFieldErrors(fields: MeetingTypeFieldError[]) {
  if (!Array.isArray(fields) || !fields.length) return false
  const messages: Partial<Record<Field, string>> = {}
  for (const entry of fields) {
    if (!entry || typeof entry.field !== 'string' || typeof entry.code !== 'string' ||
      !Object.hasOwn(hints, entry.field) || !Object.hasOwn(hints[entry.field], entry.code) || messages[entry.field]) return false
    messages[entry.field] = hints[entry.field][entry.code]
  }
  errors.value = messages
  return true
}

async function submit() {
  if (saving.value) return
  const body = { ...form, title: trimMeetingText(form.title), description: trimMeetingText(form.description) }
  errors.value = {}
  for (const [field, limit] of [['title', 100], ['description', 500]] as const) {
    if (!body[field]) errors.value[field] = required
    else if ([...body[field]].length > limit) errors.value[field] = hints[field].too_long
    else if (field === 'title' && hasLineBreak(body.title)) errors.value.title = hints.title.must_be_single_line
  }
  if (Object.keys(errors.value).length) return
  saving.value = true
  try {
    const { response, data, error } = await createMeetingType({ body, redirect: 'error' })
    if (response?.status === 201 && isJson(response) && data && usableMeetingType(data) &&
      data.title === body.title && data.description === body.description && data.durationMinutes === body.durationMinutes) {
      toast.success('Формат встречи создан')
      emit('created')
      return
    }
    if (isJson(response) && response?.status === 409 && error?.code === 'duplicate_meeting_type' && isCodeOnly(error)) {
      toast.error('Формат встречи с таким названием, описанием и длительностью уже существует')
      return
    }
    if (isJson(response) && response?.status === 422 && error?.code === 'validation_failed' && showFieldErrors(error.fields)) {
      toast.error('Проверьте выделенные поля')
      return
    }
  } catch {
    // Потеря ответа не подтверждает создание.
  } finally {
    saving.value = false
  }
  toast.error('Не удалось создать формат встречи. Попробуйте ещё раз')
}
</script>

<template>
  <DialogContent :show-close-button="false" class="max-h-[90dvh] overflow-y-auto sm:max-w-md"
    @escape-key-down="saving && $event.preventDefault()" @interact-outside.prevent>
    <DialogHeader>
      <DialogTitle>Создать формат встречи</DialogTitle>
      <DialogDescription>Укажите сведения, которые увидит гость в каталоге.</DialogDescription>
    </DialogHeader>
    <form class="grid gap-2" @submit.prevent="submit">
      <div class="grid gap-2">
        <Label for="type-title">Название</Label>
        <Input id="type-title" v-model="form.title" name="title" aria-required="true" :disabled="saving"
          @update:model-value="delete errors.title"
          @multiline-paste="errors.title = hints.title.must_be_single_line"
          :aria-invalid="!!errors.title" :aria-describedby="errors.title ? 'title-error' : undefined" />
        <div id="title-error" class="field-feedback"><span v-if="errors.title" role="alert">{{ errors.title }}</span></div>
      </div>
      <div class="grid gap-2">
        <Label for="type-description">Описание</Label>
        <Textarea id="type-description" v-model="form.description" name="description" rows="4" aria-required="true" :disabled="saving"
          @update:model-value="delete errors.description"
          :aria-invalid="!!errors.description" :aria-describedby="errors.description ? 'description-error' : undefined" />
        <div id="description-error" class="field-feedback"><span v-if="errors.description" role="alert">{{ errors.description }}</span></div>
      </div>
      <div class="grid gap-2">
        <Label id="duration-label" for="duration">Длительность</Label>
        <Select v-model="form.durationMinutes" name="durationMinutes" :disabled="saving" @update:model-value="delete errors.durationMinutes">
          <SelectTrigger id="duration" aria-labelledby="duration-label" class="w-full px-[15px]"
            :aria-invalid="!!errors.durationMinutes" :aria-describedby="errors.durationMinutes ? 'duration-error' : undefined">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem v-for="minutes in durationOptions" :key="minutes" :value="minutes">{{ minutes }} минут</SelectItem>
          </SelectContent>
        </Select>
        <div id="duration-error" class="field-feedback"><span v-if="errors.durationMinutes" role="alert">{{ errors.durationMinutes }}</span></div>
      </div>
      <DialogFooter class="flex-row justify-end">
        <Button type="button" variant="outline" :disabled="saving" @click="$emit('close')">Отмена</Button>
        <Button type="submit" :disabled="saving">{{ saving ? 'Сохраняем…' : 'Сохранить' }}</Button>
      </DialogFooter>
    </form>
  </DialogContent>
</template>
