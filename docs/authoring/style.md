# Style and review

## Planning a unit

Before writing YAML, list for the unit:

1. The concepts it teaches, in order, each small enough to be right or wrong about. These become
   `concepts.yaml` entries.
2. The levels (usually 3 to 5) and which concepts each introduces.
3. The misconceptions learners have about each concept. Distractors and `why` text come from this list.

In the Rust course a section is 4 or 5 units, and a unit is 3 to 6 levels plus a checkpoint. A short pilot topic can be one section
of four units with one lesson per level (see `topics/bash/`).

## Lesson shape

- 8 to 15 exercises per lesson.
- First lesson of a level: one to three `concept` cards, each followed by two or three easy exercises on
  that idea before the next card.
- Later lessons: fewer cards, harder and more varied exercises.
- End a level with at least one "produce" exercise (`fill-tokens` or `parsons`) and usually a
  `match-pairs` summary.
- Checkpoint: one lesson of mixed exercises over the whole unit, `difficulty` set on each, no concept cards.
- Every concept an exercise tests must be introduced by a `concept` card or level `concepts:` first.

## Limits

| Limit | Value | Enforced |
|---|---|---|
| Concept card prose | 60 words | warning |
| Code card | 15 lines | warning |
| Code Read program | 25 lines | warning |
| Line width (code, parsons lines, option code, fill-tokens text) | 40 columns | warning |
| Options | 2 to 4 | error |
| Match pairs | 3 to 5 | error |
| Lessons per level | 5 | warning |
| Exercises per lesson | 8 to 15 | warning |
| Fill-tokens distractors | at least 2 | error |

The app is used on phones: keep prompts to one sentence and explanations to one to three.

## Voice

- Friendly, concise, a little playful in concept cards; plain and kind in explanations of mistakes.
- Address the learner as "you". Avoid "simply", "just", "obviously", "easy".
- Name the rule, then show it: "**`>>` adds to the end.** Like `>`, it creates the file if needed."
- Use realistic names and data (`shopping.txt`, `score`), not `foo` and `bar`.
- Explanations say why the right answer is right; each wrong option's `why` says what is wrong with it.
- Test understanding, not recall of trivia. Error codes, gene numbers and dates are lookup keys, not
  facts to memorise.
- Pick one spelling (the existing topics use Australian/British) and keep to it.
- Facts must be correct and current. For a science topic, check each claim against a reliable source and
  cite adapted material in `sources:`.

## Licensing

Topic prose is CC BY-SA 4.0 (and code MIT OR Apache-2.0); see each topic's `LICENSE`. Write original text.
Adapting third-party material is allowed only from the licence allow-list (MIT, Apache-2.0, CC0-1.0,
CC-BY-4.0, CC-BY-SA-4.0), credited in the unit's `sources:`. Do not copy text from sources without such a
licence, even with credit.

## Review checklist

- [ ] `pnpm content:build --topic <id>` reports 0 errors and 0 warnings (or each warning is deliberate)
- [ ] Every explanation is correct, kind and at most three sentences
- [ ] Every wrong option has a `why`, and each distractor is a plausible misconception
- [ ] No concept is tested before it is taught
- [ ] Difficulty rises through each level; the checkpoint covers the whole unit
- [ ] No wall of text: concept cards under 60 words, prompts one sentence
- [ ] Consistent spelling and terminology across the topic
- [ ] `sources:` lists everything adapted, and `ATTRIBUTIONS.md` was regenerated
- [ ] Played through in the dev server on a phone-sized window
