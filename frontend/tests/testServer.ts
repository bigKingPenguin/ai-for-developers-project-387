import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

export async function startServer(calendarPath?: string) {
  const dir = calendarPath ? undefined : await mkdtemp(join(tmpdir(), 'booking-test-'))
  const dbPath = calendarPath ?? join(dir!, 'calendar.sqlite')
  const server = spawn('./build/server', ['-addr', '127.0.0.1:0'], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    env: { ...process.env, BOOKING_DB: dbPath },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const closed = once(server, 'close')
  const output = createInterface({ input: server.stdout })
  const close = async () => {
    output.close()
    server.kill()
    try {
      await closed
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true })
    }
  }
  try {
    const [line] = await Promise.race([
      once(output, 'line', { signal: AbortSignal.timeout(10000) }),
      closed.then(([code]) => { throw new Error(`Сервер завершился: ${code}`) }),
    ])
    const address = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1]
    if (!address) throw new Error(`Неожиданный адрес сервера: ${line}`)
    return { address, dbPath, close }
  } catch (error) {
    await close()
    throw error
  }
}
