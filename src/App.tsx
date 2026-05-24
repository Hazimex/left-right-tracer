import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  clamp,
  distance,
  getTargetPoint,
  type HandSide,
  type Point,
  pointOnCircle,
  pointOnPolygonPath,
  regularPolygonVertices,
  scoreFromDistance,
  type TraceSettings,
} from "./tracing";

type PointerState = {
  id: number;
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
type StartHit = {
  side: HandSide;
  point: Point;
  distance: number;
};

const INITIAL_SETTINGS: TraceSettings = {
  mode: "polygon",
  polygonSides: 4,
  circleOffsetDegrees: 45,
  lapDurationMs: 8_000,
  directions: {
    left: 1,
    right: 1,
  },
  speedMultipliers: {
    left: 1,
    right: 1,
  },
};

const SIDES: HandSide[] = ["left", "right"];
const POLYGON_SIDE_OPTIONS = [3, 4, 5, 6, 7, 8];
const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const CIRCLE_OFFSET_OPTIONS = Array.from({ length: 71 }, (_, index) => (index + 1) * 5);
const VERTEX_HANDLE_RADIUS = 17;
const START_HANDLE_RADIUS = 22;

function handFromPoint(x: number, width: number): HandSide {
  return x < width / 2 ? "left" : "right";
}

function formatDistance(value: number | null) {
  return value === null ? "--" : `${Math.round(value)}px`;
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

  return settings.mode === "polygon" ? 1 / settings.polygonSides : settings.circleOffsetDegrees / 360;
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
  const defaults = regularPolygonVertices(settings.polygonSides, center, radius);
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
) {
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
    width: Math.min(178, Math.max(132, width * 0.14)),
    height: 104,
  };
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
  const defaultY = 14;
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
  rect: Rect,
  polygonPoints: Point[],
) {
  const radius = Math.min(32, rect.width * 0.14, rect.height * 0.26);
  const miniCenter = { x: rect.x + rect.width / 2, y: rect.y + 58 };
  const hue = side === "left" ? 184 : 8;
  const miniPolygonPoints = fitPointsToMiniature(polygonPoints, miniCenter, radius);
  const target =
    settings.mode === "polygon"
      ? pointOnPolygonPath(miniPolygonPoints, targetProgress)
      : pointOnCircle(targetProgress, miniCenter, radius);

  context.save();
  context.fillStyle = "rgba(255, 255, 255, 0.78)";
  context.strokeStyle = "rgba(45, 43, 39, 0.14)";
  context.lineWidth = 1;
  context.beginPath();
  context.roundRect(rect.x, rect.y, rect.width, rect.height, 8);
  context.fill();
  context.stroke();

  context.fillStyle = "rgba(45, 43, 39, 0.64)";
  context.font = "600 12px system-ui";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(`${side === "left" ? "左手" : "右手"} 現在点`, rect.x + rect.width / 2, rect.y + 17);

  context.fillStyle = "rgba(45, 43, 39, 0.32)";
  for (let index = 0; index < 3; index += 1) {
    context.beginPath();
    context.arc(rect.x + rect.width - 17 + index * 5, rect.y + 17, 1.4, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = `hsla(${hue}, 36%, 42%, 0.34)`;
  context.fillStyle = `hsla(${hue}, 64%, 44%, 0.96)`;
  context.lineWidth = 3;
  context.lineCap = "round";
  context.lineJoin = "round";

  if (settings.mode === "polygon") {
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

  context.beginPath();
  context.arc(target.x, target.y, 7, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "rgba(255, 255, 255, 0.9)";
  context.lineWidth = 2;
  context.stroke();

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

function drawApp(
  canvas: HTMLCanvasElement,
  settings: TraceSettings,
  elapsedMs: number,
  pointers: PointerState[],
  monitorPositions: MonitorPositions,
  polygonPointRatios: PolygonPointRatios,
  customStartOffsets: CustomStartOffsets,
  editMode: EditMode,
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

    if (settings.mode === "polygon") {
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

    drawStartHandle(context, startPoints[side], side, width, editMode === "starts");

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

    if (pointer) {
      context.save();
      context.strokeStyle = `hsla(${hue}, 72%, 30%, 0.36)`;
      context.fillStyle = `hsla(${hue}, 72%, 30%, 0.12)`;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(pointer.point.x, pointer.point.y, 24, 0, Math.PI * 2);
      context.fill();
      context.stroke();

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
    drawSideMonitor(
      context,
      settings,
      side,
      displayTargetBySide[side].phaseProgress,
      monitorRectForSide(side, centers[side].x, width, height, monitorPositions),
      polygonPoints[side],
    );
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
  const startAtRef = useRef<number | null>(null);
  const pausedAtRef = useRef(0);
  const elapsedRef = useRef(0);
  const isRunningRef = useRef(false);
  const editModeRef = useRef<EditMode>("none");
  const settingsRef = useRef(INITIAL_SETTINGS);
  const lastStatusUpdateRef = useRef(0);
  const [settings, setSettings] = useState<TraceSettings>(INITIAL_SETTINGS);
  const [isRunning, setIsRunning] = useState(false);
  const [editMode, setEditMode] = useState<EditMode>("none");
  const [customStartOffsets, setCustomStartOffsets] = useState<CustomStartOffsets>({
    left: null,
    right: null,
  });
  const [elapsedMs, setElapsedMs] = useState(0);
  const [metrics, setMetrics] = useState<Metrics>({
    left: { distance: null, score: 0 },
    right: { distance: null, score: 0 },
  });
  const currentLap = Math.floor(elapsedMs / settings.lapDurationMs) + 1;
  const totalScore = Math.round(((metrics.left.score + metrics.right.score) / 2) * 100);

  const modeLabel = useMemo(() => {
    if (settings.mode === "polygon") {
      return `${settings.polygonSides}角形`;
    }

    const startOffsets = startOffsetsForSettings(settings, customStartOffsets);
    const relativeDegrees = Math.round(wrapProgress(startOffsets.left - startOffsets.right) * 360);

    return `円 ${relativeDegrees}度`;
  }, [customStartOffsets, settings]);
  const motionLabel = useMemo(() => {
    const leftDirection = settings.directions.left === 1 ? "順" : "逆";
    const rightDirection = settings.directions.right === 1 ? "順" : "逆";

    return `左${leftDirection} ${settings.speedMultipliers.left.toFixed(1)}x / 右${rightDirection} ${settings.speedMultipliers.right.toFixed(1)}x`;
  }, [settings.directions.left, settings.directions.right, settings.speedMultipliers.left, settings.speedMultipliers.right]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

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
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resize);

    return () => {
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

      const canvas = canvasRef.current;
      if (canvas) {
        const nextMetrics = drawApp(
          canvas,
          settingsRef.current,
          elapsedRef.current,
          Array.from(pointerMapRef.current.values()),
          monitorPositionsRef.current,
          polygonPointRatiosRef.current,
          customStartOffsetsRef.current,
          editModeRef.current,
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

  const currentPolygonPoints = (canvas: HTMLCanvasElement) => {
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
    if (editModeRef.current !== "vertices" || settingsRef.current.mode !== "polygon") {
      return null;
    }

    const polygonPoints = currentPolygonPoints(canvas);
    let closest: VertexHit | null = null;

    for (const side of SIDES) {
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

  const hitTestStart = (canvas: HTMLCanvasElement, point: Point): StartHit | null => {
    if (editModeRef.current !== "starts") {
      return null;
    }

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
      settingsRef.current.mode === "polygon"
        ? closestProgressOnPolygonPath(sidePoint, currentPolygonPoints(canvas)[drag.side])
        : progressOnCircle(sidePoint, centers[drag.side]);

    setCustomStartOffset(drag.side, nextOffset);
  };

  const updatePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const point = pointFromEvent(event, canvas);
    const side = handFromPoint(point.x, canvas.clientWidth);
    pointerMapRef.current.set(event.pointerId, {
      id: event.pointerId,
      side,
      point,
    });
    maybeAutoStart(canvas);
  };

  const removePointer = (event: React.PointerEvent<HTMLCanvasElement>) => {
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

    pointerMapRef.current.delete(event.pointerId);

    if (isRunningRef.current && pointerMapRef.current.size === 0) {
      pauseAtCurrentElapsed();
    }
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
      pointerMapRef.current.delete(event.pointerId);
      startDragRef.current = {
        pointerId: event.pointerId,
        side: startHit.side,
      };
      return;
    }

    if (editModeRef.current !== "none") {
      return;
    }

    updatePointer(event);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) {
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

    if (!pointerMapRef.current.has(event.pointerId) && event.buttons === 0) {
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

  const stopAtStart = () => {
    isRunningRef.current = false;
    setIsRunning(false);
    setElapsedMs(0);
    elapsedRef.current = 0;
    pausedAtRef.current = 0;
    startAtRef.current = null;
    pointerMapRef.current.clear();
    monitorDragRef.current = null;
    vertexDragRef.current = null;
    startDragRef.current = null;
  };

  const toggleStartEditMode = () => {
    stopAtStart();
    setEditMode((value) => {
      const nextMode = value === "starts" ? "none" : "starts";
      editModeRef.current = nextMode;

      return nextMode;
    });
  };

  const reset = () => {
    isRunningRef.current = false;
    setIsRunning(false);
    setElapsedMs(0);
    elapsedRef.current = 0;
    pausedAtRef.current = 0;
    startAtRef.current = null;
    pointerMapRef.current.clear();
    monitorDragRef.current = null;
    vertexDragRef.current = null;
    startDragRef.current = null;
  };

  const maybeAutoStart = (canvas: HTMLCanvasElement) => {
    if (isRunningRef.current) {
      return;
    }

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
    const targets = getTargets(settingsRef.current, elapsedRef.current, centers, radius, polygonPoints, startOffsets);
    const pointers = Array.from(pointerMapRef.current.values());
    const threshold = Math.max(44, Math.min(72, radius * 0.32));
    const hasBothHandsReady = SIDES.every((side) => {
      const pointer = pointers.find((item) => item.side === side);
      return pointer ? distance(pointer.point, targets[side]) <= threshold : false;
    });

    if (!hasBothHandsReady) {
      return;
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
            className={settings.mode === "polygon" ? "active" : ""}
            type="button"
            onClick={() => setSettings((value) => ({ ...value, mode: "polygon" }))}
          >
            多角形
          </button>
          <button
            className={settings.mode === "circle" ? "active" : ""}
            type="button"
            onClick={() => {
              setEditMode((value) => (value === "vertices" ? "none" : value));
              setSettings((value) => ({ ...value, mode: "circle" }));
            }}
          >
            円
          </button>
        </div>

        <label className="control-group">
          <span>頂点</span>
          <select
            aria-label="多角形の頂点数"
            disabled={settings.mode !== "polygon"}
            value={settings.polygonSides}
            onChange={(event) =>
              setSettings((value) => ({ ...value, polygonSides: Number(event.target.value) }))
            }
          >
            {POLYGON_SIDE_OPTIONS.map((sides) => (
              <option key={sides} value={sides}>
                {sides}角形
              </option>
            ))}
          </select>
        </label>

        <div className="control-group path-edit" aria-label="軌跡編集">
          <span>軌跡</span>
          <button
            className={editMode === "vertices" ? "active" : ""}
            disabled={settings.mode !== "polygon"}
            type="button"
            onClick={() => setEditMode((value) => (value === "vertices" ? "none" : "vertices"))}
          >
            頂点編集
          </button>
          <button
            className={editMode === "starts" ? "active" : ""}
            type="button"
            onClick={toggleStartEditMode}
          >
            開始点編集
          </button>
        </div>

        <label className="control-group phase-select">
          <span>位相差</span>
          <select
            aria-label="円の位相差"
            disabled={settings.mode !== "circle"}
            value={settings.circleOffsetDegrees}
            onChange={(event) => {
              const clearedOffsets = { left: null, right: null };
              customStartOffsetsRef.current = clearedOffsets;
              setCustomStartOffsets(clearedOffsets);
              setSettings((value) => ({ ...value, circleOffsetDegrees: Number(event.target.value) }));
            }}
          >
            {CIRCLE_OFFSET_OPTIONS.map((degrees) => (
              <option key={degrees} value={degrees}>
                {degrees}度
              </option>
            ))}
          </select>
        </label>

        {SIDES.map((side) => (
          <div className="control-group hand-motion" key={side} aria-label={`${sideLabel(side)}手の動き`}>
            <span>{sideLabel(side)}手</span>
            <button
              className={settings.directions[side] === -1 ? "active" : ""}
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
              {settings.directions[side] === 1 ? "順" : "逆"}
            </button>
            <select
              aria-label={`${sideLabel(side)}手の速度`}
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
                  {speed.toFixed(2).replace(/0$/, "")}x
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
          <strong>{currentLap}</strong>
        </div>
        <div>
          <span>左ズレ</span>
          <strong>{formatDistance(metrics.left.distance)}</strong>
        </div>
        <div>
          <span>右ズレ</span>
          <strong>{formatDistance(metrics.right.distance)}</strong>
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
        onPointerLeave={removePointer}
        onPointerMove={handlePointerMove}
        onPointerUp={removePointer}
      />
    </main>
  );
}
