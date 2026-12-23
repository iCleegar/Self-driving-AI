"use strict";

// Run with: node tests.js (the application itself does not require Node.js).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

let now = 0;
let bounds = { width: 900, height: 540 };
const context2d = new Proxy({}, { get: (target, key) => target[key] || (() => {}) });
const elements = new Map();
function element(id) {
  if (!elements.has(id)) {
    elements.set(id, {
      style: {}, classList: { remove() {} },
      getContext: () => context2d,
      getBoundingClientRect: () => bounds,
      addEventListener() {}, setAttribute() {}
    });
  }
  return elements.get(id);
}
const sandbox = {
  assert,
  console,
  performance: { now: () => now },
  window: { addEventListener() {}, devicePixelRatio: 1 },
  document: {
    getElementById: element,
    querySelector: element,
    querySelectorAll: () => []
  },
  Path2D: class { moveTo() {} lineTo() {} closePath() {} },
  requestAnimationFrame() {},
  setNow(value) { now = value; },
  setBounds(value) { bounds = value; }
};
vm.createContext(sandbox);
const source = fs.readFileSync(path.join(__dirname, "script.js"), "utf8");
const neuralSource = fs.readFileSync(path.join(__dirname, "neural.js"), "utf8");
const simulationSource = fs.readFileSync(path.join(__dirname, "simulation.js"), "utf8");
const geneticSource = fs.readFileSync(path.join(__dirname, "genetic.js"), "utf8");
vm.runInContext(neuralSource + "\n" + simulationSource + "\n" + geneticSource + "\n" + source + `
function test(name, fn) {
  fn();
  console.log("OK " + name);
}
function unlockAndReset() {
  setNow(performance.now() + CONFIG.crashLockMs + 1);
  resetVehicle();
}
function cross(gate, direction = 1) {
  const from = { x: gate.x - gate.tx * direction * 2, y: gate.y - gate.ty * direction * 2 };
  const to = { x: gate.x + gate.tx * direction * 2, y: gate.y + gate.ty * direction * 2 };
  updateRaceSegment(from, to);
}

test("la carrocería detecta ambos bordes y la vía central es transitable", () => {
  assert.equal(isVehicleOnRoad({ x: 400, y: 545, angle: 0 }), true);
  assert.equal(isVehicleOnRoad({ x: 400, y: 495, angle: 0 }), false);
  assert.equal(isVehicleOnRoad({ x: 400, y: 595, angle: 0 }), false);
  assert.equal(isVehicleOnRoad({ x: 400, y: 505, angle: Math.PI / 2 }), false);
  for (let distance = 0; distance < geometry.length; distance += 5) {
    const point = pointAtDistance(distance);
    assert.ok(isVehicleOnRoad({ ...point, angle: Math.atan2(point.ty, point.tx) }), "centro no transitable en " + distance);
  }
});

test("la velocidad máxima no atraviesa ningún borde", () => {
  for (const direction of [-1, 1]) {
    unlockAndReset();
    Object.assign(vehicle, { x: 400, y: 545 + direction * 30, angle: direction * Math.PI / 2, speed: CONFIG.maxSpeed });
    assert.ok(isVehicleOnRoad(vehicle));
    updatePhysics(CONFIG.maxDeltaTime);
    assert.equal(race.crashed, true);
    assert.equal(vehicle.speed, 0);
    assert.ok(isVehicleOnRoad(vehicle));
    assert.ok(Math.abs(vehicle.y - 545) < geometry.roadRadius);
  }
});

test("se conservan aceleración, frenado, marcha atrás, giro y límite de velocidad", () => {
  unlockAndReset();
  keys.add("KeyW");
  for (let i = 0; i < 5; i++) updatePhysics(0.05);
  assert.ok(vehicle.speed > 0 && vehicle.x > circuit.spawn.x);
  keys.add("KeyD");
  updatePhysics(0.05);
  assert.ok(vehicle.angle > 0);
  keys.clear();
  const beforeFriction = vehicle.speed;
  updatePhysics(0.05);
  assert.ok(vehicle.speed < beforeFriction);
  keys.add("KeyS");
  for (let i = 0; i < 20; i++) updatePhysics(0.05);
  assert.ok(vehicle.speed < 0);
  keys.clear();
  unlockAndReset();
  vehicle.speed = CONFIG.maxSpeed - 1;
  keys.add("KeyW");
  updatePhysics(0.05);
  assert.equal(vehicle.speed, CONFIG.maxSpeed);
  keys.clear();
});

test("checkpoints ordenados, direccionales y sin activaciones repetidas", () => {
  unlockAndReset();
  cross(checkpoints[1]);
  assert.equal(race.nextCheckpoint, 0);
  cross(checkpoints[0], -1);
  assert.equal(race.nextCheckpoint, 0);
  cross(checkpoints[0]);
  assert.equal(race.nextCheckpoint, 1);
  cross(checkpoints[0]);
  assert.equal(race.nextCheckpoint, 1);
  cross(checkpoints[0], -1);
  assert.equal(race.nextCheckpoint, 0);
  cross(checkpoints[0]);
  assert.equal(race.nextCheckpoint, 1);
  cross(checkpoints[0], -1);
  assert.equal(race.nextCheckpoint, 0);
});

test("ir hacia atrás y repetir la meta no suman progreso ni vueltas", () => {
  unlockAndReset();
  const behind = { x: finishGate.x - finishGate.tx * 10, y: finishGate.y - finishGate.ty * 10 };
  updateRaceSegment(vehicle, behind);
  assert.equal(race.distance, 0);
  for (let i = 0; i < 5; i++) {
    cross(finishGate);
    cross(finishGate, -1);
  }
  assert.equal(race.laps, 0);
  assert.equal(race.nextCheckpoint, 0);
});

test("una vuelta por el trazado valida los checkpoints y registra la mejor vuelta", () => {
  unlockAndReset();
  race.laps = 0;
  race.bestLap = null;
  race.lapTime = 65432;
  let previous = { x: vehicle.x, y: vehicle.y };
  const start = projectOnCircuit(vehicle).distance;
  for (let distance = 2; distance <= geometry.length + 4; distance += 2) {
    const next = pointAtDistance(start + distance);
    updateRaceSegment(previous, next);
    previous = next;
  }
  assert.equal(race.laps, 1);
  assert.equal(race.bestLap, 65432);
  assert.equal(race.nextCheckpoint, 0);
  cross(finishGate, -1);
  cross(finishGate);
  assert.equal(race.laps, 1);
});

test("accidente bloquea el reinicio 1,5 segundos y detiene el cronómetro", () => {
  unlockAndReset();
  race.lapTime = 5000;
  previousTime = 1000;
  frame(1100);
  assert.equal(race.lapTime, 5100);
  crashVehicle();
  const stopped = race.lapTime;
  frame(2500);
  assert.equal(race.lapTime, stopped);
  resetVehicle();
  assert.equal(race.crashed, true);
  setNow(race.resetAt);
  resetVehicle();
  assert.equal(race.crashed, false);
  assert.equal(race.lapTime, 0);
  assert.equal(vehicle.x, circuit.spawn.x);
  assert.equal(race.laps, 1);
});

test("redimensionar conserva la geometría, carrera y física", () => {
  unlockAndReset();
  const before = { length: geometry.length, distance: race.distance, laps: race.laps };
  setBounds({ width: 390, height: 234 });
  resizeCanvas();
  assert.equal(canvas.width, 390);
  assert.equal(canvas.height, 234);
  assert.equal(geometry.length, before.length);
  assert.equal(race.distance, before.distance);
  assert.equal(race.laps, before.laps);
  keys.add("KeyW");
  updatePhysics(0.05);
  keys.clear();
  assert.ok(vehicle.speed > 0);
  assert.ok(isVehicleOnRoad(vehicle));
});

function testTrack(lines, radius) {
  const grid = new Map();
  const cellSize = 64;
  for (const [a, b] of lines) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segment = { a, b, dx, dy, length: Math.hypot(dx, dy) };
    for (let x = Math.floor((Math.min(a.x, b.x) - radius) / cellSize); x <= Math.floor((Math.max(a.x, b.x) + radius) / cellSize); x++) {
      for (let y = Math.floor((Math.min(a.y, b.y) - radius) / cellSize); y <= Math.floor((Math.max(a.y, b.y) + radius) / cellSize); y++) {
        const key = x + "," + y;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(segment);
      }
    }
  }
  return { grid, cellSize, roadRadius: radius };
}

test("intersecciones de rayos con segmentos perpendiculares, diagonales y paralelos", () => {
  const origin = { x: 0, y: 0 };
  const right = { x: 1, y: 0 };
  assert.equal(intersectRaySegment(origin, right, { x: 10, y: -5 }, { x: 10, y: 5 }), 10);
  assert.equal(intersectRaySegment(origin, { x: 0, y: 1 }, { x: -5, y: 12 }, { x: 5, y: 12 }), 12);
  assert.equal(intersectRaySegment(origin, right, { x: 5, y: -5 }, { x: 15, y: 5 }), 10);
  assert.equal(intersectRaySegment(origin, right, { x: 5, y: 2 }, { x: 15, y: 2 }), null);
  assert.equal(intersectRaySegment(origin, right, { x: -10, y: -5 }, { x: -10, y: 5 }), null);
  assert.equal(intersectRaySegment(origin, right, { x: 10, y: -5 }, { x: 10, y: 5 }, 9), null);
  assert.equal(intersectRaySegment(origin, right, { x: 10, y: -5 }, { x: 10, y: 5 }, 10), 10);
});

test("el ray casting elige el primer límite real y une tramos solapados", () => {
  const origin = { x: 0, y: 0 };
  const right = { x: 1, y: 0 };
  const walls = testTrack([
    [{ x: 100, y: -10 }, { x: 100, y: 10 }],
    [{ x: 50, y: -10 }, { x: 50, y: 10 }]
  ], 1);
  const closest = castRoadRay(origin, right, 200, walls);
  assert.equal(closest.detected, true);
  assert.equal(closest.distance, 49);
  const continuous = testTrack([
    [{ x: 0, y: 0 }, { x: 100, y: 0 }],
    [{ x: 100, y: 0 }, { x: 200, y: 0 }]
  ], 10);
  const exit = castRoadRay({ x: 50, y: 0 }, right, 200, continuous);
  assert.equal(exit.detected, true);
  assert.equal(exit.distance, 160);
  const single = testTrack([[{ x: 0, y: 0 }, { x: 100, y: 0 }]], 10);
  const roundedEnd = castRoadRay({ x: 50, y: 9 }, right, 200, single);
  assert.ok(Math.abs(roundedEnd.distance - (50 + Math.sqrt(19))) < 1e-8);
  assert.equal(castRoadRay({ x: 50, y: 0 }, { x: 0, y: 1 }, 200, single).distance, 10);
  const atRange = testTrack([[{ x: 201, y: -10 }, { x: 201, y: 10 }]], 1);
  assert.equal(castRoadRay(origin, right, 200, atRange).detected, true);
  const beyondRange = testTrack([[{ x: 202, y: -10 }, { x: 202, y: 10 }]], 1);
  const noHit = castRoadRay(origin, right, 200, beyondRange);
  assert.equal(noHit.detected, false);
  assert.equal(noHit.distance, 200);
});

test("los siete sensores giran con el vehículo y encuentran ambos límites", () => {
  const pose = { x: 365, y: 545, angle: 0 };
  const readings = calculateSensorReadings(pose, geometry);
  assert.equal(readings.length, 7);
  assert.deepEqual(readings.map((item) => item.id), ["S1", "S2", "S3", "S4", "S5", "S6", "S7"]);
  assert.ok(Math.abs(readings[0].distance - geometry.roadRadius) < 1e-6);
  assert.ok(Math.abs(readings[6].distance - geometry.roadRadius) < 1e-6);
  assert.ok(readings[0].detected && readings[6].detected);
  assert.ok(Math.abs(readings[3].direction.x - 1) < 1e-10);
  assert.ok(Math.abs(readings[3].direction.y) < 1e-10);
  const rotated = calculateSensorReadings({ ...pose, angle: Math.PI / 2 }, geometry);
  assert.ok(Math.abs(rotated[3].direction.x) < 1e-10);
  assert.ok(Math.abs(rotated[3].direction.y - 1) < 1e-10);
  assert.ok(Math.abs(rotated[3].origin.x - pose.x) < 1e-10);
  assert.ok(Math.abs(rotated[3].origin.y - pose.y - SENSOR_CONFIG.originOffset) < 1e-10);
  for (const reading of [...readings, ...rotated]) {
    assert.ok(reading.distance >= 0 && reading.distance <= SENSOR_CONFIG.maxDistance);
    assert.ok(reading.normalized >= 0 && reading.normalized <= 1);
  }
  assert.deepEqual(getNormalizedSensorReadings(readings), readings.map((reading) => reading.distance / SENSOR_CONFIG.maxDistance));
  assert.equal(normalizeSensorDistance(-1, 200), 0);
  assert.equal(normalizeSensorDistance(300, 200), 1);
  const shortRange = calculateSensorReadings(pose, geometry, { ...SENSOR_CONFIG, maxDistance: 30 });
  assert.ok(shortRange.every((reading) => !reading.detected && reading.distance === 30 && reading.normalized === 1));
});

test("los rayos coinciden con la superficie de colisión en curvas y rectas", () => {
  function insideRoad(point) {
    const key = Math.floor(point.x / geometry.cellSize) + "," + Math.floor(point.y / geometry.cellSize);
    return (geometry.grid.get(key) || []).some((segment) => projectOnSegment(point, segment).distanceSquared <= geometry.roadRadius ** 2);
  }
  for (let distance = 0; distance < geometry.length; distance += 173) {
    const point = pointAtDistance(distance);
    const pose = { x: point.x, y: point.y, angle: Math.atan2(point.ty, point.tx) + 0.3 };
    for (const reading of calculateSensorReadings(pose, geometry)) {
      assert.ok(insideRoad(reading.origin));
      let approximateExit = SENSOR_CONFIG.maxDistance;
      for (let step = 0.5; step <= SENSOR_CONFIG.maxDistance; step += 0.5) {
        const sample = { x: reading.origin.x + reading.direction.x * step, y: reading.origin.y + reading.direction.y * step };
        if (!insideRoad(sample)) {
          approximateExit = step;
          break;
        }
      }
      assert.ok(Math.abs(reading.distance - approximateExit) <= 0.51,
        "distancia incorrecta en " + distance + " / " + reading.id + ": " + reading.distance + " frente a " + approximateExit);
    }
  }
});

test("sensores sin impacto devuelven el alcance y la telemetría distingue detecciones", () => {
  const empty = { grid: new Map(), cellSize: 64, roadRadius: 62 };
  const readings = calculateSensorReadings({ x: 0, y: 0, angle: 0 }, empty);
  assert.ok(readings.every((reading) => !reading.detected && reading.distance === 200 && reading.normalized === 1));
  sensorReadings = readings;
  updateSensorTelemetry(true);
  assert.equal(sensorNearestElement.textContent, "Sin detección");
  assert.equal(sensorProximityElement.textContent, "Libre");
  assert.ok(sensorReadingsElement.innerHTML.includes("MÁX. 200 u"));
  for (const [distance, expected] of [[39.9, "Peligro"], [40, "Precaución"], [100, "Precaución"], [100.1, "Libre"]]) {
    sensorReadings = [{ id: "S1", detected: true, distance }];
    updateSensorTelemetry(true);
    assert.equal(sensorProximityElement.textContent, expected);
  }
});

test("ocultar sensores no detiene los cálculos ni modifica el vehículo; reinicio los actualiza", () => {
  unlockAndReset();
  const before = sensorReadings[3].distance;
  showSensors = false;
  vehicle.angle = Math.PI / 2;
  const pose = JSON.stringify(vehicle);
  frame(4000);
  assert.equal(JSON.stringify(vehicle), pose);
  assert.notEqual(sensorReadings[3].distance, before);
  assert.equal(sensorReadings[3].direction.y, 1);
  resetVehicle();
  const expected = calculateSensorReadings(vehicle, geometry);
  assert.equal(vehicle.angle, circuit.spawn.angle);
  assert.equal(sensorReadings[3].distance, expected[3].distance);
  assert.equal(sensorReadings[3].direction.x, 1);
  showSensors = true;
});

function observation(distances, speed = 0) {
  return { sensors: distances.map((distance) => ({ distance })), speed };
}

test("el piloto limita sus acciones, evita contradicciones y no modifica las observaciones", () => {
  const state = { steering: 0 };
  for (let i = 0; i < 100; i++) {
    const distances = Array.from({ length: 7 }, (_, index) => (i * 43 + index * 71) % 201);
    const input = observation(distances, (i * 19) % 120);
    const before = JSON.stringify(input);
    const result = calculateAutopilot(input, state, 1 / 60);
    assert.equal(JSON.stringify(input), before);
    assert.ok(result.action.throttle >= 0 && result.action.throttle <= 1);
    assert.ok(result.action.brake >= 0 && result.action.brake <= 1);
    assert.ok(result.action.steering >= -1 && result.action.steering <= 1);
    assert.ok(!(result.action.throttle > 0 && result.action.brake > 0));
  }
});

test("el piloto corrige hacia ambos lados, anticipa curvas y adapta la velocidad", () => {
  const leftOpen = observation([120, 140, 180, 90, 60, 50, 40], 60);
  const rightOpen = observation([40, 50, 60, 90, 180, 140, 120], 60);
  const left = calculateAutopilot(leftOpen, { steering: 0 }, 0.1);
  const right = calculateAutopilot(rightOpen, { steering: 0 }, 0.1);
  assert.ok(left.action.steering < 0);
  assert.ok(right.action.steering > 0);
  const clear = calculateAutopilot(observation([100, 150, 200, 200, 200, 150, 100], 0), { steering: 0 }, 0.1);
  const obstacle = calculateAutopilot(observation([100, 100, 100, 20, 100, 100, 100], 60), { steering: 0 }, 0.1);
  assert.ok(clear.action.throttle > 0 && clear.action.brake === 0);
  assert.ok(obstacle.targetSpeed < clear.targetSpeed);
  assert.ok(obstacle.action.brake > 0 && obstacle.action.throttle === 0);
  assert.ok(left.targetSpeed < calculateAutopilot(observation([100, 100, 100, 200, 100, 100, 100], 60), { steering: 0 }, 0.1).targetSpeed);
});

test("el suavizado de dirección depende del tiempo y no de la frecuencia", () => {
  const input = observation([40, 50, 60, 90, 180, 140, 120], 60);
  const slow = { steering: 0 };
  const fast = { steering: 0 };
  for (let i = 0; i < 30; i++) calculateAutopilot(input, slow, 1 / 30);
  for (let i = 0; i < 60; i++) calculateAutopilot(input, fast, 1 / 60);
  assert.ok(Math.abs(slow.steering - fast.steering) < 1e-10);
});

test("cambiar de modo limpia entradas y controlador sin mover el vehículo", () => {
  unlockAndReset();
  setDrivingMode("manual");
  keys.add("KeyW");
  pointers.set(1, "left");
  Object.assign(vehicle, { x: 400, y: 545, angle: 0.1, speed: 50 });
  autopilotState.steering = 0.8;
  const before = JSON.stringify(vehicle);
  setDrivingMode("autopilot");
  assert.equal(JSON.stringify(vehicle), before);
  assert.equal(keys.size, 0);
  assert.equal(pointers.size, 0);
  assert.equal(autopilotState.steering, 0);
  assert.equal(currentAction.throttle, 0);
  setDrivingMode("manual");
  assert.equal(JSON.stringify(vehicle), before);
  assert.equal(currentAction.steering, 0);
});

test("el accidente desactiva acciones y reiniciar conserva el modo automático", () => {
  unlockAndReset();
  setDrivingMode("autopilot");
  crashVehicle();
  const before = JSON.stringify(vehicle);
  updateSimulation(0.05);
  assert.equal(JSON.stringify(vehicle), before);
  assert.equal(currentAction.throttle, 0);
  assert.equal(currentAction.brake, 0);
  assert.equal(currentAction.steering, 0);
  setNow(race.resetAt);
  resetVehicle();
  assert.equal(drivingMode, "autopilot");
  assert.equal(race.crashed, false);
  updateSimulation(0.05);
  assert.ok(currentAction.throttle > 0);
  assert.ok(vehicle.speed > 0);
  setDrivingMode("manual");
});

test("el piloto completa una vuelta simulada a 30 y 60 Hz sin colisiones", () => {
  for (const frequency of [30, 60]) {
    unlockAndReset();
    race.laps = 0;
    race.bestLap = null;
    setDrivingMode("autopilot");
    const dt = 1 / frequency;
    let traveled = 0;
    let checkpointsReached = 0;
    let elapsed = 0;
    for (let i = 0; i < frequency * 100 && !race.crashed && race.laps === 0; i++) {
      const x = vehicle.x;
      const y = vehicle.y;
      race.lapTime += dt * 1000;
      updateSimulation(dt);
      elapsed += dt;
      traveled += Math.hypot(vehicle.x - x, vehicle.y - y);
      checkpointsReached = Math.max(checkpointsReached, race.nextCheckpoint);
    }
    console.log("SIM " + frequency + " Hz: " + traveled.toFixed(1) + " u, " + elapsed.toFixed(1) +
      " s, " + checkpointsReached + "/8 checkpoints, " + race.laps + " vuelta(s), accidente=" + race.crashed);
    assert.equal(race.crashed, false);
    assert.equal(checkpointsReached, 8);
    assert.equal(race.laps, 1);
    assert.ok(race.bestLap > 0);
  }
  setDrivingMode("manual");
});

test("arquitectura, cantidad de parámetros e inicialización reproducible", () => {
  const first = createNeuralNetwork(42);
  const same = createNeuralNetwork(42);
  const different = createNeuralNetwork(43);
  const params = getNeuralParameters(first);
  assert.deepEqual(first.architecture, [10, 12, 8, 3]);
  assert.equal(params.reduce((sum, layer) => sum + layer.biases.length +
    layer.weights.reduce((count, row) => count + row.length, 0), 0), 263);
  assert.deepEqual(params, getNeuralParameters(same));
  assert.notDeepEqual(params, getNeuralParameters(different));
  assert.deepEqual(getNeuralParameters(createNeuralNetwork(0)), getNeuralParameters(createNeuralNetwork(0)));
  assert.throws(() => createNeuralNetwork(-1), RangeError);
  assert.throws(() => createNeuralNetwork(1.5), RangeError);
});

test("inferencia determinista, finita y sin cambios en entradas ni pesos", () => {
  const network = createNeuralNetwork(42);
  const input = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 1, -1, 0.5, -0.5];
  const beforeInput = [...input];
  const beforeParams = JSON.stringify(getNeuralParameters(network));
  const first = runNeuralNetwork(network, input);
  const second = runNeuralNetwork(network, input);
  assert.deepEqual(input, beforeInput);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(getNeuralParameters(network)), beforeParams);
  assert.equal(getNeuralActivations(network).map((layer) => layer.length).join(","), "10,12,8,3");
  assert.ok(first[0] >= 0 && first[0] <= 1);
  assert.ok(first[1] >= 0 && first[1] <= 1);
  assert.ok(first[2] >= -1 && first[2] <= 1);
  assert.ok(getNeuralActivations(network).flat().every(Number.isFinite));
  assert.throws(() => runNeuralNetwork(network, Array(10).fill(Infinity)), TypeError);
  assert.throws(() => runNeuralNetwork(network, Array(9).fill(0)), TypeError);
  assert.throws(() => runNeuralNetwork(network, Array(10).fill(2)), TypeError);
});

test("clonación y serialización preservan resultados con parámetros independientes", () => {
  const network = createNeuralNetwork(42);
  const input = Array(10).fill(0.5);
  const clone = cloneNeuralNetwork(network);
  const saved = serializeNeuralNetwork(network);
  const restored = deserializeNeuralNetwork(saved);
  assert.deepEqual(runNeuralNetwork(restored, input), runNeuralNetwork(network, input));
  assert.deepEqual(runNeuralNetwork(clone, input), runNeuralNetwork(network, input));
  const changed = getNeuralParameters(clone);
  changed[0].weights[0][0] += 1;
  setNeuralParameters(clone, changed);
  assert.notDeepEqual(getNeuralParameters(clone), getNeuralParameters(network));
  changed[0].weights[0][0] += 1;
  assert.notEqual(changed[0].weights[0][0], getNeuralParameters(clone)[0].weights[0][0]);
  const metadata = JSON.parse(saved);
  assert.equal(metadata.formatVersion, 1);
  assert.equal(metadata.observationSchemaVersion, 1);
  assert.equal(metadata.seed, 42);
});

test("los parámetros inválidos se rechazan sin modificar la red", () => {
  const network = createNeuralNetwork(42);
  const original = serializeNeuralNetwork(network);
  for (const badValue of [NaN, Infinity, -Infinity, 1000001, null]) {
    const invalid = getNeuralParameters(network);
    invalid[1].weights[0][0] = badValue;
    assert.throws(() => setNeuralParameters(network, invalid), TypeError);
    assert.equal(serializeNeuralNetwork(network), original);
  }
  const sparse = getNeuralParameters(network);
  delete sparse[0].biases[0];
  assert.throws(() => setNeuralParameters(network, sparse), TypeError);
  const wrongSize = getNeuralParameters(network);
  wrongSize[0].weights[0].pop();
  assert.throws(() => setNeuralParameters(network, wrongSize), TypeError);
  for (const field of ["formatVersion", "observationSchemaVersion"]) {
    const data = JSON.parse(original);
    data[field] = 999;
    assert.throws(() => deserializeNeuralNetwork(JSON.stringify(data)), TypeError);
  }
  const badArchitecture = JSON.parse(original);
  badArchitecture.architecture[1] = 13;
  assert.throws(() => deserializeNeuralNetwork(JSON.stringify(badArchitecture)), TypeError);
});

test("las diez observaciones usan signos y rangos coherentes con el circuito", () => {
  unlockAndReset();
  const center = buildObservation(vehicle, sensorReadings);
  assert.equal(center.inputVector.length, 10);
  assert.deepEqual(center.inputVector.slice(0, 7), getNormalizedSensorReadings(sensorReadings));
  assert.ok(Math.abs(center.inputVector[8]) < 1e-10);
  assert.ok(Math.abs(center.inputVector[9]) < 1e-10);
  const right = buildObservation({ ...vehicle, y: vehicle.y + 10, angle: 0.3, speed: -CONFIG.maxReverseSpeed }, sensorReadings);
  assert.equal(right.inputVector[7], -1);
  assert.ok(right.inputVector[8] > 0);
  assert.ok(right.inputVector[9] > 0);
  const left = buildObservation({ ...vehicle, y: vehicle.y - 10, angle: -0.3, speed: CONFIG.maxSpeed }, sensorReadings);
  assert.equal(left.inputVector[7], 1);
  assert.ok(left.inputVector[8] < 0);
  assert.ok(left.inputVector[9] < 0);
  assert.ok([...right.inputVector, ...left.inputVector].every((value) => Number.isFinite(value) && Math.abs(value) <= 1));
  assert.throws(() => buildObservation({ ...vehicle, speed: NaN }, sensorReadings), TypeError);
});

test("la política neuronal evita acciones simultáneas y usa la física común", () => {
  assert.deepEqual(neuralControls([0.8, 0.7, -0.5]), { throttle: 0.8, brake: 0, steering: -0.5 });
  assert.deepEqual(neuralControls([0.8, 0.8, 0.5]), { throttle: 0, brake: 0.8, steering: 0.5 });
  assert.deepEqual(neuralControls([0.1, 0.2, 0]), { throttle: 0, brake: 0, steering: 0 });
  unlockAndReset();
  setDrivingMode("neural");
  const parameters = getNeuralParameters(neuralNetwork);
  parameters[2].biases[0] = 2;
  parameters[2].biases[1] = -2;
  setNeuralParameters(neuralNetwork, parameters);
  const pose = JSON.stringify(vehicle);
  const expected = neuralControls(runNeuralNetwork(neuralNetwork, buildObservation(vehicle, sensorReadings).inputVector));
  assert.equal(JSON.stringify(vehicle), pose);
  updateSimulation(0.05);
  assert.deepEqual(currentAction, expected);
  assert.ok(!(currentAction.throttle > 0 && currentAction.brake > 0));
  assert.notEqual(vehicle.speed, 0);
  crashVehicle();
  updateSimulation(0.05);
  assert.equal(currentAction.throttle, 0);
  assert.equal(currentAction.brake, 0);
  setNow(race.resetAt);
  resetVehicle();
  assert.equal(drivingMode, "neural");
  setDrivingMode("manual");
});

test("comparación secuencial desde la misma salida registra resultados reales", () => {
  unlockAndReset();
  replaceNeuralNetwork(42);
  const modes = ["autopilot", "neural"];
  const starts = [];
  for (const mode of modes) {
    if (race.crashed) setNow(race.resetAt);
    assert.equal(startEvaluation(mode), true);
    starts.push({ ...vehicle });
    const dt = 1 / 30;
    for (let i = 0; i < 30 * (NEURAL_CONFIG.evaluationSeconds + 1) && comparison.current; i++) {
      if (!race.crashed) race.lapTime += dt * 1000;
      updateSimulation(dt);
    }
    const result = comparison.results[mode];
    assert.ok(result);
    assert.ok(result.elapsed > 0 && result.elapsed <= NEURAL_CONFIG.evaluationSeconds + dt);
    assert.ok(result.traveled >= 0 && result.progress >= 0);
    assert.ok(result.collisions === 0 || result.collisions === 1);
    console.log("COMPARACIÓN " + mode + ": progreso=" + result.progress.toFixed(1) +
      " u, recorrido=" + result.traveled.toFixed(1) + " u, tiempo=" + result.elapsed.toFixed(1) +
      " s, checkpoints=" + result.checkpoints + ", vueltas=" + result.laps + ", colisiones=" + result.collisions);
  }
  assert.deepEqual(starts[0], starts[1]);
  assert.equal(comparison.results.autopilot.laps, 1);
  assert.equal(comparison.results.autopilot.checkpoints, 8);
  assert.equal(comparison.results.neural.seed, 42);
  if (race.crashed) setNow(race.resetAt);
  resetVehicle();
  setDrivingMode("manual");
});

test("cambiar o reiniciar la red y cancelar evaluaciones conserva condiciones coherentes", () => {
  unlockAndReset();
  replaceNeuralNetwork(42);
  const original = getNeuralParameters(neuralNetwork);
  replaceNeuralNetwork(3);
  assert.notDeepEqual(getNeuralParameters(neuralNetwork), original);
  replaceNeuralNetwork(42);
  assert.deepEqual(getNeuralParameters(neuralNetwork), original);

  assert.equal(startEvaluation("neural"), true);
  replaceNeuralNetwork(3);
  assert.equal(comparison.current, null);
  assert.equal(startEvaluation("neural"), true);
  setDrivingMode("manual");
  assert.equal(comparison.current, null);
  assert.equal(startEvaluation("autopilot"), true);
  assert.equal(resetVehicle(), true);
  assert.equal(comparison.current, null);

  crashVehicle();
  assert.equal(startEvaluation("neural"), false);
  assert.equal(race.crashed, true);
  setNow(race.resetAt);
  assert.equal(startEvaluation("neural"), true);
  assert.equal(race.crashed, false);
  assert.equal(drivingMode, "neural");
  resetVehicle();
  replaceNeuralNetwork(42);
  setDrivingMode("manual");
});

test("la evaluación neuronal móvil es comparable a 30 y 60 Hz", () => {
  const results = [];
  for (const frequency of [30, 60]) {
    unlockAndReset();
    replaceNeuralNetwork(3);
    assert.equal(startEvaluation("neural"), true);
    const dt = 1 / frequency;
    for (let i = 0; i < frequency * (NEURAL_CONFIG.evaluationSeconds + 1) && comparison.current; i++) {
      updateSimulation(dt);
    }
    results.push(comparison.results.neural);
  }
  assert.equal(results[0].collisions, 1);
  assert.equal(results[1].collisions, 1);
  assert.ok(Math.abs(results[0].elapsed - results[1].elapsed) < 0.1);
  assert.ok(Math.abs(results[0].traveled - results[1].traveled) < 5);
  assert.ok(Math.abs(results[0].progress - results[1].progress) < 5);
  if (race.crashed) setNow(race.resetAt);
  resetVehicle();
  replaceNeuralNetwork(42);
  setDrivingMode("manual");
});

test("población reproducible y redes independientes", () => {
  const first = createTrainer({ populationSize: 10, generations: 2, seed: 12 });
  const second = createTrainer({ populationSize: 10, generations: 2, seed: 12 });
  assert.equal(first.population.length, 10);
  assert.equal(new Set(first.population.map((item) => item.id)).size, 10);
  assert.deepEqual(getNeuralParameters(first.population[0].network), getNeuralParameters(second.population[0].network));
  const other = JSON.stringify(getNeuralParameters(first.population[1].network));
  first.population[0].network.layers[0].weights[0][0] += 1;
  assert.equal(JSON.stringify(getNeuralParameters(first.population[1].network)), other);
  assert.throws(() => createTrainer({ populationSize: 4 }), RangeError);
});

test("fitness premia progreso válido y una vuelta, sin premiar inmovilidad", () => {
  const stationary = { progress: 0, checkpoints: 0, laps: 0, elapsed: 45, collisions: 0, stagnated: true };
  assert.ok(calculateFitness(stationary) <= 0);
  assert.ok(calculateFitness({ ...stationary, progress: 100, stagnated: false }) > calculateFitness(stationary));
  assert.equal(calculateFitness({ ...stationary, traveled: 10000 }), calculateFitness(stationary));
  assert.ok(calculateFitness({ ...stationary, progress: geometry.length, checkpoints: 8, laps: 1 }) >
    calculateFitness({ ...stationary, progress: geometry.length, checkpoints: 8, laps: 0, elapsed: 0, stagnated: false }));
  assert.ok(calculateFitness({ ...stationary, progress: 100, elapsed: 5 }) >
    calculateFitness({ ...stationary, progress: 100, elapsed: 40 }));
});

test("evaluación fija independiente y reproducible sin Canvas", () => {
  const config = validateGeneticConfig({ stagnationSeconds: 1 });
  function run() {
    const evaluation = createEvaluation(createNeuralNetwork(42), config);
    while (!evaluation.done) stepEvaluation(evaluation);
    return evaluation.result;
  }
  assert.deepEqual(run(), run());
  assert.equal(run().progress, 0);
});

test("la evaluación evolutiva comparte la física y el progreso del vehículo visible", () => {
  unlockAndReset();
  replaceNeuralNetwork(3);
  setDrivingMode("neural");
  race.laps = 0;
  const evaluation = createEvaluation(cloneNeuralNetwork(neuralNetwork), validateGeneticConfig({}));
  for (let i = 0; i < 100 && !evaluation.done; i++) {
    race.lapTime += GENETIC_STEP * 1000;
    updateSimulation(GENETIC_STEP);
    stepEvaluation(evaluation);
    assert.ok(Math.abs(vehicle.x - evaluation.vehicle.x) < 1e-9);
    assert.ok(Math.abs(vehicle.y - evaluation.vehicle.y) < 1e-9);
    assert.equal(race.distance, evaluation.race.distance);
    assert.equal(race.nextCheckpoint, evaluation.race.nextCheckpoint);
  }
  unlockAndReset();
  setDrivingMode("manual");
  replaceNeuralNetwork(42);
});

test("retroceder no acumula progreso válido ni checkpoints", () => {
  const network = createNeuralNetwork(1);
  const parameters = getNeuralParameters(network);
  for (const layer of parameters) {
    layer.weights.forEach((row) => row.fill(0));
    layer.biases.fill(0);
  }
  parameters[2].biases[0] = -10;
  parameters[2].biases[1] = 10;
  setNeuralParameters(network, parameters);
  const evaluation = createEvaluation(network, validateGeneticConfig({ stagnationSeconds: 2 }));
  while (!evaluation.done) stepEvaluation(evaluation);
  assert.equal(evaluation.result.progress, 0);
  assert.equal(evaluation.result.checkpoints, 0);
  assert.ok(evaluation.result.fitness <= 0);
});

test("torneo, cruce, mutación y elitismo preservan invariantes", () => {
  const trainer = createTrainer({ populationSize: 10, generations: 2, seed: 3 });
  trainer.population.forEach((item, index) => { item.fitness = index; });
  const parents = trainer.population.slice(0, 2).map((item) => JSON.stringify(getNeuralParameters(item.network)));
  const child = crossoverNetworks(trainer.population[0].network, trainer.population[1].network, trainer.random);
  mutateNetwork(child, 1, 0.15, trainer.random);
  assert.ok(getNeuralParameters(child).flatMap((layer) => [...layer.biases, ...layer.weights.flat()]).every(Number.isFinite));
  assert.deepEqual(trainer.population.slice(0, 2).map((item) => JSON.stringify(getNeuralParameters(item.network))), parents);
  let total = 0;
  for (let i = 0; i < 1000; i++) total += tournamentSelection(trainer.population, 5, trainer.random).fitness;
  assert.ok(total / 1000 > 6);
  const elites = trainer.population.slice(5).reverse().map((item) => JSON.stringify(getNeuralParameters(item.network)));
  advanceGeneration(trainer);
  assert.equal(trainer.generation, 2);
  assert.equal(trainer.population.length, 10);
  assert.deepEqual(trainer.population.slice(0, 5).map((item) => JSON.stringify(getNeuralParameters(item.network))), elites);
  trainer.population[0].network.layers[0].weights[0][0] += 1;
  assert.equal(JSON.stringify(getNeuralParameters(trainer.population[1].network)), elites[1]);
});

test("pausa, reanudación, generaciones y exportación conservan el mejor modelo", () => {
  const trainer = createTrainer({ populationSize: 6, generations: 2, seed: 42, stagnationSeconds: 1, maxSeconds: 2 });
  trainer.status = "paused";
  assert.equal(stepTrainer(trainer), false);
  assert.equal(trainer.evaluation, null);
  trainer.status = "running";
  while (trainer.status === "running") stepTrainer(trainer);
  assert.equal(trainer.status, "completed");
  assert.equal(trainer.history.length, 2);
  const saved = exportTrainingSnapshot(trainer);
  const restored = importTrainingSnapshot(saved);
  assert.deepEqual(getNeuralParameters(restored.best.network), getNeuralParameters(trainer.best.network));
  assert.equal(restored.generation, 2);
  const invalid = JSON.parse(saved);
  invalid.best.network.architecture[0] = 9;
  assert.throws(() => importTrainingSnapshot(JSON.stringify(invalid)), TypeError);
  const invalidStats = JSON.parse(saved);
  invalidStats.best.checkpoints = 99;
  assert.throws(() => importTrainingSnapshot(JSON.stringify(invalidStats)), TypeError);
  const missingConfig = JSON.parse(saved);
  delete missingConfig.config.seed;
  assert.throws(() => importTrainingSnapshot(JSON.stringify(missingConfig)), TypeError);
});

test("pausar a mitad de evaluación no altera el resultado evolutivo reproducible", () => {
  const options = { populationSize: 6, generations: 2, seed: 19, stagnationSeconds: 1, maxSeconds: 2 };
  const uninterrupted = createTrainer(options);
  const paused = createTrainer(options);
  for (let i = 0; i < 30; i++) stepTrainer(paused);
  paused.status = "paused";
  for (let i = 0; i < 20; i++) stepTrainer(paused);
  paused.status = "running";
  while (paused.status === "running") stepTrainer(paused);
  while (uninterrupted.status === "running") stepTrainer(uninterrupted);
  assert.deepEqual(paused.history, uninterrupted.history);
  assert.deepEqual(getNeuralParameters(paused.best.network), getNeuralParameters(uninterrupted.best.network));
});
`, sandbox, { filename: "script.js and tests.js" });
