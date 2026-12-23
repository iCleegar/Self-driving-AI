"use strict";

const GENETIC_DEFAULTS = Object.freeze({
  populationSize: 100, generations: 50, tournamentSize: 5, eliteCount: 5,
  mutationProbability: 0.1, mutationSigma: 0.15, seed: 42,
  maxSeconds: 45, stagnationSeconds: 8, significantProgress: 3
});
const GENETIC_STEP = 1 / 60;

function validateGeneticConfig(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Configuración genética inválida.");
  }
  const config = { ...GENETIC_DEFAULTS, ...input };
  for (const [key, min, max] of [
    ["populationSize", 6, 500], ["generations", 1, 1000],
    ["tournamentSize", 1, config.populationSize], ["eliteCount", 1, config.populationSize - 1]
  ]) {
    if (!Number.isInteger(config[key]) || config[key] < min || config[key] > max) {
      throw new RangeError(`Configuración inválida: ${key}.`);
    }
  }
  validateNeuralSeed(config.seed);
  for (const [key, min, max] of [
    ["mutationProbability", 0, 1], ["mutationSigma", 0, 10],
    ["maxSeconds", 1, 45], ["stagnationSeconds", 0.1, 45],
    ["significantProgress", 0.01, geometry.length]
  ]) {
    if (!Number.isFinite(config[key]) || config[key] < min || config[key] > max) {
      throw new RangeError(`Configuración inválida: ${key}.`);
    }
  }
  return config;
}

function createIndividual(id, network, generation) {
  return {
    id, network, generation, fitness: null, progress: 0, checkpoints: 0,
    laps: 0, elapsed: 0, collisions: 0, stagnated: false
  };
}

function createPopulation(config, random, nextId) {
  return Array.from({ length: config.populationSize }, () =>
    createIndividual(nextId(), createNeuralNetwork(Math.floor(random() * 4294967296)), 1));
}

// Time can change a score by at most 10% of progress; a completed lap always wins.
function calculateFitness(result) {
  const progress = Math.max(0, Math.min(geometry.length, result.progress));
  const gates = Math.max(0, Math.min(checkpoints.length, result.checkpoints));
  const timeFactor = 1 - 0.1 * Math.min(result.elapsed / 45, 1);
  return progress * timeFactor + gates * 20 +
    (result.laps > 0 ? 2 * geometry.length : 0) -
    result.collisions * 25 - (result.stagnated ? 10 : 0);
}

function createEvaluation(network, config) {
  const vehicle = { ...circuit.spawn, speed: 0 };
  const race = { nextCheckpoint: 0, distance: 0, laps: 0, lapTime: 0, bestLap: null, crashed: false };
  return {
    network, config, vehicle, race, readings: calculateSensorReadings(vehicle, geometry),
    steps: 0, bestProgress: 0, lastImprovement: 0, done: false, result: null
  };
}

function stepEvaluation(evaluation) {
  if (evaluation.done) return evaluation.result;
  const { vehicle, race, network, config } = evaluation;
  const observation = buildObservation(vehicle, evaluation.readings);
  const action = neuralControls(runNeuralNetwork(network, observation.inputVector));
  race.lapTime += GENETIC_STEP * 1000;
  advancePhysics(vehicle, race, GENETIC_STEP, action, () => {
    vehicle.speed = 0;
    race.crashed = true;
  });
  evaluation.steps++;
  const elapsed = evaluation.steps * GENETIC_STEP;
  const progress = race.laps ? geometry.length : race.distance;
  if (progress >= evaluation.bestProgress + config.significantProgress) {
    evaluation.bestProgress = progress;
    evaluation.lastImprovement = elapsed;
  }
  const stagnated = elapsed - evaluation.lastImprovement >= config.stagnationSeconds;
  if (race.crashed || race.laps > 0 || elapsed >= config.maxSeconds || stagnated) {
    evaluation.done = true;
    evaluation.result = {
      progress, checkpoints: race.laps ? checkpoints.length : race.nextCheckpoint,
      laps: race.laps, elapsed, collisions: Number(race.crashed), stagnated: stagnated && !race.crashed && !race.laps
    };
    evaluation.result.fitness = calculateFitness(evaluation.result);
    return evaluation.result;
  }
  evaluation.readings = calculateSensorReadings(vehicle, geometry);
  return null;
}

function tournamentSelection(population, size, random) {
  let best = null;
  for (let i = 0; i < size; i++) {
    const candidate = population[Math.floor(random() * population.length)];
    if (!best || candidate.fitness > best.fitness) best = candidate;
  }
  return best;
}

function crossoverNetworks(first, second, random) {
  const a = getNeuralParameters(first);
  const b = getNeuralParameters(second);
  const child = cloneNeuralNetwork(first);
  const params = a.map((layer, i) => ({
    weights: layer.weights.map((row, j) => row.map((value, k) => random() < 0.5 ? value : b[i].weights[j][k])),
    biases: layer.biases.map((value, j) => random() < 0.5 ? value : b[i].biases[j])
  }));
  setNeuralParameters(child, params);
  return child;
}

function mutateNetwork(network, probability, sigma, random) {
  const mutate = (value) => {
    if (random() >= probability) return value;
    const u = 1 - random();
    const v = random();
    const result = value + sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    if (!Number.isFinite(result) || Math.abs(result) > NEURAL_PARAMETER_LIMIT) {
      throw new RangeError("La mutación produjo un parámetro inválido.");
    }
    return result;
  };
  const parameters = getNeuralParameters(network).map((layer) => ({
    weights: layer.weights.map((row) => row.map(mutate)),
    biases: layer.biases.map(mutate)
  }));
  setNeuralParameters(network, parameters);
}

function createTrainer(input) {
  const config = validateGeneticConfig(input);
  const random = seededRandom(config.seed);
  const trainer = { config, random, nextId: 1, generation: 1, evaluated: 0, population: [], evaluation: null, history: [], best: null, maxProgress: 0, status: "running" };
  trainer.population = createPopulation(config, random, () => trainer.nextId++);
  return trainer;
}

function advanceGeneration(trainer) {
  const ranked = [...trainer.population].sort((a, b) => b.fitness - a.fitness || a.id - b.id);
  const best = ranked[0];
  trainer.history.push({
    generation: trainer.generation, bestFitness: best.fitness,
    averageFitness: ranked.reduce((sum, item) => sum + item.fitness, 0) / ranked.length,
    bestProgress: Math.max(...ranked.map((item) => item.progress)),
    completed: ranked.filter((item) => item.laps > 0).length
  });
  if (trainer.generation >= trainer.config.generations) {
    trainer.status = "completed";
    return;
  }
  const next = ranked.slice(0, trainer.config.eliteCount).map((item) =>
    createIndividual(trainer.nextId++, cloneNeuralNetwork(item.network), item.generation));
  while (next.length < trainer.config.populationSize) {
    const a = tournamentSelection(ranked, trainer.config.tournamentSize, trainer.random);
    const b = tournamentSelection(ranked, trainer.config.tournamentSize, trainer.random);
    const child = crossoverNetworks(a.network, b.network, trainer.random);
    mutateNetwork(child, trainer.config.mutationProbability, trainer.config.mutationSigma, trainer.random);
    next.push(createIndividual(trainer.nextId++, child, trainer.generation + 1));
  }
  trainer.population = next;
  trainer.generation++;
  trainer.evaluated = 0;
}

function stepTrainer(trainer) {
  if (trainer.status !== "running") return false;
  if (!trainer.evaluation) trainer.evaluation = createEvaluation(trainer.population[trainer.evaluated].network, trainer.config);
  const result = stepEvaluation(trainer.evaluation);
  if (!result) return false;
  const individual = trainer.population[trainer.evaluated];
  Object.assign(individual, result);
  trainer.maxProgress = Math.max(trainer.maxProgress, individual.progress);
  if (!trainer.best || individual.fitness > trainer.best.fitness) {
    trainer.best = { ...individual, network: cloneNeuralNetwork(individual.network) };
  }
  trainer.evaluation = null;
  trainer.evaluated++;
  if (trainer.evaluated === trainer.population.length) advanceGeneration(trainer);
  return true;
}

function exportTrainingSnapshot(trainer, trainingMilliseconds = 0) {
  if (!trainer.best) throw new Error("Todavía no hay un modelo evaluado para exportar.");
  const { network, ...metrics } = trainer.best;
  const evaluated = trainer.population.filter((item) => item.fitness !== null);
  return JSON.stringify({
    formatVersion: 1, config: trainer.config, generation: trainer.generation,
    evaluated: trainer.evaluated, trainingMilliseconds, maxProgress: trainer.maxProgress,
    average: evaluated.length ? evaluated.reduce((sum, item) => sum + item.fitness, 0) / evaluated.length : null,
    history: trainer.history, best: { ...metrics, network: JSON.parse(serializeNeuralNetwork(network)) }
  });
}

function importTrainingSnapshot(text) {
  const data = JSON.parse(text);
  if (!data || data.formatVersion !== 1 || !data.best || !Array.isArray(data.history)) {
    throw new TypeError("Archivo de entrenamiento incompatible.");
  }
  if (!data.config || !Object.keys(GENETIC_DEFAULTS).every((key) => Object.prototype.hasOwnProperty.call(data.config, key))) {
    throw new TypeError("Falta configuración de entrenamiento.");
  }
  const config = validateGeneticConfig(data.config);
  if (!Number.isInteger(data.generation) || data.generation < 1 || data.generation > config.generations ||
      data.history.length > data.generation ||
      (data.evaluated !== undefined && (!Number.isInteger(data.evaluated) || data.evaluated < 0 || data.evaluated > config.populationSize)) ||
      (data.trainingMilliseconds !== undefined && (!Number.isFinite(data.trainingMilliseconds) || data.trainingMilliseconds < 0)) ||
      (data.average !== undefined && data.average !== null && !Number.isFinite(data.average)) ||
      (data.maxProgress !== undefined && (!Number.isFinite(data.maxProgress) || data.maxProgress < 0 || data.maxProgress > geometry.length)) ||
      !data.history.every((item, index) => item && item.generation === index + 1 &&
        ["bestFitness", "averageFitness", "bestProgress"].every((key) => Number.isFinite(item[key])) &&
        item.bestProgress >= 0 && item.bestProgress <= geometry.length &&
        Number.isInteger(item.completed) && item.completed >= 0 && item.completed <= config.populationSize) ||
      !["fitness", "progress", "checkpoints", "laps", "elapsed", "collisions", "generation", "id"].every((key) => Number.isFinite(data.best[key])) ||
      !Number.isInteger(data.best.id) || data.best.id < 1 ||
      !Number.isInteger(data.best.generation) || data.best.generation < 1 || data.best.generation > data.generation ||
      !Number.isInteger(data.best.checkpoints) || data.best.checkpoints < 0 || data.best.checkpoints > checkpoints.length ||
      !Number.isInteger(data.best.laps) || data.best.laps < 0 || data.best.laps > 1 ||
      !Number.isInteger(data.best.collisions) || data.best.collisions < 0 || data.best.collisions > 1 ||
      data.best.progress < 0 || data.best.progress > geometry.length ||
      data.best.elapsed < 0 || data.best.elapsed > config.maxSeconds + GENETIC_STEP ||
      typeof data.best.stagnated !== "boolean" ||
      (data.best.stagnated && (data.best.collisions > 0 || data.best.laps > 0)) ||
      (data.best.laps === 1 && (data.best.checkpoints !== checkpoints.length ||
        data.best.progress !== geometry.length || data.best.collisions !== 0)) ||
      (data.best.laps === 0 && (
        data.best.progress < (data.best.checkpoints === 0 ? 0 : checkpoints[data.best.checkpoints - 1].distance) ||
        data.best.progress > (data.best.checkpoints === checkpoints.length ? geometry.length : checkpoints[data.best.checkpoints].distance))) ||
      Math.abs(calculateFitness(data.best) - data.best.fitness) > 1e-7) {
    throw new TypeError("Estadísticas de entrenamiento inválidas.");
  }
  const network = deserializeNeuralNetwork(JSON.stringify(data.best.network));
  return {
    config, generation: data.generation, history: data.history,
    evaluated: data.evaluated === undefined ? null : data.evaluated,
    maxProgress: data.maxProgress === undefined ? Math.max(data.best.progress, ...data.history.map((item) => item.bestProgress)) : data.maxProgress,
    trainingMilliseconds: data.trainingMilliseconds === undefined ? null : data.trainingMilliseconds,
    average: data.average === undefined ? null : data.average,
    best: { ...data.best, network }
  };
}
