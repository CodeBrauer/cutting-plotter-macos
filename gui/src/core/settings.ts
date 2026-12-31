/** Job settings and their translation into options for ./plot. */
import { plotRotation, type Material, type Turn } from "./material";
import { InputError, type Message, type MessageKey, type MessageValues } from "./message";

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
export const PLOT_EXIT = { fits: 0, tooBig: 3, noPaths: 4 } as const;

export function defaultSettings(materialWidthMm: number): JobSettings {
  return {
    turn: 0,
    mirror: false,
    size: { mode: "as-exported" },
    simplifyMm: 0.05,
    speed: null,
    precut: true,
    frameMm: null,
    frameLines: null,
    mergeShapes: false,
    material: { widthMm: materialWidthMm, lengthMm: null },
    fromRightMm: 0,
    fromFrontMm: 0,
  };
}

function positive(value: number, invalid: MessageKey): string {
  if (!Number.isFinite(value) || value <= 0) throw new InputError(invalid);
  return String(value);
}

function distance(mm: number, invalid: MessageKey): string {
  if (!(mm >= 0) || !Number.isFinite(mm)) throw new InputError(invalid);
  return String(mm);
}

function frameChange(distance: number, lines: FrameLines | null): Message {
  switch (lines?.mode) {
    case undefined:
      return { key: "change.frame", values: { distance } };
    case "middle":
      return { key: "change.frame-middle", values: { distance } };
    case "gaps":
      return { key: "change.frame-rows", values: { distance } };
    case "custom":
      return { key: "change.frame-custom", values: { distance, count: lines!.positions.length } };
  }
}

/** Names every setting that differs from the defaults, for a last check before cutting. */
export function describeChanges(settings: JobSettings, machineWidthMm: number): Message[] {
  const defaults = defaultSettings(machineWidthMm);
  const { material, size } = settings;
  const changes: Message[] = [];
  const add = (key: MessageKey, values?: MessageValues) =>
    changes.push(values ? { key, values } : { key });
  if (settings.mirror) add("change.mirrored");
  if (settings.turn !== defaults.turn) add("change.turned", { degrees: settings.turn });
  if (size.mode === "fit-width") add("change.scaled", { width: size.widthMm });
  if (size.mode === "source-dpi") add("change.resolution", { dpi: size.dpi });
  if (material.lengthMm !== null) {
    add("change.sheet", { width: material.widthMm, length: material.lengthMm });
  } else if (material.widthMm !== machineWidthMm) {
    add("change.material", { width: material.widthMm });
  }
  if (settings.fromRightMm > 0) add("change.from-right", { distance: settings.fromRightMm });
  if (settings.fromFrontMm > 0) add("change.from-front", { distance: settings.fromFrontMm });
  if (settings.mergeShapes) add("change.united");
  if (settings.simplifyMm === 0) add("change.not-simplified");
  else if (settings.simplifyMm !== defaults.simplifyMm) {
    add("change.simplified", { tolerance: settings.simplifyMm });
  }
  if (settings.frameMm !== null) changes.push(frameChange(settings.frameMm, settings.frameLines));
  if (!settings.precut) add("change.not-aligned");
  if (settings.speed !== null) add("change.speed", { speed: settings.speed });
  return changes;
}

function sizeOptions(size: SizeSetting): string[] {
  switch (size.mode) {
    case "as-exported":
      return [];
    case "source-dpi":
      return ["-D", positive(size.dpi, "invalid.resolution")];
    case "fit-width":
      return ["-w", positive(size.widthMm, "invalid.width")];
  }
}

function frameLineOption(lines: FrameLines): string {
  if (lines.mode !== "custom") return lines.mode;
  if (lines.positions.length === 0 || !lines.positions.every((p) => p > 0 && p < 100)) {
    throw new InputError("invalid.lines");
  }
  return lines.positions.join(",");
}

/** Options that build a job file. They always contain -o, so nothing is sent. */
export function buildOptions(settings: JobSettings, outputPath: string): string[] {
  if (!outputPath) throw new Error("An output path is required");
  if (!Number.isFinite(settings.simplifyMm) || settings.simplifyMm < 0) {
    throw new InputError("invalid.simplify");
  }

  const material = positive(settings.material.widthMm, "invalid.material-width");
  const options = ["-O", "-o", outputPath, "-W", material, "-r"];
  options.push(String(plotRotation(settings.turn, settings.mirror)));
  if (settings.material.lengthMm !== null) {
    options.push("-L", positive(settings.material.lengthMm, "invalid.material-length"));
  }
  options.push("-R", distance(settings.fromRightMm, "invalid.from-right"));
  options.push("-F", distance(settings.fromFrontMm, "invalid.from-front"));
  options.push(...sizeOptions(settings.size));
  options.push("-s", settings.simplifyMm === 0 ? "0" : `${settings.simplifyMm}mm`);
  if (settings.mirror) options.push("-m");
  if (settings.speed !== null) options.push("-v", positive(settings.speed, "invalid.speed"));
  if (!settings.precut) options.push("-P");
  if (settings.mergeShapes) options.push("-u");
  if (settings.frameMm !== null) {
    options.push("-f", positive(settings.frameMm, "invalid.frame"));
    if (settings.frameLines) options.push("-x", frameLineOption(settings.frameLines));
  }
  return options;
}
