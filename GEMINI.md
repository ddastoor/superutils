# SuperUtils — Agent Entrypoint & Headless Ubuntu Server Runbook

> **Authoritative specification:** [`CLAUDE.md`](CLAUDE.md) is the single source of truth for product rules, coding conventions, architecture, WASM-first Standing Rule #1, testing Standing Rule #2, per-tool specifications, and approved CSP data hosts. **Do not duplicate `CLAUDE.md` here.** Read in this order:
> 1. [`CLAUDE.md`](CLAUDE.md) (standing rules & architecture)
> 2. [`docs/AGENT-HANDOFF.md`](docs/AGENT-HANDOFF.md) (active task queue & technical traps)
> 3. [`docs/RESUME.md`](docs/RESUME.md) (chronological sync log — newest at top)
> 4. [`todo.md`](todo.md) and [`docs/potentials.md`](docs/potentials.md) (never start open `todo.md` items unasked)

---

## Headless Ubuntu Server Environment (`Ubuntu 26.04.1 LTS`, x86_64)

This development server has **no GUI desktop (`DISPLAY` / `WAYLAND_DISPLAY` unset)** and **no passwordless `sudo`**. Every build, browser test, accessibility scan, and screenshot runs headlessly from the terminal.

### Required Shell Environment (Non-Interactive Shells)
Because `~/.bashrc` exits early for non-interactive shells before adding user-space binaries to `PATH`, prefix every shell command with:
```bash
export PATH="/home/dastoor/.local/node/bin:/home/dastoor/.local/jdk-21/bin:/home/dastoor/.local/bin:$PATH"
export YTDLP_PYTHON="/home/dastoor/.local/share/superutils-venv/bin/python"
export EPUBCHECK="/home/dastoor/.local/epubcheck/epubcheck.jar"
```

### Provisioned User-Space Toolchain (Reboot-Safe, `package.json` Untouched)
- **Node.js & npm:** `/home/dastoor/.local/node/bin/node` (`v22.24.0`), `npm` (`10.9.9`).
- **Playwright & Headless Chromium:** `playwright@1.66.1` installed in `/home/dastoor/node_modules` (resolved automatically via `createRequire(import.meta.url)('playwright')` across `npm ci` runs and reboots without modifying `package.json`), paired with `~/.cache/ms-playwright/chromium-1260` (`Chromium 161.0.8219.4`, all shared libraries verified present via `ldd`, default sandbox enabled).
- **Reference Verifiers:**
  - `yt-dlp` (`2026.12.12`) in `/home/dastoor/.local/share/superutils-venv` (`uv` at `~/.local/bin/uv`; `YTDLP_PYTHON` enables all 325 checks in `tests/unit/ytcmds.test.mjs`).
  - Static `ffmpeg` & `ffprobe` (`6.1.1`) in `/home/dastoor/.local/bin/` (matches the 6.1 reference expectations in `ffjobs`, `ffjobs2`, `slides`, and `ytcmds`).
  - OpenJDK `21` (`~/.local/jdk-21`), W3C `epubcheck` (`~/.local/epubcheck/epubcheck.jar`), `pdftotext` (`26.01.0`), `gpg` (`2.4.8`), Zig `0.17.1` (`/home/dastoor/.local/bin/zig` for `wasm/*/build.sh`), and authenticated `gh` CLI.

---

## Standard Verification & Release Workflow

1. **Build & Typecheck:**
   ```bash
   npx tsc --noEmit && npm run build
   ```
2. **Unit Suites** (targeted per Standing Rule #2; full 214 suites only when owner asks):
   ```bash
   node tests/unit.mjs <suite-names...>
   ```
3. **Headless Playwright E2E Suites** (always serves `dist/`):
   ```bash
   E2E_CONCURRENCY=4 node tests/e2e.mjs <suite-names...>
   ```
4. **8-Viewport Responsive, Geometry, Scroll & Visual Baseline Audit** (`320×640`, `360×800`, `390×844`, `430×932`, `768×1024`, `1024×768`, `1365×900`, `1920×1080`):
   ```bash
   node tests/responsive-audit.mjs <route-ids...>                # targeted check (light)
   node tests/responsive-audit.mjs --theme dark <route-ids...>   # targeted check (dark)
   node tests/responsive-audit.mjs --shots                       # update external PNG baselines
   node tests/responsive-audit.mjs --compare <route-ids...>      # pixel-diff vs saved baselines
   ```
   All screenshots, traces, and HTML/JSON reports are saved **outside Git** under `/home/dastoor/.cache/superutils-test-artifacts/` (override with `SUPERUTILS_ARTIFACTS_DIR`).
5. **UI & Edge-Case Quality Gate (Owner Rule, 21 Dec 2026):**
   - Include exhaustive edge-case tests (empty, malformed, boundary values, mismatched inputs, large batches).
   - Verify UI geometry in real headless browsers: zero horizontal page overflow, zero clipped or cut-in-half controls, zero overlapping interactive elements, and automatic horizontal/vertical scrolling when dynamic content is added.
6. **Git & GitHub Releases (Owner Rule, 21 Dec 2026):**
   - Make all changes directly on `main`, commit, push to `origin/main` (triggers `.github/workflows/pages.yml`), and publish a new GitHub Release with an incremented SemVer tag (`v1.0.0`, `v1.1.0`, …) via `gh api repos/ddastoor/superutils/releases`.
   - Never force-push, never commit temporary test artifacts, and never include model identifiers anywhere in the repository.
7. **Program Builder Desktop — Video Tutorials & Tooltips Sync (Owner Standing Rule, 23 Dec 2026):**
   - Whenever any user-facing functionality, button, menu option, screen, or workflow changes in **Program Builder Desktop** (`desktop/program-builder/`), you **MUST** update the affected lesson(s) in `desktop/program-builder/scripts/generate-tutorials.mjs`, bump their `rev` number in `DESKTOP_TUTORIAL_CATALOG` (`src/lib/program-desktop.ts`), regenerate those lesson(s) (`--lessons N,M`), visually verify frames, and re-upload the refreshed `.mp4` + `tutorials.json` to GitHub Release **`program-builder-tutorials`** in the same release cycle.
   - Every new button, menu option, tab, input, or modal control added to Program Builder Desktop **MUST** carry a clear, plain-English `data-tip` explanation (enforced by `desktop/program-builder/tests/e2e.mjs`).
