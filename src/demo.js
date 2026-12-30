// Generates lush procedural cinematic sample scenes + optional ambient soundtrack in-browser
// So users can explore the full studio workflow immediately without hunting for local files.

function renderSceneToBlob(drawFn, w = 1280, h = 720) {
  return new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    drawFn(g, w, h);
    c.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92);
  });
}

function addAtmosphericGlow(g, x, y, r, inner, outer) {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
}

function drawGoldenHorizon(g, w, h) {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#101521');
  sky.addColorStop(0.38, '#2f2c3f');
  sky.addColorStop(0.64, '#a65d3f');
  sky.addColorStop(0.8, '#e6a04e');
  sky.addColorStop(1, '#120e0b');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  addAtmosphericGlow(g, w * 0.56, h * 0.67, w * 0.34, 'rgba(255,214,140,0.9)', 'rgba(230,130,60,0)');

  // Layered distant ridges
  const layers = [
    { y: 0.66, amp: 48, freq: 0.004, phase: 0.4, color: '#2b1f27' },
    { y: 0.74, amp: 56, freq: 0.0055, phase: 2.1, color: '#1b141a' },
    { y: 0.83, amp: 40, freq: 0.007, phase: 4.0, color: '#0d0b0d' },
  ];
  layers.forEach((L) => {
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) {
      const ridge =
        Math.sin(x * L.freq + L.phase) * L.amp +
        Math.sin(x * L.freq * 2.4 + L.phase * 1.7) * (L.amp * 0.35);
      g.lineTo(x, h * L.y + ridge);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fillStyle = L.color;
    g.fill();
  });

  // Subtle sun disc
  g.beginPath();
  g.arc(w * 0.56, h * 0.67, 46, 0, Math.PI * 2);
  g.fillStyle = 'rgba(255, 240, 200, 0.92)';
  g.fill();

  // Birds silhouettes
  g.strokeStyle = '#181014';
  g.lineWidth = 2.2;
  [[0.41, 0.51, 14], [0.44, 0.49, 10], [0.47, 0.53, 8], [0.7, 0.48, 12]].forEach(([bx, by, s]) => {
    const x = w * bx, y = h * by;
    g.beginPath();
    g.moveTo(x - s, y);
    g.quadraticCurveTo(x - s * 0.4, y - s * 0.45, x, y);
    g.quadraticCurveTo(x + s * 0.4, y - s * 0.45, x + s, y);
    g.stroke();
  });
}

function drawWarmLanternVillage(g, w, h) {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#070b14');
  sky.addColorStop(0.55, '#121a2a');
  sky.addColorStop(0.85, '#1f232c');
  sky.addColorStop(1, '#090a0c');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  // Stars
  for (let i = 0; i < 120; i++) {
    const sx = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const sy = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(sx) * w;
    const py = Math.abs(sy) * h * 0.55;
    g.fillStyle = `rgba(255,248,230,${0.25 + (i % 5) * 0.14})`;
    g.fillRect(px, py, i % 9 === 0 ? 2.2 : 1.3, i % 9 === 0 ? 2.2 : 1.3);
  }

  // Crescent moon
  g.save();
  g.fillStyle = '#f5e6c4';
  g.beginPath();
  g.arc(w * 0.22, h * 0.22, 34, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0c1220';
  g.beginPath();
  g.arc(w * 0.22 + 12, h * 0.22 - 8, 30, 0, Math.PI * 2);
  g.fill();
  g.restore();

  // Warm lantern glow pool on ground
  addAtmosphericGlow(g, w * 0.52, h * 0.78, w * 0.32, 'rgba(244,168,72,0.55)', 'rgba(244,168,72,0)');
  addAtmosphericGlow(g, w * 0.74, h * 0.72, w * 0.2, 'rgba(235,140,60,0.32)', 'rgba(235,140,60,0)');

  // Hills
  g.fillStyle = '#0d1016';
  g.beginPath();
  g.moveTo(0, h);
  g.quadraticCurveTo(w * 0.28, h * 0.56, w * 0.56, h * 0.69);
  g.quadraticCurveTo(w * 0.82, h * 0.58, w, h * 0.66);
  g.lineTo(w, h);
  g.closePath();
  g.fill();

  // Distant palm / banyan silhouettes
  g.fillStyle = '#08090c';
  g.beginPath();
  g.moveTo(w * 0.14, h * 0.76);
  g.quadraticCurveTo(w * 0.18, h * 0.5, w * 0.23, h * 0.44);
  g.quadraticCurveTo(w * 0.19, h * 0.56, w * 0.18, h * 0.78);
  g.fill();

  // Small hut silhouettes with warm glowing doorways
  const drawHut = (cx, cy, s) => {
    g.fillStyle = '#0d0b0a';
    g.fillRect(cx - s * 0.7, cy, s * 1.4, s * 0.75);
    g.beginPath();
    g.moveTo(cx - s * 0.95, cy + 4);
    g.lineTo(cx, cy - s * 0.62);
    g.lineTo(cx + s * 0.95, cy + 4);
    g.closePath();
    g.fill();
    // Glowing doorway
    g.fillStyle = '#f9c26b';
    g.fillRect(cx - s * 0.16, cy + s * 0.25, s * 0.32, s * 0.5);
  };
  drawHut(w * 0.48, h * 0.71, 64);
  drawHut(w * 0.73, h * 0.68, 46);

  // Foreground warm lamp (deepam)
  const lx = w * 0.56, ly = h * 0.8;
  addAtmosphericGlow(g, lx, ly - 14, 150, 'rgba(255,200,96,0.9)', 'rgba(255,140,40,0)');
  g.fillStyle = '#4f2c14';
  g.beginPath();
  g.ellipse(lx, ly + 8, 30, 12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#fff5c8';
  g.beginPath();
  g.ellipse(lx, ly - 10, 7, 17, 0, 0, Math.PI * 2);
  g.fill();

  // Ground reflection
  g.fillStyle = '#07080a';
  g.fillRect(0, h * 0.84, w, h * 0.16);
  const refl = g.createLinearGradient(0, h * 0.84, 0, h);
  refl.addColorStop(0, 'rgba(245,176,78,0.22)');
  refl.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = refl;
  g.fillRect(w * 0.32, h * 0.84, w * 0.48, h * 0.16);
}

function drawMistyDawn(g, w, h) {
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#102027');
  sky.addColorStop(0.45, '#2b4f57');
  sky.addColorStop(0.72, '#86a69e');
  sky.addColorStop(1, '#121d20');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  addAtmosphericGlow(g, w * 0.35, h * 0.56, w * 0.48, 'rgba(220,240,232,0.45)', 'rgba(43,79,87,0)');

  // Misty peaks
  const peaks = [
    { y: 0.56, color: '#27444c', amp: 80, seed: 1.2 },
    { y: 0.67, color: '#1b3137', amp: 60, seed: 3.1 },
    { y: 0.78, color: '#101d21', amp: 46, seed: 5.0 },
  ];
  peaks.forEach((p, idx) => {
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 14) {
      const y = h * p.y - Math.abs(Math.sin(x * 0.0032 + p.seed)) * p.amp - Math.sin(x * 0.011 + p.seed) * 18;
      g.lineTo(x, y);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fillStyle = p.color;
    g.fill();

    // Mist veil between ranges
    const mist = g.createLinearGradient(0, h * (p.y - 0.04), 0, h * (p.y + 0.14));
    mist.addColorStop(0, `rgba(198,220,214,${0.26 - idx * 0.06})`);
    mist.addColorStop(1, 'rgba(198,220,214,0)');
    g.fillStyle = mist;
    g.fillRect(0, h * (p.y - 0.04), w, h * 0.18);
  });

  // Subtle sunbeams
  g.save();
  g.globalAlpha = 0.09;
  g.fillStyle = '#e8f4ed';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    const bx = w * (0.18 + i * 0.14);
    g.moveTo(bx, 0);
    g.lineTo(bx + 70, 0);
    g.lineTo(bx + 290, h);
    g.lineTo(bx + 150, h);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function drawRainyNocturne(g, w, h) {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0a0d12');
  bg.addColorStop(0.58, '#161f2c');
  bg.addColorStop(1, '#080a0d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);

  // Anamorphic bokeh city lights
  const lights = [
    [0.14, 0.42, 46, 'rgba(235,152,62,0.5)'],
    [0.24, 0.52, 28, 'rgba(84,186,176,0.4)'],
    [0.39, 0.46, 54, 'rgba(240,180,90,0.45)'],
    [0.54, 0.54, 38, 'rgba(232,96,92,0.45)'],
    [0.68, 0.44, 62, 'rgba(245,172,78,0.48)'],
    [0.82, 0.5, 42, 'rgba(90,192,188,0.42)'],
    [0.9, 0.58, 30, 'rgba(240,164,72,0.38)'],
  ];
  lights.forEach(([x, y, r, col]) => {
    addAtmosphericGlow(g, w * x, h * y, r * 2.4, col, 'rgba(0,0,0,0)');
    g.fillStyle = col;
    g.beginPath();
    g.arc(w * x, h * y, r * 0.45, 0, Math.PI * 2);
    g.fill();
  });

  // Wet street horizon & reflections
  g.fillStyle = '#07090c';
  g.fillRect(0, h * 0.64, w, h * 0.36);
  lights.forEach(([x, , r, col]) => {
    const grad = g.createLinearGradient(0, h * 0.64, 0, h);
    grad.addColorStop(0, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(w * x - r * 0.5, h * 0.64, r, h * 0.34);
  });

  // Anamorphic flare streak
  const streak = g.createLinearGradient(w * 0.15, h * 0.44, w * 0.92, h * 0.44);
  streak.addColorStop(0, 'rgba(255,210,140,0)');
  streak.addColorStop(0.5, 'rgba(255,220,160,0.22)');
  streak.addColorStop(1, 'rgba(255,210,140,0)');
  g.fillStyle = streak;
  g.fillRect(0, h * 0.435, w, 4);

  // Subtle rain streaks
  g.strokeStyle = 'rgba(220,235,245,0.16)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 85; i++) {
    const rx = (i * 197) % w;
    const ry = (i * 113) % h;
    g.beginPath();
    g.moveTo(rx, ry);
    g.lineTo(rx - 9, ry + 34);
    g.stroke();
  }
}

// Synthesize a gentle 16-second warm cinematic ambient pad as a WAV Blob
function generateAmbientWav(durationSec = 16, sampleRate = 22050) {
  const numSamples = durationSec * sampleRate;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Warm D-minor/F-major cinema drone chord progression
  const freqs = [146.83, 220.0, 261.63, 329.63];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 2.2) * Math.min(1, (durationSec - t) / 2.4);
    const swell = 0.7 + 0.3 * Math.sin(t * 0.42);
    let sample = 0;
    freqs.forEach((f, idx) => {
      const detune = idx === 2 ? Math.sin(t * 0.25) * 1.1 : 0;
      sample += Math.sin(2 * Math.PI * (f + detune) * t) * (idx === 0 ? 0.28 : 0.16);
    });
    const out = Math.max(-1, Math.min(1, sample * env * swell * 0.45));
    view.setInt16(44 + i * 2, out * 32767, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export async function createDemoProjectAssets() {
  const scenes = [
    {
      name: '01-Golden-Horizon.jpg',
      draw: drawGoldenHorizon,
      clip: {
        name: '01 · Golden Horizon',
        out: 4.5,
        motion: 'zoom-in',
        transition: 'fade',
        transitionDuration: 0.9,
        caption: '',
        look: 'golden-hour',
        temperature: 18,
        glow: 22,
        vignette: 28,
        letterbox: true,
        grain: 12,
        atmFx: 'light-leak',
        atmIntensity: 38,
        keyframes: [
          { id: 'kf-demo-1', t: 0, scale: 1.0, x: 0, y: 0, rotate: 0, opacity: 1, easing: 'ease-in-out' },
          { id: 'kf-demo-2', t: 1, scale: 1.18, x: -3, y: -1, rotate: 0, opacity: 1, easing: 'ease-in-out' },
        ],
      },
    },
    {
      name: '02-Warm-Lantern.jpg',
      draw: drawWarmLanternVillage,
      clip: {
        name: '02 · Warm Lantern',
        out: 4.8,
        motion: 'dolly',
        transition: 'dissolve',
        transitionDuration: 0.9,
        caption: 'A single lamp holds back the quiet night.',
        textPos: 'bottom',
        textSize: 28,
        textStyle: 'subtitle',
        look: 'cinematic-warm',
        temperature: 14,
        glow: 28,
        vignette: 34,
        letterbox: true,
        grain: 16,
        atmFx: 'dust',
        atmIntensity: 55,
      },
    },
    {
      name: '03-Misty-Dawn.jpg',
      draw: drawMistyDawn,
      clip: {
        name: '03 · Misty Dawn',
        out: 4.5,
        motion: 'pan-right',
        transition: 'dissolve',
        transitionDuration: 0.8,
        caption: 'Chapter II — Morning Over the Valley',
        textPos: 'bottom',
        textSize: 26,
        textStyle: 'lower-third',
        look: 'cool-mist',
        temperature: -18,
        fadeMatte: 14,
        vignette: 22,
        letterbox: true,
        grain: 10,
        atmFx: 'bokeh',
        atmIntensity: 40,
      },
    },
    {
      name: '04-Rainy-Nocturne.jpg',
      draw: drawRainyNocturne,
      clip: {
        name: '04 · Rainy Nocturne',
        out: 4.2,
        motion: 'zoom-out',
        transition: 'zoom-fade',
        transitionDuration: 0.8,
        caption: 'CINEMATIC STUDIO PRO',
        textPos: 'center',
        textSize: 44,
        textStyle: 'title',
        look: 'teal-orange',
        glow: 32,
        vignette: 38,
        letterbox: true,
        grain: 18,
        atmFx: 'rain',
        atmIntensity: 62,
      },
    },
  ];

  const files = [];
  for (const s of scenes) {
    const blob = await renderSceneToBlob(s.draw);
    files.push({
      file: new File([blob], s.name, { type: 'image/jpeg' }),
      clipOverrides: s.clip,
    });
  }

  const audioBlob = generateAmbientWav(18);
  const musicFile = new File([audioBlob], 'Ambient-Score.wav', { type: 'audio/wav' });
  return { scenes: files, musicFile };
}
