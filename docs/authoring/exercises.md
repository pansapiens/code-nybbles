# Exercise types

Every exercise has a `type` and an `id`. Graded types (all except `concept`) also need:

| Field | Required | Meaning |
|---|---|---|
| `concepts` | yes | One or more concept ids from `concepts.yaml` |
| `explanation` | yes (not `match-pairs`) | Markdown shown in the feedback sheet after any answer. One to three sentences |
| `difficulty` | no | 1 to 5. Set it in checkpoints; used for harder replays and placement |
| `hint` | no | Markdown revealed by the hint button |

Options (in `mcq`, `predict-output`, `decode-error` and `compiles` follow-ups) are 2 to 4 entries of
`{ id, text }` or `{ id, code }`, with an optional `why` explaining that option. Give every wrong option a
`why`. Option text and ids must be unique, and `answer` must be one of the ids.

Markdown fields (prompts, explanations, hints, `why`, concept card text) support inline code, bold, lists and
tables. Raw HTML is not allowed.

## Which types a topic can use

| Type | Non-code topic | Code topic |
|---|---|---|
| `concept`, `mcq`, `true-false`, `match-pairs` | yes | yes |
| `parsons`, `fill-tokens` | yes (unverified) | yes, verified when they have code |
| `predict-output`, `compiles`, `spot-bug`, `decode-error` | no | yes |
| Code Read and Build levels | no | yes ([details](code-topics.md#code-reads)) |

In a non-code topic any `code:` block must be `verify: none` with a `verifyReason`. Use any language key;
the template uses `text:`. Unknown keys are shown without highlighting.

## `concept`: concept card

Teaches one idea. Not graded. At most 60 words of prose (code blocks and tables do not count).

```yaml
- type: concept
  id: concept-venus-heat
  title: Hotter than Mercury          # optional
  markdown: |
    **Venus is the hottest planet**, even though Mercury is closer to the Sun.
    Its thick clouds of carbon dioxide trap heat, like a greenhouse.
  code: { ... }                       # optional, see code-topics.md
  concepts: [planet.venus]            # optional, but list what it teaches
```

## `mcq`: multiple choice

```yaml
- type: mcq
  id: mcq-closest
  prompt: Which planet is closest to the Sun?
  code: { ... }                       # optional code card above the options
  options:
    - { id: a, text: Mercury }
    - { id: b, text: Venus, why: "Venus is second. It is the hottest, which makes it easy to mix up." }
    - { id: c, text: Mars, why: "Mars is the fourth rocky planet, further out than Earth." }
  answer: a
  explanation: Mercury comes first, then Venus, Earth and Mars.
  concepts: [planets.order]
```

Write distractors from real misconceptions, not filler. Existing content lists the correct option first,
as `a`; follow that convention.

!!! note
    The app shuffles fill-tokens banks, parsons lines and match-pairs tiles, but currently shows choice
    options in the order written.

## `true-false`

```yaml
- type: true-false
  id: tf-mercury-hottest
  prompt: Mercury is the hottest planet because it is closest to the Sun.
  code: { ... }                       # optional
  answer: false
  explanation: Venus is hotter. Its thick atmosphere traps heat.
  concepts: [planet.mercury, planet.venus]
```

## `match-pairs`

3 to 5 pairs of short tiles. `prompt` defaults to "Match the pairs"; `explanation` is optional. Tiles must be
unique.

```yaml
- type: match-pairs
  id: pairs-planets
  pairs:
    - [Mercury, smallest planet]
    - [Venus, hottest planet]
    - [Earth, liquid water on the surface]
    - [Mars, two small moons]
  concepts: [planet.mercury, planet.venus, planet.mars]
```

## `parsons`: put in order

The learner orders shuffled lines. `distractors` are extra lines that belong nowhere. `alternatives` lists
other accepted orders. Each order must use every line exactly once.

```yaml
- type: parsons
  id: parsons-order
  prompt: Put the rocky planets in order, starting nearest the Sun
  lines:
    - { id: p1, text: Mercury }
    - { id: p2, text: Venus }
    - { id: p3, text: Earth }
    - { id: p4, text: Mars }
  distractors:
    - { id: d1, text: Jupiter }
  answer: [p1, p2, p3, p4]
  explanation: Mercury, Venus, Earth, Mars. Jupiter is beyond Mars.
  concepts: [planets.order]
```

Non-code uses: steps of a process, a sequence of events, the stages of a pathway. In a code topic add a
`verify:` block so the build runs the solution ([details](code-topics.md#parsons-verification)).

## `fill-tokens`: fill the blanks

`code.source` holds markers `___1___`, `___2___`, ... Each blank lists accepted answers; the first must be in
the `bank`. The bank needs at least two tiles that are not answers. A tile two blanks need must appear twice.
`anyOrder: [["1", "2"]]` accepts those blanks in either order.

```yaml
- type: fill-tokens
  id: fill-mars-moons
  prompt: Fill the blanks
  code:
    text: |
      Mars looks ___1___ because
      of iron oxide in its dust.
      It has ___2___ small moons,
      Phobos and Deimos.
    verify: none
    verifyReason: Plain text, not code
  blanks:
    "1": { answer: [red] }
    "2": { answer: [two] }
  bank: [red, blue, two, one, four]
  explanation: Iron oxide is rust, which gives Mars its red colour.
  concepts: [planet.mars]
```

Lines are limited to 40 columns, so wrap prose by hand.

## Code-only types

These need a topic with `language:`. Examples are from `topics/bash/`; see
[Code topics and verification](code-topics.md) for the `code:` fields.

### `predict-output`

"What does this print?" The code must be `verify: run`. Either `options` (choose) or `tiles` (assemble the
output from tiles, joined by spaces). The build checks the answer against the real output.

```yaml
- type: predict-output
  id: predict-overwrite
  code:
    bash: |
      echo "one" > list.txt
      echo "two" > list.txt
      cat list.txt
    verify: run
  options:
    - { id: a, text: "two" }
    - { id: b, text: "one\ntwo", why: "`>` empties the file before writing, so `one` is gone." }
    - { id: c, text: "one", why: "The second `>` writes to the same file, replacing what was there." }
  answer: a
  explanation: "`>` overwrites. Each time, the file is emptied first, then the new output goes in."
  concepts: [redir.stdout]
```

### `compiles`

Yes/no: is this valid code? The answer must agree with `verify` (`compile-fail` means `answer: false`). An
optional `followUp` asks which error or which fix. `prompt` defaults to the topic's `compilesPrompt`.

```yaml
- type: compiles
  id: compiles-double-arrow
  prompt: Does this script pass Bash's syntax check?
  code:
    bash: |
      echo "done" > > out.txt
    verify: compile-fail
    expectErrorMessage: "syntax error near unexpected token `>'"
  answer: false
  followUp:
    prompt: How do you fix it?
    options:
      - { id: a, text: "Remove the space: `>>` adds to a file" }
      - { id: b, text: "Add a third `>`", why: "There's no `>>>` for output." }
    answer: a
  explanation: With a space between them, Bash reads two separate `>`. `>>` must be written together.
  concepts: [redir.append]
```

### `spot-bug`

Tap the line with the bug. `answer` is a 1-based line number. The build checks it against the line the
compiler or runtime error names; if the mistake is earlier than the reported line, set `compilerLine` to the
reported line.

```yaml
- type: spot-bug
  id: spot-missing-target
  prompt: Tap the line that stops this script running
  code:
    bash: |
      echo "Start" > log.txt
      echo "Step 1" >> log.txt
      echo "Step 2" >>
      cat log.txt
    verify: compile-fail
    expectErrorMessage: "syntax error near unexpected token `newline'"
  answer: 3
  explanation: "`>>` on line 3 has no file name after it."
  concepts: [redir.append]
```

### `decode-error`

Shows the real error output captured at build time; the learner picks what it means or the fix. Code must be
`verify: compile-fail`, or `verify: run` with `expectStderr` or `expectExitCode`.

```yaml
- type: decode-error
  id: decode-checkpoint-input
  prompt: What's the best fix?
  code:
    bash: |
      echo "Copying notes"
      cat < notes.txt > copy.txt
    verify: run
    expectStderr: "notes.txt: No such file or directory"
    expectExitCode: 1
  options:
    - { id: a, text: "Make sure `notes.txt` exists, or fix its name" }
    - { id: b, text: "Change `<` to `>`", why: "Then `cat` reads nothing. The real problem is the missing file." }
  answer: a
  explanation: The shell couldn't open `notes.txt` for `<`, so it never ran `cat`.
  concepts: [redir.stdin]
```

## Memory diagrams (Rust)

`concept`, `mcq` and `true-false` accept a `diagram:` of stack frames and heap boxes. It is specific to
memory and ownership; see `topics/rust/sections/03-ownership/unit-01-memory/level-04-rules.yaml`.
