/** Reads the HPGL that ./plot builds: absolute PU/PD moves in machine units. */

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  penDown: boolean;
  /** Includes the position the move starts from. */
  points: Point[];
}

export interface JobSize {
  /** Across the roll, measured from the origin. */
  widthMm: number;
  /** Along the roll, measured from the origin. */
  lengthMm: number;
}

const MOVE = /(PU|PD)([0-9,\s.-]*)/gi;
const NUMBER = /-?\d+(?:\.\d+)?/g;

function parsePoints(body: string): Point[] {
  const numbers = (body.match(NUMBER) ?? []).map(Number);
  if (numbers.length % 2 !== 0) {
    throw new Error(`Odd number of coordinates in "${body.slice(0, 40)}"`);
  }
  const points: Point[] = [];
  for (let i = 0; i < numbers.length; i += 2) {
    points.push({ x: numbers[i]!, y: numbers[i + 1]! });
  }
  return points;
}

export function parseHpgl(text: string): Segment[] {
  const segments: Segment[] = [];
  let position: Point = { x: 0, y: 0 };
  for (const [, command, body] of text.matchAll(MOVE)) {
    const points = parsePoints(body!);
    const last = points.at(-1);
    if (!last) continue;
    segments.push({
      penDown: command!.toUpperCase() === "PD",
      points: [position, ...points],
    });
    position = last;
  }
  return segments;
}

export function jobSize(segments: Segment[], unitsPerMm: number): JobSize {
  let maxX = 0;
  let maxY = 0;
  for (const { points } of segments) {
    for (const { x, y } of points) {
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return { widthMm: maxY / unitsPerMm, lengthMm: maxX / unitsPerMm };
}
