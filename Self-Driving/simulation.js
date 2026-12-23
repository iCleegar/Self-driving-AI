"use strict";

// Configuration and circuit geometry use fixed world units; rendering scales to the canvas.
const CONFIG = {
  worldWidth: 1200,
  worldHeight: 720,
  roadWidth: 132,
  acceleration: 150,
  braking: 240,
  reverseAcceleration: 105,
  friction: 65,
  maxSpeed: 280,
  maxReverseSpeed: 105,
  steeringRate: 2.2,
  maxDeltaTime: 0.05,
  speedDisplayFactor: 0.8,
  vehicleHalfLength: 22,
  vehicleHalfWidth: 15,
  collisionStep: 2,
  crashLockMs: 1500,
  checkpointCount: 8
};

const SENSOR_CONFIG = {
  angles: [-90, -60, -30, 0, 30, 60, 90],
  maxDistance: 200,
  cautionDistance: 100,
  dangerDistance: 40,
  originOffset: 18
};

const AUTOPILOT_CONFIG = {
  maxSpeed: 85,
  minSafeSpeed: 32,
  safetyDistance: 35,
  clearDistance: 150,
  steeringStrength: 1.0,
  curveAnticipation: 2.2,
  steeringSmoothing: 0.2,
  curveSpeedReduction: 0.45,
  speedResponse: 35,
  speedDeadband: 1
};

const NEURAL_CONFIG = {
  defaultSeed: 42,
  actionThreshold: 0.5,
  evaluationSeconds: 45,
  visualizationIntervalMs: 100
};

const circuit = {
  start: { x: 250, y: 545 },
  segments: [
    { c1: [360, 545], c2: [472, 545], end: [545, 545] },
    { c1: [635, 545], c2: [628, 416], end: [726, 407] },
    { c1: [820, 398], c2: [832, 555], end: [964, 550] },
    { c1: [1090, 545], c2: [1095, 463], end: [1078, 361] },
    { c1: [1063, 269], c2: [1086, 164], end: [977, 143] },
    { c1: [884, 125], c2: [829, 198], end: [751, 208] },
    { c1: [656, 220], c2: [623, 144], end: [506, 145] },
    { c1: [400, 146], c2: [353, 201], end: [262, 193] },
    { c1: [155, 184], c2: [123, 250], end: [132, 343] },
    { c1: [142, 448], c2: [145, 545], end: [250, 545] }
  ],
  roadWidth: CONFIG.roadWidth,
  finish: { x: 365, y: 545, angle: 0 },
  spawn: { x: 365, y: 545, angle: 0 }
};

// The sampled centerline is the shared source for road rendering and all geometry.
function buildCircuitGeometry(track) {
  const points = [{ ...track.start }];
  let start = track.start;
  for (const curve of track.segments) {
    for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      const u = 1 - t;
      points.push({
        x: u ** 3 * start.x + 3 * u ** 2 * t * curve.c1[0] + 3 * u * t ** 2 * curve.c2[0] + t ** 3 * curve.end[0],
        y: u ** 3 * start.y + 3 * u ** 2 * t * curve.c1[1] + 3 * u * t ** 2 * curve.c2[1] + t ** 3 * curve.end[1]
      });
    }
    start = { x: curve.end[0], y: curve.end[1] };
  }
  if (Math.hypot(start.x - track.start.x, start.y - track.start.y) > 1e-8) points.push({ ...track.start });
  const segments = [];
  const grid = new Map();
  const cellSize = 64;
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segmentLength = Math.hypot(dx, dy);
    if (segmentLength < 1e-8) continue;
    const segment = { a, b, dx, dy, length: segmentLength, startDistance: length };
    segments.push(segment);
    length += segmentLength;
    const radius = (track.roadWidth - 8) / 2;
    for (let x = Math.floor((Math.min(a.x, b.x) - radius) / cellSize); x <= Math.floor((Math.max(a.x, b.x) + radius) / cellSize); x++) {
      for (let y = Math.floor((Math.min(a.y, b.y) - radius) / cellSize); y <= Math.floor((Math.max(a.y, b.y) + radius) / cellSize); y++) {
        const key = `${x},${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  }
  const path = typeof Path2D === "function" ? new Path2D() : null;
  if (path) {
    path.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) path.lineTo(points[i].x, points[i].y);
    path.closePath();
  }
  return { points, segments, length, grid, cellSize, path, roadRadius: (track.roadWidth - 8) / 2 };
}

function projectOnSegment(point, segment) {
  const t = Math.max(0, Math.min(1, ((point.x - segment.a.x) * segment.dx + (point.y - segment.a.y) * segment.dy) / segment.length ** 2));
  const x = segment.a.x + t * segment.dx;
  const y = segment.a.y + t * segment.dy;
  return { t, distanceSquared: (point.x - x) ** 2 + (point.y - y) ** 2 };
}

function projectOnCircuit(point) {
  let closest = null;
  for (const segment of geometry.segments) {
    const projection = projectOnSegment(point, segment);
    if (!closest || projection.distanceSquared < closest.distanceSquared) {
      closest = {
        distanceSquared: projection.distanceSquared,
        distance: segment.startDistance + projection.t * segment.length,
        x: segment.a.x + projection.t * segment.dx,
        y: segment.a.y + projection.t * segment.dy,
        tx: segment.dx / segment.length,
        ty: segment.dy / segment.length
      };
    }
  }
  return closest;
}

function pointAtDistance(distance) {
  const wrapped = ((distance % geometry.length) + geometry.length) % geometry.length;
  const segment = geometry.segments.find((item) => wrapped <= item.startDistance + item.length) || geometry.segments[0];
  const t = (wrapped - segment.startDistance) / segment.length;
  return {
    x: segment.a.x + segment.dx * t,
    y: segment.a.y + segment.dy * t,
    tx: segment.dx / segment.length,
    ty: segment.dy / segment.length
  };
}

const geometry = buildCircuitGeometry(circuit);
const finishDistance = projectOnCircuit(circuit.finish).distance;
const finishGate = pointAtDistance(finishDistance);
const checkpoints = Array.from({ length: CONFIG.checkpointCount }, (_, index) => {
  const distance = geometry.length * (index + 1) / (CONFIG.checkpointCount + 1);
  return { ...pointAtDistance(finishDistance + distance), distance };
});

function relativeDistance(point) {
  return (projectOnCircuit(point).distance - finishDistance + geometry.length) % geometry.length;
}

// Ray casting uses the same union of centerline capsules as the road and collisions.
const GEOMETRY_EPSILON = 1e-8;

function intersectRaySegment(origin, direction, a, b, maxDistance = Infinity) {
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denominator = direction.x * sy - direction.y * sx;
  if (Math.abs(denominator) <= GEOMETRY_EPSILON * Math.hypot(sx, sy)) return null;
  const qx = a.x - origin.x;
  const qy = a.y - origin.y;
  const distance = (qx * sy - qy * sx) / denominator;
  const segmentPosition = (qx * direction.y - qy * direction.x) / denominator;
  if (distance < -GEOMETRY_EPSILON || distance > maxDistance + GEOMETRY_EPSILON ||
      segmentPosition < -GEOMETRY_EPSILON || segmentPosition > 1 + GEOMETRY_EPSILON) return null;
  return Math.max(0, Math.min(maxDistance, distance));
}

function rayCircleInterval(origin, direction, center, radius) {
  const x = origin.x - center.x;
  const y = origin.y - center.y;
  const projection = x * direction.x + y * direction.y;
  const discriminant = projection * projection - (x * x + y * y - radius * radius);
  if (discriminant < -GEOMETRY_EPSILON) return null;
  const root = Math.sqrt(Math.max(0, discriminant));
  const end = -projection + root;
  if (end < -GEOMETRY_EPSILON) return null;
  return { start: Math.max(0, -projection - root), end: Math.max(0, end) };
}

function rayCapsuleInterval(origin, direction, segment, radius) {
  const tx = segment.dx / segment.length;
  const ty = segment.dy / segment.length;
  const nx = -ty * radius;
  const ny = tx * radius;
  const corners = [
    { x: segment.a.x + nx, y: segment.a.y + ny },
    { x: segment.b.x + nx, y: segment.b.y + ny },
    { x: segment.b.x - nx, y: segment.b.y - ny },
    { x: segment.a.x - nx, y: segment.a.y - ny }
  ];
  const crossings = [];
  for (let i = 0; i < corners.length; i++) {
    const distance = intersectRaySegment(origin, direction, corners[i], corners[(i + 1) % corners.length]);
    if (distance !== null) crossings.push(distance);
  }
  const along = (origin.x - segment.a.x) * tx + (origin.y - segment.a.y) * ty;
  const across = -(origin.x - segment.a.x) * ty + (origin.y - segment.a.y) * tx;
  if (along >= -GEOMETRY_EPSILON && along <= segment.length + GEOMETRY_EPSILON &&
      Math.abs(across) <= radius + GEOMETRY_EPSILON) crossings.push(0);
  const intervals = [];
  if (crossings.length) intervals.push({ start: Math.min(...crossings), end: Math.max(...crossings) });
  const firstCap = rayCircleInterval(origin, direction, segment.a, radius);
  const lastCap = rayCircleInterval(origin, direction, segment.b, radius);
  if (firstCap) intervals.push(firstCap);
  if (lastCap) intervals.push(lastCap);
  if (!intervals.length) return null;
  return {
    start: Math.min(...intervals.map((interval) => interval.start)),
    end: Math.max(...intervals.map((interval) => interval.end))
  };
}

function castRoadRay(origin, direction, maxDistance, trackGeometry) {
  const endX = origin.x + direction.x * maxDistance;
  const endY = origin.y + direction.y * maxDistance;
  const candidates = new Set();
  for (let x = Math.floor(Math.min(origin.x, endX) / trackGeometry.cellSize); x <= Math.floor(Math.max(origin.x, endX) / trackGeometry.cellSize); x++) {
    for (let y = Math.floor(Math.min(origin.y, endY) / trackGeometry.cellSize); y <= Math.floor(Math.max(origin.y, endY) / trackGeometry.cellSize); y++) {
      const cell = trackGeometry.grid.get(`${x},${y}`) || [];
      for (const segment of cell) candidates.add(segment);
    }
  }
  const intervals = [];
  for (const segment of candidates) {
    const interval = rayCapsuleInterval(origin, direction, segment, trackGeometry.roadRadius);
    if (interval && interval.start <= maxDistance + GEOMETRY_EPSILON) intervals.push(interval);
  }
  intervals.sort((a, b) => a.start - b.start);
  if (!intervals.length) return { distance: maxDistance, detected: false };
  const start = intervals[0].start;
  let end = intervals[0].end;
  for (let i = 1; i < intervals.length && intervals[i].start <= end + GEOMETRY_EPSILON; i++) {
    end = Math.max(end, intervals[i].end);
  }
  const distance = start <= GEOMETRY_EPSILON ? end : start;
  if (distance > maxDistance + GEOMETRY_EPSILON) return { distance: maxDistance, detected: false };
  return { distance: Math.max(0, Math.min(maxDistance, distance)), detected: true };
}

function normalizeSensorDistance(distance, maxDistance) {
  return Math.max(0, Math.min(1, distance / maxDistance));
}

function calculateSensorReadings(pose, trackGeometry, config = SENSOR_CONFIG) {
  if (!Number.isFinite(config.maxDistance) || config.maxDistance <= 0) {
    throw new RangeError("El alcance de los sensores debe ser mayor que cero.");
  }
  const origin = {
    x: pose.x + Math.cos(pose.angle) * config.originOffset,
    y: pose.y + Math.sin(pose.angle) * config.originOffset
  };
  return config.angles.map((relativeAngle, index) => {
    const angle = pose.angle + relativeAngle * Math.PI / 180;
    const direction = { x: Math.cos(angle), y: Math.sin(angle) };
    const hit = castRoadRay(origin, direction, config.maxDistance, trackGeometry);
    return {
      id: `S${index + 1}`, origin, direction, distance: hit.distance,
      normalized: normalizeSensorDistance(hit.distance, config.maxDistance),
      detected: hit.detected
    };
  });
}

function getNormalizedSensorReadings(readings) {
  return readings.map((reading) => reading.normalized);
}

// Positive angular error and lateral offset are clockwise/right of the track direction.
function buildObservation(pose, sensors) {
  if (!Number.isFinite(pose.x) || !Number.isFinite(pose.y) ||
      !Number.isFinite(pose.angle) || !Number.isFinite(pose.speed) || sensors.length !== 7) {
    throw new TypeError("El estado del vehículo o los sensores no son válidos.");
  }
  const projection = projectOnCircuit(pose);
  const trackAngle = Math.atan2(projection.ty, projection.tx);
  const error = ((pose.angle - trackAngle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  const lateral = -(pose.x - projection.x) * projection.ty + (pose.y - projection.y) * projection.tx;
  const clamp = (value) => Math.max(-1, Math.min(1, value));
  const speed = pose.speed < 0 ? pose.speed / CONFIG.maxReverseSpeed : pose.speed / CONFIG.maxSpeed;
  const inputVector = [
    ...getNormalizedSensorReadings(sensors),
    clamp(speed),
    clamp(error / Math.PI),
    clamp(lateral / geometry.roadRadius)
  ];
  if (!inputVector.every((value) => Number.isFinite(value) && value >= -1 && value <= 1)) {
    throw new TypeError("Las observaciones neuronales contienen valores inválidos.");
  }
  return { sensors, speed: pose.speed, inputVector };
}

function neuralControls(outputs, threshold = NEURAL_CONFIG.actionThreshold) {
  const [throttle, brake, steering] = outputs;
  if (brake >= throttle && brake >= threshold) return { throttle: 0, brake, steering };
  if (throttle > brake && throttle >= threshold) return { throttle, brake: 0, steering };
  return { throttle: 0, brake: 0, steering };
}

// The controller consumes observations only; its output uses the same controls as manual driving.
function calculateAutopilot(observation, state, dt, config = AUTOPILOT_CONFIG) {
  const distances = observation.sensors.map((reading) => reading.distance);
  const front = distances[3];
  const lateralDifference = (distances[6] - distances[0]) / (SENSOR_CONFIG.maxDistance);
  const diagonalDifference = (distances[4] - distances[2]) / SENSOR_CONFIG.maxDistance;
  const wideDifference = (distances[5] - distances[1]) / SENSOR_CONFIG.maxDistance;
  const urgency = 1 + Math.max(0, (config.clearDistance - front) / config.clearDistance);
  const desiredSteering = Math.max(-1, Math.min(1,
    config.steeringStrength * lateralDifference +
    config.curveAnticipation * (0.7 * diagonalDifference + 0.3 * wideDifference) * urgency));
  const blend = 1 - Math.exp(-Math.max(0, dt) / config.steeringSmoothing);
  state.steering += (desiredSteering - state.steering) * blend;
  const clearance = Math.max(0, Math.min(1, (front - config.safetyDistance) / (config.clearDistance - config.safetyDistance)));
  const curveFactor = 1 - config.curveSpeedReduction * Math.min(1, Math.abs(desiredSteering));
  const desiredSpeed = front <= config.safetyDistance
    ? 0
    : (config.minSafeSpeed + (config.maxSpeed - config.minSafeSpeed) * clearance) * curveFactor;
  const error = desiredSpeed - observation.speed;
  let throttle = 0;
  let brake = 0;
  if (error > config.speedDeadband) throttle = Math.min(1, error / config.speedResponse);
  if (error < -config.speedDeadband && observation.speed > 0) {
    brake = Math.min(1, -error / config.speedResponse, observation.speed / (CONFIG.braking * Math.max(dt, 1e-8)));
  }
  return { action: { throttle, brake, steering: state.steering }, targetSpeed: desiredSpeed };
}

// A sampled footprint plus a conservative safety margin covers the entire rectangle
// and the motion between substeps, including rotation.
function isVehicleOnRoad(pose) {
  const columns = 11;
  const rows = 8;
  const dx = CONFIG.vehicleHalfLength * 2 / columns;
  const dy = CONFIG.vehicleHalfWidth * 2 / rows;
  const safeRadius = geometry.roadRadius - Math.hypot(dx, dy) / 2 - CONFIG.collisionStep;
  const cos = Math.cos(pose.angle);
  const sin = Math.sin(pose.angle);
  for (let x = 0; x <= columns; x++) {
    for (let y = 0; y <= rows; y++) {
      const localX = -CONFIG.vehicleHalfLength + x * dx;
      const localY = -CONFIG.vehicleHalfWidth + y * dy;
      const point = { x: pose.x + localX * cos - localY * sin, y: pose.y + localX * sin + localY * cos };
      const key = `${Math.floor(point.x / geometry.cellSize)},${Math.floor(point.y / geometry.cellSize)}`;
      const nearby = geometry.grid.get(key) || [];
      if (!nearby.some((segment) => projectOnSegment(point, segment).distanceSquared <= safeRadius ** 2)) return false;
    }
  }
  return true;
}

// Gates are crossed by the vehicle center, with direction given by the track tangent.
function gateCrossing(from, to, gate) {
  const before = (from.x - gate.x) * gate.tx + (from.y - gate.y) * gate.ty;
  const after = (to.x - gate.x) * gate.tx + (to.y - gate.y) * gate.ty;
  const forward = before <= 0 && after > 0;
  const backward = before >= 0 && after < 0;
  if (!forward && !backward) return null;
  const t = -before / (after - before);
  const x = from.x + (to.x - from.x) * t - gate.x;
  const y = from.y + (to.y - from.y) * t - gate.y;
  if (Math.abs(-x * gate.ty + y * gate.tx) > geometry.roadRadius) return null;
  return { t, direction: forward ? 1 : -1 };
}

function advanceRace(race, from, to) {
  const events = [];
  checkpoints.forEach((gate, index) => {
    const crossing = gateCrossing(from, to, gate);
    if (crossing) events.push({ ...crossing, index });
  });
  const finishCrossing = gateCrossing(from, to, finishGate);
  if (finishCrossing) events.push({ ...finishCrossing, index: -1 });
  events.sort((a, b) => a.t - b.t);
  for (const event of events) {
    if (event.index === -1) {
      if (event.direction === 1 && race.nextCheckpoint === checkpoints.length) {
        race.laps++;
        if (race.bestLap === null || race.lapTime < race.bestLap) race.bestLap = race.lapTime;
        race.lapTime = 0;
        race.nextCheckpoint = 0;
      }
    } else if (event.direction === 1 && event.index === race.nextCheckpoint) {
      race.nextCheckpoint++;
    } else if (event.direction === -1 && event.index < race.nextCheckpoint) {
      race.nextCheckpoint = event.index;
    }
  }
  const projected = relativeDistance(to);
  const lower = race.nextCheckpoint === 0 ? 0 : checkpoints[race.nextCheckpoint - 1].distance;
  const upper = race.nextCheckpoint === checkpoints.length ? geometry.length : checkpoints[race.nextCheckpoint].distance;
  race.distance = race.nextCheckpoint === 0 && projected > geometry.length / 2
    ? 0
    : Math.max(lower, Math.min(upper, projected));
}

// Physics: signed speed provides braking before changing direction.
function advancePhysics(vehicle, race, dt, action, onCrash) {
  if (race.crashed || dt <= 0) return;
  if ((action.throttle > 0) !== (action.brake > 0)) {
    if (action.throttle > 0) {
      vehicle.speed += (vehicle.speed < 0 ? CONFIG.braking : CONFIG.acceleration) * action.throttle * dt;
    } else {
      vehicle.speed -= (vehicle.speed > 0 ? CONFIG.braking : CONFIG.reverseAcceleration) * action.brake * dt;
    }
  } else {
    const drag = CONFIG.friction * dt;
    vehicle.speed = Math.abs(vehicle.speed) <= drag ? 0 : vehicle.speed - Math.sign(vehicle.speed) * drag;
  }
  vehicle.speed = Math.max(-CONFIG.maxReverseSpeed, Math.min(CONFIG.maxSpeed, vehicle.speed));
  if (vehicle.speed === 0) return;
  const steeringFactor = Math.min(Math.abs(vehicle.speed) / 150, 1);
  const angleChange = action.steering * CONFIG.steeringRate * steeringFactor * Math.sign(vehicle.speed) * dt;
  const travel = vehicle.speed * dt;
  const cornerRadius = Math.hypot(CONFIG.vehicleHalfLength, CONFIG.vehicleHalfWidth);
  const steps = Math.max(1, Math.ceil((Math.abs(travel) + cornerRadius * Math.abs(angleChange)) / CONFIG.collisionStep));
  for (let i = 0; i < steps; i++) {
    const angle = vehicle.angle + angleChange / steps;
    const next = {
      x: vehicle.x + Math.cos(angle) * travel / steps,
      y: vehicle.y + Math.sin(angle) * travel / steps,
      angle
    };
    if (!isVehicleOnRoad(next)) {
      onCrash();
      return;
    }
    advanceRace(race, vehicle, next);
    vehicle.x = next.x;
    vehicle.y = next.y;
    vehicle.angle = ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  }
}

