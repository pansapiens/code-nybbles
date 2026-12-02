/**
 * Rust adapter: compile/run every snippet with the pinned rustc (plans/03 §4.2, plans/04 §5.2).
 * rustc runs from this directory, so rustup picks up rust-toolchain.toml.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { RUN_TIMEOUT_MS, type Case, type LanguageAdapter, type Outcome, type PrepareOptions } from '../../content-build/adapter.ts'

const exec = promisify(execFile)
const DIR = new URL('./', import.meta.url).pathname
/** Override the linker when the `cc` on PATH can't link Rust std (e.g. a conda gcc with an old sysroot). */
const LINKER = process.env.RUST_VERIFY_LINKER
const HAS_MAIN = /\bfn\s+main\s*\(/

interface Diagnostic {
  $message_type?: string
  level: string
  code?: { code: string } | null
  rendered?: string
}

let version: string | undefined

function prepare(source: string, { wrap, hidden, mode }: PrepareOptions) {
  const wrapped = wrap === 'auto' && mode !== 'test' && !HAS_MAIN.test(source) ? `fn main() {\n${source}}\n` : source
  return (hidden?.before ?? '') + wrapped + (hidden?.after ?? '')
}

async function execute(c: Case, dir: string): Promise<Outcome> {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'main.rs'), c.source)
  const checkOnly = c.mode === 'compile' || c.mode === 'compile-fail'
  const args = [
    '--edition', String(c.options.edition ?? '2024'),
    '--crate-name', 'main',
    '--error-format=json',
    '--color', 'never',
    ...(c.denyWarnings ? ['-D', 'warnings'] : []),
    ...(LINKER ? ['-C', `linker=${LINKER}`] : []),
    ...(c.mode === 'test' ? ['--test'] : ['--crate-type', 'bin']),
    // MIR, not metadata: deny-by-default lints like unconditional_panic and arithmetic_overflow run on MIR.
    ...(checkOnly ? ['--emit=mir', '-o', 'main.mir'] : ['-o', 'main']),
    'main.rs',
  ]
  let stderr: string
  let compiled = true
  try {
    stderr = (await exec('rustc', args, { cwd: dir })).stderr
  } catch (e) {
    const err = e as { stderr?: string }
    stderr = err.stderr ?? String(e)
    compiled = false
  }
  const diags: Diagnostic[] = stderr
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as Diagnostic)
    .filter((d) => d.$message_type === 'diagnostic')
  const errors = diags.filter((d) => d.level === 'error')
  const outcome: Outcome = {
    compiled,
    errorCodes: [...new Set(errors.flatMap((d) => (d.code ? [d.code.code] : [])))],
    // Drop the toolchain's build-path prefix: `/rustc/<commit>/library/std/...` -> `library/std/...`
    compilerOutput: errors.map((d) => d.rendered ?? '').join('').replace(/\/rustc\/[0-9a-f]+\//g, ''),
  }
  if ((!compiled && !errors.length) || outcome.compilerOutput.includes('error: linking with'))
    Object.assign(outcome, { compilerOutput: stderr, toolFailure: true })
  if (!compiled || checkOnly) return outcome

  try {
    // NYBBLES_SEED fixes the hidden `rand` stand-in's secret (Unit 2.4), so expected output is stable.
    const run = exec('./main', [], { cwd: dir, timeout: RUN_TIMEOUT_MS, env: { ...process.env, NYBBLES_SEED: '1' } })
    // Always close stdin so a program that reads it sees EOF instead of waiting for the timeout.
    run.child.stdin!.on('error', () => {}) // EPIPE when the program exits without reading
    run.child.stdin!.end(c.stdin ?? '')
    const r = await run
    return { ...outcome, stdout: r.stdout, stderr: r.stderr, exitCode: 0, panicked: false }
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number; killed?: boolean }
    const panicked = /panicked at/.test(err.stderr ?? '')
    return { ...outcome, stdout: err.stdout, stderr: err.stderr, exitCode: err.code ?? 1, timedOut: !!err.killed, panicked }
  }
}

const rust: LanguageAdapter = {
  id: 'rust',
  dir: DIR,
  version: async () => (version ??= (await exec('rustc', ['--version'], { cwd: DIR })).stdout.trim()),
  prepare,
  execute,
  modes: ['run', 'compile', 'compile-fail', 'test'],
  errorCode: /E\d{4}/,
  lineComment: '//',
  /** 1-based line of the first span in rustc's rendered diagnostic (` --> main.rs:3:5`). */
  errorLine: (output) => {
    const m = /-->\s+\S+:(\d+):\d+/.exec(output)
    return m ? Number(m[1]) : undefined
  },
  // A top-level `fn` without `main` (say `fn Main`) gets wrapped in a second main, which changes the result.
  lint: (source, { wrap }) =>
    wrap === 'auto' && /^fn\s/m.test(source) && !HAS_MAIN.test(source)
      ? 'top-level `fn` without `main` under `wrap: auto`; set `wrap: none` if this is a whole program'
      : undefined,
  toolFailureHint: (o) =>
    o.compilerOutput.includes('linking with')
      ? 'rustc could not link. If the `cc` on PATH is unusual (conda/micromamba), set RUST_VERIFY_LINKER=/usr/bin/gcc'
      : undefined,
}

export default rust
