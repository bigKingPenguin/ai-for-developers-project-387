import { expect, test } from 'vitest'
import { request } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { startServer } from './testServer'

test('созданный тип виден в каталоге с нормализованными текстами', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const url = `${server.address}/api/meeting-types`
  const initial = await (await fetch(url)).json()
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ title: '\u2003Кофе ', description: ' Первая\nвстреча ', durationMinutes: 30 }),
  })
  expect(response.status).toBe(201)
  expect(response.headers.get('content-type')).toBe('application/json')
  const created = await response.json()
  expect(created).toEqual({ id: expect.stringMatching(/.+/), title: 'Кофе', description: 'Первая\nвстреча', durationMinutes: 30 })
  expect(await (await fetch(url)).json()).toEqual([created, ...initial])
})

test('конкурентный полный дубликат даёт один новый тип; изменение части тройки допустимо', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const url = `${server.address}/api/meeting-types`
  const initial = await (await fetch(url)).json()
  const original = { title: 'Встреча', description: 'Über Straße', durationMinutes: 30 }
  const equivalent = { title: '\u00a0ВСТРЕЧА ', description: ' ÜBER STRASSE\u2003', durationMinutes: 30 }
  const clients = [original, equivalent].map(input => {
    // У каждого запроса отдельное соединение; оба готовы до отправки тел.
    const req = request(url, { method: 'POST', agent: false, headers: { 'Content-Type': 'application/json' } })
    const result = new Promise<{ status: number | undefined, body: unknown }>((resolve, reject) => {
      req.on('error', reject)
      req.on('response', async res => {
        try {
          expect(res.headers['content-type']).toBe('application/json')
          const chunks = []
          for await (const chunk of res) chunks.push(chunk)
          resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) })
        } catch (error) { reject(error) }
      })
    })
    return { send: () => req.end(JSON.stringify(input)), result }
  })
  for (const client of clients) client.send()
  const results = await Promise.all(clients.map(client => client.result))
  expect(results.map(r => r.status).sort()).toEqual([201, 409])
  expect(results.find(r => r.status === 409)?.body).toEqual({ code: 'duplicate_meeting_type' })
  expect(await (await fetch(url)).json()).toEqual([results.find(r => r.status === 201)?.body, ...initial])
  for (const variant of [{ description: 'Über  Straße' }, { description: 'Über\nStraße' }, { durationMinutes: 60 }]) {
    const response = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...original, ...variant }),
    })
    expect(response.status).toBe(201)
  }
  expect(await (await fetch(url)).json()).toHaveLength(initial.length + 4)
})

test.for([
  { cause: 'нет таблицы', sql: 'DROP TABLE meeting_types', status: 500, code: 'internal_error' },
  { cause: 'занят писатель', sql: 'BEGIN IMMEDIATE', status: 503, code: 'service_unavailable' },
])('ошибка создания в SQLite ($cause) возвращает $status $code', { timeout: 15000 }, async ({ sql, status, code }, { onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const db = new DatabaseSync(server.dbPath)
  try {
    db.exec(sql)
    const response = await fetch(`${server.address}/api/meeting-types`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Кофе', description: 'Обсуждение', durationMinutes: 30 }),
    })
    expect(response.status).toBe(status)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(await response.json()).toEqual({ code })
  } finally { db.close() }
})
