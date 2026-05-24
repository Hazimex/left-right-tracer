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

export const KANA_TRACE_SOURCE_SIZE = 1024;
export const KANA_GRAPHICS_BASELINE = 900;
export const KANA_LAP_DURATION_MS = 18_000;

export function filterVisibleMedianStrokes(strokes: Point[][]): Point[][] {
  return strokes.filter((stroke) => {
    const first = stroke[0];

    return (
      first &&
      first.x >= 0 &&
      first.x <= KANA_TRACE_SOURCE_SIZE &&
      first.y >= 0 &&
      first.y <= KANA_TRACE_SOURCE_SIZE
    );
  });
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
    filterVisibleMedianStrokes(glyph.strokes).forEach((stroke, strokeIndex) => {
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

export function closestProgressOnStrokeTrace(
  trace: StrokeTrace,
  point: Point,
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
    offset += trace.holdLength;

    if (segment.points.length === 1) {
      const candidateDistance = distance(point, segment.points[0]);
      if (candidateDistance < closest.distance) {
        closest = {
          progress: offset / trace.totalLength,
          point: segment.points[0],
          distance: candidateDistance,
          character: segment.character,
          characterIndex: segment.characterIndex,
          strokeIndex: segment.strokeIndex,
        };
      }
    }

    let segmentOffset = 0;
    for (let index = 1; index < segment.points.length; index += 1) {
      const from = segment.points[index - 1];
      const to = segment.points[index];
      const segmentDistance = distance(from, to);
      const projection = closestPointOnSegment(point, from, to);

      if (projection.distance < closest.distance) {
        closest = {
          progress: (offset + segmentOffset + segmentDistance * projection.ratio) / trace.totalLength,
          point: projection.point,
          distance: projection.distance,
          character: segment.character,
          characterIndex: segment.characterIndex,
          strokeIndex: segment.strokeIndex,
        };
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
