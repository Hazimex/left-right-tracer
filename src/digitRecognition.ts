import { clamp, distance, type Point } from "./tracing";

export type DigitRecognitionResult = {
  recognized: string;
  score: number;
};

type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const RESAMPLE_COUNT = 64;
const UNKNOWN_SCORE = 0.52;
const AMBIGUOUS_MARGIN = 0.015;
const RASTER_SIZE = 32;
const RASTER_LINE_RADIUS = 1.45;
const GENERAL_MATCH_SCORE = 0.42;
const DIGIT_CHARACTERS = "0123456789".split("") as readonly string[];
const LETTER_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("") as readonly string[];

const DIGIT_TEMPLATE_POINTS: Record<string, Point[]> = {
  "0": [
    { x: 0.5, y: 0.05 },
    { x: 0.18, y: 0.16 },
    { x: 0.08, y: 0.5 },
    { x: 0.18, y: 0.84 },
    { x: 0.5, y: 0.95 },
    { x: 0.82, y: 0.84 },
    { x: 0.92, y: 0.5 },
    { x: 0.82, y: 0.16 },
    { x: 0.5, y: 0.05 },
  ],
  "1": [
    { x: 0.38, y: 0.22 },
    { x: 0.52, y: 0.08 },
    { x: 0.52, y: 0.92 },
  ],
  "2": [
    { x: 0.18, y: 0.22 },
    { x: 0.44, y: 0.08 },
    { x: 0.78, y: 0.2 },
    { x: 0.72, y: 0.42 },
    { x: 0.22, y: 0.86 },
    { x: 0.82, y: 0.88 },
  ],
  "3": [
    { x: 0.2, y: 0.16 },
    { x: 0.78, y: 0.18 },
    { x: 0.54, y: 0.48 },
    { x: 0.8, y: 0.72 },
    { x: 0.22, y: 0.86 },
  ],
  "4": [
    { x: 0.76, y: 0.9 },
    { x: 0.76, y: 0.1 },
    { x: 0.2, y: 0.58 },
    { x: 0.86, y: 0.58 },
  ],
  "5": [
    { x: 0.82, y: 0.12 },
    { x: 0.26, y: 0.12 },
    { x: 0.22, y: 0.45 },
    { x: 0.72, y: 0.48 },
    { x: 0.78, y: 0.78 },
    { x: 0.24, y: 0.86 },
  ],
  "6": [
    { x: 0.74, y: 0.16 },
    { x: 0.32, y: 0.22 },
    { x: 0.16, y: 0.54 },
    { x: 0.28, y: 0.84 },
    { x: 0.62, y: 0.88 },
    { x: 0.82, y: 0.66 },
    { x: 0.62, y: 0.5 },
    { x: 0.24, y: 0.54 },
  ],
  "7": [
    { x: 0.18, y: 0.14 },
    { x: 0.84, y: 0.14 },
    { x: 0.42, y: 0.9 },
  ],
  "8": [
    { x: 0.5, y: 0.48 },
    { x: 0.22, y: 0.22 },
    { x: 0.5, y: 0.08 },
    { x: 0.78, y: 0.24 },
    { x: 0.5, y: 0.48 },
    { x: 0.18, y: 0.72 },
    { x: 0.5, y: 0.94 },
    { x: 0.82, y: 0.72 },
    { x: 0.5, y: 0.48 },
  ],
  "9": [
    { x: 0.74, y: 0.46 },
    { x: 0.42, y: 0.5 },
    { x: 0.2, y: 0.3 },
    { x: 0.38, y: 0.08 },
    { x: 0.74, y: 0.16 },
    { x: 0.82, y: 0.48 },
    { x: 0.66, y: 0.86 },
    { x: 0.28, y: 0.9 },
  ],
  A: [
    { x: 0.2, y: 0.9 },
    { x: 0.48, y: 0.08 },
    { x: 0.8, y: 0.9 },
    { x: 0.66, y: 0.58 },
    { x: 0.34, y: 0.58 },
  ],
  B: [
    { x: 0.24, y: 0.08 },
    { x: 0.24, y: 0.92 },
    { x: 0.64, y: 0.86 },
    { x: 0.76, y: 0.68 },
    { x: 0.62, y: 0.52 },
    { x: 0.24, y: 0.5 },
    { x: 0.62, y: 0.48 },
    { x: 0.78, y: 0.3 },
    { x: 0.64, y: 0.14 },
    { x: 0.24, y: 0.08 },
  ],
  C: [
    { x: 0.78, y: 0.18 },
    { x: 0.56, y: 0.08 },
    { x: 0.26, y: 0.22 },
    { x: 0.18, y: 0.5 },
    { x: 0.28, y: 0.8 },
    { x: 0.58, y: 0.92 },
    { x: 0.8, y: 0.82 },
  ],
  D: [
    { x: 0.24, y: 0.08 },
    { x: 0.24, y: 0.92 },
    { x: 0.56, y: 0.88 },
    { x: 0.78, y: 0.64 },
    { x: 0.8, y: 0.36 },
    { x: 0.58, y: 0.12 },
    { x: 0.24, y: 0.08 },
  ],
  E: [
    { x: 0.78, y: 0.12 },
    { x: 0.24, y: 0.12 },
    { x: 0.24, y: 0.9 },
    { x: 0.78, y: 0.9 },
    { x: 0.24, y: 0.5 },
    { x: 0.66, y: 0.5 },
  ],
  F: [
    { x: 0.76, y: 0.12 },
    { x: 0.24, y: 0.12 },
    { x: 0.24, y: 0.9 },
    { x: 0.24, y: 0.5 },
    { x: 0.64, y: 0.5 },
  ],
  G: [
    { x: 0.8, y: 0.22 },
    { x: 0.58, y: 0.08 },
    { x: 0.28, y: 0.18 },
    { x: 0.18, y: 0.5 },
    { x: 0.3, y: 0.84 },
    { x: 0.62, y: 0.9 },
    { x: 0.8, y: 0.72 },
    { x: 0.58, y: 0.72 },
  ],
  H: [
    { x: 0.24, y: 0.1 },
    { x: 0.24, y: 0.9 },
    { x: 0.24, y: 0.52 },
    { x: 0.78, y: 0.52 },
    { x: 0.78, y: 0.1 },
    { x: 0.78, y: 0.9 },
  ],
  I: [
    { x: 0.24, y: 0.12 },
    { x: 0.78, y: 0.12 },
    { x: 0.52, y: 0.12 },
    { x: 0.52, y: 0.9 },
    { x: 0.24, y: 0.9 },
    { x: 0.78, y: 0.9 },
  ],
  J: [
    { x: 0.22, y: 0.12 },
    { x: 0.78, y: 0.12 },
    { x: 0.62, y: 0.12 },
    { x: 0.62, y: 0.76 },
    { x: 0.5, y: 0.9 },
    { x: 0.24, y: 0.84 },
  ],
  K: [
    { x: 0.24, y: 0.1 },
    { x: 0.24, y: 0.9 },
    { x: 0.76, y: 0.12 },
    { x: 0.24, y: 0.52 },
    { x: 0.78, y: 0.9 },
  ],
  L: [
    { x: 0.24, y: 0.1 },
    { x: 0.24, y: 0.9 },
    { x: 0.78, y: 0.9 },
  ],
  M: [
    { x: 0.18, y: 0.9 },
    { x: 0.18, y: 0.1 },
    { x: 0.5, y: 0.54 },
    { x: 0.82, y: 0.1 },
    { x: 0.82, y: 0.9 },
  ],
  N: [
    { x: 0.22, y: 0.9 },
    { x: 0.22, y: 0.1 },
    { x: 0.78, y: 0.9 },
    { x: 0.78, y: 0.1 },
  ],
  O: [
    { x: 0.5, y: 0.06 },
    { x: 0.22, y: 0.16 },
    { x: 0.1, y: 0.5 },
    { x: 0.22, y: 0.84 },
    { x: 0.5, y: 0.94 },
    { x: 0.78, y: 0.84 },
    { x: 0.9, y: 0.5 },
    { x: 0.78, y: 0.16 },
    { x: 0.5, y: 0.06 },
  ],
  P: [
    { x: 0.24, y: 0.92 },
    { x: 0.24, y: 0.1 },
    { x: 0.62, y: 0.1 },
    { x: 0.78, y: 0.28 },
    { x: 0.66, y: 0.48 },
    { x: 0.24, y: 0.48 },
  ],
  Q: [
    { x: 0.5, y: 0.06 },
    { x: 0.22, y: 0.16 },
    { x: 0.1, y: 0.5 },
    { x: 0.22, y: 0.84 },
    { x: 0.5, y: 0.94 },
    { x: 0.78, y: 0.84 },
    { x: 0.9, y: 0.5 },
    { x: 0.78, y: 0.16 },
    { x: 0.5, y: 0.06 },
    { x: 0.66, y: 0.72 },
    { x: 0.86, y: 0.92 },
  ],
  R: [
    { x: 0.24, y: 0.92 },
    { x: 0.24, y: 0.1 },
    { x: 0.62, y: 0.1 },
    { x: 0.78, y: 0.28 },
    { x: 0.66, y: 0.48 },
    { x: 0.24, y: 0.48 },
    { x: 0.78, y: 0.92 },
  ],
  S: [
    { x: 0.78, y: 0.18 },
    { x: 0.56, y: 0.08 },
    { x: 0.26, y: 0.2 },
    { x: 0.34, y: 0.44 },
    { x: 0.7, y: 0.54 },
    { x: 0.8, y: 0.78 },
    { x: 0.54, y: 0.92 },
    { x: 0.22, y: 0.84 },
  ],
  T: [
    { x: 0.18, y: 0.12 },
    { x: 0.82, y: 0.12 },
    { x: 0.5, y: 0.12 },
    { x: 0.5, y: 0.9 },
  ],
  U: [
    { x: 0.22, y: 0.12 },
    { x: 0.22, y: 0.72 },
    { x: 0.34, y: 0.9 },
    { x: 0.66, y: 0.9 },
    { x: 0.78, y: 0.72 },
    { x: 0.78, y: 0.12 },
  ],
  V: [
    { x: 0.18, y: 0.12 },
    { x: 0.5, y: 0.9 },
    { x: 0.82, y: 0.12 },
  ],
  W: [
    { x: 0.14, y: 0.12 },
    { x: 0.3, y: 0.9 },
    { x: 0.5, y: 0.42 },
    { x: 0.7, y: 0.9 },
    { x: 0.86, y: 0.12 },
  ],
  X: [
    { x: 0.2, y: 0.12 },
    { x: 0.8, y: 0.9 },
    { x: 0.5, y: 0.52 },
    { x: 0.8, y: 0.12 },
    { x: 0.2, y: 0.9 },
  ],
  Y: [
    { x: 0.18, y: 0.12 },
    { x: 0.5, y: 0.48 },
    { x: 0.82, y: 0.12 },
    { x: 0.5, y: 0.48 },
    { x: 0.5, y: 0.9 },
  ],
  Z: [
    { x: 0.2, y: 0.12 },
    { x: 0.82, y: 0.12 },
    { x: 0.24, y: 0.9 },
    { x: 0.82, y: 0.9 },
  ],
};

export function digitTemplateStrokes(digit: string): Point[][] {
  const template = DIGIT_TEMPLATE_POINTS[digit];

  return template ? [template.map((point) => ({ ...point }))] : [];
}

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

function normalizePoints(points: Point[]): Point[] {
  const bounds = boundsForPoints(points);
  if (!bounds) {
    return [];
  }

  return points.map((point) => ({
    x: (point.x - bounds.x) / bounds.width,
    y: (point.y - bounds.y) / bounds.height,
  }));
}

function pathLength(points: Point[]) {
  return points.reduce((total, point, index) => {
    if (index === 0) {
      return total;
    }

    return total + distance(points[index - 1], point);
  }, 0);
}

function resamplePoints(points: Point[], count = RESAMPLE_COUNT): Point[] {
  if (points.length === 0) {
    return [];
  }

  if (points.length === 1) {
    return Array.from({ length: count }, () => points[0]);
  }

  const totalLength = pathLength(points);
  if (totalLength <= 0) {
    return Array.from({ length: count }, () => points[0]);
  }

  const interval = totalLength / Math.max(1, count - 1);
  const sampled: Point[] = [points[0]];
  let previous = points[0];
  let remaining = interval;

  for (let index = 1; index < points.length; index += 1) {
    let current = points[index];
    let segmentLength = distance(previous, current);

    while (segmentLength >= remaining && sampled.length < count) {
      const ratio = segmentLength === 0 ? 0 : remaining / segmentLength;
      const nextPoint = {
        x: previous.x + (current.x - previous.x) * ratio,
        y: previous.y + (current.y - previous.y) * ratio,
      };
      sampled.push(nextPoint);
      previous = nextPoint;
      segmentLength = distance(previous, current);
      remaining = interval;
    }

    remaining -= segmentLength;
    previous = current;
  }

  while (sampled.length < count) {
    sampled.push(points[points.length - 1]);
  }

  return sampled.slice(0, count);
}

function normalizedSample(strokes: Point[][]): Point[] {
  return resamplePoints(normalizePoints(flattenStrokes(strokes)));
}

const EXTRA_TEMPLATE_STROKES: Record<string, Point[][][]> = {
  "1": [
    [[{ x: 0.52, y: 0.08 }, { x: 0.52, y: 0.92 }]],
    [[{ x: 0.36, y: 0.22 }, { x: 0.52, y: 0.08 }, { x: 0.52, y: 0.92 }, { x: 0.68, y: 0.92 }]],
  ],
  "4": [
    [
      [{ x: 0.74, y: 0.1 }, { x: 0.24, y: 0.58 }, { x: 0.86, y: 0.58 }],
      [{ x: 0.74, y: 0.1 }, { x: 0.74, y: 0.9 }],
    ],
  ],
  A: [
    [
      [{ x: 0.2, y: 0.9 }, { x: 0.48, y: 0.08 }, { x: 0.8, y: 0.9 }],
      [{ x: 0.34, y: 0.58 }, { x: 0.66, y: 0.58 }],
    ],
    [
      [{ x: 0.2, y: 0.9 }, { x: 0.48, y: 0.08 }],
      [{ x: 0.48, y: 0.08 }, { x: 0.8, y: 0.9 }],
      [{ x: 0.34, y: 0.58 }, { x: 0.66, y: 0.58 }],
    ],
  ],
  B: [
    [
      [{ x: 0.24, y: 0.08 }, { x: 0.24, y: 0.92 }],
      [{ x: 0.24, y: 0.1 }, { x: 0.7, y: 0.14 }, { x: 0.76, y: 0.36 }, { x: 0.62, y: 0.5 }, { x: 0.24, y: 0.5 }],
      [{ x: 0.24, y: 0.5 }, { x: 0.72, y: 0.54 }, { x: 0.78, y: 0.78 }, { x: 0.62, y: 0.9 }, { x: 0.24, y: 0.92 }],
    ],
  ],
  E: [
    [
      [{ x: 0.24, y: 0.12 }, { x: 0.24, y: 0.9 }],
      [{ x: 0.24, y: 0.12 }, { x: 0.78, y: 0.12 }],
      [{ x: 0.24, y: 0.5 }, { x: 0.66, y: 0.5 }],
      [{ x: 0.24, y: 0.9 }, { x: 0.78, y: 0.9 }],
    ],
  ],
  F: [
    [
      [{ x: 0.24, y: 0.12 }, { x: 0.24, y: 0.9 }],
      [{ x: 0.24, y: 0.12 }, { x: 0.76, y: 0.12 }],
      [{ x: 0.24, y: 0.5 }, { x: 0.64, y: 0.5 }],
    ],
  ],
  H: [
    [
      [{ x: 0.24, y: 0.1 }, { x: 0.24, y: 0.9 }],
      [{ x: 0.78, y: 0.1 }, { x: 0.78, y: 0.9 }],
      [{ x: 0.24, y: 0.52 }, { x: 0.78, y: 0.52 }],
    ],
  ],
  I: [
    [[{ x: 0.52, y: 0.12 }, { x: 0.52, y: 0.9 }]],
    [
      [{ x: 0.24, y: 0.12 }, { x: 0.78, y: 0.12 }],
      [{ x: 0.52, y: 0.12 }, { x: 0.52, y: 0.9 }],
      [{ x: 0.24, y: 0.9 }, { x: 0.78, y: 0.9 }],
    ],
  ],
  O: [
    [
      { x: 0.5, y: 0.06 },
      { x: 0.22, y: 0.16 },
      { x: 0.1, y: 0.5 },
      { x: 0.22, y: 0.84 },
      { x: 0.5, y: 0.94 },
      { x: 0.78, y: 0.84 },
      { x: 0.9, y: 0.5 },
      { x: 0.78, y: 0.16 },
      { x: 0.5, y: 0.06 },
    ],
  ].map((stroke) => [stroke]),
  T: [
    [
      [{ x: 0.18, y: 0.12 }, { x: 0.82, y: 0.12 }],
      [{ x: 0.5, y: 0.12 }, { x: 0.5, y: 0.9 }],
    ],
  ],
  Z: [
    [
      [{ x: 0.2, y: 0.12 }, { x: 0.82, y: 0.12 }],
      [{ x: 0.82, y: 0.12 }, { x: 0.24, y: 0.9 }],
      [{ x: 0.24, y: 0.9 }, { x: 0.82, y: 0.9 }],
    ],
  ],
};

function templateVariantsForCharacter(character: string): Point[][][] {
  const base = DIGIT_TEMPLATE_POINTS[character] ? [[DIGIT_TEMPLATE_POINTS[character].map((point) => ({ ...point }))]] : [];

  return [...base, ...(EXTRA_TEMPLATE_STROKES[character] ?? [])];
}

function templateDistance(input: Point[], template: Point[]) {
  if (input.length === 0 || template.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  const count = Math.min(input.length, template.length);
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    total += distance(input[index], template[index]);
  }

  return total / count;
}

function normalizeStrokesToSquare(strokes: Point[][]): Point[][] {
  const points = flattenStrokes(strokes);
  const bounds = boundsForPoints(points);
  if (!bounds) {
    return [];
  }

  const size = Math.max(bounds.width, bounds.height, 1);
  const xInset = (1 - bounds.width / size) / 2;
  const yInset = (1 - bounds.height / size) / 2;

  return strokes.map((stroke) =>
    stroke.map((point) => ({
      x: clamp((point.x - bounds.x) / size + xInset, 0, 1),
      y: clamp((point.y - bounds.y) / size + yInset, 0, 1),
    })),
  );
}

function markRasterPoint(raster: Float32Array, point: Point) {
  const x = point.x * (RASTER_SIZE - 1);
  const y = point.y * (RASTER_SIZE - 1);
  const minX = Math.max(0, Math.floor(x - RASTER_LINE_RADIUS));
  const maxX = Math.min(RASTER_SIZE - 1, Math.ceil(x + RASTER_LINE_RADIUS));
  const minY = Math.max(0, Math.floor(y - RASTER_LINE_RADIUS));
  const maxY = Math.min(RASTER_SIZE - 1, Math.ceil(y + RASTER_LINE_RADIUS));

  for (let row = minY; row <= maxY; row += 1) {
    for (let column = minX; column <= maxX; column += 1) {
      const cellCenter = { x: column + 0.5, y: row + 0.5 };
      const cellDistance = distance(cellCenter, { x, y });
      if (cellDistance <= RASTER_LINE_RADIUS) {
        const index = row * RASTER_SIZE + column;
        raster[index] = Math.max(raster[index], 1 - cellDistance / (RASTER_LINE_RADIUS + 0.001));
      }
    }
  }
}

function rasterizeStrokes(strokes: Point[][]): Float32Array {
  const raster = new Float32Array(RASTER_SIZE * RASTER_SIZE);
  const normalized = normalizeStrokesToSquare(strokes);

  normalized.forEach((stroke) => {
    if (stroke.length === 0) {
      return;
    }

    markRasterPoint(raster, stroke[0]);
    for (let index = 1; index < stroke.length; index += 1) {
      const from = stroke[index - 1];
      const to = stroke[index];
      const steps = Math.max(1, Math.ceil(distance(from, to) * RASTER_SIZE * 2));
      for (let step = 1; step <= steps; step += 1) {
        const ratio = step / steps;
        markRasterPoint(raster, {
          x: from.x + (to.x - from.x) * ratio,
          y: from.y + (to.y - from.y) * ratio,
        });
      }
    }
  });

  return raster;
}

function rasterDistance(input: Float32Array, template: Float32Array) {
  let intersection = 0;
  let union = 0;

  for (let index = 0; index < input.length; index += 1) {
    intersection += Math.min(input[index], template[index]);
    union += Math.max(input[index], template[index]);
  }

  return union === 0 ? Number.POSITIVE_INFINITY : 1 - intersection / union;
}

function scoreCharacter(strokes: Point[][], character: string) {
  const variants = templateVariantsForCharacter(character);
  if (variants.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  const inputSample = normalizedSample(strokes);
  const inputRaster = rasterizeStrokes(strokes);

  return variants.reduce((bestScore, variant) => {
    const pathScore = templateDistance(inputSample, normalizedSample(variant));
    const imageScore = rasterDistance(inputRaster, rasterizeStrokes(variant));
    const combinedScore = Math.min(pathScore, imageScore * 0.72, pathScore * 0.45 + imageScore * 0.55);

    return Math.min(bestScore, combinedScore);
  }, Number.POSITIVE_INFINITY);
}

function hasEnoughInput(strokes: Point[][]) {
  return flattenStrokes(strokes).length >= 3;
}

function rankedCharacters(strokes: Point[][], allowedCharacters: readonly string[]) {
  return allowedCharacters.map((digit) => ({ digit, score: scoreCharacter(strokes, digit) })).sort((a, b) => a.score - b.score);
}

export function recognizeDigit(strokes: Point[][]): DigitRecognitionResult {
  return recognizeAllowedCharacter(strokes, DIGIT_CHARACTERS);
}

export function recognizeLetter(strokes: Point[][]): DigitRecognitionResult {
  return recognizeAllowedCharacter(strokes, LETTER_CHARACTERS);
}

export function recognizeDigitOrLetter(strokes: Point[][]): DigitRecognitionResult {
  return recognizeAllowedCharacter(strokes, [...DIGIT_CHARACTERS, ...LETTER_CHARACTERS]);
}

export function recognizeAllowedCharacter(strokes: Point[][], allowedCharacters: readonly string[]): DigitRecognitionResult {
  const rawBounds = boundsForPoints(flattenStrokes(strokes));
  if (rawBounds && rawBounds.width / Math.max(1, rawBounds.height) < 0.28 && hasEnoughInput(strokes)) {
    if (allowedCharacters.includes("1")) {
      return { recognized: "1", score: 0 };
    }
  }

  if (!hasEnoughInput(strokes)) {
    return { recognized: "?", score: Number.POSITIVE_INFINITY };
  }

  const ranked = rankedCharacters(strokes, allowedCharacters);
  const best = ranked[0];
  const second = ranked[1];

  if (
    !best ||
    best.score > Math.min(UNKNOWN_SCORE, GENERAL_MATCH_SCORE) ||
    (best.score > 0.22 && second && second.score - best.score < AMBIGUOUS_MARGIN)
  ) {
    return { recognized: "?", score: best?.score ?? Number.POSITIVE_INFINITY };
  }

  return { recognized: best.digit, score: best.score };
}

function groupStrokesByDigit(strokes: Point[][]): Point[][][] {
  const entries = strokes
    .map((stroke) => ({ bounds: boundsForPoints(stroke), stroke }))
    .filter((entry): entry is { bounds: Rect; stroke: Point[] } => entry.bounds !== null)
    .sort((a, b) => a.bounds.x - b.bounds.x);

  if (entries.length === 0) {
    return [];
  }

  const allBounds = boundsForPoints(entries.flatMap((entry) => entry.stroke));
  const gapThreshold = Math.max(16, (allBounds?.height ?? 100) * 0.18);
  const groups: Point[][][] = [[entries[0].stroke]];
  let previous = entries[0].bounds;

  entries.slice(1).forEach((entry) => {
    const gap = entry.bounds.x - (previous.x + previous.width);
    if (gap > gapThreshold && groups.length < 3) {
      groups.push([entry.stroke]);
    } else {
      groups[groups.length - 1].push(entry.stroke);
    }
    previous = entry.bounds;
  });

  return groups;
}

export function recognizeDigitSequence(strokes: Point[][]): DigitRecognitionResult {
  const groups = groupStrokesByDigit(strokes);
  if (groups.length === 0) {
    return { recognized: "?", score: Number.POSITIVE_INFINITY };
  }

  const results = groups.map((group) => recognizeAllowedCharacter(group, DIGIT_CHARACTERS));
  const recognized = results.map((result) => result.recognized).join("");
  const score = results.reduce((total, result) => total + result.score, 0) / results.length;

  return { recognized, score };
}

export function transformDigitStrokes(
  digit: string,
  x: number,
  y: number,
  width: number,
  height: number,
): Point[][] {
  return digitTemplateStrokes(digit).map((stroke) =>
    stroke.map((point) => ({
      x: x + clamp(point.x, 0, 1) * width,
      y: y + clamp(point.y, 0, 1) * height,
    })),
  );
}
