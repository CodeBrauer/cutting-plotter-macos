/**
 * Draws the job on the material lying in front of the machine. Cutting starts
 * at the origin, the edge nearest to the operator, and works towards the machine.
 */
import { jobSize, type Segment } from "./core/hpgl";
import { toMaterial } from "./core/material";
import type { MachineProfile } from "./core/profile";

export type Zoom = "roll" | "job";

const SVG_NS = "http://www.w3.org/2000/svg";
const GRID_MM = 100;
const MACHINE_HEIGHT = 26;
/** Space in px around the job for the machine and the dimensions. */
const MARGIN = { top: MACHINE_HEIGHT + 24, side: 72, bottom: 56 };

type Attributes = Record<string, string | number>;

function add(parent: Element, name: string, attributes: Attributes, text?: string): SVGElement {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function cutPath(segments: Segment[], unitsPerMm: number): string {
  return segments
    .filter((segment) => segment.penDown)
    .map(({ points }) =>
      points
        .map((point, i) => {
          const { x, y } = toMaterial(point, unitsPerMm);
          return `${i === 0 ? "M" : "L"}${x},${y}`;
        })
        .join(""),
    )
    .join("");
}

export const formatMm = (mm: number) => `${mm.toFixed(1)} mm`;

export function drawPreview(
  svg: SVGSVGElement,
  segments: Segment[],
  profile: MachineProfile,
  materialWidthMm: number,
  zoom: Zoom,
): void {
  const { clientWidth: width, clientHeight: height } = svg;
  svg.replaceChildren();
  if (width === 0 || height === 0) return;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);

  const job = jobSize(segments, profile.unitsPerMm);
  const hasJob = job.widthMm > 0 || job.lengthMm > 0;
  const tooWide = job.widthMm > materialWidthMm;

  const showJob = zoom === "job" && hasJob;
  const viewWidthMm = showJob ? job.widthMm : Math.max(profile.cuttingWidthMm, job.widthMm);
  const innerWidth = width - 2 * MARGIN.side;
  const innerHeight = height - MARGIN.top - MARGIN.bottom;
  // At least 1 mm, so a job that is a single line still has a scale.
  const scale = Math.min(
    innerWidth / Math.max(viewWidthMm, 1),
    innerHeight / Math.max(job.lengthMm, 1),
  );

  // The origin is the material's bottom right corner, see core/material.ts.
  const originX = width / 2 + (viewWidthMm * scale) / 2;
  const originY = height - MARGIN.bottom;
  const x = (mm: number) => originX - mm * scale;
  const y = (mm: number) => originY - mm * scale;
  const edge = x(materialWidthMm);

  const defs = add(svg, "defs", {});
  const inside = add(defs, "clipPath", { id: "inside" });
  const material = { x: edge, y: 0, width: originX - edge, height: originY };
  add(inside, "rect", { ...material, y: -height, height: 3 * height });
  add(svg, "rect", { ...material, class: "material" });

  for (let mm = 0; x(mm) > Math.max(edge, 0) - 1; mm += GRID_MM) {
    add(svg, "line", { x1: x(mm), x2: x(mm), y1: 0, y2: originY, class: "grid" });
  }
  for (let mm = GRID_MM; y(mm) > 0; mm += GRID_MM) {
    add(svg, "line", { x1: edge, x2: originX, y1: y(mm), y2: y(mm), class: "grid" });
  }

  if (hasJob) {
    const left = x(job.widthMm);
    const top = y(job.lengthMm);
    if (tooWide) {
      add(svg, "rect", { x: left, y: 0, width: edge - left, height: originY, class: "overhang" });
    }
    add(svg, "rect", {
      x: left, y: top, width: originX - left, height: originY - top, class: "bounds",
    });

    const path = {
      d: cutPath(segments, profile.unitsPerMm),
      transform: `translate(${originX} ${originY}) scale(${scale})`,
    };
    if (tooWide) add(svg, "path", { ...path, class: "cut outside" });
    const clipped = add(svg, "g", { "clip-path": "url(#inside)" });
    add(clipped, "path", { ...path, class: "cut" });

    drawDimensions(svg, { left, right: originX, top, bottom: originY }, job, tooWide);
  }

  // Last, so the material comes out from underneath.
  drawMachine(svg, x(profile.cuttingWidthMm), originX);
  add(svg, "circle", { cx: originX, cy: originY, r: 4, class: "origin" });
  add(svg, "text", { x: originX + 10, y: originY + 16, class: "label" }, "Origin");
}

function drawMachine(svg: SVGSVGElement, left: number, right: number): void {
  const machine = add(svg, "g", { class: "machine" });
  const end = { y: 0, width: 34, height: MACHINE_HEIGHT + 6, rx: 6, class: "end" };
  add(machine, "rect", { x: left, y: 0, width: right - left, height: MACHINE_HEIGHT });
  add(machine, "line", { x1: left, x2: right, y1: 17, y2: 17, class: "rail" });
  add(machine, "rect", { x: left - end.width, ...end });
  add(machine, "rect", { x: right, ...end });
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function drawDimensions(
  svg: SVGSVGElement,
  box: Box,
  job: { widthMm: number; lengthMm: number },
  tooWide: boolean,
): void {
  const across = box.bottom + 22;
  const along = box.right + 22;
  const middleX = (box.left + box.right) / 2;
  const middleY = (box.top + box.bottom) / 2;
  const group = add(svg, "g", { class: tooWide ? "dimension too-wide" : "dimension" });

  add(group, "path", {
    d: `M${box.left},${across}H${box.right}M${box.left},${across - 5}v10M${box.right},${across - 5}v10`,
  });
  add(group, "text", { x: middleX, y: across + 19, "text-anchor": "middle" }, formatMm(job.widthMm));

  const vertical = add(svg, "g", { class: "dimension" });
  add(vertical, "path", {
    d: `M${along},${box.top}V${box.bottom}M${along - 5},${box.top}h10M${along - 5},${box.bottom}h10`,
  });
  add(
    vertical,
    "text",
    {
      x: along + 16,
      y: middleY,
      "text-anchor": "middle",
      transform: `rotate(-90 ${along + 16} ${middleY})`,
    },
    formatMm(job.lengthMm),
  );
}
