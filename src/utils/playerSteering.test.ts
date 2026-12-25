import { describe, expect, it } from "vitest";
import { samplePlayerRoad, stepPlayerSteering } from "./playerSteering";

const points = Array.from({ length: 40 }, (_, i) => ({ x: i > 10 ? (i - 10) * 35 : 0, z: i * 200 }));
const scale = 1333 * 1.05;

describe("manual curve steering", () => {
  it("keeps heading and travels straight without input while the road bends away", () => {
    let state = { position: 1800, lateral: 0, heading: 0 };
    for (let i = 0; i < 100; i++) {
      state = stepPlayerSteering(points, state.position, state.lateral, state.heading, 20, 0, 0.02, 200, scale);
    }
    const road = samplePlayerRoad(points, state.position, 200);
    expect(state.heading).toBe(0);
    expect(road.x + road.rightX * state.lateral * scale).toBeCloseTo(0, 8);
    expect(Math.abs(state.lateral)).toBeGreaterThan(0.2);
  });
  it("turns only from manual input and keeps that heading when input is released", () => {
    const left = stepPlayerSteering(points, 1000, 0, 0, 20, 1, 0.1, 200, scale);
    const right = stepPlayerSteering(points, 1000, 0, 0, 20, -1, 0.1, 200, scale);
    expect(left.heading).toBeCloseTo(0.1);
    expect(right.heading).toBeCloseTo(-0.1);
    expect(left.lateral).toBeLessThan(0);
    expect(right.lateral).toBeGreaterThan(0);
    const released = stepPlayerSteering(points, left.position, left.lateral, left.heading, 20, 0, 0.1, 200, scale);
    expect(released.heading).toBe(left.heading);
  });
});