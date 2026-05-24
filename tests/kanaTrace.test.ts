import { describe, expect, it } from "vitest";
import { KANA_STROKE_DATA } from "../src/kanaStrokeData";
import {
  buildStrokeTrace,
  closestProgressOnStrokeTrace,
  filterVisibleMedianStrokes,
  pointOnStrokeTrace,
  type StrokeTrace,
} from "../src/kanaTrace";
import { pickDifferentKanaCharacters } from "../src/kanaCharacters";

describe("kana tracing", () => {
  it("filters duplicate medians that start outside the visible coordinate area", () => {
    const strokes = [
      [
        { x: -170, y: 458 },
        { x: 200, y: 64 },
      ],
      [
        { x: 174, y: 642 },
        { x: 251, y: 592 },
      ],
    ];

    expect(filterVisibleMedianStrokes(strokes)).toEqual([strokes[1]]);
  });

  it("lays out a hiragana character inside the requested side bounds", () => {
    const bounds = { x: 20, y: 40, width: 420, height: 180 };
    const trace = buildStrokeTrace("あ", KANA_STROKE_DATA, bounds);

    expect(trace.segments.length).toBeGreaterThan(0);
    expect(trace.word).toHaveLength(1);
    for (const segment of trace.segments) {
      for (const point of segment.points) {
        expect(point.x).toBeGreaterThanOrEqual(bounds.x);
        expect(point.x).toBeLessThanOrEqual(bounds.x + bounds.width);
        expect(point.y).toBeGreaterThanOrEqual(bounds.y);
        expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.height);
      }
    }
  });

  it("holds at the next stroke start instead of connecting separate strokes", () => {
    const trace: StrokeTrace = {
      word: "てすと",
      holdLength: 10,
      totalLength: 220,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      segments: [
        {
          character: "て",
          characterIndex: 0,
          strokeIndex: 0,
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
          length: 100,
        },
        {
          character: "す",
          characterIndex: 1,
          strokeIndex: 0,
          points: [
            { x: 0, y: 80 },
            { x: 100, y: 80 },
          ],
          length: 100,
        },
      ],
    };

    const target = pointOnStrokeTrace(trace, 112 / 220);

    expect(target.x).toBe(0);
    expect(target.y).toBe(80);
    expect(target.isHolding).toBe(true);
  });

  it("picks different random characters for left and right", () => {
    const pair = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0);
    const knownCharacters = Object.keys(KANA_STROKE_DATA);

    expect(pair.left).not.toBe(pair.right);
    expect(knownCharacters).toContain(pair.left);
    expect(knownCharacters).toContain(pair.right);
  });

  it("avoids returning the same character pair when refreshing", () => {
    const previous = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0);
    const next = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0, previous);

    expect(next).not.toEqual(previous);
    expect(next.left).not.toBe(next.right);
  });

  it("projects a user point onto the matching stroke progress", () => {
    const trace: StrokeTrace = {
      word: "てすと",
      holdLength: 10,
      totalLength: 220,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      segments: [
        {
          character: "て",
          characterIndex: 0,
          strokeIndex: 0,
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
          length: 100,
        },
        {
          character: "す",
          characterIndex: 1,
          strokeIndex: 0,
          points: [
            { x: 0, y: 80 },
            { x: 100, y: 80 },
          ],
          length: 100,
        },
      ],
    };

    const projection = closestProgressOnStrokeTrace(trace, { x: 50, y: 3 });

    expect(projection.distance).toBeCloseTo(3);
    expect(projection.progress).toBeCloseTo(60 / 220);
    expect(projection.character).toBe("て");
  });
});
