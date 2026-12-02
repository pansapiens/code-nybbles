/**
 * content-build: topics/<id>/*.yaml -> zod validation -> cross-checks -> language adapter -> JSON bundles
 * (plans/03 §4, plans/04 §3.1). Usage: node build.ts [--topic ID]... [--content DIR] [--out DIR] [--no-verify] [--strict]
 * With `--topic` (default: the flavour's topics), each topic is built from topics/<id>/ into <out>/<id>/, and <out>/topics.json
 * lists them. With `--content`, that one directory is built straight into <out> (tests, fixtures).
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import MarkdownIt from 'markdown-it'
import { parse as parseYaml } from 'yaml'
import type { z } from 'zod'
import {
  Build,
  CodeRead,
  Concepts,
  Course,
  Level,
  Section,
  Topic,
  Unit,
  type CompiledExercise,
  type CompiledLevel,
  type CompiledPathNode,
  type CompiledSection,
  type CompiledUnit,
  type Attribution,
  type ContentManifest,
  type Exercise,
  type Option,
  type TopicEntry,
} from './schema.ts'
import { shownErrorLine, type Case, type CaseResult, type LanguageAdapter } from './adapter.ts'
import { verifyCases } from './verify.ts'
import bash from '../languages/bash/adapter.ts'
import rust from '../languages/rust/adapter.ts'

/** Language adapters by id, as named in a topic's `language.adapter` (plans/04 §5.2). */
export const ADAPTERS: Record<string, LanguageAdapter> = { bash, rust }

/** A topic's language: no adapter for non-code topics. */
export interface Lang {
  adapter?: LanguageAdapter
  options: Record<string, unknown>
}

export interface Issue {
  level: 'error' | 'warning'
  where: string
  message: string
}

const MAX_COLS = 40
const MAX_LINES = 15
const BLANK = /___(\d+)___/g

export class Issues {
  list: Issue[] = []
  error(where: string, message: string) {
    this.list.push({ level: 'error', where, message })
  }
  warn(where: string, message: string) {
    this.list.push({ level: 'warning', where, message })
  }
  get errors() {
    return this.list.filter((i) => i.level === 'error')
  }
}

function load<S extends z.ZodType>(schema: S, file: string, issues: Issues, root: string): z.output<S> | undefined {
  const where = relative(root, file)
  if (!existsSync(file)) return void issues.error(where, 'file not found')
  let raw: unknown
  try {
    raw = parseYaml(readFileSync(file, 'utf8'))
  } catch (e) {
    return void issues.error(where, `YAML: ${(e as Error).message}`)
  }
  const r = schema.safeParse(raw)
  if (r.success) return r.data
  for (const i of r.error.issues) issues.error(`${where}: ${i.path.join('.') || '(root)'}`, i.message)
}

// ---- Snippet extraction ----

interface Snippet {
  case: Case
  /** Absent for a Code Read's program. */
  exercise?: Exercise
  apply: (r: CaseResult) => void
  /**
   * A probe isn't held to the case's expectations; it returns a problem message, if any. `ref` is the
   * exercise's own case (its id without the `#...` suffix), to compare outcomes with.
   */
  probe?: (r: CaseResult, ref?: CaseResult) => string | undefined
}

/**
 * Would the learner see the same thing as for the right answer? Compares stderr and exit status as well as
 * stdout: in Bash a wrong line often fails quietly and the script carries on to print the expected output.
 */
const sameOutcome = (r: CaseResult, ref?: CaseResult) =>
  !r.problems.length &&
  (!ref || (r.outcome.stdout === ref.outcome.stdout && r.outcome.stderr === ref.outcome.stderr && r.outcome.exitCode === ref.outcome.exitCode))

/**
 * Wrong fill-tokens responses a learner can make, as blank key -> tile: each unused bank tile in each blank,
 * and each pair of answers swapped. Those the grader accepts (answer lists, anyOrder groups) are left out.
 * ponytail: not every combination (that grows as bank^blanks); /tmp/cn45tools/alts.py does the full search.
 */
export function wrongFills(ex: Extract<Exercise, { type: 'fill-tokens' }>): Record<string, string>[] {
  const right = Object.fromEntries(Object.entries(ex.blanks).map(([k, b]) => [k, b.answer[0]!]))
  const keys = Object.keys(right)
  const inUse = new Set(Object.values(right))
  const together = (a: string, b: string) => (ex.anyOrder ?? []).some((g) => g.includes(a) && g.includes(b))
  const out: Record<string, string>[] = []
  for (const k of keys)
    for (const t of ex.bank) if (!inUse.has(t) && !ex.blanks[k]!.answer.includes(t)) out.push({ ...right, [k]: t })
  for (const [i, a] of keys.entries())
    for (const b of keys.slice(i + 1))
      if (!together(a, b) && !(ex.blanks[a]!.answer.includes(right[b]!) && ex.blanks[b]!.answer.includes(right[a]!)))
        out.push({ ...right, [a]: right[b]!, [b]: right[a]! })
  return out
}

function snippetsFor(ex: CompiledExercise, gid: string, { adapter, options }: Lang): Snippet[] {
  const out: Snippet[] = []
  if (!adapter) return out // checkExercise reports verified code in a topic without a language
  const code = 'code' in ex ? ex.code : undefined
  if (code && code.verify !== 'none') {
    let source = code.source
    if (ex.type === 'fill-tokens') {
      source = source.replace(BLANK, (_, n: string) => ex.blanks[n]?.answer[0] ?? '')
      // A wrong response that still prints the expected output would be marked wrong for a working program.
      if (code.verify === 'run' && code.expectStdout !== undefined)
        for (const [i, fill] of wrongFills(ex).entries()) {
          const changed = Object.entries(fill).filter(([k, t]) => ex.blanks[k]!.answer[0] !== t)
          out.push({
            exercise: ex,
            case: {
              id: `${gid}#fill${i}`,
              source: adapter.prepare(code.source.replace(BLANK, (_, n: string) => fill[n] ?? ''), { wrap: code.wrap, hidden: code.hidden, mode: 'run' }),
              mode: 'run',
              options,
              stdin: code.stdin,
            },
            apply: () => {},
            probe: (r, ref) =>
              r.outcome.compiled && r.outcome.exitCode === 0 && r.outcome.stdout === code.expectStdout &&
              (!ref || r.outcome.stderr === ref.outcome.stderr)
                ? `also correct with ${changed.map(([k, t]) => `"${t}" in blank ${k}`).join(' and ')}; drop the tile or change the code`
                : undefined,
          })
        }
    }
    out.push({
      exercise: ex,
      case: {
        id: gid,
        source: adapter.prepare(source, { wrap: code.wrap, hidden: code.hidden, mode: code.verify }),
        mode: code.verify,
        options,
        expectStdout: code.expectStdout,
        expectStderr: code.expectStderr,
        expectExitCode: code.expectExitCode,
        expectErrors: code.expectErrors,
        expectErrorMessage: code.expectErrorMessage,
        expectPanic: code.expectPanic,
        denyWarnings: code.denyWarnings,
        stdin: code.stdin,
      },
      apply: (r) => {
        // A runtime error (Bash's `command not found`) shows the program's stderr instead.
        if (ex.type === 'decode-error' && ex.showCompilerOutput)
          ex.verified = { compilerOutput: code.verify === 'run' ? (r.outcome.stderr ?? '') : r.outcome.compilerOutput }
        if (code.verify === 'run') ex.verified = { ...ex.verified, stdout: r.outcome.stdout }
      },
    })
  }
  if (ex.type === 'parsons' && ex.verify && ex.verify.mode !== 'none') {
    const v = ex.verify
    const byId = new Map([...ex.lines, ...(ex.distractors ?? [])].map((l) => [l.id, l.text]))
    const text = (order: string[]) => order.map((id) => byId.get(id) ?? '').join('\n') + '\n'
    const orders = [ex.answer, ...(ex.alternatives ?? [])]
    const solutions = new Set(orders.map(text))
    const parsonsCase = (id: string, solution: string): Case => ({
      id,
      source: v.harness.replace('{{solution}}', solution),
      mode: v.mode as Case['mode'],
      options,
      expectStdout: v.expectStdout,
      expectStderr: v.expectStderr,
      expectExitCode: v.expectExitCode,
      expectErrors: v.expectErrors,
      expectErrorMessage: v.expectErrorMessage,
      expectPanic: v.expectPanic,
      denyWarnings: v.denyWarnings,
      stdin: v.stdin,
    })
    for (const [i, order] of orders.entries()) {
      out.push({
        exercise: ex,
        case: parsonsCase(i ? `${gid}#alt${i}` : gid, text(order)),
        apply: () => {},
      })
    }
    // A distractor swapped in for one answer line must not also pass. Catches a line that
    // still compiles, such as a final `println!` with the semicolon left off.
    let n = 0
    for (const d of ex.distractors ?? []) {
      for (const [i, id] of ex.answer.entries()) {
        if (byId.get(id) === d.text) continue
        const solution = ex.answer.map((lineId, j) => (j === i ? d.text : (byId.get(lineId) ?? ''))).join('\n') + '\n'
        if (solutions.has(solution)) continue
        const replaced = byId.get(id) ?? id
        out.push({
          exercise: ex,
          case: parsonsCase(`${gid}#dist${n++}`, solution),
          apply: () => {},
          probe: (r, ref) =>
            sameOutcome(r, ref) ? `distractor ${JSON.stringify(d.text)} also passes in place of ${JSON.stringify(replaced)}` : undefined,
        })
      }
    }
    // Neighbouring lines swapped must not also pass, or a learner is marked wrong for a working program
    // (reordered pipeline stages often still work). Lines at different indents are skipped, since the
    // indent shows the nesting, and so are comments and block edges. ponytail: adjacent swaps only, not every ordering.
    const indent = (l = '') => /^\s*/.exec(l)![0]
    const comment = (l = '') => !!adapter.lineComment && l.trimStart().startsWith(adapter.lineComment)
    for (let i = 0; i + 1 < ex.answer.length; i++) {
      const order = [...ex.answer]
      ;[order[i], order[i + 1]] = [order[i + 1]!, order[i]!]
      const [a, b] = [byId.get(order[i + 1]!), byId.get(order[i]!)]
      const block = (l = '') => /\{\s*$/.test(l) || l.trimStart().startsWith('}') // `fn main() {`, `}`
      if (solutions.has(text(order)) || indent(a) !== indent(b) || comment(a) || comment(b) || block(a) || block(b)) continue
      out.push({
        exercise: ex,
        case: parsonsCase(`${gid}#swap${i}`, text(order)),
        apply: () => {},
        probe: (r, ref) =>
          sameOutcome(r, ref)
            ? `swapping ${JSON.stringify(a)} and ${JSON.stringify(b)} also passes; add that order to alternatives`
            : undefined,
      })
    }
  }
  return out
}

/**
 * Guidebook code blocks in the topic's language (plans/03 §4.3), with mdBook-style attributes: `ignore` skips,
 * `compile_fail` (optionally with an error code) must fail, `should_panic` must panic, `no_run` compiles only,
 * `exit=N` must end with exit status N.
 */
export function guidebookCases(markdown: string, id: string, { adapter, options }: Lang): Case[] {
  if (!adapter) return []
  const code = adapter.errorCode && new RegExp(`^${adapter.errorCode.source}$`)
  return md
    .parse(markdown, {})
    .filter((t) => t.type === 'fence' && t.info.trim().split(/[\s,]+/)[0] === adapter.id)
    .flatMap((t, i) => {
      const attrs = t.info.trim().split(/[\s,]+/).slice(1)
      if (attrs.includes('ignore')) return []
      const failing = attrs.includes('compile_fail')
      // `exit=1`: the block ends with a failing command on purpose (Bash `grep` with no match).
      const exit = attrs.find((a) => /^exit=\d+$/.test(a))
      return [
        {
          id: `${id}#${i + 1}`,
          source: adapter.prepare(t.content, { wrap: 'auto' }),
          mode: failing ? 'compile-fail' : attrs.includes('no_run') ? 'compile' : 'run',
          options,
          expectErrors: failing && code ? attrs.filter((a) => code.test(a)) : undefined,
          expectPanic: attrs.includes('should_panic') || undefined,
          expectExitCode: exit ? Number(exit.slice(5)) : undefined,
        } satisfies Case,
      ]
    })
}

/** A Code Read becomes a one-lesson level with the program and a per-exercise reveal count. */
function codeReadLevel(
  cr: CodeRead | undefined,
  where: string,
  { adapter, options }: Lang,
  issues: Issues,
  snippets: { s: Snippet; where: string }[],
): CompiledLevel | undefined {
  if (!cr) return
  if (!adapter) return void issues.error(where, 'a Code Read needs a topic with a language adapter')
  const { chunks, program, ...rest } = cr
  const total = program.source.replace(/\n$/, '').split('\n').length
  const revealed = chunks.reduce((n, c) => n + c.lines, 0)
  if (revealed !== total) issues.error(where, `chunks reveal ${revealed} lines but the program has ${total}`)
  if (total > 25) issues.warn(where, `program has ${total} lines (Code Reads allow 25)`)
  const wide = wideLines(program.source)
  if (wide) issues.warn(where, `${wide} program line(s) wider than ${MAX_COLS} columns`)
  const level: CompiledLevel = { ...rest, program, reveals: [], lessons: [{ id: 'read', exercises: [] }] }
  let shown = 0
  for (const c of chunks) {
    shown += c.lines
    for (const ex of c.exercises) {
      level.lessons[0]!.exercises.push(ex)
      level.reveals!.push(shown)
    }
  }
  if (program.verify !== 'none')
    snippets.push({
      where: `${where}: program`,
      s: {
        case: {
          id: `${cr.id}/program`,
          source: adapter.prepare(program.source, { wrap: program.wrap, hidden: program.hidden, mode: program.verify }),
          mode: program.verify,
          options,
          expectStdout: program.expectStdout,
          expectErrors: program.expectErrors,
          expectErrorMessage: program.expectErrorMessage,
          expectPanic: program.expectPanic,
          denyWarnings: program.denyWarnings,
        },
        apply: (r) => {
          if (program.verify === 'run') level.program = { ...program, verified: { stdout: r.outcome.stdout } }
        },
      },
    })
  return level
}

const norm = (s: string) => s.replace(/\s+$/, '')
const wideLines = (code: string) => code.split('\n').filter((l) => l.length > MAX_COLS).length

const fence = (lang: string, text: string) => `\`\`\`${lang}\n${text.replace(/\n?$/, '\n')}\`\`\``

/**
 * A Build becomes a level with one lesson per step, each framed by generated concept cards: the goal and the
 * previous file, then the new file and its verified output (filled in by `apply` once the file has run).
 */
function buildLevel(
  b: Build | undefined,
  where: string,
  { adapter, options }: Lang,
  issues: Issues,
  snippets: { s: Snippet; where: string }[],
): CompiledLevel | undefined {
  if (!b) return
  if (!adapter) return void issues.error(where, 'a Build needs a topic with a language adapter')
  const { steps, ...rest } = b
  const ids = steps.map((s) => s.id)
  if (new Set(ids).size !== ids.length) issues.error(where, 'duplicate step ids')
  const level: CompiledLevel = { ...rest, build: true, lessons: [] }
  for (const [i, step] of steps.entries()) {
    const at = `${where}: ${step.id}`
    const { file } = step
    if (file.verify !== 'run') issues.error(at, 'a step file must be `verify: run` so the end card can show its output')
    const total = file.source.replace(/\n$/, '').split('\n').length
    if (total > 80) issues.warn(at, `file has ${total} lines (Builds allow 80)`)
    const wide = wideLines(file.source)
    if (wide) issues.warn(at, `${wide} file line(s) wider than ${MAX_COLS} columns`)
    if (step.exercises.length < 3 || step.exercises.length > 8)
      issues.warn(at, `${step.exercises.length} exercises (expected 3-8)`)
    const prev = steps[i - 1]?.file.source
    const intro: Exercise = {
      type: 'concept',
      id: 'step-goal',
      title: step.title,
      markdown: step.goal.trim() + (prev ? `\n\nYour program so far:\n\n${fence(adapter.id, prev)}` : ''),
    }
    const shown = `Your program now:\n\n${fence(adapter.id, file.source)}`
    const outro: Extract<Exercise, { type: 'concept' }> = { type: 'concept', id: 'step-result', markdown: shown }
    level.lessons.push({ id: step.id, exercises: [intro, ...step.exercises, outro] })
    if (file.verify === 'run')
      snippets.push({
        where: `${at}: file`,
        s: {
          case: {
            id: `${b.id}/${step.id}/file`,
            source: adapter.prepare(file.source, { wrap: file.wrap, hidden: file.hidden, mode: file.verify }),
            mode: file.verify,
            options,
            expectStdout: file.expectStdout,
            expectErrors: file.expectErrors,
            expectErrorMessage: file.expectErrorMessage,
            expectPanic: file.expectPanic,
            denyWarnings: file.denyWarnings,
            stdin: file.stdin,
          },
          apply: (r) => {
            const out = r.outcome.stdout ?? ''
            outro.markdown =
              shown +
              (file.stdin ? `\n\nYou type:\n\n${fence('text', file.stdin)}` : '') +
              (out ? `\n\nIt prints:\n\n${fence('text', out)}` : '')
          },
        },
      })
  }
  return level
}

// ---- Cross-checks (plans/03 §4.1) ----

/** Code shown outside `code`: parsons lines and option code. Measured like `code` lines. */
function checkWidths(ex: Exercise, where: string, issues: Issues) {
  const parts: string[] = []
  if (ex.type === 'parsons') parts.push(...[...ex.lines, ...(ex.distractors ?? [])].map((l) => l.text))
  if ('options' in ex && ex.options) parts.push(...ex.options.flatMap((o) => (o.code ? [o.code] : [])))
  if (ex.type === 'compiles' && ex.followUp) parts.push(...ex.followUp.options.flatMap((o) => (o.code ? [o.code] : [])))
  const wide = parts.reduce((n, c) => n + wideLines(c), 0)
  if (wide) issues.warn(where, `${wide} line(s) in ${ex.type === 'parsons' ? 'parsons lines' : 'option code'} wider than ${MAX_COLS} columns`)
}

function checkOptions(where: string, options: Option[], answer: string, issues: Issues) {
  const ids = options.map((o) => o.id)
  if (new Set(ids).size !== ids.length) issues.error(where, 'duplicate option ids')
  const labels = options.map((o) => o.text ?? o.code)
  if (new Set(labels).size !== labels.length) issues.error(where, 'duplicate option text')
  if (!ids.includes(answer)) issues.error(where, `answer "${answer}" is not an option id`)
}

/**
 * Questions that hinge on knowing what an error code means. Codes may be shown (they're lookup keys for
 * `rustc --explain`), and "E0382: borrow of moved value" can be read, but a bare code can only be recalled: no bare
 * codes in pairs, tiles or true-false prompts, and no options that differ only by their code.
 * `errorCode` is the language adapter's code pattern (Rust: `E\d{4}`).
 */
export function roteCodes(ex: Exercise, errorCode: RegExp): string[] {
  const code = errorCode.source
  const has = (s: string) => new RegExp(`\\b${code}\\b(?!\\]?: \\S)`).test(s)
  const out: string[] = []
  if (ex.type === 'match-pairs' && ex.pairs.flat().some(has)) out.push('match-pairs names an error code')
  if (('bank' in ex && ex.bank?.some(has)) || ('tiles' in ex && ex.tiles?.some(has))) out.push('a tile is an error code')
  if (ex.type === 'true-false' && has(ex.prompt)) out.push('true-false prompt names an error code')
  for (const opts of ['options' in ex ? ex.options : undefined, ex.type === 'compiles' ? ex.followUp?.options : undefined]) {
    const texts = (opts ?? []).flatMap((o) => (o.text ? [o.text] : []))
    if (texts.some(has) && new Set(texts.map((t) => t.replace(new RegExp(`\\b${code}\\b`, 'g'), '').trim())).size < texts.length)
      out.push('options differ only by error code')
  }
  return out
}

const words = (s: string) => s.trim().split(/\s+/).join(' ')

/** Can distinct tiles, joined by spaces, spell the answer? Mirrors the app's predict-output tiles grader. */
export function assemblable(tiles: string[], answer: string): boolean {
  const go = (rest: string, used: Set<number>): boolean =>
    rest === '' ||
    tiles.some((t, i) => {
      const w = words(t)
      if (used.has(i) || !w || !(rest === w || rest.startsWith(`${w} `))) return false
      return go(rest.slice(w.length).trimStart(), new Set(used).add(i))
    })
  return go(words(answer), new Set())
}

/** Exercise types that only make sense with a language that compiles and reports errors (plans/04 §5.3). */
const NEEDS_LANGUAGE = new Set<Exercise['type']>(['compiles', 'spot-bug', 'decode-error', 'predict-output'])

function checkExercise(ex: Exercise, where: string, concepts: Set<string>, { adapter }: Lang, issues: Issues) {
  if (NEEDS_LANGUAGE.has(ex.type) && !adapter) issues.error(where, `${ex.type} needs a topic with a language adapter`)
  for (const c of ('concepts' in ex ? ex.concepts : undefined) ?? [])
    if (!concepts.has(c)) issues.error(where, `unknown concept "${c}" (add it to concepts.yaml)`)

  if (ex.type === 'concept') {
    // Prose only: tables and fenced code don't count (plans/03 §5: no wall of text, <= 60 words).
    const prose = ex.markdown.replace(/```[\s\S]*?```/g, '').replace(/^\|.*$/gm, '')
    const words = prose.split(/\s+/).filter(Boolean).length
    if (words > 60) issues.warn(where, `concept card has ${words} words (aim for at most 60)`)
  }

  if (adapter?.errorCode)
    for (const r of roteCodes(ex, adapter.errorCode)) issues.warn(where, `${r}; test the message or the problem, not the code`)

  const code = 'code' in ex ? ex.code : undefined
  const verifications = [
    ...(code ? [{ ...code, at: where }] : []),
    ...(ex.type === 'parsons' && ex.verify ? [{ ...ex.verify, verify: ex.verify.mode, at: `${where}.verify` }] : []),
  ]
  for (const v of verifications) {
    if (v.verify === 'none') continue
    if (!adapter) issues.error(v.at, `\`verify: ${v.verify}\` needs a topic with a language adapter`)
    else if (!adapter.modes.includes(v.verify)) issues.error(v.at, `${adapter.id} has no \`verify: ${v.verify}\``)
    const bad = (v.expectErrors ?? []).filter((e) => !adapter?.errorCode || !new RegExp(`^${adapter.errorCode.source}$`).test(e))
    if (bad.length) issues.error(v.at, `${bad.join(', ')} ${adapter?.errorCode ? `isn't an error code like ${adapter.errorCode.source}` : `can't be checked: ${adapter?.id ?? 'this topic'} has no error codes`}`)
  }
  if (code && adapter && code.lang !== adapter.id) issues.error(where, `code is \`${code.lang}:\` but this topic's language is ${adapter.id}`)
  // Registered error codes are concepts, so review can track them.
  for (const e of code?.expectErrors ?? [])
    if (concepts.has(`err.${e}`) && !('concepts' in ex && ex.concepts?.includes(`err.${e}`)))
      issues.warn(where, `expects ${e}; add err.${e} to concepts`)
  if (code) {
    // Fill-tokens lines are measured with the answers in place of the `___N___` markers.
    const shown = ex.type === 'fill-tokens' ? code.source.replace(BLANK, (_, n: string) => ex.blanks[n]?.answer[0] ?? '') : code.source
    const lines = shown.replace(/\n$/, '').split('\n')
    if (lines.length > MAX_LINES) issues.warn(where, `${lines.length} code lines (> ${MAX_LINES})`)
    const lint = adapter?.lint?.(shown, { wrap: code.wrap, mode: code.verify })
    if (lint) issues.warn(where, lint)
    const wide = lines.filter((l) => l.length > MAX_COLS).length
    if (wide) issues.warn(where, `${wide} code line(s) wider than ${MAX_COLS} columns`)
  }
  checkWidths(ex, where, issues)

  switch (ex.type) {
    case 'mcq':
    case 'decode-error':
      checkOptions(where, ex.options, ex.answer, issues)
      if (ex.type === 'decode-error' && ex.code.verify !== 'compile-fail' && !(ex.code.verify === 'run' && (ex.code.expectStderr || ex.code.expectExitCode)))
        issues.error(where, 'decode-error code must be `verify: compile-fail`, or `verify: run` with `expectStderr` or `expectExitCode`')
      // The compiler output quotes line numbers of the verified source; they must match the shown code.
      // A runtime error may have no line number at all (`cat: x: No such file`): checked against the real stderr instead.
      if (ex.type === 'decode-error' && ex.code.verify === 'compile-fail' && (ex.code.hidden?.before || (adapter && adapter.prepare(ex.code.source, { wrap: ex.code.wrap }) !== ex.code.source)))
        issues.warn(where, 'decode-error code is wrapped or has hidden.before, so error line numbers won\'t match')
      break
    case 'predict-output':
      if (ex.code.verify !== 'run') issues.error(where, 'predict-output code must be `verify: run`')
      if (ex.options) checkOptions(where, ex.options, ex.answer, issues)
      if (ex.tiles && !assemblable(ex.tiles, ex.answer))
        issues.error(where, 'the answer can\'t be built from the tiles (each used once, joined by spaces)')
      break
    case 'compiles': {
      const fails = ex.code.verify === 'compile-fail'
      if (ex.code.verify === 'none') issues.error(where, 'compiles exercises must be verified')
      else if (ex.answer === fails) issues.error(where, `answer: ${ex.answer} contradicts verify: ${ex.code.verify}`)
      if (ex.followUp) checkOptions(`${where}.followUp`, ex.followUp.options, ex.followUp.answer, issues)
      break
    }
    case 'fill-tokens': {
      const markers = [...ex.code.source.matchAll(BLANK)].map((m) => m[1]!)
      const keys = Object.keys(ex.blanks)
      for (const m of markers) if (!keys.includes(m)) issues.error(where, `blank ___${m}___ has no entry in blanks`)
      for (const k of keys) if (!markers.includes(k)) issues.error(where, `blanks.${k} has no ___${k}___ marker`)
      const answers = new Set(Object.values(ex.blanks).flatMap((b) => b.answer))
      for (const [k, b] of Object.entries(ex.blanks))
        if (!ex.bank.includes(b.answer[0]!)) issues.error(where, `blanks.${k} answer "${b.answer[0]}" is not in the bank`)
      if (new Set(ex.bank.filter((t) => !answers.has(t))).size < 2) issues.error(where, 'bank needs at least 2 distractors')
      // Each bank tile can be placed once, so a tile two blanks need must be in the bank twice.
      const need = Map.groupBy(Object.values(ex.blanks), (b) => b.answer[0]!)
      for (const [t, bs] of need) {
        const have = ex.bank.filter((b) => b === t).length
        if (have && have < bs.length) issues.error(where, `${bs.length} blanks need "${t}" but the bank has it ${have} time(s)`)
      }
      if (ex.bank.some((t, i) => ex.bank.indexOf(t) !== i && !need.has(t))) issues.error(where, 'duplicate distractor tiles in bank')
      break
    }
    case 'parsons': {
      const ids = ex.lines.map((l) => l.id)
      const all = [...ids, ...(ex.distractors ?? []).map((l) => l.id)]
      if (new Set(all).size !== all.length) issues.error(where, 'duplicate line ids')
      for (const order of [ex.answer, ...(ex.alternatives ?? [])]) {
        if (order.length !== ids.length || !ids.every((id) => order.includes(id)))
          issues.error(where, `order [${order.join(', ')}] must use every line exactly once (no distractors)`)
      }
      break
    }
    case 'spot-bug': {
      if (!adapter) issues.error(where, 'spot-bug needs a topic with a language adapter')
      const n = ex.code.source.replace(/\n$/, '').split('\n').length
      if (ex.answer > n) issues.error(where, `answer line ${ex.answer} > ${n} lines`)
      if (ex.compilerLine !== undefined && ex.compilerLine > n)
        issues.error(where, `compilerLine ${ex.compilerLine} > ${n} lines`)
      break
    }
    case 'match-pairs': {
      const left = ex.pairs.map((p) => p[0])
      const right = ex.pairs.map((p) => p[1])
      if (new Set(left).size !== left.length || new Set(right).size !== right.length)
        issues.error(where, 'duplicate tiles in pairs')
      break
    }
  }
}

/** After verification: answers that depend on real program output or the compiler's caret. */
function checkAgainstOutcome(ex: Exercise, r: CaseResult, where: string, adapter: LanguageAdapter, issues: Issues) {
  if (ex.type === 'predict-output' && r.outcome.stdout !== undefined) {
    const actual = norm(r.outcome.stdout)
    const expected = ex.options ? (ex.options.find((o) => o.id === ex.answer)?.text ?? '') : ex.answer
    if (norm(expected) !== actual)
      issues.error(where, `answer ${JSON.stringify(expected)} differs from the real output ${JSON.stringify(actual)}`)
  }
  if (ex.type === 'decode-error' && ex.code.verify === 'run' && ex.code.hidden?.before && adapter.errorLine?.(r.outcome.stderr ?? '') !== undefined)
    issues.warn(where, "decode-error code has hidden.before and its error output names a line, so the line number won't match")
  if (ex.type !== 'spot-bug' || (ex.code.verify !== 'compile-fail' && ex.code.verify !== 'run')) return
  // A runtime error names its line too (Bash: `main.sh: line 3: ...`); Rust panics don't match errorLine.
  const compiled = adapter.errorLine?.(ex.code.verify === 'run' ? (r.outcome.stderr ?? '') : r.outcome.compilerOutput)
  if (compiled === undefined) return
  const shown = shownErrorLine(adapter, compiled, ex.code.source, { wrap: ex.code.wrap, hidden: ex.code.hidden, mode: ex.code.verify })
  const claimed = ex.compilerLine ?? ex.answer
  if (shown === claimed) return
  issues.error(
    where,
    ex.compilerLine === undefined
      ? `answer line ${ex.answer} but the error points at line ${shown}; set compilerLine: ${shown} if the bug is on another line`
      : `compilerLine ${ex.compilerLine} but the error points at line ${shown}`,
  )
}

// ---- Markdown (rendered at build time; the app inserts the HTML as-is) ----

const md = new MarkdownIt({ html: false })
const inline = (s: string) => md.renderInline(s)
const block = (s: string) => md.render(s)

/** Markdown fields become HTML in place. Code, predict-output option text and match tiles stay plain. */
export function renderMarkdown(ex: CompiledExercise) {
  if ('diagram' in ex && ex.diagram?.caption) ex.diagram.caption = inline(ex.diagram.caption)
  if (ex.type === 'concept') {
    ex.markdown = block(ex.markdown)
    return
  }
  if (ex.prompt !== undefined) ex.prompt = inline(ex.prompt) // compiles prompts are filled in by then
  if (ex.explanation) ex.explanation = block(ex.explanation)
  if (ex.hint) ex.hint = inline(ex.hint)
  const opts = (options: Option[], textIsMarkdown: boolean) => {
    for (const o of options) {
      if (o.why) o.why = inline(o.why)
      if (o.text !== undefined && textIsMarkdown) o.text = inline(o.text)
    }
  }
  if ('options' in ex && ex.options) opts(ex.options, ex.type !== 'predict-output')
  if (ex.type === 'compiles' && ex.followUp) {
    ex.followUp.prompt = inline(ex.followUp.prompt)
    opts(ex.followUp.options, true)
  }
}

// ---- Attributions (plans/01 §13.3) ----

export function attributionsOf(sections: CompiledSection[]): Attribution[] {
  const byUrl = new Map<string, Attribution>()
  for (const s of sections)
    for (const u of s.units)
      for (const src of u.sources) {
        const a = byUrl.get(src.url) ?? { ...src, units: [] }
        a.units.push(u.title)
        byUrl.set(src.url, a)
      }
  return [...byUrl.values()]
}

export function attributionsMarkdown(list: Attribution[]): string {
  const rows = list.map(
    (a) =>
      `- [${a.name}](${a.url}), ${a.licence}${a.adapted ? `, adapted${a.changes ? ` (${a.changes})` : ''}` : ''}. ` +
      `Used in: ${a.units.join(', ')}.`,
  )
  return [
    '# Attributions',
    '',
    'Generated by `pnpm content:build` from the `sources:` in each `unit.yaml`. Do not edit by hand.',
    '',
    'Course text is CC BY-SA 4.0 and code is MIT OR Apache-2.0 (see `LICENSE`). The units below',
    'draw on these sources, under the licences shown:',
    '',
    ...rows,
    '',
  ].join('\n')
}

// ---- Build ----

export interface BuildOptions {
  contentDir: string
  outDir?: string
  verify?: boolean
  strict?: boolean
  /** Write bundles even when there are errors, leaving out units that have any. */
  partial?: boolean
}

export interface BuildResult {
  issues: Issues
  manifest?: ContentManifest
  sections: CompiledSection[]
  stats: { exercises: number; snippets: number; compiled: number }
  /** Unit ids left out of the written bundles (`partial`). */
  skippedUnits?: string[]
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 12)

export async function buildContent(opts: BuildOptions): Promise<BuildResult> {
  const root = opts.contentDir
  const issues = new Issues()
  const stats = { exercises: 0, snippets: 0, compiled: 0 }
  const course = load(Course, join(root, 'course.yaml'), issues, root)
  // topic.yaml is optional: without it the topic has no language (plans/04 §4).
  const topic = existsSync(join(root, 'topic.yaml')) ? load(Topic, join(root, 'topic.yaml'), issues, root) : Topic.parse({})
  for (const l of topic?.licences ?? []) {
    const file = join(root, l.notice)
    if (existsSync(file)) l.notice = readFileSync(file, 'utf8')
    else issues.error('topic.yaml', `licence notice ${l.notice} not found`)
  }
  const lang: Lang = { adapter: undefined, options: topic?.language?.options ?? {} }
  if (topic?.language) {
    lang.adapter = ADAPTERS[topic.language.adapter]
    if (!lang.adapter)
      issues.error('topic.yaml', `unknown language adapter "${topic.language.adapter}" (known: ${Object.keys(ADAPTERS).join(', ')})`)
  }
  const conceptList = load(Concepts, join(root, 'concepts.yaml'), issues, root) ?? []
  const concepts = new Set(conceptList.map((c) => c.id))
  if (concepts.size !== conceptList.length) issues.error('concepts.yaml', 'duplicate concept ids')
  if (!course || !topic) return { issues, sections: [], stats }

  const sections: CompiledSection[] = []
  /** Unit id to its directory, so a later error can be traced back to the unit. */
  const unitDirs = new Map<string, string>()
  const levelIds = new Set<string>()
  /** Concepts introduced by a level's `concepts:` so far, in course order (taught-before-tested). */
  const taught = new Set<string>()
  const snippets: { s: Snippet; where: string }[] = []

  for (const sectionDir of course.sections) {
    const sdir = join(root, 'sections', sectionDir)
    const section = load(Section, join(sdir, 'section.yaml'), issues, root)
    if (!section) continue
    const units: CompiledUnit[] = []
    for (const unitDir of section.units) {
      const udir = join(sdir, unitDir)
      const unit = load(Unit, join(udir, 'unit.yaml'), issues, root)
      if (!unit) continue
      const uwhere = relative(root, join(udir, 'unit.yaml'))
      unitDirs.set(unit.id, relative(root, udir))
      if (!unit.id.startsWith(`${section.id}.`)) issues.error(uwhere, `unit id must start with "${section.id}."`)
      const levels: Record<string, CompiledLevel> = {}
      const path: CompiledPathNode[] = []
      let n = 0
      for (const entry of unit.path) {
        n++
        if (typeof entry === 'string') {
          path.push({ kind: entry, id: `${unit.id}.${entry}-${n}` })
          continue
        }
        const [kind, file] = Object.entries(entry)[0] as [keyof typeof entry, string]
        const lfile = join(udir, `${file}.yaml`)
        const lwhere = relative(root, lfile)
        const level =
          kind === 'code-read'
            ? codeReadLevel(load(CodeRead, lfile, issues, root), lwhere, lang, issues, snippets)
            : kind === 'build'
              ? buildLevel(load(Build, lfile, issues, root), lwhere, lang, issues, snippets)
              : (load(Level, lfile, issues, root) as CompiledLevel | undefined)
        if (!level) continue
        if (levelIds.has(level.id)) issues.error(lwhere, `duplicate level id "${level.id}"`)
        // The app finds a level's section bundle from the first segment of its id.
        if (!level.id.startsWith(`${unit.id}.`)) issues.error(lwhere, `level id must start with "${unit.id}."`)
        levelIds.add(level.id)
        levels[level.id] = level
        path.push({ kind, levelId: level.id })

        for (const c of [...level.concepts, ...level.reviewConcepts])
          if (!concepts.has(c)) issues.error(lwhere, `unknown concept "${c}"`)
        for (const c of level.reviewConcepts)
          if (!taught.has(c)) issues.warn(lwhere, `reviewConcepts: "${c}" isn't introduced by an earlier level`)
        for (const c of level.concepts) taught.add(c)
        // No minimum: a short pilot topic (Bash) has 1-2 lessons a level; full courses use 3-5.
        if (kind === 'level' && level.lessons.length > 5) issues.warn(lwhere, `${level.lessons.length} lessons (expected at most 5)`)
        const lessonIds = new Set<string>()
        for (const lesson of level.lessons) {
          if (lessonIds.has(lesson.id)) issues.error(lwhere, `duplicate lesson id "${lesson.id}"`)
          lessonIds.add(lesson.id)
          if (kind !== 'code-read' && kind !== 'build' && (lesson.exercises.length < 8 || lesson.exercises.length > 15))
            issues.warn(`${lwhere}: ${lesson.id}`, `${lesson.exercises.length} exercises (expected 8-15)`)
          const exIds = new Set<string>()
          for (const ex of lesson.exercises) {
            stats.exercises++
            const gid = `${level.id}/${lesson.id}/${ex.id}`
            const where = `${lwhere}: ${lesson.id}/${ex.id}`
            if (exIds.has(ex.id)) issues.error(where, 'duplicate exercise id in lesson')
            exIds.add(ex.id)
            if (ex.type === 'compiles') ex.prompt ??= topic?.strings.compilesPrompt ?? 'Does this compile?'
            checkExercise(ex, where, concepts, lang, issues)
            for (const c of ('concepts' in ex ? ex.concepts : undefined) ?? [])
              if (concepts.has(c) && !taught.has(c))
                issues.warn(where, `tests "${c}" before any level introduces it (add it to a level's concepts:)`)
            for (const s of snippetsFor(ex, gid, lang)) snippets.push({ s, where })
          }
        }
      }
      // A project unit (only a Build, e.g. Unit 2.4) has no checkpoint of its own.
      if (!path.some((p) => p.kind === 'checkpoint' || p.kind === 'build')) issues.warn(uwhere, 'unit has no checkpoint')
      let guidebook: string | undefined
      if (unit.guidebook) {
        const g = join(udir, unit.guidebook)
        if (existsSync(g)) {
          const text = readFileSync(g, 'utf8')
          guidebook = block(text)
          const gwhere = relative(root, g)
          for (const [i, c] of guidebookCases(text, `${unit.id}/guidebook`, lang).entries())
            snippets.push({ where: `${gwhere}: ${lang.adapter!.id} block ${i + 1}`, s: { case: c, apply: () => {} } })
        } else issues.error(uwhere, `guidebook ${unit.guidebook} not found`)
      }
      const { path: _path, guidebook: _g, ...rest } = unit
      units.push({ ...rest, guidebook, path, levels })
    }
    const { units: _units, ...srest } = section
    sections.push({ ...srest, units })
  }

  if (topic.courseComplete && !levelIds.has(topic.courseComplete.level))
    issues.error('topic.yaml', `courseComplete.level "${topic.courseComplete.level}" isn't a level`)

  stats.snippets = snippets.length
  const { adapter } = lang
  if (opts.verify !== false && snippets.length && adapter) {
    const { results, compiled } = await verifyCases(adapter, snippets.map((x) => x.s.case))
    stats.compiled = compiled
    const byId = new Map(results.map((r) => [r.id, r]))
    results.forEach((r, i) => {
      const { s, where } = snippets[i]!
      if (s.probe) {
        const p = s.probe(r, byId.get(r.id.split('#')[0]!))
        if (p) issues.error(where, p)
        return
      }
      const w = r.id.includes('#') ? `${where} (${r.id.split('#')[1]})` : where
      for (const p of r.problems) issues.error(w, `${adapter.id}: ${p}`)
      if (!r.problems.length) {
        s.apply(r)
        if (s.exercise) checkAgainstOutcome(s.exercise, r, w, adapter, issues)
      }
    })
  }

  if (opts.strict) for (const i of issues.list) i.level = 'error'
  const skippedUnits = unitsWithErrors(issues.errors, unitDirs)
  if (issues.errors.length && !opts.partial) return { issues, sections, stats }

  const written =
    opts.partial && skippedUnits.length
      ? sections
          .map((s) => ({ ...s, units: s.units.filter((u) => !skippedUnits.includes(u.id)) }))
          .filter((s) => s.units.length)
      : sections
  for (const s of written)
    for (const u of s.units)
      for (const l of Object.values(u.levels)) for (const lesson of l.lessons) lesson.exercises.forEach(renderMarkdown)
  const bundles = written.map((s) => ({ s, json: JSON.stringify(s) }))
  const manifest: ContentManifest = {
    contentVersion: hash(bundles.map((b) => b.json).join('') + JSON.stringify(conceptList)),
    course,
    topic,
    concepts: conceptList,
    attributions: attributionsOf(written),
    sections: bundles.map(({ s, json }) => ({ id: s.id, title: s.title, hash: hash(json), url: `section-${s.id}.json` })),
  }
  if (opts.outDir) {
    mkdirSync(opts.outDir, { recursive: true })
    for (const { s, json } of bundles) writeFileSync(join(opts.outDir, `section-${s.id}.json`), json)
    writeFileSync(join(opts.outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  }
  return { issues, manifest, sections, stats, skippedUnits: skippedUnits.length ? skippedUnits : undefined }
}

/** Units whose directory owns at least one error. An error on `unit.yaml` counts; one on `section.yaml` does not. */
function unitsWithErrors(errors: { where: string }[], unitDirs: Map<string, string>): string[] {
  return [...unitDirs]
    .filter(([, dir]) => errors.some((i) => i.where === dir || i.where.startsWith(`${dir}/`)))
    .map(([id]) => id)
}

// ---- CLI ----

/** Without `--topic`, build the topics of the flavour the app is built as (`FLAVOUR`, plans/04 §8.1). */
const flavourTopics = (repo: string) =>
  (parseYaml(readFileSync(join(repo, 'flavours', `${process.env.FLAVOUR ?? 'brain-nybbles'}.yaml`), 'utf8')) as { topics: string[] }).topics

if (import.meta.main) {
  const repo = new URL('../../', import.meta.url).pathname
  const { values } = parseArgs({
    options: {
      topic: { type: 'string', multiple: true },
      content: { type: 'string' },
      out: { type: 'string', default: join(repo, 'app/public/content') },
      'no-verify': { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      partial: { type: 'boolean', default: false },
    },
  })
  // Unverified bundles lack compiler output and stdout, so a --no-verify check never writes them.
  const write = !values['no-verify']
  const jobs = values.content
    ? [{ dir: values.content, out: values.out, own: false }]
    : (values.topic ?? flavourTopics(repo)).map((id) => ({ dir: join(repo, 'topics', id), out: join(values.out, id), own: true }))
  const topics: TopicEntry[] = []
  let failed = false
  for (const job of jobs) {
    const t0 = performance.now()
    const r = await buildContent({
      contentDir: job.dir,
      outDir: write ? job.out : undefined,
      verify: write,
      strict: values.strict,
      partial: values.partial,
    })
    const name = relative(repo, job.dir)
    for (const i of r.issues.list) console.log(`${i.level === 'error' ? 'ERROR' : 'warn '} ${name}/${i.where}: ${i.message}`)
    const { exercises, snippets, compiled } = r.stats
    console.log(
      `${name}: ${exercises} exercises, ${snippets} snippets (${compiled} compiled, ${snippets - compiled} cached) ` +
        `in ${((performance.now() - t0) / 1000).toFixed(1)}s; ` +
        `${r.issues.errors.length} errors, ${r.issues.list.length - r.issues.errors.length} warnings`,
    )
    if (r.skippedUnits?.length) console.log(`partial: wrote bundles without ${r.skippedUnits.join(', ')}`)
    if (r.issues.errors.length) failed = true
    if (!write || !r.manifest) continue
    topics.push({ id: r.manifest.course.id, title: r.manifest.course.title, colour: r.manifest.topic.colour })
    // Only real topics own an ATTRIBUTIONS.md; test builds of other dirs must not write one.
    if (job.own && !r.issues.errors.length) writeFileSync(join(job.dir, 'ATTRIBUTIONS.md'), attributionsMarkdown(r.manifest.attributions))
    console.log(`wrote ${job.out}${job.own ? ` and ${name}/ATTRIBUTIONS.md` : ''} (content ${r.manifest.contentVersion})`)
  }
  // `--partial` writes what passed, so topics.json lists every topic that produced bundles.
  if (write && !values.content && topics.length) writeFileSync(join(values.out, 'topics.json'), JSON.stringify(topics, null, 2))
  if (failed) process.exit(1)
}
