import { describe, expect, it } from "vitest";
import { parseHpgl } from "./hpgl";
import { simulate } from "./simulate";

describe("simulation", () => {
  // 100 up, 100 down, 100 up, 100 down.
  const segments = parseHpgl("PU0,100;PD100,100;PU100,0;PD50,0,0,0;PU;");
  const simulation = simulate(segments);

  it("counts lifted moves as well", () => {
    expect(simulation.distance).toBe(400);
  });

  it("starts at the origin with nothing cut", () => {
    expect(simulation.at(0)).toMatchObject({ position: { x: 0, y: 0 }, finished: 0, penDown: false });
  });

  it("stops within a cut", () => {
    const moment = simulation.at(0.375);
    expect(moment).toMatchObject({ position: { x: 50, y: 100 }, finished: 1, penDown: true });
    expect(moment.partial?.points).toEqual([{ x: 0, y: 100 }, { x: 50, y: 100 }]);
  });

  it("keeps the corners a cut has already passed", () => {
    expect(simulation.at(0.9375).partial?.points).toEqual([
      { x: 100, y: 0 }, { x: 50, y: 0 }, { x: 25, y: 0 },
    ]);
  });

  it("ends with everything cut", () => {
    expect(simulation.at(1)).toEqual({
      position: { x: 0, y: 0 }, penDown: false, finished: 4, partial: null,
    });
  });

  it.each([[-1, 0], [2, 4]])("limits a progress of %d", (progress, finished) => {
    expect(simulation.at(progress).finished).toBe(finished);
  });

  it("copes with an empty job", () => {
    expect(simulate([]).at(0.5)).toMatchObject({ position: { x: 0, y: 0 }, finished: 0 });
  });
});
