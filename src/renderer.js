// Resolution-independent cinematic canvas renderer, transitions, grading, waveforms & thumbnails
import { LOOKS, clamp, clipDuration, getAsset } from './state.js';

// Reusable offscreen buffers for transitions & grain
let offA = null;
let offB = null;
let grainCanvas = null;

function ensureOffscreen(which, w, h) {
  let c = which === 'a' ? offA : offB;
  if (!c) {
    c = document.createElement('canvas');
    if (which === 'a') offA = c;
    else offB = c;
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

// Smooth cinema easing
function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// Returns { scale, panX, panY } compensated so pans/tilts never expose black bars
export function motionTransform(clip, localT) {
  const dur = clipDuration(clip);
  const raw = clamp(localT / dur, 0, 1);
  const p = easeInOut(raw);
  switch (clip.motion || 'none') {
    case 'zoom-in':
      return { scale: 1 + p * 0.16, panX: 0, panY: 0 };
    case 'zoom-out':
      return { scale: 1.16 - p * 0.16, panX: 0, panY: 0 };
    case 'pan-left':
      return { scale: 1.18, panX: (0.5 - p) * 0.11, panY: 0 };
    case 'pan-right':
      return { scale: 1.18, panX: (p - 0.5) * 0.11, panY: 0 };
    case 'dolly':
      return { scale: 1 + Math.pow(raw, 1.35) * 0.3, panX: 0, panY: (p - 0.5) * -0.025 };
    case 'tilt-up':
      return { scale: 1.18, panX: 0, panY: (0.5 - p) * 0.11 };
    case 'parallax':
      return { scale: 1.14 + p * 0.08, panX: (p - 0.5) * 0.075, panY: Math.sin(raw * Math.PI) * -0.02 };
    default:
      return { scale: 1, panX: 0, panY: 0 };
  }
}

export function buildFilterString(clip) {
  const look = LOOKS.find((l) => l.id === (clip.look || 'none'));
  const parts = [];
  if (look && look.filter && look.filter !== 'none') parts.push(look.filter);
  const br = clip.brightness ?? 100;
  const ct = clip.contrast ?? 100;
  const st = clip.saturation ?? 100;
  if (br !== 100) parts.push(`brightness(${br / 100})`);
  if (ct !== 100) parts.push(`contrast(${ct / 100})`);
  if (st !== 100) parts.push(`saturate(${st / 100})`);
  return parts.length ? parts.join(' ') : 'none';
}

function drawMediaFit(g, img, w, h, fit, tx) {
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
  const dx = (w - dw) / 2 + tx.panX * w;
  const dy = (h - dh) / 2 + tx.panY * h;
  g.drawImage(img, dx, dy, dw, dh);
}

function wrapLines(g, text, maxWidth) {
  const words = text.split(/\s+/);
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
  // Subtle fade in/out over 0.25s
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

    // Subtle film bar + amber accent rule
    g.fillStyle = 'rgba(10, 12, 15, 0.78)';
    roundRect(g, x, y, boxW, boxH, 6 * scaleFactor);
    g.fill();
    g.fillStyle = '#e5a23c';
    g.fillRect(x, y, Math.max(3, 4 * scaleFactor), boxH);

    g.fillStyle = color;
    g.textAlign = 'left';
    lines.forEach((ln, i) => {
      g.fillText(ln, x + padX * 1.15, y + padY + lh * (i + 0.5));
    });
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

function roundRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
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

export function drawSingleClip(g, clip, localT, w, h, fit = 'cover') {
  g.save();
  g.fillStyle = '#050608';
  g.fillRect(0, 0, w, h);

  const asset = getAsset(clip.assetId);
  const filter = buildFilterString(clip);
  if (filter !== 'none') g.filter = filter;

  if (asset && asset.el) {
    const ready = asset.type === 'image' ? asset.el.complete && asset.el.naturalWidth > 0 : asset.el.readyState >= 2;
    if (ready) {
      const tx = motionTransform(clip, localT);
      drawMediaFit(g, asset.el, w, h, fit, tx);
    } else if (asset.type === 'video' && asset.thumbUrl && asset.thumbImg && asset.thumbImg.complete) {
      const tx = motionTransform(clip, localT);
      drawMediaFit(g, asset.thumbImg, w, h, fit, tx);
    } else {
      drawMissingPlate(g, w, h, asset ? `Loading ${asset.name}…` : 'Missing media');
    }
  } else {
    drawMissingPlate(g, w, h, clip.assetName ? `Re-import "${clip.assetName}"` : 'Media unavailable');
  }

  g.filter = 'none';
  drawVignette(g, clip.vignette, w, h);
  drawGrain(g, clip.grain, w, h, Math.floor(localT * 12));
  drawLetterbox(g, clip.letterbox, w, h);
  drawCaption(g, clip, localT, w, h);
  g.restore();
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

// Draws the composite frame including transitions from the previous clip
export function drawCompositeFrame(g, clips, index, localT, w, h, fit = 'cover', showSafeGuides = false) {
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
    drawSingleClip(g, clip, localT, w, h, fit);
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
      const gA = cA.getContext('2d');
      const gB = cB.getContext('2d');
      drawSingleClip(gA, prev, Math.max(0, clipDuration(prev) - 0.01), w, h, fit);
      drawSingleClip(gB, clip, localT, w, h, fit);

      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);

      if (trans === 'dissolve') {
        g.drawImage(cA, 0, 0);
        g.save();
        g.globalAlpha = e;
        g.drawImage(cB, 0, 0);
        g.restore();
      } else if (trans === 'slide-left') {
        g.drawImage(cA, -w * e, 0);
        g.drawImage(cB, w * (1 - e), 0);
      } else if (trans === 'slide-right') {
        g.drawImage(cA, w * e, 0);
        g.drawImage(cB, -w * (1 - e), 0);
      } else if (trans === 'zoom-fade') {
        const sA = 1 + e * 0.14;
        g.save();
        g.globalAlpha = 1 - e;
        g.drawImage(cA, (w - w * sA) / 2, (h - h * sA) / 2, w * sA, h * sA);
        g.restore();
        const sB = 0.92 + e * 0.08;
        g.save();
        g.globalAlpha = e;
        g.drawImage(cB, (w - w * sB) / 2, (h - h * sB) / 2, w * sB, h * sB);
        g.restore();
      }
    } else {
      // Fallback fade for first clip
      drawSingleClip(g, clip, localT, w, h, fit);
      g.save();
      g.globalAlpha = 1 - e;
      g.fillStyle = trans === 'dip-white' ? '#fff' : '#000';
      g.fillRect(0, 0, w, h);
      g.restore();
    }
  }

  if (showSafeGuides) {
    drawSafeGuidesOverlay(g, w, h);
  }
}

function drawSafeGuidesOverlay(g, w, h) {
  g.save();
  g.strokeStyle = 'rgba(229, 162, 60, 0.35)';
  g.lineWidth = 1;
  g.setLineDash([4, 4]);
  // Rule of thirds
  g.beginPath();
  g.moveTo(w / 3, 0); g.lineTo(w / 3, h);
  g.moveTo((w * 2) / 3, 0); g.lineTo((w * 2) / 3, h);
  g.moveTo(0, h / 3); g.lineTo(w, h / 3);
  g.moveTo(0, (h * 2) / 3); g.lineTo(w, (h * 2) / 3);
  g.stroke();

  // Title safe area (80%)
  g.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  g.strokeRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8);
  g.setLineDash([]);
  g.restore();
}

// Extract a video poster thumbnail data URL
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

// Decode audio file into normalized waveform peaks (0..1)
export async function computeAudioPeaks(file, buckets = 180) {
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
