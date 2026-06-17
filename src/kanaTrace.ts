import { clamp, distance, normalizeElapsed, type Point, type TargetPoint } from "./tracing";

export type StrokeGlyph = {
  character: string;
  source: string;
  strokes: Point[][];
};

export type StrokeSegment = {
  character: string;
  characterIndex: number;
  strokeIndex: number;
  points: Point[];
  length: number;
};

export type StrokeTrace = {
  word: string;
  segments: StrokeSegment[];
  totalLength: number;
  holdLength: number;
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
};

export type StrokeTraceTarget = TargetPoint & {
  character: string;
  characterIndex: number;
  strokeIndex: number;
  isHolding: boolean;
};

export type StrokeTraceProjection = {
  progress: number;
  point: Point;
  distance: number;
  character: string;
  characterIndex: number;
  strokeIndex: number;
};

export type StrokeStepRange = {
  character: string;
  characterIndex: number;
  strokeIndex: number;
  holdStartProgress: number;
  strokeStartProgress: number;
  strokeEndProgress: number;
};

export type ClosestProgressOptions = {
  characterIndex?: number;
  maxProgress?: number;
  minProgress?: number;
  strokeIndex?: number;
};

export const KANA_TRACE_SOURCE_SIZE = 1024;
export const KANA_GRAPHICS_BASELINE = 900;
export const KANA_LAP_DURATION_MS = 18_000;
const VISIBLE_STROKE_START_MARGIN = 32;
const KANA_STROKE_VARIANT_EXCLUSIONS: Record<string, Set<number>> = {
  "す": new Set([2]),
  "ず": new Set([2]),
  "の": new Set([1]),
};

export function filterVisibleMedianStrokes(strokes: Point[][]): Point[][] {
  return strokes.filter((stroke) => {
    const first = stroke[0];

    return (
      first &&
      first.x >= -VISIBLE_STROKE_START_MARGIN &&
      first.x <= KANA_TRACE_SOURCE_SIZE + VISIBLE_STROKE_START_MARGIN &&
      first.y >= -VISIBLE_STROKE_START_MARGIN &&
      first.y <= KANA_TRACE_SOURCE_SIZE + VISIBLE_STROKE_START_MARGIN
    );
  });
}

export function filterCanonicalMedianStrokes(character: string, strokes: Point[][]): Point[][] {
  const excludedStrokeIndexes = KANA_STROKE_VARIANT_EXCLUSIONS[character] ?? new Set<number>();

  return filterVisibleMedianStrokes(strokes).filter((_stroke, strokeIndex) => !excludedStrokeIndexes.has(strokeIndex));
}

export function segmentLength(points: Point[]): number {
  return points.reduce((total, point, index) => {
    if (index === 0) {
      return total;
    }

    return total + distance(points[index - 1], point);
  }, 0);
}

export function pointAtDistance(points: Point[], targetDistance: number): Point {
  if (points.length === 0) {
    return { x: 0, y: 0 };
  }

  if (points.length === 1) {
    return points[0];
  }

  let remaining = Math.max(0, targetDistance);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const length = distance(from, to);

    if (remaining <= length) {
      const progress = length === 0 ? 0 : remaining / length;

      return {
        x: from.x + (to.x - from.x) * progress,
        y: from.y + (to.y - from.y) * progress,
      };
    }

    remaining -= length;
  }

  return points[points.length - 1];
}

function closestPointOnSegment(point: Point, from: Point, to: Point) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return { distance: distance(point, from), point: from, ratio: 0 };
  }

  const ratio = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared, 0, 1);
  const projected = {
    x: from.x + dx * ratio,
    y: from.y + dy * ratio,
  };

  return {
    distance: distance(point, projected),
    point: projected,
    ratio,
  };
}

function clampProjectionToProgressWindow(
  trace: StrokeTrace,
  point: Point,
  projection: StrokeTraceProjection,
  minProgress?: number,
  maxProgress?: number,
): StrokeTraceProjection {
  const clampedProgress = clamp(
    projection.progress,
    minProgress ?? Number.NEGATIVE_INFINITY,
    maxProgress ?? Number.POSITIVE_INFINITY,
  );

  if (clampedProgress === projection.progress) {
    return projection;
  }

  const clampedPoint = pointOnStrokeTrace(trace, clampedProgress);

  return {
    ...projection,
    progress: clampedProgress,
    point: clampedPoint,
    distance: distance(point, clampedPoint),
  };
}

export function kanaPointToCanvas(point: Point, x: number, y: number, size: number): Point {
  return {
    x: x + (point.x / KANA_TRACE_SOURCE_SIZE) * size,
    y: y + ((KANA_GRAPHICS_BASELINE - point.y) / KANA_TRACE_SOURCE_SIZE) * size,
  };
}

export function buildStrokeTrace(
  word: string,
  glyphs: Record<string, StrokeGlyph>,
  bounds: StrokeTrace["bounds"],
): StrokeTrace {
  const characters = [...word];
  const gap = Math.max(7, bounds.width * 0.018);
  const size = Math.min(
    bounds.height,
    (bounds.width - gap * Math.max(0, characters.length - 1)) / Math.max(1, characters.length),
  );
  const totalWidth = size * characters.length + gap * Math.max(0, characters.length - 1);
  const startX = bounds.x + (bounds.width - totalWidth) / 2;
  const startY = bounds.y + (bounds.height - size) / 2;
  const segments: StrokeSegment[] = [];

  characters.forEach((character, characterIndex) => {
    const glyph = glyphs[character];
    if (!glyph) {
      return;
    }

    const characterX = startX + characterIndex * (size + gap);
    filterCanonicalMedianStrokes(character, glyph.strokes).forEach((stroke, strokeIndex) => {
      const points = stroke.map((point) => kanaPointToCanvas(point, characterX, startY, size));

      segments.push({
        character,
        characterIndex,
        strokeIndex,
        points,
        length: segmentLength(points),
      });
    });
  });

  const holdLength = Math.max(12, size * 0.14);
  const totalLength = segments.reduce((total, segment) => total + holdLength + segment.length, 0);

  return {
    word,
    segments,
    totalLength: Math.max(1, totalLength),
    holdLength,
    bounds,
  };
}

export function pointOnStrokeTrace(trace: StrokeTrace, progress: number): StrokeTraceTarget {
  const fallback = trace.segments[0] ?? {
    character: "",
    characterIndex: 0,
    strokeIndex: 0,
    points: [{ x: trace.bounds.x + trace.bounds.width / 2, y: trace.bounds.y + trace.bounds.height / 2 }],
    length: 1,
  };
  let cursor = (((progress % 1) + 1) % 1) * trace.totalLength;

  for (const segment of trace.segments) {
    const start = segment.points[0] ?? fallback.points[0];
    if (cursor <= trace.holdLength) {
      return {
        ...start,
        lapIndex: 0,
        progress,
        phaseProgress: progress,
        character: segment.character,
        characterIndex: segment.characterIndex,
        strokeIndex: segment.strokeIndex,
        isHolding: true,
      };
    }

    cursor -= trace.holdLength;
    if (cursor <= segment.length) {
      const point = pointAtDistance(segment.points, cursor);

      return {
        ...point,
        lapIndex: 0,
        progress,
        phaseProgress: progress,
        character: segment.character,
        characterIndex: segment.characterIndex,
        strokeIndex: segment.strokeIndex,
        isHolding: false,
      };
    }

    cursor -= segment.length;
  }

  const last = trace.segments[trace.segments.length - 1] ?? fallback;
  const point = last.points[last.points.length - 1] ?? fallback.points[0];

  return {
    ...point,
    lapIndex: 0,
    progress,
    phaseProgress: progress,
    character: last.character,
    characterIndex: last.characterIndex,
    strokeIndex: last.strokeIndex,
    isHolding: false,
  };
}

export function strokeStepRanges(trace: StrokeTrace): StrokeStepRange[] {
  let offset = 0;

  return trace.segments.map((segment) => {
    const holdStartProgress = offset / trace.totalLength;
    const strokeStartProgress = (offset + trace.holdLength) / trace.totalLength;
    const strokeEndProgress = (offset + trace.holdLength + segment.length) / trace.totalLength;
    offset += trace.holdLength + segment.length;

    return {
      character: segment.character,
      characterIndex: segment.characterIndex,
      strokeIndex: segment.strokeIndex,
      holdStartProgress,
      strokeStartProgress,
      strokeEndProgress,
    };
  });
}

export function strokeStepRangeForTarget(
  trace: StrokeTrace,
  target: Pick<StrokeTraceTarget, "characterIndex" | "strokeIndex">,
): StrokeStepRange | null {
  return (
    strokeStepRanges(trace).find(
      (range) => range.characterIndex === target.characterIndex && range.strokeIndex === target.strokeIndex,
    ) ?? null
  );
}

export function nextStrokeStepRange(
  trace: StrokeTrace,
  current: Pick<StrokeStepRange, "characterIndex" | "strokeIndex">,
): StrokeStepRange | null {
  const ranges = strokeStepRanges(trace);
  const currentIndex = ranges.findIndex(
    (range) => range.characterIndex === current.characterIndex && range.strokeIndex === current.strokeIndex,
  );

  return currentIndex >= 0 ? ranges[currentIndex + 1] ?? null : null;
}

function strokeSegmentForRange(
  trace: StrokeTrace,
  range: Pick<StrokeStepRange, "characterIndex" | "strokeIndex">,
): StrokeSegment | null {
  return (
    trace.segments.find(
      (segment) => segment.characterIndex === range.characterIndex && segment.strokeIndex === range.strokeIndex,
    ) ?? null
  );
}

function strokeDirection(points: Point[]) {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) {
    return null;
  }

  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return null;
  }

  return { x: dx / length, y: dy / length };
}

function directionSimilarity(a: Point[], b: Point[]) {
  const directionA = strokeDirection(a);
  const directionB = strokeDirection(b);
  if (!directionA || !directionB) {
    return 0;
  }

  return Math.abs(directionA.x * directionB.x + directionA.y * directionB.y);
}

function pointToPolylineDistance(point: Point, polyline: Point[]) {
  if (polyline.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  if (polyline.length === 1) {
    return distance(point, polyline[0]);
  }

  let closestDistance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < polyline.length; index += 1) {
    const projection = closestPointOnSegment(point, polyline[index - 1], polyline[index]);
    if (projection.distance < closestDistance) {
      closestDistance = projection.distance;
    }
  }

  return closestDistance;
}

function minimumPolylineDistance(a: Point[], b: Point[]) {
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const point of a) {
    closestDistance = Math.min(closestDistance, pointToPolylineDistance(point, b));
  }

  for (const point of b) {
    closestDistance = Math.min(closestDistance, pointToPolylineDistance(point, a));
  }

  return closestDistance;
}

export function requiresFreshTouchForAdjacentStroke(
  trace: StrokeTrace,
  currentStep: Pick<StrokeStepRange, "characterIndex" | "strokeIndex" | "strokeStartProgress" | "strokeEndProgress">,
  nextStep: Pick<StrokeStepRange, "characterIndex" | "strokeIndex" | "strokeStartProgress" | "strokeEndProgress">,
) {
  const currentLength = Math.max(0, (currentStep.strokeEndProgress - currentStep.strokeStartProgress) * trace.totalLength);
  const nextLength = Math.max(0, (nextStep.strokeEndProgress - nextStep.strokeStartProgress) * trace.totalLength);
  const currentEnd = pointOnStrokeTrace(trace, currentStep.strokeEndProgress);
  const nextStart = pointOnStrokeTrace(trace, nextStep.strokeStartProgress);
  const closeStarts = distance(currentEnd, nextStart) <= Math.max(42, trace.bounds.height * 0.1);
  const shortMarks = currentLength <= trace.bounds.height * 0.34 && nextLength <= trace.bounds.height * 0.34;

  if (closeStarts && shortMarks) {
    return true;
  }

  const currentSegment = strokeSegmentForRange(trace, currentStep);
  const nextSegment = strokeSegmentForRange(trace, nextStep);
  if (!currentSegment || !nextSegment) {
    return false;
  }

  const longEnough = currentLength >= trace.bounds.height * 0.3 && nextLength >= trace.bounds.height * 0.3;
  const visuallyClose = minimumPolylineDistance(currentSegment.points, nextSegment.points) <= Math.max(24, trace.bounds.height * 0.16);
  const similarlyDirected = directionSimilarity(currentSegment.points, nextSegment.points) >= 0.9;

  return longEnough && visuallyClose && similarlyDirected;
}

export function requiresFreshTouchForStrokeTransition(
  trace: StrokeTrace,
  currentStep: Pick<StrokeStepRange, "characterIndex" | "strokeIndex" | "strokeStartProgress" | "strokeEndProgress">,
  nextStep: Pick<StrokeStepRange, "characterIndex" | "strokeIndex" | "strokeStartProgress" | "strokeEndProgress">,
  requireEveryStroke = false,
) {
  return requireEveryStroke || requiresFreshTouchForAdjacentStroke(trace, currentStep, nextStep);
}

export function closestProgressOnStrokeTrace(
  trace: StrokeTrace,
  point: Point,
  options: ClosestProgressOptions = {},
): StrokeTraceProjection {
  const fallback = trace.segments[0] ?? {
    character: "",
    characterIndex: 0,
    strokeIndex: 0,
    points: [{ x: trace.bounds.x + trace.bounds.width / 2, y: trace.bounds.y + trace.bounds.height / 2 }],
    length: 1,
  };
  let offset = 0;
  let closest: StrokeTraceProjection = {
    progress: 0,
    point: fallback.points[0],
    distance: Number.POSITIVE_INFINITY,
    character: fallback.character,
    characterIndex: fallback.characterIndex,
    strokeIndex: fallback.strokeIndex,
  };

  for (const segment of trace.segments) {
    const isCandidateSegment =
      (options.characterIndex === undefined || options.characterIndex === segment.characterIndex) &&
      (options.strokeIndex === undefined || options.strokeIndex === segment.strokeIndex);
    offset += trace.holdLength;

    if (!isCandidateSegment) {
      offset += segment.length;
      continue;
    }

    if (segment.points.length === 1) {
      const candidateDistance = distance(point, segment.points[0]);
      if (candidateDistance < closest.distance) {
        const candidate = clampProjectionToProgressWindow(
          trace,
          point,
          {
            progress: offset / trace.totalLength,
            point: segment.points[0],
            distance: candidateDistance,
            character: segment.character,
            characterIndex: segment.characterIndex,
            strokeIndex: segment.strokeIndex,
          },
          options.minProgress,
          options.maxProgress,
        );

        if (candidate.distance < closest.distance) {
          closest = candidate;
        }
      }
    }

    let segmentOffset = 0;
    for (let index = 1; index < segment.points.length; index += 1) {
      const from = segment.points[index - 1];
      const to = segment.points[index];
      const segmentDistance = distance(from, to);
      const projection = closestPointOnSegment(point, from, to);
      const rawProgress = (offset + segmentOffset + segmentDistance * projection.ratio) / trace.totalLength;
      const candidate = clampProjectionToProgressWindow(
        trace,
        point,
        {
          progress: rawProgress,
          point: projection.point,
          distance: projection.distance,
          character: segment.character,
          characterIndex: segment.characterIndex,
          strokeIndex: segment.strokeIndex,
        },
        options.minProgress,
        options.maxProgress,
      );

      if (candidate.distance < closest.distance) {
        closest = candidate;
      }

      segmentOffset += segmentDistance;
    }

    offset += segment.length;
  }

  return {
    ...closest,
    progress: clamp(closest.progress, 0, 0.999_999),
  };
}

export function getStrokeTraceTarget(
  trace: StrokeTrace,
  elapsedTime: number,
  speedMultiplier = 1,
  lapDurationMs = KANA_LAP_DURATION_MS,
): StrokeTraceTarget {
  const speed = clamp(speedMultiplier, 0.25, 2);
  const { lapIndex, progress } = normalizeElapsed(elapsedTime * speed, lapDurationMs);
  const target = pointOnStrokeTrace(trace, progress);

  return {
    ...target,
    lapIndex,
    progress,
    phaseProgress: progress,
  };
}
