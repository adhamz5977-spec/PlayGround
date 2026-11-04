/* ============================================================
   NEON VECTOR
   A compact side-scrolling neon shooter.
   ============================================================ */
(() => {
  'use strict';

  // ----------------------------------------------------------
  // Constants & helpers
  // ----------------------------------------------------------
  const VW = 1280;
  const VH = 720;
  const TAU = Math.PI * 2;
  const HS_KEY = 'neon-vector.highscore.v1';
  const MUTE_KEY = 'neon-vector.muted.v1';

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (min, max) => min + Math.random() * (max - min);
  const choose = (arr) => arr[(Math.random() * arr.length) | 0];
  const pad = (n, len = 7) => String(Math.max(0, Math.round(n))).padStart(len, '0');

  function loadHighScore() {
    try {
      const value = Number(localStorage.getItem(HS_KEY));
      return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    } catch {
      return 0;
    }
  }

  function saveHighScore(value) {
    try { localStorage.setItem(HS_KEY, String(Math.floor(value))); } catch { /* storage unavailable */ }
  }

  function loadMuted() {
    try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
  }

  function saveMuted(value) {
    try { localStorage.setItem(MUTE_KEY, value ? '1' : '0'); } catch { /* storage unavailable */ }
  }

  function mulberry32(seed) {
    return function random() {
      let a = seed |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ----------------------------------------------------------
  // DOM
  // ----------------------------------------------------------
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d', { alpha: false });

  const ui = {
    body: document.body,
    score: document.getElementById('scoreValue'),
    hi: document.getElementById('hiValue'),
    threat: document.getElementById('threatValue'),
    threatBar: document.getElementById('threatBar'),
    combo: document.getElementById('comboValue'),
    powerPips: document.getElementById('powerPips'),
    shieldPips: document.getElementById('shieldPips'),
    lives: document.getElementById('livesIcons'),
    titleHigh: document.getElementById('titleHigh'),
    startScreen: document.getElementById('startScreen'),
    pauseScreen: document.getElementById('pauseScreen'),
    gameOverScreen: document.getElementById('gameOverScreen'),
    newBest: document.getElementById('newBest'),
    finalScore: document.getElementById('finalScore'),
    finalHigh: document.getElementById('finalHigh'),
    finalKills: document.getElementById('finalKills'),
    finalPower: document.getElementById('finalPower'),
    finalTime: document.getElementById('finalTime'),
    finalThreat: document.getElementById('finalThreat'),
    announce: document.getElementById('announce'),
    announceTitle: document.getElementById('announceTitle'),
    announceSub: document.getElementById('announceSub'),
    pauseBtn: document.getElementById('pauseBtn'),
    muteBtn: document.getElementById('muteBtn'),
    fsBtn: document.getElementById('fsBtn'),
    startBtn: document.getElementById('startBtn'),
    retryBtn: document.getElementById('retryBtn'),
    resumeBtn: document.getElementById('resumeBtn'),
    quitBtn: document.getElementById('quitBtn'),
    joystick: document.getElementById('joystick'),
    joystickStick: document.getElementById('joystickStick'),
    fireBtn: document.getElementById('fireBtn'),
    touchControls: document.getElementById('touchControls'),
  };

  // ----------------------------------------------------------
  // Game state
  // ----------------------------------------------------------
  const game = {
    mode: 'title', // title | playing | paused | dying | gameover
    score: 0,
    highScore: loadHighScore(),
    lives: 3,
    maxLives: 3,
    power: 1,
    maxPowerReached: 1,
    shield: 0,
    threat: 1,
    kills: 0,
    time: 0,
    spawnTimer: 0,
    killsSincePower: 0,
    comboCount: 0,
    comboTimer: 0,
    multiplier: 1,
    shake: 0,
    flash: 0,
    flashColor: '255, 59, 107',
    overTimer: 0,
    newBest: false,
  };

  const player = {
    x: 176,
    y: VH / 2,
    r: 13,
    speed: 448,
    cooldown: 0,
    invuln: 0,
    tilt: 0,
    alive: true,
    engineTick: 0,
  };

  const keys = new Set();
  const touch = { active: false, dx: 0, dy: 0, fire: false, pointerId: null };

  const enemies = [];
  const bullets = [];
  const enemyBullets = [];
  const powerups = [];
  const particles = [];
  const floaters = [];
  const rings = [];
  const stars = [];
  const speedLines = [];

  let canvasW = 1280;
  let canvasH = 720;
  let dpr = 1;
  let ambientTime = 0;
  let bgScroll = 0;
  let lastFrame = performance.now();
  let hudCache = {};
  let announceTimeout = 0;
  let audio = null;
  let master = null;
  let noiseBuffer = null;
  let muted = loadMuted();

  // ----------------------------------------------------------
  // Enemy catalogue
  // ----------------------------------------------------------
  const ENEMY_DEFS = {
    scout: {
      hp: 2, r: 15, speed: 205, score: 100, color: '#ff4fd1', color2: '#ffd0f4', drop: 0.17,
    },
    weaver: {
      hp: 3, r: 18, speed: 165, score: 160, color: '#a96bff', color2: '#e3d4ff', drop: 0.2,
    },
    lancer: {
      hp: 4, r: 19, speed: 260, score: 230, color: '#ff9a3d', color2: '#ffe1b8', drop: 0.23,
    },
    bulwark: {
      hp: 11, r: 34, speed: 86, score: 440, color: '#ff3b6b', color2: '#ffc3d3', drop: 1,
    },
  };

  const THREAT_SUBS = [
    'HOSTILES ESCALATING',
    'SIGNAL JAMMED // STAY SHARP',
    'BLOCKADE DENSITY RISING',
    'WARNING: HEAVY CONTACTS',
    'GRID INTEGRITY COMPROMISED',
    'OVERWHELMING FORCE DETECTED',
  ];

  // ----------------------------------------------------------
  // Canvas sizing
  // ----------------------------------------------------------
  function resizeCanvas() {
    const rect = stage.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvasW = Math.max(2, Math.round(rect.width * dpr));
    canvasH = Math.max(2, Math.round(rect.height * dpr));
    if (canvas.width !== canvasW || canvas.height !== canvasH) {
      canvas.width = canvasW;
      canvas.height = canvasH;
    }
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(resizeCanvas).observe(stage);
  } else {
    window.addEventListener('resize', resizeCanvas);
  }
  resizeCanvas();

  // ----------------------------------------------------------
  // Audio (synthesised, no external assets)
  // ----------------------------------------------------------
  function initAudio() {
    if (audio) {
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      audio = new AudioCtx();
      master = audio.createGain();
      master.gain.value = muted ? 0 : 0.16;
      master.connect(audio.destination);

      const length = Math.floor(audio.sampleRate * 0.6);
      noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      audio = null;
    }
  }

  function tone(freq, endFreq, duration, type = 'square', volume = 0.2, delay = 0) {
    if (!audio || muted) return;
    const t0 = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function noise(duration, volume, filterFreq, endFreq, delay = 0) {
    if (!audio || muted || !noiseBuffer) return;
    const t0 = audio.currentTime + delay;
    const src = audio.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + duration);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  const sfx = {
    shoot() {
      tone(880, 320, 0.075, 'square', 0.1);
      tone(1560, 900, 0.04, 'sawtooth', 0.04);
    },
    enemyShoot() {
      tone(290, 180, 0.08, 'sawtooth', 0.025);
    },
    hit() {
      tone(240, 80, 0.09, 'square', 0.07);
    },
    explode() {
      noise(0.32, 0.35, 1800, 90);
      tone(120, 42, 0.3, 'sine', 0.22);
    },
    bigExplode() {
      noise(0.55, 0.48, 2400, 60);
      tone(96, 30, 0.5, 'sine', 0.3);
    },
    pickup() {
      tone(620, 940, 0.08, 'triangle', 0.22);
      tone(940, 1320, 0.1, 'triangle', 0.18, 0.07);
    },
    shield() {
      tone(420, 760, 0.1, 'sine', 0.24);
      tone(760, 1140, 0.16, 'triangle', 0.2, 0.09);
      tone(1140, 1520, 0.18, 'sine', 0.15, 0.19);
    },
    hurt() {
      noise(0.28, 0.4, 900, 80);
      tone(180, 55, 0.32, 'sawtooth', 0.3);
    },
    powerUp() {
      [520, 660, 820, 1040].forEach((f, i) => tone(f, f * 1.05, 0.1, 'square', 0.13, i * 0.055));
    },
    threat() {
      tone(180, 180, 0.16, 'square', 0.12);
      tone(240, 240, 0.16, 'square', 0.1, 0.17);
      tone(320, 320, 0.22, 'square', 0.08, 0.34);
    },
    start() {
      [330, 440, 554, 660].forEach((f, i) => tone(f, f, 0.22, 'triangle', 0.12, i * 0.07));
    },
    gameOver() {
      [440, 330, 247, 165].forEach((f, i) => tone(f, f * 0.92, 0.34, 'sawtooth', 0.14, i * 0.16));
    },
  };

  function setMuted(value) {
    muted = value;
    saveMuted(muted);
    if (master) master.gain.value = muted ? 0 : 0.16;
    ui.muteBtn.classList.toggle('muted', muted);
    ui.muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    ui.muteBtn.title = muted ? 'Unmute (M)' : 'Mute (M)';
  }

  // ----------------------------------------------------------
  // Background generation
  // ----------------------------------------------------------
  function makeSkyline(seed, opts) {
    const w = 2048;
    const h = 420;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const g = off.getContext('2d');
    const random = mulberry32(seed);

    let x = 0;
    while (x < w) {
      const bw = 18 + random() * 92;
      const bh = opts.minH + random() * (opts.maxH - opts.minH);
      const by = h - bh;

      // building body
      g.fillStyle = opts.body;
      g.fillRect(x, by, bw, bh);

      // subtle face gradient
      const grad = g.createLinearGradient(x, by, x + bw, by);
      grad.addColorStop(0, 'rgba(255,255,255,0.035)');
      grad.addColorStop(0.45, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.28)');
      g.fillStyle = grad;
      g.fillRect(x, by, bw, bh);

      // roof edge glow
      g.fillStyle = opts.edge;
      g.globalAlpha = 0.5;
      g.fillRect(x, by, bw, 1.5);
      g.globalAlpha = 1;

      // antenna
      if (random() < 0.28) {
        const ax = x + bw * (0.2 + random() * 0.6);
        const ah = 10 + random() * 42;
        g.fillStyle = opts.body;
        g.fillRect(ax, by - ah, 1.5, ah);
        g.fillStyle = opts.edge;
        g.globalAlpha = 0.8;
        g.fillRect(ax - 1, by - ah - 2, 4, 2);
        g.globalAlpha = 1;
      }

      // windows
      const cellX = 7 + random() * 7;
      const cellY = 8 + random() * 7;
      for (let wy = by + 8; wy < h - 8; wy += cellY) {
        for (let wx = x + 5; wx < x + bw - 4; wx += cellX) {
          if (random() < opts.lightChance) {
            g.fillStyle = random() < 0.82 ? opts.window : opts.window2;
            g.globalAlpha = 0.4 + random() * 0.6;
            g.fillRect(wx, wy, 2, 2.5);
          }
        }
      }
      g.globalAlpha = 1;

      // occasional vertical neon strip
      if (random() < 0.16) {
        g.fillStyle = opts.strip;
        g.globalAlpha = 0.45;
        g.fillRect(x + 3, by + 14 + random() * 30, 1.5, bh * (0.24 + random() * 0.4));
        g.globalAlpha = 1;
      }

      x += bw + 2 + random() * 12;
    }
    return off;
  }

  const skylineFar = makeSkyline(1337, {
    minH: 90, maxH: 245, body: '#10082e', edge: '#7657ff',
    window: '#5b3cff', window2: '#62fff2', strip: '#ff2bd6', lightChance: 0.11,
  });

  const skylineNear = makeSkyline(424242, {
    minH: 60, maxH: 188, body: '#0a0520', edge: '#ff2bd6',
    window: '#ff2bd6', window2: '#62fff2', strip: '#9b6bff', lightChance: 0.15,
  });

  const skyGradient = (() => {
    const g = ctx.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, '#04010d');
    g.addColorStop(0.34, '#0d0426');
    g.addColorStop(0.63, '#220843');
    g.addColorStop(0.76, '#3b0a5c');
    g.addColorStop(0.82, '#1b073b');
    g.addColorStop(1, '#060113');
    return g;
  })();

  function initAmbient() {
    for (let i = 0; i < 170; i++) {
      const z = rand(0.15, 1);
      stars.push({
        x: rand(0, VW), y: rand(0, VH * 0.78), z,
        size: z * 1.8 + 0.35,
        color: Math.random() < 0.2 ? '#ff9aef' : Math.random() < 0.4 ? '#9eb7ff' : '#c9fffb',
      });
    }
    for (let i = 0; i < 26; i++) {
      speedLines.push({
        x: rand(0, VW), y: rand(40, VH - 60), len: rand(20, 110), z: rand(0.25, 1), alpha: rand(0.04, 0.16),
      });
    }
  }

  // ----------------------------------------------------------
  // Entity helpers
  // ----------------------------------------------------------
  function addParticle(x, y, opts = {}) {
    const life = opts.life ?? rand(0.3, 0.8);
    particles.push({
      x, y,
      vx: opts.vx ?? rand(-140, 140),
      vy: opts.vy ?? rand(-140, 140),
      life,
      maxLife: life,
      size: opts.size ?? rand(1.2, 3.4),
      color: opts.color ?? '#62fff2',
      drag: opts.drag ?? 2.4,
      gravity: opts.gravity ?? 0,
      additive: opts.additive !== false,
      square: opts.square ?? false,
    });
  }

  function addFloater(x, y, text, color = '#62fff2', size = 17) {
    floaters.push({ x, y, text, color, size, life: 1.15, maxLife: 1.15, vy: -46 });
  }

  function addRing(x, y, color = '#62fff2', max = 70, width = 2.5) {
    rings.push({ x, y, r: 4, max, life: 0.45, maxLife: 0.45, color, width });
  }

  function explode(x, y, color, count = 18, strength = 1) {
    addRing(x, y, color, 52 * strength, 2.5);
    for (let i = 0; i < count; i++) {
      const angle = rand(0, TAU);
      const speed = rand(35, 300) * strength;
      addParticle(x, y, {
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: rand(0.25, 0.72) * (0.8 + strength * 0.3),
        size: rand(1.4, 4.2) * strength,
        color: Math.random() < 0.28 ? '#ffffff' : color,
        drag: rand(2, 4),
      });
    }
    for (let i = 0; i < 6; i++) {
      addParticle(x, y, {
        vx: rand(-60, 60), vy: rand(-60, 60),
        life: rand(0.5, 1), size: rand(3, 8), color,
        drag: 3.2, additive: true,
      });
    }
  }

  // ----------------------------------------------------------
  // Ship drawing
  // ----------------------------------------------------------
  function drawPlayerShip(x, y, tilt = 0, alpha = 1, scale = 1, thrust = true) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;

    // engine plume
    if (thrust) {
      const flicker = 0.65 + Math.random() * 0.55;
      ctx.globalCompositeOperation = 'lighter';
      const plume = ctx.createLinearGradient(-14, 0, -52 * flicker, 0);
      plume.addColorStop(0, 'rgba(210,255,252,0.95)');
      plume.addColorStop(0.22, 'rgba(98,255,242,0.75)');
      plume.addColorStop(0.6, 'rgba(43,140,255,0.3)');
      plume.addColorStop(1, 'rgba(43,140,255,0)');
      ctx.fillStyle = plume;
      ctx.beginPath();
      ctx.moveTo(-12, -6);
      ctx.lineTo(-46 * flicker, 0);
      ctx.lineTo(-12, 6);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.moveTo(-14, -2.5);
      ctx.lineTo(-29 * flicker, 0);
      ctx.lineTo(-14, 2.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }

    // hull
    const hull = ctx.createLinearGradient(-18, 0, 30, 0);
    hull.addColorStop(0, '#123e63');
    hull.addColorStop(0.36, '#2ae1dd');
    hull.addColorStop(0.68, '#c8fffd');
    hull.addColorStop(1, '#ffffff');
    ctx.fillStyle = hull;
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(7, -6);
    ctx.lineTo(-11, -16);
    ctx.lineTo(-22, -10);
    ctx.lineTo(-15, -4);
    ctx.lineTo(-20, 0);
    ctx.lineTo(-15, 4);
    ctx.lineTo(-22, 10);
    ctx.lineTo(-11, 16);
    ctx.lineTo(7, 6);
    ctx.closePath();
    ctx.fill();

    ctx.shadowColor = '#62fff2';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#d9fffd';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // pink wing stripes
    ctx.fillStyle = '#ff2bd6';
    ctx.beginPath();
    ctx.moveTo(-10, -13.5);
    ctx.lineTo(-17.5, -9);
    ctx.lineTo(-11, -6);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-10, 13.5);
    ctx.lineTo(-17.5, 9);
    ctx.lineTo(-11, 6);
    ctx.closePath();
    ctx.fill();

    // cockpit
    ctx.fillStyle = 'rgba(5,26,48,0.88)';
    ctx.beginPath();
    ctx.moveTo(10, 0);
    ctx.lineTo(1, -4);
    ctx.lineTo(-4, 0);
    ctx.lineTo(1, 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(190,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(8, -0.5);
    ctx.lineTo(2, -2.3);
    ctx.lineTo(-1, -0.6);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawEnemy(e) {
    const def = ENEMY_DEFS[e.type];
    const flash = e.hitFlash > 0;
    const color = flash ? '#ffffff' : def.color;
    const scale = e.type === 'bulwark' ? 1 : 1;
    const r = e.r * scale;

    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.globalCompositeOperation = 'lighter';
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, r * 2.15);
    glow.addColorStop(0, flash ? 'rgba(255,255,255,0.36)' : e.glow);
    glow.addColorStop(0.5, e.glowFade);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 2.15, 0, TAU);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    ctx.shadowColor = color;
    ctx.shadowBlur = flash ? 26 : 12;
    ctx.fillStyle = e.type === 'bulwark' ? 'rgba(40,4,20,0.92)' : 'rgba(16,4,30,0.85)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();

    if (e.type === 'scout') {
      ctx.moveTo(-r, 0);
      ctx.lineTo(r * 0.72, -r * 0.86);
      ctx.lineTo(r * 0.34, 0);
      ctx.lineTo(r * 0.72, r * 0.86);
    } else if (e.type === 'weaver') {
      ctx.moveTo(-r * 1.15, 0);
      ctx.lineTo(0, -r);
      ctx.lineTo(r * 1.1, 0);
      ctx.lineTo(0, r);
    } else if (e.type === 'lancer') {
      ctx.moveTo(-r * 1.25, 0);
      ctx.lineTo(r * 0.1, -r * 0.52);
      ctx.lineTo(r * 0.9, -r);
      ctx.lineTo(r * 0.5, -r * 0.2);
      ctx.lineTo(r * 0.9, r);
      ctx.lineTo(r * 0.1, r * 0.52);
    } else {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + Math.PI / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // inner details
    ctx.shadowBlur = 0;
    ctx.fillStyle = def.color2;
    ctx.globalAlpha = 0.9;
    if (e.type === 'bulwark') {
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.4, 0, TAU);
      ctx.fillStyle = flash ? '#fff' : 'rgba(255,59,107,0.6)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,195,211,0.8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#ffd7e2';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.14, 0, TAU);
      ctx.fill();
    } else if (e.type === 'lancer') {
      ctx.fillStyle = '#fff3df';
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-r * 0.22, 0, 2, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // health bar for tougher enemies
    if ((e.type === 'bulwark' || e.type === 'lancer' || e.type === 'weaver') && e.hp < e.maxHp) {
      const w = r * 2;
      const pct = clamp(e.hp / e.maxHp, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = 'rgba(4,0,12,0.8)';
      ctx.fillRect(e.x - w / 2, e.y - r - 11, w, 3);
      ctx.fillStyle = pct > 0.45 ? color : '#ff3b6b';
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 6;
      ctx.fillRect(e.x - w / 2, e.y - r - 11, w * pct, 3);
      ctx.restore();
    }
  }

  // ----------------------------------------------------------
  // Particles / effects drawing
  // ----------------------------------------------------------
  function drawParticles() {
    ctx.save();
    for (const p of particles) {
      const a = clamp(p.life / p.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      if (p.additive) ctx.globalCompositeOperation = 'lighter';
      else ctx.globalCompositeOperation = 'source-over';
      const size = p.size * (0.35 + a * 0.65);
      if (p.square) {
        ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, size, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawRings() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const ring of rings) {
      const t = 1 - ring.life / ring.maxLife;
      const radius = lerp(ring.r, ring.max, 1 - Math.pow(1 - t, 2.4));
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.width * (1 - t * 0.65);
      ctx.shadowColor = ring.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawFloaters() {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of floaters) {
      const t = f.life / f.maxLife;
      ctx.globalAlpha = clamp(t * 1.5, 0, 1);
      ctx.font = `700 ${f.size}px "Courier New", monospace`;
      ctx.fillStyle = f.color;
      ctx.shadowColor = f.color;
      ctx.shadowBlur = 10;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  // ----------------------------------------------------------
  // Background drawing
  // ----------------------------------------------------------
  function drawBackground() {
    ctx.fillStyle = skyGradient;
    ctx.fillRect(-60, -60, VW + 120, VH + 120);

    // distant nebula beams
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const bx = 140 + i * 330 + Math.sin(ambientTime * 0.08 + i) * 60;
      const grad = ctx.createLinearGradient(bx, 0, bx + 150, VH);
      grad.addColorStop(0, i % 2 ? 'rgba(255,43,214,0.045)' : 'rgba(98,255,242,0.04)');
      grad.addColorStop(0.55, 'rgba(120,80,255,0.016)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(bx - 60, 0);
      ctx.lineTo(bx + 80, 0);
      ctx.lineTo(bx + 230, VH);
      ctx.lineTo(bx + 20, VH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // moon / sun
    const moonX = 1010;
    const moonY = 218;
    const moonR = 126;
    ctx.save();
    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.3, moonX, moonY, moonR * 2.7);
    halo.addColorStop(0, 'rgba(255,43,214,0.24)');
    halo.addColorStop(0.45, 'rgba(255,43,214,0.08)');
    halo.addColorStop(1, 'rgba(255,43,214,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(moonX - moonR * 3, moonY - moonR * 3, moonR * 6, moonR * 6);

    const disc = ctx.createLinearGradient(0, moonY - moonR, 0, moonY + moonR);
    disc.addColorStop(0, '#ffd3f4');
    disc.addColorStop(0.28, '#ff6be1');
    disc.addColorStop(0.62, '#ff2bd6');
    disc.addColorStop(1, '#7c1aff');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, TAU);
    ctx.fill();

    // retro slats
    ctx.fillStyle = 'rgba(10,2,28,0.62)';
    for (let i = 0; i < 9; i++) {
      const y = moonY + 4 + i * 13;
      ctx.fillRect(moonX - moonR, y, moonR * 2, 2 + i * 0.9);
    }
    ctx.restore();

    // stars
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const s of stars) {
      ctx.globalAlpha = 0.25 + s.z * 0.7;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.size * 0.55, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    // far skyline
    const farOffset = (bgScroll * 0.22) % 2048;
    const farY = 500 - 420;
    ctx.globalAlpha = 0.9;
    ctx.drawImage(skylineFar, -farOffset, farY);
    ctx.drawImage(skylineFar, 2048 - farOffset, farY);
    ctx.globalAlpha = 1;

    // atmospheric haze above city
    const haze = ctx.createLinearGradient(0, 350, 0, 525);
    haze.addColorStop(0, 'rgba(98,20,180,0)');
    haze.addColorStop(0.65, 'rgba(98,20,180,0.12)');
    haze.addColorStop(1, 'rgba(255,43,214,0.1)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 350, VW, 180);

    // near skyline
    const nearOffset = (bgScroll * 0.45) % 2048;
    const nearY = 574 - 420;
    ctx.globalAlpha = 0.98;
    ctx.drawImage(skylineNear, -nearOffset, nearY);
    ctx.drawImage(skylineNear, 2048 - nearOffset, nearY);
    ctx.globalAlpha = 1;

    // horizon glow
    const horizon = 574;
    const glow = ctx.createLinearGradient(0, horizon - 60, 0, horizon + 40);
    glow.addColorStop(0, 'rgba(255,43,214,0)');
    glow.addColorStop(0.7, 'rgba(255,43,214,0.14)');
    glow.addColorStop(1, 'rgba(98,255,242,0.24)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, horizon - 60, VW, 100);

    // ground grid
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, horizon, VW, VH - horizon);
    ctx.clip();

    const floor = ctx.createLinearGradient(0, horizon, 0, VH);
    floor.addColorStop(0, 'rgba(14,4,40,0.4)');
    floor.addColorStop(0.35, 'rgba(8,2,28,0.85)');
    floor.addColorStop(1, '#03010a');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, VW, VH - horizon);

    // moving horizontal grid lines
    const rows = 9;
    const scroll = (ambientTime * 0.34) % 1;
    for (let i = 0; i < rows; i++) {
      const t = (i + scroll) / rows;
      const y = horizon + t * t * (VH - horizon);
      ctx.strokeStyle = `rgba(98,255,242,${0.03 + t * 0.13})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(VW, y);
      ctx.stroke();
    }

    // converging vertical lines
    ctx.strokeStyle = 'rgba(255,43,214,0.11)';
    ctx.lineWidth = 1;
    for (let i = -14; i <= 14; i++) {
      ctx.beginPath();
      ctx.moveTo(VW / 2, horizon);
      ctx.lineTo(VW / 2 + i * 128, VH);
      ctx.stroke();
    }

    // horizon line
    ctx.strokeStyle = 'rgba(98,255,242,0.55)';
    ctx.shadowColor = '#62fff2';
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(VW, horizon);
    ctx.stroke();
    ctx.restore();

    // speed streaks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const line of speedLines) {
      const g = ctx.createLinearGradient(line.x, line.y, line.x + line.len, line.y);
      g.addColorStop(0, 'rgba(98,255,242,0)');
      g.addColorStop(0.6, `rgba(98,255,242,${line.alpha})`);
      g.addColorStop(1, 'rgba(255,43,214,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = line.z * 1.4;
      ctx.beginPath();
      ctx.moveTo(line.x, line.y);
      ctx.lineTo(line.x + line.len, line.y);
      ctx.stroke();
    }
    ctx.restore();

    // subtle moving fog
    ctx.save();
    ctx.globalAlpha = 0.09;
    const fogX = (bgScroll * 0.6) % (VW + 500) - 250;
    const fog = ctx.createRadialGradient(fogX, 470, 20, fogX, 470, 400);
    fog.addColorStop(0, 'rgba(155,107,255,0.36)');
    fog.addColorStop(1, 'rgba(155,107,255,0)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, 250, VW, 440);
    ctx.restore();
  }

  // ----------------------------------------------------------
  // Gameplay: spawning
  // ----------------------------------------------------------
  function spawnEnemy(forceType = null, forceX = null) {
    const threat = game.threat;
    let type = forceType;

    if (!type) {
      const roll = Math.random();
      if (threat >= 5 && roll > 0.945) type = 'bulwark';
      else if (threat >= 3 && roll > 0.79) type = 'lancer';
      else if (threat >= 2 && roll > 0.53) type = 'weaver';
      else type = 'scout';
    }

    const def = ENEMY_DEFS[type];
    const hpScale = 1 + (threat - 1) * 0.16;
    const speedScale = 1 + (threat - 1) * 0.052;
    const y = rand(96, VH - 118);
    const enemy = {
      type,
      x: forceX ?? VW + rand(50, 150),
      y,
      baseY: y,
      r: def.r,
      hp: Math.round(def.hp * hpScale),
      maxHp: Math.round(def.hp * hpScale),
      speed: def.speed * speedScale,
      phase: rand(0, TAU),
      age: 0,
      fireTimer: rand(1.1, 2.7),
      hitFlash: 0,
      dead: false,
      glow: `${def.color}66`,
      glowFade: `${def.color}22`,
      points: def.score,
    };
    enemies.push(enemy);

    // occasional formation
    if (!forceType && type === 'scout' && threat >= 2 && Math.random() < 0.3 && enemies.length < 22) {
      for (let i = 1; i <= 2; i++) {
        const other = {
          ...enemy,
          x: enemy.x + i * 74,
          y: y + (i % 2 ? 1 : -1) * rand(54, 86),
          baseY: y + (i % 2 ? 1 : -1) * rand(54, 86),
          phase: rand(0, TAU),
          age: -i * 0.06,
          hp: enemy.hp,
          maxHp: enemy.maxHp,
          fireTimer: rand(1.4, 2.8),
          dead: false,
        };
        enemies.push(other);
      }
    }
  }

  // ----------------------------------------------------------
  // Gameplay: shooting
  // ----------------------------------------------------------
  function shotCooldown() {
    return Math.max(0.095, 0.158 - (game.power - 1) * 0.011);
  }

  function spawnPlayerBullet(x, y, angle, damage = 1) {
    const speed = 930;
    bullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      r: 4,
      damage,
      life: 1.3,
      dead: false,
    });
  }

  function firePlayer() {
    if (game.mode !== 'playing' || !player.alive) return;
    player.cooldown = shotCooldown();
    const px = player.x + 27;
    const py = player.y;
    const angles = [];

    switch (game.power) {
      case 1:
        spawnPlayerBullet(px, py, 0, 1);
        break;
      case 2:
        spawnPlayerBullet(px, py - 7, 0, 1);
        spawnPlayerBullet(px, py + 7, 0, 1);
        break;
      case 3:
        spawnPlayerBullet(px, py, 0, 1);
        spawnPlayerBullet(px - 2, py - 6, -0.1, 1);
        spawnPlayerBullet(px - 2, py + 6, 0.1, 1);
        break;
      case 4:
        spawnPlayerBullet(px, py - 6, 0, 1);
        spawnPlayerBullet(px, py + 6, 0, 1);
        spawnPlayerBullet(px - 3, py - 3, -0.15, 1);
        spawnPlayerBullet(px - 3, py + 3, 0.15, 1);
        break;
      default:
        spawnPlayerBullet(px, py, 0, 1.2);
        spawnPlayerBullet(px, py - 8, -0.07, 1);
        spawnPlayerBullet(px, py + 8, 0.07, 1);
        spawnPlayerBullet(px - 4, py - 4, -0.2, 1);
        spawnPlayerBullet(px - 4, py + 4, 0.2, 1);
        break;
    }
    angles.length = 0;

    for (let i = 0; i < 5; i++) {
      addParticle(px + 2, py + rand(-3, 3), {
        vx: rand(30, 130), vy: rand(-50, 50),
        life: rand(0.08, 0.18), size: rand(1, 2.4), color: '#d8fffd', drag: 6,
      });
    }
    sfx.shoot();
  }

  function spawnEnemyBullet(x, y, angle, speed, color = '#ff4fd1', radius = 5) {
    if (enemyBullets.length > 120) return;
    enemyBullets.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      r: radius,
      color,
      life: 4,
      dead: false,
    });
  }

  function enemyFire(e) {
    if (game.mode !== 'playing') return;
    const baseAngle = Math.atan2(player.y - e.y, player.x - e.x);
    const speed = Math.min(455, 235 + game.threat * 16);

    if (e.type === 'bulwark') {
      for (let i = -1; i <= 1; i++) {
        spawnEnemyBullet(e.x - e.r, e.y, baseAngle + i * 0.18, speed * 0.86, '#ff6b8f', 6);
      }
      addRing(e.x - e.r, e.y, '#ff3b6b', 30, 1.5);
      sfx.enemyShoot();
      return;
    }

    if (e.type === 'lancer') {
      spawnEnemyBullet(e.x - 8, e.y, baseAngle, speed * 1.05, '#ffb15e', 5);
      sfx.enemyShoot();
      return;
    }

    if (e.type === 'weaver') {
      spawnEnemyBullet(e.x - e.r, e.y, baseAngle, speed * 0.9, '#c08bff', 5);
      sfx.enemyShoot();
      return;
    }

    // scout only gets a pop-gun at higher threat
    if (game.threat >= 3) {
      spawnEnemyBullet(e.x - e.r, e.y, baseAngle, speed * 0.78, '#ff8fdf', 4);
      sfx.enemyShoot();
    }
  }

  // ----------------------------------------------------------
  // Gameplay: power-ups
  // ----------------------------------------------------------
  function spawnPowerup(x, y, forcedType = null) {
    let type = forcedType;
    if (!type) {
      const roll = Math.random();
      if (game.power < 5) type = roll < 0.74 ? 'power' : 'shield';
      else type = roll < 0.36 ? 'power' : 'shield';
    }
    powerups.push({
      x, y,
      type,
      baseY: y,
      age: 0,
      vx: -112,
      r: 15,
      dead: false,
    });
  }

  function collectPowerup(p) {
    p.dead = true;
    const color = p.type === 'power' ? '#ff2bd6' : '#9b6bff';
    addRing(p.x, p.y, color, 64, 2.5);
    for (let i = 0; i < 16; i++) {
      addParticle(p.x, p.y, {
        vx: rand(-130, 130), vy: rand(-130, 130),
        life: rand(0.25, 0.65), size: rand(1.4, 3.6), color,
      });
    }

    if (p.type === 'power') {
      if (game.power < 5) {
        game.power++;
        game.maxPowerReached = Math.max(game.maxPowerReached, game.power);
        addFloater(player.x + 26, player.y - 36, `POWER ${game.power}`, '#ff9ff0', 18);
        announce('WEAPON UPGRADE', `POWER LEVEL 0${game.power} // SYSTEMS ONLINE`);
        sfx.powerUp();
        game.flash = 0.18;
        game.flashColor = '255, 43, 214';
      } else {
        game.score += 750;
        addFloater(player.x + 26, player.y - 36, '+750', '#ffb02e', 17);
        sfx.pickup();
      }
    } else {
      game.shield = Math.min(2, game.shield + 1);
      addFloater(player.x + 26, player.y - 36, 'SHIELD', '#b99bff', 17);
      announce('SHIELD ONLINE', 'ABSORBS ONE IMPACT // CHARGE +1');
      sfx.shield();
      game.flash = 0.15;
      game.flashColor = '155, 107, 255';
    }
    syncHud(true);
  }

  // ----------------------------------------------------------
  // Gameplay: damage / death
  // ----------------------------------------------------------
  function damagePlayer() {
    if (game.mode !== 'playing' || player.invuln > 0 || !player.alive) return;

    game.comboCount = 0;
    game.comboTimer = 0;
    game.multiplier = 1;

    if (game.shield > 0) {
      game.shield--;
      player.invuln = 0.9;
      addRing(player.x, player.y, '#9b6bff', 86, 3);
      addRing(player.x, player.y, '#ffffff', 46, 2);
      explode(player.x, player.y, '#9b6bff', 16, 0.8);
      game.shake = Math.max(game.shake, 11);
      game.flash = 0.22;
      game.flashColor = '155, 107, 255';
      sfx.hurt();
      syncHud(true);
      return;
    }

    game.lives--;
    game.power = Math.max(1, game.power - 1);
    player.invuln = 2.1;
    game.shake = Math.max(game.shake, 18);
    game.flash = 0.42;
    game.flashColor = '255, 59, 107';
    explode(player.x, player.y, '#ff3b6b', 26, 1.2);
    addRing(player.x, player.y, '#ff3b6b', 120, 3.5);
    sfx.hurt();
    syncHud(true);

    if (game.lives <= 0) {
      player.alive = false;
      game.mode = 'dying';
      game.overTimer = 1.05;
      explode(player.x, player.y, '#62fff2', 46, 1.7);
      explode(player.x, player.y, '#ff2bd6', 32, 1.4);
      addRing(player.x, player.y, '#ffffff', 220, 5);
      game.shake = 28;
      game.flash = 0.65;
      sfx.bigExplode();
      setTimeout(() => { if (game.mode === 'dying') showGameOver(); }, 1100);
    }
  }

  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    const def = ENEMY_DEFS[e.type];

    game.kills++;
    game.comboCount++;
    game.comboTimer = 2.35;
    game.multiplier = Math.min(6, 1 + Math.floor(game.comboCount / 4) * 0.5);

    const points = Math.round(def.score * game.multiplier / 10) * 10;
    game.score += points;
    addFloater(e.x, e.y - e.r - 8, `+${points}`, game.multiplier > 1 ? '#ffb02e' : def.color2, 16);

    explode(e.x, e.y, def.color, e.type === 'bulwark' ? 34 : 18, e.type === 'bulwark' ? 1.5 : 1);
    if (e.type === 'bulwark') {
      sfx.bigExplode();
      game.shake = Math.max(game.shake, 16);
      addRing(e.x, e.y, '#ff3b6b', 110, 3);
    } else {
      sfx.explode();
      game.shake = Math.max(game.shake, 5);
    }

    // power-up drops (pity timer keeps runs from stagnating)
    game.killsSincePower++;
    const forcedByPity = game.killsSincePower >= 12 && game.power < 5;
    if (e.type === 'bulwark' || forcedByPity || Math.random() < def.drop) {
      if (forcedByPity) game.killsSincePower = 0;
      spawnPowerup(e.x, e.y);
    } else if (Math.random() < 0.055) {
      spawnPowerup(e.x, e.y, 'shield');
    }

    maybeEscalate();
    syncHud();
  }

  function maybeEscalate() {
    const next = Math.min(12, 1 + Math.floor(game.score / 1000));
    if (next > game.threat) {
      game.threat = next;
      game.shake = Math.max(game.shake, 8);
      announce(`THREAT LEVEL ${pad(game.threat, 2)}`, choose(THREAT_SUBS));
      sfx.threat();
      setTimeout(() => { if (game.mode === 'playing') game.spawnTimer = Math.min(game.spawnTimer, 0.3); }, 0);
      syncHud(true);
    }
  }

  // ----------------------------------------------------------
  // Screen flow
  // ----------------------------------------------------------
  function showScreen(el) {
    for (const screen of [ui.startScreen, ui.pauseScreen, ui.gameOverScreen]) {
      screen.classList.toggle('hidden', screen !== el);
    }
  }

  function setMode(mode) {
    game.mode = mode;
    ui.body.dataset.mode = mode;
    ui.pauseBtn.classList.toggle('hidden', mode !== 'playing');
    syncHud(true);
  }

  function announce(title, sub) {
    ui.announceTitle.textContent = title;
    ui.announceSub.textContent = sub || '';
    ui.announce.classList.remove('show');
    // reflow to restart the transition
    void ui.announce.offsetWidth;
    ui.announce.classList.add('show');
    clearTimeout(announceTimeout);
    announceTimeout = setTimeout(() => ui.announce.classList.remove('show'), 1900);
  }

  function resetRun() {
    enemies.length = 0;
    bullets.length = 0;
    enemyBullets.length = 0;
    powerups.length = 0;
    particles.length = 0;
    floaters.length = 0;
    rings.length = 0;

    game.score = 0;
    game.lives = game.maxLives;
    game.power = 1;
    game.maxPowerReached = 1;
    game.shield = 0;
    game.threat = 1;
    game.kills = 0;
    game.time = 0;
    game.spawnTimer = 0.55;
    game.killsSincePower = 0;
    game.comboCount = 0;
    game.comboTimer = 0;
    game.multiplier = 1;
    game.shake = 0;
    game.flash = 0;
    game.overTimer = 0;
    game.newBest = false;

    player.x = 176;
    player.y = VH / 2;
    player.cooldown = 0;
    player.invuln = 1.2;
    player.tilt = 0;
    player.alive = true;

    keys.clear();
    touch.active = false;
    touch.fire = false;
    resetJoystick();

    syncHud(true);
  }

  function startGame() {
    initAudio();
    resetRun();
    showScreen(null);
    setMode('playing');
    announcelessStart();
    spawnEnemy('scout', VW + 60);
    spawnEnemy('scout', VW + 210);
    sfx.start();
    lastFrame = performance.now();
  }

  function announcelessStart() {
    announce('SECTOR 07', 'THREAT LEVEL 01 // WEAPONS HOT');
  }

  function pauseGame() {
    if (game.mode !== 'playing') return;
    keys.clear();
    touch.fire = false;
    resetJoystick();
    setMode('paused');
    ui.pauseScreen.classList.remove('hidden');
    syncHud(true);
  }

  function resumeGame() {
    if (game.mode !== 'paused') return;
    ui.pauseScreen.classList.add('hidden');
    setMode('playing');
    lastFrame = performance.now();
  }

  function toTitle() {
    clearTimeout(announceTimeout);
    ui.announce.classList.remove('show');
    enemies.length = 0;
    bullets.length = 0;
    enemyBullets.length = 0;
    powerups.length = 0;
    particles.length = 0;
    floaters.length = 0;
    rings.length = 0;
    player.alive = true;
    player.x = 176;
    player.y = VH / 2;
    game.mode = 'title';
    game.threat = 1;
    game.score = 0;
    game.highScore = loadHighScore();
    showScreen(ui.startScreen);
    setMode('title');
    syncHud(true);
  }

  function showGameOver() {
    game.mode = 'gameover';
    ui.body.dataset.mode = 'gameover';
    game.newBest = game.score > game.highScore;
    if (game.newBest) {
      game.highScore = game.score;
      saveHighScore(game.score);
    }
    ui.finalScore.textContent = pad(game.score);
    ui.finalHigh.textContent = pad(game.highScore);
    ui.finalKills.textContent = String(game.kills);
    ui.finalPower.textContent = String(game.maxPowerReached);
    ui.finalTime.textContent = formatTime(game.time);
    ui.finalThreat.textContent = pad(game.threat, 2);
    ui.newBest.classList.toggle('hidden', !game.newBest);
    ui.titleHigh.textContent = pad(game.highScore);
    showScreen(ui.gameOverScreen);
    ui.pauseBtn.classList.add('hidden');
    sfx.gameOver();
    syncHud(true);
  }

  function formatTime(seconds) {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  // ----------------------------------------------------------
  // HUD sync
  // ----------------------------------------------------------
  function buildStaticHud() {
    ui.threatBar.innerHTML = Array.from({ length: 8 }, () => '<i></i>').join('');
    ui.powerPips.innerHTML = Array.from({ length: 5 }, () => '<i></i>').join('');
    ui.shieldPips.innerHTML = Array.from({ length: 2 }, () => '<i></i>').join('');
    ui.lives.innerHTML = Array.from({ length: game.maxLives }, () => '<i></i>').join('');
    ui.muteBtn.classList.toggle('muted', muted);
    ui.muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
    ui.titleHigh.textContent = pad(game.highScore);
  }

  function syncHud(force = false) {
    const score = pad(game.score);
    if (force || hudCache.score !== score) {
      ui.score.textContent = score;
      hudCache.score = score;
    }
    const hi = pad(game.highScore);
    if (force || hudCache.hi !== hi) {
      ui.hi.textContent = hi;
      ui.titleHigh.textContent = hi;
      hudCache.hi = hi;
    }

    const threat = pad(game.threat, 2);
    if (force || hudCache.threat !== threat) {
      ui.threat.textContent = threat;
      hudCache.threat = threat;
    }

    const levelProgress = (game.score % 1000) / 1000;
    const filled = game.threat >= 12 ? 8 : Math.min(8, Math.ceil(levelProgress * 8));
    if (force || hudCache.filled !== filled) {
      const cells = ui.threatBar.children;
      for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('on', i < filled);
      hudCache.filled = filled;
    }

    const mult = game.multiplier;
    if (force || hudCache.mult !== mult) {
      ui.combo.innerHTML = `CHAIN <b>×${mult % 1 === 0 ? mult : mult.toFixed(1)}</b>`;
      ui.combo.classList.toggle('hot', mult >= 2);
      hudCache.mult = mult;
    }

    if (force || hudCache.power !== game.power) {
      const cells = ui.powerPips.children;
      for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('on', i < game.power);
      hudCache.power = game.power;
    }

    if (force || hudCache.shield !== game.shield) {
      const cells = ui.shieldPips.children;
      for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('on', i < game.shield);
      hudCache.shield = game.shield;
    }

    if (force || hudCache.lives !== game.lives) {
      const cells = ui.lives.children;
      for (let i = 0; i < cells.length; i++) cells[i].classList.toggle('off', i >= game.lives);
      hudCache.lives = game.lives;
    }
  }

  // ----------------------------------------------------------
  // Input
  // ----------------------------------------------------------
  const MOVE_KEYS = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'KeyW', 'KeyA', 'KeyS', 'KeyD',
  ]);

  window.addEventListener('keydown', (e) => {
    if (MOVE_KEYS.has(e.code) || e.code === 'Space' || e.code === 'Enter') e.preventDefault();
    if (e.repeat) return;

    if (e.code === 'KeyM') {
      initAudio();
      setMuted(!muted);
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (game.mode === 'playing') pauseGame();
      else if (game.mode === 'paused') resumeGame();
      return;
    }

    if (e.code === 'Enter') {
      initAudio();
      if (game.mode === 'title') startGame();
      else if (game.mode === 'gameover') startGame();
      else if (game.mode === 'paused') resumeGame();
      return;
    }

    if (game.mode === 'playing' && e.code === 'Space') {
      initAudio();
      keys.add(e.code);
      return;
    }

    if (game.mode === 'playing' && MOVE_KEYS.has(e.code)) {
      keys.add(e.code);
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    touch.fire = false;
    resetJoystick();
    if (game.mode === 'playing') pauseGame();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.mode === 'playing') pauseGame();
  });

  ui.startBtn.addEventListener('click', () => startGame());
  ui.retryBtn.addEventListener('click', () => startGame());
  ui.resumeBtn.addEventListener('click', () => resumeGame());
  ui.quitBtn.addEventListener('click', () => toTitle());
  ui.pauseBtn.addEventListener('click', () => {
    if (game.mode === 'playing') pauseGame();
    else if (game.mode === 'paused') resumeGame();
  });
  ui.muteBtn.addEventListener('click', () => {
    initAudio();
    setMuted(!muted);
  });
  ui.fsBtn.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await stage.requestFullscreen();
      else await document.exitFullscreen();
    } catch { /* fullscreen may be blocked */ }
  });

  // touch joystick
  function resetJoystick() {
    touch.dx = 0;
    touch.dy = 0;
    touch.pointerId = null;
    if (ui.joystickStick) ui.joystickStick.style.transform = 'translate(-50%, -50%)';
  }

  function markTouchDevice() {
    if (!ui.body.classList.contains('touch-device')) ui.body.classList.add('touch-device');
  }

  window.addEventListener('touchstart', markTouchDevice, { passive: true, once: true });

  function updateJoystick(e) {
    const rect = ui.joystick.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width * 0.34;
    let dx = e.clientX - cx;
    let dy = e.clientY - cy;
    const length = Math.hypot(dx, dy);
    if (length > radius) {
      dx = (dx / length) * radius;
      dy = (dy / length) * radius;
    }
    const deadZone = radius * 0.16;
    const nx = Math.abs(dx) < deadZone ? 0 : dx / radius;
    const ny = Math.abs(dy) < deadZone ? 0 : dy / radius;
    touch.dx = clamp(nx, -1, 1);
    touch.dy = clamp(ny, -1, 1);
    touch.active = true;
    ui.joystickStick.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  }

  ui.joystick.addEventListener('pointerdown', (e) => {
    if (game.mode !== 'playing') return;
    e.preventDefault();
    markTouchDevice();
    touch.pointerId = e.pointerId;
    ui.joystick.setPointerCapture?.(e.pointerId);
    updateJoystick(e);
  });
  ui.joystick.addEventListener('pointermove', (e) => {
    if (touch.pointerId !== e.pointerId) return;
    e.preventDefault();
    updateJoystick(e);
  });
  const endJoystick = (e) => {
    if (touch.pointerId !== e.pointerId) return;
    resetJoystick();
  };
  ui.joystick.addEventListener('pointerup', endJoystick);
  ui.joystick.addEventListener('pointercancel', endJoystick);
  ui.joystick.addEventListener('lostpointercapture', endJoystick);

  function fireDown(e) {
    if (game.mode !== 'playing') return;
    e.preventDefault();
    markTouchDevice();
    touch.fire = true;
    ui.fireBtn.classList.add('pressed');
    if (e.pointerId !== undefined) ui.fireBtn.setPointerCapture?.(e.pointerId);
    initAudio();
  }
  function fireUp(e) {
    if (e) e.preventDefault();
    touch.fire = false;
    ui.fireBtn.classList.remove('pressed');
  }
  ui.fireBtn.addEventListener('pointerdown', fireDown);
  ui.fireBtn.addEventListener('pointerup', fireUp);
  ui.fireBtn.addEventListener('pointercancel', fireUp);
  ui.fireBtn.addEventListener('lostpointercapture', () => { touch.fire = false; ui.fireBtn.classList.remove('pressed'); });
  ui.fireBtn.addEventListener('contextmenu', (e) => e.preventDefault());

  // ----------------------------------------------------------
  // Update
  // ----------------------------------------------------------
  function updateAmbient(dt) {
    ambientTime += dt;
    const playing = game.mode === 'playing' || game.mode === 'dying';
    bgScroll += dt * (playing ? 34 : 15);

    for (const s of stars) {
      s.x -= (10 + s.z * 55) * dt * (playing ? 1.35 : 0.6);
      if (s.x < -4) {
        s.x = VW + rand(0, 60);
        s.y = rand(0, VH * 0.78);
      }
    }

    for (const line of speedLines) {
      line.x -= (260 + line.z * 640) * dt * (playing ? 1 : 0.42);
      if (line.x + line.len < -20) {
        line.x = VW + rand(20, 240);
        line.y = rand(40, VH - 60);
        line.len = rand(20, 120);
        line.alpha = rand(0.035, 0.15);
      }
    }
  }

  function updatePlayer(dt) {
    player.cooldown -= dt;
    player.invuln = Math.max(0, player.invuln - dt);

    let dx = 0;
    let dy = 0;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) dx -= 1;
    if (keys.has('ArrowRight') || keys.has('KeyD')) dx += 1;
    if (keys.has('ArrowUp') || keys.has('KeyW')) dy -= 1;
    if (keys.has('ArrowDown') || keys.has('KeyS')) dy += 1;
    if (touch.active) {
      dx += touch.dx;
      dy += touch.dy;
    }

    const mag = Math.hypot(dx, dy);
    if (mag > 1) { dx /= mag; dy /= mag; }
    const moving = mag > 0.05;

    player.x = clamp(player.x + dx * player.speed * dt, 58, VW * 0.62);
    player.y = clamp(player.y + dy * player.speed * dt, 78, VH - 104);
    player.tilt = lerp(player.tilt, dy * 0.2, Math.min(1, dt * 10));

    // engine trail
    player.engineTick += dt;
    if (Math.random() < 0.85) {
      addParticle(player.x - 24, player.y + rand(-4, 4), {
        vx: rand(-220, -90), vy: rand(-18, 18),
        life: rand(0.14, 0.38), size: rand(1.1, 2.8),
        color: Math.random() < 0.3 ? '#ffffff' : '#62fff2', drag: 2.3,
      });
    }

    if ((keys.has('Space') || touch.fire) && player.cooldown <= 0) {
      firePlayer();
    }
  }

  function updateEnemies(dt) {
    const px = player.x;
    const py = player.y;

    for (const e of enemies) {
      if (e.dead) continue;
      e.age += dt;
      e.fireTimer -= dt;
      e.hitFlash = Math.max(0, e.hitFlash - dt);

      if (e.type === 'scout') {
        e.x -= e.speed * dt;
        e.y = e.baseY + Math.sin(e.age * 2.6 + e.phase) * 20;
      } else if (e.type === 'weaver') {
        e.x -= e.speed * dt;
        e.y = e.baseY + Math.sin(e.age * 2.2 + e.phase) * 94;
      } else if (e.type === 'lancer') {
        if (e.age < 0.55) {
          e.x -= e.speed * 0.68 * dt;
          e.y = e.baseY + Math.sin(e.age * 5 + e.phase) * 14;
        } else {
          e.x -= e.speed * 1.03 * dt;
          const pull = clamp((py - e.y) / 120, -1, 1);
          e.y += pull * e.speed * 0.92 * dt;
        }
      } else {
        e.x -= e.speed * dt;
        e.y = e.baseY + Math.sin(e.age * 1.3 + e.phase) * 24;
      }

      if (e.x < VW - 30 && e.x > px + 45 && e.fireTimer <= 0 && game.mode === 'playing') {
        enemyFire(e);
        if (e.type === 'bulwark') e.fireTimer = rand(1.8, 2.4);
        else if (e.type === 'lancer') e.fireTimer = rand(1.7, 2.5);
        else if (e.type === 'weaver') e.fireTimer = rand(2.1, 3.1);
        else e.fireTimer = rand(2.8, 4.2);
      }

      // collision with player
      if (game.mode === 'playing' && player.alive && player.invuln <= 0) {
        const d = Math.hypot(e.x - px, e.y - py);
        if (d < e.r + player.r + 2) {
          e.hp -= 4;
          e.hitFlash = 0.15;
          if (e.hp <= 0) killEnemy(e);
          damagePlayer();
        }
      }

      if (e.x < -100 || e.y < -160 || e.y > VH + 160) e.dead = true;
    }

    for (let i = enemies.length - 1; i >= 0; i--) {
      if (enemies[i].dead) enemies.splice(i, 1);
    }
  }

  function updateBullets(dt) {
    // player bullets
    for (const b of bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x > VW + 60 || b.y < -40 || b.y > VH + 40) {
        b.dead = true;
        continue;
      }
      for (const e of enemies) {
        if (e.dead) continue;
        if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + b.r) {
          b.dead = true;
          e.hp -= b.damage;
          e.hitFlash = 0.12;
          for (let i = 0; i < 5; i++) {
            addParticle(b.x, b.y, {
              vx: rand(-90, 90), vy: rand(-90, 90),
              life: rand(0.1, 0.28), size: rand(1, 2.6),
              color: Math.random() < 0.4 ? '#ffffff' : '#62fff2',
            });
          }
          if (e.hp <= 0) killEnemy(e);
          break;
        }
      }
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
      if (bullets[i].dead) bullets.splice(i, 1);
    }

    // enemy bullets
    for (const b of enemyBullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < -40 || b.x > VW + 60 || b.y < -40 || b.y > VH + 40) {
        b.dead = true;
        continue;
      }
      if (game.mode === 'playing' && player.alive && player.invuln <= 0) {
        if (Math.hypot(b.x - player.x, b.y - player.y) < b.r + player.r + 2) {
          b.dead = true;
          for (let i = 0; i < 8; i++) {
            addParticle(b.x, b.y, {
              vx: rand(-120, 120), vy: rand(-120, 120),
              life: rand(0.12, 0.35), size: rand(1, 3), color: b.color,
            });
          }
          damagePlayer();
        }
      }
    }

    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      if (enemyBullets[i].dead) enemyBullets.splice(i, 1);
    }
  }

  function updatePowerups(dt) {
    for (const p of powerups) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y = p.baseY + Math.sin(p.age * 2.4) * 16;
      if (p.x < -40) {
        p.dead = true;
        continue;
      }
      if (game.mode === 'playing' && player.alive) {
        if (Math.hypot(p.x - player.x, p.y - player.y) < p.r + player.r + 14) {
          collectPowerup(p);
        }
      }
    }
    for (let i = powerups.length - 1; i >= 0; i--) {
      if (powerups[i].dead) powerups.splice(i, 1);
    }
  }

  function updateParticles(dt) {
    for (const p of particles) {
      p.life -= dt;
      p.vx *= Math.max(0, 1 - p.drag * dt);
      p.vy *= Math.max(0, 1 - p.drag * dt);
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      if (particles[i].life <= 0) particles.splice(i, 1);
    }

    for (const f of floaters) {
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= Math.max(0, 1 - 2.2 * dt);
    }
    for (let i = floaters.length - 1; i >= 0; i--) {
      if (floaters[i].life <= 0) floaters.splice(i, 1);
    }

    for (const ring of rings) ring.life -= dt;
    for (let i = rings.length - 1; i >= 0; i--) {
      if (rings[i].life <= 0) rings.splice(i, 1);
    }
  }

  function update(dt) {
    updateAmbient(dt);

    if (game.mode === 'playing') {
      game.time += dt;
      game.comboTimer = Math.max(0, game.comboTimer - dt);
      if (game.comboTimer <= 0 && game.comboCount > 0) {
        game.comboCount = 0;
        game.multiplier = 1;
        syncHud();
      }

      game.spawnTimer -= dt;
      if (game.spawnTimer <= 0) {
        spawnEnemy();
        const interval = Math.max(0.32, 1.12 - (game.threat - 1) * 0.083 - Math.min(game.time / 150, 0.16));
        game.spawnTimer = interval * rand(0.82, 1.16);
      }

      updatePlayer(dt);
      updateEnemies(dt);
      updateBullets(dt);
      updatePowerups(dt);
      syncHud();
    } else if (game.mode === 'dying') {
      game.overTimer -= dt;
      updateEnemies(dt);
      updateBullets(dt);
      updatePowerups(dt);
      player.y += 28 * dt;
      player.tilt += 3 * dt;
      if (game.overTimer <= 0) player.alive = false;
    } else if (game.mode === 'title') {
      player.tilt = Math.sin(ambientTime * 1.2) * 0.06;
      player.y = VH / 2 + Math.sin(ambientTime * 1.1) * 16;
      player.x = 176 + Math.sin(ambientTime * 0.7) * 8;
    }

    if (game.mode !== 'paused') {
      updateParticles(dt);
    }

    game.shake *= Math.max(0, 1 - 9 * dt);
    if (game.shake < 0.05) game.shake = 0;
    game.flash = Math.max(0, game.flash - dt * 2.4);
  }

  // ----------------------------------------------------------
  // Drawing
  // ----------------------------------------------------------
  function drawBullets() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of bullets) {
      const tailX = b.x - Math.cos(b.angle) * 26;
      const tailY = b.y - Math.sin(b.angle) * 26;
      const grad = ctx.createLinearGradient(tailX, tailY, b.x, b.y);
      grad.addColorStop(0, 'rgba(43,217,210,0)');
      grad.addColorStop(0.65, 'rgba(98,255,242,0.5)');
      grad.addColorStop(1, 'rgba(255,255,255,0.95)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.4;
      ctx.lineCap = 'round';
      ctx.shadowColor = '#62fff2';
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 2.2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const b of enemyBullets) {
      const speed = Math.hypot(b.vx, b.vy) || 1;
      const tailX = b.x - (b.vx / speed) * 14;
      const tailY = b.y - (b.vy / speed) * 14;
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = b.r * 1.3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU);
      ctx.fill();
      ctx.fillStyle = b.color;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPowerups() {
    for (const p of powerups) {
      const color = p.type === 'power' ? '#ff2bd6' : '#9b6bff';
      const label = p.type === 'power' ? 'P' : 'S';
      const pulse = 0.8 + Math.sin(p.age * 6) * 0.2;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.age * 1.5);

      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 42 * pulse);
      glow.addColorStop(0, `${color}66`);
      glow.addColorStop(0.5, `${color}22`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 42 * pulse, 0, TAU);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = 'rgba(8,2,22,0.8)';
      ctx.beginPath();
      ctx.moveTo(0, -p.r);
      ctx.lineTo(p.r, 0);
      ctx.lineTo(0, p.r);
      ctx.lineTo(-p.r, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.rotate(-p.age * 1.5);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 15px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 1);
      ctx.restore();
    }
  }

  function drawPlayer() {
    if (!player.alive) return;
    if (game.mode === 'playing' && player.invuln > 0) {
      const blink = Math.sin(ambientTime * 34) > -0.2;
      if (!blink) return;
    }
    const alpha = game.mode === 'dying' ? 0.55 : 1;
    drawPlayerShip(player.x, player.y, player.tilt, alpha, 1, true);

    // shield bubble
    if (game.shield > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.72 + Math.sin(ambientTime * 4) * 0.12;
      for (let i = 0; i < game.shield; i++) {
        ctx.strokeStyle = i === 0 ? 'rgba(155,107,255,0.75)' : 'rgba(98,255,242,0.45)';
        ctx.lineWidth = 1.6;
        ctx.shadowColor = '#9b6bff';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(player.x, player.y, 34 + i * 6 + Math.sin(ambientTime * 3 + i) * 2, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function render() {
    const scaleX = canvas.width / VW;
    const scaleY = canvas.height / VH;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, VW, VH);

    const shake = game.shake;
    const shakeX = shake ? rand(-shake, shake) : 0;
    const shakeY = shake ? rand(-shake, shake) : 0;

    ctx.save();
    ctx.translate(shakeX, shakeY);

    drawBackground();
    drawPowerups();
    drawEnemiesAndBullets();
    drawPlayer();
    drawParticles();
    drawRings();
    drawFloaters();

    ctx.restore();

    // damage flash
    if (game.flash > 0.001) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${game.flashColor},${game.flash * 0.4})`;
      ctx.fillRect(0, 0, VW, VH);
      ctx.restore();
    }

    // low-hull warning border
    if (game.mode === 'playing' && game.lives === 1) {
      const pulse = 0.16 + Math.sin(ambientTime * 8) * 0.08;
      ctx.save();
      const grad = ctx.createLinearGradient(0, 0, 0, VH);
      grad.addColorStop(0, `rgba(255,59,107,${pulse})`);
      grad.addColorStop(0.3, 'rgba(255,59,107,0)');
      grad.addColorStop(0.7, 'rgba(255,59,107,0)');
      grad.addColorStop(1, `rgba(255,59,107,${pulse})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, VW, VH);
      ctx.restore();
    }
  }

  function drawEnemiesAndBullets() {
    for (const e of enemies) if (!e.dead) drawEnemy(e);
    drawBullets();
  }

  // ----------------------------------------------------------
  // Main loop
  // ----------------------------------------------------------
  function loop(now) {
    const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
    lastFrame = now;

    if (game.mode !== 'paused') update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // ----------------------------------------------------------
  // Boot
  // ----------------------------------------------------------
  function boot() {
    initAmbient();
    buildStaticHud();
    setMuted(muted);
    setMode('title');
    showScreen(ui.startScreen);
    syncHud(true);
    ui.titleHigh.textContent = pad(game.highScore);

    // show touch controls on devices that clearly use touch
    if (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) {
      ui.body.classList.add('touch-device');
    }

    // expose a small hook for smoke tests / curious players
    window.__NEON_VECTOR__ = {
      snapshot() {
        return {
          mode: game.mode,
          score: game.score,
          highScore: game.highScore,
          lives: game.lives,
          power: game.power,
          shield: game.shield,
          threat: game.threat,
          kills: game.kills,
          time: Number(game.time.toFixed(2)),
          enemies: enemies.length,
          bullets: bullets.length,
          enemyBullets: enemyBullets.length,
          powerups: powerups.length,
          player: { x: Math.round(player.x), y: Math.round(player.y), alive: player.alive },
        };
      },
      start: startGame,
      pause: pauseGame,
      resume: resumeGame,
      title: toTitle,
    };

    requestAnimationFrame(loop);
  }

  boot();
})();
