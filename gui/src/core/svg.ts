/** Finds what an SVG contains but vpype, which reads it for ./plot, does not honour. */
import type { MessageKey } from "./message";

const PHYSICAL_LENGTH = /^\s*[\d.]+\s*(mm|cm|in|pt|pc|q)\s*$/i;

function uses(svg: Document, property: "clip-path" | "mask"): boolean {
  const inline = [...svg.querySelectorAll("[style]")].some((e) =>
    new RegExp(`(^|;)\\s*${property}\\s*:\\s*url`, "i").test(e.getAttribute("style")!),
  );
  return inline || svg.querySelector(`[${property}]:not([${property}="none"])`) !== null;
}

export function hasPhysicalSize(svg: Document): boolean {
  return ["width", "height"].every((name) =>
    PHYSICAL_LENGTH.test(svg.documentElement.getAttribute(name) ?? ""),
  );
}

export function findUnsupported(svg: Document): MessageKey[] {
  const warnings: MessageKey[] = [];
  if (svg.querySelector("text")) {
    warnings.push("design.has-text");
  }
  if (svg.querySelector("image")) {
    warnings.push("design.has-images");
  }
  if (svg.querySelector("use")) {
    warnings.push("design.has-copies");
  }
  if (uses(svg, "clip-path")) {
    warnings.push("design.has-clipping");
  }
  if (uses(svg, "mask")) {
    warnings.push("design.has-masks");
  }
  return warnings;
}
