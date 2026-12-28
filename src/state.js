// Central studio state, presets, helpers, and undo/redo history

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
  { id: 'subtitle', label: 'Cinema Subtitle' },
  { id: 'title', label: 'Bold Title' },
  { id: 'lower-third', label: 'Lower Third' },
  { id: 'minimal', label: 'Clean Minimal' },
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
  vignette: 0,
  letterbox: false,
  grain: 0,
};

export const S = {
  assets: [],
  clips: [],
  selected: -1,
  voice: null, // { id, name, url, file, el, duration, volume, muted, offset, peaks }
  music: null, // { id, name, url, file, el, duration, volume, muted, loop, fadeOut, duck, offset, peaks }
  playing: false,
  playhead: 0,
  started: 0,
  raf: 0,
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
export const getClip = () => S.clips[S.selected] || null;
export const clipSourceDuration = (c) => Math.max(0.1, (Number(c?.out) || 0) - (Number(c?.in) || 0));
export const clipDuration = (c) => Math.max(0.1, clipSourceDuration(c) / clamp(Number(c?.speed) || 1, 0.25, 4));
export const totalDuration = () => S.clips.reduce((acc, c) => acc + clipDuration(c), 0);

export function clipStartOf(index) {
  let acc = 0;
  const limit = Math.min(index, S.clips.length);
  for (let i = 0; i < limit; i++) acc += clipDuration(S.clips[i]);
  return acc;
}

export function findClipAt(t) {
  if (!S.clips.length) return { index: -1, clip: null, local: 0, start: 0, dur: 0 };
  const clamped = clamp(t, 0, totalDuration());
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
  return { index: last, clip: S.clips[last], local: d, start: totalDuration() - d, dur: d };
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
    ...overrides,
  };
}

export function snapshotState() {
  return JSON.stringify({
    clips: S.clips,
    selected: S.selected,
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
  S.selected = clamp(data.selected ?? -1, -1, S.clips.length - 1);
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
