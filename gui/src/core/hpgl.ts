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

/** The area the blade cuts in, seen from the origin. */
export interface JobBox {
  fromRightMm: number;
  fromFrontMm: number;
  /** Across the roll. */
  widthMm: number;
  /** Along the roll. */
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

export function jobBox(segments: Segment[], unitsPerMm: number): JobBox {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { penDown, points } of segments) {
    if (!penDown) continue;
    for (const { x, y } of points) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (maxX < minX) return { fromRightMm: 0, fromFrontMm: 0, widthMm: 0, lengthMm: 0 };
  return {
    fromRightMm: minY / unitsPerMm,
    fromFrontMm: minX / unitsPerMm,
    widthMm: (maxY - minY) / unitsPerMm,
    lengthMm: (maxX - minX) / unitsPerMm,
  };
}
