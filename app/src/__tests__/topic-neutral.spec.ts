import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

/**
 * Files allowed to name a topic: language tables, runner kinds and the pre-topics migration (plans/04 Phase 3).
 * `LEGACY_COURSE` names the course every pre-topics event belongs to.
 */
const ALLOWED = ['components/highlight.ts', 'services/code-runner.ts', 'db/schema.ts']
const SRC = join(import.meta.dirname, '..')

it('app code names no topic: wording comes from topic.yaml', () => {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (f) => /\.(ts|vue)$/.test(f) && !f.includes('__tests__') && !ALLOWED.includes(f),
  )
  const hits = files.flatMap((f) =>
    readFileSync(join(SRC, f), 'utf8')
      .split('\n')
      .flatMap((line, i) => (/\b(rust|ferris|rustacean|rustc)\b/i.test(line) && !/LEGACY_COURSE = /.test(line) ? [`${relative(SRC, join(SRC, f))}:${i + 1}: ${line.trim()}`] : [])),
  )
  expect(hits).toEqual([])
})
