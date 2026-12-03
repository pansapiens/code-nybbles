# Code topics and verification

A code topic names a language adapter in `topic.yaml`. The build then runs every snippet with the real tool
and fails if the result differs from what the content claims. Learners never see an output or error message
that was not produced by the tool.

## The `language:` block

```yaml
language:
  adapter: rust               # a directory in tools/languages/: rust or bash today
  options: { edition: '2024' }   # passed to the adapter; part of the verification cache key
  highlighter: rust           # optional; defaults to the adapter id (rules in app/src/components/highlight.ts)
  runner:                     # optional Playground; omit to hide it for this topic
    kind: rust-playground
    symbols: ['{', '}', '(', ')', ';']
    starter: |
      fn main() {
          println!("Hello, Nybbles!");
      }
```

| Adapter | Modes | Errors | Notes |
|---|---|---|---|
| `rust` | `run`, `compile`, `compile-fail`, `test` | codes like `E0382` in `expectErrors` | Pinned toolchain in `tools/languages/rust/rust-toolchain.toml`; bare statements are wrapped in `fn main() {}` |
| `bash` | `run`, `compile`, `compile-fail` | no codes; use `expectErrorMessage` | `compile` is `bash -n`; `run` is in an empty scratch directory where `pwd` prints `/home/learner`, with a clean environment and GNU coreutils |

A new language needs a new adapter (`tools/languages/<id>/adapter.ts`, implementing `LanguageAdapter` in
`tools/content-build/adapter.ts`, registered in `build.ts`) and usually a highlighter entry. Use
`tools/languages/bash/adapter.ts` as the model.

## Snippets

A `code:` block is keyed by the language, which must match the topic's adapter:

```yaml
code:
  bash: |
    echo "eggs" ___1___ shopping.txt
    cat shopping.txt
  hidden:
    before: "echo milk > shopping.txt\n"   # run but never shown: fixtures, imports, helpers
    after: "cat shopping.txt\n"
  verify: run
  expectStdout: "milk\neggs\n"
```

| Field | Meaning |
|---|---|
| `verify` | `run`, `compile`, `compile-fail`, `test` or `none` |
| `verifyReason` | Required with `verify: none` |
| `wrap` | `auto` (default; Rust wraps in `fn main`) or `none` |
| `hidden.before` / `hidden.after` | Code added only for verification |
| `expectStdout` | Exact standard output (`run`) |
| `expectStderr` | Substring of standard error (`run`) |
| `expectExitCode` | Exit status (`run`); without it, a non-zero exit fails |
| `expectErrors` | Error codes (`compile-fail`, Rust) |
| `expectErrorMessage` | Substring of the compiler output (`compile-fail`) |
| `expectPanic` | `true` or a substring of the panic message (Rust) |
| `denyWarnings` | Fail on compiler warnings |
| `stdin` | Text piped to the program |

Use `verify: none` only when running is impossible (an interactive command, a snippet that is
deliberately incomplete). Snippets must give the same output on every machine: avoid dates, random numbers,
process ids, `ls -l` and platform-specific output; for Bash background jobs, `wait` before printing.

### Checks beyond the expectations

The build also catches exercises with more than one right answer:

- `fill-tokens` with `verify: run`: each unused bank tile is tried in each blank, and each pair of answers is
  swapped. If any of those gives the same output, the build fails: add that tile to the blank's `answer`
  list, add an `anyOrder` group, or change the snippet.
- `parsons` with a `verify:` block: every order in `answer` and `alternatives` must pass. A distractor in
  place of any answer line must not also pass, and neither may swapping two neighbouring lines at the same
  indent (if it genuinely works, add that order to `alternatives`).
- `predict-output`: the answer must equal the real output.
- `spot-bug`: `answer` (or `compilerLine`) must be the line the error names.
- `compiles`: `answer` must agree with `verify`.

### Parsons verification

```yaml
verify:
  harness: |               # optional; {{solution}} is replaced by the ordered lines
    {{solution}}
    fn main() { let (mut x, mut y) = (1, 2); swap(&mut x, &mut y); println!("{x} {y}"); }
  mode: run
  expectStdout: "2 1\n"
```

## Guidebook code blocks

Fenced blocks in `guidebook.md` whose info string is the adapter id are run too:

| Fence | Check |
|---|---|
| ```` ```bash ```` | Runs and must exit 0 |
| ```` ```bash exit=1 ```` | Must exit with status 1 |
| ```` ```rust,no_run ```` | Compiles only |
| ```` ```rust,compile_fail,E0382 ```` | Must fail with E0382 |
| ```` ```rust,should_panic ```` | Must panic |
| ```` ```rust,ignore ```` | Not checked; say why in a comment |

## Code Reads

A Code Read is one program revealed a few lines at a time, with questions after each chunk. Path entry:
`- code-read: code-read-temperature`. The `lines` of the chunks must add up to the program's length (at most
25 lines). Example: `topics/rust/sections/01-first-steps/unit-03-scalars/code-read-temperature.yaml`.

```yaml
id: first-steps.scalars.code-read-temperature
title: Temperature converter
concepts: []
reviewConcepts: [types.float, ops.arith]
program:
  rust: |
    ...
  verify: run
  expectStdout: |
    ...
chunks:
  - lines: 4
    exercises: [...]      # usually 2 or 3 mcq
  - lines: 4
    exercises: [...]
```

## Builds

A Build grows one program over several steps; each step's `file` is the whole program so far and must be
`verify: run`. Each step has 3 to 8 exercises practising the change. Path entry: `- build: build-guessing-game`.
Example: `topics/rust/sections/02-functions-control-flow/unit-04-guessing-game/build-guessing-game.yaml`.

```yaml
id: functions-control-flow.guessing-game.build-guessing-game
title: Guessing Game
steps:
  - id: read-input
    title: Read a guess
    goal: |
      What this step adds and why, in a few sentences.
    file:
      rust: |
        ...
      verify: run
      stdin: "50\n"
      expectStdout: |
        ...
    exercises: [...]
```

## Running verification

```sh
export PATH=$(echo "$PATH" | tr : '\n' | grep -v micromamba | paste -sd:)   # this machine only
pnpm content:build --topic <id>
```

Results are cached by tool version, options, mode and source, so a rebuild only runs changed snippets.
