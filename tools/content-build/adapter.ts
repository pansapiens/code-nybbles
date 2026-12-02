/**
 * Language adapters (plans/04 §5.2): everything content-build needs to know about one programming language.
 * Shared code in verify.ts owns the outcome cache, the worker pool and the expectation checks, so an
 * adapter is only the process call, output parsing and a few source transforms.
 */

export type CaseMode = 'run' | 'compile' | 'compile-fail' | 'test'

export interface Case {
  id: string // global snippet id, for messages
  source: string
  mode: CaseMode
  /** The topic's `language.options`, passed through to the adapter and part of the cache key. */
  options: Record<string, unknown>
  expectStdout?: string
  expectStderr?: string
  expectExitCode?: number
  expectErrors?: string[]
  expectErrorMessage?: string
  expectPanic?: boolean | string
  denyWarnings?: boolean
  stdin?: string
}

export interface Outcome {
  compiled: boolean
  errorCodes: string[]
  /** Rendered error diagnostics, as a learner would see them in a terminal. */
  compilerOutput: string
  stdout?: string
  stderr?: string
  exitCode?: number
  timedOut?: boolean
  /** The program stopped with a panic (or the language's equivalent), for `expectPanic`. */
  panicked?: boolean
  /** The tool itself failed (not installed, toolchain download failed). Never cached. */
  toolFailure?: boolean
}

export interface CaseResult {
  id: string
  problems: string[]
  outcome: Outcome
}

export interface PrepareOptions {
  wrap: 'auto' | 'none'
  hidden?: { before?: string; after?: string }
  mode?: string
}

export interface LanguageAdapter {
  /** Matches the authoring key (`rust:`) and the guidebook fence info string. */
  id: string
  /** The adapter's directory: tool pins live here, and the cache under `.cache/`. */
  dir: string
  /** Tool version, part of the cache key (`rustc 1.98.1 ...`). */
  version(): Promise<string>
  /** Turn a shown snippet into a runnable source (Rust: wrap in `fn main`; Bash: add `hidden`). */
  prepare(source: string, opts: PrepareOptions): string
  /** Compile and/or run one case in `dir`, returning the raw outcome. */
  execute(c: Case, dir: string): Promise<Outcome>
  /** Verify modes this language supports; content using others fails the build. */
  modes: CaseMode[]
  /** Pattern for `expectErrors` codes, or undefined if the language has none. */
  errorCode?: RegExp
  /** 1-based line the tool reports for the first error, for spot-bug checks. */
  errorLine?(output: string): number | undefined
  /** Starts a comment line (`//`, `#`); comment placement can't change a program's output. */
  lineComment?: string
  /** A language-specific warning about a shown snippet, if any. */
  lint?(source: string, opts: PrepareOptions): string | undefined
  /** Advice for a tool failure the author can fix locally (Rust: an unusual linker). */
  toolFailureHint?(o: Outcome): string | undefined
}

export const RUN_TIMEOUT_MS = 10_000

/** That error line, in the code the learner sees: drop `hidden.before` and anything `prepare` added above it. */
export function shownErrorLine(adapter: LanguageAdapter, line: number, source: string, opts: PrepareOptions): number {
  const full = adapter.prepare(source, { ...opts, hidden: opts.hidden?.before ? { before: opts.hidden.before } : undefined })
  const at = full.indexOf(source)
  const prefix = at > 0 ? full.slice(0, at) : ''
  return line - (prefix ? prefix.split('\n').length - 1 : 0)
}
