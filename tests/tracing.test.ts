import { describe, expect, it } from "vitest";
import {
  distance,
  directionPreviewForSide,
  getTargetPoint,
  pointOnCircle,
  pointOnPolygonPath,
  pointOnRegularPolygon,
  type TraceSettings,
} from "../src/tracing";

describe("tracing math", () => {
  const settings: TraceSettings = {
    mode: "polygon",
    polygonSides: 4,
    circleOffsetDegrees: 90,
    autoReverseEveryLaps: 5,
    lapDurationMs: 1_000,
    directions: {
      left: 1,
      right: 1,
    },
    speedMultipliers: {
      left: 1,
      right: 1,
    },
  };

  it("calculates distance between two points", () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it("keeps the left polygon target continuous across lap boundaries", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const justBeforeBoundary = getTargetPoint("left", 999.999, settings, center, radius);
    const atBoundary = getTargetPoint("left", 1_000, settings, center, radius);

    expect(distance(justBeforeBoundary, atBoundary)).toBeLessThan(0.001);
  });

  it("starts the left polygon one vertex ahead without changing direction", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const firstLap = getTargetPoint("left", 0, settings, center, radius);
    const expectedFirst = pointOnRegularPolygon(4, 0.25, center, radius);

    expect(firstLap.x).toBeCloseTo(expectedFirst.x);
    expect(firstLap.y).toBeCloseTo(expectedFirst.y);
  });

  it("keeps the right polygon at the original start vertex", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const firstLap = getTargetPoint("right", 0, settings, center, radius);
    const thirdLap = getTargetPoint("right", 2_000, settings, center, radius);

    expect(firstLap.x).toBeCloseTo(thirdLap.x);
    expect(firstLap.y).toBeCloseTo(thirdLap.y);
  });

  it("applies circle phase offset to the left hand", () => {
    const circleSettings: TraceSettings = { ...settings, mode: "circle", circleOffsetDegrees: 90 };
    const center = { x: 100, y: 100 };
    const radius = 40;
    const left = getTargetPoint("left", 0, circleSettings, center, radius);
    const expected = pointOnCircle(0, center, radius, 90);

    expect(left.x).toBeCloseTo(expected.x);
    expect(left.y).toBeCloseTo(expected.y);
    expect(left.phaseProgress).toBeCloseTo(0.25);
  });

  it("moves a hand in reverse when direction is negative", () => {
    const reverseSettings: TraceSettings = {
      ...settings,
      directions: { ...settings.directions, right: -1 },
    };
    const center = { x: 0, y: 0 };
    const radius = 10;
    const right = getTargetPoint("right", 250, reverseSettings, center, radius);
    const expected = pointOnRegularPolygon(4, 0.75, center, radius);

    expect(right.x).toBeCloseTo(expected.x);
    expect(right.y).toBeCloseTo(expected.y);
  });

  it("automatically reverses geometric tracing every configured number of laps", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const reverseSettings: TraceSettings = {
      ...settings,
      autoReverseEveryLaps: 5,
    };

    const firstBlock = getTargetPoint("right", 250, reverseSettings, center, radius);
    const reversedBlock = getTargetPoint("right", 5_250, reverseSettings, center, radius);
    const nextForwardBlock = getTargetPoint("right", 10_250, reverseSettings, center, radius);

    expect(firstBlock.phaseProgress).toBeCloseTo(0.25);
    expect(reversedBlock.phaseProgress).toBeCloseTo(0.75);
    expect(nextForwardBlock.phaseProgress).toBeCloseTo(0.25);
  });

  it("does not automatically reverse when auto reverse is disabled", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const noReverseSettings: TraceSettings = {
      ...settings,
      autoReverseEveryLaps: 0,
    };

    const firstBlock = getTargetPoint("right", 250, noReverseSettings, center, radius);
    const laterBlock = getTargetPoint("right", 5_250, noReverseSettings, center, radius);
    const preview = directionPreviewForSide("right", 4_250, noReverseSettings);

    expect(firstBlock.phaseProgress).toBeCloseTo(0.25);
    expect(laterBlock.phaseProgress).toBeCloseTo(0.25);
    expect(preview.isLastLapBeforeAutoReverse).toBe(false);
    expect(preview.currentDirection).toBe(1);
    expect(preview.nextDirection).toBe(1);
  });

  it("reports when the next lap will switch into auto reverse", () => {
    const previewBeforeReverse = directionPreviewForSide("right", 4_250, settings);
    const previewAfterReverse = directionPreviewForSide("right", 5_250, settings);
    const previewBeforeForward = directionPreviewForSide("right", 9_250, settings);
    const previewBeforeSecondReverse = directionPreviewForSide("right", 14_250, settings);

    expect(previewBeforeReverse.isLastLapBeforeAutoReverse).toBe(true);
    expect(previewBeforeReverse.nextDirection).toBe(-1);
    expect(previewAfterReverse.isLastLapBeforeAutoReverse).toBe(false);
    expect(previewAfterReverse.currentDirection).toBe(-1);
    expect(previewBeforeForward.isLastLapBeforeAutoReverse).toBe(true);
    expect(previewBeforeForward.nextDirection).toBe(1);
    expect(previewBeforeSecondReverse.isLastLapBeforeAutoReverse).toBe(true);
    expect(previewBeforeSecondReverse.nextDirection).toBe(-1);
  });

  it("applies independent speed multipliers per hand", () => {
    const speedSettings: TraceSettings = {
      ...settings,
      speedMultipliers: { ...settings.speedMultipliers, right: 2 },
    };
    const center = { x: 0, y: 0 };
    const radius = 10;
    const right = getTargetPoint("right", 250, speedSettings, center, radius);
    const expected = pointOnRegularPolygon(4, 0.5, center, radius);

    expect(right.x).toBeCloseTo(expected.x);
    expect(right.y).toBeCloseTo(expected.y);
  });

  it("supports different geometric modes per hand", () => {
    const mixedSettings: TraceSettings = {
      ...settings,
      mode: "polygon",
      pathModes: {
        left: "circle",
        right: "polygon",
      },
    };
    const center = { x: 0, y: 0 };
    const radius = 10;
    const left = getTargetPoint("left", 0, mixedSettings, center, radius);
    const right = getTargetPoint("right", 0, mixedSettings, center, radius);

    expect(left.x).toBeCloseTo(0);
    expect(left.y).toBeCloseTo(10);
    expect(right.x).toBeCloseTo(0);
    expect(right.y).toBeCloseTo(-10);
  });

  it("supports different polygon side counts per hand", () => {
    const sideSettings: TraceSettings = {
      ...settings,
      polygonSidesBySide: {
        left: 5,
        right: 4,
      },
    };
    const center = { x: 0, y: 0 };
    const radius = 10;
    const left = getTargetPoint("left", 0, sideSettings, center, radius);
    const expected = pointOnRegularPolygon(5, 0.2, center, radius);

    expect(left.x).toBeCloseTo(expected.x);
    expect(left.y).toBeCloseTo(expected.y);
  });

  it("interpolates along custom polygon vertices", () => {
    const vertices = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];

    expect(pointOnPolygonPath(vertices, 0.125)).toEqual({ x: 10, y: 0 });
    expect(getTargetPoint("right", 125, settings, { x: 0, y: 0 }, 10, vertices)).toEqual({
      x: 10,
      y: 0,
      lapIndex: 0,
      progress: 0.125,
      phaseProgress: 0.125,
    });
  });

  it("uses custom start offsets for polygon and circle targets", () => {
    const center = { x: 0, y: 0 };
    const radius = 10;
    const polygon = getTargetPoint("right", 0, settings, center, radius, undefined, 0.25);
    const circle = getTargetPoint(
      "right",
      0,
      { ...settings, mode: "circle" },
      center,
      radius,
      undefined,
      0.25,
    );

    expect(polygon.x).toBeCloseTo(10);
    expect(polygon.y).toBeCloseTo(0);
    expect(circle.x).toBeCloseTo(0);
    expect(circle.y).toBeCloseTo(10);
  });
});
