import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { chromium, type Locator } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { startServer } from './testServer.ts'
import { checkScrollLayout } from './scrollLayout.ts'
import { displayDate } from '../src/lib/calendarTime.ts'
import { parseDate } from '@internationalized/date'
import { boxShape } from './skeletonGeometry.ts'

async function checkValidationLayout(form: Locator, submit: Locator, fields: number) {
  await submit.scrollIntoViewIfNeeded()
  const bounds = () => form.evaluate(async root => {
    const controls = [root, ...root.querySelectorAll('input:not([type=hidden]), textarea, button')]
    await Promise.all(controls.flatMap(el => el.getAnimations().map(animation => animation.finished)))
    return controls.map(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return [x, y, width, height]
    })
  })
  const feedback = form.locator('.field-feedback')
  assert.equal(await feedback.count(), fields)
  const before = await bounds()
  await submit.click()
  await form.getByRole('alert').first().waitFor()
  assert.equal(await form.getByRole('alert').count(), 2)
  const after = await bounds()
  assert.equal(after.length, before.length)
  after.forEach((rect, i) => rect.forEach((value, j) => {
    assert.ok(Math.abs(value - before[i][j]) <= 1, `Элемент ${i}: ${before[i]} → ${rect}`)
  }))
  const labelSize = await form.locator('label').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  assert.ok(await feedback.first().evaluate(el => parseFloat(getComputedStyle(el).fontSize)) < labelSize)
}

async function bookingJourney(context: TestContext, viewport: { width: number, height: number }) {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  const artifactDir = process.env.BROWSER_ARTIFACT_DIR
  const shouldCaptureArtifacts = Boolean(artifactDir && process.env.BROWSER_CAPTURE === '1')
  if (shouldCaptureArtifacts) await mkdir(artifactDir!, { recursive: true })
  const browserContext = await browser.newContext({ baseURL: server.address, timezoneId: 'America/Los_Angeles', viewport, hasTouch: viewport.width < 600 })
  if (shouldCaptureArtifacts && process.env.BROWSER_TRACE !== '0') {
    await browserContext.tracing.start({ screenshots: true, snapshots: true })
  }
  context.after(async () => {
    if (shouldCaptureArtifacts && process.env.BROWSER_TRACE !== '0') {
      await browserContext.tracing.stop({ path: join(artifactDir!, `booking-${viewport.width}x${viewport.height}.trace.zip`) })
    }
    await browserContext.close()
    await browser.close()
  })
  const screenshot = async (name: string) => {
    if (!shouldCaptureArtifacts || process.env.BROWSER_SCREENSHOTS !== '1') return
    await page.screenshot({ path: join(artifactDir!, name), fullPage: true })
  }
  const page = await browserContext.newPage()
  page.setDefaultTimeout(5000)
  const title = 'Консультация'
  const description = 'Подготовка к собеседованию'
  const topic = 'Подготовкаксобеседованиюипланированиевстречи'
  const purpose = 'Разобратьсложныевопросыипотренироватьсявотеветах\nУточнитьследующиешагиисроки'
  const name = 'Тестовый гость'
  const email = 'guest@example.org'

  await page.goto('/')
  await checkScrollLayout(page)
  await page.getByRole('link', { name: 'Управление' }).click()
  await page.getByRole('heading', { name: 'Короткая встреча', exact: true }).waitFor()
  const headingTop = () => page.getByRole('heading', { level: 1 }).evaluate(el => el.getBoundingClientRect().top)
  const top = await headingTop()
  await page.getByRole('button', { name: 'Создать формат' }).click()
  const form = page.getByRole('dialog')
  const save = form.getByRole('button', { name: 'Сохранить' })
  const cancel = form.getByRole('button', { name: 'Отмена' })
  await checkValidationLayout(form, save, 3)
  const field = form.getByLabel('Название')
  assert.equal(await field.getAttribute('aria-invalid'), 'true')
  assert.equal(await field.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished))
    return getComputedStyle(el).borderColor
  }),
    await form.getByRole('alert').first().evaluate(el => getComputedStyle(el).color))
  const cancelBox = (await cancel.boundingBox())!
  const saveBox = (await save.boundingBox())!
  assert.ok(cancelBox.y === saveBox.y && cancelBox.x + cancelBox.width <= saveBox.x)
  await form.getByLabel('Название').fill(title)
  await form.getByLabel('Описание').fill(description)
  const duration = form.getByRole('combobox', { name: 'Длительность' })
  if (viewport.width < 600) await duration.tap()
  else await duration.press('Enter')
  const options = page.getByRole('option')
  await options.first().waitFor()
  assert.deepEqual(await options.allInnerTexts(), ['15 минут', '30 минут', '60 минут'])
  assert.equal(await page.getByRole('listbox').evaluate(el => getComputedStyle(el).padding), '4px')
  assert.deepEqual(await options.evaluateAll(items => items.map(el => getComputedStyle(el).padding)), Array(3).fill('8px 12px'))
  const hour = page.getByRole('option', { name: '60 минут' })
  if (viewport.width < 600) await hour.tap()
  else await hour.press('Enter')
  await save.click()
  await page.getByText('Формат встречи создан', { exact: true }).waitFor()
  await page.getByRole('listitem').getByText(description, { exact: true }).waitFor()
  assert.equal(await headingTop(), top)
  const tabsBox = (await page.getByRole('navigation', { name: 'Раздел управления' }).boundingBox())!
  const panelBox = (await page.locator('[data-slot=page-content]').boundingBox())!
  assert.ok(panelBox.y >= tabsBox.y + tabsBox.height, 'Содержимое размещено под вкладками')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))

  await page.goto('/book')
  await screenshot(`booking-${viewport.width}x${viewport.height}-01-catalog.png`)
  const type = page.getByRole('listitem').filter({ hasText: description })
  await type.getByRole('link', { name: `${title}, ${description}, 60 минут` }).press('Enter')
  await page.waitForURL(/\/book\/[^/]+$/)
  await screenshot(`booking-${viewport.width}x${viewport.height}-02-calendar.png`)
  const timeUrl = page.url()
  await page.locator('[data-slot=calendar-grid]').waitFor()
  const topicInput = page.getByLabel('Тема', { exact: true })
  const purposeInput = page.getByLabel('Цель', { exact: true })
  const topicBox = (await topicInput.boundingBox())!
  const purposeBox = (await purposeInput.boundingBox())!
  const calendarBox = (await page.locator('[data-slot=calendar-grid]').boundingBox())!
  assert.ok(topicBox.y < purposeBox.y && purposeBox.y + purposeBox.height <= calendarBox.y)
  await topicInput.fill(topic)
  await purposeInput.fill(purpose)
  await checkScrollLayout(page)
  const day = page.locator('[data-slot=calendar-cell-trigger]:not([aria-disabled=true]):not([data-outside-view])').first()
  if (!await day.count()) await page.getByRole('button', { name: 'Следующий месяц' }).click()
  const date = displayDate((await day.getAttribute('data-value'))!)
  await day.click()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.getByRole('button', { name: '10:00', exact: true }).click()
  await checkScrollLayout(page)
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`${timeUrl}/confirm`)
  await screenshot(`booking-${viewport.width}x${viewport.height}-03-confirm.png`)
  await checkValidationLayout(page.locator('form'), page.getByRole('button', { name: 'Подтвердить бронирование' }), 2)
  await page.getByLabel('Имя', { exact: true }).fill(name)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await checkScrollLayout(page)
  await page.goBack()
  assert.equal(await page.getByLabel('Email', { exact: true }).count(), 0)
  assert.equal(await page.getByLabel('Тема', { exact: true }).inputValue(), topic)
  assert.equal(await page.getByLabel('Цель', { exact: true }).inputValue(), purpose)
  await page.goForward()
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), email)
  assert.equal(await page.getByLabel('Имя', { exact: true }).inputValue(), name)
  const confirmText = await page.locator('main').textContent()
  const summary = [topic, name, email]
  for (const text of [topic, `${date} · 10:00–11:00 МСК (UTC+3)`, '60 минут']) {
    await page.getByText(text, { exact: true }).waitFor()
  }
  assert.ok(confirmText!.includes(purpose))
  assert.equal(await page.getByText(title, { exact: true }).count(), 0)
  assert.equal(await page.getByText(description, { exact: true }).count(), 0)

  let conflict = true
  await page.route('**/api/appointments', async route => {
    if (route.request().method() === 'POST' && conflict) {
      conflict = false
      await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'slot_unavailable' }) })
      return
    }
    await route.continue()
  })
  await page.getByRole('button', { name: 'Подтвердить бронирование' }).click()
  await page.getByText('Это время больше недоступно. Выберите другой слот', { exact: true }).waitFor()
  await page.waitForURL(timeUrl)
  assert.equal(await page.getByLabel('Тема', { exact: true }).inputValue(), topic)
  assert.equal(await page.getByLabel('Цель', { exact: true }).inputValue(), purpose)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  await page.getByRole('button', { name: '10:00', exact: true }).click()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`${timeUrl}/confirm`)
  assert.equal(await page.getByLabel('Имя', { exact: true }).inputValue(), name)
  assert.equal(await page.getByLabel('Email', { exact: true }).inputValue(), email)
  assert.ok((await page.locator('main').textContent())!.includes(purpose))
  await page.unroute('**/api/appointments')

  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/appointments', async route => {
    await gate
    await route.continue()
  })
  const submitted = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/appointments'))
  await page.getByRole('button', { name: 'Подтвердить бронирование' }).click()
  await submitted
  const attemptedBack = page.waitForURL('**/book')
  await page.evaluate(() => history.go(-3))
  await attemptedBack
  await page.waitForURL(`${timeUrl}/confirm`)
  assert.ok(await page.getByRole('button', { name: 'Подтверждаем бронирование…' }).isDisabled())
  release()
  await page.getByText('Встреча забронирована', { exact: true }).waitFor()
  const notification = page.locator('[data-sonner-toast]').filter({ hasText: 'Встреча забронирована' })
  await notification.waitFor()
  const notificationText = await notification.textContent() ?? ''
  assert.ok(notificationText.includes(topic))
  assert.ok(notificationText.includes(purpose))
  assert.ok(notificationText.includes(`${date} · 10:00–11:00 МСК`))
  assert.ok(!notificationText.includes(description))
  const notificationDescription = await notification.locator('[data-description]').innerText()
  assert.ok(notificationDescription.includes(`${topic}\n${purpose}\n${date} · 10:00–11:00 МСК`))
  await screenshot(`booking-${viewport.width}x${viewport.height}-04-success.png`)
  await page.waitForURL('**/book')
  await page.goBack()
  await page.locator('[data-slot=calendar-grid]').waitFor()
  assert.equal(await page.locator('input[name=guestEmail]').count(), 0)
  assert.equal(await page.locator('input[name=topic]').inputValue(), '')
  assert.equal(await page.locator('textarea[name=purpose]').inputValue(), '')
  await page.goto(`${timeUrl}/confirm`)
  await page.waitForURL(timeUrl)
  await page.locator('[data-slot=calendar-grid]').waitFor()
  assert.equal(await page.locator('input[name=topic]').inputValue(), '')
  assert.equal(await page.locator('textarea[name=purpose]').inputValue(), '')

  await page.goto('/manage')
  await page.getByRole('link', { name: 'Предстоящие встречи' }).click()
  const appointment = page.getByRole('listitem')
  for (const text of [...summary, '60 минут']) await appointment.getByText(text, { exact: true }).waitFor()
  await appointment.getByText(`${date} · 10:00–11:00 МСК (UTC+3)`, { exact: true }).waitFor()
  const appointmentText = await appointment.innerText()
  assert.ok(appointmentText.includes(purpose))
  assert.ok(!appointmentText.includes(title))
  assert.ok(!appointmentText.includes(description))
  await checkScrollLayout(page)
  assert.equal(await page.getByRole('button', { name: 'Создать формат' }).count(), 0)
  assert.equal(await appointment.getByText('Сейчас', { exact: true }).count(), 0)
  assert.equal(await headingTop(), top)
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 360, height: 800 }]) {
  test(`путь владельца и гостя — ${viewport.width}×${viewport.height}`, context => bookingJourney(context, viewport))
  test(`окно бронирования и состояния выбора — ${viewport.width}px`, async context => {
    const server = await startServer()
    context.after(server.close)
    const browser = await chromium.launch()
    context.after(() => browser.close())
    const page = await browser.newPage({ baseURL: server.address, viewport, timezoneId: 'Europe/Moscow' })
    const created = await page.request.post('/api/meeting-types', {
      data: { title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
    })
    assert.equal(created.status(), 201)
    const { id } = await created.json()
    for (const today of ['2026-12-07', '2026-12-28']) {
      await page.clock.setFixedTime(new Date(`${today}T12:00:00+03:00`))
      const start = parseDate(today).add({ days: 1 })
      const days = Array.from({ length: 14 }, (_, i) => ({
        date: start.add({ days: i }).toString(),
        slots: i === 6 ? [{ start: '11:00', end: '11:30' }] : [],
      }))
      await page.route('**/availability', route => route.fulfill({ json: { days } }), { times: 1 })
      await page.goto(`/book/${id}`)
      const calendar = page.locator('[data-slot=calendar-grid]')
      await calendar.waitFor()
      await page.getByLabel('Тема', { exact: true }).fill('Проверка выбора')
      await page.getByLabel('Цель', { exact: true }).fill('Проверка цели')
      assert.equal(await calendar.count(), 1)
      const heading = page.locator('[data-slot=calendar-heading]')
      assert.match(await heading.innerText(), /декабрь 2026/i)
      const prev = page.getByRole('button', { name: 'Предыдущий месяц' })
      const next = page.getByRole('button', { name: 'Следующий месяц' })
      if (today === '2026-12-28') {
        assert.ok(await prev.isDisabled())
        await next.click()
        assert.match(await heading.innerText(), /январь 2027/i)
        assert.ok(await next.isDisabled())
      } else {
        assert.equal(await prev.count(), 0)
        assert.equal(await next.count(), 0)
      }
      const disabled = calendar.locator('[data-disabled][data-slot=calendar-cell-trigger]').first()
      const appearance = (control: Locator) => control.evaluate(async el => {
        await Promise.all(el.getAnimations().map(animation => animation.finished))
        const { backgroundColor, color, borderColor, cursor } = getComputedStyle(el)
        return { backgroundColor, color, borderColor, cursor }
      })
      const before = await appearance(disabled)
      await disabled.hover()
      assert.deepEqual(await appearance(disabled), before)
      assert.notEqual(before.cursor, 'pointer')
      const day = calendar.locator(`[data-value="${days[6].date}"]`)
      await day.click()
      assert.equal((await appearance(day)).color, 'rgb(255, 255, 255)')
      assert.equal((await appearance(day)).backgroundColor, 'rgb(63, 63, 70)')
      assert.equal(await day.evaluate(el => getComputedStyle(el.parentElement!).backgroundColor), 'rgba(0, 0, 0, 0)')
      const slot = page.getByRole('button', { name: '11:00', exact: true })
      const normal = await appearance(slot)
      assert.equal(normal.cursor, 'pointer')
      await slot.hover()
      const hover = await appearance(slot)
      assert.notEqual(hover.backgroundColor, normal.backgroundColor)
      await slot.click()
      assert.notEqual((await appearance(slot)).backgroundColor, hover.backgroundColor)
      await page.getByRole('button', { name: 'Продолжить' }).click()
      await page.getByRole('button', { name: 'Изменить бронирование' }).click()
      assert.equal(await day.getAttribute('data-selected'), 'true')
      assert.equal(await page.getByLabel('Тема', { exact: true }).inputValue(), 'Проверка выбора')
      assert.equal(await page.getByLabel('Цель', { exact: true }).inputValue(), 'Проверка цели')
      if (viewport.width === 360) {
        await page.setViewportSize({ width: 360, height: 700 })
        await checkScrollLayout(page, true)
        await page.setViewportSize(viewport)
      }
    }
  })
}

test('изменение темы и цели после возврата через историю требует повторной проверки', async context => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Moscow' })
  page.setDefaultTimeout(5000)
  const created = await page.request.post('/api/meeting-types', {
    data: { title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const { id } = await created.json()
  await page.clock.setFixedTime(new Date('2026-12-07T12:00:00+03:00'))
  const start = parseDate('2026-12-07').add({ days: 1 })
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: start.add({ days: i }).toString(),
    slots: i === 6 ? [{ start: '11:00', end: '11:30' }] : [],
  }))
  await page.route('**/availability', route => route.fulfill({ json: { days } }))
  await page.goto(`/book/${id}`)
  const bookUrl = page.url()
  const topicInput = page.getByLabel('Тема', { exact: true })
  const purposeInput = page.getByLabel('Цель', { exact: true })
  await topicInput.fill('Первая тема')
  await purposeInput.fill('Первая цель')
  await page.locator(`[data-slot=calendar-grid] [data-value="${days[6].date}"]`).click()
  await page.getByRole('button', { name: '11:00', exact: true }).click()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`${bookUrl}/confirm`)

  await page.goBack()
  await page.waitForURL(bookUrl)
  await purposeInput.fill('  Обновлённая цель  ')
  await page.goForward()
  await page.waitForURL(bookUrl)
  assert.equal(await topicInput.inputValue(), 'Первая тема')
  assert.equal(await purposeInput.inputValue(), '  Обновлённая цель  ')

  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`${bookUrl}/confirm`)
  await page.getByText('Обновлённая цель', { exact: true }).waitFor()
  await page.goBack()
  await page.waitForURL(bookUrl)
  await topicInput.fill('   ')
  await page.goForward()
  await page.waitForURL(bookUrl)
  assert.equal(await topicInput.inputValue(), '   ')
  assert.equal(await purposeInput.inputValue(), 'Обновлённая цель')

  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.getByText('Заполните поле', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).pathname, new URL(bookUrl).pathname)

  await topicInput.fill('  Новая тема  ')
  await purposeInput.fill('   ')
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`${bookUrl}/confirm`)
  await page.getByText('Новая тема', { exact: true }).waitFor()
  await page.getByLabel('Имя', { exact: true }).fill('Гость')
  await page.getByLabel('Email', { exact: true }).fill('guest@example.org')
  let body: Record<string, unknown> | undefined
  await page.route('**/api/appointments', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    body = route.request().postDataJSON()
    await route.fulfill({
      status: 201,
      json: {
        id: 'appointment-1', topic: body!.topic, date: days[6].date, start: '11:00', end: '11:30',
        guestName: 'Гость', guestEmail: 'guest@example.org',
        meetingType: { id, title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
      },
    })
  })
  await page.getByRole('button', { name: 'Подтвердить бронирование' }).click()
  await page.getByText('Встреча забронирована', { exact: true }).waitFor()
  assert.equal(body?.topic, 'Новая тема')
  assert.equal('purpose' in body!, false)
})

test('блок выбора даты и времени показывает один адаптивный скелетон без пульсации при reduced motion', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10),
    slots: i === 0 ? [{ start: '11:00', end: '11:30' }] : [],
  }))
  const seedPage = await browser.newPage({ baseURL: server.address })
  const created = await seedPage.request.post('/api/meeting-types', {
    data: { title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const { id } = await created.json()
  await seedPage.close()
  for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 900 }, { width: 640, height: 800 }, { width: 639, height: 800 }, { width: 360, height: 800 }]) {
    const page = await browser.newPage({ baseURL: server.address, viewport })
    let releaseCatalog!: () => void
    let releaseAvailability!: () => void
    const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve })
    const availabilityGate = new Promise<void>(resolve => { releaseAvailability = resolve })
    await page.route('**/api/meeting-types', async route => {
      await catalogGate
      await route.continue()
    })
    await page.route('**/availability', async route => {
      await availabilityGate
      await route.fulfill({ json: { days } })
    })
    await page.goto(`/book/${id}`)
    const skeleton = page.locator('[data-slot=skeleton]')
    await skeleton.first().waitFor()
    assert.equal(await skeleton.count(), 1)
    const loadingShape = await boxShape(skeleton.first())
    const loading = [{ ...loadingShape, className: await skeleton.first().getAttribute('class') }]
    assert.equal(await page.locator('[aria-busy=true] [role=status]').evaluate(el => el.classList.contains('sr-only')), true)
    assert.equal(await page.getByText('Загружаем форматы встреч…').count(), 0)
    assert.equal(await page.getByText('Загружаем доступное время…').count(), 0)
    assert.notEqual(loading[0].animation, 'none')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await checkScrollLayout(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await skeleton.first().evaluate(el => getComputedStyle(el).animationName), 'none')
    const reduced = await boxShape(skeleton.first())
    assert.equal(reduced.width, loading[0].width)
    assert.equal(reduced.height, loading[0].height)
    releaseCatalog()
    await page.getByLabel('Тема', { exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[data-slot=skeleton]').length === 1 &&
      document.querySelector('[aria-busy=true] [role=status]')?.textContent?.includes('доступное время'))
    const sequential = await boxShape(skeleton.first())
    assert.equal(await skeleton.first().getAttribute('class'), loading[0].className)
    assert.equal(sequential.height, loading[0].height)
    releaseAvailability()
    const card = page.locator('main [data-slot=card]').last()
    await page.getByRole('heading', { name: 'Выберите дату' }).waitFor()
    await card.waitFor()
    const loaded = await boxShape(card)
    assert.equal(loaded.width, loading[0].width)
    assert.ok(Math.abs(loaded.height - loading[0].height) < 1)
    assert.equal(loaded.radius, loading[0].radius)
    assert.equal(await page.locator('[data-slot=skeleton]').count(), 0)
    assert.equal(await page.locator('[aria-busy=true]').count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.close()
  }
})

test('скелетон блока выбора даты и времени совпадает с карточкой на промежуточных ширинах', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const seedPage = await browser.newPage({ baseURL: server.address })
  const created = await seedPage.request.post('/api/meeting-types', {
    data: { title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const { id } = await created.json()
  await seedPage.close()
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10),
    slots: i === 0 ? [{ start: '11:00', end: '11:30' }] : [],
  }))
  const widths = [320, 360, 381, 382, 390, 459, 460, 600, 639, 640, 767, 768, 799, 800, 1440]
  const loaded = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 } })
  await loaded.route('**/availability', route => route.fulfill({ json: { days } }))
  await loaded.goto(`/book/${id}`)
  const loadedCard = loaded.locator('main [data-slot=card]').last()
  await loaded.getByRole('heading', { name: 'Выберите дату' }).waitFor()
  await loadedCard.waitFor()
  const loadedShapes = new Map<number, Awaited<ReturnType<typeof boxShape>>>()
  for (const width of widths) {
    await loaded.setViewportSize({ width, height: 900 })
    loadedShapes.set(width, await boxShape(loadedCard))
  }
  await loaded.close()

  const loading = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 } })
  await loading.route('**/availability', () => new Promise(() => {}))
  await loading.goto(`/book/${id}`)
  const skeleton = loading.locator('[data-slot=skeleton]')
  await skeleton.first().waitFor()
  for (const width of widths) {
    await loading.setViewportSize({ width, height: 900 })
    const shape = await boxShape(skeleton.first())
    const loadedShape = loadedShapes.get(width)!
    assert.equal(shape.width, loadedShape.width)
    assert.ok(Math.abs(shape.height - loadedShape.height) < 1, `${width}px: ${shape.height} vs ${loadedShape.height}`)
    assert.equal(shape.radius, loadedShape.radius)
  }
})

test('скелетон подтверждения совпадает с карточкой на промежуточных ширинах', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const seedPage = await browser.newPage({ baseURL: server.address })
  const created = await seedPage.request.post('/api/meeting-types', {
    data: { title: 'Консультация', description: 'Подготовка', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const meetingType = await created.json()
  await seedPage.close()
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10),
    slots: i === 0 ? [{ start: '11:00', end: '11:30' }] : [],
  }))
  const widths = [320, 322, 323, 359, 360, 369, 370, 389, 390, 466, 467, 517, 518, 547, 548, 600, 639, 640, 774, 775, 799, 800, 1440]
  const page = await browser.newPage({ baseURL: server.address, viewport: { width: 1440, height: 900 }, timezoneId: 'Europe/Moscow' })
  await page.route('**/availability', route => route.fulfill({ json: { days } }))
  await page.goto(`/book/${meetingType.id}`)
  await page.locator('[data-slot=calendar-grid]').waitFor()
  await page.getByLabel('Тема', { exact: true }).fill('Тема встречи')
  await page.getByLabel('Цель', { exact: true }).fill('Цель встречи')
  await page.locator(`[data-slot=calendar-grid] [data-value="${days[0].date}"]`).click()
  await page.getByRole('button', { name: '11:00', exact: true }).click()
  await page.getByRole('button', { name: 'Продолжить' }).click()
  await page.waitForURL(`**/book/${meetingType.id}/confirm`)
  const card = page.locator('main [data-slot=card]')
  await card.waitFor()
  const loadedShapes = new Map<number, Awaited<ReturnType<typeof boxShape>>>()
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    loadedShapes.set(width, await boxShape(card))
  }
  let releaseCatalog!: () => void
  const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve })
  await page.route('**/api/meeting-types', async route => {
    await catalogGate
    await route.fulfill({ json: [meetingType] })
  })
  await page.getByRole('link', { name: 'Бронирование', exact: true }).click()
  await page.waitForURL('**/book')
  await page.locator('[data-slot=skeleton]').first().waitFor()
  await page.evaluate(id => {
    history.pushState({ position: 99 }, '', `/book/${id}/confirm`)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, meetingType.id)
  await page.waitForURL(`**/book/${meetingType.id}/confirm`)
  const skeleton = page.locator('[data-slot=skeleton]')
  await skeleton.first().waitFor()
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    const shape = await boxShape(skeleton)
    const loadedShape = loadedShapes.get(width)!
    assert.equal(shape.width, loadedShape.width)
    assert.ok(Math.abs(shape.height - loadedShape.height) < 1, `${width}px: ${shape.height} vs ${loadedShape.height}`)
    assert.equal(shape.radius, loadedShape.radius)
  }
  releaseCatalog()
})

test('подтверждение показывает один скелетон карточки, совпадающий с формой по размеру и доступности', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const seedPage = await browser.newPage({ baseURL: server.address })
  const created = await seedPage.request.post('/api/meeting-types', {
    data: { title: 'Консультация', description: 'Пробный формат', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const meetingType = await created.json()
  await seedPage.close()
  const days = Array.from({ length: 14 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 11, 14 + i)).toISOString().slice(0, 10),
    slots: i === 0 ? [{ start: '11:00', end: '11:30' }] : [],
  }))
  for (const viewport of [{ width: 1440, height: 900 }, { width: 768, height: 900 }, { width: 640, height: 800 }, { width: 639, height: 800 }, { width: 360, height: 800 }]) {
    const page = await browser.newPage({ baseURL: server.address, viewport, timezoneId: 'Europe/Moscow' })
    await page.route('**/availability', route => route.fulfill({ json: { days } }))
    await page.goto(`/book/${meetingType.id}`)
    await page.locator('[data-slot=calendar-grid]').waitFor()
    await page.getByLabel('Тема', { exact: true }).fill('Тема встречи')
    await page.getByLabel('Цель', { exact: true }).fill('Цель встречи')
    await page.locator(`[data-slot=calendar-grid] [data-value="${days[0].date}"]`).click()
    await page.getByRole('button', { name: '11:00', exact: true }).click()
    await page.getByRole('button', { name: 'Продолжить' }).click()
    await page.waitForURL(`**/book/${meetingType.id}/confirm`)
    const card = page.locator('main [data-slot=card]')
    await card.waitFor()
    const loaded = await boxShape(card)
    let releaseCatalog!: () => void
    const catalogGate = new Promise<void>(resolve => { releaseCatalog = resolve })
    await page.route('**/api/meeting-types', async route => {
      await catalogGate
      await route.fulfill({ json: [meetingType] })
    })
    await page.getByRole('link', { name: 'Бронирование', exact: true }).click()
    await page.waitForURL('**/book')
    await page.locator('[data-slot=skeleton]').first().waitFor()
    assert.equal(await page.locator('[data-slot=skeleton]').count(), 5)
    await page.evaluate(id => {
      history.pushState({ position: 99 }, '', `/book/${id}/confirm`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }, meetingType.id)
    await page.waitForURL(`**/book/${meetingType.id}/confirm`)
    const skeleton = page.locator('[data-slot=skeleton]')
    await skeleton.first().waitFor()
    assert.equal(await skeleton.count(), 1)
    const shape = await boxShape(skeleton)
    assert.equal(shape.width, loaded.width)
    assert.ok(Math.abs(shape.height - loaded.height) < 1, `${viewport.width}: ${shape.height} vs ${loaded.height}`)
    assert.equal(shape.radius, loaded.radius)
    assert.notEqual(shape.animation, 'none')
    assert.equal(await page.locator('[aria-busy=true] [role=status]').evaluate(el => el.classList.contains('sr-only')), true)
    assert.equal(await page.getByText('Загружаем форматы встреч…').count(), 0)
    assert.equal(await page.getByText('Загружаем доступное время…').count(), 0)
    await checkScrollLayout(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await skeleton.evaluate(el => getComputedStyle(el).animationName), 'none')
    assert.equal(await skeleton.evaluate(el => el.getBoundingClientRect().height), shape.height)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    releaseCatalog()
    await page.getByRole('button', { name: 'Подтвердить бронирование' }).waitFor()
    assert.equal(await page.locator('[data-slot=skeleton]').count(), 0)
    assert.equal(await page.locator('[aria-busy=true]').count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Подтвердить бронирование' }).count(), 1)
    assert.equal(await page.getByRole('button', { name: 'Подтверждаем бронирование…' }).count(), 0)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    await page.close()
  }
})
