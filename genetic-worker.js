"use strict";

let trainer = null;
let activeSince = 0;
let activeMilliseconds = 0;
let lastReport = 0;
const queue = new MessageChannel();
queue.port1.onmessage = runBatch;

function report(force = false) {
  const now = performance.now();
  if (!force && now - lastReport < 150) return;
  lastReport = now;
  const evaluated = trainer.population.filter((item) => item.fitness !== null);
  const best = trainer.best;
  const elapsed = activeMilliseconds + (trainer.status === "running" ? now - activeSince : 0);
  postMessage({
    type: "progress", status: trainer.status, generation: trainer.generation,
    evaluated: trainer.evaluated, total: trainer.config.populationSize,
    average: evaluated.length ? evaluated.reduce((sum, item) => sum + item.fitness, 0) / evaluated.length : null,
    elapsed,
    maxProgress: trainer.maxProgress,
    history: trainer.history,
    best: best ? { fitness: best.fitness, progress: best.progress, checkpoints: best.checkpoints, laps: best.laps, collisions: best.collisions } : null,
    snapshot: best ? exportTrainingSnapshot(trainer, elapsed) : null
  });
}

function runBatch() {
  if (!trainer || trainer.status !== "running") return;
  try {
    const deadline = performance.now() + 12;
    do {
      stepTrainer(trainer);
    } while (trainer.status === "running" && performance.now() < deadline);
    if (trainer.status === "completed") {
      activeMilliseconds += performance.now() - activeSince;
      report(true);
    } else {
      report();
      queue.port2.postMessage(null);
    }
  } catch (error) {
    trainer.status = "error";
    postMessage({ type: "error", message: error.message });
  }
}

onmessage = (event) => {
  try {
    const message = event.data;
    if (message.type === "start") {
      trainer = createTrainer(message.config);
      activeMilliseconds = 0;
      activeSince = performance.now();
      lastReport = 0;
      report(true);
      queue.port2.postMessage(null);
    } else if (message.type === "pause" && trainer && trainer.status === "running") {
      activeMilliseconds += performance.now() - activeSince;
      trainer.status = "paused";
      report(true);
    } else if (message.type === "resume" && trainer && trainer.status === "paused") {
      activeSince = performance.now();
      trainer.status = "running";
      report(true);
      queue.port2.postMessage(null);
    } else if (message.type === "stop" && trainer && (trainer.status === "running" || trainer.status === "paused")) {
      if (trainer.status === "running") activeMilliseconds += performance.now() - activeSince;
      trainer.status = "stopped";
      report(true);
    }
  } catch (error) {
    postMessage({ type: "error", message: error.message });
  }
};
