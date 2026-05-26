import { describe, expect, it } from "vitest";
import {
  digitTemplateStrokes,
  recognizeAllowedCharacter,
  recognizeDigit,
  recognizeDigitSequence,
  transformDigitStrokes,
} from "../src/digitRecognition";
import { recognizeMemoryDigitSequenceFallback } from "../src/onnxDigitRecognition";
import type { Point } from "../src/tracing";

function transformStrokes(strokes: Point[][], x: number, y: number, width: number, height: number): Point[][] {
  return strokes.map((stroke) =>
    stroke.map((point) => ({
      x: x + point.x * width,
      y: y + point.y * height,
    })),
  );
}

function rotateStrokes(strokes: Point[][], degrees: number): Point[][] {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const center = { x: 0.5, y: 0.5 };

  return strokes.map((stroke) =>
    stroke.map((point) => {
      const dx = point.x - center.x;
      const dy = point.y - center.y;

      return {
        x: center.x + dx * cos - dy * sin,
        y: center.y + dx * sin + dy * cos,
      };
    }),
  );
}

describe("digit recognition", () => {
  it("recognizes each digit template", () => {
    for (const digit of "0123456789") {
      expect(recognizeDigit(digitTemplateStrokes(digit)).recognized).toBe(digit);
    }
  });

  it("recognizes translated and scaled digit templates", () => {
    const strokes = transformDigitStrokes("8", 120, 240, 90, 150);

    expect(recognizeDigit(strokes).recognized).toBe("8");
  });

  it("recognizes selected uppercase letter templates", () => {
    for (const letter of "ABCDXYZ") {
      expect(recognizeAllowedCharacter(digitTemplateStrokes(letter), "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")).recognized).toBe(
        letter,
      );
    }
  });

  it("returns unknown for too few points", () => {
    expect(recognizeDigit([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]).recognized).toBe("?");
  });

  it("accepts every digit prompt template as the shown character", () => {
    for (const digit of "0123456789") {
      expect(recognizeMemoryDigitSequenceFallback(digit, digitTemplateStrokes(digit)).recognized).toBe(digit);
    }
  });

  it("accepts translated, scaled, and slightly rotated memory input", () => {
    const strokes = transformStrokes(rotateStrokes(digitTemplateStrokes("8"), -7), 120, 240, 90, 150);

    expect(recognizeMemoryDigitSequenceFallback("8", strokes).recognized).toBe("8");
  });

  it("recognizes two digit sequences from left to right", () => {
    const strokes = [
      ...transformDigitStrokes("1", 10, 10, 45, 100),
      ...transformDigitStrokes("2", 85, 10, 70, 100),
    ];

    expect(recognizeDigitSequence(strokes).recognized).toBe("12");
    expect(recognizeMemoryDigitSequenceFallback("12", strokes).recognized).toBe("12");
  });

  it("accepts large, small, and shifted two digit input", () => {
    const large = [
      ...transformDigitStrokes("9", 5, 20, 120, 190),
      ...transformDigitStrokes("0", 165, 80, 62, 84),
    ];
    const compact = [
      ...transformDigitStrokes("5", 20, 20, 42, 65),
      ...transformDigitStrokes("8", 74, 18, 45, 68),
    ];

    expect(recognizeMemoryDigitSequenceFallback("90", large).recognized).toBe("90");
    expect(recognizeMemoryDigitSequenceFallback("58", compact).recognized).toBe("58");
  });

  it("still rejects two-point input for digit memory prompts", () => {
    expect(recognizeMemoryDigitSequenceFallback("1", [[{ x: 0, y: 0 }, { x: 0, y: 12 }]]).recognized).toBe("?");
  });
});
