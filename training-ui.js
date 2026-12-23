"use strict";

const trainingFields = {
  populationSize: document.getElementById("training-population"),
  generations: document.getElementById("training-generations"),
  mutationProbability: document.getElementById("training-probability"),
  mutationSigma: document.getElementById("training-sigma"),
  seed: document.getElementById("training-seed")
};
const trainingStatus = document.getElementById("training-status");
const trainingButtons = Object.fromEntries(["start", "pause", "resume", "stop", "reset", "activate", "export"]
  .map((name) => [name, document.getElementById(`training-${name}`)]));
const trainingChart = document.getElementById("training-chart");
let trainingWorker = null;
let trainingState = "idle";
let trainingSnapshot = null;

function updateTrainingButtons() {
  trainingButtons.start.disabled = trainingState === "running" || trainingState === "paused";
  trainingButtons.pause.disabled = trainingState !== "running";
  trainingButtons.resume.disabled = trainingState !== "paused";
  trainingButtons.stop.disabled = trainingState !== "running" && trainingState !== "paused";
  trainingButtons.activate.disabled = !trainingSnapshot;
  trainingButtons.export.disabled = !trainingSnapshot;
  for (const field of Object.values(trainingFields)) field.disabled = trainingState === "running" || trainingState === "paused";
}

function readTrainingConfig() {
  const values = {};
  for (const [key, element] of Object.entries(trainingFields)) {
    if (!element.value.trim()) throw new TypeError(`Completa el campo ${key}.`);
    values[key] = Number(element.value);
  }
  return validateGeneticConfig(values);
}

function drawTrainingChart(history) {
  const ctx = trainingChart.getContext("2d");
  const width = trainingChart.width;
  const height = trainingChart.height;
  ctx.clearRect(0, 0, width, height);
  if (!history.length) return;
  const series = [
    { key: "bestFitness", color: "#51e9eb" },
    { key: "averageFitness", color: "#5691ff" },
    { key: "bestProgress", color: "#65df9c" },
    { key: "completed", color: "#f3c76e" }
  ];
  for (const { key, color } of series) {
    const values = history.map((entry) => entry[key]);
    const min = Math.min(0, ...values);
    const max = Math.max(1, ...values);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    values.forEach((value, i) => {
      const x = 20 + i * (width - 40) / Math.max(1, values.length - 1);
      const y = height - 20 - (value - min) / (max - min) * (height - 40);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    if (values.length === 1) ctx.lineTo(22, height - 20 - (values[0] - min) / (max - min) * (height - 40));
    ctx.stroke();
  }
}

function displayTraining(message) {
  trainingState = message.status;
  if (message.snapshot) trainingSnapshot = message.snapshot;
  const set = (id, value) => { document.getElementById(`training-${id}`).textContent = value; };
  set("generation", message.generation);
  set("evaluated", `${message.evaluated === null ? "—" : message.evaluated} / ${message.total}`);
  set("best-fitness", message.best ? message.best.fitness.toFixed(1) : "—");
  const last = message.history[message.history.length - 1];
  set("average", message.average !== null ? message.average.toFixed(1) : last ? last.averageFitness.toFixed(1) : "—");
  set("progress", message.best ? `${message.maxProgress.toFixed(1)} u` : "—");
  set("checkpoints", message.best ? `${message.best.checkpoints} / ${checkpoints.length} · ${message.best.laps} vueltas` : "—");
  set("collisions", message.best ? message.best.collisions : "—");
  set("time", message.elapsed === null ? "—" : `${(message.elapsed / 1000).toFixed(1)} s`);
  trainingStatus.textContent = ({
    running: "Entrenamiento en segundo plano.",
    paused: "Entrenamiento pausado.",
    stopped: "Entrenamiento detenido.",
    completed: "Entrenamiento completado."
  })[message.status];
  drawTrainingChart(message.history);
  updateTrainingButtons();
}

function stopTrainingWorker() {
  if (trainingWorker) trainingWorker.terminate();
  trainingWorker = null;
}

trainingButtons.start.addEventListener("click", () => {
  let config;
  try {
    config = readTrainingConfig();
  } catch (error) {
    trainingStatus.textContent = error.message;
    return;
  }
  stopTrainingWorker();
  trainingSnapshot = null;
  drawTrainingChart([]);
  try {
    const urls = ["neural.js", "simulation.js", "genetic.js", "genetic-worker.js"]
      .map((file) => new URL(file, document.baseURI).href);
    const source = `importScripts(${urls.map((url) => JSON.stringify(url)).join(",")});`;
    const blob = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    try {
      trainingWorker = new Worker(blob);
    } finally {
      URL.revokeObjectURL(blob);
    }
    trainingWorker.onmessage = (event) => {
      if (event.data.type === "error") {
        trainingState = "error";
        trainingStatus.textContent = `Error de entrenamiento: ${event.data.message}`;
        stopTrainingWorker();
        updateTrainingButtons();
      } else if (event.data.type === "progress") {
        displayTraining(event.data);
      }
    };
    trainingWorker.onerror = (event) => {
      trainingState = "error";
      trainingStatus.textContent = `No se pudo iniciar el Web Worker: ${event.message || "error de carga"}.`;
      stopTrainingWorker();
      updateTrainingButtons();
    };
    trainingState = "running";
    trainingStatus.textContent = "Iniciando entrenamiento en segundo plano…";
    updateTrainingButtons();
    trainingWorker.postMessage({ type: "start", config });
  } catch (error) {
    trainingState = "error";
    trainingStatus.textContent = `No se pudo iniciar el Web Worker: ${error.message}`;
    stopTrainingWorker();
    updateTrainingButtons();
  }
});

for (const name of ["pause", "resume", "stop"]) {
  trainingButtons[name].addEventListener("click", () => {
    if (trainingWorker) trainingWorker.postMessage({ type: name });
  });
}
trainingButtons.reset.addEventListener("click", () => {
  stopTrainingWorker();
  trainingState = "idle";
  trainingSnapshot = null;
  trainingStatus.textContent = "Entrenamiento reiniciado; el modelo activo no se ha modificado.";
  for (const id of ["generation", "evaluated", "best-fitness", "average", "progress", "checkpoints", "collisions", "time"]) {
    document.getElementById(`training-${id}`).textContent = "—";
  }
  drawTrainingChart([]);
  updateTrainingButtons();
});
trainingButtons.activate.addEventListener("click", () => {
  if (!trainingSnapshot) return;
  const imported = importTrainingSnapshot(trainingSnapshot);
  if (comparison.current && comparison.current.mode === "neural") cancelEvaluation();
  neuralNetwork = cloneNeuralNetwork(imported.best.network);
  setNeuralModelLabel("Modelo evolutivo");
  activeSeedElement.textContent = neuralNetwork.seed;
  neuralSeedInput.value = neuralNetwork.seed;
  neuralMessage.textContent = `Modelo evolutivo activado; generación de origen ${imported.best.generation}.`;
  neuralOutput = runNeuralNetwork(neuralNetwork, buildObservation(vehicle, sensorReadings).inputVector);
  lastNetworkRender = -Infinity;
  setDrivingMode("neural");
  trainingStatus.textContent = "Mejor modelo activado. Reinicia el vehículo para observarlo desde la salida.";
});
trainingButtons.export.addEventListener("click", () => {
  if (!trainingSnapshot) return;
  const url = URL.createObjectURL(new Blob([trainingSnapshot], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "self-driving-training.json";
  link.click();
  URL.revokeObjectURL(url);
});
document.getElementById("training-import").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 2 * 1024 * 1024) throw new RangeError("El archivo supera 2 MB.");
    const text = await file.text();
    const imported = importTrainingSnapshot(text);
    stopTrainingWorker();
    for (const [key, element] of Object.entries(trainingFields)) element.value = imported.config[key];
    displayTraining({
      status: "stopped", generation: imported.generation, evaluated: imported.evaluated,
      total: imported.config.populationSize, average: imported.average, elapsed: imported.trainingMilliseconds,
      maxProgress: imported.maxProgress, history: imported.history, best: imported.best, snapshot: text
    });
    trainingStatus.textContent = `Modelo importado de la generación ${imported.generation}; selecciona Activar mejor modelo.`;
  } catch (error) {
    trainingStatus.textContent = `No se pudo importar: ${error.message}`;
  } finally {
    event.target.value = "";
  }
});
updateTrainingButtons();
