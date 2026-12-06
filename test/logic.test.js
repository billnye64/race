import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROAD,
  CAR,
  LANES,
  BASE_SPEED,
  MAX_SPEED,
  clamp,
  laneCenter,
  pickLaneX,
  rectsOverlap,
  speedForDistance,
  spawnIntervalForSpeed,
  trafficSpeedFactor,
  kmhFromSpeed,
  distanceGain,
  constrainPlayerX,
} from '../src/logic.js';

test('clamp keeps values inside the range', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-3, 0, 10), 0);
  assert.equal(clamp(42, 0, 10), 10);
});

test('lane centers are evenly spaced inside the road', () => {
  const centers = Array.from({ length: LANES }, (_, i) => laneCenter(i));
  assert.deepEqual(centers, [120, 240, 360]);
  const gap = centers[1] - centers[0];
  for (let i = 1; i < centers.length; i += 1) {
    assert.equal(centers[i] - centers[i - 1], gap);
  }
  assert.ok(centers[0] > ROAD.left);
  assert.ok(centers[LANES - 1] < ROAD.right);
});

test('pickLaneX only returns lane centers', () => {
  assert.equal(pickLaneX(() => 0), laneCenter(0));
  assert.equal(pickLaneX(() => 0.5), laneCenter(1));
  assert.equal(pickLaneX(() => 0.99), laneCenter(2));
  for (let i = 0; i < 200; i += 1) {
    assert.ok(Array.from({ length: LANES }, (_, l) => laneCenter(l)).includes(pickLaneX()));
  }
});

test('rectsOverlap detects hits and respects inset', () => {
  const a = { x: 100, y: 100, w: CAR.w, h: CAR.h };
  assert.equal(rectsOverlap(a, { x: 110, y: 130, w: CAR.w, h: CAR.h }), true);
  assert.equal(rectsOverlap(a, { x: 200, y: 100, w: CAR.w, h: CAR.h }), false);
  // Just touching the side with a big inset is not a crash.
  assert.equal(rectsOverlap(a, { x: 100 + CAR.w - 2, y: 100, w: CAR.w, h: CAR.h }, 8), false);
});

test('speed ramps with distance and caps at MAX_SPEED', () => {
  assert.equal(speedForDistance(0), BASE_SPEED);
  assert.ok(speedForDistance(100) > speedForDistance(50));
  assert.equal(speedForDistance(100000), MAX_SPEED);
  assert.equal(speedForDistance(-50), BASE_SPEED);
});

test('spawn interval shrinks with speed but stays in bounds', () => {
  assert.ok(spawnIntervalForSpeed(BASE_SPEED) > spawnIntervalForSpeed(MAX_SPEED));
  assert.ok(spawnIntervalForSpeed(BASE_SPEED) <= 1.15);
  assert.ok(spawnIntervalForSpeed(MAX_SPEED) >= 0.34);
});

test('traffic is slower than the player', () => {
  for (let i = 0; i < 100; i += 1) {
    const factor = trafficSpeedFactor();
    assert.ok(factor >= 0.42 && factor < 0.7);
  }
  assert.ok(trafficSpeedFactor(() => 0) < trafficSpeedFactor(() => 0.99));
});

test('speed converts to a believable km/h readout and distance gain', () => {
  assert.equal(kmhFromSpeed(BASE_SPEED), 120);
  assert.equal(kmhFromSpeed(MAX_SPEED), 384);
  // 120 km/h ≈ 33.3 m/s
  assert.ok(Math.abs(distanceGain(BASE_SPEED, 1) - 33.33) < 0.05);
  assert.equal(distanceGain(BASE_SPEED, 0), 0);
});

test('constrainPlayerX keeps the car on the tarmac and damps the bounce', () => {
  const left = constrainPlayerX(ROAD.left - 40, -300);
  assert.equal(left.x, ROAD.left + CAR.w / 2 + 4);
  assert.ok(left.vx > 0);

  const right = constrainPlayerX(ROAD.right + 40, 300);
  assert.equal(right.x, ROAD.right - CAR.w / 2 - 4);
  assert.ok(right.vx < 0);

  const middle = constrainPlayerX(240, 120);
  assert.deepEqual(middle, { x: 240, vx: 120 });
});
