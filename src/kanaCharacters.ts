import type { StrokeGlyph } from "./kanaTrace";

export type StrokeCharactersBySide = Record<"left" | "right", string>;
export type KanaCharactersBySide = StrokeCharactersBySide;

export function strokeCharactersFromData(glyphs: Record<string, StrokeGlyph>): string[] {
  return Object.keys(glyphs);
}

export const kanaCharactersFromStrokeData = strokeCharactersFromData;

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
