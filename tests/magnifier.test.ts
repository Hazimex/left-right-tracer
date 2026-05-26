import { describe, expect, it } from "vitest";
import { isPointInsideMagnifierSource, pickMagnifierCandidate } from "../src/App";

describe("touch magnifier placement", () => {
  it("places the right-hand lens directly above the touch point", () => {
    const point = { x: 860, y: 420 };
    const center = pickMagnifierCandidate(point, "right", 1_000, 700);

    expect(center).toEqual({ x: 860, y: 302 });
  });

  it("places the left-hand lens directly above the touch point", () => {
    const point = { x: 180, y: 420 };
    const center = pickMagnifierCandidate(point, "left", 1_000, 700);

    expect(center).toEqual({ x: 180, y: 302 });
  });

  it("does not move away from current-point monitor panels", () => {
    const panel = { x: 770, y: 320, width: 130, height: 74 };
    const point = { x: 830, y: 420 };
    const center = pickMagnifierCandidate(point, "right", 1_000, 700, [panel]);

    expect(center).toEqual({ x: 830, y: 302 });
  });

  it("clamps the rectangular lens inside the canvas near the top edge", () => {
    const point = { x: 500, y: 60 };
    const center = pickMagnifierCandidate(point, "right", 1_000, 700);

    expect(center).toEqual({ x: 500, y: 54 });
  });

  it("clamps the rectangular lens inside the canvas near the side edges", () => {
    const leftCenter = pickMagnifierCandidate({ x: 20, y: 420 }, "left", 1_000, 700);
    const rightCenter = pickMagnifierCandidate({ x: 980, y: 420 }, "right", 1_000, 700);

    expect(leftCenter).toEqual({ x: 76, y: 302 });
    expect(rightCenter).toEqual({ x: 924, y: 302 });
  });

  it("shows the lens only when the current target is inside the magnified source area", () => {
    expect(isPointInsideMagnifierSource({ x: 200, y: 220 }, { x: 240, y: 250 })).toBe(true);
    expect(isPointInsideMagnifierSource({ x: 200, y: 220 }, { x: 260, y: 250 })).toBe(false);
    expect(isPointInsideMagnifierSource({ x: 200, y: 220 }, { x: 240, y: 270 })).toBe(false);
  });
});
