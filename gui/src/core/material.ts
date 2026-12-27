/**
 * Places machine coordinates on the material as the operator sees it.
 *
 * The machine's Y grows to the left from an origin on the right, and X is the
 * feed, running away from the viewer. On screen both therefore count down. This
 * is the same view lib/hpgl_preview.py renders.
 */
import type { Point } from "./hpgl";

/** Millimetres, x to the right and y down. The origin is the bottom right corner. */
export function toMaterial(point: Point, unitsPerMm: number): Point {
  // Subtracting from 0 instead of negating avoids -0.
  return { x: 0 - point.y / unitsPerMm, y: 0 - point.x / unitsPerMm };
}

export interface Material {
  widthMm: number;
  /** null for a roll, which has no end. */
  lengthMm: number | null;
}

export const TURNS = [0, 90, 180, 270] as const;
/** Clockwise, as the operator sees it. 0 is upright, like in the design tool. */
export type Turn = (typeof TURNS)[number];

/** What `./plot -r` calls upright on the material. */
const UPRIGHT = 270;

/** Translates a turn into the value for `./plot -r`, which counts in machine axes. */
export function plotRotation(turn: Turn, mirror: boolean): number {
  // Mirroring happens after the rotation and reverses its direction.
  return (UPRIGHT + (mirror ? turn : -turn) + 360) % 360;
}
