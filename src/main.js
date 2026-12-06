import './style.css';
import {
  ROAD,
  VIEW,
  CAR,
  LANES,
  PLAYER_Y,
  BASE_SPEED,
  clamp,
  laneCenter,
  rectsOverlap,
  speedForDistance,
  spawnIntervalForSpeed,
  trafficSpeedFactor,
  kmhFromSpeed,
  distanceGain,
  constrainPlayerX,
} from './logic.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const overlay = document.getElementById('overlay');
const panelMenu = document.getElementById('panel-menu');
const panelOver = document.getElementById('panel-over');
const panelPause = document.getElementById('panel-pause');
const finalScore = document.getElementById('final-score');
const finalBest = document.getElementById('final-best');
const hudSpeed = document.getElementById('hud-speed');
const hudScore = document.getElementById('hud-score');
const hudBest = document.getElementById('hud-best');
const muteBtn = document.getElementById('btn-mute');

const W = VIEW.width;
const H = VIEW.height;

const PLAYER_COLORS = { main: '#ff3d5a', dark: '#b31430', stripe: '#ffe9ec', glass: 'rgba(210,240,255,0.9)' };
const TRAFFIC_COLORS = [
  { main: '#3ea0ff', dark: '#1a5f9e', stripe: '#e8f4ff', glass: 'rgba(210,240,255,0.85)' },
  { main: '#ffc247', dark: '#b07d0d', stripe: '#fff6e0', glass: 'rgba(210,240,255,0.85)' },
  { main: '#8f6bff', dark: '#5a3fb0', stripe: '#efe9ff', glass: 'rgba(210,240,255,0.85)' },
  { main: '#4ad9a5', dark: '#1f8a67', stripe: '#e6fff7', glass: 'rgba(210,240,255,0.85)' },
  { main: '#e8e8ef', dark: '#9a9aa8', stripe: '#c9c9d6', glass: 'rgba(210,240,255,0.85)' },
];

const STORAGE_KEY = 'apex-rush.best';

function readBest() {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeBest(value) {
  try {
    localStorage.setItem(STORAGE_KEY, String(Math.floor(value)));
  } catch {
    /* storage unavailable (private mode) — best score just stays in memory */
  }
}

let best = readBest();

const state = {
  mode: 'menu', // menu | playing | paused | over
  playerX: (ROAD.left + ROAD.right) / 2,
  playerVX: 0,
  speed: BASE_SPEED,
  distance: 0,
  scroll: 0,
  traffic: [],
  particles: [],
  nextSpawn: 1,
  shake: 0,
  flash: 0,
  overtakes: 0,
  lastTime: 0,
  time: 0,
};

const keys = { left: false, right: false };

/* ------------------------------------------------------------------ audio */

const audio = {
  ctx: null,
  osc: null,
  filter: null,
  gain: null,
  muted: false,

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    this.ctx = new AudioCtx();
    return true;
  },

  startEngine() {
    if (!this.ensure()) return;
    if (!this.osc) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 720;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.osc = osc;
      this.filter = filter;
      this.gain = gain;
    }
    this.gain.gain.setTargetAtTime(this.muted ? 0 : 0.045, this.ctx.currentTime, 0.1);
  },

  updateEngine(speed) {
    if (!this.osc || this.muted) return;
    const t = this.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(58 + speed * 0.11, t, 0.08);
    this.filter.frequency.setTargetAtTime(500 + speed * 0.85, t, 0.1);
  },

  silenceEngine() {
    if (!this.gain) return;
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  },

  crash() {
    if (!this.ensure() || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.42);
    gain.gain.setValueAtTime(0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.46);
  },

  toggle() {
    this.muted = !this.muted;
    muteBtn.textContent = this.muted ? '🔇' : '🔊';
    muteBtn.setAttribute('aria-pressed', String(this.muted));
    if (this.muted) this.silenceEngine();
    else if (state.mode === 'playing') this.startEngine();
  },
};

/* --------------------------------------------------------------- drawing */

function roundRect(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawGrass() {
  ctx.fillStyle = '#1f7a3f';
  ctx.fillRect(0, 0, W, H);
  const bandH = 64;
  const period = bandH * 2;
  const offset = state.scroll % period;
  ctx.fillStyle = '#1a6b36';
  for (let y = offset - period; y < H + period; y += period) {
    ctx.fillRect(0, y, W, bandH);
  }
}

function drawScenery() {
  const spacing = 160;
  const total = H + spacing * 2;
  for (let i = 0; i < 7; i += 1) {
    const y = ((i * spacing + state.scroll) % total) - spacing;
    drawTree(ROAD.left - 30, y);
    drawTree(ROAD.right + 30, y + spacing / 2);
  }
}

function drawTree(x, y) {
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x + 6, y + 10, 16, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#6b4a2a';
  ctx.fillRect(x - 3, y - 2, 6, 16);
  ctx.fillStyle = '#2f9e52';
  ctx.beginPath();
  ctx.moveTo(x, y - 26);
  ctx.lineTo(x + 15, y + 2);
  ctx.lineTo(x - 15, y + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#37b45d';
  ctx.beginPath();
  ctx.moveTo(x, y - 38);
  ctx.lineTo(x + 12, y - 12);
  ctx.lineTo(x - 12, y - 12);
  ctx.closePath();
  ctx.fill();
}

function drawRoad() {
  // tarmac
  const roadGrad = ctx.createLinearGradient(ROAD.left, 0, ROAD.right, 0);
  roadGrad.addColorStop(0, '#23262e');
  roadGrad.addColorStop(0.5, '#2d313b');
  roadGrad.addColorStop(1, '#23262e');
  ctx.fillStyle = roadGrad;
  ctx.fillRect(ROAD.left, 0, ROAD.width, H);

  // subtle tarmac bands for a sense of speed
  const bandH = 90;
  const bandOffset = (state.scroll * 0.5) % (bandH * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.022)';
  for (let y = bandOffset - bandH * 2; y < H + bandH; y += bandH * 2) {
    ctx.fillRect(ROAD.left, y, ROAD.width, bandH);
  }

  // curbs
  const curbW = 14;
  const curbH = 34;
  const curbOffset = state.scroll % (curbH * 2);
  for (let y = curbOffset - curbH * 2; y < H + curbH * 2; y += curbH * 2) {
    ctx.fillStyle = '#f2f2f5';
    ctx.fillRect(ROAD.left - curbW, y, curbW, curbH);
    ctx.fillRect(ROAD.right, y + curbH, curbW, curbH);
    ctx.fillStyle = '#e04a3a';
    ctx.fillRect(ROAD.left - curbW, y + curbH, curbW, curbH);
    ctx.fillRect(ROAD.right, y, curbW, curbH);
  }

  // solid edge lines
  ctx.fillStyle = 'rgba(245,245,250,0.85)';
  ctx.fillRect(ROAD.left + 4, 0, 3, H);
  ctx.fillRect(ROAD.right - 7, 0, 3, H);

  // dashed lane dividers
  const dashH = 42;
  const dashGap = 44;
  const period = dashH + dashGap;
  const dashOffset = state.scroll % period;
  ctx.fillStyle = 'rgba(238,238,245,0.8)';
  for (let lane = 1; lane < LANES; lane += 1) {
    const x = ROAD.left + (ROAD.width / LANES) * lane - 3;
    for (let y = dashOffset - period; y < H + period; y += period) {
      ctx.fillRect(x, y, 6, dashH);
    }
  }
}

function drawCar(x, y, w, h, colors) {
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  roundRect(x + 4, y + 8, w, h, 12);
  ctx.fill();

  // wheels
  ctx.fillStyle = '#12141a';
  roundRect(x - 4, y + 13, 9, 19, 4);
  ctx.fill();
  roundRect(x + w - 5, y + 13, 9, 19, 4);
  ctx.fill();
  roundRect(x - 4, y + h - 32, 9, 19, 4);
  ctx.fill();
  roundRect(x + w - 5, y + h - 32, 9, 19, 4);
  ctx.fill();

  // body
  const grad = ctx.createLinearGradient(x, y, x + w, y);
  grad.addColorStop(0, colors.dark);
  grad.addColorStop(0.4, colors.main);
  grad.addColorStop(1, colors.dark);
  ctx.fillStyle = grad;
  roundRect(x, y, w, h, 12);
  ctx.fill();

  // glass
  ctx.fillStyle = colors.glass;
  roundRect(x + 8, y + 15, w - 16, 16, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(200,232,255,0.7)';
  roundRect(x + 8, y + h - 30, w - 16, 14, 5);
  ctx.fill();

  // racing stripe
  ctx.fillStyle = colors.stripe;
  ctx.fillRect(x + w / 2 - 3, y + 36, 6, h - 68);

  // lights
  ctx.fillStyle = '#fff6c8';
  roundRect(x + 6, y + 3, 10, 4, 2);
  ctx.fill();
  roundRect(x + w - 16, y + 3, 10, 4, 2);
  ctx.fill();
  ctx.fillStyle = '#ff5a4d';
  roundRect(x + 6, y + h - 7, 10, 4, 2);
  ctx.fill();
  roundRect(x + w - 16, y + h - 7, 10, 4, 2);
  ctx.fill();
}

function drawParticles() {
  for (const p of state.particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function render() {
  ctx.save();
  if (state.shake > 0.001) {
    const s = state.shake * 11;
    ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
  }
  drawGrass();
  drawRoad();
  drawScenery();
  for (const car of state.traffic) drawCar(car.x, car.y, car.w, car.h, car.colors);
  drawCar(state.playerX - CAR.w / 2, PLAYER_Y, CAR.w, CAR.h, PLAYER_COLORS);
  drawParticles();
  ctx.restore();

  if (state.flash > 0.001) {
    ctx.fillStyle = `rgba(255,236,236,${state.flash * 0.55})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ---------------------------------------------------------------- update */

function playerRect() {
  return { x: state.playerX - CAR.w / 2, y: PLAYER_Y, w: CAR.w, h: CAR.h };
}

function spawnTraffic() {
  const lane = Math.floor(Math.random() * LANES);
  const x = laneCenter(lane) + (Math.random() - 0.5) * 16;
  for (const car of state.traffic) {
    if (Math.abs(car.x + car.w / 2 - x) < CAR.w + 16 && car.y < 220) return;
  }
  state.traffic.push({
    x: x - CAR.w / 2,
    y: -CAR.h - Math.random() * 80,
    w: CAR.w,
    h: CAR.h,
    speed: state.speed * trafficSpeedFactor(),
    passed: false,
    hit: false,
    colors: TRAFFIC_COLORS[Math.floor(Math.random() * TRAFFIC_COLORS.length)],
  });
}

function addSparks(x, y, count) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 80 + Math.random() * 320;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      size: 2 + Math.random() * 4,
      life: 0.45 + Math.random() * 0.5,
      maxLife: 0.95,
      color: Math.random() > 0.4 ? '#ffd166' : '#ff7a59',
    });
  }
}

function updateHud() {
  hudSpeed.textContent = String(kmhFromSpeed(state.speed));
  hudScore.textContent = String(Math.floor(state.distance));
  hudBest.textContent = String(Math.floor(best));
}

function showPanel(name) {
  overlay.classList.toggle('hidden', name === null);
  panelMenu.classList.toggle('hidden', name !== 'menu');
  panelOver.classList.toggle('hidden', name !== 'over');
  panelPause.classList.toggle('hidden', name !== 'pause');
}

function startRace() {
  state.mode = 'playing';
  state.playerX = (ROAD.left + ROAD.right) / 2;
  state.playerVX = 0;
  state.speed = BASE_SPEED;
  state.distance = 0;
  state.scroll = 0;
  state.traffic = [];
  state.particles = [];
  state.nextSpawn = 1.1;
  state.shake = 0;
  state.flash = 0;
  state.overtakes = 0;
  state.lastTime = performance.now();
  keys.left = false;
  keys.right = false;
  showPanel(null);
  audio.startEngine();
  updateHud();
}

function crash(car) {
  car.hit = true;
  state.mode = 'over';
  state.shake = 1;
  state.flash = 0.9;
  addSparks(state.playerX, PLAYER_Y + CAR.h / 2, 26);
  audio.silenceEngine();
  audio.crash();

  const score = Math.floor(state.distance);
  if (score > best) {
    best = score;
    writeBest(best);
  }
  finalScore.textContent = String(score);
  finalBest.textContent = String(Math.floor(best));
  updateHud();
  showPanel('over');
}

function togglePause() {
  if (state.mode === 'playing') {
    state.mode = 'paused';
    audio.silenceEngine();
    showPanel('pause');
  } else if (state.mode === 'paused') {
    state.mode = 'playing';
    state.lastTime = performance.now();
    showPanel(null);
    audio.startEngine();
  }
}

function update(dt) {
  state.time += dt;
  state.shake = Math.max(0, state.shake - dt * 2.4);
  state.flash = Math.max(0, state.flash - dt * 3.2);

  if (state.mode === 'playing') {
    const targetSpeed = speedForDistance(state.distance);
    state.speed += (targetSpeed - state.speed) * Math.min(1, dt * 2.2);
    state.scroll += state.speed * dt;
    state.distance += distanceGain(state.speed, dt);

    const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    if (dir !== 0) state.playerVX += dir * 2300 * dt;
    else state.playerVX -= state.playerVX * Math.min(1, dt * 9);
    state.playerVX = clamp(state.playerVX, -440, 440);
    state.playerX += state.playerVX * dt;
    const bounded = constrainPlayerX(state.playerX, state.playerVX);
    state.playerX = bounded.x;
    state.playerVX = bounded.vx;

    state.nextSpawn -= dt;
    if (state.nextSpawn <= 0) {
      spawnTraffic();
      state.nextSpawn = spawnIntervalForSpeed(state.speed) * (0.75 + Math.random() * 0.6);
    }

    const rect = playerRect();
    for (const car of state.traffic) {
      car.y += (state.speed - car.speed) * dt;
      if (!car.passed && car.y > PLAYER_Y + CAR.h) {
        car.passed = true;
        state.overtakes += 1;
      }
      if (!car.hit && rectsOverlap(rect, car, 8)) crash(car);
    }
    state.traffic = state.traffic.filter((car) => car.y < H + 180 && !car.hit);

    audio.updateEngine(state.speed);
  }

  for (const p of state.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 520 * dt;
    p.vx *= 0.98;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function loop(now) {
  const dt = state.lastTime ? Math.min(0.05, (now - state.lastTime) / 1000) : 0;
  state.lastTime = now;
  update(dt);
  render();
  updateHud();
  requestAnimationFrame(loop);
}

/* ----------------------------------------------------------------- input */

function setSteer(direction, pressed) {
  if (direction === 'left') keys.left = pressed;
  if (direction === 'right') keys.right = pressed;
}

window.addEventListener('keydown', (event) => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(event.code)) {
    event.preventDefault();
  }
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') setSteer('left', true);
  if (event.code === 'ArrowRight' || event.code === 'KeyD') setSteer('right', true);
  if (event.repeat) return;

  if (event.code === 'Space') {
    if (state.mode === 'menu' || state.mode === 'over') startRace();
    else if (state.mode === 'paused') togglePause();
  }
  if (event.code === 'KeyP' || event.code === 'Escape') togglePause();
  if (event.code === 'KeyM') audio.toggle();
});

window.addEventListener('keyup', (event) => {
  if (event.code === 'ArrowLeft' || event.code === 'KeyA') setSteer('left', false);
  if (event.code === 'ArrowRight' || event.code === 'KeyD') setSteer('right', false);
});

for (const [id, direction] of [
  ['touch-left', 'left'],
  ['touch-right', 'right'],
]) {
  const el = document.getElementById(id);
  const press = (event) => {
    event.preventDefault();
    setSteer(direction, true);
  };
  const release = () => setSteer(direction, false);
  el.addEventListener('pointerdown', press);
  el.addEventListener('pointerup', release);
  el.addEventListener('pointerleave', release);
  el.addEventListener('pointercancel', release);
}

document.getElementById('btn-start').addEventListener('click', startRace);
document.getElementById('btn-retry').addEventListener('click', startRace);
document.getElementById('btn-resume').addEventListener('click', togglePause);
muteBtn.addEventListener('click', () => audio.toggle());

window.addEventListener('blur', () => {
  keys.left = false;
  keys.right = false;
  if (state.mode === 'playing') togglePause();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.mode === 'playing') togglePause();
});

window.addEventListener('resize', resize);

/* ------------------------------------------------------------------ boot */

resize();
hudBest.textContent = String(Math.floor(best));
showPanel('menu');
updateHud();
requestAnimationFrame((now) => {
  state.lastTime = now;
  requestAnimationFrame(loop);
});
