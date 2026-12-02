# Multi-topic: separating topic-specific parts from the app

Goal: use the same app to teach any topic we prepare content for, not just Rust. Support both delivery
models from one mechanism:

- **Standalone builds**: one topic per app (for example a Rust-only build).
- **Topic switcher**: one app with several topics and a course switcher, as Duolingo switches between
  languages, chess, maths and music.

Status: decisions made 2026-12-02 (§12); implementation in progress. Section references like `01 §6` point at the other plans in this folder.

## 1. Recommendation in brief

1. Move everything topic-specific into **topic packs** under `topics/<id>/`: course content, concepts,
   branding, UI strings, achievements wording, mascot and icons, licences, and the names of the verifier,
   highlighter and code runner the topic uses.
2. Move language tooling into **language adapters** under `tools/languages/<lang>/` (Rust today). A topic
   names the adapter it uses; several topics can share one (for example "Rust" and "Async Rust").
3. A **flavour** file (`flavours/<name>.yaml`) lists which topics a build contains, plus app-level identity
   (name, base path, Android app id, IndexedDB name). A flavour with one topic is a standalone app and hides
   the switcher; a flavour with several topics shows it. Both delivery models are the same code path.
4. Progress becomes **per-course** inside the existing event log: streak, gems, hearts and daily goal stay
   global (as in Duolingo); levels, concepts, mistakes, XP-per-course and placement are keyed by course id.
   Existing events without a course id are read as `rust`, so current users lose nothing.
5. Do it in phases (§9). Phases 1 to 3 are refactors with no visible change to the Rust app. A second code
   topic (Bash shell scripting) is the test that the abstraction holds; a non-code topic comes after.

The rest of this document is the detail behind each point.

## 2. Inventory: what is Rust-specific today

Found by reading the code on 2026-12-02 (`grep -rniE "rust|ferris|rustc|cargo|crab"` plus a read of the
schema, build and verifier). Grouped by where it should move.

### 2.1 Content (moves to the topic pack as-is)

| Item | Where now |
|---|---|
| Course definition (`id: rust`, `mascot: ferris`, `edition: '2024'`) | `content/course.yaml` |
| Concept registry | `content/concepts.yaml` |
| Sections, units, levels, guidebooks | `content/sections/**` |
| Content licence (CC BY-SA 4.0) | `content/LICENSE` |
| Source attributions | `ATTRIBUTIONS.md` (generated from unit `sources:`) |

### 2.2 Content schema and build (generalise, with Rust parts moving to the Rust adapter)

| Item | Where now | Change |
|---|---|---|
| `Code.rust` field (2206 occurrences in YAML) | `schema.ts` `Code` | Language-keyed: see §5.1 |
| `ErrorCode` regex `E\d{4}` | `schema.ts` | Adapter supplies the pattern |
| `Course.edition: '2021' \| '2024'` | `schema.ts` `Course` | Becomes free-form `languageOptions` passed to the adapter |
| `wrap: auto` (wrap in `fn main() {}`) | `schema.ts`, `build.ts caseSource` | Adapter `wrap()` hook |
| `primaryErrorLine`, `shownErrorLine` (parse rustc's ` --> main.rs:3:5`) | `build.ts` | Adapter `errorLine()` hook |
| `roteCodes` (bare `E0382` codes in answers) | `build.ts` | Adapter hook, optional |
| `guidebookCases` (`/^rust\b/` fences, `E\d{4}`), `buildLevel` (`fence('rust', ...)`) | `build.ts` | Use topic language id and adapter `errorCode` |
| `fn main` lint under `wrap: auto` | `build.ts` `checkExercise` | Optional adapter `lint()` hook |
| `attributionsMarkdown` (`content/LICENSE` and licence wording) | `build.ts` | Read licence path/summary from topic config |
| rustc driver, cache, pinned toolchain, `/panicked at/` check | `verify.ts`, `tools/rust-verify/` | `tools/languages/rust/` (shared runner keeps cache/pool) |
| `Colour` enum value `rust` | `schema.ts` | Palette name; rename to `copper` (cosmetic) |
| Exercise types `compiles`, `spot-bug`, `decode-error` | `schema.ts` | Stay generic, but require a topic whose adapter can compile (§5.3) |
| `Diagram` (stack/heap) | `schema.ts`, `MemoryDiagram.vue` | Generic; becomes one kind of `figure` (§5.4) |

### 2.3 App (replace hard-coded strings with topic config)

| Item | Where now |
|---|---|
| "Rust" course badge, `--c-rust` colour | `components/TopHud.vue` |
| "Learn Rust in small, friendly steps", "How much Rust do you know?", `some-rust` | `views/OnboardingView.vue`, `db/schema.ts`, `db/repo.ts` |
| "Already know some Rust?" placement hint | `views/SettingsView.vue` |
| Rust Project copyright and MIT notice | `views/SettingsView.vue` |
| "Read the Rust Book section" (`unit.bookRef`) | `views/GuidebookView.vue` |
| "Time for a Rust nybble" | `services/reminders.ts`, `services/calendar.ts` |
| Achievements "Year of Rust", "Early Crab", "Rustacean Initiate", `BEGINNER_FINAL` level id | `domain/progress.ts` |
| Playground: play.rust-lang.org runner, Rust symbol keys, default program | `services/code-runner.ts`, `views/PlaygroundView.vue` |
| Rust keyword highlighter | `components/highlight.ts` |
| `.code.rust` reads (about 10 places) | `exercises/*.vue`, `exercises/grade.ts`, `views/LessonView.vue`, `views/dev/ContentPreview.vue` |
| Content loaded from `content/manifest.json` (single course) | `content/loader.ts` |
| Hard-coded "Code Nybbles" app name | `router/index.ts`, `components/AppNav.vue`, `App.vue`, `views/OnboardingView.vue`, `views/SettingsView.vue`, `services/calendar.ts` |

### 2.4 Build, deploy and packaging (driven by the flavour file)

| Item | Where now |
|---|---|
| PWA name, short name, description "Learn Rust ..." | `app/vite.config.ts` |
| `<title>`, meta description, CSP `connect-src https://play.rust-lang.org` | `app/index.html` |
| Base path `/code-nybbles/` | `app/vite.config.ts` |
| Icons, favicon | `app/public/icons/`, `app/public/favicon.svg` |
| Capacitor app id and name, Android `applicationId`, strings | `app/capacitor.config.ts`, `app/android/**` |
| IndexedDB name `code-nybbles`, localStorage prefix `code-nybbles:` | `db/schema.ts`, `stores/settings.ts`, etc. |
| CI: rust toolchain install and cache, "Rust stable drift" workflow | `.github/workflows/*.yml` |

### 2.5 Already generic (no change)

The domain layer (`streak.ts`, `dates.ts`, `path.ts`, `lesson-planner.ts`, `practice.ts`, `placement.ts`), XP,
gems, hearts, shop, the path UI, lesson player, most exercise components (`mcq`, `true-false`, `match-pairs`,
`parsons`, `fill-tokens`, `predict-output`), the design tokens and the event-sourced storage model.
That is most of the app, which is why this refactor is tractable.

## 3. Target layout

```
topics/
  rust/
    topic.yaml            # identity, branding, strings, adapter choices (§4)
    course.yaml           # unchanged apart from edition -> languageOptions
    concepts.yaml
    sections/...          # unchanged
    guidebook assets, LICENSE, ATTRIBUTIONS.md
    assets/               # icon.svg, mascot.svg, (optional) android icon set
  bash/                   # Phase 5 pilot
  chess/ or maths/        # Phase 6 pilot
tools/
  content-build/          # generic: schema, validation, bundles, adapter interface
  languages/
    rust/                 # adapter.ts + rust-toolchain.toml + .cache (was tools/rust-verify)
    bash/                 # Phase 5
flavours/
  brain-nybbles.yaml      # the main app: topics [rust, bash], base /code-nybbles/, appId io.github.pansapiens.codenybbles
app/                      # topic-free; reads the flavour at build time and topics at run time
```

Why `topics/` at the top level rather than `content/<id>/`: a topic pack holds more than lesson content
(branding, strings, assets), and a top-level folder makes "add a topic" a single directory to copy.
The move is a `git mv content topics/rust`, so history is kept.

### 3.1 Build output

```
app/public/content/
  topics.json                     # index for this flavour: [{ id, title, colour, icon, manifest }]
  rust/manifest.json              # today's manifest, plus the resolved topic config
  rust/section-<id>.json          # section bundles (content hashes stay in manifest.json)
  rust/assets/...                 # copied from topics/rust/assets/
  bash/...
```

`content-build` takes `--flavour flavours/brain-nybbles.yaml` (or `--topic rust` for a quick single-topic
build) and writes one folder per topic plus `topics.json`. Topic assets (`assets/*`) are copied into
`app/public/content/<id>/assets/`, and small licence notice text files are inlined into `manifest.json`.
The service worker precaches all of them, so a multi-topic build stays fully offline. If bundle size
becomes a problem, precache only the active topic and fetch others on switch (§8.4).

## 4. Topic config (`topics/<id>/topic.yaml`)

One file holds everything the app currently hard-codes. Validated by a zod `Topic` schema in
`tools/content-build/schema.ts`, emitted inside the topic's `manifest.json`, read by the app through a
`useTopic()` composable.

```yaml
id: rust
title: Rust                      # course badge, switcher, onboarding
tagline: Learn Rust in bite-sized daily lessons.
colour: copper                   # palette name from tokens.css
icon: assets/icon.svg            # switcher and course badge
mascot: ferris                   # (01 §4.6)

language:                        # omit for non-code topics
  adapter: rust                  # tools/languages/rust
  options: { edition: '2024' }   # passed through to the adapter
  highlighter: rust              # token rules in app/src/components/highlight.ts (§6.2)
  runner:                        # Playground; omit to hide the Playground tab
    kind: rust-playground
    origin: https://play.rust-lang.org   # added to CSP connect-src at build time
    symbols: ['{', '}', '(', ')', '&', '&mut ', '::', '=>', '->', '?', '!']
    starter: |
      fn main() {
          println!("Hello, world!");
      }

strings:                         # every user-visible sentence that names the topic
  onboardingIntro: Learn Rust in small, friendly steps.
  experienceQuestion: How much Rust do you know?
  experienceSome: I know some Rust
  placementHint: Already know some Rust? Answer a few questions to skip ahead.
  reminderTitle: Time for a Rust nybble
  bookRefLabel: Read the Rust Book section

achievements:                    # topic-flavoured titles for generic achievements (§6.4)
  streak-365: { title: Year of Rust }
  early-bird: { title: Early Crab }
  course-complete: { title: Rustacean Initiate, level: collections.hashmap.checkpoint }

licences:                        # shown in Settings > About (replaces the hard-coded Rust Project notice)
  - name: The Rust Project
    notice: licences/rust-mit.txt
```

Rules:

- Strings have generic defaults in the app ("Learn {title} in small, friendly steps."), so a new topic only
  overrides the ones that read badly. This keeps `strings:` short for most topics.
- No templating language beyond `{title}` substitution. If a topic needs different sentences, it overrides
  them whole.
- `language` is optional. Without it, code-dependent exercise types are rejected by the build (§5.3) and the
  Playground is hidden.
- `achievements.course-complete` is optional; omit it for short or work-in-progress topics (such as the Bash
  pilot) so learners do not earn a permanent completion badge for a stub course.
- `icon` is copied by `content-build` into `app/public/content/<id>/`, and `licences[].notice` text files are
  inlined into `manifest.json` so Settings can render them without extra fetches.

## 5. Content schema changes

### 5.1 Code snippets: language-keyed authoring, normalised output

Today: `code: { rust: "...", verify: run }`, read as `code.rust` in about 10 places in the app.

Proposal: keep the language name as the key when authoring (`rust:`, `bash:`), and have `content-build`
normalise to `{ lang, source }` in compiled bundles. The schema accepts exactly one key that matches the
topic's adapter.

- Advantage: the 2206 existing `rust:` keys stay valid, so no codemod over the content, and YAML stays readable
  ("this snippet is Rust").
- Advantage: the app only ever sees `code.source`, so the app change is a mechanical rename in ~10 places.
- Disadvantage: the authoring schema is built per topic (a small `codeSchema(lang)` factory) rather than one
  static zod object. Types for the app come from the compiled form, so this does not leak into the app.

Alternative considered: rename every `rust:` to `source:` with a one-off codemod. Simpler schema, but a
2206-line content diff and less readable YAML for mixed-language topics later. Not recommended.

### 5.2 Language adapter interface

`tools/content-build` defines the interface; `tools/languages/<lang>/adapter.ts` implements it. The current
`verify.ts` becomes the Rust adapter almost unchanged.

```ts
export interface LanguageAdapter {
  id: string                                   // 'rust'
  version(): Promise<string>                   // cache key part (rustc --version)
  /** Turn a shown snippet into a runnable source (Rust: wrap in fn main; Bash: identity). */
  prepare(source: string, opts: { wrap: string; hidden?: { before?: string; after?: string }; mode: CaseMode }): string
  /** Compile and/or run one case in `dir`, returning the raw Outcome for shared caching and checking. */
  execute(c: Case, dir: string, options: Record<string, unknown>): Promise<Outcome>
  /** Pattern for expectErrors codes, or undefined if the language has none (Bash). */
  errorCode?: RegExp
  /** 1-based line the tool reports for the first error, for spot-bug checks. */
  errorLine?(output: string): number | undefined
  /** Optional language-specific static lint (Rust: top-level `fn` without `main` under `wrap: auto`). */
  lint?(source: string, opts: { wrap: string; mode: CaseMode }): string | undefined
  /** Supported verify modes; content using others fails the build. */
  modes: CaseMode[]
}
```

The outcome cache (`(tool version, options, mode, source)`), inflight deduplication, worker pool and
expectation checks stay in shared code (`verify.ts`), so each adapter is only the process call and output
parsing (returning a normalised `Outcome`, including `panicked?: boolean` where applicable). Add optional
`expectExitCode` and `expectStderr` expectations on `verify: run` so interpreted languages like Bash can
verify runtime errors as well as syntax errors. The Bash adapter (Phase 5) is described in §9.

### 5.3 Exercise types by topic capability

| Type | Needs | Non-code topic use |
|---|---|---|
| `concept`, `mcq`, `true-false`, `match-pairs` | nothing | yes, unchanged |
| `parsons` | nothing (verification optional) | ordering steps: proof lines, chess move sequence, chord progression |
| `fill-tokens` | nothing (verification optional) | fill-in-the-blank text, formulas |
| `predict-output` | adapter with `run` | maths: "what is the result" can be `mcq` instead |
| `compiles`, `spot-bug`, `decode-error` | adapter with compile and error parsing | no |
| Code Read, Build levels | adapter | no (a reading-passage equivalent could come later) |

`content-build` checks each exercise against the topic's adapter capabilities and fails with a clear message
(`spot-bug needs a language adapter; topic "chess" has none`).

### 5.4 Figures: a home for topic-specific visuals

The stack/heap `diagram` is the first topic-specific visual. Generalise it to a `figure` field with a `kind`
discriminator so new topics can add visuals without new exercise types:

```yaml
figure: { kind: memory, frames: [...], heap: [...] }     # today's Diagram, unchanged fields
figure: { kind: chess, fen: "rnbqkbnr/pppp1ppp/...", arrows: [e2e4] }
figure: { kind: math, tex: "\\int_0^1 x^2\\,dx" }        # rendered to HTML/MathML at build time
figure: { kind: music, abc: "X:1\nK:C\nCDEF|" }          # ABC notation
```

Keep `diagram:` as an accepted alias for `figure: { kind: memory }` so existing content needs no change.
Each figure kind is one Vue component plus one zod schema; add them only when a topic needs them (YAGNI).
Inline maths in Markdown (prompts, explanations) is best handled at build time with a markdown-it KaTeX
plugin so the app does not need a maths renderer.

## 6. App changes

### 6.1 Topic runtime

- `content/loader.ts`: load `topics.json`, then the active topic's manifest and sections. All existing
  functions gain a `topicId` parameter (or read it from a store), resolve section URLs under `${topicId}/`,
  and cache manifests and sections keyed by `topicId` / hash.
- New `stores/topic.ts` (or a field in the settings store): `activeTopic`, persisted in localStorage.
  Default: the flavour's first topic.
- `useTopic()` returns the resolved topic config with string defaults applied.
- Routes stay as they are; the active topic is app state, not a URL segment. (Adding `/t/:topic/...` later is
  possible if deep links across topics are wanted; not needed now.)

### 6.2 Highlighter

Keep the current per-line regex highlighter (it fits short code cards) and turn its Rust constants into a
small table keyed by language: keywords, string and comment patterns, number suffixes, macro pattern.
Adding Bash is then one table entry. Upgrade path, as already noted in `highlight.ts`: Shiki at build
time, emitting pre-tokenised lines into bundles, if a topic needs better accuracy.

### 6.3 Playground and code runner

`services/code-runner.ts` becomes a map from `runner.kind` to a run function. `rust-playground` is today's
code. Bash has no runner at first (an in-browser Linux VM is possible later but large). Topics without `runner` hide the Playground tab and nav entry.
The CSP `connect-src` in `index.html` is generated at build time from the runner origins of the flavour's
topics, so a build never allows origins it does not use.

### 6.4 Achievements

Split `ACHIEVEMENTS` into the rule (generic, in `domain/progress.ts`) and the wording (topic config, with
generic defaults: "Year of practice", "Early bird", "Course complete"). `BEGINNER_FINAL` moves to the
topic's optional `achievements.course-complete.level`, passed into `Ctx` (`courseFinalLevel?: string`) so
`domain/progress.ts` stays pure and decoupled from `topics.json`. In a multi-topic app, course achievements
are per topic (`course-complete:rust`); global achievements (`hello-world`, `perfectionist`, `checkpoint`,
streak, time-of-day and XP) sum across `p.courses` where needed.

The id `early-crab` is already stored in users' events, so keep it as the id and change only the
displayed title per topic, or map the old id when folding. Same for `rustacean-initiate`.

### 6.5 Onboarding and profile

- `experience: 'new' | 'other-lang' | 'some-rust'` becomes `'new' | 'related' | 'some'`, with labels from
  topic strings. Because experience is per topic, `Profile` gains
  `courses?: Record<string, { experience: Experience; addedAt: number }>`; migrate the old top-level
  `experience` (`some-rust` -> `some`) into `courses.rust` when reading old profiles and v1 backups.
- In a multi-topic flavour, onboarding gains a first step "What do you want to learn?" (the switcher list),
  skipped when the flavour has one topic. Experience and placement are asked per topic, the first time the
  learner opens it.
- Only offer the placement test when a topic has at least two sections (`sections.length >= 2`), since
  passing placement on a one-section course (like the Bash pilot) would skip the entire course.

### 6.6 Topic switcher UI

- The existing course badge in `TopHud.vue` becomes a button (only in multi-topic flavours) that opens a
  `BottomSheet` listing the learner's courses with their icon, title and level progress, plus "Add a course".
- "Add a course" shows the flavour's other topics; choosing one runs that topic's experience question and
  optional placement, then switches.
- Switching topics navigates to `/` (Learn) so switching away from a topic-scoped route (`/playground`,
  `/guidebook/:unitId`, `/practice/*`) never leaves the learner on a broken screen.
- Profile shows per-course XP and progress, and the global streak.

## 7. Progress and storage

### 7.1 What is global and what is per course

Following Duolingo's model, which learners already understand:

| Global | Per course |
|---|---|
| streak, freezes, repair | levels completed, crowns/stars, opened chests |
| gems, shop purchases | concept strengths (SRS) |
| hearts | mistakes queue |
| daily goal and daily XP | course XP total |
| time-of-day, streak and global count achievements | placement result, experience |
| profile, settings, reminders | course-complete achievement |

Any lesson in any course extends the global streak and counts towards the daily goal.

### 7.2 Event and state changes

- Add `course?: string` to the payloads of `lesson_completed`, `practice_completed`, `placement_completed`,
  `progress_rewound`, and `gems_awarded` (used for `reason: 'path-chest'`). Absent means `rust` (every
  existing event is Rust).
- `Progress` keeps its global fields and gains `courses: Record<string, CourseProgress>` holding `levels`,
  `openedChests`, `concepts`, `mistakes`, `xp`, `checkpointsPassed`, `perfectLessons`. Global `xp` stays as
  the sum, so existing XP achievements are unchanged; global count achievements (`hello-world`,
  `perfectionist`, `checkpoint`) sum across `courses`.
- Bump `DERIVED_VERSION`; the snapshot rebuilds from events on next launch, as designed (01 §6).
- Exercise refs (`level/lesson/exercise`), chest ids and concept ids are only unique within a course, which
  is why they live under `courses[id]` rather than being prefixed.
- Backup format: `schemaVersion: 2`, events carry `course` and `profile` carries `courses` (per-topic
  experience). Importing a v1 backup reads missing `course` as `rust` and maps `profile.experience` into
  `profile.courses.rust`. Import must accept both.

### 7.3 Storage names

The IndexedDB name and localStorage prefix come from the flavour (`storageName`), default `code-nybbles`.
The existing Rust flavour keeps `code-nybbles`, so current users' data is untouched. A separate flavour on a
different origin (or a different Android app id) has its own storage anyway; on the same origin the name
keeps them apart. Include `activeTopic` in the settings store (or `SETTINGS_KEYS`) so backup/restore
preserves it. Note that `app/public/theme-init.js` reads `'code-nybbles:theme'` directly before Vite boots;
this stays valid while `storageName` is `code-nybbles`, and would need build-time injection if another
flavour ever changed `storageName`.

Data loss is the main risk in this whole plan, so Phase 4 needs a test that folds a recorded v1 event log
(no `course` fields) and gets the same Rust progress as before.

## 8. Flavours and delivery

### 8.1 Flavour file

```yaml
# flavours/brain-nybbles.yaml
name: Brain Nybbles
shortName: Nybbles
description: Learn in bite-sized daily lessons.  # a one-topic build defaults to the topic's tagline
base: /code-nybbles/                             # GitHub Pages path follows the repo name; unchanged
storageName: code-nybbles                        # unchanged, so existing progress is kept
appId: io.github.pansapiens.codenybbles          # unchanged, so installed APKs update in place
topics: [rust, bash]
```

A Vite plugin (in `vite.config.ts`, no new dependency) reads `FLAVOUR=...` (default `brain-nybbles`) and sets
the PWA manifest, `index.html` title and description, CSP `connect-src`, base path and icons. The app reads
the flavour's public parts from `topics.json`.

### 8.2 Web deploys

- The deploy becomes `pnpm build` with the default flavour (Brain Nybbles) at the existing path.
- Further flavours, if wanted later, deploy under other base paths via a CI matrix over `flavours/*.yaml`.
  Each build only runs the adapters its topics need.
- CI installs the Rust toolchain and checks `bash --version` for the Bash adapter.
- Per-language drift workflows (`rust-drift.yml`) become `language-drift.yml` with a matrix over adapters.

### 8.3 Android

- Single-topic and multi-topic flavours are both Capacitor builds of the same `app/dist`.
- Separate Play/APK apps need distinct application ids, names and icons. Use Gradle `productFlavors` in
  `app/android/app/build.gradle` (one per flavour file), with `applicationId`, `app_name` and launcher icons
  per flavour, generated from the flavour YAML by a small script before `cap sync`. This keeps one
  `android/` project.
- Decision: Brain Nybbles is the only Android app, keeping the existing application id, so no product
  flavours are needed. Only the displayed name changes (update both `capacitor.config.ts` and
  `app/android/app/src/main/res/values/strings.xml`, since `cap sync` does not rewrite `app_name` or
  `title_activity_main`).

### 8.4 Size

Current Rust content bundles are small (all sections are precached today). A multi-topic build precaches
every topic. If that grows past a few MB, precache `topics.json` and the active topic only, and fetch a topic
on "Add a course" with a progress indicator. Not needed for the first two topics.

## 9. Phases

Each phase ends with all tests passing, the Rust app behaving as before, and a commit.

### Phase 1: topic folder and build parameter (refactor, no visible change)

- `git mv content topics/rust`; move `ATTRIBUTIONS.md` generation target to `topics/rust/`.
- `content-build --topic <id>` (default `rust`), output to `app/public/content/rust/` plus `topics.json`.
- `loader.ts` reads `topics.json` and the active (only) topic. Update service worker precache globs.
- Update README, `TODO.agents.md` repo layout, CI paths.
- Check: existing `build.test.ts` and e2e suite pass unchanged.

### Phase 2: language adapter

- Move `tools/rust-verify/` to `tools/languages/rust/`; move rustc-specific code from `verify.ts` and
  `build.ts` (`caseSource` wrapping, `primaryErrorLine`, `shownErrorLine`, `roteCodes`, `ErrorCode`) into
  `adapter.ts` behind the §5.2 interface.
- Language-keyed `code` schema and normalised `{ lang, source }` output (§5.1); rename `.code.rust` to
  `.code.source` in the app.
- `Course.edition` becomes `language.options.edition` in `topic.yaml`.
- Check: verification outcomes identical (the cache keys may change once; outcomes must not). Add one
  `build.test.ts` fixture topic with no adapter that rejects a `spot-bug` exercise.

### Phase 3: topic config and de-Rusting the app

- Add `topic.yaml` and the `Topic` schema (§4). Emit into the manifest.
- Replace every string and constant listed in §2.3 with `useTopic()` lookups or generic defaults; split
  achievements (§6.4); highlighter table (§6.2); runner map (§6.3); experience enum migration (§6.5);
  licences in Settings from topic config.
- Add a guard test: `grep -rniE "\b(rust|ferris|rustacean)\b" app/src` outside the language/runner tables
  and the v1 event/profile `'rust'` migration fallback returns nothing.
- Check: e2e screenshots of the Rust flavour unchanged apart from intended wording.

### Phase 4: per-course progress and the switcher

- Event `course` field, `Progress.courses`, `DERIVED_VERSION` bump, backup v2 with v1 import (§7).
- Topic store, switcher sheet in `TopHud`, "Add a course", per-topic onboarding (§6.5, §6.6).
- Hide the switcher when the flavour has one topic.
- Checks: v1 event-log fold test (§7.3); a two-course fold test (a lesson in each extends one streak; levels
  and mistakes stay separate).

### Phase 5: Brain Nybbles flavour and a second code topic (Bash pilot)

- `flavours/brain-nybbles.yaml` and the Vite plugin (§8.1); rename displayed app name to Brain Nybbles
  (including app UI strings in §2.3 and Android `strings.xml` in §8.3).
- `tools/languages/bash/` adapter:
  - `run`: `bash main.sh` in a fresh temporary directory with a clean environment
    (`env -i PATH=/usr/bin:/bin HOME=<tmp> LC_ALL=C.UTF-8`), stdin piped, a timeout, stdout and stderr
    captured. Supports `expectExitCode` and `expectStderr` for runtime-error exercises (`spot-bug`,
    `decode-error`) that pass `bash -n`. Content is our own and reviewed, so this is isolation from the
    developer's environment, not a security sandbox. ponytail: no bubblewrap/container; add one if
    third-party content is ever accepted.
  - `compile` / `compile-fail`: `bash -n` (syntax check only). Errors have no codes, so `expectErrorMessage`
    is used; `errorLine` parses `main.sh: line N:`.
  - `version()`: first line of `bash --version`. Snippets must avoid output that differs between machines
    (`ls -l` dates, `$RANDOM`, process ids, and GNU vs BSD coreutils quirks such as `uniq -c` leading spaces);
    fixture files are created with `hidden.before`.
  - Background jobs: snippets that print from `&` jobs use `wait` so output order is deterministic.
- `topics/bash/`: one short section, enough to be a useful start, written for this project:
  1. First commands: `echo`, `pwd`, `ls`, `cd`, `cat`, `mkdir`, `touch`, `cp`, `mv`, `rm`, reading `man`/`--help`.
  2. Redirection: `>`, `>>`, `<`, `2>`, `2>&1`, `/dev/null`, here-strings.
  3. Pipes and one-liners: `|`, `grep`, `sort`, `uniq -c`, `wc -l`, `head`/`tail`, `cut`, `tr`, `;`, `&&`, `||`.
  4. Background jobs: `&`, `jobs`, `fg`/`bg`, `wait`, `$!`, `sleep`, `nohup`, Ctrl-C/Ctrl-Z.
- Bash highlighter table; no Playground for Bash at first (tab hidden for that topic).
- This phase is the real test of Phases 1 to 4. Expect to fix leaks found here.

### Phase 6: first non-code topic (pilot)

- Topic: immunology, including the structural biology of immunology (decided 2026-12-02). Add the `figure`
  kinds it needs (§5.4), for example protein structure images or diagrams.
- One section of content using only the generic exercise types.
- Review which exercise interactions are missing for the topic (for example "tap a square" for chess) and
  plan them separately; do not build them speculatively.

### Phase 7 (later): authoring a new topic

- `pnpm topic:new <id>` scaffolds `topics/<id>/` from a template (topic.yaml, course.yaml, one unit).
- A short authoring guide in `plans/03` (or `topics/README.md`) covering topic.yaml fields and adapter
  capabilities.

## 10. Testing

Smallest set that fails if the logic breaks:

- `build.test.ts`: fixture topic without an adapter (rejects code-only exercises); fixture topic with a
  language-keyed `code` field that does not match its adapter (rejected).
- `progress.spec.ts`: v1 event log folds to the same state as before; two-course log keeps per-course state
  separate and the streak shared.
- `repo` backup test: v1 backup imports into v2.
- Guard test for Rust strings in `app/src` (Phase 3).
- e2e: existing suite against the Rust flavour; one switcher test against the multi-topic flavour.

## 11. Risks

| Risk | Mitigation |
|---|---|
| Existing users lose progress on upgrade | Keep DB name; `course` defaults to `rust`; v1 fold test; backup v1 import |
| Abstraction shaped only by Rust, breaks on the second topic | Bash pilot in Phase 5 before any non-code topic; expect adapter interface edits there |
| Achievement ids renamed, losing earned state | Keep stored ids, change only display titles |
| Multi-topic precache grows | Lazy per-topic fetch (§8.4) when needed |
| Android flavours add build complexity | Defer product flavours until a second app is actually published |
| Topic strings drift (a new screen hard-codes "Rust") | Phase 3 guard test runs in CI |

## 12. Decisions (2026-12-02)

1. **Delivery**: the multi-topic app is the main app (web and Android). With one topic configured, the
   switcher is hidden and it behaves as a single-topic app; no separate standalone builds are planned now.
2. **Name**: the multi-topic app is called **Brain Nybbles**. Web path, storage name and Android app id stay
   as they are, so existing users keep their progress and installs update in place.
3. **Second topic**: shell scripting in Bash, starting with basic commands, redirection, one-liners and
   backgrounding. Short to begin with. The first non-code topic is immunology, including its structural biology.
4. **Hearts and gems**: shared across topics (as are streak and daily goal).
5. **Content location**: topic packs live in this repo for now.
