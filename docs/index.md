# Brain Nybbles authoring

Brain Nybbles is a mobile-first PWA of short daily lessons. Each course is a **topic**: a directory under
`topics/<id>/` of YAML and Markdown that `tools/content-build` validates, verifies and compiles into JSON
bundles the app loads.

These pages explain how to write a topic. They are written so a person or a coding agent can follow them;
an agent skill that points here is in `skills/brain-nybbles-new-topic/`.

| Page | Covers |
|---|---|
| [New topic walkthrough](authoring/new-topic.md) | Directory layout, every config file, ids, building and previewing |
| [Exercise types](authoring/exercises.md) | Each exercise type, with a YAML example and its build checks |
| [Code topics and verification](authoring/code-topics.md) | `language:`, snippet verification, guidebook code blocks, Code Reads and Builds |
| [Style and review](authoring/style.md) | Voice, lesson shape, limits and the review checklist |

## Where things live

| Path | What it is |
|---|---|
| `topics/<id>/` | One topic's content |
| `tools/content-build/schema.ts` | The zod schema: the single source of truth for every field |
| `tools/content-build/build.ts` | Cross-checks (errors and warnings) and the CLI |
| `tools/languages/<lang>/adapter.ts` | How code in a language is checked and run (`rust`, `bash`) |
| `flavours/brain-nybbles.yaml` | Which topics the app is built with |
| `skills/brain-nybbles-new-topic/template/` | A small topic that builds cleanly, to copy |
| `plans/03-content-format-and-exercises.md`, `plans/04-multi-topic.md` | Design notes behind the format |

## Worked examples in the repo

| Example | Path |
|---|---|
| Non-code topic (minimal) | `skills/brain-nybbles-new-topic/template/` |
| Short code topic (Bash, one section) | `topics/bash/` |
| Full code topic (Rust, five sections, Code Reads, Builds, memory diagrams) | `topics/rust/` |

## Commands

Run from the repo root. Requires Node 24 and pnpm 10; code topics also need their language's tools.

```sh
pnpm content:check --topic <id>   # validate only, no snippet runs, writes nothing
pnpm content:build --topic <id>   # validate, verify every snippet, write app/public/content/<id>/
pnpm content:build                # build every topic in the flavour
pnpm dev                          # dev server at http://localhost:5173/code-nybbles/
```
