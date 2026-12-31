/** Play button and slider that run through the job in the preview. */
import type { Segment } from "./core/hpgl";
import { simulate, type Moment, type Simulation } from "./core/simulate";
import { t } from "./i18n";

/** Real speed is set on the plotter's panel and unknown here, so this is a time lapse. */
const UNITS_PER_SECOND = 12000;
const MIN_SECONDS = 3;
const MAX_SECONDS = 25;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface Player {
  /** Starts over with a new job. */
  load(segments: Segment[]): void;
  /** The moment to draw, null while the finished job is shown. */
  current(): Moment | null;
}

export function initPlayer(changed: () => void): Player {
  const button = element<HTMLButtonElement>("play");
  const slider = element<HTMLInputElement>("progress");
  let simulation: Simulation | null = null;
  let progress = 1;
  let playing = false;
  let lastFrame = 0;

  function update(value: number): void {
    progress = Math.min(value, 1);
    slider.value = String(progress);
    slider.style.setProperty("--fill", String(progress));
    slider.setAttribute("aria-valuetext", `${Math.round(progress * 100)} %`);
    element("progress-label").textContent = simulation ? `${Math.round(progress * 100)} %` : "";
    changed();
  }

  function setPlaying(value: boolean): void {
    playing = value;
    button.classList.toggle("playing", value);
    button.setAttribute("aria-label", t(value ? "simulation.pause" : "simulation.play"));
    if (value) {
      lastFrame = performance.now();
      requestAnimationFrame(step);
    }
  }

  function step(now: number): void {
    if (!playing || !simulation) return;
    const seconds = Math.min(
      Math.max(simulation.distance / UNITS_PER_SECOND, MIN_SECONDS),
      MAX_SECONDS,
    );
    // The first frame can carry a time slightly before the click.
    const passed = Math.max(now - lastFrame, 0) / 1000;
    lastFrame = now;
    update(progress + passed / seconds);
    if (progress >= 1) setPlaying(false);
    else requestAnimationFrame(step);
  }

  button.addEventListener("click", () => {
    if (!playing && progress >= 1) update(0);
    setPlaying(!playing);
  });
  slider.addEventListener("input", () => {
    setPlaying(false);
    update(slider.valueAsNumber);
  });

  return {
    load(segments) {
      setPlaying(false);
      simulation = segments.length > 0 ? simulate(segments) : null;
      button.disabled = slider.disabled = simulation === null;
      update(1);
    },
    current: () => (simulation && progress < 1 ? simulation.at(progress) : null),
  };
}
