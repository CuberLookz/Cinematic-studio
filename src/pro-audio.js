// Cinematic Studio V4 Pro — Audio FX (3-band EQ, Pan, Beat Detection, VU Meter), SRT I/O, Title Card Generator & Autosave
import { S, clamp, createOverlayClip, uid } from './state.js';

// ================= BEAT DETECTION =================
export async function detectBeatsFromFile(file, maxBeats = 72) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return [];
    const ac = new AC();
    const buf = await file.arrayBuffer();
    const decoded = await ac.decodeAudioData(buf);
    const data = decoded.getChannelData(0);
    const sr = decoded.sampleRate;
    await ac.close().catch(() => {});

    // Compute RMS energy in 50ms windows
    const winSize = Math.floor(sr * 0.05);
    const hop = Math.floor(sr * 0.05);
    const energies = [];
    for (let i = 0; i + winSize < data.length; i += hop) {
      let sum = 0;
      for (let j = 0; j < winSize; j++) {
        const s = data[i + j];
        sum += s * s;
      }
      energies.push(Math.sqrt(sum / winSize));
    }

    // Dynamic local energy onset detection (window of 1.2s around each frame)
    const radius = 12;
    const minGapSec = 0.42;
    const beats = [];
    let lastBeat = -10;
    for (let i = radius; i < energies.length - radius; i++) {
      let avg = 0;
      for (let k = i - radius; k <= i + radius; k++) avg += energies[k];
      avg /= radius * 2 + 1;

      const val = energies[i];
      const t = (i * hop) / sr;
      if (
        val > avg * 1.32 &&
        val > 0.045 &&
        val >= energies[i - 1] &&
        val >= energies[i + 1] &&
        t - lastBeat >= minGapSec
      ) {
        beats.push(Math.round(t * 100) / 100);
        lastBeat = t;
        if (beats.length >= maxBeats) break;
      }
    }
    return beats;
  } catch {
    return [];
  }
}

// ================= 3-BAND EQ + STEREO PAN CHAIN =================
export function createProAudioChain(ac, sourceNode, destNode, opts = {}) {
  const low = ac.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 120;
  low.gain.value = clamp(Number(opts.eqLow) || 0, -12, 12);

  const mid = ac.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1000;
  mid.Q.value = 1.0;
  mid.gain.value = clamp(Number(opts.eqMid) || 0, -12, 12);

  const high = ac.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 7000;
  high.gain.value = clamp(Number(opts.eqHigh) || 0, -12, 12);

  const gain = ac.createGain();
  gain.gain.value = clamp(Number(opts.volume ?? 1), 0, 2);

  let tail = high;
  let panner = null;
  if (typeof ac.createStereoPanner === 'function') {
    panner = ac.createStereoPanner();
    panner.pan.value = clamp(Number(opts.pan) || 0, -1, 1);
    tail.connect(panner);
    tail = panner;
  }

  sourceNode.connect(low);
  low.connect(mid);
  mid.connect(high);
  tail.connect(gain);
  gain.connect(destNode);

  return { low, mid, high, panner, gain };
}

// ================= SRT / VTT SUBTITLE IMPORT & EXPORT =================
function parseTimestamp(str) {
  const clean = str.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(clean) || 0;
}

function formatSrtTime(sec) {
  sec = Math.max(0, Number(sec) || 0);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.round((sec % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

export function parseSubtitles(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/, '');
  const blocks = text.split(/\n{2,}/);
  const created = [];

  for (const block of blocks) {
    const lines = block.trim().split('\n').filter(Boolean);
    if (lines.length < 2) continue;
    const tsLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsLineIdx < 0) continue;
    const [startRaw, endRaw] = lines[tsLineIdx].split('-->');
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp((endRaw || '').trim().split(/\s+/)[0]);
    const body = lines
      .slice(tsLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!body || end <= start) continue;
    created.push(
      createOverlayClip({
        id: uid(),
        text: body,
        start: Math.round(start * 100) / 100,
        duration: Math.max(0.4, Math.round((end - start) * 100) / 100),
        style: 'subtitle',
        size: 30,
        posX: 50,
        posY: 85,
        anim: 'fade',
      })
    );
  }
  return created;
}

export function exportSubtitlesSRT(overlays) {
  const sorted = [...(overlays || [])].sort((a, b) => a.start - b.start);
  return sorted
    .map((o, i) => {
      const start = formatSrtTime(o.start);
      const end = formatSrtTime(o.start + Math.max(0.2, o.duration || 2));
      return `${i + 1}\n${start} --> ${end}\n${(o.text || '').trim()}\n`;
    })
    .join('\n');
}

// ================= PROCEDURAL TITLE / SOLID SLATE GENERATOR =================
export const SLATE_THEMES = [
  { id: 'obsidian', label: 'Obsidian Gold', bgA: '#0b0c10', bgB: '#1c1812', accent: '#e5a23c', text: '#f6f2e8' },
  { id: 'teal-night', label: 'Midnight Teal', bgA: '#081216', bgB: '#15343a', accent: '#62cfc1', text: '#eef8f6' },
  { id: 'crimson', label: 'Cinema Crimson', bgA: '#12080a', bgB: '#38131a', accent: '#f08282', text: '#f9eeee' },
  { id: 'ivory', label: 'Film Cream', bgA: '#ede6d8', bgB: '#d9ceb8', accent: '#7c5321', text: '#1d1914' },
  { id: 'pure-black', label: 'Pure Black', bgA: '#000000', bgB: '#08080a', accent: '#e5a23c', text: '#ffffff' },
];

export function generateSlateFile({ title = 'ACT I', subtitle = 'THE BEGINNING', themeId = 'obsidian', w = 1280, h = 720 }) {
  const theme = SLATE_THEMES.find((t) => t.id === themeId) || SLATE_THEMES[0];
  return new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');

    const grad = g.createRadialGradient(w / 2, h * 0.48, w * 0.05, w / 2, h / 2, w * 0.72);
    grad.addColorStop(0, theme.bgB);
    grad.addColorStop(1, theme.bgA);
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    // Subtle film framing border
    g.strokeStyle = theme.accent;
    g.globalAlpha = 0.25;
    g.lineWidth = 2;
    g.strokeRect(56, 48, w - 112, h - 96);
    g.globalAlpha = 1;

    // Accent rule
    g.fillStyle = theme.accent;
    g.fillRect(w / 2 - 42, h * 0.42, 84, 3);

    // Title
    g.fillStyle = theme.text;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 84px "Playfair Display", Georgia, serif`;
    g.fillText((title || 'TITLE').toUpperCase(), w / 2, h * 0.51);

    // Subtitle
    if (subtitle) {
      g.fillStyle = theme.accent;
      g.font = `500 26px "Inter", system-ui, sans-serif`;
      g.fillText(subtitle.toUpperCase().split('').join(' '), w / 2, h * 0.62);
    }

    c.toBlob((blob) => {
      const slug = (title || 'slate').toLowerCase().replace(/[^a-z0-9]+/g, '-');
      resolve(new File([blob], `Slate-${slug}.jpg`, { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.93);
  });
}

// ================= AUTOSAVE DRAFT (LOCALSTORAGE) =================
const DRAFT_KEY = 'cinematic-studio-v4-draft';

export function saveAutosaveDraft() {
  try {
    const payload = {
      version: 4,
      savedAt: Date.now(),
      projectName: S.projectName,
      clips: S.clips,
      overlays: S.overlays,
      pipClips: S.pipClips,
      markers: S.markers,
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadAutosaveDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || data.version !== 4) return null;
    const hasContent =
      (Array.isArray(data.clips) && data.clips.length > 0) ||
      (Array.isArray(data.overlays) && data.overlays.length > 0);
    return hasContent ? data : null;
  } catch {
    return null;
  }
}

export function clearAutosaveDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {}
}
