(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const canvas = $('world');
  const ctx = canvas.getContext('2d', { alpha: false });
  const ui = {
    title: $('titleScreen'), shop: $('shopScreen'), end: $('endScreen'), hud: $('hud'),
    mobile: $('mobileControls'), crosshair: $('crosshair'), hit: $('hitMarker'),
    damage: $('damageFlash'), banner: $('levelBanner'),
  };
  const levels = [
    { name: 'PINE HOLLOW', count: 7, interval: 1950, objective: 'CLEAR THE HOLLOW', objectiveDetail: 'ELIMINATE THE APPROACHING HOSTILES' },
    { name: 'BLACK SPRUCE RIDGE', count: 10, interval: 1580, duration: 45000, objective: 'HOLD THE RIDGE', objectiveDetail: 'SURVIVE 45 SECONDS AND CLEAR THE LINE' },
  ];
  const weapons = [
    { id: 'pistol', name: 'SERVICE PISTOL', detail: 'SEMI-AUTO · STANDARD ISSUE', icon: '⌁', price: 0, cooldown: 410, damage: 1, spread: 0.6 },
    { id: 'revolver', name: 'TRAIL REVOLVER', detail: 'HEAVY CALIBER · SLOWER CYCLE', icon: '◉', price: 35, cooldown: 560, damage: 2, spread: 0.8 },
    { id: 'rifle', name: 'HUNTING RIFLE', detail: 'BOLT ACTION · LONG SIGHT', icon: '╱', price: 55, cooldown: 650, damage: 3, spread: 0.42 },
    { id: 'shotgun', name: 'PUMP SHOTGUN', detail: 'WIDE PATTERN · CLOSE RANGE', icon: '▰', price: 75, cooldown: 780, damage: 3, spread: 1.5 },
  ];
  const state = {
    mode: 'title', level: 0, health: 100, cash: 0, kills: 0, killedThisLevel: 0,
    spawned: 0, spawnTimer: 0, enemies: [], owned: ['pistol'], weapon: 'pistol',
    playerX: 0, playerMoving: false, aimX: innerWidth / 2, aimY: innerHeight / 2, keys: Object.create(null),
    touch: { left: false, right: false, fire: false }, clock: 0, elapsed: 0, lastTime: 0,
    lastShot: -Infinity, recoil: 0, muzzle: 0, shake: 0, muted: false, audio: null,
    width: 0, height: 0, dpr: 1,
  };
  const rand = () => Math.random();
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    state.dpr = Math.min(2, window.devicePixelRatio || 1);
    state.width = rect.width;
    state.height = rect.height;
    canvas.width = Math.round(rect.width * state.dpr);
    canvas.height = Math.round(rect.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    if (!state.aimX || state.aimX > rect.width) state.aimX = rect.width / 2;
    if (!state.aimY || state.aimY > rect.height) state.aimY = rect.height / 2;
  }
  window.addEventListener('resize', resize, { passive: true });
  resize();

  function updateHud() {
    const level = levels[state.level];
    $('levelValue').textContent = String(state.level + 1).padStart(2, '0');
    $('levelName').textContent = level.name;
    if (level.duration) {
      const remaining = Math.max(0, Math.ceil((level.duration - state.elapsed) / 1000));
      if (remaining > 0) {
        $('threatValue').textContent = String(remaining).padStart(2, '0');
        $('threatTrack').style.width = `${100 * remaining / (level.duration / 1000)}%`;
        document.querySelector('.hud-center .eyebrow').textContent = 'SECONDS TO DAWN';
        $('objectiveText').textContent = `SURVIVE ${level.duration / 1000} SECONDS`;
      } else {
        const alive = state.enemies.filter(enemy => enemy.alive).length;
        $('threatValue').textContent = String(alive).padStart(2, '0');
        $('threatTrack').style.width = `${100 * alive / Math.max(1, state.spawned)}%`;
        document.querySelector('.hud-center .eyebrow').textContent = 'HOSTILES LEFT';
        $('objectiveText').textContent = 'CLEAR THE LINE';
      }
    } else {
      const remaining = Math.max(0, level.count - state.killedThisLevel);
      $('threatValue').textContent = String(remaining).padStart(2, '0');
      $('threatTrack').style.width = `${100 * remaining / level.count}%`;
      document.querySelector('.hud-center .eyebrow').textContent = 'THREATS REMAINING';
      $('objectiveText').textContent = level.objective;
    }
    $('cashValue').textContent = String(state.cash).padStart(3, '0');
    $('healthValue').textContent = Math.ceil(state.health);
    $('healthTrack').style.width = `${Math.max(0, state.health)}%`;
    const weapon = weapons.find(item => item.id === state.weapon);
    $('weaponName').textContent = weapon.name;
    $('weaponDetail').textContent = weapon.detail;
  }

  function showBanner() {
    const level = levels[state.level];
    ui.banner.innerHTML = `<span>SECTOR ${String(state.level + 1).padStart(2, '0')}</span><strong>${level.name}</strong><i>${level.objectiveDetail}</i>`;
    ui.banner.classList.add('show');
    setTimeout(() => ui.banner.classList.remove('show'), 2100);
  }

  function startGame() {
    initAudio();
    state.mode = 'playing'; state.level = 0; state.health = 100; state.cash = 0;
    state.kills = 0; state.owned = ['pistol']; state.weapon = 'pistol'; state.playerX = 0;
    ui.title.hidden = true; ui.end.hidden = true; ui.shop.hidden = true;
    ui.hud.hidden = false; ui.mobile.hidden = false;
    $('objectiveText').textContent = 'HOLD THE LINE';
    beginLevel();
  }

  function beginLevel() {
    state.mode = 'playing'; state.enemies = []; state.spawned = 0;
    state.killedThisLevel = 0; state.elapsed = 0; state.spawnTimer = 850;
    state.playerMoving = false;
    updateHud(); showBanner();
  }

  function levelComplete() {
    if (state.mode !== 'playing') return;
    state.mode = 'shop'; ui.mobile.hidden = true; ui.shop.hidden = false;
    $('shopHeading').textContent = state.level === 0 ? 'THE NIGHT ISN’T OVER.' : 'YOU MADE IT TO DAWN.';
    $('shopIntro').textContent = state.level === 0 ? 'Take a breath. They won’t stay down for long.' : 'The tree line is quiet. For now.';
    $('shopCash').textContent = String(state.cash).padStart(3, '0');
    $('shopHint').textContent = state.level === 0 ? 'CHOOSE YOUR NEXT WEAPON' : 'LAST CHANCE TO GEAR UP';
    $('continueBtn').querySelector('span').textContent = state.level === 0 ? 'ENTER THE WOODS' : 'FACE THE LAST NIGHT';
    fillShop();
  }

  function fillShop() {
    const box = $('weaponList'); box.replaceChildren();
    weapons.forEach(weapon => {
      const owned = state.owned.includes(weapon.id);
      const locked = !owned && state.cash < weapon.price;
      const card = document.createElement('div');
      card.className = `weapon-card${weapon.id === state.weapon ? ' selected' : ''}${owned ? ' owned' : ''}${locked ? ' locked' : ''}`;
      card.innerHTML = `<div class="weapon-icon">${weapon.icon}</div><div class="weapon-info"><strong>${weapon.name}</strong><p>${weapon.detail}</p></div><div class="weapon-price">${owned ? (weapon.id === state.weapon ? 'EQUIPPED' : 'OWNED') : `$${weapon.price}`}<small>${owned ? '' : 'ONE-TIME BUY'}</small></div>`;
      card.addEventListener('click', () => {
        if (locked) return;
        if (!owned) { state.cash -= weapon.price; state.owned.push(weapon.id); playTone(540, .08, 'triangle'); }
        state.weapon = weapon.id; $('shopCash').textContent = String(state.cash).padStart(3, '0');
        fillShop();
      });
      box.append(card);
    });
  }

  function continueFromShop() {
    ui.shop.hidden = true;
    if (state.level === 0) { state.level = 1; beginLevel(); }
    else showEnd(true);
  }

  function showEnd(win) {
    state.mode = 'end'; ui.hud.hidden = true; ui.mobile.hidden = true; ui.end.hidden = false;
    $('endTitle').innerHTML = win ? 'THE DAWN<br>IS YOURS.' : 'THE WOODS<br>TAKE ALL.';
    $('endText').textContent = win ? 'Two nights survived. The forest remembers.' : 'The tree line swallowed the last light.';
    $('finalKills').textContent = String(state.kills).padStart(2, '0');
    $('finalCash').textContent = `$${String(state.cash).padStart(3, '0')}`;
  }

  function spawnEnemy() {
    const n = state.spawned++;
    const lane = (rand() - .5) * 1.68;
    state.enemies.push({ id: n, lane, z: .025 + rand() * .035,
      hp: state.level === 1 && n % 4 === 3 ? 2 : 1, alive: true,
      phase: rand() * 8, speed: (.000049 + rand() * .000012) * (state.level === 1 ? 1.22 : 1), screen: null });
  }

  function fire() {
    if (state.mode !== 'playing') return;
    const weapon = weapons.find(item => item.id === state.weapon);
    if (state.clock - state.lastShot < weapon.cooldown) return;
    state.lastShot = state.clock; state.muzzle = 1; state.recoil = 1;
    state.shake = weapon.id === 'shotgun' ? 5 : 2;
    playShot(weapon.id);
    ui.crosshair.style.transform = 'translate(-50%,-50%) scale(.78)';
    setTimeout(() => ui.crosshair.style.transform = 'translate(-50%,-50%) scale(1)', 70);
    const candidates = state.enemies.filter(enemy => enemy.alive && enemy.screen)
      .map(enemy => ({ enemy, dist: Math.hypot(enemy.screen.x - state.aimX, enemy.screen.y - enemy.screen.h * .57 - state.aimY), radius: Math.max(19, enemy.screen.w * .62) }))
      .filter(hit => hit.dist < hit.radius + weapon.spread * 22).sort((a, b) => a.dist - b.dist);
    if (!candidates.length) return;
    const target = candidates[0].enemy; target.hp -= weapon.damage;
    ui.hit.classList.add('show'); setTimeout(() => ui.hit.classList.remove('show'), 110);
    if (target.hp <= 0) {
      target.alive = false; state.kills++; state.killedThisLevel++;
      state.cash += state.level === 0 ? 15 : 19;
      playTone(160, .11, 'sawtooth'); updateHud();
    }
  }

  function damage() {
    state.health = Math.max(0, state.health - 17); state.shake = 12;
    ui.damage.classList.remove('show'); void ui.damage.offsetWidth; ui.damage.classList.add('show');
    playTone(95, .25, 'sawtooth'); updateHud();
    if (state.health <= 0) showEnd(false);
  }

  function movePlayer(delta) {
    let direction = 0;
    if (state.keys.KeyA || state.keys.ArrowLeft || state.touch.left) direction--;
    if (state.keys.KeyD || state.keys.ArrowRight || state.touch.right) direction++;
    state.playerMoving = direction !== 0;
    state.playerX = clamp(state.playerX + direction * delta * .0029, -1, 1);
  }

  function tick(delta) {
    state.clock += delta;
    state.recoil = Math.max(0, state.recoil - delta * .009);
    state.muzzle = Math.max(0, state.muzzle - delta * .008);
    state.shake = Math.max(0, state.shake - delta * .035);
    if (state.mode !== 'playing') return;
    movePlayer(delta);
    if (state.touch.fire || state.keys.Space) fire();
    const level = levels[state.level];
    state.elapsed += delta;
    const shouldSpawn = level.duration
      ? state.elapsed < level.duration
      : state.spawned < level.count;
    if (shouldSpawn) {
      state.spawnTimer -= delta;
      if (state.spawnTimer <= 0) { spawnEnemy(); state.spawnTimer = level.interval * (.8 + rand() * .4); }
    }
    for (const enemy of state.enemies) {
      if (!enemy.alive) continue;
      enemy.z += enemy.speed * delta;
      if (enemy.z > .97) {
        enemy.alive = false; state.killedThisLevel++; damage();
        if (state.mode !== 'playing') break;
      }
    }
    if (state.mode !== 'playing') return;
    const lineClear = !state.enemies.some(enemy => enemy.alive);
    const objectiveComplete = level.duration
      ? state.elapsed >= level.duration && lineClear
      : state.killedThisLevel >= level.count && state.spawned >= level.count && lineClear;
    if (objectiveComplete) levelComplete();
    updateHud();
  }

  function loop(now) {
    if (!state.lastTime) state.lastTime = now;
    const delta = Math.min(50, now - state.lastTime); state.lastTime = now;
    tick(delta);
    ctx.save();
    if (state.shake > 0) ctx.translate((rand() - .5) * state.shake, (rand() - .5) * state.shake);
    render(); ctx.restore();
    requestAnimationFrame(loop);
  }

  function polygon(points, fill, stroke, lineWidth = 1) {
    ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]);
    points.slice(1).forEach(point => ctx.lineTo(point[0], point[1])); ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  }

  function drawTree(x, base, height, width, shade, lean = 0) {
    const top = base - height;
    polygon([[x - width * .5, base], [x + width * .5, base], [x + width * .22 + lean, top], [x - width * .16 + lean, top + height * .12]], shade);
    ctx.fillStyle = 'rgba(0,0,0,.2)'; ctx.fillRect(x - width * .08, top + height * .18, width * .12, height * .82);
    for (let b = 0; b < 3; b++) {
      const y = top + height * (.34 + b * .18);
      ctx.strokeStyle = shade; ctx.lineWidth = Math.max(2, width * .09);
      ctx.beginPath(); ctx.moveTo(x + lean * .3, y); ctx.lineTo(x - width * (.55 + b * .12), y - height * .15); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + lean * .3, y + height * .04); ctx.lineTo(x + width * (.6 + b * .1), y - height * .12); ctx.stroke();
    }
  }

  function drawForest() {
    const w = state.width, h = state.height;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#101813'); sky.addColorStop(.38, '#26352b'); sky.addColorStop(.59, '#384437'); sky.addColorStop(1, '#101711');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w * .51, h * .39, 3, w * .51, h * .42, w * .52);
    glow.addColorStop(0, 'rgba(173,164,119,.24)'); glow.addColorStop(.4, 'rgba(113,131,96,.12)'); glow.addColorStop(1, 'rgba(15,24,17,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h * .82);
    const horizon = h * .39;
    for (let i = 0; i < 30; i++) {
      const t = i / 29, x = ((i * 137.3) % 1) * w;
      const height = h * (.22 + ((i * 71) % 100) / 230) * (.5 + t * .6);
      const width = Math.max(5, w * (.008 + ((i * 31) % 80) / 6500));
      drawTree(x, horizon + h * (.04 + (i % 5) * .012), height, width, i % 2 ? '#18251b' : '#1d2b20', ((i * 17) % 23) - 11);
    }
    const ground = ctx.createLinearGradient(0, horizon, 0, h);
    ground.addColorStop(0, 'rgba(42,53,37,.3)'); ground.addColorStop(.28, '#273126'); ground.addColorStop(1, '#111812');
    ctx.fillStyle = ground; ctx.fillRect(0, horizon, w, h - horizon);
    // Vanishing-point trail and its uneven edges.
    polygon([[w * .46, horizon], [w * .54, horizon], [w * .84, h], [w * .13, h]], 'rgba(113,104,75,.12)');
    ctx.strokeStyle = 'rgba(174,157,111,.09)'; ctx.lineWidth = Math.max(1, w * .0015);
    ctx.beginPath(); ctx.moveTo(w * .48, horizon); ctx.lineTo(w * .29, h); ctx.moveTo(w * .52, horizon); ctx.lineTo(w * .71, h); ctx.stroke();
    for (let i = 0; i < 15; i++) {
      const t = i / 14, x = (i * 193.7 % w), y = horizon + h * (.12 + (i * 29 % 80) / 100) * t;
      ctx.strokeStyle = i % 2 ? 'rgba(93,112,68,.48)' : 'rgba(20,31,21,.8)';
      ctx.lineWidth = 1 + t * 5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9 * t, y - 18 * t); ctx.moveTo(x, y); ctx.lineTo(x + 11 * t, y - 14 * t); ctx.stroke();
    }
    const fog = ctx.createLinearGradient(0, horizon - 20, 0, horizon + h * .29);
    fog.addColorStop(0, 'rgba(171,176,145,.13)'); fog.addColorStop(.4, 'rgba(173,178,143,.07)'); fog.addColorStop(1, 'rgba(173,178,143,0)');
    ctx.fillStyle = fog; ctx.fillRect(0, horizon - 20, w, h * .3);
  }

  function drawEnemy(enemy) {
    const w = state.width, h = state.height, z = enemy.z;
    const scale = .28 + z * 1.28;
    const sway = Math.sin(state.clock * .002 + enemy.phase) * (2 + 5 * z);
    const x = w * .5 + enemy.lane * (w * (.18 + z * .2)) - state.playerX * w * .12 + sway;
    const base = h * (.39 + Math.pow(z, 1.52) * .66);
    const bodyH = (44 + z * 87) * scale, bodyW = (22 + z * 22) * scale;
    enemy.screen = { x, y: base - bodyH * .15, w: bodyW, h: bodyH };
    ctx.save(); ctx.translate(x, base); ctx.scale(scale, scale);
    const dark = z > .75 ? '#111611' : '#1a211b';
    const coat = enemy.id % 3 === 0 ? '#34352a' : enemy.id % 3 === 1 ? '#282f28' : '#3a3027';
    const step = Math.sin(state.clock * .006 + enemy.phase) * (2 + z * 4);
    // Torn legs, shoulders, and a hunched coat silhouette.
    polygon([[-9, -17], [-2, -17], [-3 + step, 0], [-9 + step, 1], [-12 + step, -3]], dark);
    polygon([[2, -18], [9, -17], [12 - step, 0], [5 - step, 1], [1 - step, -4]], dark);
    polygon([[-11, -42], [-14, -34], [-11, -20], [-6, -20], [-6, -30], [0, -26], [7, -21], [12, -24], [9, -35], [6, -44]], coat, 'rgba(0,0,0,.4)', 1.5);
    ctx.strokeStyle = dark; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-10, -39); ctx.lineTo(-16 + step, -27); ctx.lineTo(-13 + step, -22); ctx.moveTo(8, -39); ctx.lineTo(15 - step, -28); ctx.lineTo(12 - step, -23); ctx.stroke();
    ctx.fillStyle = '#5a5544'; ctx.beginPath(); ctx.ellipse(-1, -48, 9, 11, -.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#171a15'; ctx.beginPath(); ctx.arc(-1, -51, 9, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(194,74,45,.85)'; ctx.fillRect(-6, -48, 2.5, 1.5); ctx.fillRect(1, -48, 2.5, 1.5);
    ctx.fillStyle = 'rgba(3,5,4,.25)'; ctx.beginPath(); ctx.ellipse(0, 0, 16, 3.4, 0, 0, Math.PI * 2); ctx.fill();
    if (enemy.hp > 1) { ctx.fillStyle = '#d1b982'; ctx.fillRect(-3, -64, 6, 2); }
    ctx.restore();
  }

  function drawWeapon() {
    const w = state.width, h = state.height;
    const weapon = state.weapon, recoil = state.recoil * 13;
    const sway = Math.sin(state.clock * .0018) * 3;
    const cx = w * (.5 + state.playerX * .08) + sway, bottom = h + 18 + recoil;
    ctx.save(); ctx.translate(cx, bottom);
    // Sleeves and hands sit in the foreground to sell the first-person lane view.
    polygon([[-w * .25, 20], [-w * .18, -h * .18], [-w * .08, -h * .14], [-w * .13, 30]], '#292820');
    polygon([[w * .25, 20], [w * .18, -h * .18], [w * .08, -h * .14], [w * .13, 30]], '#292820');
    const g = ctx.createLinearGradient(-24, -h * .16, 24, 0);
    g.addColorStop(0, '#665b43'); g.addColorStop(.5, '#b39b70'); g.addColorStop(1, '#514735');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(-16, -h * .1, 21, 14, -.3, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(18, -h * .1, 20, 14, .3, 0, Math.PI * 2); ctx.fill();
    if (weapon === 'shotgun' || weapon === 'rifle') {
      ctx.fillStyle = '#302b21'; ctx.fillRect(-7, -h * .28, 14, h * .18);
      ctx.fillStyle = '#55503e'; ctx.fillRect(-4, -h * .38, 8, h * .17);
      ctx.fillStyle = '#191c18'; ctx.fillRect(-3, -h * .47, 6, h * .11);
      ctx.fillStyle = '#817351'; ctx.fillRect(-9, -h * .29, 18, 8);
      ctx.fillStyle = '#25231c'; ctx.fillRect(-10, -h * .48, 20, 8);
    } else {
      ctx.fillStyle = '#25251f'; ctx.fillRect(-8, -h * .27, 16, h * .15);
      ctx.fillStyle = '#5b503a'; ctx.fillRect(-4, -h * .38, 8, h * .14);
      ctx.fillStyle = '#191c18'; ctx.fillRect(-3, -h * .45, 6, h * .09);
      ctx.fillStyle = '#97805a'; ctx.fillRect(-10, -h * .28, 20, 6);
    }
    if (state.muzzle > .15) {
      ctx.globalAlpha = state.muzzle;
      polygon([[-5, -h * .5], [0, -h * (.59 + rand() * .04)], [5, -h * .5], [0, -h * .52]], '#ffd58b');
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function render() {
    const w = state.width, h = state.height;
    if (!w || !h) return;
    drawForest();
    state.enemies.filter(enemy => enemy.alive).sort((a, b) => a.z - b.z).forEach(drawEnemy);
    if (state.mode === 'playing' && state.playerMoving) drawWeapon();
    if (state.mode === 'paused') {
      ctx.fillStyle = 'rgba(6,10,7,.6)'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e9e3d2'; ctx.textAlign = 'center'; ctx.font = '800 34px sans-serif'; ctx.fillText('PAUSED', w / 2, h / 2);
      ctx.font = '12px monospace'; ctx.fillText('PRESS ESCAPE TO RETURN', w / 2, h / 2 + 27);
    }
  }

  function aim(event) {
    const rect = canvas.getBoundingClientRect();
    state.aimX = event.clientX - rect.left; state.aimY = event.clientY - rect.top;
    ui.crosshair.style.left = `${state.aimX}px`; ui.crosshair.style.top = `${state.aimY}px`;
  }
  canvas.addEventListener('pointermove', aim);
  canvas.addEventListener('pointerdown', event => { if (state.mode === 'playing') { aim(event); fire(); } });
  window.addEventListener('keydown', event => {
    state.keys[event.code] = true;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault();
    if (event.code === 'Escape' && state.mode === 'playing') state.mode = 'paused';
    else if (event.code === 'Escape' && state.mode === 'paused') state.mode = 'playing';
  });
  window.addEventListener('keyup', event => { state.keys[event.code] = false; });
  window.addEventListener('blur', () => { state.keys = Object.create(null); state.touch.left = state.touch.right = state.touch.fire = false; });

  function bindHold(id, key) {
    const element = $(id);
    const on = event => { event.preventDefault(); state.touch[key] = true; element.setPointerCapture?.(event.pointerId); };
    const off = event => { event.preventDefault(); state.touch[key] = false; };
    element.addEventListener('pointerdown', on);
    element.addEventListener('pointerup', off);
    element.addEventListener('pointercancel', off);
    element.addEventListener('lostpointercapture', off);
  }
  bindHold('leftBtn', 'left'); bindHold('rightBtn', 'right'); bindHold('fireBtn', 'fire');
  $('startBtn').addEventListener('click', startGame);
  $('continueBtn').addEventListener('click', continueFromShop);
  $('againBtn').addEventListener('click', () => {
    ui.end.hidden = true; ui.title.hidden = false; state.mode = 'title';
    ui.crosshair.style.display = 'none'; $('objectiveText').textContent = 'HOLD THE LINE';
  });
  $('soundBtn').addEventListener('click', () => {
    state.muted = !state.muted; $('soundBtn').textContent = state.muted ? '◖×' : '◖))';
    if (!state.muted) initAudio();
  });

  function initAudio() {
    if (!state.audio) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (Audio) state.audio = new Audio();
    }
    if (state.audio?.state === 'suspended') state.audio.resume();
  }
  function playTone(frequency, duration, type = 'sine') {
    if (state.muted || !state.audio) return;
    const oscillator = state.audio.createOscillator(), gain = state.audio.createGain();
    oscillator.type = type; oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(.055, state.audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, state.audio.currentTime + duration);
    oscillator.connect(gain); gain.connect(state.audio.destination);
    oscillator.start(); oscillator.stop(state.audio.currentTime + duration);
  }
  function playShot(id) {
    if (state.muted || !state.audio) return;
    const time = state.audio.currentTime, oscillator = state.audio.createOscillator();
    const gain = state.audio.createGain(), filter = state.audio.createBiquadFilter();
    oscillator.type = 'sawtooth';
    oscillator.frequency.setValueAtTime(id === 'shotgun' ? 105 : 145, time);
    oscillator.frequency.exponentialRampToValueAtTime(38, time + .14);
    filter.type = 'lowpass'; filter.frequency.value = 700;
    gain.gain.setValueAtTime(id === 'shotgun' ? .22 : .12, time);
    gain.gain.exponentialRampToValueAtTime(.001, time + (id === 'shotgun' ? .34 : .21));
    oscillator.connect(filter); filter.connect(gain); gain.connect(state.audio.destination);
    oscillator.start(time); oscillator.stop(time + .36);
  }

  ui.crosshair.style.display = 'none';
  $('objectiveText').textContent = 'HOLD THE LINE';
  setInterval(() => {
    if (state.mode === 'playing' && !state.muted && state.audio && rand() < .42) playTone(170 + rand() * 180, .35, 'sine');
  }, 2800);
  requestAnimationFrame(loop);
})();
