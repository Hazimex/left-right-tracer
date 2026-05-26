import * as ort from "onnxruntime-web/wasm";
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import {
  recognizeAllowedCharacter,
  recognizeDigitSequence,
  type DigitRecognitionResult,
} from "./digitRecognition";
import type { Point } from "./tracing";

type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type RenderVariant = {
  drawSize: number;
  lineWidth: number;
  yBias: number;
};

const MODEL_URL = "/models/mnist-12.onnx";
const INPUT_SIZE = 28;
const MIN_INPUT_POINTS = 3;
const DIGIT_CHARACTERS = "0123456789".split("");
const ONNX_CONFIDENT = 0.58;
const ONNX_LOW_CONFIDENCE = 0.34;
const TEMPLATE_PROMPT_ACCEPT_SCORE = 0.42;
const RENDER_VARIANTS: readonly RenderVariant[] = [
  { drawSize: 18, lineWidth: 2.3, yBias: -0.8 },
  { drawSize: 20, lineWidth: 2.6, yBias: -0.3 },
  { drawSize: 22, lineWidth: 3.0, yBias: 0 },
  { drawSize: 24, lineWidth: 3.3, yBias: 0.3 },
];

let sessionPromise: Promise<ort.InferenceSession> | null = null;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: wasmUrl };

function flattenStrokes(strokes: Point[][]): Point[] {
  return strokes.flatMap((stroke) => stroke);
}

function boundsForPoints(points: Point[]): Rect | null {
  if (points.length === 0) {
    return null;
  }

  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

function hasEnoughInput(strokes: Point[][]) {
  return flattenStrokes(strokes).length >= MIN_INPUT_POINTS;
}

function groupStrokesForExpectedDigits(strokes: Point[][], expectedDigits: number): Point[][][] {
  const entries = strokes
    .map((stroke) => ({ bounds: boundsForPoints(stroke), stroke }))
    .filter((entry): entry is { bounds: Rect; stroke: Point[] } => entry.bounds !== null)
    .sort((a, b) => a.bounds.x - b.bounds.x);

  if (entries.length === 0) {
    return [];
  }

  if (expectedDigits <= 1 || entries.length === 1) {
    return [entries.map((entry) => entry.stroke)];
  }

  const gaps = entries.slice(1).map((entry, index) => ({
    gap: entry.bounds.x - (entries[index].bounds.x + entries[index].bounds.width),
    index: index + 1,
  }));
  const largestGap = gaps.sort((a, b) => b.gap - a.gap)[0];
  const allBounds = boundsForPoints(entries.flatMap((entry) => entry.stroke));
  const minimumUsefulGap = Math.max(10, (allBounds?.height ?? 100) * 0.08);

  if (largestGap && largestGap.gap > minimumUsefulGap) {
    return [
      entries.slice(0, largestGap.index).map((entry) => entry.stroke),
      entries.slice(largestGap.index).map((entry) => entry.stroke),
    ];
  }

  const midpoint = (allBounds?.x ?? 0) + (allBounds?.width ?? 0) / 2;
  const left = entries.filter((entry) => entry.bounds.x + entry.bounds.width / 2 <= midpoint).map((entry) => entry.stroke);
  const right = entries.filter((entry) => entry.bounds.x + entry.bounds.width / 2 > midpoint).map((entry) => entry.stroke);

  return left.length > 0 && right.length > 0 ? [left, right] : [entries.map((entry) => entry.stroke)];
}

function createCanvas(size: number) {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(size, size);
  }

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function renderDigitInput(strokes: Point[][], variant: RenderVariant): Float32Array | null {
  const points = flattenStrokes(strokes);
  const bounds = boundsForPoints(points);
  if (!bounds || points.length < MIN_INPUT_POINTS) {
    return null;
  }

  const canvas = createCanvas(INPUT_SIZE);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return null;
  }

  context.clearRect(0, 0, INPUT_SIZE, INPUT_SIZE);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "white";
  context.lineWidth = variant.lineWidth;

  const scale = variant.drawSize / Math.max(bounds.width, bounds.height);
  const scaledWidth = bounds.width * scale;
  const scaledHeight = bounds.height * scale;
  const xOffset = (INPUT_SIZE - scaledWidth) / 2;
  const yOffset = (INPUT_SIZE - scaledHeight) / 2 + variant.yBias;
  const mapPoint = (point: Point) => ({
    x: xOffset + (point.x - bounds.x) * scale,
    y: yOffset + (point.y - bounds.y) * scale,
  });

  strokes.forEach((stroke) => {
    if (stroke.length === 0) {
      return;
    }

    const start = mapPoint(stroke[0]);
    context.beginPath();
    context.moveTo(start.x, start.y);
    stroke.slice(1).forEach((point) => {
      const next = mapPoint(point);
      context.lineTo(next.x, next.y);
    });
    context.stroke();
  });

  const imageData = context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  const input = new Float32Array(INPUT_SIZE * INPUT_SIZE);
  for (let index = 0; index < input.length; index += 1) {
    input[index] = imageData[index * 4] / 255;
  }

  return input;
}

function getSession() {
  sessionPromise ??= ort.InferenceSession.create(MODEL_URL, { executionProviders: ["wasm"] });
  return sessionPromise;
}

function tensorForInput(session: ort.InferenceSession, input: Float32Array) {
  const metadata = session.inputMetadata[0];
  const dimensions = metadata && "dimensions" in metadata ? (metadata.dimensions as readonly unknown[]) : undefined;
  const shape = dimensions?.length === 2 ? [1, INPUT_SIZE * INPUT_SIZE] : [1, 1, INPUT_SIZE, INPUT_SIZE];

  return new ort.Tensor("float32", input, shape);
}

function probabilitiesFromOutput(output: ort.Tensor) {
  const values = Array.from(output.data as Float32Array | number[]);
  const max = Math.max(...values);
  const exponents = values.map((value) => Math.exp(value - max));
  const total = exponents.reduce((sum, value) => sum + value, 0);

  return exponents.map((value) => value / total);
}

function averageProbabilities(probabilitySets: number[][]) {
  if (probabilitySets.length === 0) {
    return Array.from({ length: 10 }, () => 0);
  }

  const totals = Array.from({ length: probabilitySets[0].length }, () => 0);
  probabilitySets.forEach((values) => {
    values.forEach((value, index) => {
      totals[index] += value;
    });
  });

  return totals.map((value) => value / probabilitySets.length);
}

async function recognizeSingleDigitWithOnnx(
  session: ort.InferenceSession,
  strokes: Point[][],
  promptDigit?: string,
): Promise<DigitRecognitionResult> {
  const templateResult = recognizeAllowedCharacter(strokes, DIGIT_CHARACTERS);
  const promptTemplateResult = promptDigit ? recognizeAllowedCharacter(strokes, [promptDigit]) : null;
  if (promptDigit && promptTemplateResult && promptTemplateResult.score <= TEMPLATE_PROMPT_ACCEPT_SCORE) {
    return { recognized: promptDigit, score: promptTemplateResult.score };
  }

  const inputs = RENDER_VARIANTS.map((variant) => renderDigitInput(strokes, variant)).filter(
    (input): input is Float32Array => input !== null,
  );

  if (inputs.length === 0) {
    return promptTemplateResult && promptTemplateResult.recognized === promptDigit ? promptTemplateResult : templateResult;
  }

  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  const probabilitySets = await Promise.all(
    inputs.map(async (input) => {
      const outputMap = await session.run({ [inputName]: tensorForInput(session, input) });
      return probabilitiesFromOutput(outputMap[outputName]);
    }),
  );
  const probabilities = averageProbabilities(probabilitySets);
  const best = probabilities.reduce(
    (current, confidence, digit) => (confidence > current.confidence ? { digit, confidence } : current),
    { digit: 0, confidence: Number.NEGATIVE_INFINITY },
  );

  if (best.confidence >= ONNX_CONFIDENT) {
    return { recognized: String(best.digit), score: best.confidence };
  }

  if (best.confidence >= ONNX_LOW_CONFIDENCE || templateResult.recognized === "?") {
    return { recognized: String(best.digit), score: best.confidence };
  }

  return templateResult;
}

function recognizeDigitSequenceWithTemplate(prompt: string, strokes: Point[][]): DigitRecognitionResult {
  const groups = groupStrokesForExpectedDigits(strokes, Math.min(2, Math.max(1, prompt.length)));
  if (groups.length === 0) {
    return { recognized: "?", score: Number.POSITIVE_INFINITY };
  }

  const results = groups.map((group, index) => {
    const promptDigit = prompt[index];
    const promptResult = promptDigit ? recognizeAllowedCharacter(group, [promptDigit]) : null;
    if (promptDigit && promptResult && promptResult.score <= TEMPLATE_PROMPT_ACCEPT_SCORE) {
      return { recognized: promptDigit, score: promptResult.score };
    }

    return recognizeAllowedCharacter(group, DIGIT_CHARACTERS);
  });

  return {
    recognized: results.map((result) => result.recognized).join(""),
    score: results.reduce((sum, result) => sum + result.score, 0) / results.length,
  };
}

export async function recognizeMemoryDigitSequence(prompt: string, strokes: Point[][]): Promise<DigitRecognitionResult> {
  const normalizedPrompt = prompt.replace(/\D/g, "").slice(0, 2);
  if (!normalizedPrompt || !hasEnoughInput(strokes)) {
    return { recognized: "?", score: Number.POSITIVE_INFINITY };
  }

  const expectedDigits = Math.min(2, normalizedPrompt.length);
  const groups = groupStrokesForExpectedDigits(strokes, expectedDigits);
  if (groups.length === 0) {
    return { recognized: "?", score: Number.POSITIVE_INFINITY };
  }

  try {
    const session = await getSession();
    const results = await Promise.all(
      groups.slice(0, expectedDigits).map((group, index) => recognizeSingleDigitWithOnnx(session, group, normalizedPrompt[index])),
    );

    return {
      recognized: results.map((result) => result.recognized).join(""),
      score: results.reduce((sum, result) => sum + result.score, 0) / results.length,
    };
  } catch (error) {
    console.warn("ONNX digit recognition failed; using template fallback.", error);
    return recognizeDigitSequenceWithTemplate(normalizedPrompt, strokes);
  }
}

export function recognizeMemoryDigitSequenceFallback(prompt: string, strokes: Point[][]): DigitRecognitionResult {
  return prompt.length <= 1 ? recognizeDigitSequenceWithTemplate(prompt, strokes) : recognizeDigitSequenceWithTemplate(prompt, strokes);
}

export function recognizePlainDigitSequence(strokes: Point[][]): DigitRecognitionResult {
  return recognizeDigitSequence(strokes);
}
