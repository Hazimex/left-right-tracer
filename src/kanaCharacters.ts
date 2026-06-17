import type { StrokeGlyph } from "./kanaTrace";
import type { TraceMode } from "./tracing";

export type StrokeCharactersBySide = Record<"left" | "right", string>;
export type KanaCharactersBySide = StrokeCharactersBySide;

export const EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS = new Set([
  "が",
  "ぎ",
  "ぐ",
  "ご",
  "じ",
  "ず",
  "ぜ",
  "ぞ",
  "だ",
  "ど",
  "ば",
  "び",
  "ぴ",
  "ぶ",
  "ぼ",
  "ぽ",
]);

export function strokeCharactersFromData(glyphs: Record<string, StrokeGlyph>): string[] {
  return Object.keys(glyphs);
}

export const kanaCharactersFromStrokeData = strokeCharactersFromData;

export function kanaPracticeStrokeData(glyphs: Record<string, StrokeGlyph>): Record<string, StrokeGlyph> {
  return Object.fromEntries(
    Object.entries(glyphs).filter(([character]) => !EXCLUDED_HIRAGANA_PRACTICE_CHARACTERS.has(character)),
  );
}

export function characterPracticeStrokeData(
  kanaGlyphs: Record<string, StrokeGlyph>,
  kanjiGlyphs: Record<string, StrokeGlyph>,
): Record<string, StrokeGlyph> {
  return {
    ...kanaPracticeStrokeData(kanaGlyphs),
    ...kanjiGlyphs,
  };
}

export function shouldRequireFreshTouchForPracticeCharacter(
  mode: TraceMode,
  character: string,
  kanjiGlyphs: Record<string, StrokeGlyph>,
) {
  return (
    mode === "kanji-grade1-2" ||
    (mode === "characters" && Object.prototype.hasOwnProperty.call(kanjiGlyphs, character))
  );
}

export function pickDifferentKanaCharacters(
  glyphs: Record<string, StrokeGlyph>,
  random = Math.random,
  previous?: StrokeCharactersBySide,
): StrokeCharactersBySide {
  const characters = strokeCharactersFromData(glyphs);
  const first = characters[0] ?? "";
  const second = characters[1] ?? first;
  const left = characters[Math.floor(random() * characters.length)] ?? first;
  let right = characters[Math.floor(random() * characters.length)] ?? second;

  if (right === left) {
    const nextIndex = (characters.indexOf(left) + 1) % Math.max(1, characters.length);
    right = characters[nextIndex] ?? first;
  }

  if (previous && previous.left === left && previous.right === right) {
    for (let offset = 1; offset < characters.length; offset += 1) {
      const candidate = characters[(characters.indexOf(right) + offset) % characters.length] ?? first;
      if (candidate !== left && candidate !== previous.right) {
        return { left, right: candidate };
      }
    }

    const fallbackLeft = characters.find((character) => character !== left) ?? left;
    const fallbackRight = characters.find((character) => character !== fallbackLeft) ?? fallbackLeft;

    return { left: fallbackLeft, right: fallbackRight };
  }

  return { left, right };
}

export function pickNextKanaCharacter(
  glyphs: Record<string, StrokeGlyph>,
  current: StrokeCharactersBySide,
  side: keyof StrokeCharactersBySide,
  random = Math.random,
): string {
  const characters = strokeCharactersFromData(glyphs);
  const otherSide = side === "left" ? "right" : "left";
  const candidates = characters.filter(
    (character) => character !== current[side] && character !== current[otherSide],
  );
  const pool = candidates.length > 0 ? candidates : characters.filter((character) => character !== current[otherSide]);

  return pool[Math.floor(random() * pool.length)] ?? current[side];
}
