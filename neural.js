"use strict";

const NEURAL_ARCHITECTURE = Object.freeze([10, 12, 8, 3]);
const NEURAL_FORMAT_VERSION = 1;
const OBSERVATION_SCHEMA_VERSION = 1;
const NEURAL_PARAMETER_LIMIT = 1e6;

function validateNeuralSeed(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("La semilla debe ser un entero entre 0 y 4294967295.");
  }
}

function seededRandom(seed) {
  validateNeuralSeed(seed);
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function createNeuralNetwork(seed) {
  const random = seededRandom(seed);
  const layers = NEURAL_ARCHITECTURE.slice(1).map((outputSize, layerIndex) => {
    const inputSize = NEURAL_ARCHITECTURE[layerIndex];
    const limit = Math.sqrt(6 / (inputSize + outputSize));
    return {
      weights: Array.from({ length: outputSize }, () =>
        Array.from({ length: inputSize }, () => (random() * 2 - 1) * limit)),
      biases: Array(outputSize).fill(0)
    };
  });
  return {
    architecture: [...NEURAL_ARCHITECTURE],
    seed,
    layers,
    activations: NEURAL_ARCHITECTURE.map((size) => new Float64Array(size))
  };
}

function getNeuralParameters(network) {
  return network.layers.map((layer) => ({
    weights: layer.weights.map((row) => [...row]),
    biases: [...layer.biases]
  }));
}

function setNeuralParameters(network, layers) {
  if (!Array.isArray(layers) || layers.length !== NEURAL_ARCHITECTURE.length - 1) {
    throw new TypeError("Número de capas neuronales inválido.");
  }
  const validNumber = (value) => Number.isFinite(value) && Math.abs(value) <= NEURAL_PARAMETER_LIMIT;
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const inputSize = NEURAL_ARCHITECTURE[i];
    const outputSize = NEURAL_ARCHITECTURE[i + 1];
    if (!layer || !Array.isArray(layer.weights) || layer.weights.length !== outputSize ||
        !Array.isArray(layer.biases) || layer.biases.length !== outputSize ||
        !Array.from(layer.biases).every(validNumber) ||
        !Array.from(layer.weights).every((row) => Array.isArray(row) && row.length === inputSize && Array.from(row).every(validNumber))) {
      throw new TypeError("Dimensiones o valores de parámetros neuronales inválidos.");
    }
  }
  network.layers = layers.map((layer) => ({
    weights: layer.weights.map((row) => [...row]),
    biases: [...layer.biases]
  }));
}

function runNeuralNetwork(network, input) {
  if (!input || input.length !== NEURAL_ARCHITECTURE[0] ||
      !Array.from(input).every((value) => Number.isFinite(value) && value >= -1 && value <= 1)) {
    throw new TypeError("Las diez observaciones deben ser números finitos entre -1 y 1.");
  }
  network.activations[0].set(input);
  for (let layerIndex = 0; layerIndex < network.layers.length; layerIndex++) {
    const layer = network.layers[layerIndex];
    const previous = network.activations[layerIndex];
    const current = network.activations[layerIndex + 1];
    for (let neuron = 0; neuron < current.length; neuron++) {
      let sum = layer.biases[neuron];
      for (let inputIndex = 0; inputIndex < previous.length; inputIndex++) {
        sum += layer.weights[neuron][inputIndex] * previous[inputIndex];
      }
      const outputLayer = layerIndex === network.layers.length - 1;
      current[neuron] = outputLayer && neuron < 2
        ? (sum >= 0 ? 1 / (1 + Math.exp(-sum)) : Math.exp(sum) / (1 + Math.exp(sum)))
        : Math.tanh(sum);
    }
  }
  return Array.from(network.activations[network.activations.length - 1]);
}

function getNeuralActivations(network) {
  return network.activations.map((layer) => Array.from(layer));
}

function cloneNeuralNetwork(network) {
  const copy = createNeuralNetwork(network.seed);
  setNeuralParameters(copy, getNeuralParameters(network));
  return copy;
}

function serializeNeuralNetwork(network) {
  return JSON.stringify({
    formatVersion: NEURAL_FORMAT_VERSION,
    observationSchemaVersion: OBSERVATION_SCHEMA_VERSION,
    architecture: network.architecture,
    seed: network.seed,
    layers: getNeuralParameters(network)
  });
}

function deserializeNeuralNetwork(serialized) {
  const data = JSON.parse(serialized);
  if (!data || data.formatVersion !== NEURAL_FORMAT_VERSION ||
      data.observationSchemaVersion !== OBSERVATION_SCHEMA_VERSION ||
      !Array.isArray(data.architecture) ||
      data.architecture.length !== NEURAL_ARCHITECTURE.length ||
      !data.architecture.every((size, index) => size === NEURAL_ARCHITECTURE[index])) {
    throw new TypeError("Formato, esquema de observaciones o arquitectura incompatibles.");
  }
  const network = createNeuralNetwork(data.seed);
  setNeuralParameters(network, data.layers);
  return network;
}
