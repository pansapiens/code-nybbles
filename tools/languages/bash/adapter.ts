/**
 * Bash adapter (plans/04 Phase 5): `bash -n` checks syntax, then `run` executes the script in a fresh
 * scratch directory with a clean environment. This isolates snippets from the developer's environment;
 * it is not a security sandbox. ponytail: no bubblewrap/container; add one if third-party content is accepted.
 */
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { RUN_TIMEOUT_MS, type Case, type LanguageAdapter, type Outcome, type PrepareOptions } from '../../content-build/adapter.ts'

const exec = promisify(execFile)
const DIR = new URL('./', import.meta.url).pathname
/** What `pwd` and `$HOME` print, whatever the scratch directory is really called. */
export const HOME = '/home/learner'

let version: string | undefined

const prepare = (source: string, { hidden }: PrepareOptions) => (hidden?.before ?? '') + source + (hidden?.after ?? '')

/** Run `bash args` in `tmp/home`; scratch paths in the output are replaced so it is the same on every machine. */
async function bash(tmp: string, args: string[], stdin = '') {
  const clean = (s = '') => s.replaceAll(`${tmp}/home`, HOME).replaceAll(`${tmp}/main.sh`, 'main.sh').replaceAll(tmp, '/home')
  const home = join(tmp, 'home')
  // The scratch root stands in for /home, so `cd ..; pwd` prints /home.
  // ponytail: kills bash only on timeout, so a stray `sleep 999 &` still holding stdout keeps the case
  // waiting; content backgrounds short jobs and `wait`s for them.
  const run = exec('bash', args, {
    cwd: home,
    timeout: RUN_TIMEOUT_MS,
    env: { PATH: '/usr/bin:/bin', HOME: home, LC_ALL: 'C.UTF-8' },
  })
  run.child.stdin!.on('error', () => {}) // EPIPE when the script exits without reading
  run.child.stdin!.end(stdin)
  try {
    const r = await run
    return { stdout: clean(r.stdout), stderr: clean(r.stderr), exitCode: 0, timedOut: false }
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean }
    if (typeof err.code === 'string') throw e // ENOENT: bash itself is missing
    return { stdout: clean(err.stdout), stderr: clean(err.stderr), exitCode: err.code ?? 1, timedOut: !!err.killed }
  }
}

async function execute(c: Case, dir: string): Promise<Outcome> {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'main.sh'), c.source) // kept for debugging a failing case
  const tmp = mkdtempSync(join(tmpdir(), 'nybbles-bash-'))
  try {
    mkdirSync(join(tmp, 'home'))
    const script = join(tmp, 'main.sh')
    writeFileSync(script, c.source)
    const syntax = await bash(tmp, ['-n', script])
    const outcome: Outcome = { compiled: syntax.exitCode === 0, errorCodes: [], compilerOutput: syntax.stderr }
    if (!outcome.compiled || c.mode !== 'run') return outcome
    const r = await bash(tmp, [script], c.stdin)
    return { ...outcome, ...r, panicked: false }
  } catch (e) {
    return { compiled: false, errorCodes: [], compilerOutput: String(e), toolFailure: true }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

const bashAdapter: LanguageAdapter = {
  id: 'bash',
  dir: DIR,
  version: async () => (version ??= (await exec('bash', ['--version'])).stdout.split('\n')[0]!),
  prepare,
  execute,
  modes: ['run', 'compile', 'compile-fail'],
  /** `main.sh: line 3: syntax error near unexpected token` */
  errorLine: (output) => {
    const m = /main\.sh: line (\d+):/.exec(output)
    return m ? Number(m[1]) : undefined
  },
  toolFailureHint: (o) => (o.compilerOutput.includes('ENOENT') ? 'bash is not installed or not on PATH' : undefined),
}

export default bashAdapter
