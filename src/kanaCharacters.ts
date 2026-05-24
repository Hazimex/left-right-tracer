import type { StrokeGlyph } from "./kanaTrace";

export type KanaCharactersBySide = Record<"left" | "right", string>;

export function kanaCharactersFromStrokeData(glyphs: Record<string, StrokeGlyph>): string[] {
  return Object.keys(glyphs);
}

export function pickDifferentKanaCharacters(
  glyphs: Record<string, StrokeGlyph>,
  random = Math.random,
  previous?: KanaCharactersBySide,
): KanaCharactersBySide {
  const characters = kanaCharactersFromStrokeData(glyphs);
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
