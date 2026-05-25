import { describe, expect, it } from "vitest";
import { circleIntersectsRect, pickMagnifierCandidate } from "../src/App";

describe("touch magnifier placement", () => {
  it("keeps the lens close when the right hand moves to the right side of its path", () => {
    const point = { x: 860, y: 420 };
    const center = pickMagnifierCandidate(point, "right", 1_000, 700);

    expect(Math.hypot(center.x - point.x, center.y - point.y)).toBeLessThanOrEqual(96);
  });

  it("avoids current-point monitor panels when another candidate is available", () => {
    const panel = { x: 770, y: 300, width: 130, height: 74 };
    const point = { x: 830, y: 420 };
    const center = pickMagnifierCandidate(point, "right", 1_000, 700, [panel]);

    expect(circleIntersectsRect(center, 58, panel, 8)).toBe(false);
  });
});
