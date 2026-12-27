/** Scrolling over a focused number field changes its value. */

const DEFAULT_STEP = 1;
/** Trackpads send many small movements, this much counts as one step. */
const PIXELS_PER_STEP = 16;
const DECIMALS = 2;

/** Only WebKit tells whether the system reverses the scroll direction. */
type DirectedWheelEvent = WheelEvent & { webkitDirectionInvertedFromDevice?: boolean };

function change(input: HTMLInputElement, steps: number): void {
  const step = Number(input.dataset.wheelStep ?? DEFAULT_STEP);
  const min = input.min === "" ? -Infinity : Number(input.min);
  const max = input.max === "" ? Infinity : Number(input.max);
  const current = Number.isNaN(input.valueAsNumber) ? 0 : input.valueAsNumber;
  const next = Math.min(Math.max(current + steps * step, min), max);
  const value = String(Number(next.toFixed(DECIMALS)));
  if (value === input.value) return;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function initNumberWheel(form: HTMLFormElement): void {
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="number"]')) {
    let travelled = 0;
    input.addEventListener("focus", () => (travelled = 0));
    input.addEventListener(
      "wheel",
      (event: DirectedWheelEvent) => {
        if (document.activeElement !== input) return;
        event.preventDefault();
        // Moving the fingers or the wheel up increases the value.
        const up = event.webkitDirectionInvertedFromDevice ? event.deltaY : -event.deltaY;
        // A change of direction counts at once.
        if (up * travelled < 0) travelled = 0;
        travelled += up;
        if (Math.abs(travelled) < PIXELS_PER_STEP) return;
        // One step per event, or a single notch of a mouse wheel would skip values.
        change(input, Math.sign(travelled));
        travelled = 0;
      },
      { passive: false },
    );
  }
}
