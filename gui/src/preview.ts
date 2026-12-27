/**
 * Draws the job on the material lying in front of the machine. Cutting starts
 * at the origin, the edge nearest to the operator, and works towards the machine.
 */
import { jobSize, type Segment } from "./core/hpgl";
import { toMaterial, type Turn } from "./core/material";
import type { MachineProfile } from "./core/profile";
import type { Moment } from "./core/simulate";
import { drawMachine, MACHINE_HEIGHT } from "./machine";
import { add } from "./svg-element";

export type Zoom = "roll" | "job";

const GRID_MM = 100;
/** Space in px around the job for the machine and the dimensions. */
const MARGIN = { top: MACHINE_HEIGHT + 24, side: 84, bottom: 56 };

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

export interface Preview {
  /** Shows a moment of the simulation, or the whole job for null. */
  showMoment(moment: Moment | null): void;
  /** Marks where lines through the job will go, in percent from the top of the design. */
  showLines(positions: number[], turn: Turn): void;
}

export const formatMm = (mm: number) => `${mm.toFixed(1)} mm`;

export function drawPreview(
  svg: SVGSVGElement,
  segments: Segment[],
  profile: MachineProfile,
  materialWidthMm: number,
  zoom: Zoom,
): Preview {
  const { clientWidth: width, clientHeight: height } = svg;
  svg.replaceChildren();
  if (width === 0 || height === 0) return { showMoment: () => {}, showLines: () => {} };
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
  // Starts below the upper edge of the machine, where it would show.
  const under = MACHINE_HEIGHT / 2;
  const material = { x: edge, y: under, width: originX - edge, height: originY - under };
  add(inside, "rect", { ...material, y: -height, height: 3 * height });
  add(svg, "rect", { ...material, class: "material" });

  for (let mm = 0; x(mm) > Math.max(edge, 0) - 1; mm += GRID_MM) {
    add(svg, "line", { x1: x(mm), x2: x(mm), y1: under, y2: originY, class: "grid" });
  }
  for (let mm = GRID_MM; y(mm) > under; mm += GRID_MM) {
    add(svg, "line", { x1: edge, x2: originX, y1: y(mm), y2: y(mm), class: "grid" });
  }

  const cuts = add(svg, "g", {});
  if (hasJob) {
    const left = x(job.widthMm);
    const top = y(job.lengthMm);
    if (tooWide) {
      add(svg, "rect", { x: left, y: 0, width: edge - left, height: originY, class: "overhang" });
    }
    add(cuts, "rect", {
      x: left, y: top, width: originX - left, height: originY - top, class: "bounds",
    });

    const path = {
      d: cutPath(segments, profile.unitsPerMm),
      transform: `translate(${originX} ${originY}) scale(${scale})`,
    };
    if (tooWide) add(cuts, "path", { ...path, class: "cut outside" });
    const clipped = add(cuts, "g", { "clip-path": "url(#inside)" });
    add(clipped, "path", { ...path, class: "cut" });

    drawDimensions(svg, { left, right: originX, top, bottom: originY }, job, tooWide);
  }

  const done = add(svg, "path", {
    transform: `translate(${originX} ${originY}) scale(${scale})`,
    class: "cut done",
  });
  const lines = add(svg, "path", { class: "planned-line" });
  const guide = add(svg, "path", { class: "guide" });

  // Last, so the material comes out from underneath.
  const leftEnd = x(profile.cuttingWidthMm);
  const carriage = drawMachine(svg, profile.deviceName, leftEnd, originX, scale);
  add(svg, "circle", { cx: originX, cy: originY, r: 4, class: "origin" });
  add(svg, "text", { x: originX + 10, y: originY + 17, class: "label" }, "Origin");
  const blade = add(svg, "circle", { r: 5, class: "blade-position" });

  let finished = -1;
  let finishedPath = "";
  function showLines(positions: number[], turn: Turn): void {
    if (!hasJob) return;
    const box = { left: x(job.widthMm), top: y(job.lengthMm), right: originX, bottom: originY };
    const isReversed = turn === 90 || turn === 180;
    const d = positions.map((percent) => {
      const share = isReversed ? 1 - percent / 100 : percent / 100;
      return turn === 0 || turn === 180
        ? `M${box.left},${box.top + share * (box.bottom - box.top)}H${box.right}`
        : `M${box.left + share * (box.right - box.left)},${box.top}V${box.bottom}`;
    });
    lines.setAttribute("d", d.join(""));
  }

  function showMoment(moment: Moment | null): void {
    cuts.classList.toggle("pending", moment !== null);
    for (const e of [done, guide, blade]) e.toggleAttribute("hidden", moment === null);
    if (!moment) {
      carriage.setAttribute("transform", `translate(${originX} 0)`);
      return;
    }

    if (moment.finished !== finished) {
      finished = moment.finished;
      finishedPath = cutPath(segments.slice(0, finished), profile.unitsPerMm);
    }
    const partial = moment.partial ? cutPath([moment.partial], profile.unitsPerMm) : "";
    done.setAttribute("d", finishedPath + partial);

    const at = toMaterial(moment.position, profile.unitsPerMm);
    const [bladeX, bladeY] = [originX + at.x * scale, originY + at.y * scale];
    // The real carriage cannot leave the machine, a job that is too wide would.
    carriage.setAttribute("transform", `translate(${Math.max(bladeX, leftEnd)} 0)`);
    guide.setAttribute("d", `M${bladeX},${MACHINE_HEIGHT}V${bladeY}`);
    blade.setAttribute("cx", String(bladeX));
    blade.setAttribute("cy", String(bladeY));
    blade.classList.toggle("down", moment.penDown);
  }

  return { showMoment, showLines };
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
