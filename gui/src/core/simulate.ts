/** Follows the blade through a finished job, by distance instead of real time. */
import type { Point, Segment } from "./hpgl";

export interface Moment {
  position: Point;
  penDown: boolean;
  /** How many segments are finished. */
  finished: number;
  /** The part of the current segment that is already done. */
  partial: Segment | null;
}

export interface Simulation {
  /** Total way of the blade in machine units, lifted moves included. */
  distance: number;
  /** `progress` runs from 0 to 1. */
  at(progress: number): Moment;
}

const length = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export function simulate(segments: Segment[]): Simulation {
  /** Distance covered when each segment ends. */
  const ends: number[] = [];
  let distance = 0;
  for (const { points } of segments) {
    for (let i = 1; i < points.length; i++) distance += length(points[i - 1]!, points[i]!);
    ends.push(distance);
  }

  function at(progress: number): Moment {
    const target = Math.min(Math.max(progress, 0), 1) * distance;
    const finished = progress >= 1 ? segments.length : ends.findIndex((end) => end > target);
    const segment = segments[finished];
    if (!segment) {
      const last = segments.at(-1);
      return {
        position: last?.points.at(-1) ?? { x: 0, y: 0 },
        penDown: false,
        finished: segments.length,
        partial: null,
      };
    }

    let left = target - (ends[finished - 1] ?? 0);
    const done: Point[] = [segment.points[0]!];
    for (let i = 1; i < segment.points.length; i++) {
      const from = segment.points[i - 1]!;
      const to = segment.points[i]!;
      const step = length(from, to);
      if (step > left) {
        const share = left / step;
        done.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
        break;
      }
      done.push(to);
      left -= step;
    }
    return {
      position: done.at(-1)!,
      penDown: segment.penDown,
      finished,
      partial: { penDown: segment.penDown, points: done },
    };
  }

  return { distance, at };
}
