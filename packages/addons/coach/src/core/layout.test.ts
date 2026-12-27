import { describe, expect, it } from "vitest";
import {
  coachGestureBounds,
  unionRect,
  along,
  placeCoachCard,
  spotCut,
  cardLines,
  dimTakesPointer,
  coachGesturePose,
  inside,
  placeCard,
  safeRect,
  type CoachRect,
} from "./layout.js";
describe("pointer", () => {
  const spot: CoachRect = { x: 100, y: 100, width: 60, height: 60 };
  it("the dim never takes the pointer inside the spotlight", () => {
    expect(dimTakesPointer(true, spot, 130, 130)).toBe(false);
    expect(dimTakesPointer(true, spot, 10, 10)).toBe(true);
    expect(dimTakesPointer(false, spot, 10, 10)).toBe(false);
    expect(dimTakesPointer(true, null, 10, 10)).toBe(true);
  });
});

describe("card placement", () => {
  const spot: CoachRect = { x: 150, y: 700, width: 90, height: 90 };
  for (const [name, width, height] of [
    ["portrait", 390, 844],
    ["landscape", 844, 390],
  ] as const) {
    it(`stays on screen in ${name} for any spot`, () => {
      const safe = safeRect(
        { width, height },
        { top: 47, right: 0, bottom: 34, left: 0 },
      );
      for (const s of [
        null,
        spot,
        { x: 0, y: 0, width: 50, height: 50 },
        { x: width - 50, y: height - 50, width: 50, height: 50 },
        { x: 20, y: height / 2 - 150, width: width - 40, height: 300 },
      ]) {
        const p = placeCard(s, { width: 360, height: 120 }, safe);
        expect(p.rect.x).toBeGreaterThanOrEqual(safe.x);
        expect(p.rect.y).toBeGreaterThanOrEqual(safe.y);
        expect(p.rect.x + p.rect.width).toBeLessThanOrEqual(
          safe.x + safe.width + 0.001,
        );
        expect(p.rect.y + p.rect.height).toBeLessThanOrEqual(
          safe.y + safe.height + 0.001,
        );
        if (s && p.side !== "over") {
          const r = p.rect;
          const overlap =
            r.x < s.x + s.width &&
            r.x + r.width > s.x &&
            r.y < s.y + s.height &&
            r.y + r.height > s.y;
          expect(overlap).toBe(false);
        }
      }
    });
  }
  it("goes above a control at the bottom", () => {
    const safe = safeRect({ width: 390, height: 844 });
    expect(placeCard(spot, { width: 300, height: 100 }, safe).side).toBe(
      "above",
    );
  });
});

describe("gesture", () => {
  it("a drag runs from start to end along its path", () => {
    const g = {
      kind: "drag",
      from: { x: 0, y: 0 },
      via: [{ x: 100, y: 0 }],
      to: { x: 100, y: 100 },
    } as const;
    expect(coachGesturePose(g, 0).at).toEqual({ x: 0, y: 0 });
    const end = coachGesturePose(g, 2.0 * 0.8).at;
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(100);
    expect(
      along(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
        ],
        0.5,
      ),
    ).toEqual({ x: 100, y: 0 });
  });
  it("reduced motion is static", () => {
    const g = {
      kind: "swipe",
      from: { x: 5, y: 5 },
      to: { x: 50, y: 5 },
    } as const;
    expect(coachGesturePose(g, 0.3, true)).toEqual(
      coachGesturePose(g, 9.1, true),
    );
  });
  it("loops", () => {
    const g = { kind: "tap", from: { x: 1, y: 1 } } as const;
    expect(coachGesturePose(g, 0.3).press).toBeCloseTo(
      coachGesturePose(g, 0.3 + 1.2).press,
    );
  });
});

describe("card lines", () => {
  it("shows keyboard and touch extras only for their input", () => {
    const t = { text: "Jump", keyboard: "Press Space", touch: "Tap the arrow" };
    expect(cardLines(t, "mouse")).toEqual(["Jump"]);
    expect(cardLines(t, "keyboard")).toEqual(["Jump", "Press Space"]);
    expect(cardLines(t, "touch")).toEqual(["Jump", "Tap the arrow"]);
    expect(inside({ x: 0, y: 0, width: 1, height: 1 }, 1, 1)).toBe(false);
  });
});

describe("the card keeps clear of the ghost hand", () => {
  it("bounds a gesture's path widened by the hand reaching up from below", () => {
    const b = coachGestureBounds({
      kind: "drag",
      from: { x: 100, y: 500 },
      to: { x: 100, y: 620 },
    });
    if (!b) throw new Error("Missing gesture bounds");
    expect(b.y).toBeLessThan(500);
    expect(b.y + b.height).toBeGreaterThanOrEqual(620 + 90);
    const spot = { x: 70, y: 480, width: 60, height: 160 };
    const avoid = unionRect(spot, b);
    const card = placeCard(
      avoid,
      { width: 300, height: 80 },
      { x: 0, y: 0, width: 390, height: 844 },
    ).rect;
    const overlaps =
      card.x < b.x + b.width &&
      b.x < card.x + card.width &&
      card.y < b.y + b.height &&
      b.y < card.y + card.height;
    expect(overlaps).toBe(false);
    expect(coachGestureBounds(null)).toBeNull();
  });
});

const hit = (a: CoachRect, b: CoachRect): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
const safe: CoachRect = { x: 12, y: 12, width: 366, height: 820 }; // a 390 x 844 phone
const card = { width: 360, height: 90 };

describe("placeCoachCard", () => {
  it("with nothing to avoid it is placeCard, exactly", () => {
    const spot = { x: 100, y: 300, width: 80, height: 60 };
    expect(placeCoachCard(spot, card, safe, [])).toEqual(
      placeCard(spot, card, safe),
    );
    expect(
      placeCoachCard(spot, card, safe, [
        null,
        undefined,
        { x: 0, y: 0, width: 0, height: 0 },
      ]),
    ).toEqual(placeCard(spot, card, safe));
    expect(placeCoachCard(null, card, safe, [])).toEqual(
      placeCard(null, card, safe),
    );
  });
  it("keeps placeCard's answer when it is already clear", () => {
    const spot = { x: 100, y: 300, width: 80, height: 60 };
    const far = { x: 20, y: 700, width: 100, height: 40 };
    expect(placeCoachCard(spot, card, safe, [far])).toEqual(
      placeCard(spot, card, safe),
    );
  });
  it("moves off a box that sits where the card would go, staying beside the spotlight", () => {
    const spot = { x: 100, y: 300, width: 80, height: 60 };
    const plate = { x: 40, y: 370, width: 300, height: 70 }; // right under the spot
    const p = placeCoachCard(spot, card, safe, [plate]);
    expect(hit(p.rect, plate)).toBe(false);
    expect(hit(p.rect, spot)).toBe(false);
    expect(p.side).toBe("above");
  });
  it("clears several boxes at once: the unit plate, the walker and the cab", () => {
    const spot = { x: 150, y: 400, width: 90, height: 60 };
    const boxes = [
      { x: 20, y: 470, width: 350, height: 80 }, // plate below
      { x: 20, y: 290, width: 350, height: 90 }, // walker above
      { x: 0, y: 12, width: 390, height: 80 }, // cab strip at the top
    ];
    const p = placeCoachCard(spot, card, safe, boxes);
    for (const b of [...boxes, spot]) expect(hit(p.rect, b)).toBe(false);
    for (const k of ["x", "y"] as const)
      expect(p.rect[k]).toBeGreaterThanOrEqual(safe[k]);
    expect(p.rect.y + p.rect.height).toBeLessThanOrEqual(safe.y + safe.height);
  });
  it("covers as little as it can when nothing is clear, and never the anchor first", () => {
    const spot = { x: 150, y: 400, width: 90, height: 60 };
    const wall = { x: 0, y: 0, width: 390, height: 380 };
    const floor = { x: 0, y: 480, width: 390, height: 364 };
    const p = placeCoachCard(spot, card, safe, [wall, floor]);
    expect(hit(p.rect, spot)).toBe(false);
    expect(p.rect.y).toBeGreaterThanOrEqual(safe.y);
  });
});

const view = { width: 400, height: 300 };

describe("spotCut: the spotlight cut stays inside the view", () => {
  it("leaves a spot inside the view exactly as it was (the same object)", () => {
    for (const spot of [
      { x: 50, y: 40, width: 100, height: 60 },
      { x: 1, y: 1, width: 398, height: 298 },
      { x: 10.5, y: 20.25, width: 0.5, height: 0.5 },
    ] satisfies CoachRect[]) {
      expect(spotCut(spot, view)).toBe(spot);
    }
  });

  it("clamps a spot that touches or crosses an edge to 1 px inside", () => {
    // The throw lesson's whole right half, padded past the screen.
    expect(spotCut({ x: 192, y: -8, width: 216, height: 316 }, view)).toEqual({
      x: 192,
      y: 1,
      width: 207,
      height: 298,
    });
    expect(spotCut({ x: 0, y: 100, width: 50, height: 50 }, view)).toEqual({
      x: 1,
      y: 100,
      width: 49,
      height: 50,
    });
    expect(spotCut({ x: -20, y: -20, width: 500, height: 400 }, view)).toEqual({
      x: 1,
      y: 1,
      width: 398,
      height: 298,
    });
  });

  it("cuts nothing for a spot outside the view, or none at all", () => {
    expect(spotCut({ x: 500, y: 40, width: 50, height: 50 }, view)).toBeNull();
    expect(spotCut({ x: -60, y: 40, width: 50, height: 50 }, view)).toBeNull();
    expect(
      spotCut({ x: 50, y: 299.5, width: 50, height: 50 }, view),
    ).toBeNull();
    expect(spotCut({ x: 50, y: 40, width: 0, height: 50 }, view)).toBeNull();
    expect(spotCut(null, view)).toBeNull();
  });

  it("takes another inset", () => {
    expect(spotCut({ x: 0, y: 0, width: 100, height: 100 }, view, 6)).toEqual({
      x: 6,
      y: 6,
      width: 94,
      height: 94,
    });
  });
});
