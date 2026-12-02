/**
 * Snippet verification (plans/03 §4.2, plans/04 §5.2): run every case through its language adapter.
 * Raw outcomes are cached by (tool version, language options, mode, source), so editing an expectation
 * never recompiles, and unchanged snippets are free. Cache and generated cases live in the adapter's dir.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { RUN_TIMEOUT_MS, type Case, type CaseResult, type LanguageAdapter, type Outcome } from './adapter.ts'

function check(adapter: LanguageAdapter, c: Case, o: Outcome): string[] {
  const p: string[] = []
  const firstError = () => o.compilerOutput.split('\n').slice(0, 12).join('\n')
  if (c.mode === 'compile-fail') {
    if (o.compiled) return ['expected a compile error, but it compiled']
    const missing = (c.expectErrors ?? []).filter((code) => !o.errorCodes.includes(code))
    if (missing.length)
      p.push(`expected errors ${missing.join(', ')}; got [${o.errorCodes.join(', ')}]\n${firstError()}`)
    if (c.expectErrorMessage && !o.compilerOutput.includes(c.expectErrorMessage))
      p.push(`compiler output lacks "${c.expectErrorMessage}":\n${firstError()}`)
    return p
  }
  const hint = o.toolFailure ? adapter.toolFailureHint?.(o) : undefined
  if (hint) return [hint]
  if (!o.compiled) return [`expected it to compile, but it failed:\n${firstError()}`]
  if (c.mode === 'compile') return p
  if (o.timedOut) return [`timed out after ${RUN_TIMEOUT_MS} ms`]
  if (c.expectPanic) {
    if (!o.panicked) p.push('expected a panic, but it did not panic')
    else if (typeof c.expectPanic === 'string' && !o.stderr!.includes(c.expectPanic))
      p.push(`panic message lacks "${c.expectPanic}":\n${o.stderr}`)
  } else if (c.expectExitCode !== undefined) {
    if (o.exitCode !== c.expectExitCode) p.push(`expected exit code ${c.expectExitCode}, got ${o.exitCode}:\n${o.stderr}`)
  } else if (o.exitCode !== 0) {
    p.push(`exited with code ${o.exitCode}:\n${o.stderr}`)
  }
  if (c.expectStdout !== undefined && o.stdout !== c.expectStdout)
    p.push(`stdout mismatch\n  expected: ${JSON.stringify(c.expectStdout)}\n  actual:   ${JSON.stringify(o.stdout)}`)
  if (c.expectStderr !== undefined && !(o.stderr ?? '').includes(c.expectStderr))
    p.push(`stderr lacks ${JSON.stringify(c.expectStderr)}:\n${o.stderr}`)
  return p
}

export async function verifyCases(adapter: LanguageAdapter, cases: Case[]): Promise<{ results: CaseResult[]; compiled: number }> {
  const version = await adapter.version()
  const cacheDir = join(adapter.dir, '.cache')
  const casesDir = join(adapter.dir, 'cases')
  mkdirSync(cacheDir, { recursive: true })
  let compiled = 0
  const results: CaseResult[] = new Array(cases.length)
  let next = 0
  // Identical snippets share a key and so a directory; compiling them at once races the linker.
  const inflight = new Map<string, Promise<Outcome>>()
  async function worker() {
    while (next < cases.length) {
      const i = next++
      const c = cases[i]!
      const key = createHash('sha256')
        .update(JSON.stringify([version, c.options, c.mode, c.denyWarnings ?? false, c.source, ...(c.stdin === undefined ? [] : [c.stdin])]))
        .digest('hex')
        .slice(0, 20)
      const cacheFile = join(cacheDir, `${key}.json`)
      let outcome: Outcome
      if (existsSync(cacheFile)) {
        outcome = JSON.parse(readFileSync(cacheFile, 'utf8')) as Outcome
      } else if (inflight.has(key)) {
        outcome = await inflight.get(key)!
      } else {
        const p = adapter.execute(c, join(casesDir, key))
        inflight.set(key, p)
        outcome = await p
        if (!outcome.toolFailure) writeFileSync(cacheFile, JSON.stringify(outcome))
        compiled++
      }
      results[i] = { id: c.id, problems: check(adapter, c, outcome), outcome }
    }
  }
  await Promise.all(Array.from({ length: Math.min(availableParallelism(), cases.length) }, worker))
  return { results, compiled }
}
