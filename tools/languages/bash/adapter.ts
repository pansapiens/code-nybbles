/**
 * Bash adapter (plans/04 Phase 5): `bash -n` checks syntax, then `run` executes the script in a fresh
 * scratch directory with a clean environment. This isolates snippets from the developer's environment;
 * it is not a security sandbox. ponytail: no bubblewrap/container; add one if third-party content is accepted.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { RUN_TIMEOUT_MS, type Case, type LanguageAdapter, type Outcome, type PrepareOptions } from '../../content-build/adapter.ts'

const exec = promisify(execFile)
const DIR = new URL('./', import.meta.url).pathname
/** What `pwd` and `$HOME` print, whatever the scratch directory is really called. */
export const HOME = '/home/learner'

/** GNU coreutils first where Homebrew installs them, so macOS output matches Linux (CI is the reference). */
const PATH = [...['/opt/homebrew/opt/coreutils/libexec/gnubin', '/usr/local/opt/coreutils/libexec/gnubin'].filter(existsSync), '/usr/bin', '/bin'].join(':')

let version: string | undefined

const prepare = (source: string, { hidden }: PrepareOptions) => (hidden?.before ?? '') + source + (hidden?.after ?? '')

/** Run `bash args` in `tmp/home`; scratch paths in the output are replaced so it is the same on every machine. */
async function bash(tmp: string, args: string[], stdin = '') {
  const clean = (s = '') => s.replaceAll(`${tmp}/home`, HOME).replaceAll(`${tmp}/main.sh`, 'main.sh').replaceAll(tmp, '/home')
  const home = join(tmp, 'home')
  // The scratch root stands in for /home, so `cd ..; pwd` prints /home.
  // Its own process group (spawn, since execFile drops `detached`): when bash exits or times out, background
  // jobs it left running die with it, as they would when a terminal closes, instead of holding stdout open.
  const child = spawn('bash', args, { cwd: home, detached: true, env: { PATH, HOME: home, LC_ALL: 'C.UTF-8' } })
  const killGroup = () => {
    try {
      process.kill(-child.pid!, 'SIGKILL')
    } catch {} // ESRCH: nothing left
  }
  let timedOut = false
  const timer = setTimeout(() => ((timedOut = true), killGroup()), RUN_TIMEOUT_MS)
  child.on('exit', killGroup)
  let stdout = ''
  let stderr = ''
  child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d))
  child.stderr.setEncoding('utf8').on('data', (d: string) => (stderr += d))
  child.stdin.on('error', () => {}) // EPIPE when the script exits without reading
  child.stdin.end(stdin)
  try {
    const exitCode = await new Promise<number>((resolve, reject) => {
      child.on('error', reject) // ENOENT: bash itself is missing
      child.on('close', (code) => resolve(code ?? 1))
    })
    return { stdout: clean(stdout), stderr: clean(stderr), exitCode, timedOut }
  } finally {
    clearTimeout(timer)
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
  lineComment: '#',
  /** `main.sh: line 3: syntax error near unexpected token` */
  errorLine: (output) => {
    const m = /main\.sh: line (\d+):/.exec(output)
    return m ? Number(m[1]) : undefined
  },
  toolFailureHint: (o) => (o.compilerOutput.includes('ENOENT') ? 'bash is not installed or not on PATH' : undefined),
}

export default bashAdapter
