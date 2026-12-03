---
name: brain-nybbles-new-topic
description: Create or extend a Brain Nybbles course topic (topics/<id>/ in the code-nybbles repo) - topic.yaml, course.yaml, concepts.yaml, sections, units, levels, checkpoints, guidebooks and exercises in the YAML format that tools/content-build validates. Use when asked to start a new topic or course (code or non-code, for example immunology), add a section, unit or level, write exercises, or fix content:build errors in topics/.
---

# Brain Nybbles: new topic content

A topic is a directory `topics/<id>/` of YAML and Markdown. `tools/content-build` validates it against the zod
schema, runs every code snippet (code topics), and compiles it into JSON for the app. The build output is the
judge: content is finished when it builds with no errors and no warnings.

## Read first

All paths are relative to the repo root.

| Need | Read |
|---|---|
| Layout, ids, every config file, build and preview | `docs/authoring/new-topic.md` |
| Each exercise type with a YAML example | `docs/authoring/exercises.md` |
| Code topics: `language:`, snippet verification, Code Reads, Builds | `docs/authoring/code-topics.md` |
| Lesson shape, limits, voice, licensing, review checklist | `docs/authoring/style.md` |
| Exact field definitions (source of truth) | `tools/content-build/schema.ts` |
| Every error and warning the build can raise | `tools/content-build/build.ts` (search `issues.error` / `issues.warn`) |

Examples to imitate:

- `skills/brain-nybbles-new-topic/template/`: a minimal non-code topic (one unit, one level, a checkpoint)
  that builds cleanly. Copy it to start a topic.
- `topics/bash/sections/01-shell-basics/unit-02-redirection/`: a complete code unit; read
  `level-01-into-files.yaml` and `checkpoint-redirection.yaml`.
- `topics/rust/`: the full course, for Code Reads (`code-read-*.yaml`), Builds (`build-*.yaml`) and memory
  diagrams.

## Workflow

1. **Scope.** Confirm the topic id, the audience, and whether it has a programming language (`bash`, `rust`
   or none). Non-code topics cannot use `predict-output`, `compiles`, `spot-bug`, `decode-error`, Code
   Reads, Builds, images or figures. If the subject needs one of those, say so instead of working around it.
2. **Start.** `cp -r skills/brain-nybbles-new-topic/template topics/<id>`, then rename every id (course,
   section, unit, levels) and set `topic.yaml`, `course.yaml` and `LICENSE`. For an existing topic, read
   its `course.yaml`, `concepts.yaml` and one finished unit before adding to it.
3. **Plan each unit** before writing exercises: the concepts in teaching order (add them to
   `concepts.yaml`), the levels and which concepts each introduces, and the misconceptions to target.
4. **Write** one level at a time, then the checkpoint, then `guidebook.md`. Follow the lesson shape in
   `docs/authoring/style.md`.
5. **Build after each file** and fix everything reported:

   ```sh
   export PATH=$(echo "$PATH" | tr : '\n' | grep -v micromamba | paste -sd:)   # see CLAUDE.md
   pnpm content:check --topic <id>                                         # fast, schema and cross-checks
   pnpm content:build --topic <id>                                         # also runs snippets
   node tools/content-build/build.ts --topic <id> --no-verify --strict     # warnings as errors
   ```

6. **Review** against the checklist in `docs/authoring/style.md`, then commit (including the regenerated
   `ATTRIBUTIONS.md`).

## Rules the build enforces (most common failures)

- Unit id starts with `<section id>.`; level id starts with `<unit id>.`; ids are lowercase slugs.
- Every concept id used anywhere is in `concepts.yaml`, and is in some level's `concepts:` at or before the
  first exercise that tests it.
- Graded exercises need `concepts` and `explanation` (match-pairs: `explanation` optional).
- 2 to 4 options with unique ids and text; `answer` is one of the ids. Match-pairs: 3 to 5 pairs.
- Fill-tokens: `___N___` markers match `blanks` keys; each first answer is in `bank`; at least 2 distractor
  tiles.
- Lines are at most 40 columns (code, parsons lines, fill-tokens text); wrap prose by hand.
- Lessons have 8 to 15 exercises; concept cards at most 60 words; each unit has a checkpoint.
- Non-code topics: any `code:` uses `verify: none` with a `verifyReason` (the template uses a `text:` key).
- Code topics: claimed outputs, errors and answers must match what the tool really does, and wrong
  fill-tokens tiles, parsons distractors and line swaps must not also produce the right result.

## Content rules the build cannot check

- Facts must be correct. For science topics, check claims against a reliable source; do not invent figures.
- Write original text. Adapt only from MIT, Apache-2.0, CC0-1.0, CC-BY-4.0 or CC-BY-SA-4.0 sources, credited
  in the unit's `sources:`.
- Distractors are real misconceptions, each with a `why`. Explanations are one to three sentences.
- Existing content lists the correct option first with id `a`.
- Never rename ids in a published topic: learner progress is stored by id.
