import * as backend from "./backend";
import { jobBox, parseHpgl, type Segment } from "./core/hpgl";
import { TURNS, type Material, type Turn } from "./core/material";
import { parseProfile, type MachineProfile } from "./core/profile";
import {
  buildOptions, describeChanges, PLOT_EXIT, type FrameLines, type JobSettings, type SizeSetting,
} from "./core/settings";
import { findUnsupported, hasPhysicalSize } from "./core/svg";
import { initInfoBubbles } from "./info";
import { initLineEditor } from "./line-editor";
import { initNumberWheel } from "./number-wheel";
import { initPlayer } from "./player";
import { drawPreview, formatMm, type Preview, type Zoom } from "./preview";
import { initSending, type Job } from "./send";

const REBUILD_DELAY_MS = 250;

type Level = "error" | "warning";
interface Notice {
  level: Level;
  text: string;
}

const element = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
const form = element<HTMLFormElement>("settings");
const stage = element<HTMLElement>("stage");
const preview = element<SVGSVGElement>("preview");

let profile: MachineProfile;
let jobPath = "";
interface Design {
  path: string;
  warnings: string[];
  physicalSize: boolean;
}
let design: Design | null = null;
/** The design removed last, until another one is opened. */
let removed: Design | null = null;
/** Counts opening, removing and undoing, so a file that loads late does not replace the choice. */
let designChoice = 0;
let segments: Segment[] = [];
/** The job on display, null unless it is up to date and fits the material. */
let sendable: Job | null = null;
let jobChanged = () => {};
let zoom: Zoom = "roll";
let view: Preview | null = null;
const player = initPlayer(() => view?.showMoment(player.current()));
const lineEditor = initLineEditor(() => settingsChanged());

function setSegments(next: Segment[]): void {
  segments = next;
  player.load(next);
}

const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
const choice = (name: string) => new FormData(form).get(name);

function readSize(): SizeSetting {
  switch (choice("size")) {
    case "fit-width":
      return { mode: "fit-width", widthMm: field("width").valueAsNumber };
    case "source-dpi":
      return { mode: "source-dpi", dpi: field("dpi").valueAsNumber };
    default:
      return { mode: "as-exported" };
  }
}

const readTurn = (): Turn => TURNS.find((turn) => String(turn) === choice("rotation")) ?? 0;

function readFrameLines(): FrameLines | null {
  if (!field("frame-on").checked || !field("lines-on").checked) return null;
  switch (choice("lines")) {
    case "gaps":
      return { mode: "gaps" };
    case "custom":
      return { mode: "custom", positions: lineEditor.positions() };
    default:
      return { mode: "middle" };
  }
}

function readSettings(): JobSettings {
  return {
    turn: readTurn(),
    mirror: field("mirror").checked,
    size: readSize(),
    simplifyMm: field("simplify-on").checked ? field("simplify").valueAsNumber : 0,
    speed: field("speed-on").checked ? field("speed").valueAsNumber : null,
    precut: field("precut").checked,
    frameMm: field("frame-on").checked ? field("frame").valueAsNumber : null,
    frameLines: readFrameLines(),
    mergeShapes: field("merge").checked,
    material: { ...readMaterial(), widthMm: field("material").valueAsNumber },
    fromRightMm: field("from-right").valueAsNumber,
    fromFrontMm: field("from-front").valueAsNumber,
  };
}

/** What can be cut: the machine or the material, whichever is narrower. */
function usableWidth(): number {
  const material = field("material").valueAsNumber;
  return material > 0 ? Math.min(material, profile.cuttingWidthMm) : profile.cuttingWidthMm;
}

function readMaterial(): Material {
  const length = element<HTMLSelectElement>("material-preset").selectedOptions[0]?.dataset.length;
  return { widthMm: usableWidth(), lengthMm: length ? Number(length) : null };
}

function setSendable(job: Job | null): void {
  sendable = job;
  jobChanged();
}

/**
 * Mirrors the width to its presets and its slider, which fills up to the thumb.
 * A typed width never selects a sheet, as that would also limit the length.
 */
function syncMaterial(): void {
  const preset = element<HTMLSelectElement>("material-preset");
  const width = String(field("material").valueAsNumber);
  if (preset.value !== width) {
    const roll = [...preset.options].find((o) => o.value === width && !o.dataset.length);
    preset.value = roll?.value ?? "";
  }

  const slider = element<HTMLInputElement>("material-slider");
  slider.value = String(usableWidth());
  const min = Number(slider.min);
  const share = (Number(slider.value) - min) / (Number(slider.max) - min);
  slider.style.setProperty("--fill", String(share));
}

function initRotationDial(): void {
  const options = [...form.querySelectorAll<HTMLInputElement>('[name="rotation"]')];
  // The numbers around the dial are radio buttons, the dial itself moves on by one.
  element<HTMLElement>("rotation").querySelector("svg")!.addEventListener("click", () => {
    const current = options.findIndex((option) => option.checked);
    options[(current + 1) % options.length]!.click();
  });
}

function syncFields(): void {
  syncMaterial();
  const size = choice("size");
  field("width").disabled = size !== "fit-width";
  field("dpi").disabled = size !== "source-dpi";
  field("simplify").disabled = !field("simplify-on").checked;
  field("frame").disabled = !field("frame-on").checked;
  field("lines-on").disabled = !field("frame-on").checked;
  const lines = readFrameLines();
  element<HTMLElement>("line-options").hidden = lines === null;
  element<HTMLElement>("custom-lines").hidden = lines?.mode !== "custom";
  field("speed").disabled = !field("speed-on").checked;
}

function show(status: string, notices: Notice[] = []): void {
  element<HTMLElement>("status").textContent = status;
  element<HTMLElement>("notices").replaceChildren(
    ...notices.map(({ level, text }) => {
      const item = document.createElement("li");
      item.className = level;
      item.textContent = text;
      return item;
    }),
  );
}

function redraw(): void {
  if (profile) {
    view = drawPreview(preview, segments, profile, readMaterial(), zoom);
    view.showMoment(player.current());
  }
  element<HTMLElement>("empty").hidden = design !== null;
  element<HTMLElement>("remove").hidden = design === null;
  element<HTMLElement>("undo").hidden = removed === null;
}

function designNotices(settings: JobSettings): Notice[] {
  if (!design) return [];
  const texts = [...design.warnings];
  if (!design.physicalSize && settings.size.mode === "as-exported") {
    texts.push(
      "The SVG has no physical size, so 96 dpi is assumed. Set the width or the document resolution.",
    );
  }
  return texts.map((text) => ({ level: "warning", text }));
}

function fail(text: string, notices: Notice[] = []): void {
  setSegments([]);
  setSendable(null);
  show("No job", [{ level: "error", text }, ...notices]);
}

/** Drops progress and library output, so only what plot says about the error is left. */
function errorText(message: string): string {
  return message
    .split("\n")
    .filter((line) => !/^(-> |WARNING:)/.test(line))
    .map((line) => line.trim().replace(/^(x|Error:) /, ""))
    .join("\n");
}

function excessText(
  adjective: string, sizeMm: number, materialMm: number, freeMm: number, side: string,
): string | null {
  const excess = freeMm + sizeMm - materialMm;
  if (excess <= 0) return null;
  const free = freeMm > 0 ? `, with ${formatMm(freeMm)} kept free ${side}` : "";
  return `Too ${adjective} by ${formatMm(excess)}. The material is ${formatMm(materialMm)} ${adjective}${free}.`;
}

const fileName = (path: string) => path.split("/").at(-1) ?? path;

function showResult(
  result: backend.BuildResult, source: Design, settings: JobSettings, notices: Notice[], upToDate: boolean,
): void {
  const usable = result.exitCode === PLOT_EXIT.fits || result.exitCode === PLOT_EXIT.tooBig;
  if (!usable || result.hpgl === null) {
    fail(errorText(result.message) || "The design could not be converted.", notices);
    return;
  }

  setSegments(parseHpgl(result.hpgl));
  const { widthMm, lengthMm, fromRightMm, fromFrontMm } = jobBox(segments, profile.unitsPerMm);
  const size = `${formatMm(widthMm)} across, ${formatMm(lengthMm)} along`;
  if (result.exitCode === PLOT_EXIT.tooBig) {
    const material = readMaterial();
    const errors = [
      excessText("wide", widthMm, material.widthMm, fromRightMm, "on the right"),
      excessText("long", lengthMm, material.lengthMm ?? Infinity, fromFrontMm, "at the front"),
    ].flatMap((text): Notice[] => (text ? [{ level: "error", text }] : []));
    show(size, [...errors, ...notices]);
  } else {
    show(size, notices);
    if (!upToDate) return;
    setSendable({
      hpgl: result.hpgl,
      fileName: fileName(source.path),
      size,
      changes: describeChanges(settings, profile.cuttingWidthMm),
      warnings: notices.map(({ text }) => text),
    });
  }
}

async function build(): Promise<void> {
  if (!design) return;
  const source = design;
  const builtRevision = revision;
  const settings = readSettings();
  const notices = designNotices(settings);
  try {
    const options = buildOptions(settings, jobPath);
    show("Converting…", notices);
    const result = await backend.buildJob(source.path, options);
    // Another file was opened meanwhile, its own build follows.
    if (design?.path !== source.path) return;
    showResult(result, source, settings, notices, builtRevision === revision);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error), notices);
  }
  redraw();
}

// Builds share one output file, so they run one at a time. A change during a
// build starts another one afterwards.
let timer: ReturnType<typeof setTimeout> | undefined;
let building = false;
let changed = false;
/** Counts every change, so a build that finishes late is recognised as outdated. */
let revision = 0;

async function buildLatest(): Promise<void> {
  changed = true;
  if (building) return;
  building = true;
  while (changed) {
    changed = false;
    await build();
  }
  building = false;
}

function scheduleBuild(): void {
  revision += 1;
  setSendable(null);
  clearTimeout(timer);
  timer = setTimeout(() => void buildLatest(), REBUILD_DELAY_MS);
}

function settingsChanged(): void {
  syncFields();
  scheduleBuild();
  if (!design) redraw();
  // Follows the sliders at once, the finished job replaces it.
  const lines = readFrameLines();
  if (lines?.mode === "custom") view?.showLines(lines.positions, readTurn());
}

function removeDesign(): void {
  designChoice += 1;
  revision += 1;
  clearTimeout(timer);
  removed = design;
  design = null;
  setSegments([]);
  setSendable(null);
  element<HTMLElement>("file-name").textContent = "No design";
  show("");
  // The button in use disappears, its counterpart takes over.
  const wasFocused = document.activeElement === element("remove");
  redraw();
  if (wasFocused) element<HTMLElement>("undo").focus();
}

async function undoRemove(): Promise<void> {
  if (!removed) return;
  designChoice += 1;
  revision += 1;
  design = removed;
  removed = null;
  element<HTMLElement>("file-name").textContent = fileName(design.path);
  // An earlier build may still have to finish first.
  show("Converting…");
  redraw();
  await buildLatest();
}

async function openDesign(path: string): Promise<void> {
  const chosen = ++designChoice;
  revision += 1;
  // The build below already uses the latest settings.
  clearTimeout(timer);
  setSendable(null);
  removed = null;
  // A forgotten mirror ruins the next design. Reloading the same file keeps it.
  if (design?.path !== path) field("mirror").checked = false;
  element<HTMLElement>("file-name").textContent = fileName(path);
  try {
    const text = await backend.readSvg(path);
    if (chosen !== designChoice) return;
    const svg = new DOMParser().parseFromString(text, "image/svg+xml");
    if (svg.querySelector("parsererror") || svg.documentElement.localName !== "svg") {
      throw new Error("This file is not a valid SVG.");
    }
    design = { path, warnings: findUnsupported(svg), physicalSize: hasPhysicalSize(svg) };
  } catch (error) {
    if (chosen !== designChoice) return;
    design = null;
    fail(error instanceof Error ? error.message : String(error));
    redraw();
    return;
  }
  await buildLatest();
}

async function chooseDesign(): Promise<void> {
  const path = await backend.chooseSvg();
  if (path) await openDesign(path);
}

function missingTools(setup: backend.Setup): Notice[] {
  const notices: Notice[] = [];
  if (!setup.hasPython) {
    notices.push({
      level: "error",
      text: "Python is missing. Run “xcode-select --install” in Terminal, then restart this app.",
    });
  }
  if (!setup.hasVpype) {
    notices.push({
      level: "error",
      text: "vpype is missing. Run “uv tool install vpype” in Terminal, then restart this app.",
    });
  }
  return notices;
}

async function start(): Promise<void> {
  initInfoBubbles();
  const setup = await backend.loadSetup();
  profile = parseProfile(setup.profile);
  jobPath = setup.jobPath;
  element<HTMLElement>("machine").textContent = `Cutting width ${profile.cuttingWidthMm} mm`;
  field("material").value = String(profile.cuttingWidthMm);
  field("material").max = String(profile.cuttingWidthMm);
  const slider = element<HTMLInputElement>("material-slider");
  slider.max = String(profile.cuttingWidthMm);
  element<HTMLOptionElement>("full-width").value = String(profile.cuttingWidthMm);
  const preset = element<HTMLSelectElement>("material-preset");
  preset.addEventListener("input", () => {
    if (preset.value) field("material").value = preset.value;
    // "Custom width" has no value of its own, it leads to the number field.
    else field("material").select();
  });
  slider.addEventListener("input", () => (field("material").value = slider.value));
  initRotationDial();
  syncFields();
  redraw();

  new ResizeObserver(redraw).observe(preview);
  document.querySelectorAll<HTMLInputElement>('[name="zoom"]').forEach((input) =>
    input.addEventListener("change", () => {
      zoom = input.value as Zoom;
      redraw();
    }),
  );

  // Without it the app keeps the default menu and works all the same.
  backend.installMenu().catch(console.error);

  const missing = missingTools(setup);
  if (missing.length > 0) {
    show("Setup needed", missing);
    element<HTMLButtonElement>("open").disabled = true;
    return;
  }

  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", settingsChanged);
  initNumberWheel(form);
  element<HTMLButtonElement>("open").addEventListener("click", () => void chooseDesign());
  window.addEventListener("keydown", (event) => {
    if (element<HTMLDialogElement>("confirm").open) return;
    const inControl = document.activeElement !== null && document.activeElement !== document.body;
    if ((event.key === "Backspace" || event.key === "Delete") && !inControl && design) {
      event.preventDefault();
      removeDesign();
    }
  });
  backend.onFileDrop({
    hover: (active) => stage.classList.toggle("drop-target", active),
    drop: (path) => {
      if (!element<HTMLDialogElement>("confirm").open) void openDesign(path);
    },
  });
  element<HTMLButtonElement>("remove").addEventListener("click", removeDesign);
  element<HTMLButtonElement>("undo").addEventListener("click", () => void undoRemove());
  jobChanged = initSending(profile, () => sendable);
}

start().catch((error: unknown) => fail(`The app could not start: ${String(error)}`));
