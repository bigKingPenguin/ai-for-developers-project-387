import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { startServer } from './testServer.ts'

function luminance(pixel: number[]) {
  const [red, green, blue] = pixel.slice(0, 3).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

test('Tab последовательно выделяет ссылки и кнопки контрастной обводкой', async (context) => {
  const server = await startServer()
  context.after(() => server.close())
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address })

  const created = await page.request.post('/api/meeting-types', {
    data: { title: 'Встреча для фокуса', description: 'Проверка порядка обхода', durationMinutes: 30 },
  })
  assert.equal(created.status(), 201)
  const { id } = await created.json()
  const header = ['By Appointment Only', 'Бронирование', 'Управление']
  for (const [path, title, labels] of [
    ['/', 'By Appointment Only', ['Забронировать встречу']],
    ['/book', 'Забронировать встречу', ['На главную']],
    [`/book/${id}`, 'Бронирование', ['К форматам встреч']],
    ['/manage', 'Управление встречами', ['На главную', 'Форматы встреч', 'Предстоящие встречи', 'Создать формат']],
  ] as const) {
    await page.goto(path)
    assert.equal(await page.getByRole('heading', { level: 1 }).innerText(), title, path)
    for (const label of [...header, ...labels]) {
      const byName = { name: label, exact: true }
      const control = page.getByRole('link', byName).or(page.getByRole('button', byName))
      await control.waitFor()
      await page.keyboard.press('Tab')
      const focus = await control.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map(animation => animation.finished))
        const isTab = !!element.closest('nav[aria-label="Раздел управления"]')
        const style = getComputedStyle(isTab ? element.querySelector('span')! : element)
        // Обводка с отступом находится на фоне карточки или самой страницы.
        const card = element.closest('[data-slot="card"]')
        const canvas = document.createElement('canvas').getContext('2d')!
        canvas.fillStyle = getComputedStyle(document.body).backgroundColor
        canvas.fillRect(0, 0, 2, 1)
        if (card) {
          canvas.fillStyle = getComputedStyle(card).backgroundColor
          canvas.fillRect(0, 0, 2, 1)
        }
        canvas.fillStyle = style.outlineColor
        canvas.fillRect(1, 0, 1, 1)
        return {
          visible: element.matches(':focus-visible'),
          isTab,
          outline: [style.outlineStyle, style.outlineWidth, style.outlineOffset],
          background: [...canvas.getImageData(0, 0, 1, 1).data],
          stroke: [...canvas.getImageData(1, 0, 1, 1).data],
        }
      })
      assert.ok(focus.visible, `${path}: ${label}`)
      assert.deepEqual(focus.outline, ['solid', focus.isTab ? '1px' : '2px', '2px'])
      const background = luminance(focus.background)
      const stroke = luminance(focus.stroke)
      const contrast = (Math.max(background, stroke) + 0.05) / (Math.min(background, stroke) + 0.05)
      assert.ok(contrast >= 3, `${path}: контраст обводки «${label}» ${contrast.toFixed(2)}:1`)
    }
  }
})

test('после закрытия формы фокус возвращается на «Создать формат»', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address })
  await page.goto('/manage')
  const opener = page.getByRole('button', { name: 'Создать формат', exact: true })
  const dialog = page.getByRole('dialog')
  for (const action of ['Escape', 'Отмена', 'Сохранить']) {
    await opener.click()
    await dialog.waitFor()
    if (action === 'Escape') {
      await page.keyboard.press('Escape')
    } else {
      if (action === 'Сохранить') {
        await dialog.getByLabel('Название').fill('Консультация')
        await dialog.getByLabel('Описание').fill('Обсуждение')
      }
      await dialog.getByRole('button', { name: action }).click()
    }
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await opener.evaluate(el => el === document.activeElement), action)
  }
})

test('выбранный раздел управления выделен до и после переключения', async (context) => {
  const server = await startServer()
  context.after(server.close)
  const browser = await chromium.launch()
  context.after(() => browser.close())
  const page = await browser.newPage({ baseURL: server.address })
  await page.goto('/manage')
  const group = page.getByRole('navigation', { name: 'Раздел управления' })
  const colors = async () => group.getByRole('link').evaluateAll(async buttons => {
    await Promise.all(buttons.flatMap(el => el.getAnimations().map(animation => animation.finished)))
    return buttons.map(el => {
      const style = getComputedStyle(el)
      return [style.backgroundColor, style.borderBottomColor, style.borderBottomWidth, style.boxShadow]
    })
  })
  await group.waitFor()
  const active = group.locator('a[aria-current=page]')
  assert.equal(await active.innerText(), 'Форматы встреч')
  const [selected, idle] = await colors()
  const transparent = 'rgba(0, 0, 0, 0)'
  assert.deepEqual(idle, [transparent, transparent, '2px', 'none'])
  assert.notEqual(selected[1], transparent)
  assert.deepEqual(selected, [transparent, selected[1], '2px', 'none'])
  await active.press('Tab')
  await page.keyboard.press('Enter')
  await page.waitForURL('**/manage/upcoming')
  assert.equal(await active.innerText(), 'Предстоящие встречи')
  assert.ok(await active.evaluate(el => el === document.activeElement))
  assert.ok(await active.evaluate(el => {
    const label = el.querySelector('span')!
    const ring = getComputedStyle(label)
    return el.matches(':focus-visible') && ring.outlineStyle === 'solid' && parseFloat(ring.borderRadius) > 0 &&
      label.getBoundingClientRect().bottom + parseFloat(ring.outlineOffset) + parseFloat(ring.outlineWidth) <
      el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).borderBottomWidth)
  }))
  assert.deepEqual(await colors(), [idle, selected])
  await group.getByRole('link', { name: 'Форматы встреч' }).click()
  assert.ok(await active.evaluate(el => el.matches(':focus') && !el.matches(':focus-visible') &&
    getComputedStyle(el.querySelector('span')!).outlineStyle === 'none'))
  assert.deepEqual(await colors(), [selected, idle])
})
