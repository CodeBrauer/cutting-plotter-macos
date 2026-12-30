/** Finds what an SVG contains but vpype, which reads it for ./plot, does not honour. */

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

export function findUnsupported(svg: Document): string[] {
  const warnings: string[] = [];
  if (svg.querySelector("text")) {
    warnings.push("Text will not be cut. Convert it to curves before exporting.");
  }
  if (svg.querySelector("image")) {
    warnings.push("Images will not be cut. Only vector paths are.");
  }
  if (svg.querySelector("use")) {
    warnings.push("Linked copies (symbols) will not be cut. Expand them before exporting.");
  }
  if (uses(svg, "clip-path")) {
    warnings.push("Clipping is ignored. Clipped shapes are cut in full.");
  }
  if (uses(svg, "mask")) {
    warnings.push("Masks are ignored. Masked shapes are cut in full, and the mask may be cut too.");
  }
  return warnings;
}
