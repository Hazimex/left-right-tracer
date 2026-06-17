import { describe, expect, it } from "vitest";
import { KANJI_GRADE_1_AND_2_STROKE_DATA } from "../src/kanjiGrade1And2StrokeData";
import { KANA_STROKE_DATA } from "../src/kanaStrokeData";
import {
  buildStrokeTrace,
  closestProgressOnStrokeTrace,
  filterCanonicalMedianStrokes,
  filterVisibleMedianStrokes,
  pointOnStrokeTrace,
  requiresFreshTouchForAdjacentStroke,
  requiresFreshTouchForStrokeTransition,
  strokeStepRanges,
  type StrokeTrace,
} from "../src/kanaTrace";
import {
  EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS,
  characterPracticeStrokeData,
  kanaPracticeStrokeData,
  pickDifferentKanaCharacters,
  pickNextKanaCharacter,
  shouldRequireFreshTouchForPracticeCharacter,
} from "../src/kanaCharacters";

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

  it("removes alternate kana stroke variants that would add extra stroke-order steps", () => {
    expect(filterCanonicalMedianStrokes("す", KANA_STROKE_DATA["す"].strokes)).toHaveLength(2);
    expect(filterCanonicalMedianStrokes("ず", KANA_STROKE_DATA["ず"].strokes)).toHaveLength(4);
    expect(filterCanonicalMedianStrokes("の", KANA_STROKE_DATA["の"].strokes)).toHaveLength(1);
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

  it("includes generated KanjiVG stroke data for grade 1 and 2 kanji", () => {
    expect(Object.keys(KANJI_GRADE_1_AND_2_STROKE_DATA)).toHaveLength(240);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["一"].strokes).toHaveLength(1);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["川"].strokes).toHaveLength(3);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["森"].strokes.length).toBeGreaterThan(0);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["読"].strokes.length).toBeGreaterThan(0);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["一"].source).toBe("KanjiVG CC BY-SA 3.0");
  });

  it("keeps KanjiVG strokes that slightly overshoot the source box", () => {
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA["室"].strokes).toHaveLength(9);
    expect(filterCanonicalMedianStrokes("室", KANJI_GRADE_1_AND_2_STROKE_DATA["室"].strokes)).toHaveLength(9);
  });

  it("lays out generated kanji stroke data through the shared trace builder", () => {
    const bounds = { x: 20, y: 40, width: 420, height: 180 };
    const trace = buildStrokeTrace("一", KANJI_GRADE_1_AND_2_STROKE_DATA, bounds);

    expect(trace.segments.length).toBeGreaterThan(0);
    expect(trace.word).toBe("一");
    for (const segment of trace.segments) {
      expect(segment.length).toBeGreaterThan(0);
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

  it("targets the next stroke when progress is advanced to the next stroke start", () => {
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

    const ranges = strokeStepRanges(trace);
    const target = pointOnStrokeTrace(trace, ranges[1].strokeStartProgress);

    expect(target.character).toBe("す");
    expect(target.strokeIndex).toBe(0);
    expect(target.isHolding).toBe(true);
  });

  it("picks different random characters for left and right", () => {
    const pair = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0);
    const knownCharacters = Object.keys(KANA_STROKE_DATA);

    expect(pair.left).not.toBe(pair.right);
    expect(knownCharacters).toContain(pair.left);
    expect(knownCharacters).toContain(pair.right);
  });

  it("excludes voiced and semi-voiced kana from hiragana practice candidates", () => {
    const practiceData = kanaPracticeStrokeData(KANA_STROKE_DATA);
    const practiceCharacters = Object.keys(practiceData);

    expect(practiceCharacters).toContain("あ");
    expect(practiceCharacters).toContain("は");
    expect(practiceCharacters).toContain("ほ");
    for (const character of EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS) {
      expect(practiceCharacters).not.toContain(character);
    }
  });

  it("does not pick voiced or semi-voiced kana from the filtered practice data", () => {
    const practiceData = kanaPracticeStrokeData(KANA_STROKE_DATA);
    const excluded = EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS;

    for (let step = 0; step <= 20; step += 1) {
      const pair = pickDifferentKanaCharacters(practiceData, () => step / 21);
      expect(excluded.has(pair.left)).toBe(false);
      expect(excluded.has(pair.right)).toBe(false);
    }
  });

  it("combines plain hiragana and grade 1-2 kanji into the character practice candidates", () => {
    const kanaPracticeData = kanaPracticeStrokeData(KANA_STROKE_DATA);
    const practiceData = characterPracticeStrokeData(KANA_STROKE_DATA, KANJI_GRADE_1_AND_2_STROKE_DATA);
    const practiceCharacters = Object.keys(practiceData);

    expect(practiceCharacters).toContain("あ");
    expect(practiceCharacters).toContain("は");
    expect(practiceCharacters).toContain("一");
    expect(practiceCharacters).toContain("読");
    expect(practiceCharacters).toHaveLength(
      Object.keys(kanaPracticeData).length + Object.keys(KANJI_GRADE_1_AND_2_STROKE_DATA).length,
    );
    for (const character of EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS) {
      expect(practiceCharacters).not.toContain(character);
    }
  });

  it("picks random left and right characters from the combined character practice data", () => {
    const practiceData = characterPracticeStrokeData(KANA_STROKE_DATA, KANJI_GRADE_1_AND_2_STROKE_DATA);
    const characters = Object.keys(practiceData);
    const kanaPracticeCount = Object.keys(kanaPracticeStrokeData(KANA_STROKE_DATA)).length;
    const values = [0, (kanaPracticeCount + 1) / characters.length];
    let index = 0;
    const pair = pickDifferentKanaCharacters(practiceData, () => values[index++ % values.length]!);

    expect(pair.left).not.toBe(pair.right);
    expect(kanaPracticeStrokeData(KANA_STROKE_DATA)).toHaveProperty(pair.left);
    expect(KANJI_GRADE_1_AND_2_STROKE_DATA).toHaveProperty(pair.right);
  });

  it("requires a fresh touch for kanji inside the unified character mode but keeps hiragana lenient", () => {
    expect(shouldRequireFreshTouchForPracticeCharacter("characters", "大", KANJI_GRADE_1_AND_2_STROKE_DATA)).toBe(true);
    expect(shouldRequireFreshTouchForPracticeCharacter("characters", "あ", KANJI_GRADE_1_AND_2_STROKE_DATA)).toBe(false);
    expect(shouldRequireFreshTouchForPracticeCharacter("kanji-grade1-2", "あ", KANJI_GRADE_1_AND_2_STROKE_DATA)).toBe(
      true,
    );
    expect(shouldRequireFreshTouchForPracticeCharacter("kana", "大", KANJI_GRADE_1_AND_2_STROKE_DATA)).toBe(false);
  });

  it("avoids returning the same character pair when refreshing", () => {
    const previous = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0);
    const next = pickDifferentKanaCharacters(KANA_STROKE_DATA, () => 0, previous);

    expect(next).not.toEqual(previous);
    expect(next.left).not.toBe(next.right);
  });

  it("picks a new character for only the completed side", () => {
    const current = { left: "あ", right: "い" };
    const nextLeft = pickNextKanaCharacter(KANA_STROKE_DATA, current, "left", () => 0);

    expect(nextLeft).not.toBe(current.left);
    expect(nextLeft).not.toBe(current.right);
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

  it("can constrain projection to the active stroke order step", () => {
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

    const unconstrained = closestProgressOnStrokeTrace(trace, { x: 0, y: 80 });
    const constrained = closestProgressOnStrokeTrace(trace, { x: 0, y: 80 }, { characterIndex: 0, strokeIndex: 0 });

    expect(unconstrained.character).toBe("す");
    expect(constrained.character).toBe("て");
    expect(constrained.progress).toBeLessThan(strokeStepRanges(trace)[1].holdStartProgress);
  });

  it("limits projection to a local progress window", () => {
    const trace: StrokeTrace = {
      word: "て",
      holdLength: 10,
      totalLength: 110,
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
      ],
    };

    const projection = closestProgressOnStrokeTrace(trace, { x: 90, y: 0 }, { maxProgress: 20 / 110 });

    expect(projection.progress).toBeCloseTo(20 / 110);
    expect(projection.point.x).toBeCloseTo(10);
  });

  it("requires a fresh touch for adjacent long strokes that are close and parallel", () => {
    const trace: StrokeTrace = {
      word: "耳",
      holdLength: 10,
      totalLength: 220,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      segments: [
        {
          character: "耳",
          characterIndex: 0,
          strokeIndex: 0,
          points: [
            { x: 20, y: 60 },
            { x: 180, y: 60 },
          ],
          length: 160,
        },
        {
          character: "耳",
          characterIndex: 0,
          strokeIndex: 1,
          points: [
            { x: 20, y: 40 },
            { x: 180, y: 40 },
          ],
          length: 160,
        },
      ],
    };

    const ranges = strokeStepRanges(trace);

    expect(requiresFreshTouchForAdjacentStroke(trace, ranges[0], ranges[1])).toBe(true);
  });

  it("does not require a fresh touch for separated long strokes", () => {
    const trace: StrokeTrace = {
      word: "大",
      holdLength: 10,
      totalLength: 220,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      segments: [
        {
          character: "大",
          characterIndex: 0,
          strokeIndex: 0,
          points: [
            { x: 20, y: 80 },
            { x: 180, y: 80 },
          ],
          length: 160,
        },
        {
          character: "大",
          characterIndex: 0,
          strokeIndex: 1,
          points: [
            { x: 30, y: 20 },
            { x: 170, y: 20 },
          ],
          length: 140,
        },
      ],
    };

    const ranges = strokeStepRanges(trace);

    expect(requiresFreshTouchForAdjacentStroke(trace, ranges[0], ranges[1])).toBe(false);
  });

  it("can require a fresh touch for every kanji stroke transition", () => {
    const trace: StrokeTrace = {
      word: "大",
      holdLength: 10,
      totalLength: 220,
      bounds: { x: 0, y: 0, width: 200, height: 100 },
      segments: [
        {
          character: "大",
          characterIndex: 0,
          strokeIndex: 0,
          points: [
            { x: 20, y: 80 },
            { x: 180, y: 80 },
          ],
          length: 160,
        },
        {
          character: "大",
          characterIndex: 0,
          strokeIndex: 1,
          points: [
            { x: 30, y: 20 },
            { x: 170, y: 20 },
          ],
          length: 140,
        },
      ],
    };
    const ranges = strokeStepRanges(trace);

    expect(requiresFreshTouchForStrokeTransition(trace, ranges[0], ranges[1], false)).toBe(false);
    expect(requiresFreshTouchForStrokeTransition(trace, ranges[0], ranges[1], true)).toBe(true);
  });
});
