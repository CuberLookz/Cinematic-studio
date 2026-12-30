import {
  ATM_FX,
  BG_MODES,
  BLEND_MODES,
  CAPTION_STYLES,
  DEFAULT_CLIP_PROPS,
  FILTER_PRESETS,
  LOOKS,
  MOTIONS,
  S,
  TEXT_ANIMS,
  TEXT_FONTS,
  TRANSITIONS,
  applyHistoryStep,
  canRedo,
  canUndo,
  clamp,
  clipDuration,
  clipStartOf,
  computeExportDimensions,
  createClipFromAsset,
  createMarker,
  createOverlayClip,
  createPipClip,
  detectMediaType,
  evaluateKeyframes,
  findClipAt,
  fmtTime,
  fmtTimecode,
  getAsset,
  getClip,
  getOverlay,
  getPip,
  pipDuration,
  pushHistory,
  totalDuration,
  uid,
} from './state.js';
import {
  captureVideoThumbnail,
  computeAudioPeaks,
  drawCompositeFrame,
  drawHistogramScope,
  drawWaveformCanvas,
} from './renderer.js';
import {
  downloadBlob,
  exportSnapshotPNG,
  loadFFmpegEngine,
  runExportPipeline,
} from './exporter.js';
import {
  SLATE_THEMES,
  clearAutosaveDraft,
  detectBeatsFromFile,
  exportSubtitlesSRT,
  generateSlateFile,
  parseSubtitles,
  saveAutosaveDraft,
} from './pro-audio.js';
import { createDemoProjectAssets } from './demo.js';

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d');

let isDraggingClip = false;
let isTrimming = false;
let lastVideoAssetId = null;
let selectedKfIndex = -1;
let autosaveTimer = null;

const SVG_VOL = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6H5l3.5-3v10L5 10H2.5z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/></svg>`;
const SVG_MUTE = `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6H5l3.5-3v10L5 10H2.5z"/><path d="M11 6l3.5 4M14.5 6L11 10"/></svg>`;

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

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    if (S.clips.length || S.overlays.length || S.pipClips.length) {
      saveAutosaveDraft();
    }
  }, 1500);
}

function commitHistory() {
  pushHistory();
  updateHistoryButtons();
  scheduleAutosave();
}

function showConfirm({ title, message, okLabel = 'Confirm' }) {
  return new Promise((resolve) => {
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmOk').textContent = okLabel;
    $('confirmModal').hidden = false;
    const done = (val) => {
      $('confirmModal').hidden = true;
      $('confirmOk').onclick = null;
      $('confirmCancel').onclick = null;
      resolve(val);
    };
    $('confirmOk').onclick = () => done(true);
    $('confirmCancel').onclick = () => done(false);
  });
}

function switchTab(key) {
  S.activeTab = key;
  document.querySelectorAll('.insp-tab').forEach((t) => {
    const active = t.dataset.tab === key;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-pane').forEach((p) => {
    p.hidden = p.dataset.pane !== key;
    p.classList.toggle('active', p.dataset.pane === key);
  });
}

// ================= POPULATE PRESETS =================
function fillSelect(el, items) {
  el.innerHTML = '';
  for (const it of items) {
    const opt = document.createElement('option');
    opt.value = it.id;
    opt.textContent = it.label;
    el.appendChild(opt);
  }
}

function populatePresets() {
  const motionTabs = $('motionTabs');
  motionTabs.innerHTML = '';
  for (const m of MOTIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-btn';
    b.dataset.motion = m.id;
    b.textContent = m.label;
    motionTabs.appendChild(b);
  }

  const lookGrid = $('lookGrid');
  lookGrid.innerHTML = '';
  for (const l of LOOKS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-btn';
    b.dataset.look = l.id;
    b.textContent = l.label;
    lookGrid.appendChild(b);
  }

  const atmGrid = $('atmFxGrid');
  atmGrid.innerHTML = '';
  for (const fx of ATM_FX) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-btn';
    b.dataset.atm = fx.id;
    b.textContent = fx.label;
    atmGrid.appendChild(b);
  }

  const filterGrid = $('filterPresetGrid');
  if (filterGrid) {
    filterGrid.innerHTML = '';
    for (const fp of FILTER_PRESETS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'preset-btn filter-chip';
      b.dataset.filter = fp.id;
      const dot = document.createElement('span');
      dot.className = 'filter-dot';
      dot.style.background = fp.swatch;
      const lbl = document.createElement('span');
      lbl.textContent = fp.label;
      b.append(dot, lbl);
      filterGrid.appendChild(b);
    }
  }

  const bgTabs = $('bgModeTabs');
  if (bgTabs) {
    bgTabs.innerHTML = '';
    for (const bm of BG_MODES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn';
      b.dataset.bgmode = bm.id;
      b.textContent = bm.label;
      bgTabs.appendChild(b);
    }
  }

  fillSelect($('transition'), TRANSITIONS);
  fillSelect($('textStyle'), CAPTION_STYLES);
  fillSelect($('ovStyle'), CAPTION_STYLES);
  fillSelect($('ovFont'), TEXT_FONTS);
  fillSelect($('ovAnim'), TEXT_ANIMS);
  fillSelect($('pipBlend'), BLEND_MODES);
  fillSelect($('slateTheme'), SLATE_THEMES);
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
        if (S.clips.some((c) => c.assetId === a.id) || S.pipClips.some((p) => p.assetId === a.id)) {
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
          renderFrame(S.playhead);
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

    for (const c of S.clips) {
      if (!getAsset(c.assetId) && c.assetName && c.assetName.toLowerCase() === file.name.toLowerCase()) {
        c.assetId = a.id;
        relinked++;
      }
    }

    if (autoAddToTimeline && type !== 'audio') {
      S.clips.push(createClipFromAsset(a));
      S.selected = S.clips.length - 1;
      S.selectedType = 'clip';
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
    toast(`Relinked ${relinked} clip${relinked > 1 ? 's' : ''}`);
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
  const used = S.clips.filter((c) => c.assetId === id).length + S.pipClips.filter((p) => p.assetId === id).length;
  if (used > 0) {
    toast(`Remove the ${used} timeline clip(s) using this asset first`, 'warn');
    return;
  }
  if (a.type === 'video' && a.el) a.el.pause();
  URL.revokeObjectURL(a.url);
  S.assets.splice(idx, 1);
  renderAssets();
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
      vBtn.type = 'button'; vBtn.className = 'btn-secondary'; vBtn.textContent = 'V'; vBtn.title = 'Use as Voice-over';
      vBtn.onclick = () => setAudioTrack('voice', a.file);
      const mBtn = document.createElement('button');
      mBtn.type = 'button'; mBtn.className = 'btn-secondary'; mBtn.textContent = 'M'; mBtn.title = 'Use as Music';
      mBtn.onclick = () => setAudioTrack('music', a.file);
      actions.append(vBtn, mBtn);
    } else {
      const pBtn = document.createElement('button');
      pBtn.type = 'button'; pBtn.className = 'btn-secondary'; pBtn.textContent = 'P'; pBtn.title = 'Add as V2 PiP / B-Roll layer';
      pBtn.onclick = () => addPipFromAssetId(a.id);
      const addBtn = document.createElement('button');
      addBtn.type = 'button'; addBtn.className = 'btn-secondary'; addBtn.textContent = '＋'; addBtn.title = 'Add to V1 track';
      addBtn.onclick = () => addClipFromAssetId(a.id);
      actions.append(pBtn, addBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.type = 'button'; delBtn.className = 'icon-btn'; delBtn.textContent = '×'; delBtn.title = 'Remove';
    delBtn.onclick = () => removeAsset(a.id);
    actions.appendChild(delBtn);

    row.append(thumb, meta, actions);
    list.appendChild(row);
  }
}

// ================= AUDIO TRACKS & EQ =================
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
    eqLow: 0,
    eqMid: 0,
    eqHigh: 0,
    pan: 0,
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

function updateAudioUI() {
  for (const kind of ['voice', 'music']) {
    const tr = S[kind];
    $(`${kind}Name`).textContent = tr ? tr.name : 'Empty';
    $(`${kind}Name`).title = tr ? tr.name : '';
    $(`${kind}Controls`).hidden = !tr;
    $(`${kind}Mute`).disabled = !tr;
    $(`${kind}Clear`).disabled = !tr;
    $(`${kind}Mute`).innerHTML = tr?.muted ? SVG_MUTE : SVG_VOL;
    $(`${kind}Mute`).setAttribute('aria-pressed', String(!!tr?.muted));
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
      wave.getContext('2d').clearRect(0, 0, wave.width, wave.height);
      continue;
    }
    bar.classList.remove('empty');
    bar.classList.toggle('muted', !!tr.muted);
    const leftPx = Math.max(0, (tr.offset || 0) * px);
    const dur = kind === 'music' && tr.loop ? Math.max(tr.duration || 10, totalDuration()) : tr.duration || 10;
    bar.style.left = `${leftPx}px`;
    bar.style.width = `${Math.max(80, dur * px)}px`;
    const durLabel = tr.duration ? ` · ${fmtTime(tr.duration)}` : '';
    label.textContent = `${tr.name}${durLabel}${kind === 'music' && tr.loop ? ' (loop)' : ''}`;
    if (tr.peaks) {
      requestAnimationFrame(() => drawWaveformCanvas(wave, tr.peaks, kind === 'voice' ? '#8ab4f0' : '#4aa89b'));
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
  S.markers.forEach((m) => targets.push(m.time));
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

  if (S.playing) {
    const sc = $('timelineScroll');
    const rel = x - sc.scrollLeft;
    if (rel > sc.clientWidth - 40) sc.scrollLeft = x - 120;
    else if (rel < 68) sc.scrollLeft = Math.max(0, x - 90);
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

  // Render Chapter & Beat Markers
  for (const m of S.markers) {
    const pin = document.createElement('div');
    pin.className = `marker-pin ${m.kind === 'beat' ? 'beat' : ''}`;
    pin.style.left = `${m.time * px}px`;
    pin.title = `${m.label} (${fmtTimecode(m.time)}) — double-click to remove`;
    pin.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      pause();
      seekTo(m.time);
    });
    pin.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      S.markers = S.markers.filter((x) => x.id !== m.id);
      commitHistory();
      renderTimeline();
      toast('Marker removed');
    });
    ruler.appendChild(pin);
  }
}

function renderOverlayLane(width, px) {
  const lane = $('overlayLane');
  lane.style.width = `${width}px`;
  lane.innerHTML = '';
  if (!S.overlays.length) {
    const ph = document.createElement('span');
    ph.className = 'lane-placeholder-sm';
    ph.textContent = 'Timed title overlays & SRT subtitles';
    lane.appendChild(ph);
    return;
  }

  S.overlays.forEach((ov, i) => {
    const bar = document.createElement('div');
    bar.className = 'overlay-clip-bar' + (S.selectedType === 'overlay' && i === S.selectedOverlay ? ' active' : '');
    bar.style.left = `${(ov.start || 0) * px}px`;
    bar.style.width = `${Math.max(32, (ov.duration || 2) * px)}px`;
    bar.textContent = ov.text || 'Untitled';
    bar.title = `${ov.text} (${fmtTimecode(ov.start)} – ${fmtTimecode(ov.start + ov.duration)})`;
    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      pause();
      S.selectedType = 'overlay';
      S.selectedOverlay = i;
      renderTimeline();
      switchTab('text');
      loadInspector();
      seekTo((ov.start || 0) + Math.min(0.4, ov.duration * 0.3), { selectClip: false });
    });
    lane.appendChild(bar);
  });
}

function renderPipLane(width, px) {
  const lane = $('pipLane');
  lane.style.width = `${width}px`;
  lane.innerHTML = '';
  if (!S.pipClips.length) {
    const ph = document.createElement('span');
    ph.className = 'lane-placeholder-sm';
    ph.textContent = 'B-Roll / Picture-in-Picture / Blend layers';
    lane.appendChild(ph);
    return;
  }

  S.pipClips.forEach((p, i) => {
    const bar = document.createElement('div');
    bar.className = 'pip-clip-bar' + (S.selectedType === 'pip' && i === S.selectedPip ? ' active' : '');
    bar.style.left = `${(p.start || 0) * px}px`;
    bar.style.width = `${Math.max(36, pipDuration(p) * px)}px`;
    bar.textContent = `PiP · ${p.name}`;
    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      pause();
      S.selectedType = 'pip';
      S.selectedPip = i;
      renderTimeline();
      switchTab('fx');
      loadInspector();
      seekTo((p.start || 0) + Math.min(0.3, pipDuration(p) * 0.3), { selectClip: false });
    });
    lane.appendChild(bar);
  });
}

function updateClipSelectionClasses() {
  document.querySelectorAll('#videoLane .clip').forEach((el) => {
    el.classList.toggle('active', S.selectedType !== 'overlay' && S.selectedType !== 'pip' && Number(el.dataset.index) === S.selected);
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
  renderOverlayLane(width, px);
  renderPipLane(width, px);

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
    card.className = 'clip' + (S.selectedType !== 'overlay' && S.selectedType !== 'pip' && i === S.selected ? ' active' : '');
    card.style.left = `${offset * px}px`;
    card.style.width = `${Math.max(28, dur * px)}px`;
    card.dataset.index = String(i);
    card.draggable = true;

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
    if (c.keyframes && c.keyframes.length) {
      const kfChip = document.createElement('span');
      kfChip.className = 'clip-chip';
      kfChip.textContent = `${c.keyframes.length} KF`;
      badges.appendChild(kfChip);
    } else if (c.motion && c.motion !== 'none') {
      const moMeta = MOTIONS.find((m) => m.id === c.motion);
      if (moMeta) {
        const mChip = document.createElement('span');
        mChip.className = 'clip-chip';
        mChip.textContent = moMeta.short;
        badges.appendChild(mChip);
      }
    }
    if (c.atmFx && c.atmFx !== 'none') {
      const fxChip = document.createElement('span');
      fxChip.className = 'clip-chip trans';
      fxChip.textContent = c.atmFx.toUpperCase();
      badges.appendChild(fxChip);
    }

    body.append(nameRow, badges);
    card.append(bg, shade, body);

    // Amber diamond keyframe markers along bottom of clip
    if (Array.isArray(c.keyframes)) {
      c.keyframes.forEach((kf) => {
        const d = document.createElement('div');
        d.className = 'kf-diamond';
        d.style.left = `${clamp(kf.t * 100, 3, 97)}%`;
        d.title = `Keyframe @ ${(kf.t * 100).toFixed(0)}%`;
        card.appendChild(d);
      });
    }

    card.addEventListener('dragstart', (e) => {
      if (isTrimming) return e.preventDefault();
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
      card.classList.add('drop-before');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drop-before'));
    card.addEventListener('drop', (e) => {
      e.preventDefault();
      card.classList.remove('drop-before');
      const from = Number(e.dataTransfer.getData('text/plain'));
      if (Number.isInteger(from) && from !== i && S.clips[from]) {
        const [moved] = S.clips.splice(from, 1);
        const insertIdx = from < i ? i - 1 : i;
        S.clips.splice(insertIdx, 0, moved);
        S.selected = insertIdx;
        S.selectedType = 'clip';
        commitHistory();
        renderTimeline();
        loadInspector();
        seekTo(clipStartOf(insertIdx));
      }
    });

    card.addEventListener('click', (e) => {
      if (isDraggingClip || isTrimming || e.target.classList.contains('trim-handle')) return;
      pause();
      S.selectedType = 'clip';
      S.selected = i;
      selectedKfIndex = -1;
      updateClipSelectionClasses();
      loadInspector();
      const s = clipStartOf(i);
      const d = clipDuration(c);
      const postTrans = c.transition && c.transition !== 'cut' ? Math.min(d * 0.45, (c.transitionDuration || 0.6) + 0.15) : 0;
      if (S.playhead < s + postTrans || S.playhead > s + d) S.playhead = s + postTrans;
      renderFrame(S.playhead);
      updatePlayheadUI(S.playhead);
    });

    const makeHandle = (edge) => {
      const h = document.createElement('div');
      h.className = `trim-handle ${edge}`;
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
          const deltaSource = ((mv.clientX - x0) / px) * speed;
          if (edge === 'left') {
            c.in = clamp(in0 + deltaSource, 0, out0 - 0.2);
            const nd = clipDuration(c);
            card.style.width = `${Math.max(28, nd * px)}px`;
            durEl.textContent = `${nd.toFixed(1)}s`;
            tip.textContent = `IN ${fmtTimecode(c.in)}`;
            tip.style.left = `${68 + clipStart0 * px}px`;
            renderFrame(clipStart0 + 0.01);
          } else {
            c.out = clamp(out0 + deltaSource, in0 + 0.2, maxOut);
            const nd = clipDuration(c);
            card.style.width = `${Math.max(28, nd * px)}px`;
            durEl.textContent = `${nd.toFixed(1)}s`;
            tip.textContent = `DUR ${nd.toFixed(1)}s`;
            tip.style.left = `${68 + (clipStart0 + nd) * px}px`;
            renderFrame(clipStart0 + Math.max(0, nd - 0.05));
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
          S.selectedType = 'clip';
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

// ================= CLIP, PIP, OVERLAY & MARKER OPS =================
function addClipFromAssetId(id) {
  const a = getAsset(id);
  if (!a || a.type === 'audio') return;
  S.clips.push(createClipFromAsset(a));
  S.selected = S.clips.length - 1;
  S.selectedType = 'clip';
  commitHistory();
  renderTimeline();
  loadInspector();
  seekTo(clipStartOf(S.selected));
  toast(`Added "${a.name}" to V1`);
}

function addPipFromAssetId(id) {
  const a = getAsset(id);
  if (!a || a.type === 'audio') return;
  const p = createPipClip(a);
  S.pipClips.push(p);
  S.selectedPip = S.pipClips.length - 1;
  S.selectedType = 'pip';
  commitHistory();
  renderTimeline();
  switchTab('fx');
  loadInspector();
  renderFrame(S.playhead);
  toast(`Added "${a.name}" to V2 PiP`);
}

function addNewOverlay(overrides = {}) {
  const ov = createOverlayClip(overrides);
  S.overlays.push(ov);
  S.selectedOverlay = S.overlays.length - 1;
  S.selectedType = 'overlay';
  commitHistory();
  renderTimeline();
  switchTab('text');
  loadInspector();
  renderFrame(S.playhead);
  toast('Added timed title overlay');
}

function dropMarkerAtPlayhead() {
  const label = `Marker ${S.markers.filter((m) => m.kind !== 'beat').length + 1}`;
  S.markers.push(createMarker(S.playhead, label, 'chapter'));
  commitHistory();
  renderTimeline();
  toast(`Dropped marker at ${fmtTimecode(S.playhead)}`);
}

function jumpMarker(dir) {
  if (!S.markers.length) return;
  const sorted = [...S.markers].sort((a, b) => a.time - b.time);
  const t = S.playhead;
  const target =
    dir > 0
      ? sorted.find((m) => m.time > t + 0.08) || sorted[0]
      : [...sorted].reverse().find((m) => m.time < t - 0.08) || sorted[sorted.length - 1];
  pause();
  seekTo(target.time);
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
      const second = { ...c, id: uid(), in: cutSource, transition: 'cut', keyframes: [] };
      c.out = cutSource;
      S.clips.splice(i + 1, 0, second);
      S.selected = i + 1;
      S.selectedType = 'clip';
      commitHistory();
      renderTimeline();
      loadInspector();
      renderFrame(t);
      toast('Clip split at playhead');
      return;
    }
    acc += d;
  }
  toast('Move the playhead inside a V1 clip to split it', 'warn');
}

function duplicateSelectedClip() {
  const c = getClip();
  if (!c) return;
  pause();
  const copy = { ...c, id: uid(), name: `${c.name} copy`, keyframes: (c.keyframes || []).map((k) => ({ ...k, id: uid() })) };
  S.clips.splice(S.selected + 1, 0, copy);
  S.selected++;
  S.selectedType = 'clip';
  commitHistory();
  renderTimeline();
  loadInspector();
  seekTo(clipStartOf(S.selected));
  toast('Clip duplicated');
}

function deleteSelected() {
  if (S.selectedType === 'overlay' && S.selectedOverlay >= 0) {
    S.overlays.splice(S.selectedOverlay, 1);
    S.selectedOverlay = clamp(S.selectedOverlay, 0, S.overlays.length - 1);
    if (!S.overlays.length) S.selectedType = S.clips.length ? 'clip' : null;
    commitHistory();
    renderTimeline();
    loadInspector();
    renderFrame(S.playhead);
    toast('Deleted text overlay');
    return;
  }
  if (S.selectedType === 'pip' && S.selectedPip >= 0) {
    S.pipClips.splice(S.selectedPip, 1);
    S.selectedPip = clamp(S.selectedPip, 0, S.pipClips.length - 1);
    if (!S.pipClips.length) S.selectedType = S.clips.length ? 'clip' : null;
    commitHistory();
    renderTimeline();
    loadInspector();
    renderFrame(S.playhead);
    toast('Removed V2 PiP layer');
    return;
  }
  if (S.selected < 0 || !S.clips.length) return;
  pause();
  const removed = S.clips.splice(S.selected, 1)[0];
  S.selected = S.clips.length ? clamp(S.selected, 0, S.clips.length - 1) : -1;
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

// ================= KEYFRAME UI =================
function addKeyframeAtPlayhead() {
  const c = getClip();
  if (!c) {
    toast('Select a V1 clip first to add keyframes', 'warn');
    return;
  }
  if (!Array.isArray(c.keyframes)) c.keyframes = [];
  const start = clipStartOf(S.selected);
  const dur = clipDuration(c);
  const tNorm = clamp((S.playhead - start) / dur, 0, 1);
  const cur = evaluateKeyframes(c, S.playhead - start) || { scale: 1, x: 0, y: 0, rotate: 0, opacity: 1 };
  const kf = {
    id: uid(),
    t: Math.round(tNorm * 100) / 100,
    scale: Math.round((cur.scale ?? 1) * 100) / 100,
    x: Math.round(cur.x ?? 0),
    y: Math.round(cur.y ?? 0),
    rotate: Math.round(cur.rotate ?? 0),
    opacity: Math.round((cur.opacity ?? 1) * 100) / 100,
    easing: 'ease-in-out',
  };
  c.keyframes.push(kf);
  c.keyframes.sort((a, b) => a.t - b.t);
  selectedKfIndex = c.keyframes.indexOf(kf);
  commitHistory();
  renderTimeline();
  renderKeyframesList();
  renderFrame(S.playhead);
  toast(`Added keyframe at ${(kf.t * 100).toFixed(0)}%`);
}

function renderKeyframesList() {
  const c = getClip();
  const list = $('kfList');
  const ed = $('kfEditor');
  list.innerHTML = '';
  const kfs = c?.keyframes || [];

  if (!kfs.length) {
    ed.hidden = true;
    const note = document.createElement('p');
    note.className = 'tiny';
    note.textContent = 'No keyframes yet. Move playhead and press ＋ Add KF (or K).';
    list.appendChild(note);
    return;
  }

  if (selectedKfIndex < 0 || selectedKfIndex >= kfs.length) selectedKfIndex = 0;

  kfs.forEach((kf, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kf-item' + (i === selectedKfIndex ? ' active' : '');
    btn.innerHTML = `<span>◆ ${(kf.t * 100).toFixed(0)}%</span><span>${(kf.scale ?? 1).toFixed(2)}× · ${kf.x ?? 0},${kf.y ?? 0}</span>`;
    btn.onclick = () => {
      selectedKfIndex = i;
      const start = clipStartOf(S.selected);
      seekTo(start + kf.t * clipDuration(c), { selectClip: false });
      renderKeyframesList();
    };
    list.appendChild(btn);
  });

  const sel = kfs[selectedKfIndex];
  ed.hidden = !sel;
  if (sel) {
    $('kfScale').value = String(sel.scale ?? 1);
    $('kfScaleVal').textContent = `${(sel.scale ?? 1).toFixed(2)}×`;
    $('kfX').value = String(sel.x ?? 0);
    $('kfXVal').textContent = `${sel.x ?? 0}%`;
    $('kfY').value = String(sel.y ?? 0);
    $('kfYVal').textContent = `${sel.y ?? 0}%`;
    $('kfRot').value = String(sel.rotate ?? 0);
    $('kfRotVal').textContent = `${sel.rotate ?? 0}°`;
    $('kfOp').value = String(sel.opacity ?? 1);
    $('kfOpVal').textContent = `${Math.round((sel.opacity ?? 1) * 100)}%`;
    $('kfEase').value = sel.easing || 'ease-in-out';
  }
}

// ================= INSPECTOR =================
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
  const ov = getOverlay();
  const pip = getPip();
  const hasAny = !!c || !!ov || !!pip;
  $('inspectorEmpty').hidden = hasAny;
  $('inspectorFields').hidden = !hasAny;

  if (c) {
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

    document.querySelectorAll('#motionTabs [data-motion]').forEach((b) => b.classList.toggle('active', b.dataset.motion === (c.motion || 'none')));
    document.querySelectorAll('#lookGrid [data-look]').forEach((b) => b.classList.toggle('active', b.dataset.look === (c.look || 'none')));
    document.querySelectorAll('#atmFxGrid [data-atm]').forEach((b) => b.classList.toggle('active', b.dataset.atm === (c.atmFx || 'none')));
    document.querySelectorAll('#filterPresetGrid [data-filter]').forEach((b) => b.classList.toggle('active', b.dataset.filter === (c.presetFilter || 'original')));
    document.querySelectorAll('#bgModeTabs [data-bgmode]').forEach((b) => b.classList.toggle('active', b.dataset.bgmode === (c.bgMode || 'none')));

    const setSld = (id, val, suffix = '') => {
      $(id).value = String(val);
      $(`${id}Val`).textContent = `${val}${suffix}`;
    };
    setSld('brightness', c.brightness ?? 100);
    setSld('contrast', c.contrast ?? 100);
    setSld('saturation', c.saturation ?? 100);
    setSld('temperature', c.temperature ?? 0);
    setSld('tint', c.tint ?? 0);
    setSld('fadeMatte', c.fadeMatte ?? 0);
    setSld('glow', c.glow ?? 0, '%');
    setSld('vignette', c.vignette ?? 0, '%');
    setSld('grain', c.grain ?? 0, '%');
    setSld('blur', c.blur ?? 0, 'px');
    setSld('atmIntensity', c.atmIntensity ?? 48, '%');
    setSld('bgBlur', c.bgBlur ?? 24, 'px');
    setSld('fgScale', c.fgScale ?? 84, '%');
    const activeBg = c.bgMode || 'none';
    $('bgBlurControls').hidden = activeBg === 'none';
    $('fgScaleRow').hidden = activeBg !== 'blur-bg';
    $('letterbox').checked = !!c.letterbox;

    $('caption').value = c.caption || '';
    $('textStyle').value = c.textStyle || 'subtitle';
    $('textPos').value = c.textPos || 'bottom';
    $('textColor').value = c.textColor || '#ffffff';
    $('textSize').value = String(c.textSize ?? 38);
    $('textSizeVal').textContent = String(c.textSize ?? 38);

    $('leftBtn').disabled = S.selected <= 0;
    $('rightBtn').disabled = S.selected >= S.clips.length - 1;
    renderKeyframesList();
  }

  // Overlay editor
  $('overlayEditor').hidden = !ov;
  if (ov) {
    $('ovText').value = ov.text || '';
    $('ovStart').value = String(ov.start ?? 0);
    $('ovDur').value = String(ov.duration ?? 3);
    $('ovFont').value = ov.font || 'Inter';
    $('ovAnim').value = ov.anim || 'fade';
    $('ovStyle').value = ov.style || 'subtitle';
    $('ovColor').value = ov.color || '#ffffff';
    $('ovSize').value = String(ov.size ?? 36);
    $('ovSizeVal').textContent = String(ov.size ?? 36);
    $('ovX').value = String(ov.posX ?? 50);
    $('ovXVal').textContent = `${ov.posX ?? 50}%`;
    $('ovY').value = String(ov.posY ?? 82);
    $('ovYVal').textContent = `${ov.posY ?? 82}%`;
    $('ovBgOp').value = String(ov.bgOpacity ?? 0.55);
    $('ovBgOpVal').textContent = `${Math.round((ov.bgOpacity ?? 0.55) * 100)}%`;
    $('ovStroke').checked = !!ov.stroke;
  }

  // PiP editor
  $('pipEditor').hidden = !pip;
  $('pipEmptyNote').hidden = !!pip;
  $('delPipBtn').hidden = !pip;
  if (pip) {
    $('pipStart').value = String(pip.start ?? 0);
    $('pipDur').value = String(Math.round(pipDuration(pip) * 10) / 10);
    $('pipScale').value = String(pip.scale ?? 34);
    $('pipScaleVal').textContent = `${pip.scale ?? 34}%`;
    $('pipX').value = String(pip.x ?? 82);
    $('pipXVal').textContent = `${pip.x ?? 82}%`;
    $('pipY').value = String(pip.y ?? 22);
    $('pipYVal').textContent = `${pip.y ?? 22}%`;
    $('pipOpacity').value = String(pip.opacity ?? 0.96);
    $('pipOpacityVal').textContent = `${Math.round((pip.opacity ?? 0.96) * 100)}%`;
    $('pipRadius').value = String(pip.radius ?? 10);
    $('pipRadiusVal').textContent = `${pip.radius ?? 10}px`;
    $('pipBlend').value = pip.blendMode || 'source-over';
    $('pipBorder').checked = !!pip.border;
  }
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
    if (S.showScopes) drawHistogramScope($('scopeCanvas'), canvas);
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
      try { asset.el.currentTime = target; } catch {}
    }
  }

  drawCompositeFrame(ctx, S.clips, index, local, canvas.width, canvas.height, $('fit').value, S.safeGuides, t, S.compareSplit);
  if (S.showScopes) drawHistogramScope($('scopeCanvas'), canvas);
}

function seekTo(t, { selectClip = true } = {}) {
  const clamped = clamp(t, 0, totalDuration());
  S.playhead = clamped;
  if (S.clips.length && selectClip) {
    const info = findClipAt(clamped);
    if (info.index !== S.selected) {
      S.selected = info.index;
      if (S.selectedType !== 'overlay' && S.selectedType !== 'pip') {
        updateClipSelectionClasses();
        loadInspector();
      }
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
    v.el.volume = clamp(v.muted ? 0 : Math.min(1, v.volume ?? 1), 0, 1);
    v.el.playbackRate = S.playbackRate;
    if (!v.muted && vt >= 0 && vt < (v.duration || Infinity)) {
      voiceActive = true;
      if (Math.abs(v.el.currentTime - vt) > 0.45) {
        try { v.el.currentTime = vt; } catch {}
      }
      if (v.el.paused) v.el.play().catch(() => {});
    } else if (!v.el.paused) v.el.pause();
  }

  if (S.music) {
    const m = S.music;
    const dur = totalDuration();
    let vol = m.muted ? 0 : clamp(m.volume ?? 0.55, 0, 1);
    if (m.duck && voiceActive) vol *= 0.35;
    if (m.fadeOut && dur - t < 2.2) vol *= clamp((dur - t) / 2.2, 0, 1);
    m.el.volume = clamp(vol, 0, 1);
    m.el.loop = !!m.loop;
    m.el.playbackRate = S.playbackRate;
    if (!m.muted) {
      const wanted = m.loop && m.duration > 0 ? t % m.duration : t;
      if (!m.loop && m.duration > 0 && t >= m.duration) {
        if (!m.el.paused) m.el.pause();
      } else {
        if (Math.abs(m.el.currentTime - wanted) > 0.55) {
          try { m.el.currentTime = wanted; } catch {}
        }
        if (m.el.paused) m.el.play().catch(() => {});
      }
    } else if (!m.el.paused) m.el.pause();
  }
}

function pause() {
  if (S.playing) {
    S.playhead = Math.min(totalDuration(), S.playhead + ((performance.now() - S.started) / 1000) * S.playbackRate);
  }
  S.playing = false;
  cancelAnimationFrame(S.raf);
  $('play').textContent = '▶';
  S.assets.filter((a) => a.type === 'video').forEach((a) => {
    a.el.pause(); a.el.muted = true; a.el.playbackRate = 1;
  });
  if (S.voice) S.voice.el.pause();
  if (S.music) S.music.el.pause();
  lastVideoAssetId = null;
}

function tick() {
  if (!S.playing) return;
  const t = S.playhead + ((performance.now() - S.started) / 1000) * S.playbackRate;
  const dur = totalDuration();
  if (t >= dur) {
    if (S.loopPlayback && dur > 0) {
      S.playhead = 0;
      S.started = performance.now();
      syncPreviewAudio(0);
      S.raf = requestAnimationFrame(tick);
      return;
    }
    pause();
    seekTo(dur);
    return;
  }

  const info = findClipAt(t);
  const { index, clip, local } = info;
  if (index !== S.selected && S.selectedType !== 'overlay' && S.selectedType !== 'pip') {
    S.selected = index;
    updateClipSelectionClasses();
    loadInspector();
  }

  const asset = clip ? getAsset(clip.assetId) : null;
  if (asset?.type === 'video' && clip) {
    const speed = clamp((Number(clip.speed) || 1) * S.playbackRate, 0.25, 4);
    const target = clip.in + local * clamp(Number(clip.speed) || 1, 0.25, 4);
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
  drawCompositeFrame(ctx, S.clips, index, local, canvas.width, canvas.height, $('fit').value, S.safeGuides, t, S.compareSplit);
  if (S.showScopes) drawHistogramScope($('scopeCanvas'), canvas);
  updatePlayheadUI(t);
  S.raf = requestAnimationFrame(tick);
}

function togglePlay() {
  if (!S.clips.length) return;
  if (S.playing) return pause();
  if (S.playhead >= totalDuration() - 0.02) S.playhead = 0;
  S.started = performance.now();
  S.playing = true;
  $('play').textContent = '❚❚';
  syncPreviewAudio(S.playhead);
  tick();
}

function resizeCanvas() {
  const [rw, rh] = $('ratio').value.split(':').map(Number);
  const ar = rw / rh;
  if (ar >= 1) {
    canvas.width = 960;
    canvas.height = Math.round(960 / ar);
  } else {
    canvas.height = 960;
    canvas.width = Math.round(960 * ar);
  }
  updateExportSummary();
  renderFrame(S.playhead);
}

// ================= PROJECT SAVE / OPEN =================
function saveProjectJSON() {
  const data = {
    app: 'Cinematic Studio V4 Pro',
    version: 4,
    projectName: S.projectName,
    savedAt: new Date().toISOString(),
    clips: S.clips.map((c) => ({ ...c, assetName: getAsset(c.assetId)?.name || c.assetName || '' })),
    overlays: S.overlays,
    pipClips: S.pipClips.map((p) => ({ ...p, assetName: getAsset(p.assetId)?.name || p.assetName || '' })),
    markers: S.markers,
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
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.clips)) throw new Error('Invalid project file.');
    pause();
    if (data.projectName) {
      S.projectName = data.projectName;
      $('projectName').value = data.projectName;
    }
    if (data.settings) {
      ['ratio', 'size', 'fps', 'quality', 'fit', 'container'].forEach((k) => {
        if (data.settings[k]) $(k).value = data.settings[k];
      });
    }
    const missing = new Set();
    S.clips = data.clips.map((c) => {
      const merged = { ...DEFAULT_CLIP_PROPS, ...c, id: c.id || uid() };
      const existing = S.assets.find((a) => a.id === merged.assetId || (merged.assetName && a.name.toLowerCase() === merged.assetName.toLowerCase()));
      if (existing) merged.assetId = existing.id;
      else if (merged.assetName) missing.add(merged.assetName);
      return merged;
    });
    S.overlays = Array.isArray(data.overlays) ? data.overlays : [];
    S.pipClips = Array.isArray(data.pipClips) ? data.pipClips : [];
    S.markers = Array.isArray(data.markers) ? data.markers : [];
    S.pendingMissingAssets = Array.from(missing);
    S.selected = S.clips.length ? 0 : -1;
    S.selectedType = S.clips.length ? 'clip' : null;
    S.playhead = 0;

    resizeCanvas();
    updateRelinkBanner();
    commitHistory();
    renderTimeline();
    loadInspector();
    renderFrame(0);
    toast(S.pendingMissingAssets.length ? `Opened — re-import ${S.pendingMissingAssets.length} file(s)` : `Opened "${S.projectName}"`);
  } catch (err) {
    toast(`Could not open project: ${err.message}`, 'err');
  }
}

function updateRelinkBanner() {
  $('relinkBanner').hidden = !S.pendingMissingAssets.length;
  if (S.pendingMissingAssets.length) {
    $('relinkText').textContent = `Re-import to relink: ${S.pendingMissingAssets.slice(0, 4).join(', ')}`;
  }
}

// ================= DEMO SCENE (V4 PRO SHOWCASE) =================
async function loadDemoScene() {
  if (S.clips.length) {
    const ok = await showConfirm({
      title: 'Load V4 Pro demo?',
      message: 'This appends 4 graded scenes with atmosphere FX, keyframes, timed title overlay, chapter markers, and an ambient soundtrack.',
      okLabel: 'Load demo',
    });
    if (!ok) return;
  }

  setStatus('Generating demo…', 'busy');
  try {
    const { scenes, musicFile } = await createDemoProjectAssets();
    S.projectName = 'Golden Light (V4 Pro)';
    $('projectName').value = S.projectName;

    for (const s of scenes) {
      const [asset] = await loadFiles([s.file], { autoAddToTimeline: false });
      if (asset) S.clips.push(createClipFromAsset(asset, s.clipOverrides));
    }

    // Add V4 Pro showcase timed animated title overlay
    S.overlays.push(
      createOverlayClip({
        text: 'EVERY STORY BEGINS WITH LIGHT',
        start: 0.9,
        duration: 3.1,
        font: 'Playfair Display',
        size: 38,
        style: 'title',
        anim: 'slide-up',
        posX: 50,
        posY: 46,
        bgOpacity: 0,
        color: '#f9e3b4',
      })
    );

    // Add Chapter Markers
    S.markers.push(
      createMarker(0.9, 'Opening', 'chapter'),
      createMarker(4.5, 'The Lamp', 'chapter'),
      createMarker(9.3, 'Misty Dawn', 'chapter'),
      createMarker(13.8, 'Finale', 'chapter')
    );

    await setAudioTrack('music', musicFile);

    S.selected = 0;
    S.selectedType = 'clip';
    S.playhead = 1.4;
    const firstAsset = S.clips[0] ? getAsset(S.clips[0].assetId) : null;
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
    setStatus('V4 Pro ready');
    toast('V4 Pro demo loaded — try Scopes (▤), A/B (◫), or Space!');
  } catch (err) {
    setStatus('Demo failed', 'error');
    toast(`Demo failed: ${err.message}`, 'err');
  }
}

function fitTimelineToView() {
  const dur = Math.max(totalDuration(), 5);
  const avail = Math.max(240, $('timelineScroll').clientWidth - 104);
  const target = clamp(Math.round(avail / dur / 4) * 4, 24, 200);
  $('timelineZoom').value = String(target);
  renderTimeline();
}

function applyFilterPreset(presetId) {
  const c = getClip();
  const fp = FILTER_PRESETS.find((x) => x.id === presetId);
  if (!c) return toast('Select a V1 clip first', 'warn');
  if (!fp) return;
  Object.assign(c, fp.props, { presetFilter: fp.id });
  commitHistory();
  renderTimeline();
  loadInspector();
  renderFrame(S.playhead);
  toast(`Applied filter: ${fp.label}`);
}

// ================= COMMAND PALETTE =================
function getCommands() {
  return [
    { name: 'Play / Pause', key: 'Space', run: togglePlay },
    { name: 'Load V4 Pro Demo Scene', key: '', run: loadDemoScene },
    { name: 'Toggle RGB / Luma Histogram Scope', key: 'H', run: () => $('scopesBtn').click() },
    { name: 'Toggle A/B Grade Compare Wipe', key: 'B', run: () => $('compareBtn').click() },
    { name: 'Toggle Safe Guides', key: '', run: () => $('guidesBtn').click() },
    { name: 'Add Motion Keyframe at Playhead', key: 'K', run: addKeyframeAtPlayhead },
    { name: 'Drop Chapter Marker', key: 'M', run: dropMarkerAtPlayhead },
    { name: 'Generate Title Slate Card', key: '', run: () => ($('slateModal').hidden = false) },
    { name: 'Add Timed Title Overlay', key: '', run: () => addNewOverlay() },
    { name: 'Import SRT / VTT Subtitles', key: '', run: () => $('srtFile').click() },
    { name: 'Export SRT Subtitles', key: '', run: () => $('exportSrtBtn').click() },
    { name: 'Split Clip at Playhead', key: 'S', run: splitAtPlayhead },
    { name: 'Duplicate Selected Clip', key: 'D', run: duplicateSelectedClip },
    { name: 'Detect Music Beats (Auto Markers)', key: '', run: () => $('detectBeatsBtn').click() },
    { name: 'Save Still PNG Frame', key: '', run: () => $('snapFrameBtn').click() },
    { name: 'Open Export Modal', key: '', run: openExportModal },
    { name: 'Save Project JSON', key: '', run: saveProjectJSON },
    { name: 'Fit Timeline to Window', key: '', run: fitTimelineToView },
    ...FILTER_PRESETS.map((fp) => ({
      name: `Filter Preset: ${fp.label}`,
      key: 'FILTER',
      run: () => applyFilterPreset(fp.id),
    })),
    ...LOOKS.map((l) => ({
      name: `Apply Look: ${l.label}`,
      key: 'LOOK',
      run: () => updateClipProp((c) => (c.look = l.id), { saveHistory: true }),
    })),
    ...ATM_FX.filter((f) => f.id !== 'none').map((f) => ({
      name: `Atmosphere FX: ${f.label}`,
      key: 'FX',
      run: () => updateClipProp((c) => (c.atmFx = f.id), { rerenderTimeline: true, saveHistory: true }),
    })),
  ];
}

function openCmdPalette() {
  $('cmdModal').hidden = false;
  $('cmdInput').value = '';
  renderCmdList('');
  setTimeout(() => $('cmdInput').focus(), 20);
}

function renderCmdList(query) {
  const q = query.trim().toLowerCase();
  const list = $('cmdList');
  list.innerHTML = '';
  const items = getCommands().filter((c) => !q || c.name.toLowerCase().includes(q) || c.key.toLowerCase().includes(q));
  items.slice(0, 14).forEach((cmd) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cmd-item';
    b.innerHTML = `<span>${cmd.name}</span><span class="tiny">${cmd.key}</span>`;
    b.onclick = () => {
      $('cmdModal').hidden = true;
      cmd.run();
    };
    list.appendChild(b);
  });
}

// ================= EXPORT MODAL =================
function updateExportSummary() {
  const [w, h] = computeExportDimensions($('size').value, $('ratio').value);
  $('exportDimPreview').textContent = `${w}×${h}`;
  $('exportDurPreview').textContent = fmtTimecode(totalDuration());
  $('exportClipsPreview').textContent = String(S.clips.length + S.pipClips.length + S.overlays.length);
  const isMp4 = $('container').value === 'mp4';
  $('startExportBtn').textContent = isMp4 ? 'Render MP4' : 'Render WebM';
  $('engineBox').style.opacity = isMp4 ? '1' : '0.55';
}

function openExportModal() {
  if (!S.clips.length) return toast('Add at least one V1 clip before exporting', 'warn');
  pause();
  updateExportSummary();
  $('exportModal').hidden = false;
}

function closeExportModal() {
  if (S.rendering) return toast('Cancel or wait for active export', 'warn');
  $('exportModal').hidden = true;
}

// ================= EVENT BINDINGS =================
function bindEvents() {
  $('projectName').addEventListener('change', (e) => {
    S.projectName = e.target.value.trim() || 'Untitled Film';
    e.target.value = S.projectName;
    commitHistory();
  });

  $('cmdBtn').onclick = openCmdPalette;
  $('cmdInput').addEventListener('input', (e) => renderCmdList(e.target.value));
  $('cmdModal').addEventListener('click', (e) => {
    if (e.target === $('cmdModal')) $('cmdModal').hidden = true;
  });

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

  $('newBtn').onclick = async () => {
    const ok = await showConfirm({ title: 'Start new project?', message: 'Clears timeline clips, overlays, PiP layers, and imported media.', okLabel: 'Clear project' });
    if (!ok) return;
    pause();
    S.clips = []; S.overlays = []; S.pipClips = []; S.markers = [];
    S.selected = -1; S.selectedOverlay = -1; S.selectedPip = -1; S.selectedType = null;
    S.playhead = 0; S.pendingMissingAssets = [];
    S.assets.forEach((a) => URL.revokeObjectURL(a.url));
    S.assets = [];
    S.projectName = 'Untitled Film';
    $('projectName').value = S.projectName;
    clearAudioTrack('voice', true);
    clearAudioTrack('music', true);
    clearAutosaveDraft();
    updateAudioUI(); updateRelinkBanner();
    renderAssets(); renderTimeline(); loadInspector(); renderFrame(0);
    commitHistory();
    toast('Started a fresh project');
  };

  $('openBtn').onclick = () => $('projectFile').click();
  $('projectFile').onchange = (e) => { openProjectJSON(e.target.files[0]); e.target.value = ''; };
  $('saveBtn').onclick = saveProjectJSON;
  $('exportBtn').onclick = openExportModal;
  $('shortcutsBtn').onclick = () => ($('helpModal').hidden = false);
  $('closeHelpModal').onclick = () => ($('helpModal').hidden = true);
  $('relinkDismiss').onclick = () => { S.pendingMissingAssets = []; updateRelinkBanner(); };

  // Slate generator
  $('openSlateBtn').onclick = () => ($('slateModal').hidden = false);
  $('closeSlateModal').onclick = () => ($('slateModal').hidden = true);
  $('cancelSlateBtn').onclick = () => ($('slateModal').hidden = true);
  $('createSlateBtn').onclick = async () => {
    const file = await generateSlateFile({
      title: $('slateMainText').value,
      subtitle: $('slateSubText').value,
      themeId: $('slateTheme').value,
    });
    const dur = clamp(Number($('slateDur').value) || 3.5, 1, 15);
    const [asset] = await loadFiles([file], { autoAddToTimeline: false });
    if (asset) {
      S.clips.push(createClipFromAsset(asset, { name: $('slateMainText').value || 'Title Slate', out: dur, transition: 'fade', transitionDuration: 0.6 }));
      S.selected = S.clips.length - 1;
      S.selectedType = 'clip';
      commitHistory();
      renderTimeline();
      loadInspector();
      seekTo(clipStartOf(S.selected) + 0.7);
    }
    $('slateModal').hidden = true;
    toast('Added title slate card');
  };

  // SRT Import/Export
  const triggerSrt = () => $('srtFile').click();
  $('importSrtBtn').onclick = triggerSrt;
  $('importSrtBtn2').onclick = triggerSrt;
  $('srtFile').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const items = parseSubtitles(await f.text());
    if (!items.length) return toast('No valid SRT/VTT entries found', 'warn');
    S.overlays.push(...items);
    S.selectedOverlay = S.overlays.length - 1;
    S.selectedType = 'overlay';
    commitHistory();
    renderTimeline();
    switchTab('text');
    loadInspector();
    renderFrame(S.playhead);
    toast(`Imported ${items.length} subtitle overlay(s)`);
  };
  $('exportSrtBtn').onclick = () => {
    if (!S.overlays.length) return toast('No timed overlays to export', 'warn');
    downloadBlob(new Blob([exportSubtitlesSRT(S.overlays)], { type: 'text/plain;charset=utf-8' }), `${(S.projectName || 'subtitles').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`);
    toast('Exported SRT subtitles');
  };

  // Media import & dropzone
  const triggerFiles = () => $('files').click();
  $('browse').onclick = (e) => { e.stopPropagation(); triggerFiles(); };
  $('emptyBrowse').onclick = triggerFiles;
  $('drop').onclick = triggerFiles;
  $('demoBtn').onclick = (e) => { e.stopPropagation(); loadDemoScene(); };
  $('emptyDemo').onclick = loadDemoScene;
  $('files').onchange = (e) => { loadFiles(e.target.files, { autoAddToTimeline: S.clips.length === 0 }); e.target.value = ''; };
  $('drop').addEventListener('dragover', (e) => { e.preventDefault(); $('drop').classList.add('over'); });
  $('drop').addEventListener('dragleave', () => $('drop').classList.remove('over'));
  $('drop').addEventListener('drop', (e) => { e.preventDefault(); $('drop').classList.remove('over'); loadFiles(e.dataTransfer.files); });

  // Audio controls + EQ + Beat detection
  $('voiceBtn').onclick = () => $('voiceFile').click();
  $('musicBtn').onclick = () => $('musicFile').click();
  $('voiceFile').onchange = (e) => { setAudioTrack('voice', e.target.files[0]); e.target.value = ''; };
  $('musicFile').onchange = (e) => { setAudioTrack('music', e.target.files[0]); e.target.value = ''; };
  $('voiceMute').onclick = () => { if (S.voice) { S.voice.muted = !S.voice.muted; updateAudioUI(); renderAudioLanes(); } };
  $('musicMute').onclick = () => { if (S.music) { S.music.muted = !S.music.muted; updateAudioUI(); renderAudioLanes(); } };
  $('voiceClear').onclick = () => clearAudioTrack('voice');
  $('musicClear').onclick = () => clearAudioTrack('music');
  $('voiceVol').oninput = (e) => { const v = Number(e.target.value); $('voiceVolVal').textContent = `${Math.round(v * 100)}%`; if (S.voice) S.voice.volume = v; };
  $('voiceOffset').oninput = (e) => { const v = Number(e.target.value); $('voiceOffsetVal').textContent = `${v.toFixed(1)}s`; if (S.voice) { S.voice.offset = v; renderAudioLanes(); } };
  $('musicVol').oninput = (e) => { const v = Number(e.target.value); $('musicVolVal').textContent = `${Math.round(v * 100)}%`; if (S.music) S.music.volume = v; };
  $('musicLoop').onchange = (e) => { if (S.music) { S.music.loop = e.target.checked; S.music.el.loop = e.target.checked; renderAudioLanes(); } };
  $('musicFade').onchange = (e) => { if (S.music) S.music.fadeOut = e.target.checked; };
  $('musicDuck').onchange = (e) => { if (S.music) S.music.duck = e.target.checked; };

  for (const kind of ['voice', 'music']) {
    for (const band of ['Low', 'Mid', 'High']) {
      $(`${kind}Eq${band}`).addEventListener('input', (e) => {
        const v = Number(e.target.value);
        $(`${kind}Eq${band}Val`).textContent = `${v > 0 ? '+' : ''}${v}dB`;
        if (S[kind]) S[kind][`eq${band}`] = v;
      });
    }
    $(`${kind}Pan`).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $(`${kind}PanVal`).textContent = v === 0 ? 'C' : v < 0 ? `L${Math.round(-v * 10)}` : `R${Math.round(v * 10)}`;
      if (S[kind]) S[kind].pan = v;
    });
  }

  $('detectBeatsBtn').onclick = async () => {
    if (!S.music) return toast('Load a music track first', 'warn');
    setStatus('Analyzing beats…', 'busy');
    const beats = await detectBeatsFromFile(S.music.file, 48);
    if (!beats.length) {
      setStatus('No strong beats found');
      return toast('No clear rhythmic peaks detected', 'warn');
    }
    S.markers = S.markers.filter((m) => m.kind !== 'beat');
    const maxT = totalDuration() || S.music.duration || 60;
    beats.filter((t) => t <= maxT).forEach((t, i) => S.markers.push(createMarker(t, `Beat ${i + 1}`, 'beat')));
    commitHistory();
    renderTimeline();
    setStatus(`${S.markers.filter((m) => m.kind === 'beat').length} beats marked`);
    toast(`Detected ${beats.filter((t) => t <= maxT).length} beat markers on timeline`);
  };

  // Monitor controls
  $('ratio').onchange = resizeCanvas;
  $('compareBtn').onclick = () => {
    S.compareSplit = S.compareSplit === null ? 0.5 : null;
    const on = S.compareSplit !== null;
    $('compareBtn').setAttribute('aria-pressed', String(on));
    $('compareSlider').hidden = !on;
    renderFrame(S.playhead);
  };
  $('compareSlider').oninput = (e) => {
    S.compareSplit = Number(e.target.value) / 100;
    renderFrame(S.playhead);
  };
  $('scopesBtn').onclick = () => {
    S.showScopes = !S.showScopes;
    $('scopesBtn').setAttribute('aria-pressed', String(S.showScopes));
    $('scopeOverlay').hidden = !S.showScopes;
    if (S.showScopes) drawHistogramScope($('scopeCanvas'), canvas);
  };
  $('guidesBtn').onclick = () => {
    S.safeGuides = !S.safeGuides;
    $('guidesBtn').setAttribute('aria-pressed', String(S.safeGuides));
    renderFrame(S.playhead);
  };
  $('snapFrameBtn').onclick = () => {
    if (exportSnapshotPNG({ size: $('size').value, ratio: $('ratio').value, fit: $('fit').value, filenameBase: S.projectName })) toast('Saved PNG frame snapshot');
    else toast('Add a clip before capturing a frame', 'warn');
  };
  $('fullscreenBtn').onclick = () => {
    const stage = $('monitorStage');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else stage.requestFullscreen?.().catch(() => {});
  };

  // Transport
  $('play').onclick = togglePlay;
  $('startBtn').onclick = () => { pause(); seekTo(0); };
  $('endBtn').onclick = () => { pause(); seekTo(totalDuration()); };
  $('back').onclick = () => { pause(); seekTo(clipStartOf(Math.max(0, findClipAt(S.playhead).index - 1))); };
  $('forward').onclick = () => { pause(); seekTo(clipStartOf(Math.min(S.clips.length - 1, findClipAt(S.playhead).index + 1))); };
  $('loopBtn').onclick = () => {
    S.loopPlayback = !S.loopPlayback;
    $('loopBtn').setAttribute('aria-pressed', String(S.loopPlayback));
    toast(S.loopPlayback ? 'Loop playback enabled' : 'Loop playback off');
  };
  $('playbackRateSel').onchange = (e) => {
    S.playbackRate = Number(e.target.value) || 1;
    if (S.playing) { S.playhead = S.playhead; S.started = performance.now(); }
  };
  $('markerBtn').onclick = dropMarkerAtPlayhead;

  // Timeline toolbar
  $('addClip').onclick = () => {
    const latest = [...S.assets].reverse().find((a) => a.type !== 'audio');
    if (latest) addClipFromAssetId(latest.id); else triggerFiles();
  };
  $('addPipBtn').onclick = () => {
    const latest = [...S.assets].reverse().find((a) => a.type !== 'audio');
    if (latest) addPipFromAssetId(latest.id); else triggerFiles();
  };
  $('addOverlayQuickBtn').onclick = () => addNewOverlay();
  $('addOverlayBtn').onclick = () => addNewOverlay();
  $('split').onclick = splitAtPlayhead;
  $('duplicateBtn').onclick = duplicateSelectedClip;
  $('remove').onclick = deleteSelected;
  $('snapToggle').onchange = (e) => (S.snapEnabled = e.target.checked);
  $('timelineZoom').oninput = () => renderTimeline();
  $('zoomIn').onclick = () => { $('timelineZoom').value = String(Math.min(200, timelineScale() + 16)); renderTimeline(); };
  $('zoomOut').onclick = () => { $('timelineZoom').value = String(Math.max(24, timelineScale() - 16)); renderTimeline(); };
  $('fitTimeline').onclick = fitTimelineToView;

  // Ruler scrubbing
  const beginScrub = (ev) => {
    ev.preventDefault();
    pause();
    const tip = $('scrubTooltip');
    tip.hidden = false;
    const update = (clientX) => {
      const rect = $('timelineContent').getBoundingClientRect();
      const rawT = clamp((clientX - rect.left - 68) / timelineScale(), 0, totalDuration());
      const t = snapTime(rawT, getSnapTargets(), 8 / timelineScale());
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
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };
  $('timeRuler').addEventListener('pointerdown', beginScrub);
  $('playheadHead').addEventListener('pointerdown', beginScrub);

  // Inspector tabs
  document.querySelectorAll('.insp-tab').forEach((tab) => {
    tab.onclick = () => switchTab(tab.dataset.tab);
  });

  // Clip tab
  $('clipName').addEventListener('input', (e) => updateClipProp((c) => (c.name = e.target.value), { rerenderTimeline: true }));
  $('clipName').addEventListener('change', commitHistory);
  $('trimIn').addEventListener('change', (e) => updateClipProp((c) => { c.in = clamp(Number(e.target.value) || 0, 0, c.out - 0.2); loadInspectorValuesOnly(); }, { rerenderTimeline: true, saveHistory: true }));
  $('trimOut').addEventListener('change', (e) => updateClipProp((c) => { const a = getAsset(c.assetId); const max = a?.type === 'video' && Number.isFinite(a.duration) ? a.duration : Infinity; c.out = clamp(Number(e.target.value) || c.in + 1, c.in + 0.2, max); loadInspectorValuesOnly(); }, { rerenderTimeline: true, saveHistory: true }));
  $('clipSpeed').addEventListener('change', (e) => updateClipProp((c) => { c.speed = clamp(Number(e.target.value) || 1, 0.25, 4); loadInspectorValuesOnly(); }, { rerenderTimeline: true, saveHistory: true }));
  $('volume').addEventListener('input', (e) => { const v = Number(e.target.value); $('clipVolVal').textContent = `${Math.round(v * 100)}%`; updateClipProp((c) => (c.volume = v)); });
  $('volume').addEventListener('change', commitHistory);
  $('transition').addEventListener('change', (e) => { $('transDurRow').style.opacity = e.target.value !== 'cut' ? '1' : '0.45'; updateClipProp((c) => (c.transition = e.target.value), { rerenderTimeline: true, saveHistory: true }); });
  $('transitionDuration').addEventListener('input', (e) => { const v = Number(e.target.value); $('transDurVal').textContent = `${v.toFixed(1)}s`; updateClipProp((c) => (c.transitionDuration = v)); });
  $('transitionDuration').addEventListener('change', commitHistory);
  $('flipHBtn').onclick = () => updateClipProp((c) => (c.flipH = !c.flipH), { saveHistory: true });
  $('flipVBtn').onclick = () => updateClipProp((c) => (c.flipV = !c.flipV), { saveHistory: true });
  $('rotate90Btn').onclick = () => updateClipProp((c) => (c.rotate = ((c.rotate || 0) + 90) % 360), { saveHistory: true });
  $('leftBtn').onclick = () => moveSelectedClip(-1);
  $('rightBtn').onclick = () => moveSelectedClip(1);

  // Motion & Keyframes
  $('motionTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-motion]');
    if (!btn) return;
    S.motion = btn.dataset.motion;
    document.querySelectorAll('#motionTabs [data-motion]').forEach((b) => b.classList.toggle('active', b === btn));
    updateClipProp((c) => { c.motion = S.motion; c.keyframes = []; }, { rerenderTimeline: true, saveHistory: true });
    renderKeyframesList();
  });
  $('addKfBtn').onclick = addKeyframeAtPlayhead;
  $('delKfBtn').onclick = () => {
    const c = getClip();
    if (!c || !c.keyframes || selectedKfIndex < 0) return;
    c.keyframes.splice(selectedKfIndex, 1);
    selectedKfIndex = Math.max(0, selectedKfIndex - 1);
    commitHistory();
    renderTimeline();
    renderKeyframesList();
    renderFrame(S.playhead);
  };
  const bindKf = (id, key, fmt) => {
    $(id).addEventListener('input', (e) => {
      const c = getClip();
      const kf = c?.keyframes?.[selectedKfIndex];
      if (!kf) return;
      const v = Number(e.target.value);
      kf[key] = v;
      $(`${id}Val`).textContent = fmt(v);
      renderFrame(S.playhead);
    });
    $(id).addEventListener('change', () => { commitHistory(); renderKeyframesList(); });
  };
  bindKf('kfScale', 'scale', (v) => `${v.toFixed(2)}×`);
  bindKf('kfX', 'x', (v) => `${v}%`);
  bindKf('kfY', 'y', (v) => `${v}%`);
  bindKf('kfRot', 'rotate', (v) => `${v}°`);
  bindKf('kfOp', 'opacity', (v) => `${Math.round(v * 100)}%`);
  $('kfEase').addEventListener('change', (e) => {
    const kf = getClip()?.keyframes?.[selectedKfIndex];
    if (kf) { kf.easing = e.target.value; commitHistory(); renderFrame(S.playhead); }
  });

  // Color tab
  $('lookGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-look]');
    if (!btn) return;
    document.querySelectorAll('#lookGrid [data-look]').forEach((b) => b.classList.toggle('active', b === btn));
    updateClipProp((c) => (c.look = btn.dataset.look), { saveHistory: true });
  });
  $('resetLookBtn').onclick = () => {
    updateClipProp((c) => {
      Object.assign(c, { look: 'none', brightness: 100, contrast: 100, saturation: 100, temperature: 0, tint: 0, fadeMatte: 0, glow: 0, vignette: 0, grain: 0, blur: 0, letterbox: false });
    }, { saveHistory: true });
    loadInspector();
  };
  for (const [id, key, suffix] of [
    ['brightness', 'brightness', ''], ['contrast', 'contrast', ''], ['saturation', 'saturation', ''],
    ['temperature', 'temperature', ''], ['tint', 'tint', ''], ['fadeMatte', 'fadeMatte', ''],
    ['glow', 'glow', '%'], ['vignette', 'vignette', '%'], ['grain', 'grain', '%'], ['blur', 'blur', 'px'],
  ]) {
    $(id).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $(`${id}Val`).textContent = `${v}${suffix}`;
      updateClipProp((c) => (c[key] = v));
    });
    $(id).addEventListener('change', commitHistory);
  }
  $('letterbox').addEventListener('change', (e) => updateClipProp((c) => (c.letterbox = e.target.checked), { saveHistory: true }));
  $('applyLookAll').onclick = () => {
    const src = getClip();
    if (!src) return;
    for (const c of S.clips) {
      for (const k of ['look', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'fadeMatte', 'glow', 'vignette', 'grain', 'blur', 'letterbox']) {
        c[k] = src[k];
      }
    }
    commitHistory(); renderFrame(S.playhead);
    toast('Applied color grade to all clips');
  };

  // Preset Filters & Background Blur
  const fpGrid = $('filterPresetGrid');
  if (fpGrid) {
    fpGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      applyFilterPreset(btn.dataset.filter);
    });
  }
  const applyFilterAllBtn = $('applyFilterAll');
  if (applyFilterAllBtn) {
    applyFilterAllBtn.onclick = () => {
      const src = getClip();
      if (!src) return;
      for (const c of S.clips) {
        for (const k of ['presetFilter', 'bgMode', 'bgBlur', 'fgScale', 'look', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'fadeMatte', 'glow', 'vignette', 'grain', 'blur', 'atmFx', 'atmIntensity', 'letterbox']) {
          c[k] = src[k];
        }
      }
      commitHistory();
      renderTimeline();
      renderFrame(S.playhead);
      toast('Applied filter & blur settings to all clips');
    };
  }
  const bgTabsEl = $('bgModeTabs');
  if (bgTabsEl) {
    bgTabsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bgmode]');
      if (!btn) return;
      updateClipProp((c) => (c.bgMode = btn.dataset.bgmode), { saveHistory: true });
      loadInspector();
    });
  }
  $('bgBlur').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('bgBlurVal').textContent = `${v}px`;
    updateClipProp((c) => (c.bgBlur = v));
  });
  $('bgBlur').addEventListener('change', commitHistory);
  $('fgScale').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('fgScaleVal').textContent = `${v}%`;
    updateClipProp((c) => (c.fgScale = v));
  });
  $('fgScale').addEventListener('change', commitHistory);

  // FX & V2 PiP tab
  $('atmFxGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-atm]');
    if (!btn) return;
    document.querySelectorAll('#atmFxGrid [data-atm]').forEach((b) => b.classList.toggle('active', b === btn));
    updateClipProp((c) => (c.atmFx = btn.dataset.atm), { rerenderTimeline: true, saveHistory: true });
  });
  $('atmIntensity').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('atmIntensityVal').textContent = `${v}%`;
    updateClipProp((c) => (c.atmIntensity = v));
  });
  $('atmIntensity').addEventListener('change', commitHistory);

  const bindPip = (id, key, fmt) => {
    $(id).addEventListener('input', (e) => {
      const p = getPip();
      if (!p) return;
      const v = Number(e.target.value);
      p[key] = v;
      if (fmt) $(`${id}Val`).textContent = fmt(v);
      renderFrame(S.playhead);
    });
    $(id).addEventListener('change', () => { commitHistory(); renderTimeline(); });
  };
  bindPip('pipScale', 'scale', (v) => `${v}%`);
  bindPip('pipX', 'x', (v) => `${v}%`);
  bindPip('pipY', 'y', (v) => `${v}%`);
  bindPip('pipOpacity', 'opacity', (v) => `${Math.round(v * 100)}%`);
  bindPip('pipRadius', 'radius', (v) => `${v}px`);
  $('pipStart').addEventListener('change', (e) => { const p = getPip(); if (p) { p.start = Math.max(0, Number(e.target.value) || 0); commitHistory(); renderTimeline(); renderFrame(S.playhead); } });
  $('pipDur').addEventListener('change', (e) => { const p = getPip(); if (p) { p.out = p.in + Math.max(0.4, Number(e.target.value) || 3); commitHistory(); renderTimeline(); renderFrame(S.playhead); } });
  $('pipBlend').addEventListener('change', (e) => { const p = getPip(); if (p) { p.blendMode = e.target.value; commitHistory(); renderFrame(S.playhead); } });
  $('pipBorder').addEventListener('change', (e) => { const p = getPip(); if (p) { p.border = e.target.checked; commitHistory(); renderFrame(S.playhead); } });
  $('delPipBtn').onclick = () => { S.selectedType = 'pip'; deleteSelected(); };

  // Text Overlays & Inline Caption
  const bindOv = (id, key, fmt) => {
    $(id).addEventListener('input', (e) => {
      const ov = getOverlay();
      if (!ov) return;
      const v = e.target.type === 'number' || e.target.type === 'range' ? Number(e.target.value) : e.target.value;
      ov[key] = v;
      if (fmt) $(`${id}Val`).textContent = fmt(v);
      renderFrame(S.playhead);
    });
    $(id).addEventListener('change', () => { commitHistory(); renderTimeline(); });
  };
  bindOv('ovText', 'text');
  bindOv('ovStart', 'start');
  bindOv('ovDur', 'duration');
  bindOv('ovFont', 'font');
  bindOv('ovAnim', 'anim');
  bindOv('ovStyle', 'style');
  bindOv('ovColor', 'color');
  bindOv('ovSize', 'size', (v) => String(v));
  bindOv('ovX', 'posX', (v) => `${v}%`);
  bindOv('ovY', 'posY', (v) => `${v}%`);
  bindOv('ovBgOp', 'bgOpacity', (v) => `${Math.round(v * 100)}%`);
  $('ovStroke').addEventListener('change', (e) => { const ov = getOverlay(); if (ov) { ov.stroke = e.target.checked; commitHistory(); renderFrame(S.playhead); } });
  $('delOverlayBtn').onclick = () => { S.selectedType = 'overlay'; deleteSelected(); };

  $('caption').addEventListener('input', (e) => updateClipProp((c) => (c.caption = e.target.value)));
  $('caption').addEventListener('change', commitHistory);
  $('textStyle').addEventListener('change', (e) => updateClipProp((c) => (c.textStyle = e.target.value), { saveHistory: true }));
  $('textPos').addEventListener('change', (e) => updateClipProp((c) => (c.textPos = e.target.value), { saveHistory: true }));
  $('textColor').addEventListener('input', (e) => updateClipProp((c) => (c.textColor = e.target.value)));
  document.querySelectorAll('.swatch').forEach((sw) => {
    sw.onclick = () => { $('textColor').value = sw.dataset.color; updateClipProp((c) => (c.textColor = sw.dataset.color), { saveHistory: true }); };
  });
  $('textSize').addEventListener('input', (e) => { const v = Number(e.target.value); $('textSizeVal').textContent = String(v); updateClipProp((c) => (c.textSize = v)); });
  $('textSize').addEventListener('change', commitHistory);

  // Export modal
  $('closeExportModal').onclick = closeExportModal;
  $('exportModal').addEventListener('click', (e) => { if (e.target === $('exportModal')) closeExportModal(); });
  $('helpModal').addEventListener('click', (e) => { if (e.target === $('helpModal')) $('helpModal').hidden = true; });
  ['size', 'container', 'fps', 'quality', 'fit'].forEach((id) => $(id).addEventListener('change', () => { updateExportSummary(); if (id === 'fit') renderFrame(S.playhead); }));

  $('loadFFmpeg').onclick = async () => {
    $('loadFFmpeg').disabled = true;
    $('progress').hidden = false;
    setStatus('Loading FFmpeg…', 'busy');
    try {
      await loadFFmpegEngine({
        onStatus: (m) => ($('renderStatus').textContent = m),
        onProgress: (p) => ($('bar').style.width = `${p}%`),
        onLog: (line) => { $('logDetails').hidden = false; $('log').textContent = (($('log').textContent + '\n' + line).slice(-1400)).trim(); },
      });
      $('engineTitle').textContent = 'FFmpeg.wasm Ready';
      $('loadFFmpeg').textContent = 'Loaded ✓';
      setStatus('FFmpeg ready');
    } catch (err) {
      $('renderStatus').textContent = `FFmpeg failed: ${err.message}`;
      $('loadFFmpeg').disabled = false;
      setStatus('FFmpeg unavailable', 'error');
    } finally {
      $('progress').hidden = true;
    }
  };

  $('startExportBtn').onclick = async () => {
    if (S.rendering || !S.clips.length) return;
    let cancelled = false;
    S.rendering = true;
    S.cancelExport = () => { cancelled = true; };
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
        onStatus: (m) => ($('renderStatus').textContent = m),
        onLog: (line) => { $('logDetails').hidden = false; $('log').textContent = (($('log').textContent + '\n' + line).slice(-1400)).trim(); },
        shouldCancel: () => cancelled,
      });
      setStatus('Export complete');
      toast(`${res.format} exported (${res.width}×${res.height})`);
    } catch (err) {
      if (cancelled) { $('renderStatus').textContent = 'Export cancelled.'; toast('Export cancelled', 'warn'); }
      else { console.error(err); $('renderStatus').textContent = `Export failed: ${err.message}`; toast(`Export failed: ${err.message}`, 'err', 5000); }
    } finally {
      S.rendering = false; S.cancelExport = null;
      $('startExportBtn').disabled = false; $('exportStillBtn').disabled = false;
      $('cancelExportBtn').hidden = true; $('progress').hidden = true;
    }
  };
  $('cancelExportBtn').onclick = () => S.cancelExport?.();
  $('exportStillBtn').onclick = () => {
    if (exportSnapshotPNG({ size: $('size').value, ratio: $('ratio').value, fit: $('fit').value, filenameBase: S.projectName })) toast('Saved PNG still');
  };

  // Global keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCmdPalette();
      return;
    }
    if (e.key === 'Escape') {
      $('cmdModal').hidden = true;
      $('slateModal').hidden = true;
      $('helpModal').hidden = true;
      if ($('apkModal')) $('apkModal').hidden = true;
      if (!$('exportModal').hidden && !S.rendering) closeExportModal();
      return;
    }
    const tag = (e.target?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) $('redoBtn').click(); else $('undoBtn').click();
      return;
    }
    if (typing) return;

    const k = e.key.toLowerCase();
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); seekTo(S.playhead - (e.shiftKey ? 2 : 0.5)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); pause(); seekTo(S.playhead + (e.shiftKey ? 2 : 0.5)); }
    else if (e.key === 'Home') { e.preventDefault(); pause(); seekTo(0); }
    else if (e.key === 'End') { e.preventDefault(); pause(); seekTo(totalDuration()); }
    else if (k === 's') splitAtPlayhead();
    else if (k === 'd') duplicateSelectedClip();
    else if (k === 'k') addKeyframeAtPlayhead();
    else if (k === 'm') dropMarkerAtPlayhead();
    else if (e.key === '[') jumpMarker(-1);
    else if (e.key === ']') jumpMarker(1);
    else if (k === 'b') $('compareBtn').click();
    else if (k === 'h') $('scopesBtn').click();
    else if (k === 'l') $('loopBtn').click();
    else if (e.key === 'Delete' || e.key === 'Backspace') deleteSelected();
    else if (e.key === '?') $('helpModal').hidden = !$('helpModal').hidden;
  });

  window.addEventListener('resize', () => renderTimeline());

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

// Capacitor-safe offline PWA service worker registration on web only
if (
  'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.protocol === 'http:') &&
  !window.Capacitor?.isNativePlatform?.()
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
