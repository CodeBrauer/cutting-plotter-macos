/** Draws the cutting plotter, seen from the operator's side. */
import { add } from "./svg-element";

export const MACHINE_HEIGHT = 98;
const END_WIDTH = 68;
const ROLLER_SPACING = 96;
const RAIL_Y = 41;
const SCALE_Y = 76;

/**
 * `left` and `right` are the ends of the carriage travel in px, `scale` is px
 * per mm. Returns the carriage, which is drawn at x = 0.
 */
export function drawMachine(
  svg: SVGSVGElement,
  name: string,
  left: number,
  right: number,
  scale: number,
): SVGElement {
  const machine = add(svg, "g", { class: "machine", "aria-hidden": "true" });
  const width = right - left;
  const body = { x: left - END_WIDTH, y: 1, width: width + 2 * END_WIDTH, height: MACHINE_HEIGHT - 2 };

  add(machine, "rect", { ...body, rx: 18, class: "body" });
  add(machine, "rect", {
    x: body.x + 1, y: 2, width: body.width - 2, height: body.height - 2, rx: 17, class: "body-edge",
  });
  // Seams between the cover and the two ends.
  for (const x of [left - 10, right + 10]) {
    add(machine, "path", { d: `M${x},1.5V${MACHINE_HEIGHT - 1.5}`, class: "seam" });
    add(machine, "path", { d: `M${x + 1},2.5V${MACHINE_HEIGHT - 2.5}`, class: "seam-light" });
  }

  add(machine, "text", { x: right - 4, y: 19, "text-anchor": "end", class: "nameplate" }, name);
  drawGrille(machine, left + 6, Math.min(left + 112, right - 160));
  drawTrack(machine, left, right);
  drawScale(machine, left, right, scale);
  drawLeftEnd(machine, left - END_WIDTH, left - 10);
  drawRightEnd(machine, right + 10, right + END_WIDTH);
  const carriage = add(machine, "g", {});
  drawCarriage(carriage, 0);
  return carriage;
}

function drawGrille(machine: Element, from: number, to: number): void {
  for (let x = from; x < to; x += 6) {
    for (const y of [11, 17, 23]) add(machine, "circle", { cx: x, cy: y, r: 1.4, class: "hole" });
  }
}

/** The recess with the belt, the guide rail, the grit shaft and the pinch rollers. */
function drawTrack(machine: Element, left: number, right: number): void {
  const width = right - left;
  add(machine, "rect", { x: left - 4, y: 30, width: width + 8, height: 38, rx: 6, class: "recess" });
  add(machine, "path", { d: `M${left},35.5H${right}`, class: "belt" });
  add(machine, "rect", { x: left, y: RAIL_Y, width, height: 4, class: "rail" });
  add(machine, "path", { d: `M${left},${RAIL_Y + 0.5}H${right}`, class: "rail-light" });
  add(machine, "rect", { x: left, y: 58, width, height: 5, class: "shaft" });
  add(machine, "path", { d: `M${left},60.5H${right}`, class: "grit" });

  for (let x = right - ROLLER_SPACING; x > left + 20; x -= ROLLER_SPACING) {
    add(machine, "rect", { x: x - 5, y: 46, width: 10, height: 9, class: "arm" });
    add(machine, "rect", { x: x - 12, y: 52, width: 24, height: 12, rx: 2.5, class: "roller" });
    add(machine, "path", { d: `M${x - 6},53v10M${x - 2},53v10M${x + 2},53v10M${x + 6},53v10`, class: "tread" });
  }
}

/** Distances from the origin, true to scale. */
function drawScale(machine: Element, left: number, right: number, scale: number): void {
  const pick = (steps: number[], minPx: number) =>
    steps.find((mm) => mm * scale >= minPx) ?? steps[steps.length - 1]!;
  const minor = pick([1, 2, 5, 10, 20, 50], 5);
  const label = pick([10, 20, 50, 100, 200], 44);

  // Zoomed in, most of the machine is outside the view.
  const start = Math.max(left, 0);
  for (let mm = 0; right - mm * scale >= start - 0.5; mm += minor) {
    const x = right - mm * scale;
    const major = mm % label === 0;
    const length = major ? 7 : mm % (label / 2) === 0 ? 5 : 3;
    add(machine, "path", { d: `M${x},${SCALE_Y - 3}v${length}`, class: major ? "tick major" : "tick" });
    if (major) {
      add(machine, "text", { x, y: SCALE_Y + 15, "text-anchor": "middle", class: "scale" }, String(mm));
    }
  }
}

function drawCarriage(machine: Element, x: number): void {
  add(machine, "rect", { x: x - 17, y: 25, width: 34, height: 44, rx: 5, class: "carriage" });
  add(machine, "rect", { x: x - 16, y: 26, width: 32, height: 42, rx: 4, class: "carriage-edge" });
  for (const cx of [x - 11.5, x + 11.5]) add(machine, "circle", { cx, cy: 31, r: 1.6, class: "hole" });
  add(machine, "circle", { cx: x, cy: 47, r: 12, class: "ring" });
  add(machine, "circle", { cx: x, cy: 47, r: 10.5, class: "knurl" });
  add(machine, "circle", { cx: x, cy: 47, r: 8.5, class: "knob" });
  add(machine, "path", { d: `M${x},40v5`, class: "pointer" });
  add(machine, "path", { d: `M${x - 3.5},69h7l-3.5,5z`, class: "blade" });
}

function drawScrew(machine: Element, x: number, y: number, angle: number): void {
  add(machine, "circle", { cx: x, cy: y, r: 3.2, class: "screw" });
  add(machine, "path", { d: `M${x - 2},${y}h4`, transform: `rotate(${angle} ${x} ${y})`, class: "slot" });
}

function drawLeftEnd(machine: Element, left: number, right: number): void {
  const x = (left + right) / 2 + 1;
  const y = MACHINE_HEIGHT / 2;
  add(machine, "circle", { cx: x, cy: y, r: 22, pathLength: 360, class: "dial-ticks" });
  add(machine, "circle", { cx: x, cy: y, r: 16.5, class: "ring" });
  add(machine, "circle", { cx: x, cy: y, r: 14, class: "knob" });
  add(machine, "path", { d: `M${x},${y - 11}v6`, class: "pointer" });
  drawScrew(machine, left + 13, 13, 35);
  drawScrew(machine, left + 13, MACHINE_HEIGHT - 13, 110);
}

function drawRightEnd(machine: Element, left: number, right: number): void {
  const x = (left + right) / 2 - 1;
  add(machine, "rect", { x: x - 19, y: 22, width: 38, height: 20, rx: 3, class: "screen" });
  add(machine, "path", { d: `M${x - 14},29h17M${x - 14},35h10`, class: "screen-text" });
  add(machine, "circle", { cx: x + 13, cy: 29, r: 1.8, class: "light" });
  // Arrow keys to move the origin.
  for (const [dx, dy, angle] of [[0, -9, 0], [10, 0, 90], [0, 9, 180], [-10, 0, 270]] as const) {
    const [cx, cy] = [x + dx, 64 + dy];
    add(machine, "circle", { cx, cy, r: 5.5, class: "key" });
    add(machine, "path", { d: `M${cx - 2},${cy + 1}l2,-2.4l2,2.4`, transform: `rotate(${angle} ${cx} ${cy})`, class: "key-mark" });
  }
  drawScrew(machine, right - 13, 13, 70);
  drawScrew(machine, right - 13, MACHINE_HEIGHT - 13, 15);
}
