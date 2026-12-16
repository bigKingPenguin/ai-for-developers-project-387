import { expect, test } from 'vitest'
import { startServer } from './testServer'

test('запрос доступности неизвестного типа возвращает согласованный отказ', async ({ onTestFinished }) => {
  const server = await startServer()
  onTestFinished(server.close)
  const response = await fetch(`${server.address}/api/meeting-types/missing/availability`)
  expect(response.status).toBe(404)
  expect(response.headers.get('content-type')).toBe('application/json')
  expect(await response.json()).toEqual({ code: 'meeting_type_not_found' })
})
