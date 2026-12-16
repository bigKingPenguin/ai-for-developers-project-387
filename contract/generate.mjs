import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { createClient } from '@hey-api/openapi-ts'
import { parseDocument } from 'yaml'

const root = fileURLToPath(new URL('../', import.meta.url))
const yaml = 'contract/openapi.yaml'
const sdk = 'frontend/src/api/generated'
const go = 'backend/internal/api/generated'
const outputs = [yaml, sdk, go]

async function generate(destination) {
  const spec = join(destination, yaml)
  execFileSync(join(root, 'contract/node_modules/.bin/tsp'), [
    'compile', '.', '--output-dir', dirname(spec),
  ], { cwd: join(root, 'contract'), stdio: 'inherit' })
  // TypeSpec emits Record<never> as `additionalProperties: { not: {} }`.
  // Use its equivalent boolean spelling so both Hey API and Go see a closed object.
  const document = parseDocument(await readFile(spec, 'utf8'))
  for (const [name, schema] of Object.entries(document.toJS().components.schemas)) {
    if (isDeepStrictEqual(schema.additionalProperties, { not: {} })) {
      document.setIn(['components', 'schemas', name, 'additionalProperties'], false)
    }
  }
  await writeFile(spec, document.toString({ lineWidth: 0 }))
  await createClient({
    input: spec,
    output: join(destination, sdk),
    logs: { file: false },
    plugins: ['@hey-api/typescript', '@hey-api/sdk', '@hey-api/client-fetch'],
  })
  await mkdir(join(destination, go), { recursive: true })
  execFileSync('go', ['tool', 'oapi-codegen', '-config', '../contract/oapi-codegen.yaml',
    '-o', join(destination, go, 'api.gen.go'), spec], { cwd: join(root, 'backend'), stdio: 'inherit' })
}

async function generatedEntries(base) {
  const entries = new Map()
  async function visit(directory, insideOutput) {
    for (const entry of await readdir(join(base, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name)
      const include = insideOutput || outputs.includes(path)
      if (!include && !outputs.some(output => output.startsWith(`${path}/`))) continue
      if (entry.isDirectory()) {
        if (include) entries.set(path, 'directory')
        await visit(path, include)
      } else {
        entries.set(path, entry.isFile() ? 'file' : 'unsupported')
      }
    }
  }
  await visit('', false)
  return entries
}

const [mode, destination] = process.argv.slice(2)
if (mode === 'emit' && destination) {
  await generate(resolve(destination))
} else if (['check', 'update'].includes(mode)) {
  const temp = await mkdtemp(join(tmpdir(), 'booking-contract-'))
  try {
    await generate(temp)
    if (mode === 'update') {
      for (const path of outputs) {
        await mkdir(dirname(join(root, path)), { recursive: true })
        await rm(join(root, path), { recursive: true, force: true })
        await cp(join(temp, path), join(root, path), { recursive: true })
      }
    } else {
      const expected = await generatedEntries(temp)
      const actual = await generatedEntries(root)
      for (const name of new Set([...expected.keys(), ...actual.keys()])) {
        const type = expected.get(name)
        const same = type === actual.get(name) && (type === 'directory' ||
          (type === 'file' && (await readFile(join(root, name))).equals(await readFile(join(temp, name)))))
        if (!same) {
          console.error(`Generated file differs: ${name}`)
          process.exitCode = 1
        }
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
} else {
  throw new Error('Expected check, update or emit <directory>')
}
