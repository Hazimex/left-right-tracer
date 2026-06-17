export type TraceMode = "polygon" | "circle" | "kana" | "kanji-grade1-2" | "characters";
export type GeometricTraceMode = "polygon" | "circle";
export type HandSide = "left" | "right";
export type Direction = 1 | -1;

export type Point = {
  x: number;
  y: number;
};

export type TraceSettings = {
  mode: TraceMode;
  pathModes?: Record<HandSide, GeometricTraceMode>;
  polygonSides: number;
  polygonSidesBySide?: Record<HandSide, number>;
  circleOffsetDegrees: number;
  autoReverseEveryLaps: number;
  lapDurationMs: number;
  directions: Record<HandSide, Direction>;
  speedMultipliers: Record<HandSide, number>;
};

export type TargetPoint = Point & {
  lapIndex: number;
  progress: number;
  phaseProgress: number;
};

export type DirectionPreview = {
  currentDirection: Direction;
  currentLapIndex: number;
  isLastLapBeforeAutoReverse: boolean;
  nextDirection: Direction;
};

const TAU = Math.PI * 2;
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalizeElapsed(elapsedTime: number, lapDurationMs: number) {
  const safeDuration = Math.max(1, lapDurationMs);
  const totalProgress = Math.max(0, elapsedTime) / safeDuration;
  const lapIndex = Math.floor(totalProgress);
  const progress = totalProgress - lapIndex;

  return { lapIndex, progress };
}

function progressForSide(side: HandSide, elapsedTime: number, settings: TraceSettings) {
  const speed = clamp(settings.speedMultipliers[side] ?? 1, 0.1, 2);
  const { lapIndex, progress } = normalizeElapsed(elapsedTime * speed, settings.lapDurationMs);
  const direction = directionForSideAtLap(side, lapIndex, settings);
  const directedProgress = direction === 1 ? progress : (1 - progress) % 1;

  return {
    lapIndex,
    progress: directedProgress,
    rawProgress: progress,
  };
}

function isStrokeMode(mode: TraceMode) {
  return mode === "kana" || mode === "kanji-grade1-2" || mode === "characters";
}

function directionForSideAtLap(side: HandSide, lapIndex: number, settings: TraceSettings): Direction {
  if (isStrokeMode(settings.mode)) {
    return 1;
  }

  if ((settings.autoReverseEveryLaps ?? 5) <= 0) {
    return settings.directions[side] ?? 1;
  }

  const autoReverseEveryLaps = Math.max(1, Math.round(settings.autoReverseEveryLaps ?? 5));
  const reverseBlock = Math.floor(Math.max(0, lapIndex) / autoReverseEveryLaps) % 2 === 1;
  const autoDirection = reverseBlock ? -1 : 1;

  return ((settings.directions[side] ?? 1) * autoDirection) as Direction;
}

export function directionPreviewForSide(
  side: HandSide,
  elapsedTime: number,
  settings: TraceSettings,
): DirectionPreview {
  const speed = clamp(settings.speedMultipliers[side] ?? 1, 0.1, 2);
  const { lapIndex } = normalizeElapsed(elapsedTime * speed, settings.lapDurationMs);
  const currentDirection = directionForSideAtLap(side, lapIndex, settings);
  const nextDirection = directionForSideAtLap(side, lapIndex + 1, settings);
  const autoReverseEveryLaps = Math.round(settings.autoReverseEveryLaps ?? 5);
  const isLastLapBeforeAutoReverse =
    autoReverseEveryLaps > 0 &&
    !isStrokeMode(settings.mode) &&
    (lapIndex + 1) % autoReverseEveryLaps === 0 &&
    currentDirection !== nextDirection;

  return {
    currentDirection,
    currentLapIndex: lapIndex,
    isLastLapBeforeAutoReverse,
    nextDirection,
  };
}

export function geometricModeForSide(settings: TraceSettings, side: HandSide): GeometricTraceMode {
  if (settings.mode === "circle" || settings.mode === "polygon") {
    return settings.pathModes?.[side] ?? settings.mode;
  }

  return settings.pathModes?.[side] ?? "polygon";
}

export function polygonSidesForSide(settings: TraceSettings, side: HandSide): number {
  return settings.polygonSidesBySide?.[side] ?? settings.polygonSides;
}

export function regularPolygonVertices(
  sides: number,
  center: Point,
  radius: number,
  startAngle = -Math.PI / 2,
): Point[] {
  const safeSides = Math.round(clamp(sides, 3, 8));

  return Array.from({ length: safeSides }, (_, index) => {
    const angle = startAngle + (index / safeSides) * TAU;
    return {
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius,
    };
  });
}

export function pointOnRegularPolygon(
  sides: number,
  progress: number,
  center: Point,
  radius: number,
  vertexOffset = 0,
): Point {
  const vertices = regularPolygonVertices(sides, center, radius);

  return pointOnPolygonPath(vertices, progress, vertexOffset);
}

export function pointOnPolygonPath(
  vertices: Point[],
  progress: number,
  vertexOffset = 0,
): Point {
  if (vertices.length === 0) {
    return { x: 0, y: 0 };
  }

  if (vertices.length === 1) {
    return vertices[0];
  }

  const safeSides = vertices.length;
  const wrappedProgress = ((progress % 1) + 1) % 1;
  const scaled = wrappedProgress * safeSides;
  const edgeIndex = Math.floor(scaled) % safeSides;
  const edgeProgress = scaled - edgeIndex;
  const from = vertices[(edgeIndex + vertexOffset) % safeSides];
  const to = vertices[(edgeIndex + vertexOffset + 1) % safeSides];

  return {
    x: from.x + (to.x - from.x) * edgeProgress,
    y: from.y + (to.y - from.y) * edgeProgress,
  };
}

export function pointOnCircle(
  progress: number,
  center: Point,
  radius: number,
  offsetDegrees = 0,
): Point {
  const angle = (progress * TAU + (offsetDegrees * Math.PI) / 180) % TAU;

  return {
    x: center.x + Math.cos(angle) * radius,
    y: center.y + Math.sin(angle) * radius,
  };
}

export function getTargetPoint(
  side: HandSide,
  elapsedTime: number,
  settings: TraceSettings,
  center: Point,
  radius: number,
  polygonVertices?: Point[],
  startOffset?: number,
): TargetPoint {
  const { lapIndex, progress } = progressForSide(side, elapsedTime, settings);
  let phaseProgress = progress;
  let point: Point;

  const geometricMode = geometricModeForSide(settings, side);

  if (geometricMode === "polygon") {
    const polygonSides = polygonSidesForSide(settings, side);
    const leftOffset = startOffset ?? (side === "left" ? 1 / polygonSides : 0);
    phaseProgress = (progress + leftOffset) % 1;
    point = polygonVertices
      ? pointOnPolygonPath(polygonVertices, phaseProgress)
      : pointOnRegularPolygon(polygonSides, phaseProgress, center, radius);
  } else if (geometricMode === "circle") {
    const circleOffset = startOffset ?? (side === "left" ? settings.circleOffsetDegrees / 360 : 0);
    phaseProgress = (progress + circleOffset) % 1;
    point = pointOnCircle(phaseProgress, center, radius);
  } else {
    point = center;
  }

  return {
    ...point,
    lapIndex,
    progress,
    phaseProgress,
  };
}

export function scoreFromDistance(value: number, tolerance: number): number {
  return clamp(1 - value / Math.max(1, tolerance), 0, 1);
}
