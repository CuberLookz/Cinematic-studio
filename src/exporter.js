// Rock-solid local export engine: WebM master recording with full Web Audio mixing + FFmpeg.wasm MP4 transcode + PNG snapshot
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  S,
  clamp,
  clipDuration,
  computeExportDimensions,
  findClipAt,
  fmtTime,
  getAsset,
  totalDuration,
} from './state.js';
import { drawCompositeFrame } from './renderer.js';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read exported file.'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadBlob(blob, filename) {
  if (Capacitor.isNativePlatform()) {
    const base64 = await blobToBase64(blob);
    const saved = await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    });
    // Also mirror a copy to Documents when available so users can find it in Files
    try {
      await Filesystem.writeFile({
        path: `CinematicStudio/${filename}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
    } catch {
      // Scoped storage may restrict Documents on some OEM builds; Share sheet covers saving
    }
    await Share.share({
      title: filename,
      text: `Exported from Cinematic Studio: ${filename}`,
      url: saved.uri,
      dialogTitle: `Save or share ${filename}`,
    }).catch(() => {});
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function loadFFmpegEngine({ onStatus, onProgress, onLog }) {
  if (S.ffmpegLoaded && S.ffmpeg) return S.ffmpeg;
  onStatus?.('Downloading FFmpeg engine (~31 MB)…');
  const ff = new FFmpeg();
  ff.on('log', ({ message }) => onLog?.(message));
  ff.on('progress', ({ progress }) => {
    const pct = clamp((progress || 0) * 100, 0, 100);
    onProgress?.(pct);
  });
  const coreURL = new URL('./ffmpeg/ffmpeg-core.js', window.location.href).href;
  const wasmURL = new URL('./ffmpeg/ffmpeg-core.wasm', window.location.href).href;
  await ff.load({ coreURL, wasmURL });
  S.ffmpeg = ff;
  S.ffmpegLoaded = true;
  onStatus?.('FFmpeg engine ready for MP4 encoding.');
  return ff;
}

// Create a mixed Web Audio graph for voice-over, music (with loop/duck/fade), and video clips
async function createAudioMix(dur) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;

  const ac = new AC();
  if (ac.state === 'suspended') {
    await ac.resume().catch(() => {});
  }
  const dest = ac.createMediaStreamDestination();
  const trackNodes = {};

  const attachTrack = async (kind, track) => {
    if (!track || track.muted) return;
    const el = new Audio(track.url);
    el.preload = 'auto';
    el.loop = kind === 'music' ? !!track.loop : false;
    el.currentTime = 0;
    await new Promise((res) => {
      const done = () => res();
      if (el.readyState >= 2) return res();
      el.addEventListener('canplay', done, { once: true });
      el.addEventListener('error', done, { once: true });
      setTimeout(done, 2500);
    });
    const src = ac.createMediaElementSource(el);
    const gain = ac.createGain();
    const baseVol = clamp(Number(track.volume ?? (kind === 'music' ? 0.6 : 1)), 0, 2);
    gain.gain.value = baseVol;
    src.connect(gain).connect(dest);
    trackNodes[kind] = { el, gain, baseVol, started: false, offset: Math.max(0, Number(track.offset) || 0), fadeOut: !!track.fadeOut, duck: !!track.duck };
  };

  await attachTrack('voice', S.voice);
  await attachTrack('music', S.music);

  // Also prepare per-asset video audio nodes so clip audio & volume are respected on export
  const videoNodes = new Map();
  const usedVideoAssets = new Set(
    S.clips.map((c) => getAsset(c.assetId)).filter((a) => a && a.type === 'video' && a.url)
  );
  for (const a of usedVideoAssets) {
    try {
      const el = document.createElement('video');
      el.src = a.url;
      el.playsInline = true;
      el.preload = 'auto';
      el.muted = false;
      await new Promise((res) => {
        if (el.readyState >= 2) return res();
        el.addEventListener('loadeddata', res, { once: true });
        el.addEventListener('error', res, { once: true });
        setTimeout(res, 2500);
      });
      const src = ac.createMediaElementSource(el);
      const gain = ac.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(dest);
      videoNodes.set(a.id, { el, gain, asset: a });
    } catch {
      // Skip unreadable video audio cleanly
    }
  }

  const update = (t, activeClip) => {
    // Voice-over trigger
    let voiceActive = false;
    const vn = trackNodes.voice;
    if (vn) {
      const voiceDur = Number.isFinite(vn.el.duration) ? vn.el.duration : Infinity;
      const vt = t - vn.offset;
      if (vt >= 0 && vt < voiceDur) {
        voiceActive = true;
        vn.gain.gain.setTargetAtTime(vn.baseVol, ac.currentTime, 0.03);
        if (!vn.started || vn.el.paused) {
          vn.started = true;
          try { vn.el.currentTime = vt; } catch {}
          vn.el.play().catch(() => {});
        }
      } else if (!vn.el.paused) {
        vn.el.pause();
      }
    }

    // Music with optional ducking under voice-over + smooth ending fade-out
    const mn = trackNodes.music;
    if (mn) {
      const mt = t - mn.offset;
      if (mt >= 0) {
        let vol = mn.baseVol;
        if (mn.duck && voiceActive) vol *= 0.35;
        if (mn.fadeOut && dur - t < 2.2) {
          vol *= clamp((dur - t) / 2.2, 0, 1);
        }
        mn.gain.gain.setTargetAtTime(vol, ac.currentTime, 0.08);
        if (!mn.started || mn.el.paused) {
          mn.started = true;
          try { mn.el.currentTime = mn.el.duration ? mt % mn.el.duration : 0; } catch {}
          mn.el.play().catch(() => {});
        }
      }
    }

    // Active video clip audio
    for (const [id, node] of videoNodes.entries()) {
      const isActive = activeClip && activeClip.assetId === id;
      if (isActive) {
        const vol = clamp(Number(activeClip.volume ?? 1), 0, 2);
        node.gain.gain.setTargetAtTime(vol, ac.currentTime, 0.02);
      } else {
        node.gain.gain.setTargetAtTime(0, ac.currentTime, 0.02);
        if (!node.el.paused) node.el.pause();
      }
    }
  };

  const stop = async () => {
    for (const n of Object.values(trackNodes)) {
      n.el.pause();
    }
    for (const n of videoNodes.values()) {
      n.el.pause();
    }
    await ac.close().catch(() => {});
  };

  const hasAudio = Object.keys(trackNodes).length > 0 || videoNodes.size > 0;
  return { ac, dest, trackNodes, videoNodes, update, stop, hasAudio };
}

export async function renderWebMMaster({ size, ratio, fps, bitrateMbps, fit, onProgress, onStatus, shouldCancel }) {
  const [ow, oh] = computeExportDimensions(size, ratio);
  const out = document.createElement('canvas');
  out.width = ow;
  out.height = oh;
  const g = out.getContext('2d', { alpha: false });

  const stream = out.captureStream(fps);
  const dur = totalDuration();
  const mix = await createAudioMix(dur);
  if (mix && mix.hasAudio) {
    mix.dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
  }

  const mime = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m));

  if (!mime) {
    if (mix) await mix.stop();
    throw new Error('WebM recording is not supported in this browser.');
  }

  const rec = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: bitrateMbps * 1_000_000,
  });
  const chunks = [];
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const stopped = new Promise((res) => (rec.onstop = res));

  // Pre-seek first clip if video
  const first = findClipAt(0);
  if (first.clip) {
    const a = getAsset(first.clip.assetId);
    if (a?.type === 'video') {
      try {
        a.el.currentTime = first.clip.in || 0;
        await new Promise((r) => {
          const done = () => r();
          a.el.addEventListener('seeked', done, { once: true });
          setTimeout(done, 400);
        });
      } catch {}
    }
  }

  // Draw initial frame before starting recorder so frame 0 isn't blank
  drawCompositeFrame(g, S.clips, first.index, first.local, ow, oh, fit, false);
  rec.start(250);

  const startMs = performance.now();
  const frameInterval = 1000 / fps;
  let lastAssetId = null;

  try {
    while (true) {
      if (shouldCancel?.()) throw new Error('Export cancelled.');
      const elapsed = (performance.now() - startMs) / 1000;
      if (elapsed >= dur) break;

      const info = findClipAt(elapsed);
      const { index, clip, local } = info;
      const asset = clip ? getAsset(clip.assetId) : null;

      // Keep active video element (and separate audio video node) synced
      if (asset?.type === 'video' && clip) {
        const speed = clamp(Number(clip.speed) || 1, 0.25, 4);
        const target = clip.in + local * speed;
        asset.el.playbackRate = speed;
        if (lastAssetId !== asset.id) {
          S.assets.filter((x) => x.type === 'video' && x !== asset).forEach((x) => x.el.pause());
          lastAssetId = asset.id;
        }
        if (Math.abs(asset.el.currentTime - target) > 0.35) {
          try { asset.el.currentTime = target; } catch {}
        }
        if (asset.el.paused) asset.el.play().catch(() => {});

        const vn = mix?.videoNodes?.get(asset.id);
        if (vn) {
          vn.el.playbackRate = speed;
          if (Math.abs(vn.el.currentTime - target) > 0.35) {
            try { vn.el.currentTime = target; } catch {}
          }
          if (vn.el.paused) vn.el.play().catch(() => {});
        }
      } else {
        S.assets.filter((x) => x.type === 'video').forEach((x) => x.el.pause());
        lastAssetId = null;
      }

      if (mix) mix.update(elapsed, clip);
      drawCompositeFrame(g, S.clips, index, local, ow, oh, fit, false);

      const pct = clamp((elapsed / dur) * 100, 0, 100);
      const remain = Math.max(0, dur - elapsed);
      onProgress?.(pct);
      onStatus?.(`Capturing master ${fmtTime(elapsed)} / ${fmtTime(dur)} · ~${Math.ceil(remain)}s left`);

      await new Promise((r) => setTimeout(r, Math.max(4, frameInterval)));
    }

    // Final hold frame at end of timeline
    const endInfo = findClipAt(dur);
    drawCompositeFrame(g, S.clips, endInfo.index, endInfo.local, ow, oh, fit, false);
    onProgress?.(100);
  } finally {
    S.assets.filter((x) => x.type === 'video').forEach((x) => {
      x.el.pause();
      x.el.playbackRate = 1;
    });
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    if (mix) await mix.stop();
  }

  return { blob: new Blob(chunks, { type: 'video/webm' }), width: ow, height: oh };
}

export async function runExportPipeline({
  container,
  size,
  ratio,
  fps,
  qualityMbps,
  fit,
  filenameBase,
  onProgress,
  onStatus,
  onLog,
  shouldCancel,
}) {
  const safeBase = (filenameBase || 'cinematic-studio')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'cinematic-studio';

  const master = await renderWebMMaster({
    size,
    ratio,
    fps,
    bitrateMbps: qualityMbps,
    fit,
    onProgress: (p) => onProgress?.(container === 'mp4' ? p * 0.55 : p),
    onStatus,
    shouldCancel,
  });

  if (container === 'webm') {
    await downloadBlob(master.blob, `${safeBase}.webm`);
    onProgress?.(100);
    onStatus?.(`WebM exported (${master.width}×${master.height}).`);
    return { width: master.width, height: master.height, format: 'WebM' };
  }

  if (shouldCancel?.()) throw new Error('Export cancelled.');
  onStatus?.('Preparing MP4 encoder (FFmpeg.wasm)…');
  const ff = await loadFFmpegEngine({
    onStatus,
    onProgress: (p) => onProgress?.(55 + p * 0.45),
    onLog,
  });

  if (shouldCancel?.()) throw new Error('Export cancelled.');
  onStatus?.(`Encoding MP4 (${master.width}×${master.height} @ ${fps}fps)…`);

  const inName = 'master.webm';
  const outName = 'final.mp4';
  try {
    await ff.writeFile(inName, new Uint8Array(await master.blob.arrayBuffer()));
    const hasBitrate = `${qualityMbps}M`;
    await ff.exec([
      '-y',
      '-i', inName,
      '-vf', `scale=${master.width}:${master.height}`,
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-b:v', hasBitrate,
      '-pix_fmt', 'yuv420p',
      '-r', String(fps),
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      outName,
    ]);
    const data = await ff.readFile(outName);
    const mp4Blob = new Blob([data.buffer], { type: 'video/mp4' });
    await downloadBlob(mp4Blob, `${safeBase}.mp4`);
    onProgress?.(100);
    onStatus?.(`MP4 exported (${master.width}×${master.height}, ${(mp4Blob.size / 1_048_576).toFixed(1)} MB).`);
    return { width: master.width, height: master.height, format: 'MP4', sizeBytes: mp4Blob.size };
  } finally {
    // Clean up MEMFS so repeated exports never leak RAM
    try { await ff.deleteFile(inName); } catch {}
    try { await ff.deleteFile(outName); } catch {}
  }
}

export function exportSnapshotPNG({ size, ratio, fit, filenameBase }) {
  if (!S.clips.length) return false;
  const [ow, oh] = computeExportDimensions(size, ratio);
  const c = document.createElement('canvas');
  c.width = ow;
  c.height = oh;
  const g = c.getContext('2d');
  const info = findClipAt(S.playhead);
  drawCompositeFrame(g, S.clips, info.index, info.local, ow, oh, fit, false);
  const safeBase = (filenameBase || 'cinematic-frame')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'cinematic-frame';
  c.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${safeBase}-still.png`);
  }, 'image/png');
  return true;
}
