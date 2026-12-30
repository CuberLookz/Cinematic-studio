# Cinematic Studio V3

A fast, private, **local-first browser video & motion editor** built with Vanilla JS, Canvas 2D, Web Audio, Vite, and `@ffmpeg/ffmpeg` (FFmpeg.wasm). Your media never leaves your device.

## Highlights

- **Precision Multitrack Timeline** — Video, Voice-over, and Music lanes with major/minor time ruler ticks, red playhead scrubber, snap-to-edges, drag-to-reorder with drop indicator, live trim handles with timecode tooltip, zoom/fit, split, duplicate, and undo/redo (`Ctrl/⌘+Z`).
- **Eased 2.5D Motion Engine** — 8 smooth, scale-compensated Ken Burns camera moves (`Static`, `Slow Zoom In`, `Slow Zoom Out`, `Pan Left`, `Pan Right`, `Dramatic Dolly`, `Tilt Up`, `Parallax Drift`) that never expose black bars.
- **Real Transitions** — `Cut`, `Cross Dissolve`, `Fade to Black`, `Dip to White`, `Slide Left`, `Slide Right`, and `Zoom Dissolve` with adjustable duration.
- **Cinema Color Grading & Looks** — 8 one-click look presets (`Natural`, `Cinema Warm`, `Teal & Amber`, `Golden Hour`, `Noir B&W`, `35mm Vintage`, `Cool Mist`, `Moody Low-Key`), exposure/contrast/saturation sliders, vignette, 35mm film grain, and 2.39:1 anamorphic letterbox toggle.
- **Resolution-Independent Titles & Captions** — 4 styles (`Cinema Subtitle`, `Bold Title`, `Lower Third`, `Clean Minimal`) with auto line wrapping, custom colors, and fade in/out.
- **Audio Engine & Waveforms** — Decoded timeline waveforms for voice-over and music tracks, per-track volume, mute, voice start offset, music looping, ending fade-out, automatic ducking under narration, and video clip audio mixing during export.
- **Export Pipeline** — Export **MP4 (H.264 + AAC)** via in-browser FFmpeg.wasm, **WebM**, or **PNG frame stills**. Output dimensions are always rounded to even numbers for reliable H.264 encoding, and FFmpeg MEMFS is cleaned up after each render.
- **Project Save & Open** — Export and reopen JSON edit decision lists with automatic filename-based media relinking.
- **Built-in Demo Scene** — Click **Load Demo Scene** to generate 4 atmospheric procedural scenes and an ambient soundtrack right in the browser.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Step 0.5s (`Shift`: 2s) |
| `S` | Split clip at playhead |
| `D` | Duplicate selected clip |
| `Delete` | Delete selected clip |
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Shift + Z` | Redo |
| `Home` / `End` | Jump to start / end |
| `?` | Toggle shortcuts & studio notes |

## Local Development

```bash
npm install
npm run dev
```

Build for production (automatically copies FFmpeg WASM core to `public/ffmpeg/`):

```bash
npm run build
npm run preview
```

## Android App

Cinematic Studio V3 ships both as a **native Android APK (Capacitor)** and an **installable PWA**:

1. **Install as PWA (Instant, zero APK sideload):**
   Open [https://cuberlookz.github.io/Cinematic-studio/](https://cuberlookz.github.io/Cinematic-studio/) in Chrome on Android and tap **Install app** / **Add to Home screen**.
2. **Build the native Android APK locally:**
   ```bash
   npm run android:build
   ```
   Output APK: `android/app/build/outputs/apk/debug/app-debug.apk` (package `com.cuberlookz.cinematicstudio`).
   Exports (MP4, WebM, PNG stills, and project JSON) automatically save via Android's native **Filesystem & Share** sheet.
3. **CI APK Artifacts:**
   Every push to `main` also builds `Cinematic-Studio-V3.apk` via `.github/workflows/android-apk.yml` as a downloadable GitHub Actions artifact.

## Roadmap

Dedicated Three.js 3D sets (including the planned *Oka Chinna Deepam* village scene and rigged-character module) are planned as a future engine layer.
