import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { seedCatalog } from './catalogFixture'
import { startServer } from './testServer'

test('новая база получает два демоформата один раз, даже если позже каталог очищен', async ({ onTestFinished }) => {
  const dir = await mkdtemp(join(tmpdir(), 'demo-catalog-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'calendar.sqlite')

  async function catalogAfterStart() {
    const server = await startServer(path)
    try {
      const response = await fetch(`${server.address}/api/meeting-types`)
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('application/json')
      return await response.json()
    } finally {
      await server.close()
    }
  }
  const initial = await catalogAfterStart()
  expect(initial).toHaveLength(2)
  expect(initial).toEqual(expect.arrayContaining([
    { id: expect.stringMatching(/.+/), title: 'Короткая встреча', description: 'Обсуждение небольших вопросов и уточнение деталей.', durationMinutes: 15 },
    { id: expect.stringMatching(/.+/), title: 'Консультация', description: 'Обсуждение вопросов, требующих более подробного рассмотрения.', durationMinutes: 30 },
  ]))
  expect(await catalogAfterStart()).toEqual(initial)
  const db = new DatabaseSync(path)
  try {
    expect(db.prepare('SELECT count(*) AS count FROM appointments').get()).toEqual({ count: 0 })
    db.exec('DELETE FROM meeting_types')
  } finally { db.close() }
  expect(await catalogAfterStart()).toEqual([])
})

test('кодирование дефиса не меняет каталог', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  seedCatalog(server.dbPath)
  const canonical = await fetch(`${server.address}/api/meeting-types`)
  expect(canonical.status).toBe(200)
  const expected = await canonical.json()
  expect(expected).toHaveLength(2)
  const encoded = await fetch(`${server.address}/api/meeting%2Dtypes`)
  expect(encoded.status).toBe(200)
  expect(encoded.headers.get('content-type')).toBe('application/json')
  expect(await encoded.json()).toEqual(expected)
})

test.for([
  { cause: 'нет таблицы', sql: 'DROP TABLE meeting_types', status: 500, code: 'internal_error' },
  { cause: 'база заблокирована', sql: 'BEGIN EXCLUSIVE', status: 503, code: 'service_unavailable' },
])('ошибка чтения SQLite ($cause): HTTP $status и JSON $code', { timeout: 15000 }, async ({ sql, status, code }, { onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const db = new DatabaseSync(server.dbPath)
  try {
    db.exec(sql)
    const response = await fetch(`${server.address}/api/meeting-types`)
    expect(response.status).toBe(status)
    expect(response.headers.get('content-type')).toBe('application/json')
    expect(await response.json()).toEqual({ code })
  } finally {
    db.close()
  }
})

test('после перезапуска каталог сохраняет все типы, порядок по времени и ID', async ({ onTestFinished }) => {
  const dir = await mkdtemp(join(tmpdir(), 'catalog-http-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const dbPath = join(dir, 'calendar.sqlite')
  const initial = await startServer(dbPath)
  try {
    seedCatalog(dbPath)
  } finally {
    await initial.close()
  }
  const db = new DatabaseSync(dbPath)
  try {
    db.exec(`INSERT INTO meeting_types
      (id, title, description, duration_minutes, title_key, description_key, created_at)
      VALUES ('b', 'Введение', 'Первая встреча', 15, 'введение', 'первая встреча', 20)`)
  } finally {
    db.close()
  }
  const server = await startServer(dbPath)
  onTestFinished(server.close)
  const response = await fetch(`${server.address}/api/meeting-types`)
  expect(response.status).toBe(200)
  expect(response.headers.get('content-type')).toBe('application/json')
  expect(await response.json()).toEqual([
    { id: 'b', title: 'Введение', description: 'Первая встреча', durationMinutes: 15 },
    { id: 'a', title: 'Консультация', description: 'Подготовка к собеседованию', durationMinutes: 60 },
    { id: 'z', title: 'Консультация', description: 'Разбор резюме', durationMinutes: 30 },
  ])
})
