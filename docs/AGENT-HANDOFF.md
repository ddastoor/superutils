# SuperUtils — hand-off guide & active queue (updated 31 Dec 2026)

On 21 Dec 2026, development transitioned cleanly to the owner's headless Ubuntu `26.04.1 LTS` server (`GEMINI.md`).
**Completed through 31 Dec 2026:** headless testing & reference verification setup (`playwright@1.66.1`, `Chromium 161`, `yt-dlp 2026.12.12`, static `ffmpeg 6.1.1`, `epubcheck`, `zig 0.17.1`), full `214`-unit + `301`-e2e baseline, 8-viewport responsive audit (`v1.0.0`), YouTube Clip (`#22–#24`, `v1.1.0`), all 9 FFmpeg Creator Sets (`#25–#33`, `v1.2.0`–`v1.10.0`), and **Program Builder Desktop `v1.0.32` (`v1.62.0`)** (Standalone Security-Hardened Cloud Concert Relay `server/concert-relay/` + full Desktop Cloud Relay integration replacing local-LAN Wi-Fi remote: Dad's 1:1 Operator Phone Remote w/ 6-digit PIN + Live Audience Concert Cards Broadcast w/ Guest Code & configurable max 50 guests, zero video/audio streaming, SIM-dongle cellular disconnect immunity, Settings Section 8 w/ encrypted `safeStorage` Admin Secret, Live Relay QRs modal + Door Flyer print + WhatsApp link/code integration, refreshed Core Guide `#5` `rev: 7`, `.btn.ok:hover` contrast fix, and Mumbai/INR/UPI setup runbook `docs/CONCERT-RELAY-GCP-SETUP.md`; plus prior `v1.0.31` multi-card Video side-card slideshows & live edge toggle, `v1.0.30` Concert Mode overhaul closing `todo.md #46–#50`, `v1.0.29` Hybrid Stream-Copy slideshow engine, `v1.0.28` strict 1-clip rewrite, and 33 synced Ananya-voiced HD tutorials).
**Exact next step (Resume Point — Live GCP `e2-micro` Relay Setup In Progress!):**
1. **Owner's live Google Cloud VM is ALREADY created and running (Part A 100% DONE!):**
   - Project: `concert-relay-mumbai` (linked to India INR UPI billing account `Concert Relay INR`, ₹1,000 manual UPI credit active, India Tax status `Unregistered individual` Accepted, ₹100 monthly budget alert active).
   - VM: `concert-relay` in **`us-west1-a`** (Oregon — live-measured fastest Always Free region from Mumbai at ~230 ms RTT), `e2-micro`, **`Ubuntu 26.04 LTS Minimal` (`x86/64`)**, **`30 GB Standard persistent disk`** (`pd-standard`), HTTP + HTTPS allowed, attached Static IPv4 **`136.67.232.36`** (`concert-relay-ip`, Premium tier).
2. **Continue right at Part B & Part C tomorrow:**
   - **Part B:** In VPC Firewall (`concert-relay-mumbai`), edit `default-allow-ssh` from `0.0.0.0/0` → **`35.235.240.0/20`** (Google IAP only).
   - **Part C:** Click **SSH** on `concert-relay` (`136.67.232.36`) and run the Ubuntu 26.04 LTS hardening & install blocks (`nodejs npm` directly from Ubuntu 26.04 + official Caddy `v2.10+` Cloudsmith repo, `UFW`, `Fail2Ban`, unprivileged `concert-relay` user, clone & `npm test` 11/11, generate 256-bit `RELAY_ADMIN_SECRET`, hardened `systemd` unit, Caddy `profile shortlived` IP TLS 1.3 for `https://136.67.232.36`, verify `curl https://136.67.232.36/healthz` & live Mumbai ping).
   - **Part D:** Connect Program Builder Desktop `v1.0.32` (`Settings → 8. Live Concert Cloud Relay`) → `Test Connection` → test Operator Remote & Audience Live Cards on real phones! (After 48h, check Billing Reports SKU breakdown; if External IPv4 bills ~₹13/day and owner wants literal ₹0/mo, optionally switch to Zero-IPv4 Cloudflare Tunnel.)
3. **Parked Plans (awaiting owner approval — never start unasked):** Google Account + Sign-In Gated Ad-Free YouTube Native Preview + Lightweight Cloud Backup + Mom's Concert Laptop One-Time Share Code; Chromebook & Googlebook OS (Intel `amd64` + ARM `arm64`); and 2 remaining open `todo.md` items (`#45` Smart Lobby Music Picker, `#51` Lobby Music DAG).
`CLAUDE.md` remains the authoritative spec and wins wherever files differ.

---

## 0. Read this first (the first ten minutes)

1. **Read in this order:** `CLAUDE.md` (the spec, the standing rules at its top, every tab as built) → **this file** → the top section
   of `docs/RESUME.md` (the running log; newest at the top) → `docs/HANDOFF.md` (how the e2e suites are written, UI facts the
   locators depend on, traps, machine setup) → `todo.md` (the owner's own list) → `docs/potentials.md` (the app backlog).
2. **The message the owner uses to start a new session:**
   > Continue building SuperUtils. Check out `main` (keep committing and pushing to main — I allow it), read CLAUDE.md,
   > docs/AGENT-HANDOFF.md and docs/RESUME.md, and carry on from "Next steps".
3. **Where work goes:** everything is committed and **pushed to `main`** (the owner's standing permission since 26 Nov 2026). The
   site is published from `main` by `.github/workflows/pages.yml` (build + unit suites → GitHub Pages, deploy wait 30 min). Push
   after every meaningful step (STANDING RULE #3); the owner can be cut off at any moment.
4. **Commits:** end every commit message with the attribution lines your own session's instructions give (a `Co-Authored-By:`
   line and a `Claude-Session:` link). No model identifiers anywhere in the repository. **No pull request unless the owner asks.**
   GitHub only through `gh api` REST where `gh` exists (porcelain and GraphQL are refused in these sessions).
5. **First action of the next session:** confirm with the owner which `docs/potentials.md` track to build next (recommended: Group 2 non-CSP apps **#243 Altitude & Trek Helper** + **#161 Auto & Taxi Fare Meter**, section 5). (`todo.md` has zero open items — `#42` closed 21 Dec 2026 at the owner's word; YouTube `#22–#24` and all FFmpeg Creator Sets `★ A–D` + `E–I` `#25–#33` are finished and released through `v1.10.0`.)
6. **Owner decisions confirmed on 21 Dec 2026:**
   - All 12 flagged Dec 17–19 utilities (`colorpick`, `objectcount`, `medicine`, `meter`, `vehicle`, `sudoku`, `stockcount`, `qrhunt`, `lightning`, `wikinear`, `sundial`, `loctest`) are **confirmed `PC + mobile` (`'both'`)**.
   - `#164 Qibla` has been pruned from `docs/potentials.md` Group 2.
   - Every owner-requested change goes directly on `main`, is pushed to `origin/main`, and gets a new incremented GitHub Release tag (`v1.0.0`, `v1.1.0`, …).
   - Every test suite must cover exhaustive edge cases plus headless UI layout geometry (no cut-in-half/clipped/overlapping controls; clean automatic horizontal and vertical scrolling on dynamic content).
   - **Program Builder Desktop Tutorial & Tooltip Standing Rule (23 Dec 2026):** Whenever Program Builder Desktop functionality changes, update the affected lesson(s) in `desktop/program-builder/scripts/generate-tutorials.mjs`, bump `rev` in `DESKTOP_TUTORIAL_CATALOG`, regenerate affected `.mp4` files with `--lessons ...`, visually verify frames, and re-upload to GitHub Release `program-builder-tutorials`; every new UI control/menu item must include a plain-English `data-tip` tooltip.

---

## 1. The project in one screen

- **SuperUtils** — repo `ddastoor/utils`, live at **https://ddastoor.github.io/utils/**. A static, stateless single-page app of
  in-browser utilities for PCs (Chrome on Windows and Linux, X11 and Wayland) and phones (Android Chrome, iPhone Safari). No
  backend, no accounts, no analytics; user files never leave the device; every library, WebAssembly module, model and font is
  served from the site itself (never a CDN). Data from public APIs is allowed only for hosts the owner approved (CSP
  `connect-src`; list in CLAUDE.md §3a "Approved data APIs"; `tests/e2e/no-external.e2e.mjs` enforces it).
- **Size:** 287 tabs in 11 categories — 193 PC + mobile, 78 PC only, 16 mobile only (`docs/TOOLS.md`, generated by
  `npm run docs` from `src/registry.ts`). The deployed site is **≈ 746.3 MB (724 MiB) of GitHub Pages' 1 GB cap (≈ 253.7 MB of room)**.
- **Stack:** Vite + TypeScript, no UI framework (`src/ui.ts` helpers), hash routing (`#/<tab-id>`), one lazy chunk per tab
  (`src/registry.ts`), engines loaded on first use and released on leave (`src/lifecycle.ts`). Our own WebAssembly lives in
  `wasm/<name>/` (Zig for C, cargo for Rust; built files committed in `src/wasm/bin/`). Third-party engines are vendored by
  `scripts/vendor.mjs`; ML models are fetched at build time by `scripts/fetch-assets.mjs` (SHA-256 pinned in `scripts/assets.json`).
- **Tests:** `node tests/unit.mjs [names…]` (all unit suites in one process) and `npm run build && E2E_DIST=dist node tests/e2e.mjs
  [names…]` (Playwright with the pre-installed Chromium). **Run only the suites a change needs; the full suites only when the owner
  says so** (STANDING RULE #2). CI runs build + all unit suites on every push to main.

---

## 2. EXACTLY where the work stopped — the YouTube Clip creator upgrade (task #23 of 33)

### 2.1 What the owner asked for (20 Dec 2026)

The owner asked for real content-creator uses of the **YouTube Clip** tab (e.g. "split the video into 20-minute chunks with a
remainder … or enter the number of chunks … show me one by one all the appropriate YouTube downloader CLI commands … Any more nice
things you can do?") and then the same for the **FFmpeg** tab, and answered both brainstorms with **"Build all of it"**, in this
order: **the YouTube set → the ★ FFmpeg picks (A – D) → the rest of FFmpeg (E – I)**. This directive is the **current top
priority** — ahead of the potentials.md backlog (section 5).

The YouTube tab **only writes commands** — the owner runs yt-dlp (and ffmpeg) on his own PC. The page fetches nothing (a web page
cannot download from YouTube: CORS) and the CSP is unchanged. "Record in this browser" (the youtube-nocookie.com player recorded
through Region Capture) and the "Get yt-dlp" card are kept as they were.

### 2.2 Done and pushed

| Commit | What |
|---|---|
| `31f7f43` | RESUME: the plan and the whole scope (docs/RESUME.md, top section). |
| `faba283` | **The command engine** `src/lib/ytcmds.ts` (no DOM) and `parseLink` in `src/lib/ytclip.ts`. Unit `tests/unit/ytcmds.test.mjs` (325 checks with yt-dlp present, 196 without) and `ytclip` (41) — **all green**. The checker `tests/lib/ytdlp_check.py` runs every yt-dlp command through **yt-dlp's own** option parser, output templates, download ranges, match filters and format sorter. |
| `56b70c8` | **The new tab UI** `src/tools/youtube.ts` + `src/tools/youtube.css` (+ `src/icons-tabs.gen.ts`). Builds clean, `tsc` clean, no console errors; looked at in screenshots (clip, parts, vertical). |

**The engine (`src/lib/ytcmds.ts`):**
- 15 jobs in 6 groups (`JOB_GROUPS`): Clips — `clip`, `clips` (a list of times / a chapter list from a description / ranges),
  `around` (seconds before/after a moment), `vertical` (9 : 16 for Shorts/Reels/TikTok: crop, blurred copy or bars; optional
  burned-in captions); Split a long video — `parts` (by length with the remainder, or by number; one download per part, or download
  once + ffmpeg's segment muxer), `chapters` (`--split-chapters`); The whole video — `whole` (video, or sound: MP3 best/320/192, M4A
  or Opus as YouTube has it, WAV); Text, pictures and details — `subs`, `thumb`, `frame` (a still at a moment), `info` (description,
  .info.json, comments none/top 100/all); Many videos — `playlist` (items, archive), `channel` (videos/shorts/streams, newest N, since
  a date, archive), `many` (links pasted with words round them); Check first — `check` (`-F`, length, `--list-subs`; a playlist's or
  channel's videos listed).
- `Save` options shared by all jobs; `relevant(job, save, input)` says which ones a job takes (the UI shows only those): what
  (video/sound), video quality cap, editor-friendly H.264+AAC (≤ 1080p), sound format, exact cuts (`--force-keyframes-at-cuts`),
  SponsorBlock (cut / cut more / mark as chapters), embed details (title, chapters, thumbnail), cookies from a browser, file names
  (title / date + title / a folder per channel).
- `plan(job, input, save)` → `{ cmds: [{ tool, args, label }], notes, problem?, files? }`; `line(cmd)` → the command as typed
  (`quote()`: plain only for shell-safe characters — no comma (PowerShell), no leading `=` (zsh) — else double quotes; it throws on
  a `"`); `safeLabel()` makes typed labels safe for file names and every shell; `shScript(plan, title)` (bash: `set -euo pipefail`,
  finds yt-dlp or `./yt-dlp_linux|_linux_aarch64|_macos`, checks ffmpeg when needed, a Deno note) and `batScript(plan, title)`
  (cmd: every `%` doubled, CRLF, `chcp 65001`, `"%Y%"` / `"%F%"`, `if errorlevel 1 goto failed`, `pause`); `parseClipList`,
  `parseLinks`, `needsFfmpeg`, `verticalFilter`.
- Facts found and handled (keep them): `--embed-metadata` alone embeds the **whole** video's chapters into a clip → clips get
  `--no-embed-chapters`; a cut every N s on a file slightly longer than N × parts makes a sliver part → once-and-split with the length
  known lists the cuts (`-segment_times`); burned-in captions need the exact cut (forced, with a note); `-x` without `-f` uses
  `bestaudio/best`; yt-dlp stores `--audio-quality 320K` as `'320'`; with `download=False` yt-dlp still runs post-processors that
  call SponsorBlock — the checker passes `postprocessors=[]`.

**The tab (`src/tools/youtube.ts`), as built in 56b70c8:**
- Card "YouTube link": one box (aria-label **"YouTube link"**) for a video, a playlist or a channel (@handle); the line under it
  (`.yt-linkline`) says what was read. Pasting a playlist or channel while a job for something else is chosen **switches the job**
  (said in the line).
- Card "What to make": quick choices (buttons) — *Shorts clip (9 : 16)*, *Podcast as MP3*, *1080p for editing*, *Split into
  20-minute parts*, *Split by chapters*, *Subtitles as text*, *Keep a channel in step* (a quick choice resets Save as to its
  defaults, keeping the browser sign-in and file names); the job box (label **"Job"**, a `<select>` with `<optgroup>`s); the job's
  own fields. Start and End (aria-labels **"Start time"**, **"End time"**) take a time **or a YouTube link copied at that moment**
  (same video id; another video or a link without `t=` is refused in words); Start defaults to the link's own `t`. The times line
  (`.yt-times`) reads e.g. `Video dQw4w9WgXcQ · from 1:02 to 1:30 (0:28)`.
- Card "Save as": only the options `relevant()` allows (fields in a grid, switches under them).
- Card "Commands — run them on your computer": the plan's problem (`.yt-problem`; a prompt such as "Paste…"/"Enter…" as an info
  note, a mistake as a warning), the numbered commands (`ol.yt-cmds > li.yt-cmd`, label `.yt-cmd-label`, text `pre.yt-cmd-line`,
  a Copy button per command named **"Copy command N"**), **Copy all N commands / Copy the command**, **Script for Linux / macOS
  (.sh)**, **Script for Windows (.bat)** (files `youtube-<job>-<id|list|channel>.sh/.bat`), **Save links.txt** (job "many" with more
  than 30 links), the notes (`.yt-notes`), "Then, with the file on your computer:" links to this site's tabs (`#/video`, `#/gif`,
  `#/faceblur`, `#/bestshot`, `#/lecture`, `#/ffmpeg`; sound → `#/noise`, `#/pitch`, `#/audio`; subtitles → `#/subsync`; pictures →
  `#/image`, `#/caption`, `#/socialsizer`), and the install / Deno / "HTTP 403" notes.
- Card "Or record the clip in this browser": only for the `clip` job with a valid clip; the recording code is unchanged from before.
- Card "Get yt-dlp — the newest version, from GitHub": unchanged (`src/lib/ytdlp.ts`).
- Everything typed is kept in module memory while the page is open (`memo`); nothing is stored.

### 2.3 Status (21 Dec 2026) — COMPLETE (`v1.1.0`)
- **(a) `tests/e2e/youtube.e2e.mjs` rewritten (`100/100` checks passing)** covering all 15 jobs, all 7 presets, exhaustive edge cases, `.sh`/`.bat`/`links.txt` downloads, clipboard copy, fake-player Region Capture recording & blob cleanup, dynamic UI geometry/scrolling (`1280×1000` & `768×1024`), WCAG 2.2 A/AA light & dark, and phone PC-only notice (`390×844` & `320×640`).
- **(b) Docs, metadata & sweeps complete:** `src/registry.ts`, `src/keywords.ts`, `tests/search-cases.mjs`, `docs/TOOLS.md` (`npm run docs`), `CLAUDE.md` (§3 + §3a), `docs/WASM-AUDIT.md` `#262`, `GEMINI.md`, `README.md`, `docs/potentials.md`, and `docs/RESUME.md` updated and verified.
- **(c) Next:** Task `#25` onwards — the FFmpeg creator set (section 3 below).

*(Original §2.3 rewrite checklist archived in Git commit `512c99b`.)*

<details><summary>Archived §2.3 checklist</summary>

**(a) Rewrite `tests/e2e/youtube.e2e.mjs` — it still tests the OLD UI and FAILS now.** Keep from the old suite: the fake
youtube-nocookie.com player (`FAKE`, routed with `page.route`), the "Download latest yt-dlp" link checks (Linux `yt-dlp_linux`,
Windows and macOS user agents, the seven "Other systems" files, no GitHub request, `rel`/`referrerpolicy`), the recording of 2 → 5 s
(≈ 3 s, the player driven by postMessage: mute, seekTo, playVideo, pauseVideo, unMute; the crop label), "another video → Load the
player again", "the same video at other times keeps its player", no page errors, and the blob release (`released(page, 'youtube')`).
Replace the old command checks with these (open the page with `permissions: ['clipboard-read', 'clipboard-write']`; read the clipboard
with `navigator.clipboard.readText()` and turn `\r\n` into `\n`; `download(page, click)` returns a path ending in the file's name):

- Nothing pasted: `.yt-problem` says "Paste a YouTube video link first." as an info note; no `.yt-cmd`; no Copy / script button
  visible; and **no request to youtube-nocookie.com** before "Load the player".
- `YouTube link` = `https://youtu.be/dQw4w9WgXcQ?t=62` → `.yt-linkline` "A video — dQw4w9WgXcQ, at 1:02"; `.yt-times` asks for the end.
- `End time` = `https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s&si=abc` → `.yt-times` exactly
  `Video dQw4w9WgXcQ · from 1:02 to 1:30 (0:28)` and the one command exactly:
  ```
  yt-dlp --download-sections "*62-90" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s [1.02-1.30].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  ```
  "Copy command 1" puts exactly that on the clipboard. The commands card holds `DenoLand.Deno`, `403`, `yt-dlp -U` and
  `No supported JavaScript runtime`.
- `End time` = a link of another video (`https://youtu.be/aaaaaaaaaaa?t=90`) → a warning "…is for another video", no commands; a
  link without `t=` → "…has no time in it…"; `1:00` → "The end must be after the start."; Start `1:02:03` + End `3725.5` →
  `Video dQw4w9WgXcQ · from 1:02:03 to 1:02:05.5 (0:02)`.
- Save as → radio "Sound only" (with Start empty, End `1:30`):
  `yt-dlp --download-sections "*62-90" -x --audio-format mp3 --audio-quality 0 -o "%(title)s [1.02-1.30].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"`;
  "Sound format" visible, "Video quality" hidden.
- Quick choice "Podcast as MP3" → job `whole`, "Sound only" pressed, "Embed the details…" checked, command
  `yt-dlp -x --audio-format mp3 --audio-quality 0 --embed-metadata --embed-chapters --embed-thumbnail -o "%(title)s.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"`.
  Then "1080p for editing" → `yt-dlp -S "vcodec:h264,res:1080,acodec:aac" --merge-output-format mp4 -o "%(title)s.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"`
  (no embed flags left over — the quick choice resets Save as).
- "Split into 20-minute parts": without the length → an info prompt to enter it **and** one command (`--print "%(duration_string)s  %(title)s"`);
  "The video’s length" = `1:02:05` → 4 commands, the first and last:
  ```
  yt-dlp --download-sections "*0-1200" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s - part 01 of 04 [0.00-20.00].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  yt-dlp --download-sections "*3600-inf" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(title)s - part 04 of 04 [1.00.00-1.02.05].%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  ```
  note "4 parts — the last is the remainder, 2:05. …"; "Copy all 4 commands" gives the four lines; the .sh download
  (`…youtube-parts-dQw4w9WgXcQ.sh`) starts `#!/usr/bin/env bash`, holds `set -euo pipefail` and each line with `"$Y"` in place of
  `yt-dlp`; the .bat (`…youtube-parts-dQw4w9WgXcQ.bat`) has CRLF line ends, `chcp 65001`, `"%Y%" --download-sections "*0-1200"` and
  `-o "%%(title)s - part 01 of 04 [0.00-20.00].%%(ext)s"`, and `if errorlevel 1 goto failed` after each command.
  By number 3 → `*0-1241.67`, `*1241.67-2483.33`, `*2483.33-inf`. "Download once, then split with ffmpeg" (by number 3) →
  `yt-dlp -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "dQw4w9WgXcQ.%(ext)s" "https://www.youtube.com/watch?v=dQw4w9WgXcQ"` and
  `ffmpeg -hide_banner -y -i dQw4w9WgXcQ.mp4 -map "0:v?" -map "0:a?" -c copy -f segment -segment_times "1241.67,2483.33" -reset_timestamps 1 -segment_start_number 1 "dQw4w9WgXcQ part %02d.mp4"`.
- A playlist link (`https://www.youtube.com/playlist?list=PLabcdefghijklmnop`) while job `clip` → the job switches to "A playlist"
  (the line says "switched to “A playlist”"), command
  `yt-dlp -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(playlist_title)s/%(playlist_index)03d - %(title)s.%(ext)s" "https://www.youtube.com/playlist?list=PLabcdefghijklmnop"`.
- `@somechannel` → "A channel’s videos": `yt-dlp -I ":10" -S "res,ext:mp4:m4a" --merge-output-format mp4 -o "%(channel)s/%(upload_date>%Y-%m-%d)s %(title)s.%(ext)s" "https://www.youtube.com/@somechannel/videos"`;
  "Keep a channel in step" → `yt-dlp --download-archive archive.txt -S … "https://www.youtube.com/@somechannel/videos"` (no `-I`).
- "Many links at once" with `Part 1: https://youtu.be/dQw4w9WgXcQ` / `not a link` / `<https://www.youtube.com/watch?v=aaaaaaaaaaa>`
  → one command with both watch URLs, note "Left out (not a YouTube link): “not a link”."
- "Check first" (a video) → three commands: `yt-dlp -F …`, `yt-dlp --print "%(duration_string)s  %(title)s" …`, `yt-dlp --list-subs …`.
- "Shorts clip (9 : 16)" with captions on (a "Captions language" box appears, `en`) → three commands: the captions
  (`--write-subs --write-auto-subs --sub-langs en --convert-subs srt --skip-download -o "dQw4w9WgXcQ.%(ext)s"`), the clip with
  `--force-keyframes-at-cuts` (`-o "dQw4w9WgXcQ-clip.%(ext)s"`), and the ffmpeg step ending `"dQw4w9WgXcQ vertical [1.02-1.30].mp4"`;
  note "With captions the clip is cut exactly…".
- The "Then" links: `href="#/video"` etc.; the record card hidden for every job but `clip`; the link and the job kept after
  leaving for another tab and coming back.
- WCAG: run axe in both themes the way the other suites do (`tests/e2e/a11y.e2e.mjs` covers every page; a tab suite may call axe
  itself — see e.g. `tests/e2e/trainalarm.e2e.mjs`), and on a phone the tab shows its "PC only" note (`_pconly.mjs`).

All exact strings above come from the engine itself (computed 20 Dec 2026) — if one differs, find out which side is wrong
(STANDING RULE #2) before changing the test.

**(b) Docs for the YouTube tab** (one commit with (a) is fine):
- `CLAUDE.md` §3 "YouTube Clip (PC)": rewrite as built (sections 2.2 above), keeping the recording paragraph and the yt-dlp download
  paragraph; §2's Media line ("`youtube` YouTube Clip (PC, BUILT)") can stay; add the §3a note: the tab is TypeScript string-building
  glue (no WebAssembly applies — the engine is yt-dlp on the user's PC).
- `docs/WASM-AUDIT.md`: an entry for the upgrade (next number after **261**): "no module — commands are text; yt-dlp runs on the PC".
- `src/registry.ts` line ~166: the description is still "Clip a YouTube video between two times to MP4." → e.g. "Clips, Shorts,
  parts, chapters, sound, subtitles, playlists and channels — the yt-dlp and ffmpeg commands for your PC."
- `src/keywords.ts` line ~104 (`'youtube': …`): add split, parts, chunks, chapters, shorts, reels, tiktok, vertical, mp3, podcast,
  subtitles, captions, thumbnail, playlist, channel, sponsorblock, archive, yt-dlp, script, bat, bash …; add queries to
  `tests/search-cases.mjs` (e.g. "split youtube video into parts", "youtube to mp3 command", "download youtube playlist").
- `npm run docs` (regenerates `docs/TOOLS.md`); `docs/RESUME.md` (top section: done / next).
- Then run: `node tests/unit.mjs ytcmds ytclip search` and, on a fresh build, `E2E_DIST=dist node tests/e2e.mjs youtube lazy
  no-external every-tab shell a11y touch-targets scroll-focus` — commit and push.

**(c) Then task #25 onwards — the FFmpeg set (section 3).**

</details>

### 2.4 Running the YouTube suites
- Unit: `node tests/unit.mjs ytcmds ytclip`. To include yt-dlp's own reading of every command: a venv with yt-dlp
  (`python3 -m venv $V && $V/bin/pip install yt-dlp==2026.12.12`), then `YTDLP_PYTHON=$V/bin/python node tests/unit.mjs ytcmds`
  (325 checks; without it 196 and a note). The script tests need `bash` and the native `ffmpeg` (Ubuntu's 6.1).
- e2e: `npx vite build --outDir dist && E2E_DIST=dist node tests/e2e.mjs youtube`.

---

## 3. Still to build — the FFmpeg creator set (tasks #25 – #33, "Build all of it")

**The tab today:** `src/tools/ffmpeg.ts` (UI), `src/lib/ffjobs.ts` (pure job builder `buildJob(job, options, ctx)` → `Built`;
`JOB_GROUPS` — 61 jobs in 10 groups; `DEFAULTS`; probe reading `parseProbe`; helpers `aacArgs`, `opusArgs`, `mp3Args`, `assFor`,
`loudnessOf`, `rmsOf`, `stretchesOf`, `remuxPlan` …). Engine: **ffmpeg.wasm 0.12 single-threaded core = FFmpeg 5.1.4** in its own
worker (≈ 31 MB, loaded on first use). `Built` already supports what the new jobs need: `then(log)` (a measuring pass first — the
second command built from the first one's log), `preview`, `writes` (text files written into the wasm FS, e.g. an ASS script or an
ffmetadata file), `fonts` (Noto Sans written to /fonts for libass), `zip` (outputs zipped with fflate), `jpeg` (FFmpeg writes PNG,
MozJPEG makes the JPEG), `names`, `report`, `next` (retry while too big), `note`. CLAUDE.md §3 "FFmpeg (PC)" documents all of it.

**Tests for every new job (the pattern of the 22 jobs of to-do #32):** a unit check in `tests/unit/ffjobs2.test.mjs` (or a new
`ffjobs3`) that runs the built command with the **native FFmpeg 6.1** (`apt install ffmpeg`) on fixtures and measures the result
(pixels, samples, loudness, packets — `tests/lib/ffread.mjs`); an e2e check that runs the same job on ffmpeg.wasm in the browser
(`tests/e2e/ffmpeg-*.e2e.mjs`, read back by the native FFmpeg). Fixtures: `node scripts/make-ffmpeg-fixtures.mjs`,
`node scripts/make-sound-fixtures.mjs` (`tests/fixtures/media/`).

**Traps of this core (already handled — keep them in mind):** its mjpeg encoder overflows on detailed frames and kills the page →
never let FFmpeg write JPEG, use `jpeg: true` (MozJPEG); its libopus crashes on 2+ channels at complexity ≥ 5 → `OPUS_SAFE`
(`-compression_level:a 4`); libvpx-vp9 and libx265 hang single-threaded → VP8 / x264 only; input `-to` and `-shortest` with a
looped picture are ignored → use `-t`; `silenceremove` reads `stop_duration` differently from 6.1; `showspectrumpic` is broken in
5.1 (use the scrolling `showspectrum`); `speechnorm` evens out nothing (use `dynaudnorm`); `ebur128` prints a −70 LUFS summary
first (read the last); `delogo` needs its box a pixel inside the frame; after ~20 heavy jobs on one core a command can fail with
"memory access out of bounds" → the tab starts a new core after `RECYCLE` = 12 commands; FFmpeg's own mono → stereo upmix is 3 dB
low (`pan=stereo|c0=c0|c1=c0`, see `upmix`); 5.1(side) must be asked for as 5.1 (`-ch_layout 5.1`). **Present in the core**
(checked 20 Dec 2026): lut3d, sidechaincompress, acompressor, alimiter, agate, deesser, dialoguenhance, adeclip, adeclick, afftdn,
anlmdn, arnndn, silencedetect, mpdecimate, deflicker, tpad, zoompan, cas, nlmeans, grayworld, normalize, vignette, chromahold,
drawtext, drawbox, geq, alphamerge, maskedmerge, xfade, chromakey, minterpolate, scdet, tonemap, zscale, xstack, curves, blend,
sendcmd, prores_ks, dnxhd, libwebp_anim, ffmetadata, segment. **Absent:** rubberband, vidstab, frei0r, sofalizer (and anything
needing them waits for "our own FFmpeg", potentials U3 — not in scope). Check any other filter with `ffmpeg -filters` in the core
before relying on it (e.g. `rgbashift`, `chromashift`, `gradients` were not checked).

**Every item below: a builder in `ffjobs.ts`, its options in `DEFAULTS` and the UI's option panel, a place in `JOB_GROUPS`,
unit + e2e checks, CLAUDE.md §3 FFmpeg updated, RESUME, commit and push per meaningful step.**

### ★ A (task #25)
1. **Jump cuts (video)** — `silencedetect` measuring pass (`then`) on the sound (threshold dB, minimum silence, padding kept round
   speech) → keep-list → `select`/`aselect` with `between(t,a,b)` terms + `setpts=N/FRAME_RATE/TB` / `asetpts=N/SR/TB`, or
   `trim`/`atrim` + `concat` (more robust for many segments); say how much was cut.
2. **Dead-time speed-up** (screen recordings with frozen stretches) — `freezedetect` pass → those stretches sped up (×4 – ×16) or cut,
   sound with them (`atempo` chain, or muted), the rest at normal speed (trim + setpts + concat). `mpdecimate` alone desyncs sound.
3. **Round webcam bubble** — a second video in a corner as a circle: `geq` alpha `if(lte(hypot(X-W/2,Y-H/2),W/2),255,0)` (soft edge),
   optional ring, `overlay`; size %, corner, offset, start delay.
4. **Polished screen recording** — one preset: crop/scale to 1080p, 30 fps, x264 `-tune stillimage` or animation for text, voice
   clean-up (highpass + afftdn + loudness), optional rounded-corner frame with a soft shadow on a plain/gradient background.

### ★ B (task #26)
1. **Auto-ducking** — music under a voice: `[music][voice]sidechaincompress=threshold:ratio:attack:release[d];[voice][d]amix=normalize=0`
   (keep levels: the existing "music under the sound" job's `upmix` and level notes).
2. **Voice polish keeping the video** — highpass 80 Hz, `afftdn`, `deesser`, `acompressor`, then two-pass `loudnorm` (`then`); video
   copied (`-c:v copy`).
3. **Loudness targets** — the "Normalise loudness" job gets a choice: −14 LUFS (YouTube/Spotify), −16 (podcasts), −23 (EBU R128),
   −24 (ATSC A/85), true peak −1 / −2 dBTP; two-pass loudnorm with the measured values.

### ★ C (task #27)
1. **LUT** — a `.cube` (also .3dl/.dat/.m3d/.csp) file chosen → written to the FS (`writes`) → `lut3d=file=…:interp=tetrahedral`;
   check the header (`LUT_3D_SIZE`); intensity by `blend` with the original.
2. **Lower thirds + animated title cards** — an ASS script (libass, Noto Sans — the "Text" job's way, `assFor`) with `\fad`/`\move`
   for slide-ins; a name + role bar; a title card prepended (generated `color` source + text, `concat`).
3. **Platform presets** — YouTube 1080p/4K (CRF 18, high profile, GOP 2 s, AAC 320k, +faststart), Instagram Reel / TikTok 1080×1920,
   WhatsApp (size cap: reuse the Video Compressor's to-a-size idea), X (1280×720 ≤ 40 fps), LinkedIn, Facebook — scale + pad/crop to the
   shape.
4. **Editing intermediates** — ProRes (`prores_ks` profile 0 proxy / 1 LT / 3 HQ, yuv422p10le) or DNxHR (`dnxhd -profile:v dnxhr_hq`) +
   PCM (s16le/s24le) in .mov, for DaVinci Resolve on Linux (no H.264/AAC there). Warn about size; mind the wasm heap.

### ★ D (task #28)
1. **Recipes** — chained jobs, each step's output the next step's input in the wasm FS (e.g. trim → vertical → captions → loudness →
   platform preset); a step list UI; one result.
2. **Batch** — one job over many files, one after another (new core between files when needed), results zipped (fflate).
3. **"Copy as a script for your PC"** — the job's commands as `.sh` / `.bat` for a native FFmpeg (reuse `quote` and the `%`-doubling
   of `src/lib/ytcmds.ts`); note the version differences (5.1 here vs 6/7 natively: `silenceremove`, JPEG steps → `-q:v 2` natively).

### E (task #29)
Punch-in zoom (crop + scale with time expressions; `zoompan` is for stills), freeze frame (split/trim + `tpad=stop_mode=clone` +
concat), speed ramp (segments at different `setpts`/`atempo`, concat), exact-length parts (re-encode with
`-force_key_frames "expr:gte(t,n_forced*N)"` then segment), seamless loop for Spotify Canvas (3 – 8 s, 9 : 16; the end cross-faded
into the start with `xfade`), teaser (N short stretches spread over the video — at scene changes via `scdet` — concatenated), split at
every scene cut (`scdet` pass → `-segment_times`; the existing scene finder makes stills, this makes clips).

### F (task #30)
Audio repair (`adeclip`, `adeclick`, `afftdn`; **`dialoguenhance` takes stereo and outputs 3.0** — mix back to stereo with the
centre raised), OBS multi-track (list a file's audio tracks from the probe, extract each or mix the chosen ones with
`amix=normalize=0`, video copied), split at the gaps (`silencedetect` → segment at the middle of each silence — a recording of
several songs or talks), karaoke (centre removal `pan=stereo|c0=c0-c1|c1=c1-c0` — say plainly it is not a real vocal remover),
separate-mic auto-sync (no FFmpeg filter correlates: extract both sounds as PCM and find the offset by FFT cross-correlation in
WebAssembly — subsync.wasm already has realfft — then `adelay`/`-itsoffset` and replace or mix).

### G (task #31)
`grayworld` (white balance), `normalize` (levels), `cas` (sharpen), `nlmeans` (denoise, slow — warn), `curves` presets (vintage,
cross_process, increase_contrast …), film grain (`noise=alls=…:allf=t+u`), `vignette`, 2.39 : 1 bars (`drawbox`/`pad`), black-and-white
film (`hue=s=0` + curves + grain), colour pop (`chromahold`), VHS (scale down/up, noise, colour shift — check `rgbashift`/`chromashift`
exist first). A before/after still of each look is a nice touch.

### H (task #32)
Shorts progress bar (a `color` source overlaid with `x='-W+W*t/D'`), countdown / "Starting soon" / "BRB" screens (a generated
background + `drawtext` with `%{eif:…}` countdown, optional music loop), burned-in timecode / date (`drawtext` `timecode=` or
`%{pts\:hms}`; the file's creation time for a dashcam look), TikTok-style captions (ASS: bold, outline, word-by-word highlight with
`\k` tags from an SRT, words timed evenly), blur a box for a time range (crop + `boxblur` + overlay with `enable='between(t,a,b)'`; reuse
the logo-removal box picker), YouTube end screen (the last 5 – 20 s: the video scaled into a corner with room for end-screen elements,
or a 20 s end card appended).

### I (task #33)
VFR → CFR (`-fps_mode cfr -r N`), slow audio drift (`atempo` by a measured ratio from two sync points the user enters, or
`aresample=async=1000`), metadata + cover art (`-metadata …`; cover as `attached_pic` in MP4/M4A/MP3), chapters (an ffmetadata
file with `[CHAPTER]` blocks via `writes`, `-map_chapters`), ringtones (iPhone `.m4r` = AAC in MP4 ≤ 40 s; Android MP3/OGG with
fades), audiobook M4B (many files → AAC `.m4b`, a chapter per file, cover), photos → timelapse (an image sequence named
img0001.jpg … — no glob in the wasm FS —, `deflicker`, 16 : 9 crop, 24/30 fps), web bundle (H.264 MP4 + VP8 WebM + a MozJPEG poster +
an HTML `<video>` snippet), loop to N hours (`-stream_loop` + `-t`, streams copied; warn about size — best for sound), "explain this
command" (a table of common options and filters turned into words; nothing run), the YouTube → FFmpeg hand-off (the YouTube tab's
"Then" link opens the FFmpeg tab with a job chosen — `give()`/`take()` in `src/lib/handoff.ts`, or `#/ffmpeg?job=…`).

---

## 4. The owner's to-do list (`todo.md`)

- **Rule (owner, 17 Nov 2026): never start a todo.md item on your own.** When the work in hand is finished, show the owner the open
  items and ask which to do.
- **Open:** **None.**
- **Closed (21 Dec 2026):** **#42 PDF → EPUB** — all named asks were built and live by 4 Dec 2026; the remaining rare-layout corpus long tail was closed on 21 Dec 2026 at the owner's word (`"Forget todo #42"` — do not reopen unasked).
- #1 moved to potentials #74 (on hold); #3 withdrawn (do not build). Everything else is under "Done".

---

## 5. The app backlog (`docs/potentials.md`) — after the FFmpeg set

**The owner's standing directive of 17 Dec 2026: "build out the rest"** — the whole backlog in the 10-Dec suggested order (in
potentials.md), each app size-checked inline and built to the full CLAUDE.md §8 checklist, its own commit, taken off potentials.md
when built. Carve-outs: **#74 (the JS/TS → WebAssembly sweep) stays on hold**; the India-first ideas (Round 14, Round 3's
"India-first" #30–34) and the world-faith calendars and times (Round 15) were **removed — do not build or suggest them**. The owner's
20 Dec "Build all of it" (YouTube + FFmpeg, sections 2 – 3) comes first; then return here.

**Hard limits that "build out the rest" does NOT lift:**
- **A new data host needs the owner's explicit approval** (CSP). Surface such apps one at a time; never add a host on your own.
- **Size:** ≈ 324 MB of room. The "Bigger" list needs a size check and the owner's decision each; the three held back for room
  (5 Vocal Remover 180 MB, 67 Object Eraser 208 MB, 22 LaTeX ≈ 175 MB) cannot all fit — the owner decides.

**Where the backlog stands (groups of the 10-Dec order):**
1. **The camera reads it** — **all built** (125, 127, 126, 128, 123, 122, 141, 142).
2. **Location on the phone** — **all non-CSP apps built** (162, 163, 246, 242, 240, 160, 244, 229, 238, 172, 239, 245, 165, 166, 233, 159, 243, 161). **Left:**
   - **230 Window Seat** — needs OpenStreetMap/Overpass data **and a new data host → ask the owner first.**
   - **164 Qibla — SKIP** (world-faith scope removed; flagged to the owner).
3. **Sound, light and motion on the phone** (mobile only; ≈ 4 MB, YAMNet the most): 120 Torch, SOS & Morse Light · 121 Morse Reader ·
   181 Light Panel · 145 Hearing Test · 148 Sound Share · 150 RPM from Sound · 147 Echo Ruler · 143 Sound Identifier (YAMNet) · 146 Sleep
   Sounds Log · 149 Noise Evidence · 152 Height Meter · 153 G-Force Meter · 154 Vibration Meter · 155 Jump Meter · 156 Walk Counter ·
   151 Pothole Mapper · 158 Tilt Maze · 157 Metal Detector.
4. **More from the phone's camera** (mobile only; ≈ 19 MB — MediaPipe hand, pose, object models): 129 Light Painting & Long Exposure ·
   130 Time-lapse Camera · 131 Motion Watch · 132 Clap or Smile Shutter · 133 Funny Face Camera · 137 Drowsy Driver Alert · 140 Level
   Line · 124 Bowling Speed · 94 Pulse from Your Fingertip · 182 Remote Control Tester · 183 Hidden Camera Finder · 232 Dashcam with GPS ·
   241 Geotag Photo Camera (an address only if Nominatim is approved) · 134 Air Drawing · 135 Rep Counter & Yoga Check · 136 What's in
   Front of Me?
5. **Phone hardware only Android's Chrome gives a page** (≈ 0 MB; iPhones show the "sorry" message): 173 Heart-Rate Monitor · 174
   Bluetooth Health Gadgets · 175 Bluetooth Explorer · 176 NFC Tags · 177 Charger Speed Test · 179 Contact → QR · 180 Phone Health Check ·
   138 AR Tape Measure · 139 Will It Fit? · 185 Depth Camera · 186 Thermal Camera Viewer · 184 TV & AC Remote by the Headphone Socket.
6. **Small tools for a PC** (≈ 7 MB; CyberChef 9 more): 9 Shamir Secret Split · 8 age Encrypt · 62 Authenticator Export Reader · 68
   KeePass Vault Viewer · 27 WireGuard Config · 95 Regex from Examples · 41 Favicon & App-Icon Maker · 26 Certificate Maker (Mbed TLS) ·
   36 Metadata Remover · 60 Code Screenshot · 70 CyberChef.
7. **Media and file formats** (≈ 15 MB): 7 AVIF / JPEG XL · 38 RAW Photo Developer · 19 Music Tag Editor · 11 BPM & Key · 42 Audio
   Effects · 57 Lottie Viewer · 35 DjVu · 37 Hidden Message · U4 JBIG2 in Compress PDF · U5 unpaper in the Doc Scanner · 188 Song ID for
   your own music.
8. **Between devices** (≈ 2 MB): 79 Phone ⇄ PC Beam · 105 Air-Gap File Transfer.
9. **Science and makers** (≈ 35 – 45 MB): 45 PARI/GP · U6 GMP in Prime / LCM / GCD · U7 PROJ in Coordinates · 23 Circuit Simulator · 46
   OpenSCAD → STL · 48 ESP32 Flasher · 47 Offline Wikipedia Reader · 86 Your Handwriting as a Font.

**Bigger — each after its size check and the owner's decision:** U3 our own FFmpeg (+ 5 – 15 MB; would bring vid.stab, Rubber Band,
VP9/H.265) · 4 Document Converter (Pandoc, 58.6 MB) · 2 Photo Upscaler (4.8; best model 33.7) · 55 Cut Out Anything (14 – 34) · 21
Whiteboard (17.7) · 104 Typst Studio (≈ 15) · 107 Simple Video Editor (5 – 10) · 108 Audio Editor (10 – 20) · 39 Image Converter (16.3) ·
40 Panorama Stitcher (10 – 15) · 43 MIDI → MP3 (9 – 33) · 12 CSV / Excel SQL (37) · 24 Sky Map (20 – 50) · 144 Bird Song ID (≈ 50) · 28
Code Runner (Lua 0.5; Ruby, PHP, C 30 – 70 each) · 56 Flash Player (15.3) · 59 Retro DOS (8 – 18) · 58 Map Converter (40) · U2 Full Python
(≈ 45) · 49 R Console (48.7) · 69 Data Notebook (≈ 70) · 50 Packet Capture (76) · 51 Scratch (87).
**A data host to approve first:** 29 Breach Check · 52 Food Label · 53 Book Lookup · 167 ISS Overhead · 168 Earthquakes · 169 Air Quality
· 170 Where Am I? · 171 Nearby by Compass · 178 Wi-Fi Dead-Spot Finder · 187 Song ID (and a key of the user's own) · 231 Route Watch · 234
Nature Around Me · 235 Planes Overhead · 236 Peak Finder · 237 Talking Surroundings.
**Not tabs:** 74 the sweep (on hold) · 119 Fetch ahead (needs the owner's word on lazy loading). **Not suggested:** 118.
**From the older `docs/IDEAS.md`:** 1 Office → PDF (MuPDF), 8 Grammar Check (Harper), 10 Symbolic Maths (Giac ≈ 12 MB) and a shorter list.

**The owner's process for potentials (21 Nov 2026, still the frame):** show the list → the owner picks → the size check for each
(CLAUDE.md top: estimate the MB, the new total against 1 GB, what could be removed; wait for the decision when it is not covered by "build
out the rest") → build and test → remove from potentials.md → show the list again.

**Platform calls flagged to the owner and not yet answered** (built PC + mobile although their row said mobile, because §2 reserves
"mobile only" for phone hardware): 122, 123, 125, 126, 127, 128, 141, 142, 172, 233, 245, 246. One word from the owner flips any of
them (`platform` in `src/registry.ts`, then `npm run docs` and the counts in CLAUDE.md §2).

---

## 6. Standing rules — the short version (CLAUDE.md has the full wording)

- **WASM first (#1):** an existing tried-and-tested WebAssembly module → else our own WebAssembly from open-source code → else a JS/TS
  library (reason recorded in CLAUDE.md §3a). Algorithms and loops in WebAssembly; TypeScript for UI, formatting and trivial glue (§7's
  compute rule; per-fix GPS arithmetic and string building are glue). Every tab gets an entry in `docs/WASM-AUDIT.md` (last number 261).
- **Tests (#2):** extensive unit + its own e2e suite per tab, independent references where they exist; a red test is a question —
  fix the code or the test, never weaken a check that shows a real bug; record bugs in `docs/BUGHUNT.md`.
- **Commit and push often (#3)**, to `main`; keep `docs/RESUME.md` current in every commit that changes status.
- **Size check before every new app** (CLAUDE.md top) and keep the running size line there current.
- **Camera wherever a picture is taken in:** every picture picker is `imageInput`/`imagePicker` (`src/lib/imgtools.ts`);
  `tests/e2e/camera.e2e.mjs` fails otherwise (EXEMPT list with reasons).
- **Mobile hardware apps** feature-detect and say "Sorry — your phone doesn't support <part>, which this app needs" on their first page.
- **Linux:** tabs that differ on X11 / Wayland use `src/linux.ts` (`linuxBanner`).
- **Languages:** no new Hindi work.
- **Stateless:** nothing stored except Favorites, the folded app list and the Settings page's per-app keys (CLAUDE.md §1 rule 1); a
  new kind of stored setting needs the owner's word.
- **Data hosts:** only approved ones; new ones need the owner's explicit CSP approval.
- **The Photo Dictionary and OCR are judged first by a phone's photo of a Kindle page** (CLAUDE.md top); OCR quality is paramount.
- **PDF → EPUB:** the owner's integrity rule, regression rule and "nothing left out" (CLAUDE.md §3).
- **Never start a todo.md item unasked; never build a removed idea; #74 on hold.**

---

## 7. How to build, test and set up a machine

```bash
npm ci                                   # if `vite build` fails on missing vendored files, node_modules is incomplete: npm ci
npx vite build --outDir dist             # (npm run build also fetches models and vendors files first)
npx tsc --noEmit -p tsconfig.json        # type check
node scripts/gen-icons.mjs               # after adding a Lucide icon name (quoted PascalCase) anywhere in src/
npm run docs                             # after any registry change → docs/TOOLS.md (update CLAUDE.md §2's counts too)
node tests/unit.mjs <names…>             # UNIT_VERBOSE=1 lists every passing check
E2E_DIST=dist node tests/e2e.mjs <names…>   # E2E_VERBOSE=1, E2E_CONCURRENCY=8, E2E_TZ=…, E2E_CHANNEL=chromium
node tests/shoot.mjs <dir> <route,route> desktop|mobile|both   # screenshots (serves dist)
```
- **Toolchains:** Zig 0.17.1 for our C modules (`python3 -m pip download ziglang==0.17.1 --no-deps -d /tmp/zig`, unzip the wheel,
  `export ZIG=/tmp/zig/x/ziglang/zig`; `wasm/build-all.sh` rebuilds every module and runs the unit tests); Rust with
  `rustup target add wasm32-wasip1` for the Rust modules; Python 3 for the generator and reference scripts (many reference tools are
  pip / apt packages named in each tab's CLAUDE.md §3 entry; run untrusted downloads with `python3 -I` in their own folders). Details:
  `docs/HANDOFF.md` §6.
- **Reference tools the suites use when present:** native ffmpeg (6.1), yt-dlp (venv, `YTDLP_PYTHON`), gpg, sqlite3, poppler-utils,
  zbar-tools, LibreOffice, epubcheck (`EPUBCHECK=…`), faster-whisper, and others — each suite skips with a note where one is missing.
- **CI:** `.github/workflows/pages.yml` (build + unit suites on every push to main → deploy; the deploy waits up to 30 min — a Pages
  stall is re-run once Pages recovers); `.github/workflows/windows.yml` (by hand: the browser suites in Google Chrome on Windows, or
  Linux with `linux: true`; input `suites`); `.github/workflows/windows-tts.yml` (the offline speech scripts on Windows).
- **Disk:** a fixed allowance — delete scratch builds (`dist-*`) when done; a full disk crashes the test browser.

**New-tab checklist (CLAUDE.md §8) — the steps most often forgotten:** a line in `src/keywords.ts` (the unit suite refuses a tab
without one) and queries in `tests/search-cases.mjs`; `npm run docs` and the counts in CLAUDE.md §2; the size line at CLAUDE.md's top;
the tab's own CSS file; lazy loading (nothing heavy at mount — `tests/e2e/lazy.e2e.mjs`, `AT_OPEN` needs a reason); the camera sweep
(or its EXEMPT list); touch targets ≥ 44 px on phones; axe in both themes; the tab's entry in `docs/WASM-AUDIT.md`; strike it from
`docs/potentials.md`; RESUME.

---

## 8. Traps worth knowing before touching the code

- **UI helpers (`src/ui.ts`):** `field(label, control, hint)` wraps a native control in a `<label>` together with its hint, so the
  control's accessible name includes the hint — give the control an `aria-label` (and the hint an id + `aria-describedby`) when a test
  or a screen reader needs the bare name (the YouTube tab's `named()` does this). `button()` returns an element with `setLabel()`;
  `toggle()` a `<label class="switch">` with a `checked` accessor; `segmented()` a `.seg` radiogroup with a `value` accessor;
  `select(options, value, onChange, label)` has no optgroups (build one with `h('select', …, h('optgroup', …))`).
- **Playwright:** `getByLabel` matches substrings, case-insensitively; a label wrapping a `<select>` includes the selected option's text
  in the name (avoid `exact: true` there). Fake geolocation gives no altitude or speed; it emits a transient POSITION_UNAVAILABLE per fix
  (ignore it once a fix exists). The harness's `download(page, click)` saves as `<time>-<suggested name>`.
- **Workers:** in a module worker, import a module with a top-level await (MuPDF) dynamically, after `onmessage` is set.
- **ffmpeg.wasm 5.1:** section 3's list.
- **PDF tabs:** MuPDF's text extraction cuts characters beyond U+FFFF (`src/lib/pdfunicode.ts` mends it); the financial PDF tabs import
  the PDF-reading engine dynamically (keep it that way — the lazy budget).
- **The site's size:** every new byte counts against the 1 GB cap; data the app is *about* can come from approved hosts, code never.
- More in `docs/HANDOFF.md` §5 and `docs/BUGHUNT.md`.

---

## 9. The session's task list at the moment of hand-off

| # | Task | State |
|---|---|---|
| 1 – 21 | Backlog apps of groups 1 – 2 (Sudoku … Train Stop Alarm) | done, pushed |
| 22 | YouTube Clip: command engine + unit tests | done (`faba283`) |
| 23 | YouTube Clip: tab UI + e2e | **UI done (`56b70c8`); e2e rewrite NOT done — section 2.3 (a)** |
| 24 | YouTube Clip: docs, sweeps, commit, push | **not started — section 2.3 (b)** |
| 25 | FFmpeg A: jump cuts, dead-time speed-up, webcam bubble, polished screen recording | not started |
| 26 | FFmpeg B: auto-ducking, voice polish, loudness targets | not started |
| 27 | FFmpeg C: LUT, lower thirds / titles, platform presets, intermediates | not started |
| 28 | FFmpeg D: recipes, batch, copy as a script | not started |
| 29 | FFmpeg E: punch-in, freeze frame, speed ramp, exact parts, loop, teaser, scene clips | not started |
| 30 | FFmpeg F: audio repair, OBS tracks, split at gaps, karaoke, mic auto-sync | not started |
| 31 | FFmpeg G: colour fixes and looks | not started |
| 32 | FFmpeg H: progress bar, countdown/BRB, timecode, caption styling, blur box, end screen | not started |
| 33 | FFmpeg I: VFR/drift, metadata & chapters, ringtone, M4B, timelapse, web bundle, long loop, explain, YouTube hand-off | not started |

After #33: todo.md (ask the owner) and the potentials backlog (section 5, starting with 243 Altitude & Trek Helper).
