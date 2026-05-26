import { Maximize2, Minimize2, Pause, Play, RotateCcw, Shuffle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { KANJI_GRADE_1_AND_2_STROKE_DATA } from "./kanjiGrade1And2StrokeData";
import { KANA_STROKE_DATA } from "./kanaStrokeData";
import {
  buildStrokeTrace,
  closestProgressOnStrokeTrace,
  nextStrokeStepRange,
  pointOnStrokeTrace,
  requiresFreshTouchForStrokeTransition,
  strokeStepRanges,
  strokeStepRangeForTarget,
  type StrokeGlyph,
  type StrokeStepRange,
  type StrokeTrace,
  type StrokeTraceTarget,
} from "./kanaTrace";
import {
  pickDifferentKanaCharacters,
  pickNextKanaCharacter,
  type StrokeCharactersBySide,
} from "./kanaCharacters";
import type { DigitRecognitionResult } from "./digitRecognition";
import { recognizeMemoryDigitSequence } from "./onnxDigitRecognition";
import {
  clamp,
  distance,
  directionPreviewForSide,
  geometricModeForSide,
  getTargetPoint,
  type HandSide,
  type Point,
  pointOnCircle,
  pointOnPolygonPath,
  polygonSidesForSide,
  regularPolygonVertices,
  scoreFromDistance,
  type GeometricTraceMode,
  type TargetPoint,
  type TraceMode,
  type TraceSettings,
} from "./tracing";

type PointerState = {
  id: number;
  magnifierCenter: Point;
  pointerType: string;
  side: HandSide;
  point: Point;
};

type Metrics = Record<HandSide, { distance: number | null; score: number }>;
type Rect = Point & { width: number; height: number };
type MonitorPosition = { xRatio: number; yRatio: number };
type MonitorPositions = Record<HandSide, MonitorPosition | null>;
type PolygonPointRatios = Record<HandSide, Point[] | null>;
type CustomStartOffsets = Record<HandSide, number | null>;
type StartOffsets = Record<HandSide, number>;
type StrokeProgress = Record<HandSide, number>;
type KanaProgress = StrokeProgress;
type KanaCharactersBySide = StrokeCharactersBySide;
type EditMode = "none" | "vertices" | "starts";
type MonitorDrag = {
  pointerId: number;
  side: HandSide;
  offsetX: number;
  offsetY: number;
};
type VertexDrag = MonitorDrag & {
  index: number;
};
type VertexHit = {
  side: HandSide;
  index: number;
  vertex: Point;
  distance: number;
};
type StartDrag = {
  pointerId: number;
  side: HandSide;
};
type PendingStartIntent = {
  pointerId: number;
  side: HandSide;
  origin: Point;
  point: Point;
};
type StartHit = {
  side: HandSide;
  point: Point;
  distance: number;
};
type DigitMemoryPhase = "showing" | "input" | "result";
type DigitMemoryResult = DigitRecognitionResult & {
  isCorrect: boolean;
};
type DigitMemoryState = {
  phase: DigitMemoryPhase;
  prompts: Record<HandSide, string>;
  revealStartedAt: number;
  strokes: Record<HandSide, Point[][]>;
  results: Record<HandSide, DigitMemoryResult | null>;
};
type DigitStrokeDrag = {
  pointerId: number;
  side: HandSide;
  strokeIndex: number;
};

const INITIAL_SETTINGS: TraceSettings = {
  mode: "polygon",
  pathModes: {
    left: "polygon",
    right: "polygon",
  },
  polygonSides: 4,
  polygonSidesBySide: {
    left: 4,
    right: 4,
  },
  circleOffsetDegrees: 45,
  autoReverseEveryLaps: 5,
  lapDurationMs: 8_000,
  directions: {
    left: 1,
    right: 1,
  },
  speedMultipliers: {
    left: 0.5,
    right: 0.5,
  },
};

const SIDES: HandSide[] = ["left", "right"];
const POLYGON_SIDE_OPTIONS = [3, 4, 5, 6, 7, 8];
const SHAPE_OPTIONS = [...POLYGON_SIDE_OPTIONS.map((sides) => ({ label: `${sides}角形`, value: `polygon-${sides}` })), {
  label: "円",
  value: "circle",
}] as const;
const SPEED_OPTIONS = [0.1, 0.15, 0.2, 0.25, 0.35, 0.5, 0.625, 0.75, 1, 1.25, 1.5, 1.75, 2];
const AUTO_REVERSE_LAP_OPTIONS = Array.from({ length: 10 }, (_, index) => index + 1);
const VERTEX_HANDLE_RADIUS = 17;
const START_HANDLE_RADIUS = 22;
const START_DRAG_ACTIVATION_DISTANCE = 10;
const INITIAL_STROKE_PROGRESS: StrokeProgress = { left: 0, right: 0 };
const INITIAL_KANA_PROGRESS = INITIAL_STROKE_PROGRESS;
const KANA_COMPLETION_PROGRESS = 0.995;
const KANA_INPUT_LENIENCY = 1.35;
const STROKE_POINTER_MOVE_EPSILON = 1;
const TOUCH_MAGNIFIER_WIDTH = 132;
const TOUCH_MAGNIFIER_HEIGHT = 88;
const TOUCH_MAGNIFIER_SOURCE_WIDTH = 66;
const TOUCH_MAGNIFIER_SOURCE_HEIGHT = 44;
const TOUCH_MAGNIFIER_SOURCE_PADDING = 14;
const TOUCH_MAGNIFIER_DISTANCE = 118;
const DIGIT_MEMORY_REVEAL_MS = 2_000;
const DIGIT_MEMORY_PROMPT_OPTIONS: readonly string[] = "0123456789".split("");
const DIGIT_MEMORY_PROMPT_FONT = `"Comic Sans MS", "Marker Felt", "Hiragino Maru Gothic ProN", "Yuji Boku", cursive`;

type TraceTargets = Record<HandSide, TargetPoint | StrokeTraceTarget>;
type KanaTraceCache = {
  characters: StrokeCharactersBySide;
  glyphs: Record<string, StrokeGlyph>;
  height: number;
  traces: Record<HandSide, StrokeTrace>;
  width: number;
};

let kanaTraceCache: KanaTraceCache | null = null;

function handFromPoint(x: number, width: number): HandSide {
  return x < width / 2 ? "left" : "right";
}

function formatDistance(value: number | null) {
  return value === null ? "--" : `${Math.round(value)}px`;
}

type DistanceFeedback = {
  backgroundColor?: string;
  boxShadow?: string;
  valueColor?: string;
};

function lerp(from: number, to: number, ratio: number) {
  return from + (to - from) * ratio;
}

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function mixRgb(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  ratio: number,
) {
  const t = clamp01(ratio);

  return [
    Math.round(lerp(from[0], to[0], t)),
    Math.round(lerp(from[1], to[1], t)),
    Math.round(lerp(from[2], to[2], t)),
  ] as const;
}

function rgbaString(color: readonly [number, number, number], alpha: number) {
  return `rgba(${color[0]}, ${color[1]}, ${color[2]}, ${alpha})`;
}

function rgbString(color: readonly [number, number, number]) {
  return `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
}

function interpolateColorStops(
  value: number,
  stops: ReadonlyArray<{ color: readonly [number, number, number]; value: number }>,
) {
  if (value <= stops[0]!.value) {
    return stops[0]!.color;
  }

  for (let index = 1; index < stops.length; index += 1) {
    const previous = stops[index - 1]!;
    const next = stops[index]!;
    if (value <= next.value) {
      return mixRgb(previous.color, next.color, (value - previous.value) / (next.value - previous.value));
    }
  }

  return stops[stops.length - 1]!.color;
}

function distanceFeedback(value: number | null): DistanceFeedback {
  if (value === null) {
    return {};
  }

  const background = interpolateColorStops(value, [
    { value: 0, color: [192, 234, 207] as const },
    { value: 20, color: [125, 205, 144] as const },
    { value: 80, color: [241, 218, 110] as const },
    { value: 140, color: [234, 151, 76] as const },
    { value: 220, color: [226, 94, 88] as const },
  ]);
  const foreground = interpolateColorStops(value, [
    { value: 0, color: [24, 96, 63] as const },
    { value: 20, color: [28, 107, 87] as const },
    { value: 80, color: [128, 92, 14] as const },
    { value: 140, color: [146, 68, 16] as const },
    { value: 220, color: [170, 34, 26] as const },
  ]);
  const accent = interpolateColorStops(value, [
    { value: 0, color: [80, 167, 103] as const },
    { value: 20, color: [55, 150, 83] as const },
    { value: 80, color: [215, 172, 42] as const },
    { value: 140, color: [211, 112, 38] as const },
    { value: 220, color: [198, 58, 45] as const },
  ]);
  const emphasis = lerp(0.2, 0.34, clamp01(value / 220));

  return {
    backgroundColor: rgbaString(background, 0.24),
    boxShadow: `inset 0 0 0 1px ${rgbaString(accent, emphasis)}, inset 0 4px 0 0 ${rgbaString(accent, 0.92)}`,
    valueColor: rgbString(foreground),
  };
}

function sideLabel(side: HandSide) {
  return side === "left" ? "左" : "右";
}

function wrapProgress(value: number) {
  return ((value % 1) + 1) % 1;
}

function defaultStartOffset(side: HandSide, settings: TraceSettings) {
  if (side === "right") {
    return 0;
  }

  const geometricMode = geometricModeForSide(settings, side);

  if (geometricMode === "polygon") {
    return 1 / polygonSidesForSide(settings, side);
  }

  if (geometricMode === "circle") {
    return settings.circleOffsetDegrees / 360;
  }

  return 0;
}

function isStrokeTraceMode(mode: TraceMode) {
  return mode === "kana" || mode === "kanji-grade1-2";
}

function strokeDataForMode(mode: TraceMode): Record<string, StrokeGlyph> {
  return mode === "kanji-grade1-2" ? KANJI_GRADE_1_AND_2_STROKE_DATA : KANA_STROKE_DATA;
}

function labelForStrokeMode(mode: TraceMode) {
  if (mode === "digit-memory") {
    return "数字記憶";
  }

  return mode === "kanji-grade1-2" ? "小1・小2漢字" : "ひらがな";
}

function isDigitMemoryMode(mode: TraceMode) {
  return mode === "digit-memory";
}

function labelForGeometricSide(settings: TraceSettings, side: HandSide) {
  const mode = geometricModeForSide(settings, side);

  return mode === "polygon" ? `${polygonSidesForSide(settings, side)}角形` : "円";
}

function shapeSelectionValueForSide(settings: TraceSettings, side: HandSide) {
  const mode = geometricModeForSide(settings, side);

  return mode === "circle" ? "circle" : `polygon-${polygonSidesForSide(settings, side)}`;
}

function displaySpeedMultiplier(value: number) {
  return value / 0.5;
}

function formatDisplaySpeed(value: number) {
  return `${displaySpeedMultiplier(value).toFixed(2).replace(/0$/, "").replace(/\.0$/, "")}x`;
}

function startOffsetsForSettings(
  settings: TraceSettings,
  customStartOffsets: CustomStartOffsets,
): StartOffsets {
  return {
    left: wrapProgress(customStartOffsets.left ?? defaultStartOffset("left", settings)),
    right: wrapProgress(customStartOffsets.right ?? defaultStartOffset("right", settings)),
  };
}

function randomDigitPrompt(random = Math.random) {
  const length = random() < 0.55 ? 1 : 2;
  const digits = Array.from({ length }, () => DIGIT_MEMORY_PROMPT_OPTIONS[Math.floor(random() * DIGIT_MEMORY_PROMPT_OPTIONS.length)] ?? "0");

  return digits.join("");
}

function createDigitMemoryState(now = performance.now(), random = Math.random): DigitMemoryState {
  return {
    phase: "showing",
    prompts: {
      left: randomDigitPrompt(random),
      right: randomDigitPrompt(random),
    },
    revealStartedAt: now,
    strokes: {
      left: [],
      right: [],
    },
    results: {
      left: null,
      right: null,
    },
  };
}

function drawPolygonLabels(
  context: CanvasRenderingContext2D,
  vertices: Point[],
  side: HandSide,
  hue: number,
  width: number,
) {
  vertices.forEach((vertex, index) => {
    const labelIndex = side === "left" ? (index - 1 + vertices.length) % vertices.length : index;
    const label = String.fromCharCode(65 + labelIndex);

    context.fillStyle = "rgba(255, 255, 255, 0.88)";
    context.strokeStyle = `hsla(${hue}, 54%, 36%, 0.78)`;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(vertex.x, vertex.y, 9, 0, Math.PI * 2);
    context.fill();
    context.stroke();

    context.fillStyle = `hsla(${hue}, 42%, 24%, 0.7)`;
    context.font = `700 ${Math.max(13, width * 0.014)}px system-ui`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, vertex.x, vertex.y - 18);
  });
}

function traceGeometry(width: number, height: number) {
  const sideWidth = width / 2;
  const centerY = height * 0.59;
  const horizontalRadius = sideWidth * 0.39;
  const verticalRadius = Math.min(centerY - 124, height - centerY - 22);
  const radius = Math.max(72, Math.min(horizontalRadius, verticalRadius));
  const centers: Record<HandSide, Point> = {
    left: { x: width * 0.28, y: centerY },
    right: { x: width * 0.72, y: centerY },
  };

  return { centers, radius };
}

function effectiveLapDuration(settings: TraceSettings) {
  return settings.lapDurationMs;
}

function kanaBoundsForSide(side: HandSide, width: number, height: number): StrokeTrace["bounds"] {
  const sideWidth = width / 2;
  const sideX = side === "left" ? 0 : sideWidth;
  const insetX = Math.max(12, sideWidth * 0.035);
  const top = Math.max(48, height * 0.12);
  const bottom = Math.max(12, height * 0.035);
  const availableHeight = Math.max(96, height - top - bottom);

  return {
    x: sideX + insetX,
    y: top,
    width: Math.max(120, sideWidth - insetX * 2),
    height: Math.min(availableHeight, Math.max(112, height * 0.74)),
  };
}

function strokeTracesForCanvas(
  glyphs: Record<string, StrokeGlyph>,
  characters: StrokeCharactersBySide,
  width: number,
  height: number,
): Record<HandSide, StrokeTrace> {
  if (
    kanaTraceCache &&
    kanaTraceCache.glyphs === glyphs &&
    kanaTraceCache.width === width &&
    kanaTraceCache.height === height &&
    kanaTraceCache.characters.left === characters.left &&
    kanaTraceCache.characters.right === characters.right
  ) {
    return kanaTraceCache.traces;
  }

  const traces = {
    left: buildStrokeTrace(characters.left, glyphs, kanaBoundsForSide("left", width, height)),
    right: buildStrokeTrace(characters.right, glyphs, kanaBoundsForSide("right", width, height)),
  };
  kanaTraceCache = { characters, glyphs, height, traces, width };

  return traces;
}

function kanaAdvanceDistance(trace: StrokeTrace) {
  return Math.max(18, Math.min(72, trace.bounds.height * 0.12));
}

function kanaStrokeStartLockDistance(trace: StrokeTrace) {
  return Math.max(18, Math.min(42, trace.bounds.height * 0.09));
}

function kanaTraceTolerance(trace: StrokeTrace) {
  return Math.max(52, Math.min(112, trace.bounds.height * 0.24));
}

function kanaNextStartTolerance(trace: StrokeTrace) {
  return Math.max(48, Math.min(96, trace.bounds.height * 0.2));
}

function isShortKanaMark(trace: StrokeTrace, range: { strokeStartProgress: number; strokeEndProgress: number }) {
  return strokeRangeLength(trace, range) <= trace.bounds.height * 0.22;
}

function kanaAdvanceDistanceForStep(
  trace: StrokeTrace,
  step: StrokeStepRange | null,
  nextStep: StrokeStepRange | null,
  mode: TraceMode,
) {
  if (step && nextStep && requiresFreshTouchForNextStroke(trace, step, nextStep, mode)) {
    return Math.max(10, Math.min(28, trace.bounds.height * 0.06));
  }

  return kanaAdvanceDistance(trace);
}

function kanaTraceToleranceForStep(
  trace: StrokeTrace,
  step: StrokeStepRange | null,
  nextStep: StrokeStepRange | null,
  mode: TraceMode,
) {
  if (step && nextStep && requiresFreshTouchForNextStroke(trace, step, nextStep, mode)) {
    return Math.max(24, Math.min(46, trace.bounds.height * 0.1));
  }

  return kanaTraceTolerance(trace);
}

function kanaNextStartToleranceForStep(
  trace: StrokeTrace,
  currentStep: StrokeStepRange | null,
  nextStep: StrokeStepRange | null,
) {
  if (currentStep && nextStep && isShortKanaMark(trace, currentStep) && isShortKanaMark(trace, nextStep)) {
    return Math.max(18, Math.min(34, trace.bounds.height * 0.075));
  }

  return kanaNextStartTolerance(trace);
}

function requiresPreciseStrokeEntry(
  trace: StrokeTrace,
  step: StrokeStepRange | null,
  currentProgress: number,
) {
  if (!step) {
    return false;
  }

  const startLockProgress = kanaStrokeStartLockDistance(trace) / trace.totalLength;

  return currentProgress <= step.strokeStartProgress + startLockProgress;
}

function getKanaTargets(
  kanaTraces: Record<HandSide, StrokeTrace>,
  kanaProgress: Record<HandSide, number>,
): TraceTargets {
  return {
    left: pointOnStrokeTrace(kanaTraces.left, kanaProgress.left),
    right: pointOnStrokeTrace(kanaTraces.right, kanaProgress.right),
  };
}

function strokeRangeLength(trace: StrokeTrace, range: Pick<StrokeStepRange, "strokeStartProgress" | "strokeEndProgress">) {
  return Math.max(0, (range.strokeEndProgress - range.strokeStartProgress) * trace.totalLength);
}

function requiresFreshTouchForNextStroke(
  trace: StrokeTrace,
  currentStep: StrokeStepRange,
  nextStep: StrokeStepRange,
  mode: TraceMode,
) {
  return requiresFreshTouchForStrokeTransition(trace, currentStep, nextStep, mode === "kanji-grade1-2");
}

function clampPointToSide(point: Point, side: HandSide, width: number, height: number): Point {
  const inset = 8;
  const leftBound = side === "left" ? inset : width / 2 + inset;
  const rightBound = side === "left" ? width / 2 - inset : width - inset;

  return {
    x: clamp(point.x, leftBound, rightBound),
    y: clamp(point.y, inset, height - inset),
  };
}

function pointsToRatios(points: Point[], width: number, height: number): Point[] {
  return points.map((point) => ({
    x: point.x / Math.max(1, width),
    y: point.y / Math.max(1, height),
  }));
}

function polygonPointsForSide(
  side: HandSide,
  settings: TraceSettings,
  center: Point,
  radius: number,
  width: number,
  height: number,
  polygonPointRatios: PolygonPointRatios,
) {
  const defaults = regularPolygonVertices(polygonSidesForSide(settings, side), center, radius);
  const saved = polygonPointRatios[side] ?? [];

  return defaults.map((defaultPoint, index) => {
    const savedPoint = saved[index];
    if (!savedPoint) {
      return defaultPoint;
    }

    return clampPointToSide(
      {
        x: savedPoint.x * width,
        y: savedPoint.y * height,
      },
      side,
      width,
      height,
    );
  });
}

function polygonPointsBySide(
  settings: TraceSettings,
  centers: Record<HandSide, Point>,
  radius: number,
  width: number,
  height: number,
  polygonPointRatios: PolygonPointRatios,
): Record<HandSide, Point[]> {
  return {
    left: polygonPointsForSide("left", settings, centers.left, radius, width, height, polygonPointRatios),
    right: polygonPointsForSide("right", settings, centers.right, radius, width, height, polygonPointRatios),
  };
}

function fitPointsToMiniature(points: Point[], center: Point, radius: number): Point[] {
  if (points.length === 0) {
    return [];
  }

  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  const sourceWidth = Math.max(1, maxX - minX);
  const sourceHeight = Math.max(1, maxY - minY);
  const scale = Math.min((radius * 2) / sourceWidth, (radius * 2) / sourceHeight);
  const sourceCenter = {
    x: minX + sourceWidth / 2,
    y: minY + sourceHeight / 2,
  };

  return points.map((point) => ({
    x: center.x + (point.x - sourceCenter.x) * scale,
    y: center.y + (point.y - sourceCenter.y) * scale,
  }));
}

function fitPointToMiniature(point: Point, sourcePoints: Point[], center: Point, radius: number): Point {
  if (sourcePoints.length === 0) {
    return center;
  }

  const minX = Math.min(...sourcePoints.map((item) => item.x));
  const maxX = Math.max(...sourcePoints.map((item) => item.x));
  const minY = Math.min(...sourcePoints.map((item) => item.y));
  const maxY = Math.max(...sourcePoints.map((item) => item.y));
  const sourceWidth = Math.max(1, maxX - minX);
  const sourceHeight = Math.max(1, maxY - minY);
  const scale = Math.min((radius * 2) / sourceWidth, (radius * 2) / sourceHeight);
  const sourceCenter = {
    x: minX + sourceWidth / 2,
    y: minY + sourceHeight / 2,
  };

  return {
    x: center.x + (point.x - sourceCenter.x) * scale,
    y: center.y + (point.y - sourceCenter.y) * scale,
  };
}

function closestProgressOnSegment(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return { t: 0, point: from, distance: distance(point, from) };
  }

  const t = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
  const projected = {
    x: from.x + dx * t,
    y: from.y + dy * t,
  };

  return { t, point: projected, distance: distance(point, projected) };
}

function closestProgressOnPolygonPath(point: Point, vertices: Point[]) {
  if (vertices.length <= 1) {
    return 0;
  }

  let closest = { distance: Number.POSITIVE_INFINITY, progress: 0 };
  vertices.forEach((vertex, index) => {
    const next = vertices[(index + 1) % vertices.length];
    const projection = closestProgressOnSegment(point, vertex, next);
    if (projection.distance < closest.distance) {
      closest = {
        distance: projection.distance,
        progress: (index + projection.t) / vertices.length,
      };
    }
  });

  return wrapProgress(closest.progress);
}

function progressOnCircle(point: Point, center: Point) {
  const angle = Math.atan2(point.y - center.y, point.x - center.x);

  return wrapProgress(angle / (Math.PI * 2));
}

function getTargets(
  settings: TraceSettings,
  elapsedMs: number,
  centers: Record<HandSide, Point>,
  radius: number,
  polygonPoints: Record<HandSide, Point[]>,
  startOffsets: StartOffsets,
) {
  return {
    left: getTargetPoint(
      "left",
      elapsedMs,
      settings,
      centers.left,
      radius,
      polygonPoints.left,
      startOffsets.left,
    ),
    right: getTargetPoint(
      "right",
      elapsedMs,
      settings,
      centers.right,
      radius,
      polygonPoints.right,
      startOffsets.right,
    ),
  };
}

function monitorPanelSize(width: number): Pick<Rect, "width" | "height"> {
  return {
    width: Math.min(208, Math.max(148, width * 0.16)),
    height: 104,
  };
}

function roundedRectPath(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  if (typeof context.roundRect === "function") {
    context.roundRect(x, y, width, height, radius);
    return;
  }

  const safeRadius = Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2);
  context.moveTo(x + safeRadius, y);
  context.lineTo(x + width - safeRadius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + safeRadius);
  context.lineTo(x + width, y + height - safeRadius);
  context.quadraticCurveTo(x + width, y + height, x + width - safeRadius, y + height);
  context.lineTo(x + safeRadius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - safeRadius);
  context.lineTo(x, y + safeRadius);
  context.quadraticCurveTo(x, y, x + safeRadius, y);
}

function monitorRectForSide(
  side: HandSide,
  centerX: number,
  canvasWidth: number,
  canvasHeight: number,
  monitorPositions: MonitorPositions,
): Rect {
  const size = monitorPanelSize(canvasWidth);
  const saved = monitorPositions[side];
  const centerBias = canvasWidth * 0.15;
  const defaultCenterX = side === "left" ? centerX + centerBias : centerX - centerBias;
  const defaultX = defaultCenterX - size.width / 2;
  const defaultY = 8;
  const rawX = saved ? saved.xRatio * canvasWidth : defaultX;
  const rawY = saved ? saved.yRatio * canvasHeight : defaultY;

  return {
    ...size,
    x: clamp(rawX, 8, canvasWidth - size.width - 8),
    y: clamp(rawY, 8, canvasHeight - size.height - 8),
  };
}

function hitTestMonitor(
  point: Point,
  centers: Record<HandSide, Point>,
  canvasWidth: number,
  canvasHeight: number,
  monitorPositions: MonitorPositions,
): { side: HandSide; rect: Rect } | null {
  for (const side of SIDES) {
    const rect = monitorRectForSide(side, centers[side].x, canvasWidth, canvasHeight, monitorPositions);
    const isInside =
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height;

    if (isInside) {
      return { side, rect };
    }
  }

  return null;
}

function drawSideMonitor(
  context: CanvasRenderingContext2D,
  settings: TraceSettings,
  side: HandSide,
  targetProgress: number,
  reverseTriggerProgress: number,
  elapsedMs: number,
  rect: Rect,
  polygonPoints: Point[],
  sourceCenter: Point,
  sourceRadius: number,
  pointerPoint?: Point,
) {
  const radius = Math.min(30, rect.width * 0.15, rect.height * 0.26);
  const miniCenter = { x: rect.x + rect.width / 2, y: rect.y + 52 };
  const hue = side === "left" ? 184 : 8;
  const directionPreview = directionPreviewForSide(side, elapsedMs, settings);
  const previewPulse = 0.5 + 0.5 * Math.sin(elapsedMs / 220);
  const isReversePreviewActive = directionPreview.isLastLapBeforeAutoReverse;
  const miniPolygonPoints = fitPointsToMiniature(polygonPoints, miniCenter, radius);
  const geometricMode = geometricModeForSide(settings, side);
  const target =
    geometricMode === "polygon"
      ? pointOnPolygonPath(miniPolygonPoints, targetProgress)
      : pointOnCircle(targetProgress, miniCenter, radius);
  const reverseTriggerPoint =
    geometricMode === "polygon"
      ? pointOnPolygonPath(miniPolygonPoints, reverseTriggerProgress)
      : pointOnCircle(reverseTriggerProgress, miniCenter, radius);
  const pointer =
    pointerPoint === undefined
      ? null
      : geometricMode === "polygon"
        ? fitPointToMiniature(pointerPoint, polygonPoints, miniCenter, radius)
        : {
            x: miniCenter.x + ((pointerPoint.x - sourceCenter.x) / Math.max(1, sourceRadius)) * radius,
            y: miniCenter.y + ((pointerPoint.y - sourceCenter.y) / Math.max(1, sourceRadius)) * radius,
          };

  context.save();
  context.fillStyle = "rgba(255, 255, 255, 0.78)";
  context.strokeStyle = "rgba(45, 43, 39, 0.14)";
  context.lineWidth = 1;
  context.beginPath();
  roundedRectPath(context, rect.x, rect.y, rect.width, rect.height, 8);
  context.fill();
  context.stroke();

  context.fillStyle = "rgba(45, 43, 39, 0.64)";
  context.font = "600 11px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(`${side === "left" ? "左手" : "右手"} 現在点`, rect.x + rect.width / 2, rect.y + 14);

  if (isReversePreviewActive) {
    const badgeWidth = Math.min(rect.width - 20, 82);
    const badgeHeight = 16;
    const badgeX = rect.x + rect.width / 2 - badgeWidth / 2;
    const badgeY = rect.y + rect.height - 24;
    context.fillStyle = `rgba(214, 128, 39, ${0.18 + previewPulse * 0.24})`;
    context.strokeStyle = `rgba(189, 101, 18, ${0.3 + previewPulse * 0.34})`;
    context.lineWidth = 1;
    context.beginPath();
    roundedRectPath(context, badgeX, badgeY, badgeWidth, badgeHeight, 8);
    context.fill();
    context.stroke();
    context.fillStyle = `rgba(128, 65, 12, ${0.82 + previewPulse * 0.18})`;
    context.font = "700 9px system-ui";
    context.fillText("次で逆回転", rect.x + rect.width / 2, badgeY + badgeHeight / 2 + 0.5);
  }

  context.fillStyle = "rgba(45, 43, 39, 0.32)";
  for (let index = 0; index < 3; index += 1) {
    context.beginPath();
    context.arc(rect.x + rect.width - 16 + index * 4, rect.y + 14, 1.2, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = `hsla(${hue}, 36%, 42%, 0.34)`;
  context.fillStyle = `hsla(${hue}, 64%, 44%, 0.96)`;
  context.lineWidth = 3;
  context.lineCap = "round";
  context.lineJoin = "round";

  if (geometricMode === "polygon") {
    context.beginPath();
    miniPolygonPoints.forEach((vertex, index) => {
      if (index === 0) {
        context.moveTo(vertex.x, vertex.y);
      } else {
        context.lineTo(vertex.x, vertex.y);
      }
    });
    context.closePath();
    context.stroke();
  } else {
    context.beginPath();
    context.arc(miniCenter.x, miniCenter.y, radius, 0, Math.PI * 2);
    context.stroke();
  }

  if (isReversePreviewActive) {
    context.save();
    context.strokeStyle = `rgba(214, 128, 39, ${0.34 + previewPulse * 0.42})`;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(reverseTriggerPoint.x, reverseTriggerPoint.y, 8 + previewPulse * 3, 0, Math.PI * 2);
    context.stroke();

    context.fillStyle = `rgba(214, 128, 39, ${0.7 + previewPulse * 0.22})`;
    context.beginPath();
    context.arc(reverseTriggerPoint.x, reverseTriggerPoint.y, 3.2, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  context.beginPath();
  context.arc(target.x, target.y, 7, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "rgba(255, 255, 255, 0.9)";
  context.lineWidth = 2;
  context.stroke();

  if (pointer) {
    context.strokeStyle = `hsla(${hue}, 64%, 28%, 0.34)`;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(pointer.x, pointer.y);
    context.lineTo(target.x, target.y);
    context.stroke();

    context.fillStyle = "rgba(255, 255, 255, 0.95)";
    context.strokeStyle = `hsla(${hue}, 72%, 34%, 0.95)`;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(pointer.x, pointer.y, 4.5, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  }

  context.restore();
}

function drawKanaTrace(
  context: CanvasRenderingContext2D,
  trace: StrokeTrace,
  side: HandSide,
  target: TargetPoint | StrokeTraceTarget,
  mode: TraceMode,
  width: number,
) {
  const hue = side === "left" ? 184 : 8;
  const titleY = Math.max(26, trace.bounds.y - 32);
  const wordY = Math.max(48, trace.bounds.y - 8);

  context.save();
  context.fillStyle = "rgba(45, 43, 39, 0.72)";
  context.font = `600 ${Math.max(16, width * 0.017)}px system-ui`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(side === "left" ? "左手" : "右手", trace.bounds.x + trace.bounds.width / 2, titleY);

  context.fillStyle = `hsla(${hue}, 44%, 30%, 0.8)`;
  context.font = `700 ${Math.max(20, width * 0.022)}px system-ui`;
  context.fillText(trace.word, trace.bounds.x + trace.bounds.width / 2, wordY);

  context.lineCap = "round";
  context.lineJoin = "round";
  const ranges = strokeStepRanges(trace);
  let activeRangeIndex = -1;
  let completedRangeIndex = -1;

  if ("characterIndex" in target) {
    const currentRange = strokeStepRangeForTarget(trace, target);
    if (currentRange) {
      const currentRangeIndex = ranges.findIndex(
        (range) => range.characterIndex === currentRange.characterIndex && range.strokeIndex === currentRange.strokeIndex,
      );
      const nextRange = nextStrokeStepRange(trace, currentRange);
      const strokeEndBuffer = Math.max(0.004, (trace.holdLength / trace.totalLength) * 0.15);
      const awaitingFreshNextStroke =
        nextRange !== null &&
        requiresFreshTouchForNextStroke(trace, currentRange, nextRange, mode) &&
        target.progress >= currentRange.strokeEndProgress - strokeEndBuffer;

      if (awaitingFreshNextStroke && currentRangeIndex >= 0) {
        activeRangeIndex = Math.min(currentRangeIndex + 1, ranges.length - 1);
        completedRangeIndex = currentRangeIndex;
      } else {
        activeRangeIndex = currentRangeIndex;
        completedRangeIndex = currentRangeIndex - 1;
      }
    }
  }

  trace.segments.forEach((segment, index) => {
    if (segment.points.length === 0) {
      return;
    }

    const isActive = index === activeRangeIndex;
    const isCompleted = index <= completedRangeIndex;
    context.strokeStyle = isActive
      ? `hsla(${hue}, 62%, 30%, 0.9)`
      : isCompleted
        ? `hsla(${hue}, 46%, 34%, 0.5)`
        : `hsla(${hue}, 30%, 44%, 0.22)`;
    context.lineWidth = isActive ? Math.max(10, width * 0.009) : isCompleted ? Math.max(6, width * 0.0055) : Math.max(3.5, width * 0.004);
    context.beginPath();
    segment.points.forEach((point, index) => {
      if (index === 0) {
        context.moveTo(point.x, point.y);
      } else {
        context.lineTo(point.x, point.y);
      }
    });
    context.stroke();

    const first = segment.points[0];
    context.fillStyle = isActive
      ? `hsla(${hue}, 72%, 38%, 0.92)`
      : isCompleted
        ? `hsla(${hue}, 44%, 42%, 0.52)`
        : "rgba(255, 255, 255, 0.72)";
    context.strokeStyle = `hsla(${hue}, 42%, 38%, 0.42)`;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(first.x, first.y, isActive ? 8 : isCompleted ? 5.5 : 4, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  });

  context.restore();
}

function drawStartHandle(
  context: CanvasRenderingContext2D,
  point: Point,
  side: HandSide,
  width: number,
  isEditing: boolean,
) {
  const hue = side === "left" ? 184 : 8;
  const radius = isEditing ? 15 : 10;

  context.save();
  context.fillStyle = isEditing ? `hsla(${hue}, 72%, 38%, 0.96)` : `hsla(${hue}, 42%, 42%, 0.34)`;
  context.strokeStyle = "rgba(255, 255, 255, 0.94)";
  context.lineWidth = isEditing ? 4 : 2;
  context.beginPath();
  context.arc(point.x, point.y, radius, 0, Math.PI * 2);
  context.fill();
  context.stroke();

  if (isEditing) {
    context.fillStyle = "rgba(45, 43, 39, 0.72)";
    context.font = `700 ${Math.max(12, width * 0.012)}px system-ui`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("開始", point.x, point.y + 28);
  }

  context.restore();
}

function clampMagnifierCenter(point: Point, width: number, height: number): Point {
  const halfWidth = TOUCH_MAGNIFIER_WIDTH / 2;
  const halfHeight = TOUCH_MAGNIFIER_HEIGHT / 2;
  const inset = 10;

  return {
    x: clamp(point.x, halfWidth + inset, width - halfWidth - inset),
    y: clamp(point.y, halfHeight + inset, height - halfHeight - inset),
  };
}

export function circleIntersectsRect(center: Point, radius: number, rect: Rect, padding = 0) {
  const closestX = clamp(center.x, rect.x - padding, rect.x + rect.width + padding);
  const closestY = clamp(center.y, rect.y - padding, rect.y + rect.height + padding);

  return distance(center, { x: closestX, y: closestY }) <= radius;
}

export function pickMagnifierCandidate(
  point: Point,
  _side: HandSide,
  width: number,
  height: number,
  _avoidRects: Rect[] = [],
): Point {
  return clampMagnifierCenter({ x: point.x, y: point.y - TOUCH_MAGNIFIER_DISTANCE }, width, height);
}

function nextMagnifierCenter(
  _existingPointer: PointerState | undefined,
  point: Point,
  side: HandSide,
  width: number,
  height: number,
): Point {
  return pickMagnifierCandidate(point, side, width, height);
}

export function isPointInsideMagnifierSource(pointerPoint: Point, targetPoint: Point) {
  return (
    Math.abs(targetPoint.x - pointerPoint.x) <= TOUCH_MAGNIFIER_SOURCE_WIDTH / 2 + TOUCH_MAGNIFIER_SOURCE_PADDING &&
    Math.abs(targetPoint.y - pointerPoint.y) <= TOUCH_MAGNIFIER_SOURCE_HEIGHT / 2 + TOUCH_MAGNIFIER_SOURCE_PADDING
  );
}

function drawTouchMagnifier(
  context: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  pointer: PointerState,
  width: number,
  height: number,
) {
  if (pointer.pointerType === "mouse") {
    return;
  }

  const pixelRatio = sourceCanvas.width / Math.max(1, width);
  const lensWidth = TOUCH_MAGNIFIER_WIDTH;
  const lensHeight = TOUCH_MAGNIFIER_HEIGHT;
  const halfLensWidth = lensWidth / 2;
  const halfLensHeight = lensHeight / 2;
  const sourceWidth = TOUCH_MAGNIFIER_SOURCE_WIDTH * pixelRatio;
  const sourceHeight = TOUCH_MAGNIFIER_SOURCE_HEIGHT * pixelRatio;
  const sourceX = clamp(
    (pointer.point.x - TOUCH_MAGNIFIER_SOURCE_WIDTH / 2) * pixelRatio,
    0,
    Math.max(0, sourceCanvas.width - sourceWidth),
  );
  const sourceY = clamp(
    (pointer.point.y - TOUCH_MAGNIFIER_SOURCE_HEIGHT / 2) * pixelRatio,
    0,
    Math.max(0, sourceCanvas.height - sourceHeight),
  );
  const center = clampMagnifierCenter(pointer.magnifierCenter, width, height);
  const lensX = center.x - halfLensWidth;
  const lensY = center.y - halfLensHeight;
  const lensRadius = 12;
  const hue = pointer.side === "left" ? 184 : 8;

  context.save();
  context.strokeStyle = `hsla(${hue}, 48%, 34%, 0.18)`;
  context.lineWidth = 1.5;
  context.beginPath();
  context.moveTo(pointer.point.x, pointer.point.y);
  context.lineTo(center.x, center.y);
  context.stroke();
  context.restore();

  context.save();
  context.shadowColor = "rgba(45, 43, 39, 0.28)";
  context.shadowBlur = 18;
  context.shadowOffsetY = 8;
  context.fillStyle = "rgba(255, 255, 255, 0.92)";
  context.beginPath();
  roundedRectPath(context, lensX - 4, lensY - 4, lensWidth + 8, lensHeight + 8, lensRadius + 4);
  context.fill();
  context.restore();

  context.save();
  context.beginPath();
  roundedRectPath(context, lensX, lensY, lensWidth, lensHeight, lensRadius);
  context.clip();
  context.fillStyle = "#f7f3ea";
  context.fillRect(lensX, lensY, lensWidth, lensHeight);
  context.drawImage(
    sourceCanvas,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    lensX,
    lensY,
    lensWidth,
    lensHeight,
  );
  context.restore();

  context.save();
  context.strokeStyle = "rgba(255, 255, 255, 0.95)";
  context.lineWidth = 4;
  context.beginPath();
  roundedRectPath(context, lensX, lensY, lensWidth, lensHeight, lensRadius);
  context.stroke();
  context.strokeStyle = `hsla(${hue}, 58%, 34%, 0.72)`;
  context.lineWidth = 2;
  context.stroke();
  context.fillStyle = `hsla(${hue}, 68%, 42%, 0.9)`;
  context.beginPath();
  context.arc(center.x, center.y, 3.2, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function reverseTriggerPointForSide(
  settings: TraceSettings,
  side: HandSide,
  center: Point,
  radius: number,
  polygonPoints: Point[],
  startOffset: number,
) {
  return geometricModeForSide(settings, side) === "polygon"
    ? pointOnPolygonPath(polygonPoints, startOffset)
    : pointOnCircle(startOffset, center, radius);
}

function drawReverseTriggerPoint(
  context: CanvasRenderingContext2D,
  point: Point,
  hue: number,
  elapsedMs: number,
) {
  const pulse = 0.5 + 0.5 * Math.sin(elapsedMs / 220);

  context.save();
  context.strokeStyle = `rgba(214, 128, 39, ${0.34 + pulse * 0.46})`;
  context.fillStyle = `rgba(214, 128, 39, ${0.56 + pulse * 0.28})`;
  context.lineWidth = 3;
  context.beginPath();
  context.arc(point.x, point.y, 13 + pulse * 5, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  context.arc(point.x, point.y, 4.4 + pulse * 1.6, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = `hsla(${hue}, 72%, 28%, ${0.18 + pulse * 0.22})`;
  context.lineWidth = 2;
  context.beginPath();
  context.arc(point.x, point.y, 22 + pulse * 7, 0, Math.PI * 2);
  context.stroke();
  context.restore();
}

function digitMemoryBoundsForSide(side: HandSide, width: number, height: number): Rect {
  const sideWidth = width / 2;
  const x = side === "left" ? 18 : sideWidth + 18;
  const top = Math.max(48, height * 0.1);

  return {
    x,
    y: top,
    width: sideWidth - 36,
    height: Math.max(160, height - top - 28),
  };
}

function drawDigitMemory(
  context: CanvasRenderingContext2D,
  digitMemory: DigitMemoryState,
  pointers: PointerState[],
  width: number,
  height: number,
) {
  for (const side of SIDES) {
    const rect = digitMemoryBoundsForSide(side, width, height);
    const hue = side === "left" ? 184 : 8;
    const result = digitMemory.results[side];
    const pointer = pointers.find((item) => item.side === side);

    context.save();
    context.fillStyle = "rgba(255, 255, 255, 0.36)";
    context.strokeStyle = `hsla(${hue}, 28%, 42%, 0.22)`;
    context.lineWidth = 2;
    context.beginPath();
    roundedRectPath(context, rect.x, rect.y, rect.width, rect.height, 8);
    context.fill();
    context.stroke();

    context.fillStyle = "rgba(45, 43, 39, 0.72)";
    context.font = `700 ${Math.max(18, width * 0.018)}px system-ui`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(side === "left" ? "左手" : "右手", rect.x + rect.width / 2, rect.y + 28);

    if (digitMemory.phase === "showing") {
      context.fillStyle = `hsla(${hue}, 44%, 28%, 0.9)`;
      const promptScale = digitMemory.prompts[side].length > 1 ? 0.24 : 0.34;
      context.font = `800 ${Math.max(78, Math.min(rect.width * promptScale, rect.height * 0.46))}px ${DIGIT_MEMORY_PROMPT_FONT}`;
      context.fillText(digitMemory.prompts[side], rect.x + rect.width / 2, rect.y + rect.height / 2);
    } else {
      context.strokeStyle = `hsla(${hue}, 64%, 34%, 0.82)`;
      context.lineWidth = Math.max(5, width * 0.006);
      context.lineCap = "round";
      context.lineJoin = "round";
      digitMemory.strokes[side].forEach((stroke) => {
        if (stroke.length === 0) {
          return;
        }

        context.beginPath();
        stroke.forEach((point, index) => {
          if (index === 0) {
            context.moveTo(point.x, point.y);
          } else {
            context.lineTo(point.x, point.y);
          }
        });
        context.stroke();
      });

      context.fillStyle = "rgba(45, 43, 39, 0.42)";
      context.font = `700 ${Math.max(20, width * 0.02)}px system-ui`;
      if (digitMemory.strokes[side].length === 0) {
        context.fillText("ここに書く", rect.x + rect.width / 2, rect.y + rect.height / 2);
      }
    }

    if (digitMemory.phase === "result" && result) {
      const label = result.isCorrect ? "正解" : "もう一度";
      context.fillStyle = result.isCorrect ? "rgba(37, 124, 78, 0.92)" : "rgba(176, 74, 54, 0.92)";
      context.font = `800 ${Math.max(22, width * 0.022)}px system-ui`;
      context.fillText(`${label}  ${result.recognized}`, rect.x + rect.width / 2, rect.y + rect.height - 46);
      context.fillStyle = "rgba(45, 43, 39, 0.54)";
      context.font = `700 ${Math.max(14, width * 0.014)}px system-ui`;
      context.fillText(`正解 ${digitMemory.prompts[side]}`, rect.x + rect.width / 2, rect.y + rect.height - 20);
    }

    if (pointer) {
      context.fillStyle = `hsla(${hue}, 72%, 34%, 0.14)`;
      context.strokeStyle = `hsla(${hue}, 72%, 30%, 0.34)`;
      context.lineWidth = 2;
      context.beginPath();
      context.arc(pointer.point.x, pointer.point.y, 18, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }

    context.restore();
  }
}

function drawApp(
  canvas: HTMLCanvasElement,
  settings: TraceSettings,
  elapsedMs: number,
  isRunning: boolean,
  pointers: PointerState[],
  monitorPositions: MonitorPositions,
  polygonPointRatios: PolygonPointRatios,
  customStartOffsets: CustomStartOffsets,
  editMode: EditMode,
  isMagnifierEnabled: boolean,
  strokeCharacters: StrokeCharactersBySide,
  strokeProgress: StrokeProgress,
  digitMemory: DigitMemoryState,
): Metrics {
  const context = canvas.getContext("2d");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const metrics: Metrics = {
    left: { distance: null, score: 0 },
    right: { distance: null, score: 0 },
  };

  if (!context) {
    return metrics;
  }

  const { centers, radius } = traceGeometry(width, height);
  const polygonPoints = polygonPointsBySide(
    settings,
    centers,
    radius,
    width,
    height,
    polygonPointRatios,
  );
  const startOffsets = startOffsetsForSettings(settings, customStartOffsets);
  const isStartEditing = editMode === "starts";
  const startPoints = getTargets(settings, 0, centers, radius, polygonPoints, startOffsets);
  const targetBySide = getTargets(settings, elapsedMs, centers, radius, polygonPoints, startOffsets);
  const displayTargetBySide = isStartEditing ? startPoints : targetBySide;

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#f7f3ea";
  context.fillRect(0, 0, width, height);

  context.save();
  context.strokeStyle = "rgba(45, 43, 39, 0.1)";
  context.lineWidth = 2;
  context.setLineDash([8, 14]);
  context.beginPath();
  context.moveTo(width / 2, 0);
  context.lineTo(width / 2, height);
  context.stroke();
  context.restore();

  if (isDigitMemoryMode(settings.mode)) {
    drawDigitMemory(context, digitMemory, pointers, width, height);

    if (isMagnifierEnabled) {
      const magnifierSource = document.createElement("canvas");
      magnifierSource.width = canvas.width;
      magnifierSource.height = canvas.height;
      magnifierSource.getContext("2d")?.drawImage(canvas, 0, 0);
      pointers.forEach((pointer) => drawTouchMagnifier(context, magnifierSource, pointer, width, height));
    }

    return metrics;
  }

  if (isStrokeTraceMode(settings.mode)) {
    const strokeTraces = strokeTracesForCanvas(
      strokeDataForMode(settings.mode),
      strokeCharacters,
      width,
      height,
    );
    const targetBySide = getKanaTargets(strokeTraces, strokeProgress);

    for (const side of SIDES) {
      const target = targetBySide[side];
      const trace = strokeTraces[side];
      const pointer = pointers.find((item) => item.side === side);
      const currentDistance = pointer ? distance(pointer.point, target) : null;
      const tolerance = kanaTraceTolerance(trace);
      const score = currentDistance === null ? 0 : scoreFromDistance(currentDistance, tolerance);
      const hue = side === "left" ? 184 : 8;

      metrics[side] = { distance: currentDistance, score };
      drawKanaTrace(context, trace, side, target, settings.mode, width);

      if (pointer) {
        context.save();
        context.strokeStyle = `hsla(${hue}, 72%, 30%, 0.36)`;
        context.fillStyle = `hsla(${hue}, 72%, 30%, 0.12)`;
        context.lineWidth = 3;
        context.beginPath();
        context.arc(pointer.point.x, pointer.point.y, 24, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.restore();
      }
    }

    return metrics;
  }

  for (const side of SIDES) {
    const center = centers[side];
    const target = displayTargetBySide[side];
    const pointer = pointers.find((item) => item.side === side);
    const currentDistance = pointer ? distance(pointer.point, target) : null;
    const score = currentDistance === null ? 0 : scoreFromDistance(currentDistance, radius * 0.28);
    metrics[side] = { distance: currentDistance, score };

    const hue = side === "left" ? 184 : 8;
    const alpha = 0.34 + score * 0.4;

    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = `hsla(${hue}, 52%, 34%, ${alpha})`;
    context.lineWidth = Math.max(5, width * 0.006);

    if (geometricModeForSide(settings, side) === "polygon") {
      const vertices = polygonPoints[side];
      context.beginPath();
      vertices.forEach((vertex, index) => {
        if (index === 0) {
          context.moveTo(vertex.x, vertex.y);
        } else {
          context.lineTo(vertex.x, vertex.y);
        }
      });
      context.closePath();
      context.stroke();

      drawPolygonLabels(context, vertices, side, hue, width);
    } else {
      context.beginPath();
      context.arc(center.x, center.y, radius, 0, Math.PI * 2);
      context.stroke();
    }

    context.restore();

    if (!isRunning) {
      drawStartHandle(context, startPoints[side], side, width, editMode === "starts");
    }

    if (!isStartEditing) {
      context.save();
      context.fillStyle = `hsla(${hue}, 68%, ${44 + score * 10}%, 0.95)`;
      context.strokeStyle = "rgba(255, 255, 255, 0.8)";
      context.lineWidth = 4;
      context.beginPath();
      context.arc(target.x, target.y, 13 + score * 5, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.restore();
    }

    const directionPreview = directionPreviewForSide(side, elapsedMs, settings);
    if (!isStartEditing && directionPreview.isLastLapBeforeAutoReverse) {
      drawReverseTriggerPoint(
        context,
        reverseTriggerPointForSide(settings, side, center, radius, polygonPoints[side], startOffsets[side]),
        hue,
        elapsedMs,
      );
    }

    if (pointer) {
      context.save();
      context.strokeStyle = `hsla(${hue}, 54%, 38%, 0.28)`;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(pointer.point.x, pointer.point.y);
      context.lineTo(target.x, target.y);
      context.stroke();
      context.restore();
    }

    context.save();
    context.fillStyle = "rgba(45, 43, 39, 0.72)";
    context.font = `600 ${Math.max(16, width * 0.017)}px system-ui`;
    context.textAlign = "center";
    context.fillText(side === "left" ? "左手" : "右手", center.x, Math.max(24, center.y - radius - 24));
    context.restore();
  }

  for (const side of SIDES) {
    const pointer = pointers.find((item) => item.side === side);
    drawSideMonitor(
      context,
      settings,
      side,
      displayTargetBySide[side].phaseProgress,
      startOffsets[side],
      elapsedMs,
      monitorRectForSide(side, centers[side].x, width, height, monitorPositions),
      polygonPoints[side],
      centers[side],
      radius,
      pointer?.point,
    );
  }

  if (isMagnifierEnabled && editMode === "none") {
    const magnifierSource = document.createElement("canvas");
    magnifierSource.width = canvas.width;
    magnifierSource.height = canvas.height;
    magnifierSource.getContext("2d")?.drawImage(canvas, 0, 0);
    pointers
      .filter((pointer) => isPointInsideMagnifierSource(pointer.point, displayTargetBySide[pointer.side]))
      .forEach((pointer) => drawTouchMagnifier(context, magnifierSource, pointer, width, height));
  }

  return metrics;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationRef = useRef<number | null>(null);
  const pointerMapRef = useRef<Map<number, PointerState>>(new Map());
  const monitorPositionsRef = useRef<MonitorPositions>({ left: null, right: null });
  const polygonPointRatiosRef = useRef<PolygonPointRatios>({ left: null, right: null });
  const customStartOffsetsRef = useRef<CustomStartOffsets>({ left: null, right: null });
  const monitorDragRef = useRef<MonitorDrag | null>(null);
  const vertexDragRef = useRef<VertexDrag | null>(null);
  const startDragRef = useRef<StartDrag | null>(null);
  const digitStrokeDragRef = useRef<Map<number, DigitStrokeDrag>>(new Map());
  const pendingStartIntentsRef = useRef<Map<number, PendingStartIntent>>(new Map());
  const startAtRef = useRef<number | null>(null);
  const pausedAtRef = useRef(0);
  const elapsedRef = useRef(0);
  const isRunningRef = useRef(false);
  const isMagnifierEnabledRef = useRef(false);
  const editModeRef = useRef<EditMode>("none");
  const settingsRef = useRef(INITIAL_SETTINGS);
  const kanaCharactersRef = useRef<KanaCharactersBySide>(pickDifferentKanaCharacters(KANA_STROKE_DATA));
  const kanaProgressRef = useRef<KanaProgress>(INITIAL_KANA_PROGRESS);
  const digitMemoryRef = useRef<DigitMemoryState>(createDigitMemoryState());
  const lastStatusUpdateRef = useRef(0);
  const [settings, setSettings] = useState<TraceSettings>(INITIAL_SETTINGS);
  const [isRunning, setIsRunning] = useState(false);
  const [editMode, setEditMode] = useState<EditMode>("none");
  const [isMagnifierEnabled, setIsMagnifierEnabled] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [kanaCharacters, setKanaCharacters] = useState<KanaCharactersBySide>(kanaCharactersRef.current);
  const [kanaProgress, setKanaProgress] = useState<KanaProgress>(INITIAL_KANA_PROGRESS);
  const [digitMemory, setDigitMemory] = useState<DigitMemoryState>(digitMemoryRef.current);
  const [isDigitJudging, setIsDigitJudging] = useState(false);
  const [customStartOffsets, setCustomStartOffsets] = useState<CustomStartOffsets>({
    left: null,
    right: null,
  });
  const [elapsedMs, setElapsedMs] = useState(0);
  const [metrics, setMetrics] = useState<Metrics>({
    left: { distance: null, score: 0 },
    right: { distance: null, score: 0 },
  });
  const currentLap = Math.floor(elapsedMs / effectiveLapDuration(settings)) + 1;
  const kanaCompletion = Math.round(((kanaProgress.left + kanaProgress.right) / 2) * 100);
  const totalScore = Math.round(((metrics.left.score + metrics.right.score) / 2) * 100);
  const leftDistanceFeedback = distanceFeedback(metrics.left.distance);
  const rightDistanceFeedback = distanceFeedback(metrics.right.distance);

  const modeLabel = useMemo(() => {
    if (isDigitMemoryMode(settings.mode)) {
      return "数字記憶";
    }

    if (isStrokeTraceMode(settings.mode)) {
      return labelForStrokeMode(settings.mode);
    }

    const leftLabel = labelForGeometricSide(settings, "left");
    const rightLabel = labelForGeometricSide(settings, "right");
    if (leftLabel !== rightLabel) {
      return `左${leftLabel} / 右${rightLabel}`;
    }

    if (geometricModeForSide(settings, "left") === "circle" && geometricModeForSide(settings, "right") === "circle") {
      const startOffsets = startOffsetsForSettings(settings, customStartOffsets);
      const relativeDegrees = Math.round(wrapProgress(startOffsets.left - startOffsets.right) * 360);

      return `円 ${relativeDegrees}度`;
    }

    return leftLabel;
  }, [customStartOffsets, settings]);
  const motionLabel = useMemo(() => {
    if (isDigitMemoryMode(settings.mode)) {
      const left = digitMemory.results.left?.recognized ?? "--";
      const right = digitMemory.results.right?.recognized ?? "--";

      return digitMemory.phase === "result" ? `左${left} / 右${right}` : digitMemory.phase === "showing" ? "記憶" : "入力";
    }

    if (isStrokeTraceMode(settings.mode)) {
      return `左${Math.round(kanaProgress.left * 100)}% / 右${Math.round(kanaProgress.right * 100)}%`;
    }

    const leftDirection = settings.directions.left === 1 ? "順" : "逆";
    const rightDirection = settings.directions.right === 1 ? "順" : "逆";

    return `左${leftDirection} ${formatDisplaySpeed(settings.speedMultipliers.left)} / 右${rightDirection} ${formatDisplaySpeed(settings.speedMultipliers.right)}`;
  }, [digitMemory.phase, digitMemory.results.left, digitMemory.results.right, kanaProgress.left, kanaProgress.right, settings]);
  const shouldLockFullscreenGestures = isFullscreen && isStrokeTraceMode(settings.mode);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  useEffect(() => {
    isMagnifierEnabledRef.current = isMagnifierEnabled;
  }, [isMagnifierEnabled]);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

  useEffect(() => {
    kanaCharactersRef.current = kanaCharacters;
  }, [kanaCharacters]);

  useEffect(() => {
    kanaProgressRef.current = kanaProgress;
  }, [kanaProgress]);

  useEffect(() => {
    digitMemoryRef.current = digitMemory;
  }, [digitMemory]);

  useEffect(() => {
    const fullscreenDocument = document as Document & {
      webkitFullscreenElement?: Element | null;
    };
    const updateFullscreenState = () => {
      setIsFullscreen(Boolean(document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement));
    };

    document.addEventListener("fullscreenchange", updateFullscreenState);
    document.addEventListener("webkitfullscreenchange", updateFullscreenState);
    updateFullscreenState();

    return () => {
      document.removeEventListener("fullscreenchange", updateFullscreenState);
      document.removeEventListener("webkitfullscreenchange", updateFullscreenState);
    };
  }, []);

  useEffect(() => {
    if (!shouldLockFullscreenGestures) {
      return;
    }

    const fullscreenDocument = document as Document & {
      webkitFullscreenElement?: Element | null;
    };
    const rootElement = document.getElementById("root");
    const fullscreenElement =
      (document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement ?? document.documentElement) as
        | HTMLElement
        | null;
    const gestureTargets: EventTarget[] = [
      window,
      document,
      document.documentElement,
      document.body,
      rootElement,
      fullscreenElement,
    ].filter((target): target is NonNullable<typeof target> => target !== null);
    const preventGestureNavigation = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    document.documentElement.classList.add("fullscreen-active");
    document.body.classList.add("fullscreen-active");
    rootElement?.classList.add("fullscreen-active");
    fullscreenElement?.classList.add("fullscreen-active");

    gestureTargets.forEach((target) => {
      target.addEventListener("touchmove", preventGestureNavigation, { capture: true, passive: false });
      target.addEventListener("gesturestart", preventGestureNavigation, { capture: true, passive: false });
      target.addEventListener("gesturechange", preventGestureNavigation, { capture: true, passive: false });
      target.addEventListener("gestureend", preventGestureNavigation, { capture: true, passive: false });
    });

    return () => {
      document.documentElement.classList.remove("fullscreen-active");
      document.body.classList.remove("fullscreen-active");
      rootElement?.classList.remove("fullscreen-active");
      fullscreenElement?.classList.remove("fullscreen-active");
      gestureTargets.forEach((target) => {
        target.removeEventListener("touchmove", preventGestureNavigation, { capture: true });
        target.removeEventListener("gesturestart", preventGestureNavigation, { capture: true });
        target.removeEventListener("gesturechange", preventGestureNavigation, { capture: true });
        target.removeEventListener("gestureend", preventGestureNavigation, { capture: true });
      });
    };
  }, [shouldLockFullscreenGestures]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const pixelRatio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * pixelRatio));
      canvas.height = Math.max(1, Math.floor(rect.height * pixelRatio));
      const context = canvas.getContext("2d");
      context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    };

    resize();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    resizeObserver?.observe(canvas);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resize);
    };
  }, []);

  useEffect(() => {
    const tick = (now: number) => {
      if (isRunningRef.current) {
        if (startAtRef.current === null) {
          startAtRef.current = now - pausedAtRef.current;
        }

        elapsedRef.current = now - startAtRef.current;
      }

      if (
        settingsRef.current.mode === "digit-memory" &&
        digitMemoryRef.current.phase === "showing" &&
        now - digitMemoryRef.current.revealStartedAt >= DIGIT_MEMORY_REVEAL_MS
      ) {
        const nextDigitMemory = { ...digitMemoryRef.current, phase: "input" as const };
        digitMemoryRef.current = nextDigitMemory;
        setDigitMemory(nextDigitMemory);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const nextMetrics = drawApp(
          canvas,
          settingsRef.current,
          elapsedRef.current,
          isRunningRef.current,
          Array.from(pointerMapRef.current.values()),
          monitorPositionsRef.current,
          polygonPointRatiosRef.current,
          customStartOffsetsRef.current,
          editModeRef.current,
          isMagnifierEnabledRef.current,
          kanaCharactersRef.current,
          kanaProgressRef.current,
          digitMemoryRef.current,
        );

        if (now - lastStatusUpdateRef.current > 100) {
          setElapsedMs(elapsedRef.current);
          setMetrics(nextMetrics);
          lastStatusUpdateRef.current = now;
        }
      }

      animationRef.current = window.requestAnimationFrame(tick);
    };

    animationRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (animationRef.current !== null) {
        window.cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();

    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  };

  const resetKanaProgress = () => {
    kanaProgressRef.current = INITIAL_KANA_PROGRESS;
    setKanaProgress(INITIAL_KANA_PROGRESS);
  };

  const setDigitMemoryState = (next: DigitMemoryState) => {
    digitMemoryRef.current = next;
    setDigitMemory(next);
  };

  const nextDigitMemoryRound = () => {
    stopAtStart();
    setDigitMemoryState(createDigitMemoryState(performance.now()));
  };

  const clearDigitMemoryInput = (side?: HandSide) => {
    const next = {
      ...digitMemoryRef.current,
      phase: "input" as const,
      strokes: {
        left: side === "right" ? digitMemoryRef.current.strokes.left : [],
        right: side === "left" ? digitMemoryRef.current.strokes.right : [],
      },
      results: {
        left: side === "right" ? digitMemoryRef.current.results.left : null,
        right: side === "left" ? digitMemoryRef.current.results.right : null,
      },
    };
    setDigitMemoryState(next);
    if (!side) {
      pointerMapRef.current.clear();
      digitStrokeDragRef.current.clear();
      return;
    }

    for (const [pointerId, pointer] of pointerMapRef.current.entries()) {
      if (pointer.side === side) {
        pointerMapRef.current.delete(pointerId);
      }
    }
    for (const [pointerId, drag] of digitStrokeDragRef.current.entries()) {
      if (drag.side === side) {
        digitStrokeDragRef.current.delete(pointerId);
      }
    }
  };

  const judgeDigitMemory = async () => {
    if (isDigitJudging || digitMemoryRef.current.phase === "showing") {
      return;
    }

    setIsDigitJudging(true);
    const current = digitMemoryRef.current;

    try {
      const [left, right] = await Promise.all([
        recognizeMemoryDigitSequence(current.prompts.left, current.strokes.left),
        recognizeMemoryDigitSequence(current.prompts.right, current.strokes.right),
      ]);
      const next = {
        ...current,
        phase: "result" as const,
        results: {
          left: {
            ...left,
            isCorrect: left.recognized === current.prompts.left,
          },
          right: {
            ...right,
            isCorrect: right.recognized === current.prompts.right,
          },
        },
      };
      setDigitMemoryState(next);
      pointerMapRef.current.clear();
      digitStrokeDragRef.current.clear();
    } finally {
      setIsDigitJudging(false);
    }
  };

  const advanceKanaCharacter = (side: HandSide) => {
    setKanaCharacters((value) => {
      const glyphs = strokeDataForMode(settingsRef.current.mode);
      const next = {
        ...value,
        [side]: pickNextKanaCharacter(glyphs, value, side),
      };
      kanaCharactersRef.current = next;

      return next;
    });
  };

  const updateKanaPointer = (
    side: HandSide,
    point: Point,
    canvas: HTMLCanvasElement,
    isFreshPointer: boolean,
    previousPoint: Point | null,
  ) => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const glyphs = strokeDataForMode(settingsRef.current.mode);
    const trace = strokeTracesForCanvas(glyphs, kanaCharactersRef.current, width, height)[side];
    const currentProgress = kanaProgressRef.current[side];
    const currentTarget = pointOnStrokeTrace(trace, currentProgress);
    const currentStep = strokeStepRangeForTarget(trace, currentTarget);
    const nextStep = currentStep ? nextStrokeStepRange(trace, currentStep) : null;
    const mode = settingsRef.current.mode;
    const maxAdvanceDistance = kanaAdvanceDistanceForStep(trace, currentStep, nextStep, mode);
    const maxAdvanceProgress = maxAdvanceDistance / trace.totalLength;
    const maxProjectedProgress = currentStep
      ? Math.min(currentStep.strokeEndProgress, currentProgress + maxAdvanceProgress)
      : currentProgress;
    const projection = closestProgressOnStrokeTrace(trace, point, {
      characterIndex: currentTarget.characterIndex,
      maxProgress: maxProjectedProgress,
      minProgress: Math.max(0, currentProgress - 0.02),
      strokeIndex: currentTarget.strokeIndex,
    });
    const tolerance = kanaTraceToleranceForStep(trace, currentStep, nextStep, mode);
    const nextStartTolerance = kanaNextStartToleranceForStep(trace, currentStep, nextStep);
    const leniency =
      currentStep && nextStep && requiresFreshTouchForNextStroke(trace, currentStep, nextStep, mode)
        ? 1
        : KANA_INPUT_LENIENCY;
    const hasPointerMovement =
      isFreshPointer || previousPoint === null || distance(previousPoint, point) >= STROKE_POINTER_MOVE_EPSILON;
    const isNearCurrentTarget = distance(point, currentTarget) <= tolerance * leniency;
    const isNearTrace = projection.distance <= tolerance;
    const isForward = projection.progress >= currentProgress - 0.01;
    const madeProgress = projection.progress > currentProgress + 0.001;
    const requiresTargetProximity = requiresPreciseStrokeEntry(trace, currentStep, currentProgress);
    const canAdvanceWithinStroke = requiresTargetProximity
      ? hasPointerMovement && isNearCurrentTarget && isNearTrace
      : hasPointerMovement && isNearTrace && (isNearCurrentTarget || madeProgress);
    const strokeEndBuffer = Math.max(0.004, (trace.holdLength / trace.totalLength) * 0.15);
    const nextProgress =
      currentStep && isForward && canAdvanceWithinStroke
        ? Math.max(currentProgress, Math.min(currentStep.strokeEndProgress, projection.progress))
        : currentProgress;
    const didCompleteCurrentStroke =
      currentStep !== null && nextStep !== null && nextProgress >= currentStep.strokeEndProgress - strokeEndBuffer;
    const nextStrokeStart = nextStep ? pointOnStrokeTrace(trace, nextStep.strokeStartProgress) : null;
    const canEnterFreshNextStroke =
      isFreshPointer &&
      nextStep !== null &&
      nextStrokeStart !== null &&
      didCompleteCurrentStroke &&
      distance(point, nextStrokeStart) <= nextStartTolerance;
    const nextProgressWithStepChange =
      nextStep &&
      didCompleteCurrentStroke &&
      (!requiresFreshTouchForNextStroke(trace, currentStep, nextStep, mode) || canEnterFreshNextStroke)
        ? Math.max(nextProgress, nextStep.strokeStartProgress)
        : nextProgress;
    const isComplete =
      currentStep !== null &&
      nextStep === null &&
      nextProgressWithStepChange >= Math.min(KANA_COMPLETION_PROGRESS, currentStep.strokeEndProgress - 0.001);
    const next = {
      ...kanaProgressRef.current,
      [side]: isComplete ? 0 : nextProgressWithStepChange,
    };

    kanaProgressRef.current = next;
    setKanaProgress(next);

    if (isComplete) {
      advanceKanaCharacter(side);
    }
  };

  const moveMonitor = (canvas: HTMLCanvasElement, point: Point) => {
    const drag = monitorDragRef.current;
    if (!drag) {
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const size = monitorPanelSize(width);
    const x = clamp(point.x - drag.offsetX, 8, width - size.width - 8);
    const y = clamp(point.y - drag.offsetY, 8, height - size.height - 8);
    monitorPositionsRef.current = {
      ...monitorPositionsRef.current,
      [drag.side]: {
        xRatio: x / width,
        yRatio: y / height,
      },
    };
  };

  const currentPolygonPoints = (canvas: HTMLCanvasElement): Record<HandSide, Point[]> => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const { centers, radius } = traceGeometry(width, height);

    return polygonPointsBySide(
      settingsRef.current,
      centers,
      radius,
      width,
      height,
      polygonPointRatiosRef.current,
    );
  };

  const hitTestVertex = (canvas: HTMLCanvasElement, point: Point): VertexHit | null => {
    if (editModeRef.current !== "vertices" || isStrokeTraceMode(settingsRef.current.mode)) {
      return null;
    }

    const polygonPoints = currentPolygonPoints(canvas);
    let closest: VertexHit | null = null;

    for (const side of SIDES) {
      if (geometricModeForSide(settingsRef.current, side) !== "polygon") {
        continue;
      }

      polygonPoints[side].forEach((vertex, index) => {
        const hitDistance = distance(point, vertex);
        if (hitDistance <= VERTEX_HANDLE_RADIUS && (!closest || hitDistance < closest.distance)) {
          closest = { side, index, vertex, distance: hitDistance };
        }
      });
    }

    return closest;
  };

  const startPointsForCanvas = (canvas: HTMLCanvasElement) => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const { centers, radius } = traceGeometry(width, height);
    const polygonPoints = polygonPointsBySide(
      settingsRef.current,
      centers,
      radius,
      width,
      height,
      polygonPointRatiosRef.current,
    );
    const startOffsets = startOffsetsForSettings(settingsRef.current, customStartOffsetsRef.current);

    return getTargets(settingsRef.current, 0, centers, radius, polygonPoints, startOffsets);
  };

  const hitTestStartPoint = (canvas: HTMLCanvasElement, point: Point): StartHit | null => {
    const startPoints = startPointsForCanvas(canvas);
    let closest: StartHit | null = null;

    for (const side of SIDES) {
      const hitDistance = distance(point, startPoints[side]);
      if (hitDistance <= START_HANDLE_RADIUS && (!closest || hitDistance < closest.distance)) {
        closest = { side, point: startPoints[side], distance: hitDistance };
      }
    }

    return closest;
  };

  const hitTestStart = (canvas: HTMLCanvasElement, point: Point): StartHit | null => {
    if (editModeRef.current !== "starts") {
      return null;
    }

    return hitTestStartPoint(canvas, point);
  };

  const moveVertex = (canvas: HTMLCanvasElement, point: Point) => {
    const drag = vertexDragRef.current;
    if (!drag) {
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const polygonPoints = currentPolygonPoints(canvas);
    const nextPoint = clampPointToSide(
      {
        x: point.x - drag.offsetX,
        y: point.y - drag.offsetY,
      },
      drag.side,
      width,
      height,
    );
    const nextPoints = polygonPoints[drag.side].map((vertex, index) =>
      index === drag.index ? nextPoint : vertex,
    );

    polygonPointRatiosRef.current = {
      ...polygonPointRatiosRef.current,
      [drag.side]: pointsToRatios(nextPoints, width, height),
    };
  };

  const setCustomStartOffset = (side: HandSide, offset: number) => {
    const next = {
      ...customStartOffsetsRef.current,
      [side]: wrapProgress(offset),
    };
    customStartOffsetsRef.current = next;
    setCustomStartOffsets(next);
  };

  const pendingPointers = (width: number, height: number) => {
    return Array.from(pendingStartIntentsRef.current.values()).map(({ pointerId, point, side }) => ({
      id: pointerId,
      magnifierCenter: pickMagnifierCandidate(point, side, width, height),
      pointerType: "touch",
      point,
      side,
    }));
  };

  const moveStart = (canvas: HTMLCanvasElement, point: Point) => {
    const drag = startDragRef.current;
    if (!drag) {
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const { centers, radius } = traceGeometry(width, height);
    const sidePoint = clampPointToSide(point, drag.side, width, height);
    const nextOffset =
      geometricModeForSide(settingsRef.current, drag.side) === "polygon"
        ? closestProgressOnPolygonPath(sidePoint, currentPolygonPoints(canvas)[drag.side])
        : progressOnCircle(sidePoint, centers[drag.side]);

    setCustomStartOffset(drag.side, nextOffset);
  };

  const startDigitStroke = (point: Point, side: HandSide, pointerId: number) => {
    if (digitMemoryRef.current.phase !== "input") {
      return false;
    }

    const nextStrokes = {
      ...digitMemoryRef.current.strokes,
      [side]: [...digitMemoryRef.current.strokes[side], [point]],
    };
    const strokeIndex = nextStrokes[side].length - 1;
    setDigitMemoryState({
      ...digitMemoryRef.current,
      strokes: nextStrokes,
      results: {
        left: null,
        right: null,
      },
    });
    digitStrokeDragRef.current.set(pointerId, { pointerId, side, strokeIndex });

    return true;
  };

  const moveDigitStroke = (point: Point, pointerId: number) => {
    const drag = digitStrokeDragRef.current.get(pointerId);
    if (!drag || digitMemoryRef.current.phase !== "input") {
      return false;
    }

    const sideStrokes = digitMemoryRef.current.strokes[drag.side].map((stroke, index) =>
      index === drag.strokeIndex ? [...stroke, point] : stroke,
    );
    setDigitMemoryState({
      ...digitMemoryRef.current,
      strokes: {
        ...digitMemoryRef.current.strokes,
        [drag.side]: sideStrokes,
      },
    });

    return true;
  };

  const updatePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const point = pointFromEvent(event, canvas);
    const existingPointer = pointerMapRef.current.get(event.pointerId);
    const side = existingPointer?.side ?? handFromPoint(point.x, canvas.clientWidth);
    if (isStrokeTraceMode(settingsRef.current.mode)) {
      updateKanaPointer(side, point, canvas, !existingPointer, existingPointer?.point ?? null);
    }

    pointerMapRef.current.set(event.pointerId, {
      id: event.pointerId,
      magnifierCenter: nextMagnifierCenter(
        existingPointer,
        point,
        side,
        canvas.clientWidth,
        canvas.clientHeight,
      ),
      pointerType: event.pointerType,
      side,
      point,
    });
    maybeAutoStart(canvas);
  };

  const removePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore pointers that were not captured or browser implementations without capture support.
    }

    digitStrokeDragRef.current.delete(event.pointerId);

    if (monitorDragRef.current?.pointerId === event.pointerId) {
      monitorDragRef.current = null;
      return;
    }

    if (vertexDragRef.current?.pointerId === event.pointerId) {
      vertexDragRef.current = null;
      return;
    }

    if (startDragRef.current?.pointerId === event.pointerId) {
      startDragRef.current = null;
      return;
    }

    pendingStartIntentsRef.current.delete(event.pointerId);

    pointerMapRef.current.delete(event.pointerId);

    if (isRunningRef.current && pointerMapRef.current.size === 0) {
      pauseAtCurrentElapsed();
    }
  };

  const handlePointerLeave = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      return;
    }

    removePointer(event);
  };

  const pauseAtCurrentElapsed = () => {
    pausedAtRef.current = elapsedRef.current;
    setElapsedMs(elapsedRef.current);
    isRunningRef.current = false;
    setIsRunning(false);
    startAtRef.current = null;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events and some older browsers may not support capture here.
    }

    const point = pointFromEvent(event, canvas);
    if (settingsRef.current.mode === "digit-memory") {
      if (startDigitStroke(point, handFromPoint(point.x, canvas.clientWidth), event.pointerId)) {
        updatePointer(event);
      }
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const { centers } = traceGeometry(width, height);
    const monitorHit = hitTestMonitor(
      point,
      centers,
      width,
      height,
      monitorPositionsRef.current,
    );

    if (monitorHit) {
      pointerMapRef.current.delete(event.pointerId);
      monitorDragRef.current = {
        pointerId: event.pointerId,
        side: monitorHit.side,
        offsetX: point.x - monitorHit.rect.x,
        offsetY: point.y - monitorHit.rect.y,
      };
      return;
    }

    if ((event.pointerType === "touch" || event.pointerType === "pen") && editModeRef.current !== "none") {
      const startPointHit = hitTestStartPoint(canvas, point);
      if (startPointHit) {
        pendingStartIntentsRef.current.set(event.pointerId, {
          origin: point,
          point,
          pointerId: event.pointerId,
          side: startPointHit.side,
        });
        maybeAutoStart(canvas);
        return;
      }
    }

    const vertexHit = hitTestVertex(canvas, point);
    if (vertexHit) {
      pointerMapRef.current.delete(event.pointerId);
      vertexDragRef.current = {
        pointerId: event.pointerId,
        side: vertexHit.side,
        index: vertexHit.index,
        offsetX: point.x - vertexHit.vertex.x,
        offsetY: point.y - vertexHit.vertex.y,
      };
      return;
    }

    const startHit = hitTestStart(canvas, point);
    if (startHit) {
      if (event.pointerType === "touch" || event.pointerType === "pen") {
        pendingStartIntentsRef.current.set(event.pointerId, {
          origin: point,
          point,
          pointerId: event.pointerId,
          side: startHit.side,
        });
        maybeAutoStart(canvas);
        return;
      }

      pointerMapRef.current.delete(event.pointerId);
      startDragRef.current = {
        pointerId: event.pointerId,
        side: startHit.side,
      };
      return;
    }

    if (editModeRef.current !== "none") {
      updatePointer(event);
      return;
    }

    updatePointer(event);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    if (settingsRef.current.mode === "digit-memory") {
      const point = pointFromEvent(event, canvas);
      if (moveDigitStroke(point, event.pointerId)) {
        updatePointer(event);
      }
      return;
    }

    if (monitorDragRef.current?.pointerId === event.pointerId) {
      moveMonitor(canvas, pointFromEvent(event, canvas));
      pointerMapRef.current.delete(event.pointerId);
      return;
    }

    if (vertexDragRef.current?.pointerId === event.pointerId) {
      moveVertex(canvas, pointFromEvent(event, canvas));
      pointerMapRef.current.delete(event.pointerId);
      return;
    }

    if (startDragRef.current?.pointerId === event.pointerId) {
      moveStart(canvas, pointFromEvent(event, canvas));
      pointerMapRef.current.delete(event.pointerId);
      return;
    }

    const pendingStartIntent = pendingStartIntentsRef.current.get(event.pointerId);
    if (pendingStartIntent) {
      const point = pointFromEvent(event, canvas);
      pendingStartIntent.point = point;
      pendingStartIntentsRef.current.set(event.pointerId, pendingStartIntent);

      if (distance(point, pendingStartIntent.origin) >= START_DRAG_ACTIVATION_DISTANCE) {
        pendingStartIntentsRef.current.delete(event.pointerId);
        startDragRef.current = {
          pointerId: event.pointerId,
          side: pendingStartIntent.side,
        };
        moveStart(canvas, point);
        return;
      }

      maybeAutoStart(canvas);
      return;
    }

    if (!pointerMapRef.current.has(event.pointerId) && event.pointerType === "mouse" && event.buttons === 0) {
      return;
    }

    updatePointer(event);
  };

  const start = () => {
    editModeRef.current = "none";
    setEditMode("none");
    isRunningRef.current = true;
    setIsRunning(true);
    startAtRef.current = null;
  };

  const pause = () => {
    pauseAtCurrentElapsed();
  };

  const toggleFullscreen = async () => {
    const fullscreenDocument = document as Document & {
      webkitExitFullscreen?: () => Promise<void> | void;
      webkitFullscreenElement?: Element | null;
    };
    const fullscreenElement = document.fullscreenElement ?? fullscreenDocument.webkitFullscreenElement;

    if (fullscreenElement) {
      if (document.exitFullscreen) {
        await document.exitFullscreen();
      } else {
        await fullscreenDocument.webkitExitFullscreen?.();
      }
      return;
    }

    const element = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    if (element.requestFullscreen) {
      await element.requestFullscreen();
    } else {
      await element.webkitRequestFullscreen?.();
    }
  };

  const stopAtStart = () => {
    isRunningRef.current = false;
    setIsRunning(false);
    setElapsedMs(0);
    elapsedRef.current = 0;
    pausedAtRef.current = 0;
    startAtRef.current = null;
    pointerMapRef.current.clear();
    pendingStartIntentsRef.current.clear();
    monitorDragRef.current = null;
    vertexDragRef.current = null;
    startDragRef.current = null;
    digitStrokeDragRef.current.clear();
  };

  const resetPractice = () => {
    stopAtStart();
    if (isStrokeTraceMode(settingsRef.current.mode)) {
      resetKanaProgress();
    }
    if (isDigitMemoryMode(settingsRef.current.mode)) {
      setDigitMemoryState(createDigitMemoryState(performance.now()));
    }
  };

  const toggleStartEditMode = () => {
    if (isStrokeTraceMode(settingsRef.current.mode) || isDigitMemoryMode(settingsRef.current.mode)) {
      return;
    }

    stopAtStart();
    setEditMode((value) => {
      const nextMode = value === "starts" ? "none" : "starts";
      editModeRef.current = nextMode;

      return nextMode;
    });
  };

  const switchMode = (mode: TraceMode) => {
    stopAtStart();
    editModeRef.current = "none";
    setEditMode("none");
    if (isStrokeTraceMode(mode)) {
      const glyphs = strokeDataForMode(mode);
      const nextCharacters = pickDifferentKanaCharacters(glyphs, Math.random, kanaCharactersRef.current);
      kanaCharactersRef.current = nextCharacters;
      setKanaCharacters(nextCharacters);
      resetKanaProgress();
    }
    if (isDigitMemoryMode(mode)) {
      setDigitMemoryState(createDigitMemoryState(performance.now()));
    }
    setSettings((value) => {
      if (mode === "polygon" || mode === "circle") {
        return {
          ...value,
          mode,
          pathModes: {
            left: mode,
            right: mode,
          },
        };
      }

      return { ...value, mode };
    });
  };

  const setSidePathMode = (side: HandSide, mode: GeometricTraceMode) => {
    stopAtStart();
    editModeRef.current = "none";
    setEditMode("none");
    setSettings((value) => {
      const pathModes = {
        left: geometricModeForSide(value, "left"),
        right: geometricModeForSide(value, "right"),
        [side]: mode,
      };
      const nextMode = pathModes.left === "circle" && pathModes.right === "circle" ? "circle" : "polygon";

      return {
        ...value,
        mode: nextMode,
        pathModes,
      };
    });
  };

  const setSideShape = (side: HandSide, value: string) => {
    if (value === "circle") {
      setSidePathMode(side, "circle");
      return;
    }

    const [, sideCountText] = value.split("-");
    const sideCount = Number(sideCountText);
    if (!Number.isFinite(sideCount)) {
      return;
    }

    stopAtStart();
    editModeRef.current = "none";
    setEditMode("none");
    setSettings((currentValue) => ({
      ...currentValue,
      mode: "polygon",
      pathModes: {
        left: geometricModeForSide(currentValue, "left"),
        right: geometricModeForSide(currentValue, "right"),
        [side]: "polygon",
      },
      polygonSides: side === "left" ? sideCount : currentValue.polygonSides,
      polygonSidesBySide: {
        left: polygonSidesForSide(currentValue, "left"),
        right: polygonSidesForSide(currentValue, "right"),
        [side]: sideCount,
      },
    }));
  };

  const nextKanaCharacters = () => {
    stopAtStart();
    resetKanaProgress();
    setKanaCharacters((value) => {
      const glyphs = strokeDataForMode(settingsRef.current.mode);
      const next = pickDifferentKanaCharacters(glyphs, Math.random, value);
      kanaCharactersRef.current = next;

      return next;
    });
  };

  const reset = () => {
    resetPractice();
  };

  const maybeAutoStart = (canvas: HTMLCanvasElement) => {
    if (isRunningRef.current) {
      return;
    }

    if (isDigitMemoryMode(settingsRef.current.mode)) {
      return;
    }

    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    if (isStrokeTraceMode(settingsRef.current.mode)) {
      pausedAtRef.current = elapsedRef.current;
      isRunningRef.current = true;
      setIsRunning(true);
      startAtRef.current = null;
      return;
    }

    const { centers, radius } = traceGeometry(width, height);
    const polygonPoints = polygonPointsBySide(
      settingsRef.current,
      centers,
      radius,
      width,
      height,
      polygonPointRatiosRef.current,
    );
    const startOffsets = startOffsetsForSettings(settingsRef.current, customStartOffsetsRef.current);
    const isEditReadyCheck = editModeRef.current !== "none";
    const targets = getTargets(
      settingsRef.current,
      isEditReadyCheck ? 0 : elapsedRef.current,
      centers,
      radius,
      polygonPoints,
      startOffsets,
    );
    const pointers = [...Array.from(pointerMapRef.current.values()), ...pendingPointers(width, height)];
    const threshold = isEditReadyCheck
      ? Math.max(26, Math.min(42, radius * 0.18))
      : Math.max(44, Math.min(72, radius * 0.32));
    const hasBothHandsReady = SIDES.every((side) => {
      const pointer = pointers.find((item) => item.side === side);
      return pointer ? distance(pointer.point, targets[side]) <= threshold : false;
    });

    if (!hasBothHandsReady) {
      return;
    }

    if (pendingStartIntentsRef.current.size > 0) {
      pendingPointers(width, height).forEach((pointer) => {
        pointerMapRef.current.set(pointer.id, pointer);
      });
      pendingStartIntentsRef.current.clear();
    }

    if (editModeRef.current !== "none") {
      editModeRef.current = "none";
      setEditMode("none");
    }

    pausedAtRef.current = elapsedRef.current;
    isRunningRef.current = true;
    setIsRunning(true);
    startAtRef.current = null;
  };

  return (
    <main className="app-shell">
      <section className="toolbar" aria-label="操作">
        <div className="control-group mode-tabs" role="tablist" aria-label="モード">
          <button
            className={
              !isStrokeTraceMode(settings.mode) &&
              !isDigitMemoryMode(settings.mode) &&
              geometricModeForSide(settings, "left") === "polygon" &&
              geometricModeForSide(settings, "right") === "polygon"
                ? "active"
                : ""
            }
            type="button"
            onClick={() => switchMode("polygon")}
          >
            多角形
          </button>
          <button
            className={
              !isStrokeTraceMode(settings.mode) &&
              !isDigitMemoryMode(settings.mode) &&
              geometricModeForSide(settings, "left") === "circle" &&
              geometricModeForSide(settings, "right") === "circle"
                ? "active"
                : ""
            }
            type="button"
            onClick={() => switchMode("circle")}
          >
            円
          </button>
          <button
            className={settings.mode === "kana" ? "active" : ""}
            type="button"
            onClick={() => switchMode("kana")}
          >
            ひらがな
          </button>
          <button
            className={settings.mode === "kanji-grade1-2" ? "active" : ""}
            type="button"
            onClick={() => switchMode("kanji-grade1-2")}
          >
            小1・小2漢字
          </button>
          <button
            className={settings.mode === "digit-memory" ? "active" : ""}
            type="button"
            onClick={() => switchMode("digit-memory")}
          >
            数字記憶
          </button>
        </div>

        <button
          aria-label={isFullscreen ? "全画面を終了" : "全画面"}
          className="icon-button toolbar-fullscreen"
          type="button"
          onClick={() => {
            void toggleFullscreen();
          }}
        >
          {isFullscreen ? <Minimize2 size={20} /> : <Maximize2 size={20} />}
        </button>

        {SIDES.map((side) => (
          <div className="control-group side-shape" key={`${side}-shape`} aria-label={`${sideLabel(side)}手の設定`}>
            <span>{sideLabel(side)}手</span>
            <select
              aria-label={`${sideLabel(side)}手の形`}
              disabled={isStrokeTraceMode(settings.mode) || isDigitMemoryMode(settings.mode)}
              value={shapeSelectionValueForSide(settings, side)}
              onChange={(event) => setSideShape(side, event.target.value)}
            >
              {SHAPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ))}

        <div className="control-group path-edit" aria-label="軌跡編集">
          <span>軌跡</span>
          <button
            className={editMode === "vertices" ? "active" : ""}
            disabled={
              isStrokeTraceMode(settings.mode) ||
              isDigitMemoryMode(settings.mode) ||
              (geometricModeForSide(settings, "left") !== "polygon" &&
                geometricModeForSide(settings, "right") !== "polygon")
            }
            type="button"
            onClick={() => setEditMode((value) => (value === "vertices" ? "none" : "vertices"))}
          >
            頂点編集
          </button>
          <button
            className={editMode === "starts" ? "active" : ""}
            disabled={isStrokeTraceMode(settings.mode) || isDigitMemoryMode(settings.mode)}
            type="button"
            onClick={toggleStartEditMode}
          >
            開始点編集
          </button>
        </div>

        <div className="control-group touch-magnifier" aria-label="タッチ拡大">
          <span>レンズ</span>
          <button
            className={isMagnifierEnabled ? "active" : ""}
            disabled={isStrokeTraceMode(settings.mode)}
            type="button"
            onClick={() => setIsMagnifierEnabled((value) => !value)}
          >
            {isMagnifierEnabled ? "オン" : "オフ"}
          </button>
        </div>

        <label className="control-group auto-reverse-select">
          <span>反転</span>
          <select
            aria-label="逆回転までの周回数"
            disabled={isStrokeTraceMode(settings.mode) || isDigitMemoryMode(settings.mode)}
            value={settings.autoReverseEveryLaps}
            onChange={(event) =>
              setSettings((value) => ({
                ...value,
                autoReverseEveryLaps: Number(event.target.value),
              }))
            }
          >
            {AUTO_REVERSE_LAP_OPTIONS.map((laps) => (
              <option key={laps} value={laps}>
                {laps}周
              </option>
            ))}
          </select>
        </label>

        {isStrokeTraceMode(settings.mode) && (
          <div className="control-group kana-characters" aria-label="練習文字">
            <span>文字</span>
            <strong>{`${kanaCharacters.left} / ${kanaCharacters.right}`}</strong>
            <button type="button" onClick={nextKanaCharacters}>
              <Shuffle size={16} />
              次の文字
            </button>
          </div>
        )}

        {isDigitMemoryMode(settings.mode) && (
          <div className="control-group digit-memory-controls" aria-label="数字記憶操作">
            <span>文字</span>
            <strong>
              {isDigitJudging ? "判定中" : digitMemory.phase === "showing" ? "表示中" : digitMemory.phase === "input" ? "入力" : "結果"}
            </strong>
            <button
              className="digit-memory-judge"
              disabled={digitMemory.phase === "showing" || isDigitJudging}
              type="button"
              onClick={() => {
                void judgeDigitMemory();
              }}
            >
              判定
            </button>
            <button
              disabled={digitMemory.phase === "showing" || isDigitJudging}
              type="button"
              onClick={() => clearDigitMemoryInput("left")}
            >
              左を消去
            </button>
            <button
              disabled={digitMemory.phase === "showing" || isDigitJudging}
              type="button"
              onClick={() => clearDigitMemoryInput("right")}
            >
              右を消去
            </button>
            <button disabled={isDigitJudging} type="button" onClick={nextDigitMemoryRound}>
              次の文字
            </button>
          </div>
        )}

        {SIDES.map((side) => (
          <div className="control-group hand-motion" key={side} aria-label={`${sideLabel(side)}手の動き`}>
            <span>{sideLabel(side)}手</span>
            <button
              className={settings.directions[side] === -1 ? "active" : ""}
              disabled={isStrokeTraceMode(settings.mode) || isDigitMemoryMode(settings.mode)}
              type="button"
              onClick={() =>
                setSettings((value) => ({
                  ...value,
                  directions: {
                    ...value.directions,
                    [side]: value.directions[side] === 1 ? -1 : 1,
                  },
                }))
              }
            >
              {isStrokeTraceMode(settings.mode) ? "筆順" : settings.directions[side] === 1 ? "順" : "逆"}
            </button>
            <select
              aria-label={`${sideLabel(side)}手の速度`}
              disabled={isStrokeTraceMode(settings.mode) || isDigitMemoryMode(settings.mode)}
              value={settings.speedMultipliers[side]}
              onChange={(event) =>
                setSettings((value) => ({
                  ...value,
                  speedMultipliers: {
                    ...value.speedMultipliers,
                    [side]: Number(event.target.value),
                  },
                }))
              }
            >
            {SPEED_OPTIONS.map((speed) => (
              <option key={speed} value={speed}>
                  {formatDisplaySpeed(speed)}
              </option>
            ))}
            </select>
          </div>
        ))}

        <div className="transport">
          <button
            aria-label={isRunning ? "一時停止" : "開始"}
            className="icon-button primary"
            type="button"
            onClick={isRunning ? pause : start}
          >
            {isRunning ? <Pause size={22} /> : <Play size={22} />}
          </button>
          <button aria-label="リセット" className="icon-button" type="button" onClick={reset}>
            <RotateCcw size={21} />
          </button>
        </div>
      </section>

      <section className="metrics" aria-label="状態">
        <div>
          <span>状態</span>
          <strong>{isRunning ? "進行中" : "停止中"}</strong>
        </div>
        <div>
          <span>形</span>
          <strong>{modeLabel}</strong>
        </div>
        <div>
          <span>周回</span>
          <strong>{isStrokeTraceMode(settings.mode) ? `${kanaCompletion}%` : currentLap}</strong>
        </div>
        <div
          className="metric-distance"
          style={{
            backgroundColor: leftDistanceFeedback.backgroundColor,
            boxShadow: leftDistanceFeedback.boxShadow,
          }}
        >
          <span>左ズレ</span>
          <strong style={{ color: leftDistanceFeedback.valueColor }}>{formatDistance(metrics.left.distance)}</strong>
        </div>
        <div
          className="metric-distance"
          style={{
            backgroundColor: rightDistanceFeedback.backgroundColor,
            boxShadow: rightDistanceFeedback.boxShadow,
          }}
        >
          <span>右ズレ</span>
          <strong style={{ color: rightDistanceFeedback.valueColor }}>{formatDistance(metrics.right.distance)}</strong>
        </div>
        <div>
          <span>同期</span>
          <strong>{totalScore}%</strong>
        </div>
        <div>
          <span>動き</span>
          <strong>{motionLabel}</strong>
        </div>
      </section>

      <canvas
        ref={canvasRef}
        aria-label="左右の位相ずれ軌跡"
        className="trace-canvas"
        onPointerCancel={removePointer}
        onPointerDown={handlePointerDown}
        onPointerLeave={handlePointerLeave}
        onPointerMove={handlePointerMove}
        onPointerUp={removePointer}
      />
    </main>
  );
}
