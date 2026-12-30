// Cinematic Studio V4 Pro — Central state, presets, keyframes, overlays, PiP, markers & history

export const MOTIONS = [
  { id: 'none', label: 'Static', short: 'Static' },
  { id: 'zoom-in', label: 'Slow Zoom In', short: 'Zoom In' },
  { id: 'zoom-out', label: 'Slow Zoom Out', short: 'Zoom Out' },
  { id: 'pan-left', label: 'Pan Left', short: 'Pan L' },
  { id: 'pan-right', label: 'Pan Right', short: 'Pan R' },
  { id: 'dolly', label: 'Dramatic Dolly', short: 'Dolly' },
  { id: 'tilt-up', label: 'Tilt Up', short: 'Tilt Up' },
  { id: 'parallax', label: 'Parallax Drift', short: 'Parallax' },
];

export const TRANSITIONS = [
  { id: 'cut', label: 'Cut' },
  { id: 'dissolve', label: 'Cross Dissolve' },
  { id: 'fade', label: 'Fade to Black' },
  { id: 'dip-white', label: 'Dip to White' },
  { id: 'slide-left', label: 'Slide Left' },
  { id: 'slide-right', label: 'Slide Right' },
  { id: 'zoom-fade', label: 'Zoom Dissolve' },
];

export const LOOKS = [
  { id: 'none', label: 'Natural', filter: 'none' },
  { id: 'cinematic-warm', label: 'Cinema Warm', filter: 'contrast(1.08) saturate(1.12) sepia(0.14)' },
  { id: 'teal-orange', label: 'Teal & Amber', filter: 'contrast(1.14) saturate(1.18) hue-rotate(-6deg)' },
  { id: 'golden-hour', label: 'Golden Hour', filter: 'brightness(1.04) contrast(1.06) saturate(1.25) sepia(0.22)' },
  { id: 'noir', label: 'Noir B&W', filter: 'grayscale(1) contrast(1.28) brightness(0.96)' },
  { id: 'vintage', label: '35mm Vintage', filter: 'contrast(0.94) brightness(1.03) saturate(0.84) sepia(0.28)' },
  { id: 'cool-mist', label: 'Cool Mist', filter: 'contrast(1.04) brightness(1.02) saturate(0.88) hue-rotate(12deg)' },
  { id: 'moody', label: 'Moody Low-Key', filter: 'contrast(1.22) brightness(0.88) saturate(0.9)' },
];

export const CAPTION_STYLES = [
  { id: 'subtitle', label: 'Subtitle' },
  { id: 'title', label: 'Bold Title' },
  { id: 'lower-third', label: 'Lower Third' },
  { id: 'minimal', label: 'Minimal' },
];

export const ATM_FX = [
  { id: 'none', label: 'None' },
  { id: 'dust', label: 'Dust Motes' },
  { id: 'rain', label: 'Soft Rain' },
  { id: 'snow', label: 'Falling Snow' },
  { id: 'light-leak', label: 'Amber Light Leak' },
  { id: 'bokeh', label: 'Warm Bokeh' },
  { id: 'flare', label: 'Anamorphic Flare' },
];

export const BLEND_MODES = [
  { id: 'source-over', label: 'Normal' },
  { id: 'screen', label: 'Screen' },
  { id: 'multiply', label: 'Multiply' },
  { id: 'overlay', label: 'Overlay' },
  { id: 'soft-light', label: 'Soft Light' },
  { id: 'lighten', label: 'Lighten' },
  { id: 'darken', label: 'Darken' },
];

export const TEXT_FONTS = [
  { id: 'Inter', label: 'Inter Sans' },
  { id: 'Playfair Display', label: 'Playfair Serif' },
  { id: 'Bebas Neue', label: 'Bebas Poster' },
  { id: 'JetBrains Mono', label: 'Mono Code' },
];

export const TEXT_ANIMS = [
  { id: 'fade', label: 'Smooth Fade' },
  { id: 'slide-up', label: 'Slide Up' },
  { id: 'slide-left', label: 'Slide Left' },
  { id: 'pop', label: 'Scale Pop' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'none', label: 'Instant' },
];

export const EASING_TYPES = [
  { id: 'ease-in-out', label: 'Ease In-Out' },
  { id: 'ease-out', label: 'Ease Out' },
  { id: 'ease-in', label: 'Ease In' },
  { id: 'linear', label: 'Linear' },
];

export const BG_MODES = [
  { id: 'none', label: 'Off' },
  { id: 'blur-bg', label: 'Blur BG' },
  { id: 'focus-blur', label: 'Portrait' },
  { id: 'tilt-shift', label: 'Tilt-Shift' },
];

export const FILTER_PRESETS = [
  {
    id: 'original',
    label: 'Original',
    swatch: '#6b7280',
    props: { look: 'none', brightness: 100, contrast: 100, saturation: 100, temperature: 0, tint: 0, fadeMatte: 0, glow: 0, vignette: 0, grain: 0, blur: 0, bgMode: 'none', bgBlur: 24, fgScale: 84, atmFx: 'none', letterbox: false },
  },
  {
    id: 'blur-bg',
    label: 'Blur Background',
    swatch: '#e5a23c',
    props: { bgMode: 'blur-bg', bgBlur: 26, fgScale: 82, vignette: 18, glow: 0, blur: 0, letterbox: false },
  },
  {
    id: 'portrait-focus',
    label: 'Portrait Focus',
    swatch: '#d99152',
    props: { bgMode: 'focus-blur', bgBlur: 20, contrast: 106, saturation: 108, vignette: 24, glow: 12, blur: 0, letterbox: false },
  },
  {
    id: 'tilt-shift',
    label: 'Tilt-Shift',
    swatch: '#62cfc1',
    props: { bgMode: 'tilt-shift', bgBlur: 18, contrast: 112, saturation: 122, vignette: 16, blur: 0, letterbox: false },
  },
  {
    id: 'cinema-teal',
    label: 'Cinema Teal',
    swatch: '#2d8a8a',
    props: { look: 'teal-orange', contrast: 114, saturation: 116, temperature: -8, glow: 18, vignette: 28, grain: 10, letterbox: true, bgMode: 'none' },
  },
  {
    id: 'golden-dream',
    label: 'Golden Dream',
    swatch: '#eab354',
    props: { look: 'golden-hour', temperature: 22, glow: 34, fadeMatte: 12, grain: 12, atmFx: 'light-leak', atmIntensity: 42, vignette: 20, bgMode: 'none' },
  },
  {
    id: 'film-noir',
    label: 'Film Noir',
    swatch: '#a1a6b0',
    props: { look: 'noir', contrast: 136, brightness: 94, vignette: 44, grain: 26, letterbox: true, bgMode: 'none' },
  },
  {
    id: 'vhs-retro',
    label: 'VHS Retro',
    swatch: '#d47c8e',
    props: { look: 'vintage', contrast: 96, saturation: 92, tint: 14, fadeMatte: 22, glow: 22, grain: 32, vignette: 26, bgMode: 'none' },
  },
  {
    id: 'cyber-neon',
    label: 'Cyber Neon',
    swatch: '#46c4d6',
    props: { look: 'cool-mist', contrast: 124, saturation: 142, tint: 24, glow: 36, vignette: 30, grain: 8, bgMode: 'none' },
  },
  {
    id: 'moody-rain',
    label: 'Moody Rain',
    swatch: '#5a728a',
    props: { look: 'moody', contrast: 118, brightness: 90, temperature: -16, atmFx: 'rain', atmIntensity: 58, vignette: 36, bgMode: 'none' },
  },
  {
    id: 'matte-pastel',
    label: 'Matte Pastel',
    swatch: '#e0bfa0',
    props: { look: 'none', brightness: 108, contrast: 88, saturation: 84, temperature: 12, fadeMatte: 28, glow: 14, vignette: 8, bgMode: 'none' },
  },
  {
    id: 'crisp-punch',
    label: 'Crisp Punch',
    swatch: '#f29f4b',
    props: { look: 'none', brightness: 104, contrast: 122, saturation: 126, temperature: 4, vignette: 14, grain: 0, blur: 0, bgMode: 'none' },
  },
];

export const DEFAULT_CLIP_PROPS = {
  transition: 'cut',
  transitionDuration: 0.6,
  motion: 'none',
  caption: '',
  textPos: 'bottom',
  textSize: 38,
  textStyle: 'subtitle',
  textColor: '#ffffff',
  volume: 1,
  speed: 1,
  look: 'none',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  temperature: 0, // -100 cool .. +100 warm
  tint: 0, // -100 green .. +100 magenta
  fadeMatte: 0, // 0..60 lifted blacks
  glow: 0, // 0..100 soft bloom/halation
  blur: 0, // 0..20 px
  vignette: 0,
  letterbox: false,
  grain: 0,
  flipH: false,
  flipV: false,
  rotate: 0, // degrees
  atmFx: 'none',
  atmIntensity: 48,
  bgMode: 'none', // 'none' | 'blur-bg' | 'focus-blur' | 'tilt-shift'
  bgBlur: 24, // 4..50 px (scaled to canvas height)
  fgScale: 84, // 55..100 % foreground size for blur-bg mode
  presetFilter: 'original',
  keyframes: [], // [{ id, t (0..1), scale, x (-50..50), y (-50..50), rotate, opacity (0..1), easing }]
};

export const S = {
  assets: [],
  clips: [],
  overlays: [], // independent timed text overlay clips on TEXT track
  pipClips: [], // independent V2 picture-in-picture / B-roll clips
  markers: [], // [{ id, time, label, color, kind: 'chapter'|'beat' }]
  selected: -1,
  selectedOverlay: -1,
  selectedPip: -1,
  selectedType: null, // 'clip' | 'overlay' | 'pip' | null
  voice: null, // { id, name, url, file, el, duration, volume, muted, offset, peaks, eqLow, eqMid, eqHigh, pan }
  music: null, // { id, name, url, file, el, duration, volume, muted, loop, fadeOut, duck, offset, peaks, eqLow, eqMid, eqHigh, pan, beats }
  playing: false,
  playhead: 0,
  started: 0,
  raf: 0,
  playbackRate: 1,
  loopPlayback: false,
  previewScale: 1,
  compareSplit: null, // null or 0..1
  showScopes: false,
  ffmpeg: null,
  ffmpegLoaded: false,
  rendering: false,
  cancelExport: null,
  motion: 'none',
  safeGuides: false,
  snapEnabled: true,
  projectName: 'Untitled Film',
  history: [],
  historyIndex: -1,
  maxHistory: 60,
  pendingMissingAssets: [],
  activeTab: 'clip',
};

export const uid = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function fmtTime(t) {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function fmtTimecode(t) {
  t = Math.max(0, Number(t) || 0);
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ds = Math.floor((t % 1) * 10);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${ds}`;
}

export const getAsset = (id) => S.assets.find((a) => a.id === id);
export const getClip = () => (S.selected >= 0 ? S.clips[S.selected] || null : null);
export const getOverlay = () => (S.selectedOverlay >= 0 ? S.overlays[S.selectedOverlay] || null : null);
export const getPip = () => (S.selectedPip >= 0 ? S.pipClips[S.selectedPip] || null : null);

export const clipSourceDuration = (c) => Math.max(0.1, (Number(c?.out) || 0) - (Number(c?.in) || 0));
export const clipDuration = (c) => Math.max(0.1, clipSourceDuration(c) / clamp(Number(c?.speed) || 1, 0.25, 4));
export const pipDuration = (p) => Math.max(0.1, (Number(p?.out) || 0) - (Number(p?.in) || 0));

export function totalDuration() {
  const v1 = S.clips.reduce((acc, c) => acc + clipDuration(c), 0);
  const ov = S.overlays.reduce((m, o) => Math.max(m, (o.start || 0) + (o.duration || 0)), 0);
  const pip = S.pipClips.reduce((m, p) => Math.max(m, (p.start || 0) + pipDuration(p)), 0);
  return Math.max(v1, ov > v1 && v1 > 0 ? ov : v1, pip > v1 && v1 > 0 ? pip : v1);
}

export function clipStartOf(index) {
  let acc = 0;
  const limit = Math.min(index, S.clips.length);
  for (let i = 0; i < limit; i++) acc += clipDuration(S.clips[i]);
  return acc;
}

export function findClipAt(t) {
  if (!S.clips.length) return { index: -1, clip: null, local: 0, start: 0, dur: 0 };
  const v1Total = S.clips.reduce((a, c) => a + clipDuration(c), 0);
  const clamped = clamp(t, 0, v1Total);
  let acc = 0;
  for (let i = 0; i < S.clips.length; i++) {
    const d = clipDuration(S.clips[i]);
    if (i === S.clips.length - 1 || clamped < acc + d) {
      return { index: i, clip: S.clips[i], local: Math.max(0, Math.min(d, clamped - acc)), start: acc, dur: d };
    }
    acc += d;
  }
  const last = S.clips.length - 1;
  const d = clipDuration(S.clips[last]);
  return { index: last, clip: S.clips[last], local: d, start: v1Total - d, dur: d };
}

export function createClipFromAsset(asset, overrides = {}) {
  const isVideo = asset.type === 'video';
  const rawDur = isVideo && Number.isFinite(asset.duration) && asset.duration > 0 ? asset.duration : 5;
  return {
    id: uid(),
    assetId: asset.id,
    name: asset.name,
    in: 0,
    out: Math.max(0.2, Math.round(rawDur * 100) / 100),
    ...DEFAULT_CLIP_PROPS,
    motion: S.motion,
    keyframes: [],
    ...overrides,
  };
}

export function createOverlayClip(overrides = {}) {
  return {
    id: uid(),
    text: 'New Title Overlay',
    start: Math.max(0, Number(S.playhead) || 0),
    duration: 3.0,
    font: 'Inter',
    size: 36,
    color: '#ffffff',
    bgColor: '#0a0b0e',
    bgOpacity: 0.55,
    posX: 50, // %
    posY: 82, // %
    style: 'subtitle',
    anim: 'fade',
    tracking: 0,
    stroke: false,
    ...overrides,
  };
}

export function createPipClip(asset, overrides = {}) {
  const isVideo = asset.type === 'video';
  const rawDur = isVideo && Number.isFinite(asset.duration) && asset.duration > 0 ? Math.min(asset.duration, 10) : 4;
  return {
    id: uid(),
    assetId: asset.id,
    name: asset.name,
    start: Math.max(0, Number(S.playhead) || 0),
    in: 0,
    out: Math.max(0.4, Math.round(rawDur * 100) / 100),
    scale: 34, // % of canvas width
    x: 82, // center %
    y: 22, // center %
    opacity: 0.96,
    radius: 10,
    border: true,
    blendMode: 'source-over',
    volume: 0.5,
    ...overrides,
  };
}

export function createMarker(time, label = 'Marker', kind = 'chapter') {
  return {
    id: uid(),
    time: Math.max(0, Math.round(time * 100) / 100),
    label,
    color: kind === 'beat' ? '#4aa89b' : '#e5a23c',
    kind,
  };
}

export function applyEasing(t, easing = 'ease-in-out') {
  const p = clamp(t, 0, 1);
  switch (easing) {
    case 'linear':
      return p;
    case 'ease-in':
      return p * p * p;
    case 'ease-out':
      return 1 - Math.pow(1 - p, 3);
    default:
      return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  }
}

export function evaluateKeyframes(clip, localT) {
  const kfs = Array.isArray(clip?.keyframes) ? clip.keyframes : [];
  if (!kfs.length) return null;
  const sorted = [...kfs].sort((a, b) => a.t - b.t);
  const p = clamp(localT / clipDuration(clip), 0, 1);

  if (sorted.length === 1 || p <= sorted[0].t) {
    const k = sorted[0];
    return { scale: k.scale ?? 1, x: k.x ?? 0, y: k.y ?? 0, rotate: k.rotate ?? 0, opacity: k.opacity ?? 1 };
  }
  const last = sorted[sorted.length - 1];
  if (p >= last.t) {
    return { scale: last.scale ?? 1, x: last.x ?? 0, y: last.y ?? 0, rotate: last.rotate ?? 0, opacity: last.opacity ?? 1 };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (p >= a.t && p <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = applyEasing((p - a.t) / span, b.easing || a.easing || 'ease-in-out');
      const lerp = (va, vb, def) => (va ?? def) + ((vb ?? def) - (va ?? def)) * u;
      return {
        scale: lerp(a.scale, b.scale, 1),
        x: lerp(a.x, b.x, 0),
        y: lerp(a.y, b.y, 0),
        rotate: lerp(a.rotate, b.rotate, 0),
        opacity: lerp(a.opacity, b.opacity, 1),
      };
    }
  }
  return null;
}

export function snapshotState() {
  return JSON.stringify({
    clips: S.clips,
    overlays: S.overlays,
    pipClips: S.pipClips,
    markers: S.markers,
    selected: S.selected,
    selectedOverlay: S.selectedOverlay,
    selectedPip: S.selectedPip,
    selectedType: S.selectedType,
    projectName: S.projectName,
  });
}

export function pushHistory() {
  const snap = snapshotState();
  if (S.history[S.historyIndex] === snap) return;
  if (S.historyIndex < S.history.length - 1) {
    S.history = S.history.slice(0, S.historyIndex + 1);
  }
  S.history.push(snap);
  if (S.history.length > S.maxHistory) S.history.shift();
  S.historyIndex = S.history.length - 1;
}

export function canUndo() {
  return S.historyIndex > 0;
}

export function canRedo() {
  return S.historyIndex < S.history.length - 1;
}

export function applyHistoryStep(dir) {
  const next = S.historyIndex + dir;
  if (next < 0 || next >= S.history.length) return false;
  S.historyIndex = next;
  const data = JSON.parse(S.history[next]);
  S.clips = Array.isArray(data.clips) ? data.clips : [];
  S.overlays = Array.isArray(data.overlays) ? data.overlays : [];
  S.pipClips = Array.isArray(data.pipClips) ? data.pipClips : [];
  S.markers = Array.isArray(data.markers) ? data.markers : [];
  S.selected = clamp(data.selected ?? -1, -1, S.clips.length - 1);
  S.selectedOverlay = clamp(data.selectedOverlay ?? -1, -1, S.overlays.length - 1);
  S.selectedPip = clamp(data.selectedPip ?? -1, -1, S.pipClips.length - 1);
  S.selectedType = data.selectedType || (S.selected >= 0 ? 'clip' : null);
  if (data.projectName) S.projectName = data.projectName;
  return true;
}

export function evenDim(n) {
  const r = Math.max(2, Math.round(n));
  return r % 2 === 0 ? r : r + 1;
}

export function computeExportDimensions(sizeStr, ratioStr) {
  let [w, h] = sizeStr.split('x').map(Number);
  const [rw, rh] = ratioStr.split(':').map(Number);
  const ar = rw / rh;
  if (w / h > ar) w = h * ar;
  else h = w / ar;
  return [evenDim(w), evenDim(h)];
}

export function detectMediaType(file) {
  if (file.type && /^(image|video|audio)\//.test(file.type)) {
    return file.type.split('/')[0];
  }
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus', 'weba'].includes(ext)) return 'audio';
  return null;
}
