/** Job settings and their translation into options for ./plot. */
import { plotRotation, type Material, type Turn } from "./material";

export type SizeSetting =
  | { mode: "as-exported" }
  | { mode: "source-dpi"; dpi: number }
  | { mode: "fit-width"; widthMm: number };

/** Lines that divide the weeding frame. Positions are percentages from the top of the design. */
export type FrameLines =
  | { mode: "middle" }
  | { mode: "gaps" }
  | { mode: "custom"; positions: number[] };

export interface JobSettings {
  turn: Turn;
  mirror: boolean;
  size: SizeSetting;
  /** 0 keeps every point. */
  simplifyMm: number;
  /** null leaves the speed to the machine's panel. */
  speed: number | null;
  precut: boolean;
  /** How far closed shapes are cut past their start. null stops there. */
  overcutMm: number | null;
  /** null cuts no weeding frame. */
  frameMm: number | null;
  /** Only has an effect with a frame. null leaves it undivided. */
  frameLines: FrameLines | null;
  /** Cuts overlapping shapes as one. */
  mergeShapes: boolean;
  material: Material;
  /** Distances of the job to the origin, which is the front right corner. */
  fromRightMm: number;
  fromFrontMm: number;
}

/** Exit codes of `./plot -O -o`. Anything else is an error. */
export const PLOT_EXIT = { fits: 0, tooBig: 3 } as const;

export function defaultSettings(materialWidthMm: number): JobSettings {
  return {
    turn: 0,
    mirror: false,
    size: { mode: "as-exported" },
    simplifyMm: 0.05,
    speed: null,
    precut: true,
    overcutMm: 1,
    frameMm: null,
    frameLines: null,
    mergeShapes: false,
    material: { widthMm: materialWidthMm, lengthMm: null },
    fromRightMm: 0,
    fromFrontMm: 0,
  };
}

function positive(label: string, value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be greater than 0`);
  }
  return String(value);
}

function distance(name: string, mm: number): string {
  if (!(mm >= 0) || !Number.isFinite(mm)) throw new RangeError(`${name} must be 0 or more`);
  return String(mm);
}

const LINES_TEXT = { middle: "a line through the middle", gaps: "lines between the rows" } as const;

function frameText(frameMm: number, lines: FrameLines | null): string {
  const frame = `Weeding frame at ${frameMm} mm`;
  if (lines === null) return frame;
  if (lines.mode !== "custom") return `${frame}, ${LINES_TEXT[lines.mode]}`;
  const count = lines.positions.length;
  return `${frame}, ${count} custom ${count === 1 ? "line" : "lines"}`;
}

/** Names every setting that differs from the defaults, for a last check before cutting. */
export function describeChanges(settings: JobSettings, machineWidthMm: number): string[] {
  const defaults = defaultSettings(machineWidthMm);
  const { material, size } = settings;
  const texts: string[] = [];
  if (settings.mirror) texts.push("Mirrored");
  if (settings.turn !== defaults.turn) texts.push(`Turned by ${settings.turn}°`);
  if (size.mode === "fit-width") texts.push(`Scaled to a width of ${size.widthMm} mm`);
  if (size.mode === "source-dpi") texts.push(`Read at ${size.dpi} dpi`);
  if (material.lengthMm !== null) {
    texts.push(`Sheet of ${material.widthMm} × ${material.lengthMm} mm`);
  } else if (material.widthMm !== machineWidthMm) {
    texts.push(`Material ${material.widthMm} mm wide`);
  }
  if (settings.fromRightMm > 0) texts.push(`${settings.fromRightMm} mm kept free on the right`);
  if (settings.fromFrontMm > 0) texts.push(`${settings.fromFrontMm} mm kept free at the front`);
  if (settings.mergeShapes) texts.push("Overlapping shapes united");
  if (settings.simplifyMm === 0) texts.push("Curves not simplified");
  else if (settings.simplifyMm !== defaults.simplifyMm) {
    texts.push(`Curves simplified by ${settings.simplifyMm} mm`);
  }
  if (settings.frameMm !== null) texts.push(frameText(settings.frameMm, settings.frameLines));
  if (!settings.precut) texts.push("Blade not aligned first");
  if (settings.overcutMm === null) texts.push("No overcut");
  else if (settings.overcutMm !== defaults.overcutMm) texts.push(`Overcut of ${settings.overcutMm} mm`);
  if (settings.speed !== null) texts.push(`Speed ${settings.speed} VS`);
  return texts;
}

function sizeOptions(size: SizeSetting): string[] {
  switch (size.mode) {
    case "as-exported":
      return [];
    case "source-dpi":
      return ["-D", positive("Source DPI", size.dpi)];
    case "fit-width":
      return ["-w", positive("Width", size.widthMm)];
  }
}

function frameLineOption(lines: FrameLines): string {
  if (lines.mode !== "custom") return lines.mode;
  if (lines.positions.length === 0 || !lines.positions.every((p) => p > 0 && p < 100)) {
    throw new RangeError("Lines must be between 0 and 100 %");
  }
  return lines.positions.join(",");
}

/** Options that build a job file. They always contain -o, so nothing is sent. */
export function buildOptions(settings: JobSettings, outputPath: string): string[] {
  if (!outputPath) throw new Error("An output path is required");
  if (!Number.isFinite(settings.simplifyMm) || settings.simplifyMm < 0) {
    throw new RangeError("Simplify tolerance must not be negative");
  }

  const material = positive("Material width", settings.material.widthMm);
  const options = ["-O", "-o", outputPath, "-W", material, "-r"];
  options.push(String(plotRotation(settings.turn, settings.mirror)));
  if (settings.material.lengthMm !== null) {
    options.push("-L", positive("Material length", settings.material.lengthMm));
  }
  options.push("-R", distance("Distance from the right", settings.fromRightMm));
  options.push("-F", distance("Distance from the front", settings.fromFrontMm));
  options.push(...sizeOptions(settings.size));
  options.push("-s", settings.simplifyMm === 0 ? "0" : `${settings.simplifyMm}mm`);
  if (settings.mirror) options.push("-m");
  if (settings.speed !== null) options.push("-v", positive("Speed", settings.speed));
  if (!settings.precut) options.push("-P");
  if (settings.overcutMm !== null) options.push("-c", positive("Overcut", settings.overcutMm));
  if (settings.mergeShapes) options.push("-u");
  if (settings.frameMm !== null) {
    options.push("-f", positive("Weeding frame", settings.frameMm));
    if (settings.frameLines) options.push("-x", frameLineOption(settings.frameLines));
  }
  return options;
}
