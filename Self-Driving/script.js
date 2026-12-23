"use strict";

const canvas = document.getElementById("simulation");
const context = canvas.getContext("2d");
const speedElement = document.getElementById("speed");
const headingElement = document.getElementById("heading");
const gaugeProgress = document.getElementById("gauge-progress");
const resetButton = document.getElementById("reset");
const crashMessage = document.getElementById("crash-message");
const crashInstruction = document.getElementById("crash-instruction");
const statusElement = document.getElementById("vehicle-status");
const statusText = document.getElementById("status-text");
const progressElement = document.getElementById("lap-progress");
const progressFill = document.getElementById("progress-fill");
const progressBar = document.querySelector(".progress-track");
const distanceElement = document.getElementById("lap-distance");
const checkpointElement = document.getElementById("checkpoint-count");
const lapElement = document.getElementById("lap-count");
const lapTimeElement = document.getElementById("lap-time");
const bestLapElement = document.getElementById("best-lap");
const sensorToggle = document.getElementById("show-sensors");
const sensorReadingsElement = document.getElementById("sensor-readings");
const sensorRangeElement = document.getElementById("sensor-range");
const sensorNearestElement = document.getElementById("sensor-nearest");
const sensorProximityElement = document.getElementById("sensor-proximity");
const modeSelector = document.getElementById("driving-mode");
const currentModeElement = document.getElementById("current-mode");
const headingModeElement = document.getElementById("heading-mode");
const trackModeElement = document.getElementById("track-mode");
const pilotStatusElement = document.getElementById("pilot-status");
const pilotDecisionElement = document.getElementById("pilot-decision");
const targetSpeedElement = document.getElementById("target-speed");
const throttleElement = document.getElementById("requested-throttle");
const brakeElement = document.getElementById("requested-brake");
const steeringElement = document.getElementById("requested-steering");
const frontDistanceElement = document.getElementById("front-distance");
const neuralCanvas = document.getElementById("network-canvas");
const neuralContext = neuralCanvas.getContext("2d");
const networkPanel = document.getElementById("network-panel");
const neuralSeedInput = document.getElementById("neural-seed");
const activeSeedElement = document.getElementById("active-seed");
const neuralMessage = document.getElementById("neural-message");
const evaluationStatus = document.getElementById("evaluation-status");
const evaluationResults = {
  autopilot: document.getElementById("result-autopilot"),
  neural: document.getElementById("result-neural")
};
let showSensors = true;
let sensorReadings = [];
let lastSensorTelemetryTime = -Infinity;
let lastSensorTelemetryContent = "";
const vehicle = { x: circuit.spawn.x, y: circuit.spawn.y, angle: circuit.spawn.angle, speed: 0 };
const race = { nextCheckpoint: 0, distance: 0, laps: 0, lapTime: 0, bestLap: null, crashed: false, resetAt: 0 };
let drivingMode = "manual";
let autopilotState = { steering: 0 };
let currentAction = { throttle: 0, brake: 0, steering: 0 };
let targetSpeed = null;
let neuralNetwork = createNeuralNetwork(NEURAL_CONFIG.defaultSeed);
let neuralModelLabel = "Sin entrenar";
let neuralOutput = [0, 0, 0];
let lastNetworkRender = -Infinity;
const comparison = { current: null, results: { autopilot: null, neural: null } };
const keys = new Set();
const pointers = new Map();
const keyControls = {
  ArrowUp: "forward", KeyW: "forward",
  ArrowDown: "reverse", KeyS: "reverse",
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right"
};
// Controls keep keyboard and individual pointer inputs independent.
function isPressed(control) {
  for (const key of keys) {
    if (keyControls[key] === control) return true;
  }
  for (const pressed of pointers.values()) {
    if (pressed === control) return true;
  }
  return false;
}

function clearInputs() {
  keys.clear();
  pointers.clear();
  document.querySelectorAll(".touch-button").forEach((button) => button.classList.remove("pressed"));
}

function readManualControls() {
  return {
    throttle: Number(isPressed("forward")),
    brake: Number(isPressed("reverse")),
    steering: Number(isPressed("right")) - Number(isPressed("left"))
  };
}

function setDrivingMode(mode) {
  if (mode !== "manual" && mode !== "autopilot" && mode !== "neural") throw new RangeError("Modo de conducción desconocido.");
  cancelEvaluation();
  drivingMode = mode;
  modeSelector.value = mode;
  clearInputs();
  document.querySelectorAll(".touch-button").forEach((button) => { button.disabled = mode !== "manual"; });
  autopilotState = { steering: 0 };
  currentAction = { throttle: 0, brake: 0, steering: 0 };
  targetSpeed = null;
  updateTelemetry();
}

function resetVehicle() {
  if (race.crashed && performance.now() < race.resetAt) return false;
  cancelEvaluation();
  vehicle.x = circuit.spawn.x;
  vehicle.y = circuit.spawn.y;
  vehicle.angle = circuit.spawn.angle;
  vehicle.speed = 0;
  race.crashed = false;
  race.resetAt = 0;
  race.nextCheckpoint = 0;
  race.distance = relativeDistance(vehicle);
  race.lapTime = 0;
  previousTime = null;
  clearInputs();
  autopilotState = { steering: 0 };
  currentAction = { throttle: 0, brake: 0, steering: 0 };
  targetSpeed = null;
  sensorReadings = calculateSensorReadings(vehicle, geometry);
  neuralOutput = runNeuralNetwork(neuralNetwork, buildObservation(vehicle, sensorReadings).inputVector);
  updateSensorTelemetry(true);
  updateTelemetry();
  return true;
}

function cancelEvaluation() {
  if (!comparison.current) return;
  comparison.current = null;
  evaluationStatus.textContent = "Evaluación cancelada; inicia una nueva prueba.";
}

function replaceNeuralNetwork(seed) {
  validateNeuralSeed(seed);
  if (comparison.current && comparison.current.mode === "neural") cancelEvaluation();
  neuralNetwork = createNeuralNetwork(seed);
  setNeuralModelLabel("Sin entrenar");
  neuralOutput = runNeuralNetwork(neuralNetwork, buildObservation(vehicle, sensorReadings).inputVector);
  currentAction = { throttle: 0, brake: 0, steering: 0 };
  activeSeedElement.textContent = seed;
  neuralSeedInput.value = seed;
  neuralMessage.textContent = `Red sin entrenar creada con la semilla ${seed}.`;
  lastNetworkRender = -Infinity;
}

function setNeuralModelLabel(label) {
  neuralModelLabel = label;
  document.getElementById("model-badge").textContent = label.toUpperCase();
  document.getElementById("network-status").textContent = label.toUpperCase();
  document.getElementById("neural-option").textContent = `Red neuronal · ${label.toLowerCase()}`;
}

function startEvaluation(mode) {
  if (mode !== "autopilot" && mode !== "neural") throw new RangeError("Controlador de evaluación desconocido.");
  if (!resetVehicle()) {
    evaluationStatus.textContent = "Espera a que termine el bloqueo antes de iniciar la evaluación.";
    return false;
  }
  setDrivingMode(mode);
  comparison.current = {
    mode, seed: mode === "neural" ? neuralNetwork.seed : null,
    elapsed: 0, traveled: 0, initialLaps: race.laps, lastDisplayedSecond: -1
  };
  evaluationStatus.textContent = `Evaluando ${mode === "neural" ? "red neuronal" : "piloto por reglas"} desde la salida.`;
  return true;
}

function updateEvaluation(dt, previousPosition) {
  const run = comparison.current;
  if (!run || dt <= 0) return;
  run.elapsed += dt;
  run.traveled += Math.hypot(vehicle.x - previousPosition.x, vehicle.y - previousPosition.y);
  const laps = race.laps - run.initialLaps;
  const elapsedSecond = Math.floor(run.elapsed);
  if (elapsedSecond !== run.lastDisplayedSecond) {
    run.lastDisplayedSecond = elapsedSecond;
    evaluationStatus.textContent = `Evaluando ${run.mode === "neural" ? "red neuronal" : "reglas"}: ${elapsedSecond} / ${NEURAL_CONFIG.evaluationSeconds} s simulados.`;
  }
  if (!race.crashed && laps < 1 && run.elapsed < NEURAL_CONFIG.evaluationSeconds) return;
  const result = {
    seed: run.seed, elapsed: run.elapsed, traveled: run.traveled,
    progress: laps * geometry.length + race.distance,
    checkpoints: laps * checkpoints.length + race.nextCheckpoint,
    laps, collisions: Number(race.crashed)
  };
  comparison.results[run.mode] = result;
  comparison.current = null;
  evaluationResults[run.mode].textContent =
    `${run.mode === "neural" ? `Semilla: ${result.seed}\n` : ""}` +
    `Progreso válido: ${result.progress.toFixed(1)} u\nDistancia recorrida: ${result.traveled.toFixed(1)} u\n` +
    `Tiempo simulado: ${result.elapsed.toFixed(1)} s\nCheckpoints: ${result.checkpoints} / ${checkpoints.length}\n` +
    `Vueltas: ${result.laps} · Colisiones: ${result.collisions}`;
  evaluationStatus.textContent = race.crashed
    ? "Prueba finalizada por colisión; espera y reinicia manualmente."
    : "Prueba finalizada; el vehículo continúa en el modo elegido.";
}

window.addEventListener("keydown", (event) => {
  if (event.target && (event.target.tagName === "INPUT" || event.target.tagName === "SELECT" || event.target.tagName === "TEXTAREA")) return;
  if ((event.target === modeSelector || event.target === neuralSeedInput) && event.code.startsWith("Arrow")) return;
  if (event.target === neuralSeedInput) return;
  if (keyControls[event.code]) {
    event.preventDefault();
    if (!race.crashed && drivingMode === "manual" && (!event.repeat || keys.has(event.code))) keys.add(event.code);
  } else if (event.code === "KeyR" && !event.repeat) {
    resetVehicle();
  }
});
window.addEventListener("keyup", (event) => keys.delete(event.code));
window.addEventListener("blur", clearInputs);
sensorToggle.addEventListener("change", () => { showSensors = sensorToggle.checked; });
modeSelector.addEventListener("change", () => setDrivingMode(modeSelector.value));
resetButton.addEventListener("click", resetVehicle);
document.getElementById("create-network").addEventListener("click", () => {
  const text = neuralSeedInput.value.trim();
  const seed = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    neuralMessage.textContent = "Introduce una semilla entera entre 0 y 4294967295.";
    return;
  }
  replaceNeuralNetwork(seed);
});
document.getElementById("reset-network").addEventListener("click", () => replaceNeuralNetwork(neuralNetwork.seed));
document.getElementById("evaluate-autopilot").addEventListener("click", () => startEvaluation("autopilot"));
document.getElementById("evaluate-neural").addEventListener("click", () => startEvaluation("neural"));
document.querySelectorAll("[data-control]").forEach((button) => {
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (![...pointers.values()].includes(button.dataset.control)) button.classList.remove("pressed");
  };
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (race.crashed || drivingMode !== "manual") return;
    button.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, button.dataset.control);
    button.classList.add("pressed");
  });
  button.addEventListener("pointerup", release);
  button.addEventListener("pointercancel", release);
  button.addEventListener("lostpointercapture", release);
});

function crashVehicle() {
  vehicle.speed = 0;
  race.crashed = true;
  race.resetAt = performance.now() + CONFIG.crashLockMs;
  autopilotState = { steering: 0 };
  currentAction = { throttle: 0, brake: 0, steering: 0 };
  targetSpeed = null;
  clearInputs();
  updateTelemetry();
}

function updateRaceSegment(from, to) {
  advanceRace(race, from, to);
}

function updatePhysics(dt, action = readManualControls()) {
  advancePhysics(vehicle, race, dt, action, crashVehicle);
}

function resizeCanvas() {
  const bounds = canvas.getBoundingClientRect();
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(bounds.width * pixelRatio);
  canvas.height = Math.round(bounds.height * pixelRatio);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// Each visual road layer is derived from the same closed centerline.
function strokeCircuit(width, color, dash = []) {
  context.lineWidth = width;
  context.strokeStyle = color;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.setLineDash(dash);
  context.stroke(geometry.path);
  context.setLineDash([]);
}

function drawCircuit() {
  context.fillStyle = "#102725";
  context.fillRect(0, 0, CONFIG.worldWidth, CONFIG.worldHeight);

  context.strokeStyle = "#19332f";
  context.lineWidth = 1;
  for (let x = 0; x <= CONFIG.worldWidth; x += 60) {
    context.beginPath(); context.moveTo(x, 0); context.lineTo(x, CONFIG.worldHeight); context.stroke();
  }
  for (let y = 0; y <= CONFIG.worldHeight; y += 60) {
    context.beginPath(); context.moveTo(0, y); context.lineTo(CONFIG.worldWidth, y); context.stroke();
  }

  strokeCircuit(circuit.roadWidth + 32, "#0b1d1d");
  strokeCircuit(circuit.roadWidth + 15, "#78908b");
  strokeCircuit(circuit.roadWidth + 9, "#d0dad0");
  strokeCircuit(circuit.roadWidth + 1, "#b55252", [18, 18]);
  strokeCircuit(circuit.roadWidth - 8, "#303c40");
  strokeCircuit(circuit.roadWidth - 20, "#374348");
  strokeCircuit(2, "#91a4a180", [14, 18]);

  for (const [index, gate] of checkpoints.entries()) {
    context.save();
    context.translate(gate.x, gate.y);
    context.rotate(Math.atan2(gate.ty, gate.tx));
    context.strokeStyle = index < race.nextCheckpoint ? "#56e2d652" : "#b2e8eb45";
    context.lineWidth = 2;
    context.setLineDash([6, 8]);
    context.beginPath();
    context.moveTo(0, -geometry.roadRadius + 5);
    context.lineTo(0, geometry.roadRadius - 5);
    context.stroke();
    context.restore();
  }

  context.save();
  context.translate(finishGate.x, finishGate.y);
  context.rotate(Math.atan2(finishGate.ty, finishGate.tx));
  const square = 10;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 12; col++) {
      context.fillStyle = (row + col) % 2 === 0 ? "#edf4ea" : "#1d292c";
      context.fillRect((row - 1) * square, (col - 6) * square, square, square);
    }
  }
  context.restore();

  context.fillStyle = "#77918b";
  context.font = "bold 12px Segoe UI, sans-serif";
  context.letterSpacing = "2px";
  context.fillText("START / FINISH", 305, 633);
}

function drawVehicle() {
  context.save();
  context.translate(vehicle.x, vehicle.y);
  context.rotate(vehicle.angle);
  context.fillStyle = "#080f13aa";
  context.beginPath();
  context.ellipse(2, 4, 24, 14, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#111a1e";
  context.fillRect(-15, -15, 9, 5);
  context.fillRect(9, -15, 9, 5);
  context.fillRect(-15, 10, 9, 5);
  context.fillRect(9, 10, 9, 5);
  context.fillStyle = "#3bdde4";
  context.beginPath();
  context.roundRect(-22, -11, 44, 22, [6, 9, 9, 6]);
  context.fill();
  context.fillStyle = "#a9f7f3";
  context.fillRect(17, -8, 3, 4);
  context.fillRect(17, 4, 3, 4);
  context.fillStyle = "#ff7971";
  context.fillRect(-21, -8, 3, 4);
  context.fillRect(-21, 4, 3, 4);
  context.fillStyle = "#173b46";
  context.beginPath();
  context.moveTo(8, -8); context.lineTo(12, -6); context.lineTo(12, 6); context.lineTo(8, 8);
  context.closePath(); context.fill();
  context.fillStyle = "#286773";
  context.beginPath();
  context.roundRect(-11, -8, 17, 16, 3);
  context.fill();
  if (race.crashed) {
    context.strokeStyle = "#ff9f87";
    context.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      context.beginPath();
      context.moveTo(Math.cos(angle) * 29, Math.sin(angle) * 25);
      context.lineTo(Math.cos(angle) * 40, Math.sin(angle) * 34);
      context.stroke();
    }
  }
  context.restore();
}

function drawSensors(readings) {
  context.save();
  context.lineWidth = 2;
  for (const reading of readings) {
    const x = reading.origin.x + reading.direction.x * reading.distance;
    const y = reading.origin.y + reading.direction.y * reading.distance;
    context.strokeStyle = reading.detected ? "#5af1efc9" : "#6babb750";
    context.setLineDash(reading.detected ? [] : [5, 7]);
    context.beginPath();
    context.moveTo(reading.origin.x, reading.origin.y);
    context.lineTo(x, y);
    context.stroke();
    if (reading.detected) {
      context.fillStyle = "#ff7971";
      context.beginPath();
      context.arc(x, y, 4, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.restore();
}

function drawNeuralNetwork(now) {
  if (!networkPanel.open || now - lastNetworkRender < NEURAL_CONFIG.visualizationIntervalMs) return;
  lastNetworkRender = now;
  const width = neuralCanvas.width;
  const height = neuralCanvas.height;
  const layerX = [90, 320, 550, 770];
  const nodeY = (layer, index) => 48 + index * 224 / (NEURAL_ARCHITECTURE[layer] - 1);
  neuralContext.clearRect(0, 0, width, height);
  neuralContext.font = "11px Segoe UI, sans-serif";
  neuralContext.textAlign = "center";
  neuralContext.fillStyle = "#819aa8";
  ["ENTRADAS", "OCULTA 1", "OCULTA 2", "SALIDAS"].forEach((label, index) => {
    neuralContext.fillText(label, layerX[index], 20);
  });
  neuralNetwork.layers.forEach((layer, layerIndex) => {
    for (let output = 0; output < layer.weights.length; output++) {
      for (let input = 0; input < layer.weights[output].length; input++) {
        const weight = layer.weights[output][input];
        const alpha = Math.min(0.6, 0.08 + Math.abs(weight) * 0.8);
        neuralContext.strokeStyle = weight >= 0 ? `rgba(70, 224, 232, ${alpha})` : `rgba(255, 104, 100, ${alpha})`;
        neuralContext.lineWidth = 0.5 + Math.min(1.2, Math.abs(weight) * 1.5);
        neuralContext.beginPath();
        neuralContext.moveTo(layerX[layerIndex], nodeY(layerIndex, input));
        neuralContext.lineTo(layerX[layerIndex + 1], nodeY(layerIndex + 1, output));
        neuralContext.stroke();
      }
    }
  });
  neuralNetwork.activations.forEach((layer, layerIndex) => {
    for (let index = 0; index < layer.length; index++) {
      const value = layer[index];
      const alpha = 0.25 + 0.75 * Math.min(1, Math.abs(value));
      neuralContext.fillStyle = value >= 0 ? `rgba(81, 233, 235, ${alpha})` : `rgba(255, 112, 103, ${alpha})`;
      neuralContext.beginPath();
      neuralContext.arc(layerX[layerIndex], nodeY(layerIndex, index), 5, 0, Math.PI * 2);
      neuralContext.fill();
    }
  });
  neuralContext.fillStyle = "#9bb6c1";
  neuralContext.textAlign = "right";
  ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "VEL", "ÁNG", "LAT"].forEach((label, index) => {
    neuralContext.fillText(label, layerX[0] - 12, nodeY(0, index) + 4);
  });
  neuralContext.textAlign = "left";
  ["ACEL.", "FRENO", "GIRO"].forEach((label, index) => {
    neuralContext.fillText(label, layerX[3] + 12, nodeY(3, index) + 4);
  });
}

function updateSensorTelemetry(force = false) {
  const now = performance.now();
  if (!force && now - lastSensorTelemetryTime < 100) return;
  lastSensorTelemetryTime = now;
  const hits = sensorReadings.filter((reading) => reading.detected);
  const nearest = hits.reduce((best, reading) => !best || reading.distance < best.distance - GEOMETRY_EPSILON ? reading : best, null);
  const proximity = !nearest || nearest.distance > SENSOR_CONFIG.cautionDistance
    ? { text: "Libre", className: "proximity-free" }
    : nearest.distance < SENSOR_CONFIG.dangerDistance
      ? { text: "Peligro", className: "proximity-danger" }
      : { text: "Precaución", className: "proximity-caution" };
  const rows = sensorReadings.map((reading) => {
    const value = reading.detected ? `${reading.distance.toFixed(1)} u` : `MÁX. ${SENSOR_CONFIG.maxDistance} u`;
    return `<div class="sensor-reading"><span>${reading.id}</span><strong${reading.detected ? "" : ' class="sensor-no-hit"'}>${value}</strong></div>`;
  }).join("");
  const closest = nearest ? `${nearest.id} · ${nearest.distance.toFixed(1)} u` : "Sin detección";
  const content = `${rows}|${SENSOR_CONFIG.maxDistance}|${closest}|${proximity.className}`;
  if (force || content !== lastSensorTelemetryContent) {
    sensorReadingsElement.innerHTML = rows;
    sensorRangeElement.textContent = `${SENSOR_CONFIG.maxDistance} u`;
    sensorNearestElement.textContent = closest;
    sensorProximityElement.textContent = proximity.text;
    sensorProximityElement.className = proximity.className;
    lastSensorTelemetryContent = content;
  }
}

function formatTime(milliseconds) {
  const centiseconds = Math.floor(milliseconds / 10);
  const minutes = Math.floor(centiseconds / 6000);
  const seconds = Math.floor(centiseconds / 100) % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds % 100).padStart(2, "0")}`;
}

function updateTelemetry() {
  const displayedSpeed = Math.round(Math.abs(vehicle.speed) * CONFIG.speedDisplayFactor);
  const heading = Math.round((vehicle.angle * 180 / Math.PI + 360) % 360) % 360;
  const percentage = Math.min(100, Math.max(0, race.distance / geometry.length * 100));
  const locked = race.crashed && performance.now() < race.resetAt;
  const automatic = drivingMode !== "manual";
  const modeName = drivingMode === "neural" ? "Red neuronal" : automatic ? "Piloto automático" : "Manual";
  speedElement.textContent = displayedSpeed;
  headingElement.textContent = `${heading}°`;
  gaugeProgress.style.strokeDasharray = `${Math.abs(vehicle.speed) / CONFIG.maxSpeed * 100} 100`;
  statusElement.className = race.crashed ? "crashed" : "manual";
  statusText.textContent = race.crashed ? "Accidentado" : modeName;
  currentModeElement.textContent = modeName;
  headingModeElement.textContent = drivingMode === "neural" ? `RED NEURONAL · ${neuralModelLabel.toUpperCase()}` : automatic ? "PILOTO AUTOMÁTICO" : "CONDUCCIÓN MANUAL";
  trackModeElement.textContent = drivingMode === "neural" ? neuralModelLabel.toUpperCase() : automatic ? "PILOTO AUTOMÁTICO" : "MODO MANUAL";
  pilotStatusElement.textContent = race.crashed ? "Detenido por accidente" : drivingMode === "neural" ? `Activo · ${neuralModelLabel.toLowerCase()}` : automatic ? "Activo" : "En espera";
  targetSpeedElement.textContent = targetSpeed === null ? "—" : `${Math.round(targetSpeed * CONFIG.speedDisplayFactor)} km/h`;
  throttleElement.textContent = `${Math.round(currentAction.throttle * 100)}%`;
  brakeElement.textContent = `${Math.round(currentAction.brake * 100)}%`;
  steeringElement.textContent = `${Math.round(currentAction.steering * 100)}%`;
  const front = sensorReadings[3];
  frontDistanceElement.textContent = front ? (front.detected ? `${front.distance.toFixed(1)} u` : `MÁX. ${SENSOR_CONFIG.maxDistance} u`) : "—";
  const movement = currentAction.brake > 0.02 ? "Frenando" : currentAction.throttle > 0.02 ? "Acelerando" : "Manteniendo velocidad";
  const direction = currentAction.steering < -0.05 ? "Corrigiendo izquierda" : currentAction.steering > 0.05 ? "Corrigiendo derecha" : "Manteniendo trayectoria";
  pilotDecisionElement.textContent = race.crashed ? "Detenido por accidente" : automatic ? `${movement} · ${direction}` : "Control manual";
  crashMessage.hidden = !race.crashed;
  crashInstruction.textContent = locked ? "Controles bloqueados temporalmente." : "Pulsa R o usa el botón para reiniciar.";
  resetButton.disabled = locked;
  progressElement.textContent = `${percentage.toFixed(1)}%`;
  progressFill.style.width = `${percentage}%`;
  progressBar.setAttribute("aria-valuenow", percentage.toFixed(1));
  distanceElement.textContent = `${Math.round(race.distance)} u`;
  checkpointElement.textContent = `${race.nextCheckpoint} / ${checkpoints.length}`;
  lapElement.textContent = race.laps;
  lapTimeElement.textContent = formatTime(race.lapTime);
  bestLapElement.textContent = race.bestLap === null ? "--:--.--" : formatTime(race.bestLap);
}

function updateSimulation(dt) {
  const observation = buildObservation(vehicle, sensorReadings);
  neuralOutput = runNeuralNetwork(neuralNetwork, observation.inputVector);
  const previousPosition = { x: vehicle.x, y: vehicle.y };
  if (race.crashed) {
    currentAction = { throttle: 0, brake: 0, steering: 0 };
    targetSpeed = null;
  } else {
    if (drivingMode === "autopilot") {
      const decision = calculateAutopilot(observation, autopilotState, dt);
      currentAction = decision.action;
      targetSpeed = decision.targetSpeed;
    } else if (drivingMode === "neural") {
      currentAction = neuralControls(neuralOutput);
      targetSpeed = null;
    } else {
      currentAction = readManualControls();
      targetSpeed = null;
    }
    updatePhysics(dt, currentAction);
  }
  updateEvaluation(dt, previousPosition);
  sensorReadings = calculateSensorReadings(vehicle, geometry);
}

function render() {
  const scale = Math.min(canvas.width / CONFIG.worldWidth, canvas.height / CONFIG.worldHeight);
  const offsetX = (canvas.width - CONFIG.worldWidth * scale) / 2;
  const offsetY = (canvas.height - CONFIG.worldHeight * scale) / 2;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "#102725";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.setTransform(scale, 0, 0, scale, offsetX, offsetY);
  drawCircuit();
  if (showSensors) drawSensors(sensorReadings);
  drawVehicle();
  updateTelemetry();
  updateSensorTelemetry();
  drawNeuralNetwork(performance.now());
}

// Main loop.
let previousTime = null;
function frame(time) {
  const dt = previousTime === null ? 0 : Math.min((time - previousTime) / 1000, CONFIG.maxDeltaTime);
  if (previousTime !== null && !race.crashed) race.lapTime += Math.max(0, time - previousTime);
  previousTime = time;
  updateSimulation(dt);
  render();
  requestAnimationFrame(frame);
}
resetVehicle();
requestAnimationFrame(frame);
