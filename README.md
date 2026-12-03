# Brain Nybbles

Learn in bite-sized daily lessons. A mobile-first, offline-capable PWA with a Duolingo-style path,
streaks and exercises built for reading, predicting, assembling and fixing code. The courses are Rust and
the Bash shell; with more than one topic, a course switcher appears in the top bar.

Hosted at <https://pansapiens.github.io/code-nybbles/>. Not an official Rust project.

- Design and roadmap: [`plans/`](plans/)
- Implementation progress: [`TODO.agents.md`](TODO.agents.md)
- Writing course content: [`docs/`](docs/) (`mkdocs serve` to browse), and the agent skill in
  [`skills/brain-nybbles-new-topic/`](skills/brain-nybbles-new-topic/)

## Development

Requires Node 24 and pnpm 10. Content verification needs Rust (rustup) and Bash.

```sh
pnpm install
pnpm content:build       # validate topics/<id>/, verify every snippet, write app/public/content/<id>/
                         # (the flavour's topics; one topic: pnpm content:build --topic bash)
pnpm dev                 # dev server at http://localhost:5173/code-nybbles/
pnpm test                # unit tests (all workspace packages)
pnpm type-check
pnpm build               # content build + type-check + production build to app/dist
```

`pnpm content:check` validates content without compiling snippets. Snippets are compiled with the toolchain
pinned in `tools/languages/rust/rust-toolchain.toml` (rustup installs it on first use). If linking fails because
the `cc` on your PATH can't link Rust's std (for example a conda/micromamba gcc), point it at the system
compiler: `export RUST_VERIFY_LINKER=/usr/bin/gcc`. Bash snippets run with the system `bash` in a scratch
directory with a clean environment (`tools/languages/bash/adapter.ts`). Expected output follows GNU coreutils, as
on Linux and in CI; on macOS, `brew install coreutils` and the adapter puts the GNU tools first on its PATH.

A flavour file (`flavours/brain-nybbles.yaml`) sets the app's name, description, base path and topics.
`FLAVOUR=<name>` picks another file in `flavours/` for both the content build and the app build.

In `app/`:

```sh
pnpm test:e2e            # Playwright against the production build (mobile + desktop Chromium)
pnpm lint && pnpm lint:style
pnpm type-check
```

The dev server has a component gallery at `/code-nybbles/dev/components`.

## Android

The Android app is the same Vue build wrapped with Capacitor (`app/android/`), with native haptics and local
reminder notifications (set in Settings, or during onboarding).

Needs JDK 21 (Gradle 8.14 does not run on newer JDKs) and the Android SDK; Gradle downloads missing SDK platforms.

```sh
pnpm content:build
cd app
pnpm build:android       # build with base "/" and copy into app/android (cap sync)
export ANDROID_HOME=~/Android/Sdk JAVA_HOME=/path/to/jdk-21
cd android && ./gradlew assembleDebug     # or: pnpm exec cap open android
```

The debug APK is written to `app/android/app/build/outputs/apk/debug/app-debug.apk`.

A tag such as `v0.1` runs the same build in CI and attaches `code-nybbles-v0.1.apk` to that GitHub release. It is a debug APK (installable, not Play Store signing). `v0.1` is version name `0.1` and version code `100`.

## Layout

| Path | Contents |
|---|---|
| `app/` | Vue 3 + Vite + TypeScript PWA |
| `app/src/domain/` | Pure TypeScript game rules (streak, XP, economy, SRS, grading), no framework imports |
| `app/src/db/` | Dexie (IndexedDB) schema |
| `tools/content-build/` | Content zod schema (shared with the app), validation, cross-checks, JSON bundles, snippet verification |
| `tools/languages/<lang>/` | Language adapters: how snippets are checked and run (Rust: pinned toolchain) |
| `flavours/` | App builds: name, description, base path, topics |
| `topics/<id>/` | One topic's course content (YAML + Markdown), licence and attributions (plans/04) |

## Licence

App code, tools and Rust code snippets: MIT OR Apache-2.0 ([`LICENSE-MIT`](LICENSE-MIT),
[`LICENSE-APACHE`](LICENSE-APACHE)). Lesson content: CC BY-SA 4.0 ([`topics/rust/LICENSE`](topics/rust/LICENSE),
[`topics/bash/LICENSE`](topics/bash/LICENSE)).
