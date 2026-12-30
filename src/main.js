import {
  CAPTION_STYLES,
  DEFAULT_CLIP_PROPS,
  LOOKS,
  MOTIONS,
  S,
  TRANSITIONS,
  applyHistoryStep,
  canRedo,
  canUndo,
  clamp,
  clipDuration,
  clipStartOf,
  computeExportDimensions,
  createClipFromAsset,
  detectMediaType,
  findClipAt,
  fmtTime,
  fmtTimecode,
  getAsset,
  getClip,
  pushHistory,
  totalDuration,
  uid,
} from './state.js';
import {
  captureVideoThumbnail,
  computeAudioPeaks,
  drawCompositeFrame,
  drawWaveformCanvas,
} from './renderer.js';
import {
  downloadBlob,
  exportSnapshotPNG,
  loadFFmpegEngine,
  runExportPipeline,
} from './exporter.js';
import { createDemoProjectAssets } from './demo.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d');

// Track drag state cleanly to prevent click/scrub conflicts
let isDraggingClip = false;
let isTrimming = false;
let isScrubbing = false;
let lastVideoAssetId = null;

// ================= UTILITIES & FEEDBACK =================
function setStatus(text, tone = 'ready') {
  $('status').textContent = text;
  const dot = $('statusDot');
  dot.classList.remove('busy', 'error');
  if (tone === 'busy') dot.classList.add('busy');
  if (tone === 'error') dot.classList.add('error');
}

function toast(message, kind = 'ok', ms = 3200) {
  const stack = $('toastStack');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s';
    setTimeout(() => el.remove(), 260);
  }, ms);
}

function updateHistoryButtons() {
  $('undoBtn').disabled = !canUndo();
  $('redoBtn').disabled = !canRedo();
}

function commitHistory() {
  pushHistory();
  updateHistoryButtons();
}

function showConfirm({ title, message, okLabel = 'Confirm' }) {
  return new Promise((resolve) => {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmOk').textContent = okLabel;
    $('confirmModal').hidden = false;

    const cleanup = (val) => {
      $('confirmModal').hidden = true;
      $('confirmOk').onclick = null;
      $('confirmCancel').onclick = null;
      resolve(val);
    };
    $('confirmOk').onclick = () => cleanup(true);
    $('confirmCancel').onclick = () => cleanup(false);
  });
}

// ================= POPULATE STATIC PRESETS =================
function populatePresets() {
  // Motions grid
  const motionTabs = $('motionTabs');
  motionTabs.innerHTML = '';
  for (const m of MOTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.motion = m.id;
    btn.textContent = m.label;
    motionTabs.appendChild(btn);
  }

  // Looks grid
  const lookGrid = $('lookGrid');
  lookGrid.innerHTML = '';
  for (const l of LOOKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'preset-btn';
    btn.dataset.look = l.id;
    btn.textContent = l.label;
    lookGrid.appendChild(btn);
  }

  // Transitions select
  const trSel = $('transition');
  trSel.innerHTML = '';
  for (const tr of TRANSITIONS) {
    const opt = document.createElement('option');
    opt.value = tr.id;
    opt.textContent = tr.label;
    trSel.appendChild(opt);
  }

  // Caption styles select
  const tsSel = $('textStyle');
  tsSel.innerHTML = '';
  for (const s of CAPTION_STYLES) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.label;
    tsSel.appendChild(opt);
  }
}

// ================= MEDIA LOADING & RELINKING =================
async function loadFiles(fileList, { autoAddToTimeline = false } = {}) {
  const files = Array.from(fileList || []);
  if (!files.length) return [];

  const added = [];
  let relinked = 0;

  for (const file of files) {
    const type = detectMediaType(file);
    if (!type) {
      toast(`Skipped unsupported file: ${file.name}`, 'warn');
      continue;
    }

    const url = URL.createObjectURL(file);
    const a = {
      id: uid(),
      file,
      url,
      type,
      name: file.name,
      duration: type === 'image' ? 5 : null,
      thumbUrl: type === 'image' ? url : null,
      thumbImg: null,
      el: null,
    };

    if (type === 'image') {
      const img = new Image();
      img.src = url;
      img.onload = () => {
        if (S.clips.some((c) => c.assetId === a.id)) {
          renderFrame(S.playhead);
        }
      };
      a.el = img;
    } else if (type === 'video') {
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.addEventListener(
        'loadedmetadata',
        () => {
          a.duration = Number.isFinite(v.duration) ? v.duration : 5;
          // Update any clip whose out point was defaulted while loading
          renderAssets();
          renderTimeline();
        },
        { once: true }
      );
      v.addEventListener(
        'loadeddata',
        async () => {
          const thumb = await captureVideoThumbnail(v);
          if (thumb) {
            a.thumbUrl = thumb;
            const ti = new Image();
            ti.src = thumb;
            ti.onload = () => renderFrame(S.playhead);
            a.thumbImg = ti;
            renderAssets();
            renderTimeline();
          }
          if (S.clips.some((c) => c.assetId === a.id)) {
            renderFrame(S.playhead);
          }
        },
        { once: true }
      );
      a.el = v;
    } else {
      a.el = new Audio(url);
      a.el.preload = 'metadata';
      a.el.addEventListener(
        'loadedmetadata',
        () => {
          a.duration = Number.isFinite(a.el.duration) ? a.el.duration : null;
          renderAssets();
        },
        { once: true }
      );
    }

    S.assets.push(a);
    added.push(a);

    // Check if any saved-project clips were waiting for this filename
    for (const c of S.clips) {
      if (!getAsset(c.assetId) && c.assetName && c.assetName.toLowerCase() === file.name.toLowerCase()) {
        c.assetId = a.id;
        relinked++;
      }
    }

    if (autoAddToTimeline && type !== 'audio') {
      S.clips.push(createClipFromAsset(a));
      S.selected = S.clips.length - 1;
    }
  }

  renderAssets();

  if (relinked > 0) {
    S.pendingMissingAssets = S.pendingMissingAssets.filter(
      (name) => !S.assets.some((a) => a.name.toLowerCase() === name.toLowerCase())
    );
    updateRelinkBanner();
    renderTimeline();
    renderFrame(S.playhead);
    toast(`Relinked ${relinked} clip${relinked > 1 ? 's' : ''} automatically`);
  } else if (added.length) {
    toast(`Imported ${added.length} file${added.length > 1 ? 's' : ''}`);
  }

  if (autoAddToTimeline && added.length) {
    commitHistory();
    renderTimeline();
    loadInspector();
    renderFrame(S.playhead);
  }
  return added;
}

function removeAsset(id) {
  const idx = S.assets.findIndex((a) => a.id === id);
  if (idx < 0) return;
  const a = S.assets[idx];
  const usedBy = S.clips.filter((c) => c.assetId === id).length;
  if (usedBy > 0) {
    toast(`Remove the ${usedBy} timeline clip${usedBy > 1 ? 's' : ''} using this asset first`, 'warn');
    return;
  }
  if (a.type === 'video' && a.el) a.el.pause();
  URL.revokeObjectURL(a.url);
  S.assets.splice(idx, 1);
  renderAssets();
  toast(`Removed ${a.name}`);
}

function renderAssets() {
  const list = $('assets');
  $('assetCount').textContent = `${S.assets.length} item${S.assets.length === 1 ? '' : 's'}`;
  list.innerHTML = '';

  for (const a of S.assets) {
    const row = document.createElement('div');
    row.className = 'asset-item';
    row.setAttribute('role', 'listitem');

    const thumb = document.createElement('div');
    thumb.className = 'asset-thumb';
    if (a.thumbUrl) {
      const img = document.createElement('img');
      img.src = a.thumbUrl;
      img.alt = '';
      thumb.appendChild(img);
    } else {
      thumb.textContent = a.type === 'video' ? '▶' : '♫';
    }

    const meta = document.createElement('div');
    meta.className = 'asset-meta';
    const name = document.createElement('strong');
    name.textContent = a.name;
    name.title = a.name;
    const sub = document.createElement('span');
    const durText = Number.isFinite(a.duration) && a.type !== 'image' ? ` · ${fmtTime(a.duration)}` : '';
    sub.textContent = `${a.type.toUpperCase()}${durText}`;
    meta.append(name, sub);

    const actions = document.createElement('div');
    actions.className = 'asset-actions';

    if (a.type === 'audio') {
      const vBtn = document.createElement('button');
      vBtn.type = 'button';
      vBtn.className = 'btn-secondary';
      vBtn.textContent = 'V';
      vBtn.title = 'Use as Voice-over track';
      vBtn.onclick = () => setAudioTrack('voice', a.file);

      const mBtn = document.createElement('button');
      mBtn.type = 'button';
      mBtn.className = 'btn-secondary';
      mBtn.textContent = 'M';
      mBtn.title = 'Use as Music track';
      mBtn.onclick = () => setAudioTrack('music', a.file);

      actions.append(vBtn, mBtn);
    } else {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn-secondary';
      addBtn.textContent = '＋';
      addBtn.title = 'Add clip to timeline';
      addBtn.onclick = () => addClipFromAssetId(a.id);
      actions.appendChild(addBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'icon-btn';
    delBtn.textContent = '×';
    delBtn.title = 'Remove from library';
    delBtn.onclick = () => removeAsset(a.id);
    actions.appendChild(delBtn);

    row.append(thumb, meta, actions);
    list.appendChild(row);
  }
}

// ================= AUDIO TRACKS =================
async function setAudioTrack(kind, file) {
  if (!file) return;
  clearAudioTrack(kind, true);

  const url = URL.createObjectURL(file);
  const el = new Audio(url);
  el.preload = 'auto';
  el.loop = kind === 'music' ? $('musicLoop').checked : false;

  const track = {
    id: uid(),
    name: file.name,
    url,
    file,
    el,
    duration: 0,
    volume: kind === 'voice' ? Number($('voiceVol').value) : Number($('musicVol').value),
    muted: false,
    offset: kind === 'voice' ? Number($('voiceOffset').value) : 0,
    loop: kind === 'music' ? $('musicLoop').checked : false,
    fadeOut: kind === 'music' ? $('musicFade').checked : false,
    duck: kind === 'music' ? $('musicDuck').checked : false,
    peaks: null,
  };
  S[kind] = track;

  el.addEventListener(
    'loadedmetadata',
    () => {
      track.duration = Number.isFinite(el.duration) ? el.duration : 0;
      updateAudioUI();
      renderTimeline();
    },
    { once: true }
  );

  updateAudioUI();
  renderTimeline();
  toast(`${kind === 'voice' ? 'Voice-over' : 'Music'} loaded: ${file.name}`);

  // Decode waveform asynchronously for smooth non-blocking UI
  const peaks = await computeAudioPeaks(file, 200);
  if (S[kind] === track && peaks) {
    track.peaks = peaks;
    renderAudioLanes();
  }
}

function clearAudioTrack(kind, silent = false) {
  const prev = S[kind];
  if (!prev) return;
  prev.el.pause();
  URL.revokeObjectURL(prev.url);
  S[kind] = null;
  if (!silent) {
    updateAudioUI();
    renderAudioLanes();
    toast(`${kind === 'voice' ? 'Voice-over' : 'Music'} removed`);
  }
}

const SVG_VOL = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6H5l3.5-3v10L5 10H2.5z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/></svg>`;
const SVG_MUTE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6H5l3.5-3v10L5 10H2.5z"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>`;

function updateAudioUI() {
  for (const kind of ['voice', 'music']) {
    const tr = S[kind];
    $(`${kind}Name`).textContent = tr ? tr.name : 'Empty';
    $(`${kind}Name`).title = tr ? tr.name : '';
    $(`${kind}Controls`).hidden = !tr;
    $(`${kind}Mute`).disabled = !tr;
    $(`${kind}Clear`).disabled = !tr;
    if (tr) {
      $(`${kind}Mute`).innerHTML = tr.muted ? SVG_MUTE : SVG_VOL;
      $(`${kind}Mute`).setAttribute('aria-pressed', String(tr.muted));
    } else {
      $(`${kind}Mute`).innerHTML = SVG_VOL;
      $(`${kind}Mute`).setAttribute('aria-pressed', 'false');
    }
  }
}

function renderAudioLanes() {
  const px = timelineScale();
  const totalW = timelineWidth();

  for (const kind of ['voice', 'music']) {
    const tr = S[kind];
    const bar = $(`${kind}Lane`);
    const label = $(`${kind}LaneLabel`);
    const wave = $(`${kind}Wave`);
    bar.parentElement.style.width = `${totalW}px`;

    if (!tr) {
      bar.classList.add('empty');
      bar.classList.remove('muted');
      bar.style.left = '0px';
      bar.style.width = '100%';
      label.textContent = kind === 'voice' ? 'No voice-over' : 'No music track';
      const wg = wave.getContext('2d');
      wg.clearRect(0, 0, wave.width, wave.height);
      continue;
    }

    bar.classList.remove('empty');
    bar.classList.toggle('muted', !!tr.muted);
    const leftPx = Math.max(0, (tr.offset || 0) * px);
    const dur = kind === 'music' && tr.loop ? Math.max(tr.duration || 10, totalDuration()) : tr.duration || 10;
    const widthPx = Math.max(80, dur * px);
    bar.style.left = `${leftPx}px`;
    bar.style.width = `${widthPx}px`;

    const durLabel = tr.duration ? ` · ${fmtTime(tr.duration)}` : '';
    const extra = kind === 'music' && tr.loop ? ' (loop)' : '';
    label.textContent = `${tr.name}${durLabel}${extra}`;

    if (tr.peaks) {
      requestAnimationFrame(() =>
        drawWaveformCanvas(wave, tr.peaks, kind === 'voice' ? '#8ab4f0' : '#4aa89b')
      );
    }
  }
}

// ================= TIMELINE MATH & RENDER =================
function timelineScale() {
  return Number($('timelineZoom').value || 84);
}

function timelineWidth() {
  const sc = $('timelineScroll');
  const view = Math.max(320, (sc?.clientWidth || 640) - 68);
  return Math.max(view, totalDuration() * timelineScale() + 180);
}

function getSnapTargets(excludeIndex = -1) {
  if (!S.snapEnabled) return [];
  const targets = [0, S.playhead];
  let acc = 0;
  S.clips.forEach((c, i) => {
    if (i !== excludeIndex) {
      targets.push(acc);
      targets.push(acc + clipDuration(c));
    }
    acc += clipDuration(c);
  });
  return targets;
}

function snapTime(t, targets, thresholdSec) {
  let best = t;
  let minDist = thresholdSec;
  for (const tgt of targets) {
    const d = Math.abs(t - tgt);
    if (d < minDist) {
      minDist = d;
      best = tgt;
    }
  }
  return best;
}

function updatePlayheadUI(t = S.playhead) {
  const px = timelineScale();
  const x = 68 + Math.max(0, t) * px;
  $('playheadLine').style.left = `${x}px`;
  $('playheadHead').style.left = `${x}px`;

  $('clockNow').textContent = fmtTimecode(t);
  $('clockTotal').textContent = fmtTimecode(totalDuration());

  // Smooth auto-scroll during playback so playhead stays in view
  if (S.playing) {
    const sc = $('timelineScroll');
    const rel = x - sc.scrollLeft;
    if (rel > sc.clientWidth - 40) {
      sc.scrollLeft = x - 120;
    } else if (rel < 68) {
      sc.scrollLeft = Math.max(0, x - 90);
    }
  }
}

function renderRuler(width) {
  const ruler = $('timeRuler');
  ruler.innerHTML = '';
  ruler.style.width = `${width}px`;
  const px = timelineScale();
  const majorStep = px >= 130 ? 1 : px >= 64 ? 2 : px >= 32 ? 5 : 10;
  const minorDiv = majorStep === 1 ? 2 : majorStep === 2 ? 2 : 5;
  const minorStep = majorStep / minorDiv;
  const maxSec = Math.ceil(width / px);

  for (let s = 0; s <= maxSec; s += minorStep) {
    const isMajor = Math.abs(Math.round(s / majorStep) * majorStep - s) < 0.001;
    const tick = document.createElement('div');
    tick.className = isMajor ? 'tick' : 'tick minor';
    tick.style.left = `${s * px}px`;
    if (isMajor) tick.textContent = fmtTime(s);
    ruler.appendChild(tick);
  }
}

function updateClipSelectionClasses() {
  document.querySelectorAll('#videoLane .clip').forEach((el) => {
    el.classList.toggle('active', Number(el.dataset.index) === S.selected);
  });
}

function renderTimeline() {
  const lane = $('videoLane');
  const content = $('timelineContent');
  const width = timelineWidth();
  const px = timelineScale();

  content.style.width = `${68 + width}px`;
  lane.style.width = `${width}px`;
  renderRuler(width);

  lane.innerHTML = '';
  if (!S.clips.length) {
    const ph = document.createElement('span');
    ph.className = 'lane-placeholder';
    ph.textContent = 'Clips appear here — drag to reorder, drag edges to trim';
    lane.appendChild(ph);
  }

  let offset = 0;
  S.clips.forEach((c, i) => {
    const a = getAsset(c.assetId);
    const dur = clipDuration(c);
    const card = document.createElement('div');
    card.className = 'clip' + (i === S.selected ? ' active' : '');
    card.style.left = `${offset * px}px`;
    card.style.width = `${Math.max(28, dur * px)}px`;
    card.dataset.index = String(i);
    card.draggable = true;

    // Background thumbnail
    const bg = document.createElement('div');
    bg.className = 'clip-bg';
    if (a?.thumbUrl) {
      const img = document.createElement('img');
      img.src = a.thumbUrl;
      img.alt = '';
      bg.appendChild(img);
    }
    const shade = document.createElement('div');
    shade.className = 'clip-shade';

    // Content labels & badges
    const body = document.createElement('div');
    body.className = 'clip-content';
    const nameRow = document.createElement('div');
    nameRow.className = 'clip-name-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'clip-name';
    nameEl.textContent = c.name;
    nameRow.appendChild(nameEl);

    const badges = document.createElement('div');
    badges.className = 'clip-badges';
    const durEl = document.createElement('span');
    durEl.className = 'clip-dur';
    durEl.textContent = `${dur.toFixed(1)}s`;
    badges.appendChild(durEl);

    if (c.transition && c.transition !== 'cut') {
      const trChip = document.createElement('span');
      trChip.className = 'clip-chip trans';
      trChip.textContent = c.transition === 'dissolve' ? 'DISS' : c.transition.replace('-', ' ').toUpperCase();
      badges.appendChild(trChip);
    }
    if (c.motion && c.motion !== 'none') {
      const moMeta = MOTIONS.find((m) => m.id === c.motion);
      if (moMeta) {
        const mChip = document.createElement('span');
        mChip.className = 'clip-chip';
        mChip.textContent = moMeta.short;
        badges.appendChild(mChip);
      }
    }
    if (c.speed && c.speed !== 1) {
      const spChip = document.createElement('span');
      spChip.className = 'clip-chip';
      spChip.textContent = `${c.speed}×`;
      badges.appendChild(spChip);
    }

    body.append(nameRow, badges);
    card.append(bg, shade, body);

    // Drag reorder with visual drop indicator
    card.addEventListener('dragstart', (e) => {
      if (isTrimming) {
        e.preventDefault();
        return;
      }
      isDraggingClip = true;
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', String(i));
      e.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      document.querySelectorAll('.drop-before').forEach((el) => el.classList.remove('drop-before'));
      setTimeout(() => (isDraggingClip = false), 50);
    });
    card.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      card.classList.add('drop-before');
    });
    card.addEventListener('dragleave', () => {
      card.classList.remove('drop-before');
    });
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drop-before');
      const from = Number(e.dataTransfer.getData('text/plain'));
      if (Number.isInteger(from) && from !== i && S.clips[from]) {
        const [moved] = S.clips.splice(from, 1);
        const insertIdx = from < i ? i - 1 : i;
        S.clips.splice(insertIdx, 0, moved);
        S.selected = insertIdx;
        commitHistory();
        renderTimeline();
        loadInspector();
        seekTo(clipStartOf(insertIdx));
      }
    });

    card.addEventListener('click', (e) => {
      if (isDraggingClip || isTrimming || e.target.classList.contains('trim-handle')) return;
      pause();
      S.selected = i;
      updateClipSelectionClasses();
      loadInspector();
      const s = clipStartOf(i);
      const d = clipDuration(c);
      // Keep playhead if already past transition inside clip; otherwise jump to clean hero frame
      const postTrans = c.transition && c.transition !== 'cut' ? Math.min(d * 0.45, (c.transitionDuration || 0.6) + 0.15) : 0;
      if (S.playhead < s + postTrans || S.playhead > s + d) {
        S.playhead = s + postTrans;
      }
      renderFrame(S.playhead);
      updatePlayheadUI(S.playhead);
    });

    // Precision Trim Handles with live preview & snap
    const makeHandle = (edge) => {
      const h = document.createElement('div');
      h.className = `trim-handle ${edge}`;
      h.title = edge === 'left' ? 'Drag to trim start' : 'Drag to trim end';
      h.addEventListener('pointerdown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        pause();
        isTrimming = true;
        card.draggable = false;
        const x0 = ev.clientX;
        const in0 = c.in;
        const out0 = c.out;
        const speed = clamp(Number(c.speed) || 1, 0.25, 4);
        const clipStart0 = clipStartOf(i);
        const assetRef = getAsset(c.assetId);
        const maxOut = assetRef?.type === 'video' && Number.isFinite(assetRef.duration) ? assetRef.duration : Infinity;
        const tip = $('scrubTooltip');
        tip.hidden = false;

        const onMove = (mv) => {
          const deltaTimeline = (mv.clientX - x0) / px;
          const deltaSource = deltaTimeline * speed;
          if (edge === 'left') {
            c.in = clamp(in0 + deltaSource, 0, out0 - 0.2);
            const newDur = clipDuration(c);
            card.style.width = `${Math.max(28, newDur * px)}px`;
            durEl.textContent = `${newDur.toFixed(1)}s`;
            tip.textContent = `IN ${fmtTimecode(c.in)}`;
            tip.style.left = `${68 + clipStart0 * px}px`;
            renderFrame(clipStart0 + 0.01);
          } else {
            c.out = clamp(out0 + deltaSource, in0 + 0.2, maxOut);
            const newDur = clipDuration(c);
            card.style.width = `${Math.max(28, newDur * px)}px`;
            durEl.textContent = `${newDur.toFixed(1)}s`;
            tip.textContent = `DUR ${newDur.toFixed(1)}s`;
            tip.style.left = `${68 + (clipStart0 + newDur) * px}px`;
            renderFrame(clipStart0 + Math.max(0, newDur - 0.05));
          }
          loadInspectorValuesOnly();
        };

        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          tip.hidden = true;
          card.draggable = true;
          setTimeout(() => (isTrimming = false), 60);
          S.selected = i;
          commitHistory();
          renderTimeline();
          loadInspector();
          updatePlayheadUI(S.playhead);
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp, { once: true });
      });
      return h;
    };

    card.append(makeHandle('left'), makeHandle('right'));
    lane.appendChild(card);
    offset += dur;
  });

  renderAudioLanes();
  updatePlayheadUI(S.playhead);
}

// ================= CLIP OPERATIONS =================
function addClipFromAssetId(id) {
  const a = getAsset(id);
  if (!a || a.type === 'audio') return;
  const newClip = createClipFromAsset(a);
  S.clips.push(newClip);
  S.selected = S.clips.length - 1;
  commitHistory();
  renderTimeline();
  loadInspector();
  seekTo(clipStartOf(S.selected));
  toast(`Added "${a.name}" to timeline`);
}

function splitAtPlayhead() {
  if (!S.clips.length) return;
  pause();
  const t = S.playhead;
  let acc = 0;
  for (let i = 0; i < S.clips.length; i++) {
    const c = S.clips[i];
    const d = clipDuration(c);
    if (t > acc + 0.15 && t < acc + d - 0.15) {
      const speed = clamp(Number(c.speed) || 1, 0.25, 4);
      const cutSource = c.in + (t - acc) * speed;
      const second = {
        ...c,
        id: uid(),
        in: cutSource,
        transition: 'cut', // Avoid duplicating intro transition on the second half
      };
      c.out = cutSource;
      S.clips.splice(i + 1, 0, second);
      S.selected = i + 1;
      commitHistory();
      renderTimeline();
      loadInspector();
      renderFrame(t);
      toast('Clip split at playhead');
      return;
    }
    acc += d;
  }
  toast('Move the playhead inside a clip to split it', 'warn');
}

function duplicateSelectedClip() {
  const c = getClip();
  if (!c) return;
  pause();
  const copy = { ...c, id: uid(), name: `${c.name} copy` };
  S.clips.splice(S.selected + 1, 0, copy);
  S.selected = S.selected + 1;
  commitHistory();
  renderTimeline();
  loadInspector();
  seekTo(clipStartOf(S.selected));
  toast('Clip duplicated');
}

function deleteSelectedClip() {
  if (S.selected < 0 || !S.clips.length) return;
  pause();
  const removed = S.clips.splice(S.selected, 1)[0];
  S.selected = clamp(S.selected, 0, S.clips.length - 1);
  if (!S.clips.length) S.selected = -1;
  S.playhead = Math.min(S.playhead, totalDuration());
  commitHistory();
  renderTimeline();
  loadInspector();
  renderFrame(S.playhead);
  updatePlayheadUI(S.playhead);
  toast(`Deleted "${removed.name}"`);
}

function moveSelectedClip(dir) {
  const j = S.selected + dir;
  if (j < 0 || j >= S.clips.length) return;
  pause();
  [S.clips[j], S.clips[S.selected]] = [S.clips[S.selected], S.clips[j]];
  S.selected = j;
  commitHistory();
  renderTimeline();
  loadInspector();
  seekTo(clipStartOf(j));
}

// ================= INSPECTOR (LIVE UPDATES) =================
function loadInspectorValuesOnly() {
  const c = getClip();
  if (!c) return;
  $('clipName').value = c.name || '';
  $('trimIn').value = Number((c.in || 0).toFixed(2));
  $('trimOut').value = Number((c.out || 5).toFixed(2));
  $('clipDurReadout').textContent = `${clipDuration(c).toFixed(1)}s`;
}

function loadInspector() {
  const c = getClip();
  $('inspectorEmpty').hidden = !!c;
  $('inspectorFields').hidden = !c;
  if (!c) return;

  loadInspectorValuesOnly();
  $('clipSpeed').value = String(c.speed ?? 1);
  const vol = c.volume ?? 1;
  $('volume').value = String(vol);
  $('clipVolVal').textContent = `${Math.round(vol * 100)}%`;

  $('transition').value = c.transition || 'cut';
  const td = c.transitionDuration ?? 0.6;
  $('transitionDuration').value = String(td);
  $('transDurVal').textContent = `${Number(td).toFixed(1)}s`;
  $('transDurRow').style.opacity = c.transition && c.transition !== 'cut' ? '1' : '0.45';

  document.querySelectorAll('#motionTabs [data-motion]').forEach((b) => {
    b.classList.toggle('active', b.dataset.motion === (c.motion || 'none'));
  });
  document.querySelectorAll('#lookGrid [data-look]').forEach((b) => {
    b.classList.toggle('active', b.dataset.look === (c.look || 'none'));
  });

  $('brightness').value = String(c.brightness ?? 100);
  $('brightnessVal').textContent = String(c.brightness ?? 100);
  $('contrast').value = String(c.contrast ?? 100);
  $('contrastVal').textContent = String(c.contrast ?? 100);
  $('saturation').value = String(c.saturation ?? 100);
  $('saturationVal').textContent = String(c.saturation ?? 100);
  $('vignette').value = String(c.vignette ?? 0);
  $('vignetteVal').textContent = `${c.vignette ?? 0}%`;
  $('grain').value = String(c.grain ?? 0);
  $('grainVal').textContent = `${c.grain ?? 0}%`;
  $('letterbox').checked = !!c.letterbox;

  $('caption').value = c.caption || '';
  $('textStyle').value = c.textStyle || 'subtitle';
  $('textPos').value = c.textPos || 'bottom';
  $('textColor').value = c.textColor || '#ffffff';
  $('textSize').value = String(c.textSize ?? 38);
  $('textSizeVal').textContent = String(c.textSize ?? 38);

  $('leftBtn').disabled = S.selected <= 0;
  $('rightBtn').disabled = S.selected >= S.clips.length - 1;
}

function updateClipProp(mutator, { rerenderTimeline = false, saveHistory = false } = {}) {
  const c = getClip();
  if (!c) return;
  mutator(c);
  if (rerenderTimeline) renderTimeline();
  if (saveHistory) commitHistory();
  renderFrame(S.playhead);
  updatePlayheadUI(S.playhead);
}

// ================= RENDER & PLAYBACK =================
function renderFrame(t) {
  if (!S.clips.length) {
    ctx.fillStyle = '#050608';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    $('empty').hidden = false;
    $('empty').style.display = 'flex';
    $('activeClipBadge').textContent = 'No clip';
    return;
  }

  $('empty').hidden = true;
  $('empty').style.display = 'none';

  const info = findClipAt(t);
  const { index, clip, local } = info;
  $('activeClipBadge').textContent = clip ? `${index + 1}/${S.clips.length} · ${clip.name}` : 'No clip';

  const asset = clip ? getAsset(clip.assetId) : null;
  if (asset?.type === 'video' && !S.playing) {
    const speed = clamp(Number(clip.speed) || 1, 0.25, 4);
    const target = clip.in + local * speed;
    if (Math.abs(asset.el.currentTime - target) > 0.07) {
      try {
        asset.el.currentTime = target;
      } catch {}
    }
    if (asset.el.readyState < 2) {
      asset.el.addEventListener(
        'seeked',
        () => {
          if (!S.playing) drawCompositeFrame(ctx, S.clips, index, local, canvas.width, canvas.height, $('fit').value, S.safeGuides);
        },
        { once: true }
      );
    }
  }

  drawCompositeFrame(ctx, S.clips, index, local, canvas.width, canvas.height, $('fit').value, S.safeGuides);
}

function seekTo(t, { selectClip = true } = {}) {
  const clamped = clamp(t, 0, totalDuration());
  S.playhead = clamped;
  if (S.clips.length && selectClip) {
    const info = findClipAt(clamped);
    if (info.index !== S.selected) {
      S.selected = info.index;
      updateClipSelectionClasses();
      loadInspector();
    }
  }
  renderFrame(clamped);
  updatePlayheadUI(clamped);
}

function syncPreviewAudio(t) {
  let voiceActive = false;
  if (S.voice) {
    const v = S.voice;
    const vt = t - (v.offset || 0);
    const vDur = v.duration || Infinity;
    v.el.volume = clamp(v.muted ? 0 : Math.min(1, v.volume ?? 1), 0, 1);
    if (!v.muted && vt >= 0 && vt < vDur) {
      voiceActive = true;
      if (Math.abs(v.el.currentTime - vt) > 0.45) {
        try { v.el.currentTime = vt; } catch {}
      }
      if (v.el.paused) v.el.play().catch(() => {});
    } else if (!v.el.paused) {
      v.el.pause();
    }
  }

  if (S.music) {
    const m = S.music;
    const dur = totalDuration();
    let vol = m.muted ? 0 : clamp(m.volume ?? 0.55, 0, 1);
    if (m.duck && voiceActive) vol *= 0.35;
    if (m.fadeOut && dur - t < 2.2) vol *= clamp((dur - t) / 2.2, 0, 1);
    m.el.volume = clamp(vol, 0, 1);
    m.el.loop = !!m.loop;

    if (!m.muted) {
      const mDur = m.duration || 0;
      const wanted = m.loop && mDur > 0 ? t % mDur : t;
      if (!m.loop && mDur > 0 && t >= mDur) {
        if (!m.el.paused) m.el.pause();
      } else {
        if (Math.abs(m.el.currentTime - wanted) > 0.55) {
          try { m.el.currentTime = wanted; } catch {}
        }
        if (m.el.paused) m.el.play().catch(() => {});
      }
    } else if (!m.el.paused) {
      m.el.pause();
    }
  }
}

function pause() {
  if (S.playing) {
    S.playhead = Math.min(totalDuration(), S.playhead + (performance.now() - S.started) / 1000);
  }
  S.playing = false;
  cancelAnimationFrame(S.raf);
  $('play').textContent = '▶';
  $('play').setAttribute('aria-label', 'Play');
  S.assets.filter((a) => a.type === 'video').forEach((a) => {
    a.el.pause();
    a.el.muted = true;
    a.el.playbackRate = 1;
  });
  if (S.voice) S.voice.el.pause();
  if (S.music) S.music.el.pause();
  lastVideoAssetId = null;
}

function tick() {
  if (!S.playing) return;
  const t = S.playhead + (performance.now() - S.started) / 1000;
  const dur = totalDuration();
  if (t >= dur) {
    pause();
    seekTo(dur);
    return;
  }

  const info = findClipAt(t);
  const { index, clip, local } = info;
  if (index !== S.selected) {
    S.selected = index;
    updateClipSelectionClasses();
    loadInspector();
  }

  const asset = clip ? getAsset(clip.assetId) : null;
  if (asset?.type === 'video' && clip) {
    const speed = clamp(Number(clip.speed) || 1, 0.25, 4);
    const target = clip.in + local * speed;
    asset.el.playbackRate = speed;
    const clipVol = clamp(Number(clip.volume ?? 1), 0, 1);
    asset.el.muted = clipVol === 0;
    asset.el.volume = clipVol;

    if (lastVideoAssetId !== asset.id) {
      S.assets.filter((x) => x.type === 'video' && x !== asset).forEach((x) => x.el.pause());
      lastVideoAssetId = asset.id;
    }
    if (Math.abs(asset.el.currentTime - target) > 0.35) {
      try { asset.el.currentTime = target; } catch {}
    }
    if (asset.el.paused) asset.el.play().catch(() => {});
  } else if (lastVideoAssetId) {
    S.assets.filter((x) => x.type === 'video').forEach((x) => x.el.pause());
    lastVideoAssetId = null;
  }

  syncPreviewAudio(t);
  drawCompositeFrame(ctx, S.clips, index, local, canvas.width, canvas.height, $('fit').value, S.safeGuides);
  updatePlayheadUI(t);

  S.raf = requestAnimationFrame(tick);
}

function togglePlay() {
  if (!S.clips.length) return;
  if (S.playing) {
    pause();
    return;
  }
  if (S.playhead >= totalDuration() - 0.02) {
    S.playhead = 0;
  }
  S.started = performance.now();
  S.playing = true;
  $('play').textContent = '❚❚';
  $('play').setAttribute('aria-label', 'Pause');
  syncPreviewAudio(S.playhead);
  tick();
}

function resizeCanvas() {
  const ratioStr = $('ratio').value;
  const [rw, rh] = ratioStr.split(':').map(Number);
  const ar = rw / rh;
  if (ar >= 1) {
    canvas.width = 960;
    canvas.height = Math.round(960 / ar);
  } else {
    canvas.height = 960;
    canvas.width = Math.round(960 * ar);
  }
  $('frameInfo').textContent = ratioStr;
  updateExportSummary();
  renderFrame(S.playhead);
}

// ================= PROJECT SAVE / OPEN =================
function saveProjectJSON() {
  const data = {
    app: 'Cinematic Studio',
    version: 3,
    projectName: S.projectName,
    savedAt: new Date().toISOString(),
    clips: S.clips.map((c) => ({
      ...c,
      assetName: getAsset(c.assetId)?.name || c.assetName || '',
    })),
    settings: {
      ratio: $('ratio').value,
      size: $('size').value,
      fps: $('fps').value,
      quality: $('quality').value,
      fit: $('fit').value,
      container: $('container').value,
    },
  };
  const safeName = (S.projectName || 'cinematic-project').toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${safeName}.json`);
  toast(`Saved "${S.projectName}.json"`);
}

async function openProjectJSON(file) {
  if (!file) return;
  try {
    const raw = await file.text();
    const data = JSON.parse(raw);
    if (!Array.isArray(data.clips)) throw new Error('Invalid project file format.');

    pause();
    if (data.projectName) {
      S.projectName = data.projectName;
      $('projectName').value = data.projectName;
    }
    if (data.settings) {
      if (data.settings.ratio) $('ratio').value = data.settings.ratio;
      if (data.settings.size) $('size').value = data.settings.size;
      if (data.settings.fps) $('fps').value = data.settings.fps;
      if (data.settings.quality) $('quality').value = data.settings.quality;
      if (data.settings.fit) $('fit').value = data.settings.fit;
      if (data.settings.container) $('container').value = data.settings.container;
    }

    const missing = new Set();
    S.clips = data.clips.map((c) => {
      const merged = { ...DEFAULT_CLIP_PROPS, ...c, id: c.id || uid() };
      const existing = S.assets.find(
        (a) => a.id === merged.assetId || (merged.assetName && a.name.toLowerCase() === merged.assetName.toLowerCase())
      );
      if (existing) merged.assetId = existing.id;
      else if (merged.assetName) missing.add(merged.assetName);
      return merged;
    });

    S.pendingMissingAssets = Array.from(missing);
    S.selected = S.clips.length ? 0 : -1;
    S.playhead = 0;

    resizeCanvas();
    updateRelinkBanner();
    commitHistory();
    renderTimeline();
    loadInspector();
    renderFrame(0);
    toast(
      S.pendingMissingAssets.length
        ? `Project opened — re-import ${S.pendingMissingAssets.length} media file(s)`
        : `Opened "${S.projectName}"`
    );
  } catch (err) {
    toast(`Could not open project: ${err.message}`, 'err');
  }
}

function updateRelinkBanner() {
  const banner = $('relinkBanner');
  if (!S.pendingMissingAssets.length) {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  $('relinkText').textContent = `Re-import to relink: ${S.pendingMissingAssets.slice(0, 4).join(', ')}${S.pendingMissingAssets.length > 4 ? '…' : ''}`;
}

// ================= DEMO SCENE LOADER =================
async function loadDemoScene() {
  if (S.clips.length) {
    const ok = await showConfirm({
      title: 'Load demo scene?',
      message: 'This will append 4 procedural cinematic scenes and an ambient soundtrack to your workspace.',
      okLabel: 'Load demo',
    });
    if (!ok) return;
  }

  setStatus('Generating demo…', 'busy');
  try {
    const { scenes, musicFile } = await createDemoProjectAssets();
    S.projectName = 'Golden Light (Demo)';
    $('projectName').value = S.projectName;

    for (const s of scenes) {
      const [asset] = await loadFiles([s.file], { autoAddToTimeline: false });
      if (asset) {
        S.clips.push(createClipFromAsset(asset, s.clipOverrides));
      }
    }
    await setAudioTrack('music', musicFile);

    S.selected = 0;
    const firstClip = S.clips[0];
    const introOffset = firstClip?.transition && firstClip.transition !== 'cut' ? Math.min(clipDuration(firstClip) * 0.45, (firstClip.transitionDuration || 0.9) + 0.25) : 0;
    S.playhead = introOffset;
    const firstAsset = firstClip ? getAsset(firstClip.assetId) : null;
    if (firstAsset?.el && !firstAsset.el.complete) {
      await new Promise((r) => {
        firstAsset.el.addEventListener('load', r, { once: true });
        setTimeout(r, 800);
      });
    }
    commitHistory();
    renderTimeline();
    fitTimelineToView();
    loadInspector();
    renderFrame(S.playhead);
    updatePlayheadUI(S.playhead);
    setStatus('Demo ready');
    toast('Demo scene loaded — press Space to play!');
  } catch (err) {
    setStatus('Demo failed', 'error');
    toast(`Could not create demo: ${err.message}`, 'err');
  }
}

function fitTimelineToView() {
  const dur = Math.max(totalDuration(), 5);
  const avail = Math.max(240, $('timelineScroll').clientWidth - 104);
  const target = clamp(Math.round(avail / dur / 4) * 4, 24, 200);
  $('timelineZoom').value = String(target);
  renderTimeline();
}

// ================= EXPORT MODAL =================
function updateExportSummary() {
  const [w, h] = computeExportDimensions($('size').value, $('ratio').value);
  $('exportDimPreview').textContent = `${w}×${h}`;
  $('exportDurPreview').textContent = fmtTimecode(totalDuration());
  $('exportClipsPreview').textContent = String(S.clips.length);
  const isMp4 = $('container').value === 'mp4';
  $('startExportBtn').textContent = isMp4 ? 'Render MP4' : 'Render WebM';
  $('engineBox').style.opacity = isMp4 ? '1' : '0.55';
}

function openExportModal() {
  if (!S.clips.length) {
    toast('Add at least one clip to the timeline before exporting', 'warn');
    return;
  }
  pause();
  updateExportSummary();
  $('exportModal').hidden = false;
}

function closeExportModal() {
  if (S.rendering) {
    toast('Cancel or wait for the active export to finish', 'warn');
    return;
  }
  $('exportModal').hidden = true;
}

async function handlePreloadFFmpeg() {
  $('loadFFmpeg').disabled = true;
  setStatus('Loading FFmpeg…', 'busy');
  $('progress').hidden = false;
  $('bar').style.width = '15%';
  try {
    await loadFFmpegEngine({
      onStatus: (m) => ($('renderStatus').textContent = m),
      onProgress: (p) => ($('bar').style.width = `${p}%`),
      onLog: (line) => {
        $('logDetails').hidden = false;
        $('log').textContent = (($('log').textContent + '\n' + line).slice(-1400)).trim();
      },
    });
    $('engineTitle').textContent = 'FFmpeg.wasm Ready';
    $('loadFFmpeg').textContent = 'Loaded ✓';
    setStatus('FFmpeg ready');
    toast('MP4 rendering engine loaded');
  } catch (err) {
    $('renderStatus').textContent = `FFmpeg failed: ${err.message}. You can still export WebM.`;
    $('loadFFmpeg').disabled = false;
    setStatus('FFmpeg unavailable', 'error');
    toast('FFmpeg failed to load — WebM export is still available', 'err');
  } finally {
    $('progress').hidden = true;
    $('bar').style.width = '0%';
  }
}

async function handleStartExport() {
  if (S.rendering || !S.clips.length) return;
  let cancelled = false;
  S.rendering = true;
  S.cancelExport = () => {
    cancelled = true;
  };

  $('startExportBtn').disabled = true;
  $('exportStillBtn').disabled = true;
  $('cancelExportBtn').hidden = false;
  $('progress').hidden = false;
  $('bar').style.width = '0%';
  $('log').textContent = '';
  setStatus('Rendering…', 'busy');

  try {
    const res = await runExportPipeline({
      container: $('container').value,
      size: $('size').value,
      ratio: $('ratio').value,
      fps: Number($('fps').value),
      qualityMbps: Number($('quality').value),
      fit: $('fit').value,
      filenameBase: S.projectName,
      onProgress: (p) => ($('bar').style.width = `${p}%`),
      onStatus: (msg) => ($('renderStatus').textContent = msg),
      onLog: (line) => {
        $('logDetails').hidden = false;
        $('log').textContent = (($('log').textContent + '\n' + line).slice(-1400)).trim();
      },
      shouldCancel: () => cancelled,
    });
    setStatus('Export complete');
    toast(`${res.format} exported (${res.width}×${res.height})`);
  } catch (err) {
    if (cancelled) {
      $('renderStatus').textContent = 'Export cancelled.';
      setStatus('Export cancelled');
      toast('Export cancelled', 'warn');
    } else {
      console.error(err);
      $('renderStatus').textContent = `Export failed: ${err.message}`;
      setStatus('Export error', 'error');
      toast(`Export failed: ${err.message}`, 'err', 5000);
    }
  } finally {
    S.rendering = false;
    S.cancelExport = null;
    $('startExportBtn').disabled = false;
    $('exportStillBtn').disabled = false;
    $('cancelExportBtn').hidden = true;
    $('progress').hidden = true;
  }
}

// ================= EVENT BINDINGS =================
function bindEvents() {
  // Project name
  $('projectName').addEventListener('change', (e) => {
    S.projectName = e.target.value.trim() || 'Untitled Film';
    e.target.value = S.projectName;
    commitHistory();
  });

  // Undo / Redo
  $('undoBtn').onclick = () => {
    if (!applyHistoryStep(-1)) return;
    $('projectName').value = S.projectName;
    updateHistoryButtons();
    renderTimeline();
    loadInspector();
    seekTo(Math.min(S.playhead, totalDuration()));
  };
  $('redoBtn').onclick = () => {
    if (!applyHistoryStep(1)) return;
    $('projectName').value = S.projectName;
    updateHistoryButtons();
    renderTimeline();
    loadInspector();
    seekTo(Math.min(S.playhead, totalDuration()));
  };

  // Topbar actions
  $('newBtn').onclick = async () => {
    const ok = await showConfirm({
      title: 'Start a new project?',
      message: 'This clears all clips, media assets, and audio tracks from the current session.',
      okLabel: 'Clear project',
    });
    if (!ok) return;
    pause();
    S.clips = [];
    S.selected = -1;
    S.playhead = 0;
    S.pendingMissingAssets = [];
    S.assets.forEach((a) => URL.revokeObjectURL(a.url));
    S.assets = [];
    S.projectName = 'Untitled Film';
    $('projectName').value = S.projectName;
    clearAudioTrack('voice', true);
    clearAudioTrack('music', true);
    updateAudioUI();
    updateRelinkBanner();
    renderAssets();
    renderTimeline();
    loadInspector();
    renderFrame(0);
    commitHistory();
    setStatus('Local session');
    toast('Started a fresh project');
  };

  $('openBtn').onclick = () => $('projectFile').click();
  $('projectFile').onchange = (e) => {
    openProjectJSON(e.target.files[0]);
    e.target.value = '';
  };
  $('saveBtn').onclick = saveProjectJSON;
  $('exportBtn').onclick = openExportModal;
  $('shortcutsBtn').onclick = () => ($('helpModal').hidden = false);
  $('closeHelpModal').onclick = () => ($('helpModal').hidden = true);
  $('relinkDismiss').onclick = () => {
    S.pendingMissingAssets = [];
    updateRelinkBanner();
  };

  // Media import & dropzone
  const triggerFiles = () => $('files').click();
  $('browse').onclick = (e) => {
    e.stopPropagation();
    triggerFiles();
  };
  $('emptyBrowse').onclick = triggerFiles;
  $('drop').onclick = triggerFiles;
  $('demoBtn').onclick = (e) => {
    e.stopPropagation();
    loadDemoScene();
  };
  $('emptyDemo').onclick = loadDemoScene;

  $('files').onchange = (e) => {
    loadFiles(e.target.files, { autoAddToTimeline: S.clips.length === 0 });
    e.target.value = '';
  };

  $('drop').addEventListener('dragover', (e) => {
    e.preventDefault();
    $('drop').classList.add('over');
  });
  $('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
  $('drop').addEventListener('drop', (e) => {
    e.preventDefault();
    $('drop').classList.remove('over');
    loadFiles(e.dataTransfer.files);
  });

  // Audio controls
  $('voiceBtn').onclick = () => $('voiceFile').click();
  $('musicBtn').onclick = () => $('musicFile').click();
  $('voiceFile').onchange = (e) => {
    setAudioTrack('voice', e.target.files[0]);
    e.target.value = '';
  };
  $('musicFile').onchange = (e) => {
    setAudioTrack('music', e.target.files[0]);
    e.target.value = '';
  };

  $('voiceMute').onclick = () => {
    if (!S.voice) return;
    S.voice.muted = !S.voice.muted;
    updateAudioUI();
    renderAudioLanes();
  };
  $('musicMute').onclick = () => {
    if (!S.music) return;
    S.music.muted = !S.music.muted;
    updateAudioUI();
    renderAudioLanes();
  };
  $('voiceClear').onclick = () => clearAudioTrack('voice');
  $('musicClear').onclick = () => clearAudioTrack('music');

  $('voiceVol').oninput = (e) => {
    const v = Number(e.target.value);
    $('voiceVolVal').textContent = `${Math.round(v * 100)}%`;
    if (S.voice) S.voice.volume = v;
  };
  $('voiceOffset').oninput = (e) => {
    const v = Number(e.target.value);
    $('voiceOffsetVal').textContent = `${v.toFixed(1)}s`;
    if (S.voice) {
      S.voice.offset = v;
      renderAudioLanes();
    }
  };
  $('musicVol').oninput = (e) => {
    const v = Number(e.target.value);
    $('musicVolVal').textContent = `${Math.round(v * 100)}%`;
    if (S.music) S.music.volume = v;
  };
  $('musicLoop').onchange = (e) => {
    if (S.music) {
      S.music.loop = e.target.checked;
      S.music.el.loop = e.target.checked;
      renderAudioLanes();
    }
  };
  $('musicFade').onchange = (e) => {
    if (S.music) S.music.fadeOut = e.target.checked;
  };
  $('musicDuck').onchange = (e) => {
    if (S.music) S.music.duck = e.target.checked;
  };

  // Monitor controls
  $('ratio').onchange = resizeCanvas;
  $('guidesBtn').onclick = () => {
    S.safeGuides = !S.safeGuides;
    $('guidesBtn').setAttribute('aria-pressed', String(S.safeGuides));
    renderFrame(S.playhead);
  };
  $('snapFrameBtn').onclick = () => {
    if (exportSnapshotPNG({ size: $('size').value, ratio: $('ratio').value, fit: $('fit').value, filenameBase: S.projectName })) {
      toast('Saved PNG frame snapshot');
    } else {
      toast('Add a clip before capturing a frame', 'warn');
    }
  };
  $('fullscreenBtn').onclick = () => {
    const stage = $('monitorStage');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else stage.requestFullscreen?.().catch(() => {});
  };

  // Transport
  $('play').onclick = togglePlay;
  $('startBtn').onclick = () => {
    pause();
    seekTo(0);
  };
  $('endBtn').onclick = () => {
    pause();
    seekTo(totalDuration());
  };
  $('back').onclick = () => {
    pause();
    const cur = findClipAt(S.playhead).index;
    seekTo(clipStartOf(Math.max(0, cur - 1)));
  };
  $('forward').onclick = () => {
    pause();
    const cur = findClipAt(S.playhead).index;
    seekTo(clipStartOf(Math.min(S.clips.length - 1, cur + 1)));
  };

  // Timeline toolbar
  $('addClip').onclick = () => {
    const latest = [...S.assets].reverse().find((a) => a.type !== 'audio');
    if (latest) addClipFromAssetId(latest.id);
    else triggerFiles();
  };
  $('split').onclick = splitAtPlayhead;
  $('duplicateBtn').onclick = duplicateSelectedClip;
  $('remove').onclick = deleteSelectedClip;
  $('snapToggle').onchange = (e) => (S.snapEnabled = e.target.checked);

  $('timelineZoom').oninput = () => renderTimeline();
  $('zoomIn').onclick = () => {
    $('timelineZoom').value = String(Math.min(200, timelineScale() + 16));
    renderTimeline();
  };
  $('zoomOut').onclick = () => {
    $('timelineZoom').value = String(Math.max(24, timelineScale() - 16));
    renderTimeline();
  };
  $('fitTimeline').onclick = fitTimelineToView;

  // Timeline wheel zoom with Ctrl/Cmd
  $('timelineScroll').addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const next = clamp(timelineScale() + (e.deltaY < 0 ? 12 : -12), 24, 200);
        $('timelineZoom').value = String(next);
        renderTimeline();
      }
    },
    { passive: false }
  );

  // Ruler & playhead scrubbing
  const beginScrub = (ev) => {
    ev.preventDefault();
    pause();
    isScrubbing = true;
    const tip = $('scrubTooltip');
    tip.hidden = false;

    const update = (clientX) => {
      const rect = $('timelineContent').getBoundingClientRect();
      const x = clientX - rect.left - 68;
      let t = clamp(x / timelineScale(), 0, totalDuration());
      const snapped = snapTime(t, getSnapTargets(), 8 / timelineScale());
      t = snapped;
      seekTo(t);
      tip.textContent = fmtTimecode(t);
      tip.style.left = `${68 + t * timelineScale()}px`;
    };

    update(ev.clientX);
    const onMove = (mv) => update(mv.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      tip.hidden = true;
      isScrubbing = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };
  $('timeRuler').addEventListener('pointerdown', beginScrub);
  $('playheadHead').addEventListener('pointerdown', beginScrub);

  // Inspector tabs
  document.querySelectorAll('.insp-tab').forEach((tab) => {
    tab.onclick = () => {
      const key = tab.dataset.tab;
      S.activeTab = key;
      document.querySelectorAll('.insp-tab').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-pane').forEach((p) => {
        p.hidden = p.dataset.pane !== key;
        p.classList.toggle('active', p.dataset.pane === key);
      });
    };
  });

  // Inspector live inputs
  $('clipName').addEventListener('input', (e) =>
    updateClipProp((c) => (c.name = e.target.value), { rerenderTimeline: true })
  );
  $('clipName').addEventListener('change', () => commitHistory());

  $('trimIn').addEventListener('change', (e) =>
    updateClipProp(
      (c) => {
        c.in = clamp(Number(e.target.value) || 0, 0, c.out - 0.2);
        loadInspectorValuesOnly();
      },
      { rerenderTimeline: true, saveHistory: true }
    )
  );
  $('trimOut').addEventListener('change', (e) =>
    updateClipProp(
      (c) => {
        const a = getAsset(c.assetId);
        const max = a?.type === 'video' && Number.isFinite(a.duration) ? a.duration : Infinity;
        c.out = clamp(Number(e.target.value) || c.in + 1, c.in + 0.2, max);
        loadInspectorValuesOnly();
      },
      { rerenderTimeline: true, saveHistory: true }
    )
  );

  $('clipSpeed').addEventListener('change', (e) =>
    updateClipProp(
      (c) => {
        c.speed = clamp(Number(e.target.value) || 1, 0.25, 4);
        loadInspectorValuesOnly();
      },
      { rerenderTimeline: true, saveHistory: true }
    )
  );
  $('volume').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('clipVolVal').textContent = `${Math.round(v * 100)}%`;
    updateClipProp((c) => (c.volume = v));
  });
  $('volume').addEventListener('change', () => commitHistory());

  $('motionTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-motion]');
    if (!btn) return;
    S.motion = btn.dataset.motion;
    document.querySelectorAll('#motionTabs [data-motion]').forEach((b) => b.classList.toggle('active', b === btn));
    updateClipProp((c) => (c.motion = S.motion), { rerenderTimeline: true, saveHistory: true });
  });

  $('transition').addEventListener('change', (e) => {
    const val = e.target.value;
    $('transDurRow').style.opacity = val !== 'cut' ? '1' : '0.45';
    updateClipProp((c) => (c.transition = val), { rerenderTimeline: true, saveHistory: true });
  });
  $('transitionDuration').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('transDurVal').textContent = `${v.toFixed(1)}s`;
    updateClipProp((c) => (c.transitionDuration = v));
  });
  $('transitionDuration').addEventListener('change', () => commitHistory());

  $('leftBtn').onclick = () => moveSelectedClip(-1);
  $('rightBtn').onclick = () => moveSelectedClip(1);

  // Look & Color controls
  $('lookGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-look]');
    if (!btn) return;
    document.querySelectorAll('#lookGrid [data-look]').forEach((b) => b.classList.toggle('active', b === btn));
    updateClipProp((c) => (c.look = btn.dataset.look), { saveHistory: true });
  });
  $('resetLookBtn').onclick = () => {
    updateClipProp(
      (c) => {
        c.look = 'none';
        c.brightness = 100;
        c.contrast = 100;
        c.saturation = 100;
        c.vignette = 0;
        c.grain = 0;
        c.letterbox = false;
      },
      { saveHistory: true }
    );
    loadInspector();
  };

  for (const [id, key, suffix] of [
    ['brightness', 'brightness', ''],
    ['contrast', 'contrast', ''],
    ['saturation', 'saturation', ''],
    ['vignette', 'vignette', '%'],
    ['grain', 'grain', '%'],
  ]) {
    $(id).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $(`${id}Val`).textContent = `${v}${suffix}`;
      updateClipProp((c) => (c[key] = v));
    });
    $(id).addEventListener('change', () => commitHistory());
  }

  $('letterbox').addEventListener('change', (e) =>
    updateClipProp((c) => (c.letterbox = e.target.checked), { saveHistory: true })
  );

  $('applyLookAll').onclick = () => {
    const src = getClip();
    if (!src) return;
    for (const c of S.clips) {
      c.look = src.look;
      c.brightness = src.brightness;
      c.contrast = src.contrast;
      c.saturation = src.saturation;
      c.vignette = src.vignette;
      c.grain = src.grain;
      c.letterbox = src.letterbox;
    }
    commitHistory();
    renderFrame(S.playhead);
    toast('Applied color look to all clips');
  };

  // Text / Caption controls
  $('caption').addEventListener('input', (e) => updateClipProp((c) => (c.caption = e.target.value)));
  $('caption').addEventListener('change', () => commitHistory());
  $('textStyle').addEventListener('change', (e) =>
    updateClipProp((c) => (c.textStyle = e.target.value), { saveHistory: true })
  );
  $('textPos').addEventListener('change', (e) =>
    updateClipProp((c) => (c.textPos = e.target.value), { saveHistory: true })
  );
  $('textColor').addEventListener('input', (e) => updateClipProp((c) => (c.textColor = e.target.value)));
  document.querySelectorAll('.swatch').forEach((sw) => {
    sw.onclick = () => {
      const col = sw.dataset.color;
      $('textColor').value = col;
      updateClipProp((c) => (c.textColor = col), { saveHistory: true });
    };
  });
  $('textSize').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('textSizeVal').textContent = String(v);
    updateClipProp((c) => (c.textSize = v));
  });
  $('textSize').addEventListener('change', () => commitHistory());

  // Export modal bindings
  $('closeExportModal').onclick = closeExportModal;
  $('exportModal').addEventListener('click', (e) => {
    if (e.target === $('exportModal')) closeExportModal();
  });
  $('helpModal').addEventListener('click', (e) => {
    if (e.target === $('helpModal')) $('helpModal').hidden = true;
  });

  ['size', 'container', 'fps', 'quality', 'fit'].forEach((id) => {
    $(id).addEventListener('change', () => {
      updateExportSummary();
      if (id === 'fit') renderFrame(S.playhead);
    });
  });

  $('loadFFmpeg').onclick = handlePreloadFFmpeg;
  $('startExportBtn').onclick = handleStartExport;
  $('cancelExportBtn').onclick = () => S.cancelExport?.();
  $('exportStillBtn').onclick = () => {
    if (exportSnapshotPNG({ size: $('size').value, ratio: $('ratio').value, fit: $('fit').value, filenameBase: S.projectName })) {
      toast('Saved PNG frame snapshot');
    }
  };

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (e.target?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

    if (e.key === 'Escape') {
      if (!$('exportModal').hidden && !S.rendering) closeExportModal();
      if (!$('helpModal').hidden) $('helpModal').hidden = true;
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      if (typing) return;
      e.preventDefault();
      if (e.shiftKey) $('redoBtn').click();
      else $('undoBtn').click();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      if (typing) return;
      e.preventDefault();
      $('redoBtn').click();
      return;
    }
    if (typing) return;

    if (e.key === ' ') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      pause();
      seekTo(S.playhead - (e.shiftKey ? 2 : 0.5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      pause();
      seekTo(S.playhead + (e.shiftKey ? 2 : 0.5));
    } else if (e.key === 'Home') {
      e.preventDefault();
      pause();
      seekTo(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      pause();
      seekTo(totalDuration());
    } else if (e.key.toLowerCase() === 's') {
      splitAtPlayhead();
    } else if (e.key.toLowerCase() === 'd') {
      duplicateSelectedClip();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      deleteSelectedClip();
    } else if (e.key === '?') {
      $('helpModal').hidden = !$('helpModal').hidden;
    }
  });

  window.addEventListener('resize', () => {
    renderTimeline();
  });

  // APK download modal (hidden inside native Android app)
  const apkBtn = $('apkBtn');
  const apkModal = $('apkModal');
  if (apkBtn && apkModal) {
    if (window.Capacitor?.isNativePlatform?.()) {
      apkBtn.hidden = true;
    } else {
      apkBtn.onclick = () => (apkModal.hidden = false);
      $('closeApkModal').onclick = () => (apkModal.hidden = true);
      apkModal.addEventListener('click', (e) => {
        if (e.target === apkModal) apkModal.hidden = true;
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') apkModal.hidden = true;
      });
    }
  }
}

// ================= BOOTSTRAP =================
populatePresets();
bindEvents();
resizeCanvas();
renderAssets();
renderTimeline();
loadInspector();
updateAudioUI();
commitHistory();
renderFrame(0);
