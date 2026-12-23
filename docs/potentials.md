# Potential new tabs — waiting for the owner's go-ahead

Open-source projects suggested on **16 Nov 2026** in answer to the owner's questions "Any other interesting GitHub utility
projects which you can add as utility tabs?" (round 1), "Any more interesting and useful open source, legal and free
GitHub projects … given all the restraints and conditions I have put?" (round 2) and "Any more cool open source projects,
not just GitHub, in general … maintaining the rules and constraints" (round 3).

**Status: none accepted yet. Build nothing from this list until the owner picks.**

**Reminder rule (owner, 16 Nov 2026):** remind the owner about this list and ask whether to build any of it:
- when the current per-tab test work is finished, before starting the Software tabs;
- at the start of any new session that resumes from `docs/RESUME.md`.

**Size check first (owner, 20 Nov 2026 — standing rule, CLAUDE.md top):** when the owner names a tab from this list,
first estimate how many MB it adds to the deployed site, give the new total against GitHub Pages' 1 GB cap (512 MB on
20 Nov 2026), say what existing app or model could be removed to make room if needed — and **wait for the owner's
decision** before building anything.

**The process (owner, 21 Nov 2026; agreed):** "after all the to-dos, we'll start going through potentials.md. So you show
me potentials.md apps. Then I will select either one app or a bunch of apps, and you build them out and then remove them
from potential.md, and then we repeat this process." — show this list, the owner picks one or several, the size check
for each, build and test, remove the built ones from this file, show the list again.

When the owner picks a tab (after the size check):
1. Mark it **accepted** here.
2. Add it to the registry in the best-fitting category (CLAUDE.md §2 "New utilities").
3. Build it by CLAUDE.md §8, WebAssembly first (STANDING RULE #1).
4. Give it its own thorough e2e suite.
5. When it is built and tested: **remove it from this file** (CLAUDE.md §2 and `docs/TOOLS.md` record it from then on).

Every candidate:
- runs fully on the device;
- compiles to WebAssembly (C/C++/Rust), ships an official wasm build, or (where marked) is a JavaScript-only project;
- is served from this site, with its heavy parts downloaded only when the tab is used (lazy loading, CLAUDE.md §4);
- duplicates no existing tab and nothing the owner rejected.

Platform: "both" = PC + mobile.

## Suggested order (10 Dec 2026 — Claude's third suggestion, once the seven groups of 28 Nov were built)
**Picked by the owner, 10 Dec 2026: "Build in whichever order you feel fit"** — being built in the order below, each app taken off the
lists when it is built. A group that needs a new model or engine gets its measured size first, and waits for the owner's word
(CLAUDE.md, size check). The bigger ones and those that need a data host are asked about one by one. (The India-first app ideas —
the whole of Round 14, Round 3's "India-first" list (#30-34) and the India groups of this order — were removed at the owner's word on 17 Dec 2026,
and the world-faith calendars and times — the whole of Round 15 (#213-228) and group 2 of this order — the same day. Everything else below is
being built out at the owner's word of 17 Dec 2026, "build out the rest"; only #74, the JS/TS → WebAssembly sweep, stays on hold.)
The site: **675.7 MB** of 1 GB (≈ 324 MB of room). Every app still waiting is in one of the lines below, grouped by what it shares
with the others; the groups in the order suggested — the camera and the phone first, then the PC. Each pick gets its size check
before it is built (CLAUDE.md, top).
1. **The camera reads it** (phones first; ≈ 1 MB — the OCR's reading path, devcore-ids, zxing, imgproc, the voices): **all built.**
   **Built:** 125
   Medicine Expiry Check (17 Dec 2026 — PC + mobile, not mobile-only: a webcam reads a strip too; CLAUDE.md §3 "Medicine Expiry
   Check"); 127 Vehicle Number → RTO (17 Dec 2026 — PC + mobile; the OCR path + the Number Detective's engine; CLAUDE.md §3
   "Vehicle Number → RTO"); 126 Meter Reading Snap (17 Dec 2026 — PC + mobile; sevenseg.wasm, our port of ssocr's method; the
   cost is units × a rate you set, not a baked state tariff; CLAUDE.md §3 "Meter Reading Snap"); 128 Sudoku from a Photo (18 Dec
   2026 — PC + mobile; crop-first + Tesseract per cell + our own sudoku.wasm solver; an editable grid; CLAUDE.md §3 "Sudoku from a Photo");
   123 Object Counter (18 Dec 2026 — PC + mobile; imgproc's new count.c, Otsu + distance transform + NMS, the radius self-calibrated;
   a tap adds or removes a marker; CLAUDE.md §3 "Object Counter"); 122 Colour Picker & Namer (18 Dec 2026 — PC + mobile; the crosshair
   names the colour (xkcd survey + CSS keywords, nearest in OKLab), the scene's palette and a colour-blind view — imgproc's new color.c
   p_palette / p_cvd —, matches your paint shades, says it aloud; CLAUDE.md §3 "Colour Picker & Namer"); 141 Stock Counter
   (18 Dec 2026 — PC + mobile, not mobile-only: a webcam scans a barcode too; zxing-wasm reads the goods' barcodes (a live
   camera loop, like the QR & Barcode Scanner) and sheet.wasm writes the Excel / CSV — ≈ 0 MB added; a catalogue gives names;
   in Codes & Files; CLAUDE.md §3 "Stock Counter"); 142 QR Treasure Hunt (18 Dec 2026 — PC + mobile; make clue cards as QR
   codes (each a link to the app with the clue in its #fragment), print and hide them, players scan them in order and each
   opens the next clue — zxing-wasm only, ≈ 0 MB; a Make side and a Play side; in Everyday; CLAUDE.md §3 "QR Treasure Hunt").
2. **Location on the phone** (mobile only; Window Seat's places 3 – 6 MB): **all non-CSP apps built.** Left (needs CSP host approval):
   230 Window Seat *(164 Qibla skipped — world-faith scope removed 17 Dec 2026)*.
   **Built:** 162 GPS Speedometer & Trip Meter (18 Dec 2026 — mobile only; the phone's Geolocation API, its doppler speed where it gives one, else
   the ground covered over the time (a per-fix haversine), a trip meter with two jitter gates and a glitch cap, km/h ↔ mph, a mirror flip for a
   windscreen HUD; ≈ 0 MB, no engine; in Device; CLAUDE.md §3 "GPS Speedometer & Trip Meter"). 163 Back to My Spot (18 Dec 2026 — mobile only; mark
   the spot (fixes averaged by 1/accuracy²), then geo.wasm's g_inverse gives the distance and bearing and the compass turns a big arrow back to it;
   a kept link (#/backspot?at=…) restores the spot; ≈ 0 MB, reuses geo.wasm; in Device; CLAUDE.md §3 "Back to My Spot"). 246 Location Test
   (18 Dec 2026 — **PC + mobile**, not mobile-only: Geolocation is not phone-exclusive, so by §2 a desktop Wi-Fi fix is a valid test too — flagged to
   the owner; the accuracy as it settles, each fix a dot round the fixes' centre (a canvas), time to first fix, precise vs approximate with a hint on
   where to switch Precise Location on, and the speed/heading/height as reported — "—" where the device gives none; ≈ 0 MB, no engine; in Device;
   CLAUDE.md §3 "Location Test"). 242 Waypoint Logger (18 Dec 2026 — mobile only; mark points, each averaged from the GPS over up to a minute
   (weighted mean 1/accuracy² + an RMS-scatter error floor), with a name, note and photo; geo.wasm gives the total distance between them, sheet.wasm the
   Excel; export CSV / Excel / KML (photos embedded) / GPX; ≈ 0 MB, both engines already on the site; in Device; CLAUDE.md §3 "Waypoint Logger").
   240 Compass Darts (18 Dec 2026 — mobile only; a game: "Point to Tokyo!" — aim with the phone's compass or by tapping a canvas dial, Drop the dart,
   and see how many degrees off you were and how far the place is; geo.wasm's g_inverse gives the great-circle bearing (the globe surprises — from India
   Tokyo is east-north-east, not "right a bit"), rounds of 5 cities / countries / wonders scored out of 100 each; ≈ 0 MB, reuses geo.wasm; in Everyday;
   CLAUDE.md §3 "Compass Darts"). 160 Field Area by Walking (18 Dec 2026 — mobile only; walk the boundary of a field or plot, tapping a corner at
   each turn, and the enclosed area (acres, hectares, square metres, bigha, guntha …) and perimeter are the geodesic polygon's — geo.wasm gained a
   g_poly_* API (GeographicLib's geod_polygon_*, the right method for land, held to GeographicLib's Python to the sub-millimetre); a canvas draws the
   boundary, a rough GPS give-or-take is shown; ≈ 0 MB, geo.wasm +2 KB; in Device; CLAUDE.md §3 "Field Area by Walking").
   244 True North (18 Dec 2026 — mobile only; a compass that points to TRUE north: the magnetic declination for your GPS location (geo.wasm gained
   the World Magnetic Model WMM-2025, NOAA / BGS, ported to C — g_declination, held to pygeomag over 832 points to under 10⁻³°) corrects the
   phone's compass; a live canvas dial (green needle to true north, red marker to magnetic), a magnetic ↔ true bearing converter, and the plain-words
   add/subtract rule; ≈ 0 MB, geo.wasm +7 KB (the coefficients from the pygeomag wheel at build time, NOAA being proxy-blocked); in Device; CLAUDE.md
   §3 "True North").
   229 Walk, Run & Ride Tracker (18 Dec 2026 — mobile only; record a walk/run/ride/trek from the phone's GPS: distance, pace, kilometre splits said
   aloud (Web Speech), moving time, climb, the route drawn; Follow it back by a compass arrow; load a GPX to follow or race as a ghost runner; export
   GPX / KML / CSV and a day's trips as Excel. A constant-velocity GPS Kalman smoother with significant-displacement distance (per-fix arithmetic, TS
   by §7 — documented; the one real compute, the geodesic leg, is geo.wasm's g_inverse; sheet.wasm writes the Excel); ≈ 0 MB, both engines already on
   the site; in Device; CLAUDE.md §3 "Walk, Run & Ride Tracker").
   238 Point to Any Place & Find Each Other (18 Dec 2026 — mobile only; an arrow along the great circle to any place — a city by name, coordinates, a
   DIGIPIN or Plus Code, a map link (the DIGIPIN tab's reader), where a photo was taken (ExifTool's EXIF GPS), or a friend's #/pointto?at= link; the
   distance, bearing and midpoint are geo.wasm's g_inverse, the arrow turns with the phone's compass. Share an "I am here" link (the fragment no
   server sees) so a friend points at you; Meet halfway shows the midpoint. Built as the universal tool its mechanism is — the row's pilgrimage
   examples (removed world-faith scope) left out; ≈ 0 MB, every engine already on the site; in Device; CLAUDE.md §3 "Point to Any Place").
   172 Lightning Distance (18 Dec 2026 — **PC + mobile**, not mobile-only: it times the gap between a lightning flash and its thunder with a tap, which a
   mouse click does as well as a finger — no phone hardware, so by §2 it is PC + mobile, flagged to the owner (like #246, #122, #123, #141, #142); tap at
   the flash, tap at the thunder → the distance from the speed of sound (a temperature slider refines it), miles too, whether the storm is coming closer or
   moving away (the trend of the last two strikes), a strike log and the 30-30 safety rule; ≈ 0 MB, no engine, no host; in Everyday; CLAUDE.md §3 "Lightning
   Distance").
   239 GPS Treasure Hunt (18 Dec 2026 — mobile only; the organiser walks the ground marking spots (GPS-averaged) each with a clue, and seals the whole hunt
   into one encrypted link / QR (libsodium.js's USODIUM1, the Encrypted Share Link's way — the password shared separately, so players cannot read the
   coordinates and skip the walking); players open it and are led spot to spot by a closeness band, "warmer / colder" and an arrow (geo.wasm's g_inverse +
   the compass), each clue opening within 12 m; GPS + libsodium.js + zxing + geo.wasm all already on the site, ≈ 0 MB; in Everyday; CLAUDE.md §3 "GPS
   Treasure Hunt"). 245 Solar Time & Sundial Maker (19 Dec 2026 — **PC + mobile**, not mobile-only: it works from a typed latitude / longitude and a PC
   prints the sundial, so §2's mobile-only rule (the phone's own hardware) does not apply; "Use my location" is an optional convenience. The sun's own time
   where you stand — how far it runs ahead of or behind the clock (the equation of time) today and across the year — and a printable horizontal sundial for
   your latitude, aligned to true north: solar noon from mathcore's m_sun (NOAA, already on the site), the declination from geo.wasm's WMM, the dial laid out
   by MuPDF with Noto Sans; the equation of time validated against an independent NOAA closed form; ≈ 0 MB, no new engine or host; in Everyday; CLAUDE.md §3
   "Solar Time & Sundial Maker"). 165 Solar Panel Helper (19 Dec 2026 — mobile only; the best tilt and direction to fix a solar panel where you are, worked
   out by sampling the sun over the year (mathcore gained m_sun_pos — NOAA azimuth + elevation, validated against astral to 0.1° / 0.2°) and maximising the
   clear-sky beam caught (a dot product per sample, §7); lay the phone flat on a panel and it reads the panel's tilt (DeviceOrientation) and facing and says how
   to turn it; plus the rule of thumb (≈ latitude), the seasonal tilts, and the sun's path today; ≈ 0 MB, no new module — m_sun_pos is a new export of mathcore;
   in Device; CLAUDE.md §3 "Solar Panel Helper"). 166 Sun Path AR (19 Dec 2026 — mobile only; point the phone at the sky and the sun's path is drawn over the
   live back-camera view: the horizon, the four cardinals, the arcs for today and the June and December solstices (labelled), the sunrise/sunset markers and
   the sun now — projected from the phone's orientation by the W3C DeviceOrientation matrix and a pinhole model (unit-tested from first principles), the sun
   positions from mathcore's m_sun_pos (reused from #165). The times and compass bearings (sunrise/highest/sunset, golden & blue hours, the two solstices) are
   shown as text too, so it works without the camera; ≈ 0 MB, no new module — a bespoke getUserMedia loop like the QR scanner (not in the camera sweep); in
   Device; CLAUDE.md §3 "Sun Path AR"). 233 Wikipedia Around Me (19 Dec 2026 — **PC + mobile, not mobile-only** (a PC geolocates by Wi-Fi/IP — the list,
   distances and bearings still help, and the compass arrow degrades to the bearing in words; flagged to the owner); the Wikipedia articles about places
   near you from en.wikipedia.org's GeoSearch (a host already approved — CSP unchanged), nearest first with how far and which way, a tap for the REST
   summary and a link, and on a phone the compass turns an arrow to the place; ≈ 0 MB, no new module — geo.wasm, wikiSummary and the compass pipeline are
   all on the site; in Everyday; CLAUDE.md §3 "Wikipedia Around Me". **Walk-mode read-aloud of the next place was left out** — Claude's judgement: it
   adds no engine but a background GPS-watch read-aloud is a materially bigger, separate feature; the owner can ask for it.) 159 Train Stop Alarm
   (19 Dec 2026 — mobile only; set your stop by pasting its map link / Plus Code / coordinates / DIGIPIN (resolvePlace — **no station database**, so
   never stale and worldwide), choose a warning distance, and the phone's GPS rings (WebAudio + vibration) when within it, with a live distance, an ETA
   and a compass arrow; the honest limit said in the tab — a web page can't watch location with the screen locked, so it keeps the screen on while open;
   ≈ 0 MB, no new module or host — geo.wasm, pointto's resolvePlace, the Speedometer's trip meter and the compass pipeline are all on the site; in
   Everyday; CLAUDE.md §3 "Train Stop Alarm".) 243 Altitude & Trek Helper (21 Dec 2026 — **PC + mobile**; live GPS height above sea level correcting
   WGS-84 ellipsoid height with GeographicLib's 12-point bicubic EGM96 15′ geoid engine in `geo.wasm` (`wasm/geo/geoid.c`) over the lazily fetched
   public-domain `egm96-15.pgm` (2.08 MB, SHA-256 pinned in `scripts/assets.json`, freed on leave), day's climb/descent with hysteresis and elevation
   profile, IAPWS-95 water boiling point + cooking note, ISA barometric pressure & oxygen share, and Wilderness Medical Society acclimatisation
   planner above 3,000 m with AMS/HAPE/HACE signs under a "not medical advice" disclaimer; +2.08 MB, no new host; in Device; CLAUDE.md §3 "Altitude & Trek Helper".)
   161 Auto & Taxi Fare Meter (21 Dec 2026 — mobile only; GPS ride meter with user-entered city rates — no baked stale tariffs — measuring WGS-84 geodesic distance
   via `geo.wasm` and traffic waiting time, base/extra/waiting/night/extras breakdown, driver-meter overcharge comparison, manual ride check, and bookmarkable
   `#/faremeter?…` tariff link with zero browser storage; ≈ 0 MB, no new module or host; in Device; CLAUDE.md §3 "Auto & Taxi Fare Meter".)
3. **Sound, light and motion on the phone** (mobile only; ≈ 4 MB, YAMNet the most): 120 Torch, SOS & Morse Light · 121 Morse Reader ·
   181 Light Panel · 145 Hearing Test · 148 Sound Share · 150 RPM from Sound · 147 Echo Ruler · 143 Sound Identifier · 146 Sleep
   Sounds Log · 149 Noise Evidence · 152 Height Meter · 153 G-Force Meter · 154 Vibration Meter · 155 Jump Meter · 156 Walk Counter ·
   151 Pothole Mapper · 158 Tilt Maze · 157 Metal Detector.
4. **More from the phone's camera** (mobile only; ≈ 19 MB, MediaPipe's hand, pose and object models — the rest ≈ 0): 129 Light
   Painting & Long Exposure · 130 Time-lapse Camera · 131 Motion Watch · 132 Clap or Smile Shutter · 133 Funny Face Camera · 137 Drowsy
   Driver Alert · 140 Level Line · 124 Bowling Speed · 94 Pulse from Your Fingertip · 182 Remote Control Tester · 183 Hidden Camera
   Finder · 232 Dashcam with GPS · 241 Geotag Photo Camera (an address only where Nominatim is approved) · 134 Air Drawing · 135 Rep
   Counter & Yoga Check · 136 What's in Front of Me?
5. **Phone hardware only Android's Chrome gives a page** (mobile; ≈ 0 MB — iPhones show the "sorry" message): 173 Heart-Rate Monitor ·
   174 Bluetooth Health Gadgets · 175 Bluetooth Explorer · 176 NFC Tags · 177 Charger Speed Test · 179 Contact → QR · 180 Phone Health
   Check · 138 AR Tape Measure · 139 Will It Fit? · 185 Depth Camera · 186 Thermal Camera Viewer · 184 TV & AC Remote by the Headphone
   Socket (≈ 1 – 5 MB).
6. **Small tools for a PC** (**Group 6 100% DONE!**):
   **Built:** 9 Shamir Secret Split (21 Dec 2026 — PC + mobile, Security; constant-time GF(256) Shamir + SHA-256-64 integrity tag in our own `shamir.wasm`, 10.7 KB; split text or ≤ 64 KB files into N shares, any K recover, typo-checking `SU-SHAMIR-1` tokens, printable `.txt` cards & lazy per-share QR SVG; ≈ 0 MB; CLAUDE.md §3 "Shamir Secret Split"). 27 WireGuard Config Generator (21 Dec 2026 — PC only, Software; `libsodium.js` X25519 keypairs + PSKs, dual-stack IPv4/IPv6 server `wg0.conf` + multi-peer client `.conf` files, iptables/nftables/none NAT, full/split/custom routing, lazy phone QR SVGs & PNGs via `qrdraw.ts`, `.zip` bundle via `fflate`, and standalone `wg genkey`/`wg pubkey`; ≈ 0 MB; CLAUDE.md §3 "WireGuard Config Generator"). 62 Authenticator Export Reader (21 Dec 2026 — PC + mobile, Security; reads Google Authenticator `otpauth-migration://` Transfer QR codes via `imageInput` + `zxing-cpp` or pasted URI, decodes MigrationPayload protobuf, merges multi-QR batches, renders live 2FA codes via `hash-wasm` + `keys.wasm`, individual scannable `otpauth://` QR SVGs/PNGs, masked Base32 secrets, and `.txt`/`.json` backups; ≈ 0 MB; CLAUDE.md §3 "Authenticator Export Reader"). 8 age Encrypt (21 Dec 2026 — PC + mobile, Security; full `age-encryption.org/v1` interoperable with `age`/`rage` CLI using `libsodium.js` X25519 + IETF ChaCha20-Poly1305 STREAM and `hash-wasm` scrypt + HMAC-SHA256, multi-recipient `age1…` & passphrase, ASCII armor, `age-keygen` keypair export; verified against official C2SP/CCTV vectors; ≈ 0 MB; CLAUDE.md §3 "age Encrypt"). 36 Metadata Remover (21 Dec 2026 — PC + mobile, Security; universal multi-format metadata inspector & lossless batch scrubber: ExifTool WASM for images & MP4/MOV/M4A incl. QuickTime timestamp zeroing, MuPDF WASM for PDF Info/XMP/PieceInfo, `fflate` XML scrubber for DOCX/XLSX/PPTX/ODT/ODS/ODP, lossless binary scrubbers for MP3/WAV/FLAC, before→after verification & ZIP export; ≈ 0 MB; CLAUDE.md §3 "Metadata Remover"). 41 Favicon & App-Icon Maker (21 Dec 2026 — PC + mobile, Images; SVG/PNG/JPG/camera logo or text/emoji monogram → multi-size `favicon.ico` (16/32/48 or +64/256), 8 optimized PNG sizes via `@jsquash/resize` + `@jsquash/oxipng` WASM incl. opaque iOS 180 & W3C maskable 512, OXVG-optimized `favicon.svg`, `site.webmanifest`, HTML `<head>` snippet, live tab/iOS/Android previews & `favicons.zip`; ≈ 0 MB; CLAUDE.md §3 "Favicon & App-Icon Maker"). 68 KeePass Vault Viewer (21 Dec 2026 — PC + mobile, Security; read-only KDBX 3.1/4.0/4.1 vault viewer using `hash-wasm` Argon2d/Argon2id/SHA/HMAC, `libsodium.js` ChaCha20 IETF, WebCrypto AES-256-CBC, `fflate` GZip, `keys.wasm` live 2FA TOTP, and our 11.1 KB `kdbx.wasm` for AES-KDF/Salsa20/Twofish-256; all 5 keyfile formats, search, attachments, Lock & wipe; ≈ 0 MB; CLAUDE.md §3 "KeePass Vault Viewer"). 60 Code Screenshot (21 Dec 2026 — PC only, Software; 18-language stateful highlighter, 8 themes, 10 backdrops, window chrome, focus & +/- diff line highlights, Retina 1×/2×/3× PNG via `@jsquash/oxipng` WASM & standalone vector SVG via `svgo.wasm`; ≈ 0 MB; CLAUDE.md §3 "Code Screenshot"). 26 Certificate Maker (21 Dec 2026 — PC only, Software; RSA/ECDSA keypairs, self-signed X.509 v3 & Dev Root CA chains with SANs/EKU, PKCS#10 CSRs, PEM ⇄ DER, and modern RFC 7292 PBES2 PKCS#12 `.p12`/`.pfx` pack & unpack via native WebCrypto + ASN.1 DER, verified against OpenSSL 3.5.5; ≈ 0 MB; CLAUDE.md §3 "Certificate Maker"). 95 Regex from Examples (21 Dec 2026 — PC only, Software; official `@pemistahl/grex` Rust → WebAssembly DFA synthesizer + JS/Python/PCRE dialect translation, `\b…\b` word boundaries, automatic anti-overgeneralization tightening for negative examples, live verification, scratchpad highlighting, and one-click "Try it in the Regex Tester →" handoff; +1.4 MB; CLAUDE.md §3 "Regex from Examples"). 70 CyberChef (23 Dec 2026 — PC only, Software; 74 composable binary-safe operations backed by lazy `hash-wasm` WASM, `fflate`, and WebCrypto AES-256-GCM: encodings, XOR/brute-force, ciphers, compression, forensics extractors, Defang, Entropy, JWT/JSON/CIDR/CSV, Magic auto-detect, breakpoints, 6 starter recipes & bookmarkable URLs; ≈ 0 MB; CLAUDE.md §3 "CyberChef").
7. **Media and file formats** (≈ 5 MB): 35 DjVu · U4 JBIG2 in Compress PDF · U5 unpaper in the Doc Scanner · 188 Song ID
    for your own music.
   **Built:** 19 Music Tag Editor (21 Dec 2026 — PC + mobile, Media; TagLib 2.3.2 WebAssembly via `taglib-wasm` + RFC 7845 Opus `METADATA_BLOCK_PICTURE` supplement; lossless 12-field tag & cover art editing across MP3, FLAC, M4A/MP4, OGG Vorbis, Opus, WAV, AIFF & more, built-in `<audio>` preview, Batch Album Helper, auto-numbering, filename rename & ZIP export; verified vs `ffprobe` & `ffmpeg`; +0.8 MB; CLAUDE.md §3 "Music Tag Editor"). 7 AVIF / JPEG XL Converter (22 Dec 2026 — PC + mobile, Images; single-thread `@jsquash/avif` + `@jsquash/jxl` WebAssembly in a dedicated lazy worker + MozJPEG/OxiPNG/WebP/Lanczos-3/libheif; batch encode/decode AVIF & JXL ⇄ JPG/PNG/WebP/HEIC with lossy & lossless modes, decoded canvas thumbnails, savings badges & ZIP export; +7.0 MB; CLAUDE.md §3 "AVIF / JPEG XL Converter"). 11 BPM & Key Detector (22 Dec 2026 — PC + mobile, Media; our own 27 KB `bpmkey.wasm` MIR DSP engine: 5-band perceptual SuperFlux + autocorrelation comb filter with half-time disambiguation, ±50¢ tuning estimation, 36→12 HPCP chromagram vs 24 Krumhansl-Temperley key profiles, Camelot/Open Key harmonic mixing, WebAudio click-track metronome, Tap Tempo pad, batch table & CSV/TSV export; ≈ 0 MB; CLAUDE.md §3 "BPM & Key Detector"). 37 Hidden Message (22 Dec 2026 — PC + mobile, Security; our own 7.6 KB `stego.wasm` O(1)-RAM cycle-walking Feistel LSB scattering engine + `libsodium.js` Argon2id/ChaCha20-Poly1305 AEAD + `fflate` deflate + `@jsquash/oxipng` lossless PNG & 16-bit PCM WAV; hides text or files in photos/audio with live capacity meter, PSNR/SNR metrics & LSB-plane visual inspector; ≈ 0 MB; CLAUDE.md §3 "Hidden Message (Steganography)"). 42 Audio Effects (23 Dec 2026 — PC + mobile, Media; our own 35 KB `audiofx.wasm` C99 studio DSP engine + `audio.wasm` LAME MP3/WAV: 5-band RBJ EQ, Bass Boost, HPF, quadrature Stereo Chorus, damped Ping-Pong Echo, Freeverb Stereo Reverb, Stereo Width, raised-cosine fades, Peak/RMS normalize, soft-knee limiter, 8 presets & A/B compare; ≈ 0 MB; CLAUDE.md §3 "Audio Effects"). 57 Lottie Viewer & Converter (23 Dec 2026 — PC + mobile, Media; official `@lottiefiles/dotlottie-web` ThorVG WebAssembly self-hosted with zero CDN + `gifski-wasm` + `fflate`: plays `.json`/`.lottie` v1/v2 bundles, frame scrubber, speed/mode/backdrop, live vector recolor, `.json` ⇄ `.lottie`, PNG snapshot, PNG frames `.zip` & Animated GIF; +1.2 MB; CLAUDE.md §3 "Lottie Viewer & Converter"). 38 RAW Photo Developer (23 Dec 2026 — PC + mobile, Images; single-thread LibRaw 0.22.1 WebAssembly `@colorhythm/libraw-wasm` + our 6.2 KB `rawtone.wasm` 16-bit linear tone mapper & 64-bin RGB/Luma histogram in a lazy worker + MozJPEG/OxiPNG/WebP: develops DNG/CR2/CR3/NEF/ARW/RAF/ORF/RW2/PEF/SRW/3FR/X3F with exposure, WB, highlights, shadows, filmic shoulder, sharpen, presets, A/B compare & embedded JPEG extraction; +0.96 MB; CLAUDE.md §3 "RAW Photo Developer").
8. **Between devices** (**Group 8 100% DONE!**):
   **Built:** 79 Phone ⇄ PC Beam (21 Dec 2026 — PC + mobile, Everyday; serverless LAN WebRTC DataChannel file & text transfer paired via `fflate`-compressed `B1O:`/`B1A:` QR codes using `zxing-cpp`, 16 KB chunked streaming with SCTP backpressure & SHA-256 receipt verification, zero STUN/TURN servers; ≈ 0 MB; CLAUDE.md §3 "Phone ⇄ PC Beam"). 105 Air-Gap File Transfer (23 Dec 2026 — PC + mobile, Everyday; zero-network screen-to-camera file & text transfer using official RFC 6330 `raptorq@1.7.24` Rust → WebAssembly fountain codes + RFC 9285 Base45 + `fflate` deflate + `zxing-cpp` animated QR renderer & live camera/image scanner + SHA-256 verification; +0.27 MB; CLAUDE.md §3 "Air-Gap File Transfer").
9. **Science and makers** (≈ 35 – 45 MB): 45 PARI/GP · U6 GMP in Prime / LCM / GCD · U7 PROJ in Coordinates · 23 Circuit Simulator ·
    46 OpenSCAD → STL · 48 ESP32 Flasher · 47 Offline Wikipedia Reader · 86 Your Handwriting as a Font.

**Bigger — each after its size check:** U3 our own FFmpeg (+ 5 – 15 MB) · 4 Document Converter (Pandoc, 58.6) · 55 Cut Out Anything (14 – 34) · 107 Simple Video Editor (5 –
10) · 108 Audio Editor (10 – 20) · 40 Panorama Stitcher (10 – 15) · 43 MIDI → MP3 (9 – 33) · 12 CSV / Excel
SQL (37) · 24 Sky Map (20 – 50) · 144 Bird Song ID (≈ 50) · 28 Code Runner (Lua 0.5; Ruby, PHP and C 30 – 70 each) · 56 Flash Player
(15.3) · 59 Retro DOS (8 – 18) · 58 Map Converter (40) · U2 Full Python (≈ 45) · 49 R Console (48.7) · 69 Data Notebook (≈ 70) · 50
Packet Capture (76) · 51 Scratch (87). **Held back for room:** 5 Vocal Remover (180), 67 Object Eraser (208), 22 LaTeX (≈ 175).
   **Built (bigger):** 39 Any-Format Image Converter (23 Dec 2026 — PC + mobile, Images; official `@imagemagick/magick-wasm` 7.1.2-37 Q8 in a dedicated lazy worker: converts PSD, multi-page TIFF → PDF/PNGs, TGA, BMP, ICO, DDS, HDR, QOI, PPM, PCX, XBM, HEIC, AVIF, JXL, PNG, JPG, WebP & GIF across 16 output formats with Merge → PDF/TIFF, resize, matte flatten, strip metadata & batch ZIP; +15.9 MB; CLAUDE.md §3 "Any-Format Image Converter"). 2 Photo Upscaler (23 Dec 2026 — PC + mobile, Images; Real-ESRGAN general-x4v3 4.87 MB BSD-3-Clause ONNX on existing ONNX Runtime Web WASM in a lazy tiled worker: 2×/4× AI super-resolution with seamless overlapping tiles, alpha preservation, AI strength blend, interactive Before/After split slider & OxiPNG/MozJPEG/WebP export; +4.96 MB; CLAUDE.md §3 "Photo Upscaler"). 21 Whiteboard / Sketch Diagrams (23 Dec 2026 — PC only, Documents; hand-drawn `roughjs` canvas with 9 drawing tools, sticky notes, templates, pan/zoom, 60-step Undo/Redo, full `.excalidraw` v2 JSON open/save, 2× OxiPNG PNG & SVGO vector SVG export; ≈ 0 MB; CLAUDE.md §3 "Whiteboard / Sketch Diagrams"). 104 Typst Studio (23 Dec 2026 — PC only, Documents; official `@myriaddreamin/typst-ts-web-compiler` + `@myriaddreamin/typst-ts-renderer` Rust → WASM in a lazy worker with 15 self-hosted fonts, 4 offline `@local/*` packages, 5 templates, live multi-page SVG preview, asset attachment, diagnostics, Open/Save `.typ` & instant vector PDF / SVG export; +32.6 MB; CLAUDE.md §3 "Typst Studio").
**A data host to approve first:** 29 Breach Check · 52 Food Label · 53 Book Lookup · 167 ISS Overhead · 168 Earthquakes · 169 Air
Quality · 170 Where Am I? · 171 Nearby by Compass · 178 Wi-Fi Dead-Spot Finder · 187 Song ID (and a key of your own) · 231 Route Watch · 234 Nature Around Me · 235 Planes Overhead · 236 Peak Finder · 237 Talking Surroundings. **Not tabs:**
74 the JS/TS → WebAssembly sweep · 119 Fetch ahead (needs the owner's word on lazy loading). **Not suggested:** 118 (no gain). **From the older `docs/IDEAS.md`, not above:** 1 Office → PDF (MuPDF, ≈ 0), 8 Grammar Check
(Harper), 10 Symbolic Maths (Giac, ≈ 12 MB), and its shorter list (Image Compare, Minisign, Braille, Sheet Music, 3D and DWG viewers,
Font Converter, Gamepad and Mouse tests …).

## Suggested order (28 Nov 2026 — Claude's second suggestion, at the owner's request; nothing accepted until the owner picks; all seven groups built by 10 Dec 2026)
The owner, 28 Nov 2026: "Suggest what to do next from potentials.md.. you can group if you want based on shared functionality".
The site: **668.4 MB** of 1 GB (≈ 332 MB of room). The first suggestion (27 Nov 2026: four groups — reading on the phone and the
Kindle, PDF and ID tools for India, the owner's larger asks, camera helpers) was picked whole and built 27 – 28 Nov 2026.
1. **World Radio and pictures from the web** — the owner's latest wishes (28 Nov: World Radio's favourites in the Settings page,
   playing on in other tabs, a station that fails said and skipped; radio and wallpapers his examples of allowed data): ~~116 World
   Radio~~ (**built 28 Nov 2026** — CLAUDE.md §3 "World Radio"; no hls.js: the owner's browsers play HLS themselves; 31 KB) · ~~115
   Wallpapers from Wikimedia and Museums~~ (**built 28 Nov 2026** — CLAUDE.md §3 "Wallpapers"; Cleveland left out: its picture server lets no
   page read a picture; 34 KB) · ~~114 NASA Image Explorer~~ (**built 28 Nov 2026** — CLAUDE.md §3 "NASA Image Explorer"; its files
   read at NASA's bucket; APOD left out — it needs a key; 17 KB). **Group 1 done.** Shared: approved data hosts, pictures sized to the
   screen (BlazeFace's crop, @jsquash/resize, MozJPEG), a Settings section. The hosts are approved with the pick.
2. **Screenshots and scams** — ~~87 Long Screenshot Stitcher~~ (**built 28 Nov 2026** — CLAUDE.md §3 "Long Screenshot Stitcher"; its own
   engine in imgproc.wasm — votes, then the best stretch of matching rows —, on the Screenshot tab's row signatures; 43 KB) ·
   ~~113 Screenshot Annotator & How-To Guide~~ (**built 28 Nov 2026** — CLAUDE.md §3 "Screenshot Annotator & How-To Guide"; the canvas's
   drawing, imgproc.wasm's mosaic with a random grid, MuPDF's HTML layout for the guide; 44 KB) · ~~76 Screenshot Finder~~ (**built 28 Nov 2026** —
   CLAUDE.md §3 "Screenshot Finder"; a pool of Tesseract readers in the sparse-text mode, each picture made ready by imgproc.wasm, the search our C in
   textcore.wasm — words together or apart, the OCR's slips; 44 KB) · ~~82 Is This Screenshot Real?~~ (**built 28 Nov 2026** — CLAUDE.md §3
   "Is This Screenshot Real?"; a JPEG's stored coefficients read by our jpegcoef.wasm (libjpeg-turbo's reader) — an earlier save, the parts not
   saved like the rest —, imgproc's ghosts, copies and error levels, ExifTool, the OCR's text checks; signs, never a proof; 0.2 MB) ·
   ~~83 Scam & QR Check~~ · ~~101 Clean Link~~ (**both built 28 Nov 2026** — CLAUDE.md §3 "Scam & QR Check", "Clean Link"; one link checker of
   ours, devcore-links.wasm — the Public Suffix List, UTS #39's look-alike letters, ClearURLs' rules ported to Rust, the wording scams use; 1.9 MB).
   **Group 2 is done.**
3. **The camera, round 2** — ~~100 Magnifier~~ (**built 29 Nov 2026** — CLAUDE.md §3 "Magnifier"; the camera's own zoom and light, digital zoom beyond,
   looks for reading by the browser's filters and imgproc's p_look; 14 KB) · ~~80 Measure from a Photo~~ (**built 29 Nov 2026** — CLAUDE.md §3
   "Measure from a Photo"; a reference found from a tap, measured by imgproc's measure.c with each value's range; 55 KB) · ~~98 Old Photo Album Scanner~~ (**built
   29 Nov 2026** — CLAUDE.md §3 "Old Photo Album Scanner"; shots of a print lined up and joined without their glare, prints found in one photo or
   scan and drawn straight — imgproc's album.c; 95 KB) · ~~103 Handwriting Analysis~~ (**built 4 Dec 2026** — CLAUDE.md §3 "Handwriting Analysis";
   the page found and straightened on its paper, measured by imgproc's hand.c — lines, zones, slant, spacing, margins, the pen —, graphology's
   readings for fun under a plain disclaimer; 75 KB) · ~~92 Social Media Sizer~~ (**built 4 Dec 2026** — CLAUDE.md §3 "Social Media Sizer"; every
   size at once on the faces (BlazeFace) or the busiest part, a carousel's slides and a grid's tiles that join; 24 KB). Shared: the live camera, the page
   finder and the homography, MediaPipe's faces. ≈ 0 MB. **Group 3 is done.**
4. **Frames of a video** — ~~99 Best Shot from a Video~~ (**built 4 Dec 2026** — CLAUDE.md §3 "Best Shot from a Video"; moments read by mediabunny
   and WebCodecs, faces' eyes and smiles by the Face Landmarker's blendshapes, sharpness by imgproc's p_sharpness; flawless moments first; every
   photo the frame of its moment at the video's full size; 17 KB) · ~~17 Video Face Blur~~ (**built 4 Dec 2026** — CLAUDE.md §3 "Video Face Blur";
   faces found by BlazeFace on every frame looked at and its tiles, followed into tracks, each covered in every frame by imgproc's p_face_cover —
   blurred, pixelated or black —, the video made again by WebCodecs through mediabunny, its sound kept; 20 KB) · ~~85 Lecture Video → Slides~~ (**built
   5 Dec 2026** — CLAUDE.md §3 "Lecture Video → Slides"; the frames looked at twice a second, compared cell by cell by imgproc's p_slide_* — the
   speaker's picture and black bars left out, build-ups and slides shown again kept once —, each slide pictured at full size and read by Tesseract → a
   searchable PDF, its text, its pictures; 25 KB) · ~~64 Subtitle Sync~~ (**built 5 Dec 2026** — CLAUDE.md §3 "Subtitle Sync"; ffsubsync's
   alignment ported to Rust with Earshot as the voice detector, the subtitles' times rewritten in place in five formats; 1.05 MB) · ~~6 GIF Maker~~
   (**built 5 Dec 2026** — CLAUDE.md §3 "GIF Maker"; a video's span or a slideshow of photos made a GIF by gifski-wasm — 3.5 – 7 dB better than
   FFmpeg's palette at the same size; 0.31 MB). Shared: WebCodecs + mediabunny reading frames, the faces, the OCR. **Group 4 built.**
5. **Making documents** — ~~72 PDF / EPUB Creator~~ (**built 5 Dec 2026** — CLAUDE.md §3 "PDF / EPUB Creator"; the browser's own editing with a
   toolbar, pastes from Word, Google Docs, LibreOffice and web pages cleaned, pictures (the webcam too), another PDF's pages as its own pages or as
   pictures → a PDF laid out by MuPDF in Literata or Noto Sans with links and bookmarks, or an EPUB; drafts as .html; 0.71 MB) · ~~97 Printable Paper~~
   (**built 5 Dec 2026** — CLAUDE.md §3 "Printable Paper"; graph, dot, lined, isometric and hexagon paper, music staves, handwriting and calligraphy
   guides, letter tracing in the Hershey fonts' single strokes, planners → a PDF at the exact size by MuPDF; 0.11 MB) · ~~18 Label & Sticker Sheet
   Maker~~ (**built 5 Dec 2026** — CLAUDE.md §3 "Label & Sticker Sheets"; 31 of Avery's A4 and US Letter layouts or a sheet of one's own, a list, one
   label repeated, numbered labels or a spreadsheet's rows, zint's QR codes and barcodes as vectors → a PDF at the exact size; 42 KB) · ~~90 Family
   Emergency Card~~ (**built 5 Dec 2026** — CLAUDE.md §3 "Family Emergency Card"; a fold-over wallet card, stickers on the label sheets and a lock-screen
   picture for each of the family, with a QR code of every detail in UTF-8; Save / Load details as a file; 39 KB) · ~~91 PDF Library Search~~ (**built 5 Dec
   2026** — CLAUDE.md §3 "PDF Library Search"; files or a folder read by MuPDF into SQLite's FTS5 in a worker, searched as it is typed, each page found
   with a snippet and a small picture with the words marked, the page large, a PDF opened at its page, a book in the EPUB Reader; 0.28 MB). Shared: MuPDF's layout and the Noto fonts, the EPUB writer, zxing's codes. **Group 5 built.**
6. **India first: money, IDs, places, dates** — ~~111 Trip Settle-Up~~ (**built 5 Dec 2026** — CLAUDE.md §3 "Trip Settle-Up"; every kind of split in
   whole paise, the fewest payments by a search over every grouping, each with the payee's UPI code; Save / Load details as a file; 27 KB) · ~~30
   Aadhaar & e-Invoice QR Verifier~~ (**built 5 Dec 2026** — CLAUDE.md §3 "Aadhaar & e-Invoice QR Verifier"; the Secure QR of every layout, its
   photo, UIDAI's signature checked with WebCrypto and UIDAI's keys, a mobile number or e-mail against its hashes, the older XML QR, an e-invoice's
   signed QR; from a picture, the camera, an e-Aadhaar PDF or pasted text; 33 KB) · 31 DIGIPIN & Plus Codes (**built 10 Dec 2026**: a DIGIPIN, a Plus Code — short with a town —, coordinates, a map link or your location → the others, map links, a QR code, several at once; 0.65 MB with the towns) · ~~34 Calendar Converter~~ (**built 10 Dec 2026** — CLAUDE.md §3 "Calendar Converter"; 14 calendars, each in English and its own script, the month with a second calendar under each day, days of note, new years, the same date every year; the browser's own calendars, with the official Chinese, Korean and Umm al-Qura tables where ICU is wrong; 46 KB). Shared: mathcore, zxing, WebCrypto. ≈ 0 MB.
7. **Folders on a PC (Windows and Linux)** — ~~102 Folder Space Map~~ (**built 10 Dec 2026** — CLAUDE.md §3 "Folder Space Map"; 0.23 MB) · ~~112 Backup
   Checker~~ (**built 10 Dec 2026** — CLAUDE.md §3 "Backup Checker"; 0.38 MB) · ~~20 Duplicate Photo Finder~~ (**built 10 Dec 2026** — CLAUDE.md §3 "Duplicate Photo Finder"; 86 KB) · ~~63 Photo Organizer~~ (**built 10 Dec 2026** — CLAUDE.md §3 "Photo Organizer"; 47 KB). **Group 7 done.** Shared: File System Access, hash-wasm, ExifTool. ≈ 0 MB.
All seven: ≈ 2 MB. **Picked by the owner, 28 Nov 2026 ("Ok go ahead with the order you suggest") — being built in this order;
each app taken off the lists below when it is built.** **Bigger — each after its size check:** U3 our own FFmpeg (the stabiliser, Rubber Band, VP9 / H.265; + 5 – 15
MB, 1 – 2 days) · 4 Document Converter (Pandoc, 58.6 MB) · 2 Photo Upscaler (4.8 MB; the best model 33.7) · 55 Cut Out Anything
(14 – 34 MB). Held back for room: 5 Vocal Remover (180 MB), 67 Object Eraser (208 MB), 22 LaTeX (≈ 175 MB). **Not suggested:**
118 (checked: no gain), 119 (bends the lazy-loading rule; measure first), 33 (the Number Detective reads phone numbers already).

## Size check of every candidate (20 Nov 2026)
The site is **512 MB** (511,614,356 bytes, `du -sb dist`, after Speech to Text was removed on 20 Nov 2026 — it was
763 MB) of GitHub Pages' 1 GB for a published site (read as 10⁹ bytes) → **488 MB of room**. A size here is what the tab would ship — one build, without source maps or debug copies —
measured on 20 Nov 2026 from the package's file list (`npm pack <pkg> --dry-run --json`) or the model's file list on
Hugging Face (`huggingface.co/api/models/<repo>/tree/main`). **"est."** = no published build that could be measured
from the sandbox (GitHub is not reachable there): measure it before building.
- **Nothing new — about 0 – 0.3 MB, the tab's own code; its engines are already on the site:** 3 Make PDF Searchable,
  9 Shamir Secret Split, 15 PDF Compare, 16 PDF Tables → Excel, 17 Video Face Blur,
  18 Label Sheets, 20 Duplicate Photos, 27 WireGuard, 30 Aadhaar / e-Invoice QR, 31 DIGIPIN, 34 Calendar Converter,
  36 Metadata Remover, 61 PDF Redact, 62 Authenticator Export, 63 Photo Organizer, 64 Subtitle
  Sync, 76 Screenshot Finder, 77 Paper Deadlines, 78 Bill Splitter by Photo, 79 Phone ⇄ PC Beam, 80 Measure from
  a Photo, 81 Camera Reader, 84 Number Detective, 85 Lecture Video → Slides, 88 Wi-Fi QR from a sticker,
  89 Visiting Card, 90 Emergency Card, 91 PDF Library Search, 92 Social Media Sizer, 93 Safe ID Copy, 94 Pulse from a
  Fingertip, 97 Printable Paper, 98 Old Photo Album Scanner, 99 Best Shot from a
  Video, 100 Magnifier, 102 Folder Space Map, 103 Handwriting Analysis,
  111 Trip Settle-Up, 112 Backup Checker; and 29 Breach Check, 52 Food Label, 53 Book Lookup (each needs its data-API host
  approved first).
- **Small — under 10 MB:** 1 Image to SVG 0.2 (vtracer / potrace) · 117 Clipart Maker ≈ 1 – 6 (vtracer < 1; a general
  cut-out model ≈ 4.7 if things and animals are cut out too — people use the model on the site) · 2 Photo Upscaler 4.8 (Real-ESRGAN general x4v3;
  the best model, x4plus, 33.7 at half precision / 67.1 full) · 6 GIF Maker 0.7 (gifski) · 7 AVIF / JPEG XL 7 (jSquash:
  AVIF 3.5 + 1.2, JXL 1.4 + 0.8; one-thread builds) · 8 age 0.1 · 10 Spell Checker ≈ 3 (Hunspell 0.8 + dictionaries,
  est.) · 11 BPM & Key 0.4 (aubio) · 19 Music Tags 0.7 (TagLib) · 23 Circuit Simulator ≈ 2 (est.) · 25 Chart Maker < 1
  (est.) · 26 Certificate Maker + 32 PDF Signatures ≈ 1 together (one Mbed TLS build, est.) · 33 Phone Numbers ≈ 1 – 2
  (libphonenumber, est.) · 35 DjVu ≈ 1 – 2 (est.) · 37 Hidden Message < 1 (steghide, est.) · 38 RAW Photos 1.4 (LibRaw)
  · 41 Favicon Maker 2.4 (resvg) · 42 Audio Effects ≈ 1 – 2 (SoX, est.) · 45 PARI/GP ≈ 5 – 10 (est.) · 47 Offline
  Wikipedia ≈ 2 – 5 (libzim, est.; the .zim files are the user's own, never hosted) · 48 ESP32 Flasher 0.5 · 57 Lottie
  1.2 (ThorVG) · 60 Code Screenshot ≈ 3 – 6 (Shiki 0.6 + the languages chosen) · 68 KeePass 0.3 (kdbxweb; Argon2 is on
  the site) · 70 CyberChef 9.0 (its OCR data left out: the site has Tesseract) · 86 Handwriting Font ≈ 1 (a font writer + tracing, est.) · 95 Regex from Examples ≈ 0.5 (grex, est.) · 105 Air-Gap Transfer ≈ 1 – 2 (libcimbar, est.) · 106 Articles → Kindle
  ≈ 0.5 (dom_smoothie, est.) · 107 Video Editor ≈ 5 – 10 (Omniclip, est.) · U4 JBIG2 ≈ 1, U5 unpaper < 1, U6 GMP
  ≈ 1 (est.).
- **Medium — 10 to 60 MB:** 4 Document Converter 58.6 (pandoc.wasm) · 12 CSV/Excel SQL 37 (DuckDB, one of its three
  builds: 35.9 + worker) · 21 Whiteboard 17.7 (Excalidraw with its fonts) · 24 Sky Map ≈ 20 – 50 (est.) · 28 Code Runner:
  Lua 0.5, Ruby + 30.6, PHP + ≈ 50 (its ICU data alone 30.8), C + ≈ 70 (est.) · 39 Image Converter 16.3 (ImageMagick) ·
  40 Panorama ≈ 10 – 15 (own OpenCV build with stitching, est.; opencv.js without it is 13.3) · 43 MIDI → MP3 ≈ 9 – 33
  (FluidSynth 2.4 + a SoundFont, est.) · 46 3D → STL 11.1 (OpenSCAD) · 49 R Console 48.7 (webR) · 54 Diagram Editor 49.5
  (draw.io 32.7.4, measured; 42.2 without templates and maths; built 28 Nov 2026 with 32.7.7 and PlantUML's converter: 52.9) · 55 Cut Out Anything 13.8 (SlimSAM, quantized; SAM 2.1 tiny 33.1) + Transformers.js ≈ 1 – 2 ·
  56 Flash Player 15.3 (Ruffle) · 58 Map Converter 40 (GDAL: 28.2 + 11.6 data) · 59 Retro DOS ≈ 8 – 18 (js-dos) · U2 Full
  Python ≈ 45 (Pyodide 13.9 measured + numpy / pandas / matplotlib, est.) · U7 PROJ ≈ 12 (est., with its database) · 104 Typst
  Studio ≈ 15 (the compiler + its fonts, est.) · 108 Audio Editor ≈ 10 – 20 (Wavacity, est.).
- **Large — over 60 MB:** 5 Vocal Remover 180.5 (HTDemucs; 113.1 for vocals only with Open-Unmix) · 22 LaTeX ≈ 175 (est.)
  · 50 Packet Capture 76 (Wiregasm: 73.4 + 2.6) · 51 Scratch 87 (the GUI) + the sprite and sound library it normally
  fetches from Scratch's servers · 67 Object Eraser 208 (LaMa) · 69 Data Notebook ≈ 70 (JupyterLite, est.).
- **Off the list:** U1 Hindi voices (owner's rule, 20 Nov 2026: no Hindi work).
- **In place of a tab's engine:** U3 our own FFmpeg build ≈ 36 – 46 MB in place of FFmpeg's 31 today (est.: + 5 – 15).
- **What could make room, biggest first** (Speech to Text, 238 MB, was removed on 20 Nov 2026): Text-to-Speech's Kokoro voices (US / UK) 94 MB or Piper's (Indian English) 73 MB · Code
  Formatter's Biome 67 MB (Prettier, JavaScript, would format those languages instead) · a whole tab's engine: Photo
  Dictionary 34, FFmpeg 31, OCR 27, EXIF 24. Or, removing nothing: a **second GitHub Pages site** of the owner's
  (`ddastoor.github.io/<another repo>/`) for big models — the same web address (origin), so the CSP and the "served from
  this site" rule hold, with its own 1 GB.

## Round 1 — top picks
| # | New tab | Open-source project | Engine | Download | Platform | Status |
|---|---|---|---|---|---|---|
| 2 | **Photo Upscaler**: 2× / 4× AI super-resolution, sharpen blurry or small photos | Real-ESRGAN general-x4v3 (BSD-3-Clause) | ONNX Runtime Web (already on the site) | 4.87 MB pinned ONNX | both | **built 23 Dec 2026** — CLAUDE.md §3 "Photo Upscaler" (`upscale`, +4.96 MB) |
| 4 | **Document Converter**: DOCX ⇄ Markdown / HTML / EPUB / ODT (owner, 20 Nov 2026: "include all the Pandoc uses when you come to the Pandoc app" — when it is built, every popular Pandoc use gets its own button, as in the FFmpeg tab, no command line needed; search the web for the popular uses first; what pandoc.wasm cannot do is added beside it by STANDING RULE #1 or said in the tab) | Pandoc | official pandoc.wasm | ≈ 50 MB | PC | waiting |
| 5 | **Vocal Remover / Karaoke**: split vocals from music | Demucs (stem separation) | ONNX Runtime Web | 80+ MB model | PC | waiting |

## Round 1 — also good fits
| # | New tab | Project | Notes | Status |
|---|---|---|---|---|
| 6 | **GIF Maker**: video or photos → high-quality GIF | gifski (Rust) | best-quality GIF encoder | **built 5 Dec 2026** — CLAUDE.md §3 "GIF Maker" (gifski-wasm, 0.31 MB on the site) |
| 7 | **AVIF / JPEG XL Converter** | `@jsquash/avif` (libavif) + `@jsquash/jxl` (libjxl) single-thread WASM | batch encode/decode AVIF & JXL ⇄ JPG/PNG/WebP/HEIC, lossy & lossless, ZIP export | **built 22 Dec 2026** — CLAUDE.md §3 "AVIF / JPEG XL Converter" (`avifjxl`, +7.0 MB) |
| 8 | **age Encrypt**: modern file encryption | age / rage format | files open with the standard `age` tool on any computer; can use our libsodium | **built 21 Dec 2026** — CLAUDE.md §3 "age Encrypt" (`libsodium.js` + `hash-wasm`, verified vs C2SP/CCTV vectors, ≈ 0 MB) |
| 9 | **Shamir Secret Split**: split a password into N parts, any K recover it | ssss-style, in our own C | small; good for family emergency info | **built 21 Dec 2026** — CLAUDE.md §3 "Shamir Secret Split" (`shamir.wasm`, 10.7 KB) |
| 11 | **BPM & Key Detector** for songs | own C MIR DSP (`bpmkey.wasm`, 27 KB) | 5-band SuperFlux BPM + 24-key HPCP + Camelot/Open Key + tuning + Tap Tempo + CSV/TSV | **built 22 Dec 2026** — CLAUDE.md §3 "BPM & Key Detector" (`bpmkey`, ≈ 0 MB) |
| 12 | **CSV/Excel SQL**: query big spreadsheets with SQL | DuckDB-wasm (official) | PC; complements the SQLite tab | waiting |

## Round 2 — reuse engines already on the site (cheapest)
| # | New tab | Built from | What it does | Platform | Status |
|---|---|---|---|---|---|
| 17 | **Video Face Blur** | MediaPipe BlazeFace (already used by Blur & Redact) + WebCodecs | Blur every face (or chosen ones) through a whole video before sharing | both | **built 4 Dec 2026** — CLAUDE.md §3 "Video Face Blur" |
| 18 | **Label & Sticker Sheet Maker** | zxing-cpp + MuPDF (both on the site) | QR codes, barcodes or addresses laid out on standard A4 label sheets (e.g. 24 / 48 / 65 per page) → PDF to print | both | **built 5 Dec 2026** — CLAUDE.md §3 "Label & Sticker Sheets" |

## Round 2 — new open-source engines
| # | New tab | Open-source project | Engine | Download | Platform | Status |
|---|---|---|---|---|---|---|
| 19 | **Music Tag Editor**: title, artist, album, cover art for MP3 / M4A / FLAC / OGG / Opus / WAV | TagLib 2.3.2 (`taglib-wasm`, MIT + LGPL-2.1/MPL-1.1) | official `taglib-web.wasm` (722 KB) + Opus cover supplement | +0.8 MB | both | **built 21 Dec 2026** — CLAUDE.md §3 "Music Tag Editor" (`musictag`) |
| 20 | **Duplicate Photo Finder**: find exact and near-duplicate photos to clean up a gallery | perceptual hashing (dHash/pHash, the method used by imagededup / dupeGuru) | own C in imgproc | none | both (folder picker on PC, multi-select on phones) | **built 10 Dec 2026** (`dupphotos` — CLAUDE.md §3 "Duplicate Photo Finder": Meta's PDQ ported to C in imgproc.wasm — chosen over pHash and dHash by measure, its eight turns and mirrors at once —, each near pair compared pixel by pixel (the same picture, an edited copy: something put on one, a few characters changed at the photos' own resolution); the photo kept, the copies marked, side by side; moved into a folder "Duplicates" on a PC; a list (.csv)) |
| 21 | **Whiteboard / Sketch Diagrams** (owner: keep): hand-drawn style diagrams, export PNG/SVG, open/save .excalidraw files | `roughjs@4.6.6` (MIT) + lazy `@jsquash/oxipng` PNG & `svgo.wasm` SVG | JS rendering (`roughjs` already bundled for Mermaid) + lazy WASM export | ≈ 0 MB (+30 KB) | PC | **built 23 Dec 2026** — CLAUDE.md §3 "Whiteboard / Sketch Diagrams" (`whiteboard`) |
| 22 | **LaTeX Editor**: write LaTeX, get a PDF, fully offline | BusyTeX (TeX Live → WebAssembly; pdfTeX / XeTeX / LuaTeX) | own build from upstream; a curated package set hosted here (no package server) | large (≈ 175 MB with packages) | PC | waiting |
| 23 | **Circuit Simulator**: build electronic circuits and watch current flow (students, hobbyists) | Falstad / Sharp CircuitJS1 (GPL-2.0) | JavaScript (Java compiled with GWT) — no compiled equivalent | ≈ 2 MB | PC (works on tablets) | waiting |
| 24 | **Sky Map / Planetarium**: point the phone at the sky to name stars and planets | Stellarium Web Engine (AGPL-3.0, C) | official C source → wasm; star catalogue subset hosted here | tens of MB | both (sensors on phones) | waiting |
| 26 | **Certificate Maker**: CSR, self-signed certificates, PEM ⇄ DER ⇄ PFX/P12 | Native WebCrypto + pure ASN.1 DER (RFC 5280, RFC 2986, RFC 7292 PBES2) | verified against OpenSSL 3.5.5; complements Certificate Decoder | ≈ 0 MB | PC (Software) | **built 21 Dec 2026** — CLAUDE.md §3 "Certificate Maker" (`certmaker`) |
| 27 | **WireGuard Config Generator**: keys + config file + QR for the phone app | WireGuard config format | our libsodium (X25519) + zxing QR | none | PC (Software) | **built 21 Dec 2026** — CLAUDE.md §3 "WireGuard Config Generator" (`libsodium.js` + `qrdraw.ts` + `fflate`, ≈ 0 MB) |
| 28 | **Code Runner**: Lua / Ruby / PHP / C snippets | Lua (MIT, C), ruby.wasm (official), php-wasm (official), wasm-clang (Apache-2.0) | own Lua build; official builds for the others | Lua < 1 MB; others 10–40 MB each | PC (Software) | waiting |
| 29 | **Password Breach Check** (inside Password Strength) | Have I Been Pwned "Pwned Passwords" range API (free, no key) | only the first 5 characters of the password's SHA-1 are sent (k-anonymity); **needs the owner's approval of a new data-API host** (`api.pwnedpasswords.com`) | none | PC (Software) | waiting |

## Upgrades to existing or planned tabs (round 2)
| # | Upgrade | Project | Notes | Status |
|---|---|---|---|---|
| U1 | **Hindi voices** in Text-to-Speech | Piper `hi_IN` voices (pratham, rohan) | same Piper engine already on the site; dataset licence is non-commercial (personal use is fine). The owner skipped Hindi for OCR, so ask first. | waiting |
| U2 | **"Full Python"** option in the planned Python tab | Pyodide (MPL-2.0, official CPython wasm) | numpy / pandas / matplotlib beside the built-in CPython 3.14 (standard library only); ≈ 10–30 MB, loaded only when chosen | waiting |
| U3 | **Our own FFmpeg build** for the FFmpeg tab (owner, 26 Nov 2026: the three new FFmpeg uses that need it go here — the other 22 are to-do #32): **(1) a good video stabiliser** — vid.stab (GPL-2.0; `vidstabdetect` + `vidstabtransform`, two passes; FFmpeg 5.1's `deshake` only moves the picture against the shake); **(2) high-quality pitch and speed change** — Rubber Band (GPL-2.0; `rubberband`; `atempo` crossfades its pieces — 1.3 dB lower on noise-like sound, to-do #23); **(3) VP9 and H.265 encoding** — libvpx-vp9 and x265 built without threads (in ffmpeg.wasm 0.12 they wait for ever for worker threads; GitHub Pages cannot give SharedArrayBuffer) | current FFmpeg (8.x) + the libraries the tab uses now (x264, LAME, Opus, Vorbis, libvpx, libwebp, freetype / fribidi / libass, zimg) + vid.stab + Rubber Band, compiled by us to WebAssembly (Emscripten, as ffmpeg.wasm's own build scripts, or libav.js's "fat" variant — docs/WASM-AUDIT.md, tab 149) | ≈ 1 – 2 days, then every FFmpeg job's suites again (FFmpeg changed some filters since 5.1: `silenceremove`); the stereo Opus workaround of to-do #23 (`OPUS_SAFE`) comes out if the new build passes the stereo checks; size ≈ 36 – 46 MB in place of today's 31 (est.) | waiting |

## Round 3 — open-source projects from anywhere (not only GitHub)

### Documents, images, media
| # | New tab | Open-source project | Engine | Platform | Status |
|---|---|---|---|---|---|
| 35 | **DjVu → PDF / reader**: old scanned books (archive.org, Indian digital libraries) | DjVuLibre (GPL, C, SourceForge) | own wasm build | both | waiting |
| 36 | **Metadata Remover for any file**: PDF, Word, MP4, MP3, images — see it and strip it before sharing | ExifTool WASM + MuPDF WASM + `fflate` OOXML/ODF + lossless MP3/WAV/FLAC | ExifTool (`-all=` + QuickTime timestamps), MuPDF (PDF Info/XMP/PieceInfo), binary/XML scrubbers | both | **built 21 Dec 2026** — CLAUDE.md §3 "Metadata Remover" (`metastrip`, ≈ 0 MB) |
| 37 | **Hidden Message** (Steganography in Photo / Audio): hide & encrypt secret text or files in PNG photos or 16-bit PCM WAV audio | `stego.wasm` (7.6 KB Feistel LSB) + `libsodium.js` (Argon2id + ChaCha20-Poly1305) + `fflate` + OxiPNG | own wasm + existing libsodium/OxiPNG | both | **built 22 Dec 2026** — CLAUDE.md §3 "Hidden Message (Steganography)" (`stego`, ≈ 0 MB) |
| 38 | **RAW Photo Developer**: camera RAW (DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2…) → JPG/PNG/WebP with 16-bit exposure, WB, highlights, shadows & histogram | LibRaw 0.22.1 (`@colorhythm/libraw-wasm`, MIT + LGPL-2.1/CDDL-1.0) + `rawtone.wasm` (6.2 KB) | existing WASM + our tone-mapper WASM | both | **built 23 Dec 2026** — CLAUDE.md §3 "RAW Photo Developer" (`rawphoto`, +0.96 MB) |
| 39 | **Any-Format Image Converter**: TIFF (incl. multi-page → PDF), PSD, TGA, BMP, ICO, DDS, HDR, QOI, PPM, PCX, XBM… | ImageMagick 7.1 (`@imagemagick/magick-wasm`, Apache-2.0) | official wasm build | both | **built 23 Dec 2026** — CLAUDE.md §3 "Any-Format Image Converter" (`imgconv`, +15.9 MB) |
| 40 | **Panorama Stitcher**: join overlapping photos into one wide picture | OpenCV stitching module (Apache-2.0, C++) | own wasm build (opencv.js lacks stitching) | PC | waiting |
| 41 | **Favicon & App-Icon Maker**: one logo → favicon.ico + all PNG sizes + SVG render | `@jsquash/resize` + `@jsquash/oxipng` + `svgo.wasm` + binary ICO writer | existing WASM engines (replaces 2.4 MB resvg with browser SVG + OXVG) | both | **built 21 Dec 2026** — CLAUDE.md §3 "Favicon & App-Icon Maker" (`favicon`, ≈ 0 MB) |
| 42 | **Audio Effects**: equaliser, bass boost, reverb, echo, chorus, fade, normalise | `audiofx.wasm` (35 KB C99 DSP) + `audio.wasm` LAME MP3/WAV | own wasm build + existing LAME | both | **built 23 Dec 2026** — CLAUDE.md §3 "Audio Effects" (`audiofx`, ≈ 0 MB) |
| 43 | **MIDI Player → MP3**: play .mid files with real instruments and save audio | FluidSynth (LGPL, C) + a free General MIDI SoundFont | own wasm build + our LAME | both | waiting |

### Science, makers, software
| # | New tab | Open-source project | Engine | Platform | Status |
|---|---|---|---|---|---|
| 45 | **Number Theory Console**: factor and test numbers of any size, polynomials, modular arithmetic | PARI/GP (GPL, C; University of Bordeaux) | official WebAssembly build (or own) | PC | waiting |
| 46 | **3D Model from Code → STL**: write a shape, preview it, export for 3D printing | OpenSCAD (GPL, C++) | official openscad-wasm | PC | waiting |
| 47 | **Offline Wikipedia Reader**: open a downloaded .zim file (Wikipedia, Wiktionary, Stack Exchange) and browse it with no internet | Kiwix libzim (GPL, C++) | own wasm build | both (PC best: files are GBs) | waiting |
| 48 | **ESP32 / Arduino Flasher + Serial Monitor** | esptool-js (Espressif, Apache-2.0) | JavaScript + Chrome's Web Serial | PC (Chrome) | waiting |
| 49 | **R Console**: run R scripts and plots | webR (official R → wasm; R is GPL) | official wasm build | PC | waiting |
| 50 | **Packet Capture Viewer**: open .pcap/.pcapng files with Wireshark's own dissectors | Wiregasm (Wireshark → wasm, GPL) | official-community wasm build | PC (Software) | waiting |
| 51 | **Scratch for Kids**: block programming, save/open .sb3 files | Scratch GUI (MIT Scratch Foundation, BSD-3) | JavaScript, self-hosted | PC / tablet | waiting |

### Asked about by the owner (16 Nov 2026)
| # | New tab | Open-source project | Engine | Platform | Status |
|---|---|---|---|---|---|

**#54 Diagram Editor — built 28 Nov 2026** (the tab `diagram`; CLAUDE.md §3 "Diagram Editor"): its legal notes, the owner's question and its answer, the size check and the stateless plan were here; what was built follows them (the licence of v32.7.7 read again: plain Apache 2.0; the tab is called "Diagram Editor", not draw.io; draw.io's own loading logo left out of its page).
- **Not to be built until the owner says so** (the size rule).

### Need the owner's approval of a new data-API host (like the dictionary APIs)
| # | New tab | Data source | What is sent | Status |
|---|---|---|---|---|
| 52 | **Food Label Scanner**: scan a food barcode → ingredients, nutrition, allergens, Nutri-Score | Open Food Facts (open data, ODbL; free, no key) | the barcode number only | waiting |
| 53 | **Book Lookup by ISBN**: scan a book's barcode → title, author, cover, editions | Open Library (Internet Archive; free, no key) | the ISBN only | waiting |

### Upgrades to existing tabs (round 3)
| # | Upgrade | Project | Notes | Status |
|---|---|---|---|---|
| U4 | **Compress PDF: JBIG2** for black-and-white scans (often 5–10× smaller) | jbig2enc (Apache-2.0, C++) + Leptonica | own wasm build | waiting |
| U5 | **Doc Scanner / Make Searchable: unpaper** — deskew, remove black borders and specks | unpaper (GPL-2.0, C) | own wasm build | waiting |
| U6 | **Prime / LCM / GCD beyond 64 bits** | GMP (LGPL, C) | own wasm build; primality and GCD/LCM of any size | waiting |
| U7 | **Coordinates: UTM and other map grids** | PROJ (MIT, C++) | own wasm build | waiting |

## Round 4 — ready-made WebAssembly modules to use as they are (20 Nov 2026)
Asked by the owner: "are there any other ready popular interesting webassembly modules that u can pull in as is and make
a new app out of?" Answered with the ready-made ones already above (#2, #4, #7, #12, #28, #39, #46, #49; IDEAS.md: Typst,
Verovio, basic-pitch) and these new ones (npm versions checked 20 Nov 2026):
| # | New tab | Ready-made module | Platform | Status |
|---|---|---|---|---|
| 55 | **Cut Out Anything** (owner, 20 Nov 2026: "add it to potentials" — keep on the list): tap an object, pet or product in a photo → transparent PNG (the Background Remover does people only) | Segment Anything (SlimSAM / SAM 2 small) through Transformers.js 4.3 on ONNX Runtime Web (already on the site), Apache-2.0 | both | waiting |
| 56 | **Flash Player**: play old .swf games and animations offline (the user's own files) | Ruffle 0.8.0 (`@ruffle-rs/ruffle`, Rust → wasm, MIT OR Apache-2.0) | PC | waiting |
| 57 | **Lottie Viewer & Converter**: open .json / .lottie animations, recolor, convert .json ⇄ .lottie, export GIF / PNG / frames ZIP | ThorVG (`@lottiefiles/dotlottie-web` 0.85.0, MIT, self-hosted) + `gifski-wasm` | both | **built 23 Dec 2026** — CLAUDE.md §3 "Lottie Viewer & Converter" (`lottie`, +1.2 MB) |
| 58 | **Map File Converter**: KML / KMZ ⇄ GPX ⇄ GeoJSON ⇄ Shapefile ⇄ CSV | GDAL (`gdal3.js` 2.8.1, LGPL-2.1) | both | waiting |
| 59 | **Retro DOS PC**: run old DOS programs and games the user owns | js-dos 8.5 (DOSBox → wasm, GPL-2.0) | PC | waiting |
| 60 | **Code Screenshot**: code → a styled, syntax-highlighted PNG / SVG | Stateful 18-language lexer + `@jsquash/oxipng` WASM + `svgo.wasm` (standalone SVG, zero `<foreignObject>`) | PC (Software) | **built 21 Dec 2026** — CLAUDE.md §3 "Code Screenshot" (`codeshot`, ≈ 0 MB) |

## Round 5 — everyday tools (20 Nov 2026)
Asked by the owner: "any other cool open source projects out there that I could actually use in day-to-day life?" —
the owner said "add all ten". Every one runs in the browser on the device; none uploads anything. Build none until picked.
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 62 | **Authenticator Export Reader**: read Google Authenticator's "Transfer accounts" QR (`otpauth-migration://`) → each account with its own QR, to back up 2FA or move it to another app | zxing-wasm + devcore's protobuf reader (on the site) | both | **built 21 Dec 2026** — CLAUDE.md §3 "Authenticator Export Reader" (`zxing-cpp` + `hash-wasm` + `keys.wasm`, ≈ 0 MB) |
| 63 | **Photo Organizer**: rename photos by the date taken, shift a wrong camera clock, find photos without a date | ExifTool (on the site) + File System Access | PC | **built 10 Dec 2026** (`photoorg` — CLAUDE.md §3 "Photo Organizer": ExifTool's library driven by our Perl in one interpreter a worker — the date taken, its source and the camera of every photo and video; renames by patterns into year / month / day folders, companions together, clashes numbered, swaps through temporary names; a camera's clock put right — an amount, a photo whose real time is known, one zone to another — with its sidecars; dates written into photos without one; every change undone; a list (.csv)) |
| 64 | **Subtitle Sync**: shift or stretch an .srt to match a video, or line it up with the speech automatically (ffsubsync's method, MIT) | audio.wasm + a voice detector (RNNoise's, on the site) — built with Earshot (measured better: docs/WASM-AUDIT.md 222) | both | **built 5 Dec 2026** — CLAUDE.md §3 "Subtitle Sync" |
| 67 | **Object Eraser**: paint over a photobomber, a wire or a blemish and it is filled in | LaMa (Apache-2.0) on ONNX Runtime Web (on the site), ≈ 200 MB model | PC | waiting |
| 68 | **KeePass Vault Viewer**: open a .kdbx (KeePass, KeePassXC, KeePassDX), search, copy passwords, 2FA codes | `hash-wasm` + `libsodium.js` + WebCrypto + `fflate` + `keys.wasm` + our 11 KB `kdbx.wasm` (AES-KDF, Salsa20, Twofish-256) | both | **built 21 Dec 2026** — CLAUDE.md §3 "KeePass Vault Viewer" (`keepass`, ≈ 0 MB) |
| 69 | **Data Notebook**: pandas and charts on a CSV / Excel file, offline | JupyterLite (BSD-3) on Pyodide (MPL-2.0) | PC | waiting |
| 70 | **CyberChef**: 74 composable binary-safe data, encoding, cipher, compression, hashing, extraction & forensics operations + Magic auto-detect & breakpoints | `hash-wasm` (WASM) + `fflate` + WebCrypto + native workbench (upstream `cyberchef` rejected: `eval` CSP break + 95 dup deps) | PC | **built 23 Dec 2026** — CLAUDE.md §3 "CyberChef" (`cyberchef`, ≈ 0 MB) |

## Round 6 — asked for by the owner (20 – 21 Nov 2026)
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 72 | **PDF / EPUB Creator** (owner, 21 Nov 2026: "add a new potential app … PDF/EPUB creator … PC only … kind of like a rich text editor where the user can either type, copy, paste, and even embed another PDF and copy paste pictures, insert pictures, and finally there should be an option to convert to either PDF or EPUB. Use all the existing functionality that is already there"): a rich-text editor (headings, bold / italic / underline, lists, links, tables, alignment); text typed or pasted (pasted web / Word text keeps its formatting, cleaned); pictures pasted, dropped or inserted (the camera beside the picker — owner rule); another PDF embedded — its pages as pictures, or chosen pages; then **Save as PDF** or **Save as EPUB** | Reuses what is on the site: MuPDF's HTML engine and Noto Sans (`src/lib/htmlpdf.ts`, the GST Invoice / Resume PDFs — fonts subset, links kept), the EPUB writer of PDF → EPUB (`src/lib/pdf2epub.ts`: XHTML pages, nav, NCX, JPEGs), MuPDF to draw an embedded PDF's pages, the codec worker (MozJPEG / OxiPNG) and the shared picture picker with camera; the editor itself is the browser's own editing on our TypeScript (as the Markdown Editor's toolbar) — WebAssembly first would be checked for any editor engine before a JS one (ProseMirror ≈ 0.3 MB if needed). Size: ≈ 0 MB new (no new engine); a JS editor library at most ≈ 0.3 MB | PC | **built 5 Dec 2026** — CLAUDE.md §3 "PDF / EPUB Creator" (0.71 MB: Noto Sans bold italic and the tab; no editor library) |
| 74 | **JS/TS → WebAssembly sweep** (not a tab — moved here from `todo.md` item 1 by the owner, 21 Nov 2026: "for now move 'JS/TS → WebAssembly sweep' from to-do to potentials.md"; the owner's words when it was added, 17 Nov 2026: "Do another sweep and as far as possible replace as much JS/TS code as you can into WebAssembly modules (JS/TS to WebAssembly build-out) if possible, only if doable and possible"): follow STANDING RULE #1 (an existing tried-and-tested WebAssembly module first — used for what it covers, the rest beside it; else our own WebAssembly build from open-source code, a port where the code exists only as JS/TS; JS/TS kept only where that is not doable, the reason in CLAUDE.md §3a) and STANDING RULE #2 (extensive tests for whatever moves). Starting points: CLAUDE.md §3a's "JavaScript-only components" table and audit list (`src/lib/curl.ts` → devcore; zip.js, mediabunny, OpenPGP.js, Mermaid, Prettier, TensorFlow.js) and its "Deliberately left in TypeScript" notes; then every `src/tools/**/*.ts` and `src/lib/*.ts` for loops, parsers and maths still in TypeScript | per item: an existing module where one fits, else our own Rust / C build into `wasm/` | — | waiting |

## Round 7 — things people didn't know they needed (21 Nov 2026)
Owner, 21 Nov 2026: "think of some cool new app ideas and utilities which we humans didn't know we needed. But once we
use them, we wonder how we existed without them" — then: "Add all these latest suggestions to potentials.md." Each runs
on the device and keeps nothing between visits; most only put engines already on the site together (size: ≈ 0 MB new).
**Windows and Linux alike (owner, 21 Nov 2026: "make a note that all these most recent PC Power tools … obviously work on
both Linux and Windows"):** every PC tool of this round — the Folder Space Map, the Backup Checker and Clean Link among them, Lecture Video →
Slides, Regex from Examples — works the same on Windows and Linux (Chrome or Edge; X11 and Wayland), as every tab must
(CLAUDE.md §1, rule 8); its suite runs on both kinds of system's paths and file dialogs where they differ.
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 79 | **Phone ⇄ PC Beam**: send files or text between a phone and a PC straight over the Wi-Fi — no app, account or server: the two screens connect by scanning each other's QR codes (the connection offer and answer, compressed), then the browser's own peer-to-peer link carries the files | WebRTC DataChannels (`iceServers: []`) + `zxing-cpp` + `fflate` + SHA-256 verification | both | **built 21 Dec 2026** — CLAUDE.md §3 "Phone ⇄ PC Beam" (`beam`, ≈ 0 MB) |
| 85 | **Lecture Video → Slides PDF**: drop a recorded class or webinar → each slide caught once when it changes → a searchable PDF of the slides (and their text as .txt) | WebCodecs + mediabunny or ffmpeg.wasm, imgproc (slide changes), Tesseract, MuPDF — all on the site | PC (long videos) | **built 5 Dec 2026** — CLAUDE.md §3 "Lecture Video → Slides" |
| 86 | **Your Handwriting as a Font**: print a grid, fill it by hand, photograph it → a .ttf / .otf of your own handwriting to use anywhere | imgproc (the page found and straightened) + tracing (potrace / vtracer — #1's) + a font writer: candidates Google's `write-fonts` (Rust, Apache-2.0 / MIT) as own wasm, fontTools in the Python tab's CPython | both | waiting |
| 90 | **Family Emergency Card**: a wallet card (85.6 × 54 mm) and a bag sticker with blood group, allergies, medicines and emergency numbers, as text and a QR any phone reads offline → printable PDF; "Save details / Load details" as a file of your own, like the GST Invoice | zxing + MuPDF's HTML layout with Noto Sans (on the site) | both | **built 5 Dec 2026** — CLAUDE.md §3 "Family Emergency Card" (the pages as vectors, `src/lib/vecpage.ts`, not MuPDF's HTML layout; a lock-screen picture beside the card and the stickers) |
| 91 | **PDF Library Search** (owner, 21 Nov 2026: "ok add PDF Library Search" — from the second batch of round 7's question; asked how a web app takes a folder: the browser hands the page the files the reader picks or drops, nothing goes to a server): choose or drop a folder of PDFs and EPUBs ("Choose a folder", a folder dragged from Explorer / Dolphin, or File System Access on Chrome for PCs — Chrome's dialog says "upload", though the files only reach the page in the browser) → every word of every file searchable, each hit with its page and a small preview, a click opens that page; the index lives in memory and goes with the tab | MuPDF (on the site: text of PDFs and EPUBs, page previews) + an index and search of our own in WebAssembly (textcore / textkit) | both (folders on PCs; on phones many files picked at once) | **built 5 Dec 2026** — CLAUDE.md §3 "PDF Library Search" (0.28 MB: the tab and its worker; the index SQLite's FTS5, on the site, not one of our own in textcore — docs/WASM-AUDIT.md 228) |
| 92 | **Social Media Sizer** (owner, 21 Nov 2026: "add to potentials.md … Social Media Sizer" — round 7's second batch): one photo → every size at once — WhatsApp DP, Instagram post (square and 4 : 5), story, carousel slices and the 3 × 3 grid, YouTube thumbnail, LinkedIn and X banners — the crop following the faces; each picture saved, or all as a .zip | MediaPipe BlazeFace (on the site) + @jsquash/resize and MozJPEG (on the site) + fflate (on the site) | both | **built 4 Dec 2026** — CLAUDE.md §3 "Social Media Sizer" |
| 94 | **Pulse from Your Fingertip** (owner, 21 Nov 2026: "add … Pulse from Your Fingertip"): a finger over the phone's back camera with the flash on → the pulse in about 20 seconds from the red light that changes with each heartbeat (photoplethysmography), with a signal-quality bar and the wave drawn; "not a medical device" said plainly. The flash is switched on by the page where the browser allows it (Android Chrome); iPhone Safari gives a page no flash control — bright light behind the finger instead, less sure | the camera (`src/lib/livecam.ts`) + own C (band-pass filter, peaks and autocorrelation; in audio.wasm or a small module of its own) | mobile only (needs a phone's camera and flash) | waiting |
| 95 | **Regex from Examples** (owner, 21 Nov 2026: "add … Regex from Examples"): type a few strings that should match (and, optionally, some that should not) → the regular expression — digits as \\d, repeats folded, case and anchors as chosen — with "Try it in the Regex Tester" | `@pemistahl/grex@1.0.2` (Peter M. Stahl, Rust → WebAssembly, Apache-2.0, `grex_bg.wasm` 1.36 MB) + JS/Python dialect & negative-example tightening supplement | PC (Software) | **built 21 Dec 2026** — CLAUDE.md §3 "Regex from Examples" (`regexgen`, +1.4 MB) |
| 97 | **Printable Paper** (owner, 21 Nov 2026: "add …" — round 7's third batch): graph (1 / 2 / 5 mm), dotted, isometric, hexagonal, music staff, calligraphy and handwriting guides, kids' letter-tracing sheets (A – Z, 0 – 9, cursive), planner pages (day, week, month, to-do) → a PDF at the exact size (A4, A5, Letter) with margins for a binder | MuPDF (on the site: vector lines at exact sizes) + the handwriting and Noto fonts on the site | both | **built 5 Dec 2026** — CLAUDE.md §3 "Printable Paper" (0.11 MB: the tab and the Hershey fonts' single strokes for tracing) |
| 99 | **Best Shot from a Video** (owner, 21 Nov 2026: "add …" — round 7's third batch): a short video of kids, pets or a moment → the sharpest frames where every face has its eyes open (and smiles, if asked) → full-size photos | WebCodecs + mediabunny, MediaPipe Face Landmarker (its blink and smile scores), imgproc (sharpness), MozJPEG — all on the site | both | **built 4 Dec 2026** — CLAUDE.md §3 "Best Shot from a Video" |
| 102 | **Folder Space Map** (owner, 21 Nov 2026: "add …" — round 7's third batch); asked whether a whole drive would run out of memory — no: only the files' names, sizes and dates are read, never their contents (a million files ≈ 100 MB of list), and Chrome keeps pages out of system folders and, it seems, the top of a drive — so a big folder (Documents, Downloads, Videos, a data drive's folders)): what fills a folder as nested boxes, the biggest, oldest and duplicate files (same size first, then only those hashed in 4 MB slices) | File System Access (Chrome, Edge on PCs) + hash-wasm (on the site) + an own treemap layout in WebAssembly | PC — Windows and Linux | **built 10 Dec 2026** (`spacemap` — CLAUDE.md §3 "Folder Space Map": d3-hierarchy's squarify ported to Rust in devcore-folders.wasm, every box d3's to the last bit; biggest, oldest, newest, kinds, extensions; duplicates by the first 4 MB, then whole) |
| 104 | **Typst Studio** (owner, 21 Nov 2026: "add …" — round 7's fourth batch, open-source projects included): write letters, reports, résumés, invoices and slides in Typst's simple markup → a beautiful PDF beside it, updated as you type; templates to start from; open / save .typ files. Typst's online package registry is code fetched at run time — not allowed: a chosen set of packages is hosted here instead | official `@myriaddreamin/typst-ts-web-compiler@0.7.0` + `@myriaddreamin/typst-ts-renderer@0.7.0` (Apache-2.0, Rust → WASM) + 15 self-hosted fonts + 4 offline `@local/*` packages | PC | **built 23 Dec 2026** — CLAUDE.md §3 "Typst Studio" (`typst`, +32.6 MB) |
| 105 | **Air-Gap File Transfer** (owner, 21 Nov 2026: "add …" — round 7's fourth batch): move files or text between offline devices with zero Wi-Fi/Bluetooth/USB — animated error-correcting fountain-code QR stream scanned by the other device's camera | RFC 6330 `raptorq@1.7.24` (Apache-2.0, Rust → WASM, 235 KB) + RFC 9285 Base45 + `fflate` + `zxing-cpp` QR/camera (on the site) | both | **built 23 Dec 2026** — CLAUDE.md §3 "Air-Gap File Transfer" (`airgap`, +0.27 MB) |
| 107 | **Simple Video Editor** (owner, 21 Nov 2026: "add …" — round 7's fourth batch, open-source projects included): a timeline — trim, split and join clips and photos, text titles, music with fades, simple transitions → MP4 (H.264 / AAC), all in the browser | Omniclip (omni-media/omniclip, open source, on the browser's WebCodecs — its licence and upkeep to check) or our own on mediabunny + WebCodecs (on the site) | PC | waiting |
| 108 | **Audio Editor** (owner, 21 Nov 2026: "add …" — round 7's fourth batch, open-source projects included): Audacity in the browser — several tracks, cut / copy / paste, effects, noise reduction, fades, record → WAV / MP3 | Wavacity (Audacity compiled to WebAssembly, GPL — its upkeep and size to check) + our LAME for MP3 (on the site) | PC | waiting |
| 111 | **Trip Settle-Up** (owner, 21 Nov 2026: "add …" — round 7's fifth batch): every expense of a trip or a shared flat's month — who paid, how much, for whom (everyone, some of them, or unequal shares) → each person's balance in whole paise and **the fewest payments that settle everyone** (exact for groups up to about 20: a search for groups whose balances cancel; beyond that, the largest debt paid to the largest credit — never more than one payment fewer than the people), each payment with a UPI QR and link for the exact amount to the payee's UPI ID, and a summary to share on WhatsApp; "Save details / Load details" as a file of one's own (like the GST Invoice), since nothing is kept between visits. Unlike #78 (one bill, by photo) and the Tip & Bill Splitter (one bill, equal shares) | own C in mathcore (balances, the settlement search) + the QR tab's `upi()` and zxing (on the site) | both | **built 5 Dec 2026** — CLAUDE.md §3 "Trip Settle-Up" (27 KB: the tab; mathcore's `m_trip_split` and `m_settle` — docs/WASM-AUDIT.md 229) |
| 112 | **Backup Checker** (owner, 21 Nov 2026: "add …" — round 7's fifth batch): choose the original folder and its copy (an external disk, a pen drive, a network share mounted on the PC) → every file compared: missing from the copy, extra in it, changed (size and date first; the contents by hash when asked — BLAKE3 in 4 MB slices in the hash worker), moved to another folder (found by its hash), and names the other system cannot hold (Windows' forbidden characters and reserved names, two names differing only in case — fine on Linux, one file on Windows —, paths beyond 260 characters, files over 4 GB for a FAT32 pen drive) → a report to save (.txt / .csv); nothing is ever written to either folder. Only names, sizes and dates are read unless the contents are compared (as #102) | File System Access (Chrome, Edge on PCs) + hash-wasm (on the site) + own Rust in devcore for the comparison | PC — Windows and Linux | **built 10 Dec 2026** (`backup` — CLAUDE.md §3 "Backup Checker": two folders matched folder by folder in devcore-backup.wasm — names written otherwise, a drive's clock, the names Windows or Linux cannot hold —; the contents by BLAKE3 on request, moves found by their contents; a report (.txt) and a list (.csv)) |

## Round 8 — free online data (21 Nov 2026)
Owner, 21 Nov 2026: "Any cool new app ideas so that the app connects to free APIs out there on the internet, whether it's
sports, wallpapers, space, cool facts, trivia, something fun, anything?" — then picked the three below. Each fetches
**data** from a public service, which the hard requirements allow (CLAUDE.md §1, rule 2) — but every host must first be
approved by the owner and added to the CSP's `connect-src`, §3a "Approved data APIs" and `no-external.e2e.mjs` (picking
the tab after the size check is that approval). Only services that need **no key or account** (a key in a public page is
public). Pictures are fetched through `connect-src` and shown from `blob:` URLs, so `img-src` stays `'self'`; only the
search words go out; a service that is down is said in words.
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|

## Round 9 — asked for by the owner (26 Nov 2026)
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|

## Round 10 — asked for by the owner (27 Nov 2026)
Asked by the owner: "Suppose we merge all the WebAssembly modules into one big WebAssembly modules for the sake of efficiency
and speed. Is that a good idea or not a good idea?" — **not done**: every tab would fetch and compile all 73 modules (213 MB)
instead of its own (the start page fetches none, the Word Counter 0.2 MB) — too large for an iPhone, and WebAssembly memory
never shrinks, so nothing could be let go when a tab is left (CLAUDE.md §4); the toolchains cannot be linked into one module
(Go's and .NET's runtimes, TeaVM's WebAssembly GC, the official Emscripten builds of FFmpeg, MuPDF, SQLite and ONNX Runtime
with their own glue); BusyBox (GPL-2.0 only) cannot be one program with MuPDF (AGPL-3.0) or Apache-2.0 code; one fault — such
as FFmpeg's damaged memory (to-do #32) — would reach every tool; any change would make every visitor fetch all of it again;
the site keeps every file under 100 MB (CLAUDE.md §5.1j). Two smaller ideas instead — the owner: "Ok, add both to potentials":
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 118 | **One module for the three small engines** (not a tab): mathcore (151.6 KB, 65 KB gzipped), crypto (57.1 KB, 23 KB) and textcore (40.2 KB, 15 KB) linked into one of about 249 KB (104 KB gzipped) — one download and one compilation where a page needs two of them. **Checked on 27 Nov 2026: likely no gain.** Only Mock Data loads two of them together (crypto and mathcore, fetched side by side — over HTTP/2 the second request costs almost nothing); otherwise they meet only when the search box (textcore, fetched on its first use) is used on a page whose tab has one of the others, at another moment; and every tab that needs one of them would fetch all three — Random Number, List Picker, Team Splitter, UUID and Line Tools' shuffle 23 → 104 KB gzipped, the search box 15 → 104 KB. Do it only if a measurement shows a gain (the time to a tab's first result, on a first visit and cached, on a PC and a phone) | our own C (`wasm/mathcore`, `wasm/crypto`, `wasm/textcore`) built into one WASI reactor with one memory; the search box keeps an instance of its own | — | waiting |
| 119 | **Fetch ahead** (not a tab): when the pointer rests on a tab's card or its tab (on phones, which have no hover: as a touch starts), start fetching what that tab needs into the browser's cache — its code at once, its engine too where the engine is small — so the tab opens and gives its first result sooner. **Checked on 27 Nov 2026:** the tabs' code is small (half of the build's 310 code files are under 7.4 KB, nine in ten under 141 KB), so fetching it ahead saves about one round trip to the site (not measured yet); the engines are what takes seconds (MuPDF 9.9 MB, ExifTool 24 MB). **Fetching an engine before its tab is used bends the owner's rule of lazy loading** (CLAUDE.md §1 rule 11, §4: an engine is fetched on first use, never as the tab opens): it would only fill the browser's cache — nothing compiled, no memory held, the release on leave unchanged —, but a card the pointer rests on and that is not opened costs its data. So: the owner's word on that first; engines of a few MB only (never Biome's 67 MB, FFmpeg's 31 MB or a model); nothing where the browser asks to save data or the connection is slow; `tests/e2e/lazy.e2e.mjs` learns the rule; measure first (a click to a tab's first view and to its first result, on a PC and a phone) | the browser's own preloading (`<link rel="modulepreload">` for a tab's code — what a click fetches anyway —, a low-priority `fetch()` for an engine) — nothing new, ≈ 0 MB | — | waiting |

## Round 11 — the phone's own hardware, mobile only (owner, 28 Nov 2026)
Owner, 28 Nov 2026: "suggest many more cool, fun, useful, wild and unique utils for potentials.md for mobile only that include
bar codes, camera, mic, gyroscope, accelormeter, bluetooth, wifi, other phone sensors, location services.. all these can pull
data from api/live servers as i said before, but all code should be statically pulled in statically and hosted on the app
site... if the particular phone model doesn't have that sensor a simple message should show up on the main page saying
something like 'sorry your phone doesn't support necessary hardware/feature'".
- **Mobile only** (`platform: 'mobile'`, hidden on PCs) — each built on what the phone's browser lets a page use; **code** only
  from this site (models and engines vendored and pinned), **data** (the services named) from their hosts while the app runs,
  each host approved when the app is picked (CLAUDE.md §1 rule 2, §3a).
- **The phone lacks it → the app's first page says so:** "Sorry — your phone doesn't support <the camera's light / Bluetooth /
  NFC / AR / a motion sensor …>, which this app needs", with what it needs and which phones have it — found by feature
  detection as the app opens (Bluetooth, NFC, AR, the battery, the torch's capability), or when no reading comes within a
  second or two after Start (motion, compass — iPhones ask for leave first; the Bubble Level and the Compass already do this).
- **Which phones:** Chrome on Android gives a page the most — Web Bluetooth, Web NFC, the torch, vibration, the battery's
  level, the network's type, the contact picker, AR (WebXR on ARCore phones); iPhones (Safari, and every iPhone browser, which
  is Safari inside) give the camera, the microphone, motion and compass (after a tap), location and Web Share, but none of
  Bluetooth, NFC, AR, the battery or vibration — there these apps show the message. A page cannot scan Wi-Fi networks or read
  signal strength, the barometer, the proximity sensor or the phone's temperature on either: none of the apps below needs them.
- **Background:** a web page works while it is open and on screen (the screen kept on where an app must keep watching); it
  cannot run with the screen off like an installed app — said in the apps that watch or count for a long time.

**The camera (and its light)**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 120 | **Torch, SOS & Morse Light**: the camera's light as a torch, a strobe, SOS, or any text flashed in Morse code; the screen as a white light where the torch cannot be switched | the camera track's `torch` (getUserMedia); the Morse table of the Morse Code tab (on the site) · ≈ 0 MB | mobile — the torch on Android (Chrome); on an iPhone where Safari offers it, else the screen | waiting |
| 121 | **Morse Reader**: point the camera at a blinking light — a torch, a lamp, another phone running #120 — or let the microphone hear the beeps → the dots and dashes read and written out as text | imgproc's brightness per frame, Web Audio, the Morse tab's table (on the site) · ≈ 0 MB | mobile | waiting |
| 124 | **Bowling Speed (cricket)**: film a delivery in slow motion from beside the pitch → tap the release and the bounce → the speed in km/h from the pitch's 20.12 m, frame by frame; a throw, a kick or a smash the same way | WebCodecs' frame times (the browser's own), our arithmetic · ≈ 0 MB | mobile (slow motion where the camera offers it) | waiting |
| 129 | **Light Painting & Long Exposure**: the phone held still stacks the camera's frames → light trails of traffic, a sparkler's writing on Diwali, star trails, silky waterfalls; saved as a photo | imgproc's frame stacking (on the site, a new op) · ≈ 0 MB | mobile | waiting |
| 130 | **Time-lapse Camera**: a sunset, a flower opening, clouds — a frame every few seconds while the screen stays on → an MP4 | WebCodecs + mediabunny (on the site) · ≈ 0 MB | mobile | waiting |
| 131 | **Motion Watch**: the phone on a shelf watches a door, a cot or a shop counter; a movement or a sound beeps and keeps snapshots with their times — nothing is sent anywhere | imgproc's frame differences, Web Audio's levels · ≈ 0 MB | mobile | waiting |
| 132 | **Clap or Smile Shutter**: a clap, a shout or everyone smiling takes the photo — group photos without running back from a timer | Web Audio's onsets; MediaPipe's face landmarks (on the site) for smiles · ≈ 0 MB | mobile | waiting |
| 133 | **Funny Face Camera**: moustaches, a turban, glasses, dog ears and masks of our own drawing on faces live; saved as a photo or a short video | MediaPipe Face Landmarker (on the site) · ≈ 0.1 MB | mobile | waiting |
| 134 | **Air Drawing**: draw in the air with a fingertip in front of the camera; the strokes stay on the video; saved as a picture or a clip | MediaPipe Hand Landmarker · ≈ 8 MB (est.) | mobile | waiting |
| 135 | **Rep Counter & Yoga Check**: the camera counts push-ups, squats and sit-ups by the body's joints; in a yoga pose it compares your joints' angles with the asana's and says what to straighten | MediaPipe Pose Landmarker (lite) · ≈ 6 MB (est.) | mobile | waiting |
| 136 | **What's in Front of Me? (for the blind)**: point the camera → it says what it sees ("a chair ahead, a door on the left, two people") and reads any text aloud | MediaPipe Object Detector (EfficientDet-Lite0, 80 everyday objects), the OCR and the voices (on the site) · ≈ 5 MB (est.) | mobile | waiting |
| 137 | **Drowsy Driver Alert**: the phone on the dashboard watches the driver's eyes; long blinks or a nodding head sound a loud alarm — an aid on long drives, never a safety device | MediaPipe Face Landmarker (on the site) · ≈ 0 MB | mobile | waiting |
| 138 | **AR Tape Measure**: tap points in the camera's view of the room → the lengths between them, drawn where they are; a door, a wall, a table (#80 measures from a photo with a card or a sheet in it; this needs nothing in the picture) | WebXR hit testing (the browser's ARCore) · ≈ 0 MB | mobile — Android ARCore phones (Chrome); iPhone: the sorry message | waiting |
| 139 | **Will It Fit? (AR)**: a box the size of a 55-inch TV, a fridge, a sofa, a cupboard (or any size typed in) placed in your room to walk round before you buy | WebXR · ≈ 0 MB | mobile — Android ARCore phones | waiting |
| 140 | **Level Line**: a level or plumb line drawn over the camera's view — hang pictures, shelves and tiles straight; marks where to drill | the camera + the tilt (DeviceOrientation) · ≈ 0 MB | mobile | waiting |

**The microphone**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 143 | **Sound Identifier**: listens and names what it hears — a dog, a siren, a baby crying, a pressure cooker's whistle, the doorbell — and can flash or vibrate for it, for people who are hard of hearing | YAMNet (Google, Apache-2.0, 521 kinds of sound) on MediaPipe's audio classifier · ≈ 4 MB (est.) | mobile | waiting |
| 144 | **Bird Song ID**: record a bird singing → its name, Indian species among them, and how sure | BirdNET (Cornell Lab and TU Chemnitz; model CC BY-NC-SA 4.0 — personal use), its TensorFlow Lite model · ≈ 50 MB (est.) | mobile | waiting |
| 145 | **Hearing Test**: with earphones, tones from 250 Hz to 8 kHz, softer and softer, each ear → your audiogram and what it means (a reason to see an ENT doctor, not a diagnosis) | Web Audio, our steps · ≈ 0 MB | mobile | waiting |
| 146 | **Sleep Sounds Log**: the phone by the bed keeps the night's sound levels; snoring, sleep-talking and noises marked with their times; listen to those moments, nothing kept after | Web Audio, audio.wasm (on the site); #143's model for snoring · ≈ 0 MB | mobile | waiting |
| 147 | **Echo Ruler (sonar)**: the phone chirps and listens for the echo → how far the wall is (a few metres); a room's echo time (RT60) for musicians | Web Audio, chirps and cross-correlation in our C · ≈ 0 MB | mobile | waiting |
| 148 | **Sound Share**: send a short text, a link, a UPI ID or a Wi-Fi password to phones nearby by sound — no internet, no pairing, no app | ggwave (MIT, C++, its WebAssembly build) · ≈ 0.2 MB | mobile | waiting |
| 149 | **Noise Evidence**: sound levels with the time and the place, for a complaint about loudspeakers at night or building work → a PDF with the readings and a graph | the Sound Meter's levels, location, MuPDF (on the site) · ≈ 0 MB | mobile | waiting |
| 150 | **RPM from Sound**: hold the phone near a ceiling fan, a motor, a pump or an engine → its speed in turns a minute from the sound's pitch | an FFT in audio.wasm · ≈ 0 MB | mobile | waiting |

**Motion: accelerometer, gyroscope, magnetometer**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 151 | **Pothole Mapper**: on a ride the phone notes every jolt with its place → the road's bad patches as a list and a GPX / CSV to report or share | DeviceMotion + Geolocation · ≈ 0 MB | mobile | waiting |
| 152 | **Height Meter**: aim at the top of a tree, a building or a flagpole → its height from the angle and your distance (paced or typed) | DeviceOrientation, our trigonometry · ≈ 0 MB | mobile | waiting |
| 153 | **G-Force Meter**: the pull of a car, a bike, a ride or a lift, live, with its peaks; a lift's speed between floors | DeviceMotion · ≈ 0 MB | mobile | waiting |
| 154 | **Vibration Meter**: the phone on a table, a washing machine or a fan's base → the shaking live, its frequency and its peaks (a tremor too) | DeviceMotion + an FFT · ≈ 0 MB | mobile | waiting |
| 155 | **Jump Meter**: jump holding the phone → your jump's height from the time in the air | DeviceMotion · ≈ 0 MB | mobile | waiting |
| 156 | **Walk Counter**: a walk's steps, distance and pace while the page is open and the screen on — no account, nothing kept | DeviceMotion, our step detector · ≈ 0 MB | mobile | waiting |
| 157 | **Metal Detector**: beeps faster near iron — a nail in a wall, a lost key in the grass | the Magnetometer (Generic Sensor API) · ≈ 0 MB | mobile — Chrome on Android where the browser gives it (on many phones only behind a flag: the sorry message) | waiting |
| 158 | **Tilt Maze (game)**: roll a marble through mazes by tilting the phone — our own levels | DeviceOrientation, canvas · ≈ 0 MB | mobile | waiting |

**Location**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 164 | **Qibla & Prayer Times**: the Qibla's direction on the compass and the day's prayer times where you are, by the usual methods | the compass, location, the sun's position as the World Clock works it out (on the site) · ≈ 0 MB | mobile | waiting |
| 167 | **ISS & Satellites Overhead**: when the space station and bright satellites pass over you tonight, and an arrow to find them (#24's Sky Map names the stars) | CelesTrak's orbits (data, no key), SGP4 in our C · < 0.1 MB | mobile | waiting |
| 168 | **Earthquakes Near You**: the latest earthquakes within 1,000 km — how far, how strong, how long ago | the USGS's GeoJSON feeds (data, no key) · ≈ 0 MB | mobile | waiting |
| 169 | **Air Quality Here**: the AQI where you are, hour by hour, PM2.5 and PM10, and what it means for masks, children and a morning walk (offered on its own; the weather was left out in Nov 2026) | Open-Meteo's air-quality API (data, no key) · ≈ 0 MB | mobile | waiting |
| 170 | **Where Am I?**: your place in every form, the address and PIN code, the nearest police station and hospital, 112 to call, and one message with all of it to send | Geolocation, OpenStreetMap's Nominatim and Overpass (data, no key) · ≈ 0 MB | mobile | waiting |
| 171 | **Nearby by Compass**: ATMs, pharmacies, petrol pumps, toilets and hospitals round you as a list with the distance and an arrow to each — no map (maps were left out) | Geolocation, OpenStreetMap's Overpass (data, no key) · ≈ 0 MB | mobile | waiting |

**Bluetooth, NFC, the battery, the network, contacts**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 173 | **Heart-Rate Monitor**: connect a Bluetooth chest strap or a watch that sends heart rate → live beats, zones, a workout's graph and its CSV | Web Bluetooth (the standard Heart Rate profile) · ≈ 0 MB | mobile — Android (Chrome); iPhone: the sorry message | waiting |
| 174 | **Bluetooth Health Gadgets**: read a Bluetooth thermometer, pulse oximeter, blood-pressure cuff or scale that follows the standard profiles — without its app or an account | Web Bluetooth (GATT health profiles) · ≈ 0 MB | mobile — Android | waiting |
| 175 | **Bluetooth Explorer**: connect to any Bluetooth LE device → its name, battery, maker, firmware, services and values | Web Bluetooth · ≈ 0 MB | mobile — Android | waiting |
| 176 | **NFC Tags**: read any NFC tag (a link, text, a contact, Wi-Fi) and write your own — your contact card, or the Wi-Fi password on a sticker by the door | Web NFC · ≈ 0 MB | mobile — Android (Chrome); iPhone: the sorry message | waiting |
| 177 | **Charger Speed Test**: plugged in, how fast the battery fills (% a minute) and the time to full — compare cables and chargers; unplugged, how fast it drains | the Battery Status API · ≈ 0 MB | mobile — Android | waiting |
| 178 | **Wi-Fi Dead-Spot Finder**: walk room to room; each room's speed and delay measured and ranked — where to put the router or a repeater (a speed test was left out in Nov 2026: this is offered for the rooms) | the Network Information API, a public speed-test server (data) · ≈ 0 MB | mobile | waiting |
| 179 | **Contact → QR**: pick a contact from the phone → its QR code (vCard) or a WhatsApp link to share | the Contact Picker API, zxing-wasm (on the site) · ≈ 0 MB | mobile — Android | waiting |
| 180 | **Phone Health Check**: one walk through the phone's parts — screen, touch, speakers, microphone, cameras, torch, vibration, sensors, GPS, Bluetooth — a report for buying or selling a used phone (what the browser cannot reach is said) | the Device tabs' tests together · ≈ 0 MB | mobile | waiting |
| 181 | **Light Panel**: the screen as a soft light for selfies and video calls, a reading lamp, a night light with a timer, a colour lamp | the screen, Wake Lock · ≈ 0 MB | mobile | waiting |

**Claude's favourites of this round:** 159 Train Stop Alarm, 125 Medicine Expiry Check, 160 Field Area by Walking, 143 Sound Identifier,
124 Bowling Speed, 148 Sound Share, 136 What's in Front of Me?, 161 Auto & Taxi Fare Meter.

## Round 12 — infrared, mobile only (owner, 28 Nov 2026)
Owner, 28 Nov 2026: "add to potential.md ideas for mobile only... for phones with infrared sensors". What a web page can reach:
- **Not reachable from any browser:** a phone's built-in **IR blaster** (Xiaomi, Redmi, POCO, Vivo, iQOO, Honor, Huawei …: Android gives it to
  installed apps only — ConsumerIrManager), the **infrared proximity sensor**, the **face-unlock infrared cameras** (an iPhone's Face ID). An app
  built on them would show the "sorry, your phone doesn't support …" message on every phone, so none is suggested.
- **Reachable:** the **camera sees near-infrared** (a TV remote's LED, a night-vision camera's lights — the front camera often best: many lack the
  filter the main camera has); **infrared time-of-flight depth sensors** through WebXR's depth sensing (Chrome on Android ARCore phones); an
  **infrared dongle in the headphone socket**, driven by sound; **USB-C thermal cameras**, which show up as a camera.

| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 182 | **Remote Control Tester**: point a TV, AC or set-top box remote at the phone's camera and press a button → its infrared LED flashing is seen (the camera shows it as a purple-white light), the blinking spot found → "the remote sends" or "no light — the batteries?", the flashes shown slowed down. The code itself cannot be read: a camera takes 30 – 240 pictures a second, a remote's signal changes 38,000 times a second | the live camera + imgproc's brightness per frame (on the site) · ≈ 0 MB | mobile (the front camera recommended; an iPhone's main cameras filter infrared) | waiting |
| 183 | **Hidden Camera Finder** (a hotel room, a changing room): in the dark, a night-vision camera's infrared lights glow in the phone's camera — points the eye cannot see, marked; with the torch on, a lens shines back as a sharp point while you move round (it reflects the light straight back) — points that stay bright marked. Said plainly: it finds some cameras, and never proves a room has none | the live camera + the torch, imgproc (on the site) · ≈ 0 MB | mobile (the torch on Android; an iPhone: the infrared part) | waiting |
| 184 | **TV & AC Remote by the Headphone Socket**: a 3.5 mm infrared dongle (₹100 – 300; on a USB-C phone with its audio adapter) → the page plays remote codes as sound (a 19 kHz tone, the two channels opposite, makes the dongle's LEDs flash at 38 kHz in the NEC, RC-5, RC-6, Sony and Samsung patterns) → a remote for TVs, set-top boxes, ACs, fans and projectors by make and model; no learning of codes (a phone has no infrared receiver) | Web Audio + our code generator (C → WebAssembly); codes from an open collection of remote codes, bundled — its licence checked when picked · ≈ 1 – 5 MB (est.) | mobile (any phone whose audio output passes 19 kHz — some USB-C adapters cut it off: said) | waiting |
| 185 | **Depth Camera** (infrared time-of-flight, where the phone has it): the distance to what is in the middle of the screen, a coloured view of how far everything is, a depth photo (the background blurred by its distance), a quick 3D scan of an object (a point cloud saved as .ply) | WebXR depth sensing (Chrome's ARCore Depth API; sharper with a ToF sensor) · ≈ 0 MB | mobile — Android ARCore phones (Chrome); iPhone: the sorry message (Safari has no WebXR) | waiting |
| 186 | **Thermal Camera Viewer**: a USB-C thermal camera (TOPDON TC001, InfiRay P2 Pro …) shows up as a camera whose picture carries every point's temperature → colour palettes, the hottest and coldest spots, the temperature under your finger, a picture saved with its scale — a hot wire or charger, a damp wall, a draughty window (not for fevers) | the camera (getUserMedia) + our decoder of the camera's raw frame (as open projects document it), imgproc's palettes · ≈ 0 MB | mobile — Android phones that take a USB camera (a PC too); rugged phones with a built-in thermal camera (Cat S62, Ulefone Armor …) keep it for their own app: the sorry message | waiting |

## Round 13 — a song recogniser (owner, 28 Nov 2026)
Owner, 28 Nov 2026: "also add to potential.md.. a 'now playing'/shazam clone". To recognise a song, a phone's ten seconds of sound are matched
against fingerprints of millions of songs — which only the recognition services have. **Shazam's servers have no public API** (the apps that
use them took it apart — not legal to build on), and a Pixel's own "Now Playing" keeps its song list inside the phone's system. So:

| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 187 | **Song ID ("What's this song?")**: tap, the microphone listens ten seconds → the song, artist, album, year and cover, links to it on Spotify, YouTube and Apple Music (as the service gives them), the lyrics' first lines where given; the songs found this visit in a list (to copy or share). Only the ten-second clip is sent, on your tap | a music-recognition service with a free tier — **AudD** or **ACRCloud** (tens of millions of songs, Bollywood and India's regional music among them; whichever lets a page call it and gives the better free use, checked when picked) — with a key of your own (a free account) typed in once and kept in this browser (a new kind of setting: your word needed); the clip recorded by the browser · ≈ 0 MB; the service's host approved when picked | both (the microphone — a PC too) | waiting |
| 188 | **Song ID for your own music** (no service): your own songs indexed once (a folder of MP3s on a PC, files on a phone) → the microphone recognises which of them is playing, on the device — a party playlist, a wedding DJ's set, a radio recording | Olaf (Overly Lightweight Acoustic Fingerprinting, Joren Six, C, AGPL-3.0; its WebAssembly build) · ≈ 0.2 MB; the index kept while the page is open (keeping it between visits is a new kind of storage: your word needed) | both | waiting |

Not suggested: **"what is playing on this World Radio station"** from the stream itself (the song titles many stations send inside their stream):
a page can read them only from stations that let it (CORS), which few do.

## Round 16 — location, mobile only (owner, 29 Nov 2026)
Owner, 29 Nov 2026: "any more cool ideas to add to potentials.md for mobile only involving location services?" Only new ones: round 11's
location apps (#159 – #172 — the train stop alarm, a field's area, the fare meter, the speedometer, back to a spot, the Qibla, solar panels,
the sun's path, the ISS, earthquakes, air quality, "Where am I?", nearby places, lightning), #24 Sky Map and #31 DIGIPIN & Plus Codes are
not repeated. As in round 11:
- **Mobile only** (`platform: 'mobile'`); **code** only from this site, **data** (the hosts named) from their servers while the app runs, each
  host approved when the app is picked. **The phone says when it cannot:** no location given, or only an approximate one (Android's "approximate
  location", an iPhone with "Precise" off — a circle kilometres wide) — the app's first page says so, and where to switch precise location on.
- **On screen only:** a web page gets no location with the screen off or another app in front — the apps that watch keep the screen on (and say
  to plug the phone in on a long trip). **Opened while online:** the site has no offline install (the owner's rule), but once a page is open the
  GPS needs no signal — on a trek, on a train, on a plane in airplane mode.
- **No map** (maps were left out in Nov 2026): directions are arrows and distances, a route is a line drawn on its own, a track is a GPX file for
  any map app; OpenStreetMap's data taken at build time is credited (ODbL).

**On the move**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 230 | **Window Seat**: on a train, a bus or a plane — the towns, rivers, hills and landmarks you pass, by the side they are on ("Nashik, 12 km to your left"), your speed and height, the next big town and the time to it; GPS works by a window in airplane mode on most phones (open the page before boarding) | Geolocation; OpenStreetMap's towns, rivers, peaks and lakes of India and the world's big cities, taken at build time (ODbL), and the World Clock's 2,149 cities (on the site) · ≈ 3 – 6 MB (est.) | mobile | waiting |
| 231 | **Route Watch** (is the cab going the right way?): the destination chosen → the shortest road route → a warning when the ride leaves it or the distance left stops falling; the ride and the route saved as GPX for a complaint — for night rides and new cities | Geolocation; OSRM's public routing server (data; meant for light use — its policy to check) · ≈ 0 MB | mobile | waiting |
| 232 | **Dashcam with GPS**: the phone on the dashboard films the road with the time, speed and place stamped on the picture, keeping the last few minutes in memory; Save keeps the clip with its track (GPX, and the speed as SRT subtitles) — for an accident or a dispute | the live camera, MediaRecorder / WebCodecs and mediabunny (on the site) · ≈ 0 MB | mobile (the screen on, the phone plugged in) | waiting |

**Around you**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 234 | **Nature Around Me**: the plants, birds, butterflies and animals people have photographed near you, with their names and the months they are seen — what is in flower now; a nature walk's checklist for children | iNaturalist's open API (data; only photos under Creative Commons licences, each credited; whether its picture host answers a page — CORS — to check) · ≈ 0 MB | mobile | waiting |
| 235 | **Planes Overhead (AR)**: point the phone at a plane → its flight number and airline, its type, height and speed, and where it flies from and to where the network knows the route; without the camera, a list of the planes above you | the planes' own ADS-B broadcasts as an open network collects them — adsb.lol or the OpenSky Network (data, anonymous; CORS to check); the camera and the compass · ≈ 0 MB | mobile | waiting |
| 236 | **Peak Finder**: point the phone at a range → each peak named with its height and distance on the skyline — Kanchenjunga from Darjeeling, Nanda Devi from Kausani, the Dhauladhar from McLeod Ganj | our C draws the skyline from open elevation tiles (AWS's Terrain Tiles — data, about 10 MB a view, est.), the earth's curve and the air's bending allowed for; the peaks from OpenStreetMap at build time · ≈ 1 MB (est.) | mobile | waiting |
| 237 | **Talking Surroundings** (for blind people): turn and listen — which way you face, the road you are on, the next crossing, the bus stop, the shops and gates ahead and how far, read aloud as you turn (BlindSquare's idea) | OpenStreetMap's Overpass (data — the host of #171), the compass, the voices (on the site) · ≈ 0 MB | mobile | waiting |

**Pointing the way**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|

**Records with the place**
| # | New tab | Engine | Platform | Status |
|---|---|---|---|---|
| 241 | **Geotag Photo Camera**: photos with the place, date, time, direction and height stamped on them and written into their EXIF — as India's "GPS map camera" apps do for site inspections, scheme verification, insurance claims and deliveries; a day's photos → one PDF report (each photo with its stamp, a table of the places, the points as KML); the address where Nominatim is approved, else the coordinates, a DIGIPIN and a Plus Code — not an official geotag where a scheme asks for its own app (said) | the live camera, ExifTool (writes the GPS tags) and MuPDF (on the site); OpenStreetMap's Nominatim for the address (data, the host of #170) · ≈ 0 MB | mobile | waiting |

**Height, north and the sun**
_(#243 Altitude & Trek Helper built 21 Dec 2026 — see Group 2 Built above and CLAUDE.md §3 "Altitude & Trek Helper".)_

**Upgrades to ideas already here:** #159 Train Stop Alarm could take the metro and bus stops of OpenStreetMap too; the GPS Speedometer (#162, built)
could show the road's speed limit where OpenStreetMap has it; #152 Height Meter a height by its shadow (the sun's height where you are).

**Claude's favourites of this round:** 230 Window Seat, 233 Wikipedia Around Me, 241 Geotag Photo Camera, 229 Tracker, 236 Peak Finder,
239 GPS Treasure Hunt.

In all, about 6 – 10 MB if every one were built (Window Seat's places and the geoid the most); the data hosts — OSRM, iNaturalist, an ADS-B
network, the terrain tiles, Overpass and Nominatim — asked for first.

## Notes
- **Cheapest wins:** the "reuse engines" tabs still waiting (17, 18), ~~Duplicate Photo Finder~~ (built 10 Dec 2026), WireGuard Config.
- **Heavy ones:** Pandoc, Demucs, the upscaler models, LaTeX and Sky Map download only when their tab is used.
- **JavaScript-only (tier 4, reason recorded if accepted):** Excalidraw and CircuitJS1 have no compiled equivalent.
- **Data API:** #29, #52, #53, round 11's 167 – 171 and 178, #187 and round 16's 231, 234 – 237 and 241 contact another host, each only after the owner approves it
  (CLAUDE.md §3a "Approved data APIs").
- **Round 7 favourites (Claude's pick when suggesting them):** 76 Screenshot Finder, 77 Paper Deadlines, 78 Bill Splitter
  by Photo, 83 Scam & QR Check, 85 Lecture Video → Slides.
- **Round 3 cheapest wins:** DIGIPIN & Plus Codes, Calendar Converter, Aadhaar/e-Invoice QR Verifier,
  Favicon Maker, JBIG2 for scans.

## Removed by the owner (16 – 21 Nov 2026) — do not suggest again
- Chess Board + Analysis (Stockfish)
- Python/JS Linter & Formatter (Ruff / Biome)
- Offline Translation (Mozilla Bergamot)
- v86 — a real Linux in an emulated PC, for the Terminal or a tab of its own (owner, 20 Nov 2026: "leave out V86 completely")
- Auto Subtitles (#13) — owner, 20 Nov 2026: removed together with the Speech to Text tab whose engine it would have reused
  (Speech to Text was taken off the site to make room for apps used more often)
- XIRR / Mutual-fund Returns (#66: the real return from actual SIP and redemption dates, CAGR) — owner, 21 Nov 2026: "remove
  XIRR / Mutual-fund Returns"
- Anki Flashcards from CSV (#44: an .apkg deck for the Anki app) — owner, 21 Nov 2026: "remove 44 Anki Flashcards"
- Kindle Highlights Exporter (#65: `My Clippings.txt` → a file per book, or Anki cards) — owner, 21 Nov 2026: "remove Kindle
  Highlights Exporter (#65)"

## Related
`docs/IDEAS.md` is an earlier, longer research list from 15 Nov 2026, also waiting for the owner. It overlaps with this
one and adds Office → PDF, Redact PDF, AI Magic Eraser, Grammar Check (Harper), Indic Script Converter, Symbolic Math
and more.
