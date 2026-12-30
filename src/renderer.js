// Cinematic Studio V4 Pro — Keyframe Engine, Pro Color Suite, Atmosphere FX, V2 PiP Compositor,
// Independent Animated Text Overlays, A/B Split Compare, RGB Histogram Scope, Thumbnails & Waveforms
import {
  LOOKS,
  S,
  clamp,
  clipDuration,
  evaluateKeyframes,
  getAsset,
  pipDuration,
} from './state.js';

let offA = null;
let offB = null;
let offRaw = null;
let offGlow = null;
let grainCanvas = null;

function ensureOffscreen(key, w, h) {
  const map = { a: offA, b: offB, raw: offRaw, glow: offGlow };
  let c = map[key];
  if (!c) {
    c = document.createElement('canvas');
    if (key === 'a') offA = c;
    else if (key === 'b') offB = c;
    else if (key === 'raw') offRaw = c;
    else offGlow = c;
  }
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

function getGrainPattern() {
  if (grainCanvas) return grainCanvas;
  grainCanvas = document.createElement('canvas');
  grainCanvas.width = 160;
  grainCanvas.height = 160;
  const g = grainCanvas.getContext('2d');
  const img = g.createImageData(160, 160);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.random() * 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 36;
  }
  g.putImageData(img, 0, 0);
  return grainCanvas;
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function roundRect(g, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

// Returns compensated { scale, panX, panY, rotate, opacity } from keyframes OR motion preset
export function motionTransform(clip, localT) {
  const kf = evaluateKeyframes(clip, localT);
  if (kf) {
    return {
      scale: clamp(kf.scale ?? 1, 0.2, 4),
      panX: (kf.x ?? 0) / 100,
      panY: (kf.y ?? 0) / 100,
      rotate: (kf.rotate ?? 0) + (clip.rotate || 0),
      opacity: clamp(kf.opacity ?? 1, 0, 1),
    };
  }
  const dur = clipDuration(clip);
  const raw = clamp(localT / dur, 0, 1);
  const p = easeInOut(raw);
  const baseRot = clip.rotate || 0;
  switch (clip.motion || 'none') {
    case 'zoom-in':
      return { scale: 1 + p * 0.16, panX: 0, panY: 0, rotate: baseRot, opacity: 1 };
    case 'zoom-out':
      return { scale: 1.16 - p * 0.16, panX: 0, panY: 0, rotate: baseRot, opacity: 1 };
    case 'pan-left':
      return { scale: 1.18, panX: (0.5 - p) * 0.11, panY: 0, rotate: baseRot, opacity: 1 };
    case 'pan-right':
      return { scale: 1.18, panX: (p - 0.5) * 0.11, panY: 0, rotate: baseRot, opacity: 1 };
    case 'dolly':
      return { scale: 1 + Math.pow(raw, 1.35) * 0.3, panX: 0, panY: (p - 0.5) * -0.025, rotate: baseRot, opacity: 1 };
    case 'tilt-up':
      return { scale: 1.18, panX: 0, panY: (0.5 - p) * 0.11, rotate: baseRot, opacity: 1 };
    case 'parallax':
      return { scale: 1.14 + p * 0.08, panX: (p - 0.5) * 0.075, panY: Math.sin(raw * Math.PI) * -0.02, rotate: baseRot, opacity: 1 };
    default:
      return { scale: 1, panX: 0, panY: 0, rotate: baseRot, opacity: 1 };
  }
}

export function buildFilterString(clip) {
  const look = LOOKS.find((l) => l.id === (clip.look || 'none'));
  const parts = [];
  if (look && look.filter && look.filter !== 'none') parts.push(look.filter);
  const br = clip.brightness ?? 100;
  const ct = clip.contrast ?? 100;
  const st = clip.saturation ?? 100;
  const blur = Number(clip.blur) || 0;
  if (br !== 100) parts.push(`brightness(${br / 100})`);
  if (ct !== 100) parts.push(`contrast(${ct / 100})`);
  if (st !== 100) parts.push(`saturate(${st / 100})`);
  if (blur > 0) parts.push(`blur(${blur.toFixed(1)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

function drawMediaFit(g, img, w, h, fit, tx, flipH = false, flipV = false) {
  const iw = img.videoWidth || img.naturalWidth || img.width;
  const ih = img.videoHeight || img.naturalHeight || img.height;
  if (!iw || !ih) {
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, w, h);
    return;
  }
  const baseScale = fit === 'contain' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
  const s = baseScale * tx.scale;
  const dw = iw * s;
  const dh = ih * s;

  g.save();
  g.globalAlpha = tx.opacity ?? 1;
  g.translate(w / 2 + tx.panX * w, h / 2 + tx.panY * h);
  if (tx.rotate) g.rotate((tx.rotate * Math.PI) / 180);
  if (flipH || flipV) g.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  g.drawImage(img, -dw / 2, -dh / 2, dw, dh);
  g.restore();
}

let offSharp = null;
function ensureSharpCanvas(w, h) {
  if (!offSharp) offSharp = document.createElement('canvas');
  if (offSharp.width !== w || offSharp.height !== h) {
    offSharp.width = w;
    offSharp.height = h;
  }
  return offSharp;
}

// Draws media with Blur Background fill, Portrait radial bokeh mask, or Tilt-Shift band mask
function drawMediaWithBgMode(g, img, w, h, fit, tx, clip, baseFilter, rawOnly) {
  const effectiveMode = rawOnly ? 'none' : clip.bgMode && clip.bgMode !== 'none' ? clip.bgMode : fit === 'blur-bg' ? 'blur-bg' : 'none';
  if (effectiveMode === 'none') {
    if (!rawOnly && baseFilter !== 'none') g.filter = baseFilter;
    drawMediaFit(g, img, w, h, fit === 'blur-bg' ? 'contain' : fit, tx, !!clip.flipH, !!clip.flipV);
    g.filter = 'none';
    return;
  }

  const iw = img.videoWidth || img.naturalWidth || img.width;
  const ih = img.videoHeight || img.naturalHeight || img.height;
  if (!iw || !ih) {
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, w, h);
    return;
  }

  const sf = h / 540;
  const blurPx = Math.max(2, Math.round(clamp(Number(clip.bgBlur) || 24, 4, 50) * sf));
  const bgFilterParts = [];
  if (baseFilter && baseFilter !== 'none') bgFilterParts.push(baseFilter);
  bgFilterParts.push(`blur(${blurPx}px)`);
  if (effectiveMode === 'blur-bg') bgFilterParts.push('brightness(0.72)', 'saturate(1.12)');
  const bgFilter = bgFilterParts.join(' ');

  // Layer 1: full-bleed blurred background (overscaled slightly to prevent dark edge blur halos)
  g.save();
  g.filter = bgFilter;
  const bgScale = Math.max(w / iw, h / ih) * 1.14;
  const bw = iw * bgScale;
  const bh = ih * bgScale;
  g.translate(w / 2, h / 2);
  if (clip.flipH || clip.flipV) g.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
  g.drawImage(img, -bw / 2, -bh / 2, bw, bh);
  g.restore();
  g.filter = 'none';

  if (effectiveMode === 'blur-bg') {
    // Layer 2: crisp framed foreground centered with soft cinema drop shadow
    const aspectDiff = Math.abs(iw / ih - w / h);
    const fgFrac = clamp(Number(clip.fgScale) || 84, 50, 100) / 100;
    const fitBase = Math.min(w / iw, h / ih);
    // Shrink gently when aspect matches canvas so blurred backdrop stays prominently visible
    const frameFactor = aspectDiff < 0.15 ? fgFrac : Math.min(1, fgFrac * 1.06);
    const s = fitBase * frameFactor * tx.scale;
    const dw = iw * s;
    const dh = ih * s;
    const dx = -dw / 2;
    const dy = -dh / 2;
    const cornerR = Math.round(10 * sf);

    g.save();
    g.globalAlpha = tx.opacity ?? 1;
    g.translate(w / 2 + tx.panX * w, h / 2 + tx.panY * h);
    if (tx.rotate) g.rotate((tx.rotate * Math.PI) / 180);

    // Subtle elevation shadow behind foreground card
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.58)';
    g.shadowBlur = Math.round(28 * sf);
    g.shadowOffsetY = Math.round(8 * sf);
    g.fillStyle = '#000';
    roundRect(g, dx, dy, dw, dh, cornerR);
    g.fill();
    g.restore();

    roundRect(g, dx, dy, dw, dh, cornerR);
    g.clip();
    if (baseFilter !== 'none') g.filter = baseFilter;
    if (clip.flipH || clip.flipV) g.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
    g.drawImage(img, dx, dy, dw, dh);
    g.filter = 'none';
    g.restore();

    // Subtle hairline frame highlight
    g.save();
    g.globalAlpha = (tx.opacity ?? 1) * 0.22;
    g.translate(w / 2 + tx.panX * w, h / 2 + tx.panY * h);
    if (tx.rotate) g.rotate((tx.rotate * Math.PI) / 180);
    g.strokeStyle = '#ffffff';
    g.lineWidth = Math.max(1, 1.5 * sf);
    roundRect(g, dx, dy, dw, dh, cornerR);
    g.stroke();
    g.restore();
    return;
  }

  // Layer 2 for Portrait Focus / Tilt-Shift: feathered sharp mask composited over blurred full frame
  const sharp = ensureSharpCanvas(w, h);
  const sg = sharp.getContext('2d');
  sg.clearRect(0, 0, w, h);
  sg.save();
  if (baseFilter !== 'none') sg.filter = baseFilter;
  drawMediaFit(sg, img, w, h, fit === 'blur-bg' ? 'cover' : fit, tx, !!clip.flipH, !!clip.flipV);
  sg.filter = 'none';
  sg.globalCompositeOperation = 'destination-in';

  if (effectiveMode === 'focus-blur') {
    const cx = w / 2;
    const cy = h * 0.48;
    const grad = sg.createRadialGradient(cx, cy, Math.min(w, h) * 0.2, cx, cy, Math.max(w, h) * 0.56);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.92)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    sg.fillStyle = grad;
  } else {
    // Tilt-Shift horizontal sharp band
    const grad = sg.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.28, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(0.72, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    sg.fillStyle = grad;
  }
  sg.fillRect(0, 0, w, h);
  sg.restore();

  g.drawImage(sharp, 0, 0);
}

function drawColorOverlays(g, clip, w, h) {
  // Temperature (warm amber vs cool blue)
  const temp = Number(clip.temperature) || 0;
  if (temp !== 0) {
    g.save();
    g.globalCompositeOperation = 'soft-light';
    g.fillStyle = temp > 0 ? `rgba(255, 166, 77, ${(Math.abs(temp) / 100) * 0.48})` : `rgba(82, 160, 255, ${(Math.abs(temp) / 100) * 0.48})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  // Tint (magenta vs green)
  const tint = Number(clip.tint) || 0;
  if (tint !== 0) {
    g.save();
    g.globalCompositeOperation = 'soft-light';
    g.fillStyle = tint > 0 ? `rgba(235, 96, 195, ${(Math.abs(tint) / 100) * 0.36})` : `rgba(82, 224, 148, ${(Math.abs(tint) / 100) * 0.36})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
  // Film matte (lifted blacks)
  const matte = Number(clip.fadeMatte) || 0;
  if (matte > 0) {
    g.save();
    g.globalCompositeOperation = 'lighten';
    const v = Math.round(18 + (matte / 60) * 32);
    g.fillStyle = `rgba(${v}, ${v}, ${v + 4}, ${(matte / 60) * 0.8})`;
    g.fillRect(0, 0, w, h);
    g.restore();
  }
}

function drawBloomGlow(g, sourceCanvas, amount, w, h) {
  if (!amount || amount <= 0) return;
  const gw = Math.max(64, Math.round(w * 0.25));
  const gh = Math.max(36, Math.round(h * 0.25));
  const buf = ensureOffscreen('glow', gw, gh);
  const bg = buf.getContext('2d');
  bg.clearRect(0, 0, gw, gh);
  bg.filter = `blur(${Math.round(4 + (amount / 100) * 10)}px) brightness(1.15)`;
  bg.drawImage(sourceCanvas, 0, 0, gw, gh);
  bg.filter = 'none';

  g.save();
  g.globalCompositeOperation = 'screen';
  g.globalAlpha = clamp((amount / 100) * 0.55, 0, 0.7);
  g.drawImage(buf, 0, 0, w, h);
  g.restore();
}

// ================= PROCEDURAL ATMOSPHERE FX =================
function pseudoRand(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function drawAtmosphereFx(g, fx, intensity, t, w, h) {
  if (!fx || fx === 'none' || !intensity) return;
  const amt = clamp(intensity / 100, 0, 1);
  g.save();

  if (fx === 'dust') {
    const count = Math.round(18 + amt * 48);
    for (let i = 0; i < count; i++) {
      const x0 = pseudoRand(i * 1.37);
      const y0 = pseudoRand(i * 2.91);
      const spd = 0.012 + pseudoRand(i * 5.1) * 0.025;
      const x = ((x0 + t * spd * 0.6 + Math.sin(t * 0.8 + i) * 0.02) % 1 + 1) % 1 * w;
      const y = ((y0 - t * spd * 0.35 + Math.cos(t * 0.5 + i) * 0.015) % 1 + 1) % 1 * h;
      const r = (1 + pseudoRand(i * 7.7) * 3.2) * (h / 540);
      const flicker = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.4 + i * 2.1));
      g.fillStyle = `rgba(255, 232, 185, ${amt * 0.45 * flicker})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  } else if (fx === 'rain') {
    const count = Math.round(35 + amt * 110);
    g.strokeStyle = `rgba(220, 235, 248, ${0.12 + amt * 0.28})`;
    g.lineWidth = Math.max(1, h / 540);
    for (let i = 0; i < count; i++) {
      const x0 = pseudoRand(i * 3.17);
      const y0 = pseudoRand(i * 4.71);
      const spd = 0.75 + pseudoRand(i * 2.3) * 0.75;
      const x = ((x0 - t * 0.14) % 1 + 1) % 1 * w;
      const y = ((y0 + t * spd) % 1 + 1) % 1 * h;
      const len = (18 + pseudoRand(i * 9.1) * 28) * (h / 540);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - len * 0.24, y + len);
      g.stroke();
    }
  } else if (fx === 'snow') {
    const count = Math.round(25 + amt * 80);
    for (let i = 0; i < count; i++) {
      const x0 = pseudoRand(i * 6.1);
      const y0 = pseudoRand(i * 8.3);
      const spd = 0.08 + pseudoRand(i * 1.9) * 0.14;
      const x = ((x0 + Math.sin(t * 0.9 + i) * 0.03) % 1 + 1) % 1 * w;
      const y = ((y0 + t * spd) % 1 + 1) % 1 * h;
      const r = (1.2 + pseudoRand(i * 4.4) * 3.4) * (h / 540);
      g.fillStyle = `rgba(244, 248, 255, ${0.35 + amt * 0.5})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  } else if (fx === 'light-leak') {
    g.globalCompositeOperation = 'screen';
    const px = w * (0.1 + 0.22 * Math.sin(t * 0.45));
    const grad = g.createRadialGradient(px, h * 0.35, 0, px, h * 0.35, w * 0.65);
    grad.addColorStop(0, `rgba(255, 168, 68, ${amt * 0.48})`);
    grad.addColorStop(0.5, `rgba(229, 98, 52, ${amt * 0.22})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);

    const px2 = w * (0.92 - 0.16 * Math.cos(t * 0.38));
    const grad2 = g.createRadialGradient(px2, h * 0.72, 0, px2, h * 0.72, w * 0.45);
    grad2.addColorStop(0, `rgba(255, 206, 120, ${amt * 0.3})`);
    grad2.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad2;
    g.fillRect(0, 0, w, h);
  } else if (fx === 'bokeh') {
    g.globalCompositeOperation = 'screen';
    const count = Math.round(6 + amt * 12);
    for (let i = 0; i < count; i++) {
      const x = ((pseudoRand(i * 3.1) + Math.sin(t * 0.3 + i) * 0.05) % 1 + 1) % 1 * w;
      const y = ((pseudoRand(i * 7.2) + Math.cos(t * 0.22 + i) * 0.04) % 1 + 1) % 1 * h;
      const r = (24 + pseudoRand(i * 5.9) * 58) * (h / 540);
      const col = i % 3 === 0 ? `rgba(88, 202, 190, ${amt * 0.16})` : `rgba(250, 184, 88, ${amt * 0.18})`;
      const grad = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      grad.addColorStop(0, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  } else if (fx === 'flare') {
    g.globalCompositeOperation = 'screen';
    const fxX = w * (0.35 + 0.3 * Math.sin(t * 0.35));
    const fy = h * 0.42;
    const streak = g.createLinearGradient(0, fy, w, fy);
    streak.addColorStop(0, 'rgba(255,210,130,0)');
    streak.addColorStop(0.5, `rgba(255, 224, 168, ${amt * 0.42})`);
    streak.addColorStop(1, 'rgba(255,210,130,0)');
    g.fillStyle = streak;
    g.fillRect(0, fy - 2.5 * (h / 540), w, 5 * (h / 540));

    const core = g.createRadialGradient(fxX, fy, 0, fxX, fy, w * 0.24);
    core.addColorStop(0, `rgba(255, 244, 210, ${amt * 0.48})`);
    core.addColorStop(0.4, `rgba(229, 162, 60, ${amt * 0.18})`);
    core.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = core;
    g.fillRect(0, 0, w, h);
  }

  g.restore();
}

function wrapLines(g, text, maxWidth) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (g.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawCaption(g, clip, localT, w, h) {
  const text = (clip.caption || '').trim();
  if (!text) return;

  const dur = clipDuration(clip);
  const fade = Math.min(0.25, dur * 0.2);
  let alpha = 1;
  if (localT < fade) alpha = localT / fade;
  else if (localT > dur - fade) alpha = Math.max(0, (dur - localT) / fade);
  alpha = clamp(alpha, 0, 1);

  const scaleFactor = h / 540;
  const style = clip.textStyle || 'subtitle';
  const rawSize = clamp(Number(clip.textSize) || 38, 14, 120);
  const sz = Math.round(rawSize * scaleFactor);
  const color = clip.textColor || '#ffffff';
  const maxWidth = w * 0.84;

  g.save();
  g.globalAlpha = alpha;
  g.textBaseline = 'middle';

  if (style === 'lower-third') {
    g.font = `600 ${Math.round(sz * 0.82)}px "Inter", system-ui, -apple-system, sans-serif`;
    const lines = wrapLines(g, text, w * 0.62);
    const lh = Math.round(sz * 1.12);
    const padX = Math.round(20 * scaleFactor);
    const padY = Math.round(12 * scaleFactor);
    const boxW = Math.min(w * 0.72, Math.max(...lines.map((l) => g.measureText(l).width)) + padX * 2.2);
    const boxH = lines.length * lh + padY * 2;
    const x = Math.round(w * 0.06);
    const y = clip.textPos === 'top' ? Math.round(h * 0.09) : clip.textPos === 'center' ? Math.round((h - boxH) / 2) : Math.round(h * 0.88 - boxH);

    g.fillStyle = 'rgba(10, 12, 15, 0.78)';
    roundRect(g, x, y, boxW, boxH, 6 * scaleFactor);
    g.fill();
    g.fillStyle = '#e5a23c';
    g.fillRect(x, y, Math.max(3, 4 * scaleFactor), boxH);

    g.fillStyle = color;
    g.textAlign = 'left';
    lines.forEach((ln, i) => g.fillText(ln, x + padX * 1.15, y + padY + lh * (i + 0.5)));
    g.restore();
    return;
  }

  const fontWeight = style === 'title' ? 800 : style === 'minimal' ? 500 : 650;
  g.font = `${fontWeight} ${sz}px "Inter", system-ui, -apple-system, sans-serif`;
  const lines = wrapLines(g, text, maxWidth);
  const lh = Math.round(sz * 1.28);
  const blockH = lines.length * lh;

  let centerY;
  if (clip.textPos === 'top') centerY = h * 0.14;
  else if (clip.textPos === 'center') centerY = h * 0.5;
  else centerY = h * (clip.letterbox ? 0.81 : 0.86);

  const startY = centerY - blockH / 2 + lh / 2;
  g.textAlign = 'center';

  if (style === 'subtitle') {
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    const padX = Math.round(16 * scaleFactor);
    const padY = Math.round(8 * scaleFactor);
    g.fillStyle = 'rgba(8, 9, 12, 0.62)';
    roundRect(g, (w - widest) / 2 - padX, centerY - blockH / 2 - padY, widest + padX * 2, blockH + padY * 2, 6 * scaleFactor);
    g.fill();
    g.fillStyle = color;
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 4 * scaleFactor;
    lines.forEach((ln, i) => g.fillText(ln, w / 2, startY + i * lh));
  } else if (style === 'title') {
    g.shadowColor = 'rgba(0,0,0,0.72)';
    g.shadowBlur = 18 * scaleFactor;
    g.shadowOffsetY = 3 * scaleFactor;
    g.lineWidth = Math.max(2, 4 * scaleFactor);
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.fillStyle = color;
    lines.forEach((ln, i) => {
      g.strokeText(ln, w / 2, startY + i * lh);
      g.fillText(ln, w / 2, startY + i * lh);
    });
  } else {
    g.shadowColor = 'rgba(0,0,0,0.75)';
    g.shadowBlur = 8 * scaleFactor;
    g.fillStyle = color;
    lines.forEach((ln, i) => g.fillText(ln, w / 2, startY + i * lh));
  }

  g.restore();
}

// ================= INDEPENDENT TIMED TEXT OVERLAYS =================
function drawIndependentOverlays(g, timelineT, w, h) {
  const overlays = S.overlays || [];
  if (!overlays.length) return;
  const sf = h / 540;

  for (const ov of overlays) {
    const start = Number(ov.start) || 0;
    const dur = Math.max(0.15, Number(ov.duration) || 2);
    if (timelineT < start || timelineT > start + dur) continue;

    const local = timelineT - start;
    const fadeDur = Math.min(0.35, dur * 0.28);
    let alpha = 1;
    let offsetX = 0;
    let offsetY = 0;
    let scale = 1;
    let rawText = String(ov.text || '');

    if (ov.anim === 'fade') {
      if (local < fadeDur) alpha = local / fadeDur;
      else if (local > dur - fadeDur) alpha = (dur - local) / fadeDur;
    } else if (ov.anim === 'slide-up') {
      if (local < fadeDur) {
        const u = easeInOut(local / fadeDur);
        alpha = u;
        offsetY = (1 - u) * 32 * sf;
      } else if (local > dur - fadeDur) {
        const u = easeInOut((dur - local) / fadeDur);
        alpha = u;
      }
    } else if (ov.anim === 'slide-left') {
      if (local < fadeDur) {
        const u = easeInOut(local / fadeDur);
        alpha = u;
        offsetX = (1 - u) * 54 * sf;
      } else if (local > dur - fadeDur) {
        alpha = easeInOut((dur - local) / fadeDur);
      }
    } else if (ov.anim === 'pop') {
      if (local < fadeDur) {
        const u = easeInOut(local / fadeDur);
        alpha = u;
        scale = 0.72 + u * 0.28;
      } else if (local > dur - fadeDur) {
        alpha = easeInOut((dur - local) / fadeDur);
      }
    } else if (ov.anim === 'typewriter') {
      const revealDur = Math.min(dur * 0.65, 1.8);
      const count = Math.max(1, Math.ceil((clamp(local / revealDur, 0, 1)) * rawText.length));
      rawText = rawText.slice(0, count);
      if (local > dur - fadeDur) alpha = (dur - local) / fadeDur;
    }

    if (!rawText.trim()) continue;

    const sz = Math.round(clamp(Number(ov.size) || 34, 14, 120) * sf);
    const fontFamily = ov.font || 'Inter';
    const fontWeight = fontFamily === 'Bebas Neue' ? 400 : ov.style === 'title' ? 700 : 600;
    const cx = w * ((ov.posX ?? 50) / 100) + offsetX;
    const cy = h * ((ov.posY ?? 82) / 100) + offsetY;

    g.save();
    g.globalAlpha = clamp(alpha, 0, 1);
    g.translate(cx, cy);
    g.scale(scale, scale);
    g.font = `${fontWeight} ${sz}px "${fontFamily}", Georgia, system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    const lines = wrapLines(g, rawText, w * 0.84);
    const lh = Math.round(sz * 1.24);
    const blockH = lines.length * lh;
    const widest = Math.max(...lines.map((l) => g.measureText(l).width));
    const startY = -blockH / 2 + lh / 2;

    if ((ov.bgOpacity ?? 0) > 0 && ov.style !== 'minimal') {
      const padX = Math.round(16 * sf);
      const padY = Math.round(8 * sf);
      g.save();
      g.globalAlpha *= clamp(ov.bgOpacity ?? 0.55, 0, 1);
      g.fillStyle = ov.bgColor || '#0a0b0e';
      roundRect(g, -widest / 2 - padX, -blockH / 2 - padY, widest + padX * 2, blockH + padY * 2, 6 * sf);
      g.fill();
      if (ov.style === 'lower-third') {
        g.fillStyle = '#e5a23c';
        g.fillRect(-widest / 2 - padX, -blockH / 2 - padY, Math.max(3, 4 * sf), blockH + padY * 2);
      }
      g.restore();
    }

    g.fillStyle = ov.color || '#ffffff';
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 10 * sf;
    if (ov.stroke) {
      g.lineWidth = Math.max(2, 4 * sf);
      g.strokeStyle = 'rgba(0,0,0,0.75)';
      lines.forEach((ln, i) => g.strokeText(ln, 0, startY + i * lh));
    }
    lines.forEach((ln, i) => g.fillText(ln, 0, startY + i * lh));
    g.restore();
  }
}

// ================= V2 PICTURE-IN-PICTURE / B-ROLL LAYER =================
function drawPipLayers(g, timelineT, w, h) {
  const pips = S.pipClips || [];
  if (!pips.length) return;
  const sf = h / 540;

  for (const p of pips) {
    const start = Number(p.start) || 0;
    const dur = pipDuration(p);
    if (timelineT < start || timelineT > start + dur) continue;
    const asset = getAsset(p.assetId);
    if (!asset || !asset.el) continue;
    const ready = asset.type === 'image' ? asset.el.complete && asset.el.naturalWidth > 0 : asset.el.readyState >= 2;
    if (!ready) continue;

    const iw = asset.el.videoWidth || asset.el.naturalWidth || 16;
    const ih = asset.el.videoHeight || asset.el.naturalHeight || 9;
    const pw = w * (clamp(Number(p.scale) || 34, 8, 120) / 100);
    const ph = pw * (ih / iw);
    const px = w * ((p.x ?? 82) / 100) - pw / 2;
    const py = h * ((p.y ?? 22) / 100) - ph / 2;
    const rad = Math.max(0, (Number(p.radius) || 0) * sf);

    g.save();
    g.globalAlpha = clamp(Number(p.opacity) ?? 0.95, 0, 1);
    g.globalCompositeOperation = p.blendMode || 'source-over';
    roundRect(g, px, py, pw, ph, rad);
    g.clip();
    g.drawImage(asset.el, px, py, pw, ph);
    g.restore();

    if (p.border && (p.blendMode || 'source-over') === 'source-over') {
      g.save();
      g.globalAlpha = clamp(Number(p.opacity) ?? 0.95, 0, 1);
      g.strokeStyle = 'rgba(229, 162, 60, 0.72)';
      g.lineWidth = Math.max(1.5, 2 * sf);
      roundRect(g, px, py, pw, ph, rad);
      g.stroke();
      g.restore();
    }
  }
}

function drawVignette(g, amount, w, h) {
  if (!amount || amount <= 0) return;
  const grad = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.28, w / 2, h / 2, Math.max(w, h) * 0.72);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${clamp(amount / 100, 0, 1) * 0.85})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
}

function drawGrain(g, amount, w, h, seed = 0) {
  if (!amount || amount <= 0) return;
  g.save();
  g.globalAlpha = clamp(amount / 100, 0, 1) * 0.55;
  const pat = g.createPattern(getGrainPattern(), 'repeat');
  if (pat) {
    const ox = Math.floor((seed * 73) % 160);
    const oy = Math.floor((seed * 137) % 160);
    g.translate(-ox, -oy);
    g.fillStyle = pat;
    g.fillRect(ox, oy, w, h);
  }
  g.restore();
}

function drawLetterbox(g, enabled, w, h) {
  if (!enabled) return;
  const targetRatio = 2.39;
  const currentRatio = w / h;
  if (currentRatio >= targetRatio) return;
  const visibleH = w / targetRatio;
  const barH = Math.round((h - visibleH) / 2);
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, barH);
  g.fillRect(0, h - barH, w, barH);
}

function drawMissingPlate(g, w, h, label) {
  g.fillStyle = '#111317';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(229,162,60,0.3)';
  g.lineWidth = 2;
  g.setLineDash([8, 6]);
  g.strokeRect(18, 18, w - 36, h - 36);
  g.setLineDash([]);
  g.fillStyle = '#9aa3b2';
  g.font = `500 ${Math.round(h / 28)}px "Inter", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, w / 2, h / 2);
}

export function drawSingleClip(g, clip, localT, w, h, fit = 'cover', rawOnly = false) {
  g.save();
  g.fillStyle = '#050608';
  g.fillRect(0, 0, w, h);

  const asset = getAsset(clip.assetId);
  const baseFilter = rawOnly ? 'none' : buildFilterString(clip);

  if (asset && asset.el) {
    const ready = asset.type === 'image' ? asset.el.complete && asset.el.naturalWidth > 0 : asset.el.readyState >= 2;
    const tx = motionTransform(clip, localT);
    if (ready) {
      drawMediaWithBgMode(g, asset.el, w, h, fit, tx, clip, baseFilter, rawOnly);
    } else if (asset.type === 'video' && asset.thumbImg && asset.thumbImg.complete) {
      drawMediaWithBgMode(g, asset.thumbImg, w, h, fit, tx, clip, baseFilter, rawOnly);
    } else {
      drawMissingPlate(g, w, h, asset ? `Loading ${asset.name}…` : 'Missing media');
    }
  } else {
    drawMissingPlate(g, w, h, clip.assetName ? `Re-import "${clip.assetName}"` : 'Media unavailable');
  }

  g.filter = 'none';
  if (!rawOnly) {
    drawColorOverlays(g, clip, w, h);
    if (clip.glow > 0 && g.canvas) {
      drawBloomGlow(g, g.canvas, clip.glow, w, h);
    }
    drawAtmosphereFx(g, clip.atmFx, clip.atmIntensity ?? 48, localT, w, h);
    drawVignette(g, clip.vignette, w, h);
    drawGrain(g, clip.grain, w, h, Math.floor(localT * 12));
    drawLetterbox(g, clip.letterbox, w, h);
    drawCaption(g, clip, localT, w, h);
  }
  g.restore();
}

export function drawCompositeFrame(
  g,
  clips,
  index,
  localT,
  w,
  h,
  fit = 'cover',
  showSafeGuides = false,
  timelineT = 0,
  compareSplit = null
) {
  if (!clips.length || index < 0) {
    g.fillStyle = '#050608';
    g.fillRect(0, 0, w, h);
    return;
  }

  const clip = clips[index];
  const prev = index > 0 ? clips[index - 1] : null;
  const trans = clip.transition || 'cut';
  const transDur = clamp(Number(clip.transitionDuration) || 0.6, 0.15, Math.min(2.5, clipDuration(clip)));
  const inTransition = trans !== 'cut' && localT < transDur;

  if (!inTransition) {
    drawSingleClip(g, clip, localT, w, h, fit, false);
  } else {
    const p = clamp(localT / transDur, 0, 1);
    const e = easeInOut(p);

    if (trans === 'fade' || trans === 'dip-white') {
      const dipColor = trans === 'dip-white' ? '#ffffff' : '#000000';
      if (prev && p < 0.5) {
        drawSingleClip(g, prev, Math.max(0, clipDuration(prev) - 0.01), w, h, fit);
        g.save();
        g.globalAlpha = easeInOut(p * 2);
        g.fillStyle = dipColor;
        g.fillRect(0, 0, w, h);
        g.restore();
      } else {
        const sub = prev ? (p - 0.5) * 2 : p;
        drawSingleClip(g, clip, localT, w, h, fit);
        g.save();
        g.globalAlpha = 1 - easeInOut(sub);
        g.fillStyle = dipColor;
        g.fillRect(0, 0, w, h);
        g.restore();
      }
    } else if (prev && (trans === 'dissolve' || trans === 'slide-left' || trans === 'slide-right' || trans === 'zoom-fade')) {
      const cA = ensureOffscreen('a', w, h);
      const cB = ensureOffscreen('b', w, h);
      drawSingleClip(cA.getContext('2d'), prev, Math.max(0, clipDuration(prev) - 0.01), w, h, fit);
      drawSingleClip(cB.getContext('2d'), clip, localT, w, h, fit);

      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      if (trans === 'dissolve') {
        g.drawImage(cA, 0, 0);
        g.save(); g.globalAlpha = e; g.drawImage(cB, 0, 0); g.restore();
      } else if (trans === 'slide-left') {
        g.drawImage(cA, -w * e, 0);
        g.drawImage(cB, w * (1 - e), 0);
      } else if (trans === 'slide-right') {
        g.drawImage(cA, w * e, 0);
        g.drawImage(cB, -w * (1 - e), 0);
      } else if (trans === 'zoom-fade') {
        const sA = 1 + e * 0.14;
        g.save(); g.globalAlpha = 1 - e; g.drawImage(cA, (w - w * sA) / 2, (h - h * sA) / 2, w * sA, h * sA); g.restore();
        const sB = 0.92 + e * 0.08;
        g.save(); g.globalAlpha = e; g.drawImage(cB, (w - w * sB) / 2, (h - h * sB) / 2, w * sB, h * sB); g.restore();
      }
    } else {
      drawSingleClip(g, clip, localT, w, h, fit);
      g.save();
      g.globalAlpha = 1 - e;
      g.fillStyle = trans === 'dip-white' ? '#fff' : '#000';
      g.fillRect(0, 0, w, h);
      g.restore();
    }
  }

  // V2 Picture-in-Picture / B-Roll + Independent Timed Text Overlays
  drawPipLayers(g, timelineT, w, h);
  drawIndependentOverlays(g, timelineT, w, h);

  // A/B Before/After Split Compare (preview only)
  if (compareSplit !== null && compareSplit >= 0 && compareSplit <= 1) {
    const splitX = Math.round(w * compareSplit);
    const rawC = ensureOffscreen('raw', w, h);
    drawSingleClip(rawC.getContext('2d'), clip, localT, w, h, fit, true);
    g.save();
    g.beginPath();
    g.rect(0, 0, splitX, h);
    g.clip();
    g.drawImage(rawC, 0, 0);
    g.restore();

    // Divider line + labels
    g.save();
    g.fillStyle = '#e5a23c';
    g.fillRect(splitX - 1, 0, 2, h);
    g.font = `700 ${Math.max(10, Math.round(h / 46))}px "JetBrains Mono", monospace`;
    g.fillStyle = 'rgba(0,0,0,0.62)';
    g.fillRect(Math.max(6, splitX - 66), 10, 56, 20);
    g.fillRect(Math.min(w - 72, splitX + 10), 10, 62, 20);
    g.fillStyle = '#ddd';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('RAW', Math.max(34, splitX - 38), 20);
    g.fillStyle = '#e5a23c';
    g.fillText('GRADE', Math.min(w - 41, splitX + 41), 20);
    g.restore();
  }

  if (showSafeGuides) drawSafeGuidesOverlay(g, w, h);
}

function drawSafeGuidesOverlay(g, w, h) {
  g.save();
  g.strokeStyle = 'rgba(229, 162, 60, 0.35)';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  g.beginPath();
  g.moveTo(w / 3, 0); g.lineTo(w / 3, h);
  g.moveTo((w * 2) / 3, 0); g.lineTo((w * 2) / 3, h);
  g.moveTo(0, h / 3); g.lineTo(w, h / 3);
  g.moveTo(0, (h * 2) / 3); g.lineTo(w, (h * 2) / 3);
  g.stroke();
  g.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  g.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
  g.setLineDash([]);
  g.restore();
}

// ================= REAL-TIME RGB + LUMA HISTOGRAM SCOPE =================
export function drawHistogramScope(scopeCanvas, sourceCanvas) {
  if (!scopeCanvas || !sourceCanvas) return;
  const sw = 128;
  const sh = 72;
  const probe = ensureOffscreen('raw', sw, sh);
  const pg = probe.getContext('2d', { willReadFrequently: true });
  pg.drawImage(sourceCanvas, 0, 0, sw, sh);
  const data = pg.getImageData(0, 0, sw, sh).data;

  const rBins = new Uint32Array(64);
  const gBins = new Uint32Array(64);
  const bBins = new Uint32Array(64);
  const lBins = new Uint32Array(64);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const gr = data[i + 1];
    const b = data[i + 2];
    const luma = Math.round(0.299 * r + 0.587 * gr + 0.114 * b);
    rBins[r >> 2]++;
    gBins[gr >> 2]++;
    bBins[b >> 2]++;
    lBins[luma >> 2]++;
  }

  let peak = 1;
  for (let i = 1; i < 63; i++) {
    peak = Math.max(peak, rBins[i], gBins[i], bBins[i], lBins[i]);
  }

  const w = scopeCanvas.width;
  const h = scopeCanvas.height;
  const ctx = scopeCanvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(8, 9, 12, 0.82)';
  ctx.fillRect(0, 0, w, h);

  // Subtle graticule lines
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let q = 1; q < 4; q++) {
    const x = (w * q) / 4;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }

  const drawChannel = (bins, color, fillAlpha) => {
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let i = 0; i < 64; i++) {
      const x = (i / 63) * w;
      const y = h - Math.min(1, bins[i] / peak) * (h - 6);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = fillAlpha;
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  drawChannel(rBins, 'rgba(240, 96, 96, 0.9)', 'rgba(240, 96, 96, 0.18)');
  drawChannel(gBins, 'rgba(90, 210, 130, 0.9)', 'rgba(90, 210, 130, 0.18)');
  drawChannel(bBins, 'rgba(96, 165, 250, 0.9)', 'rgba(96, 165, 250, 0.18)');
  ctx.restore();
  drawChannel(lBins, 'rgba(229, 162, 60, 0.78)', 'rgba(229, 162, 60, 0.06)');
}

export function captureVideoThumbnail(videoEl) {
  return new Promise((resolve) => {
    try {
      const target = Math.min(0.6, (videoEl.duration || 1) * 0.15);
      const onSeeked = () => {
        try {
          const c = document.createElement('canvas');
          c.width = 192;
          c.height = 108;
          const g = c.getContext('2d');
          const vw = videoEl.videoWidth || 16;
          const vh = videoEl.videoHeight || 9;
          const s = Math.max(c.width / vw, c.height / vh);
          const dw = vw * s;
          const dh = vh * s;
          g.drawImage(videoEl, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          resolve(c.toDataURL('image/jpeg', 0.72));
        } catch {
          resolve(null);
        }
      };
      if (Math.abs(videoEl.currentTime - target) < 0.05 && videoEl.readyState >= 2) {
        onSeeked();
        return;
      }
      videoEl.addEventListener('seeked', onSeeked, { once: true });
      videoEl.currentTime = target;
      setTimeout(() => resolve(null), 2000);
    } catch {
      resolve(null);
    }
  });
}

export async function computeAudioPeaks(file, buckets = 200) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ac = new AC();
    const buf = await file.arrayBuffer();
    const decoded = await ac.decodeAudioData(buf);
    const channel = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / buckets));
    const peaks = new Array(buckets).fill(0);
    let max = 0;
    for (let i = 0; i < buckets; i++) {
      let peak = 0;
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      for (let j = start; j < end; j++) {
        const a = Math.abs(channel[j]);
        if (a > peak) peak = a;
      }
      peaks[i] = peak;
      if (peak > max) max = peak;
    }
    await ac.close().catch(() => {});
    return max > 0 ? peaks.map((p) => p / max) : peaks;
  } catch {
    return null;
  }
}

export function drawWaveformCanvas(canvasEl, peaks, color = '#4aa89b') {
  if (!canvasEl || !peaks || !peaks.length) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(10, canvasEl.clientWidth || 300);
  const h = Math.max(10, canvasEl.clientHeight || 36);
  canvasEl.width = Math.round(w * dpr);
  canvasEl.height = Math.round(h * dpr);
  const g = canvasEl.getContext('2d');
  g.scale(dpr, dpr);
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  const mid = h / 2;
  const barW = w / peaks.length;
  for (let i = 0; i < peaks.length; i++) {
    const amp = Math.max(2, peaks[i] * (h - 6));
    g.globalAlpha = 0.25 + peaks[i] * 0.55;
    g.fillRect(i * barW, mid - amp / 2, Math.max(1, barW - 1), amp);
  }
  g.globalAlpha = 1;
}
