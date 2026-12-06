// Pure game math and constants, kept free of DOM/canvas code so it can be unit tested.

/** Logical playfield and road geometry (canvas is 480x720 logical pixels). */
export const ROAD = { left: 60, right: 420, width: 360, height: 720 };
export const VIEW = { width: 480, height: 720 };
export const CAR = { w: 46, h: 84 };
export const LANES = 3;
export const PLAYER_Y = VIEW.height - 150;

export const BASE_SPEED = 300;
export const MAX_SPEED = 960;

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/** Horizontal centre of lane `index` (0-based, left to right). */
export function laneCenter(index) {
  const laneWidth = ROAD.width / LANES;
  return ROAD.left + laneWidth * (index + 0.5);
}

export function pickLaneX(rng = Math.random) {
  return laneCenter(Math.floor(clamp(rng(), 0, 0.999999) * LANES));
}

/** Axis-aligned overlap test for rects shaped { x, y, w, h } with optional inset. */
export function rectsOverlap(a, b, inset = 0) {
  return (
    a.x + inset < b.x + b.w - inset &&
    a.x + a.w - inset > b.x + inset &&
    a.y + inset < b.y + b.h - inset &&
    a.y + a.h - inset > b.y + inset
  );
}

/** Speed ramps up with distance travelled (metres) and then plateaus. */
export function speedForDistance(distance) {
  return Math.min(MAX_SPEED, BASE_SPEED + Math.max(0, distance) * 0.7);
}

/** Seconds between traffic spawns; tighter as the player gets faster. */
export function spawnIntervalForSpeed(speed) {
  return clamp(1.15 - speed / 1400, 0.34, 1.15);
}

/** Traffic cars travel at 42%–70% of the player's current speed. */
export function trafficSpeedFactor(rng = Math.random) {
  return 0.42 + clamp(rng(), 0, 0.999999) * 0.28;
}

export function kmhFromSpeed(speed) {
  return Math.round(speed * 0.4);
}

/** Metres covered in `dt` seconds at the current speed (km/h → m/s). */
export function distanceGain(speed, dt) {
  return (kmhFromSpeed(speed) / 3.6) * dt;
}

/** Keep the player's car inside the road, returning a damped bounce velocity. */
export function constrainPlayerX(x, vx) {
  const minX = ROAD.left + CAR.w / 2 + 4;
  const maxX = ROAD.right - CAR.w / 2 - 4;
  if (x < minX) return { x: minX, vx: vx * -0.25 };
  if (x > maxX) return { x: maxX, vx: vx * -0.25 };
  return { x, vx };
}
