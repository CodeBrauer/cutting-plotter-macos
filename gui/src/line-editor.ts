/** Sliders for the lines through the weeding frame, one per line. */
import { t } from "./i18n";

const MAX_LINES = 8;
const MIN_PERCENT = 1;
const MAX_PERCENT = 99;

export interface LineEditor {
  /** Percentages from the top of the design. */
  positions(): number[];
}

/** `changed` is called for added and removed lines. Sliders send input events. */
export function initLineEditor(changed: () => void): LineEditor {
  const list = document.getElementById("lines")!;
  const addButton = document.getElementById("add-line") as HTMLButtonElement;
  let positions = [50];

  function row(position: number, index: number): HTMLElement {
    const item = document.createElement("div");
    item.className = "line-row";

    const track = document.createElement("div");
    track.className = "slider";
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = String(MIN_PERCENT);
    slider.max = String(MAX_PERCENT);
    slider.value = String(position);
    slider.setAttribute("aria-label", t("cutting.line-position", { number: index + 1 }));
    track.append(slider);

    const value = document.createElement("span");
    value.className = "line-value";
    const update = () => {
      value.textContent = `${slider.value} %`;
      const share = (slider.valueAsNumber - MIN_PERCENT) / (MAX_PERCENT - MIN_PERCENT);
      slider.style.setProperty("--fill", String(share));
    };
    slider.addEventListener("input", () => {
      positions[index] = slider.valueAsNumber;
      update();
    });
    update();

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove small";
    remove.textContent = "×";
    remove.setAttribute("aria-label", t("cutting.line-remove", { number: index + 1 }));
    remove.disabled = positions.length === 1;
    remove.addEventListener("click", () => {
      positions.splice(index, 1);
      render();
      changed();
    });

    item.append(track, value, remove);
    return item;
  }

  function render(): void {
    list.replaceChildren(...positions.map(row));
    addButton.disabled = positions.length >= MAX_LINES;
  }

  /** The middle of the widest piece that is not divided yet. */
  function nextPosition(): number {
    const edges = [0, ...positions, 100].sort((a, b) => a - b);
    let widest = 0;
    for (let i = 1; i < edges.length - 1; i++) {
      if (edges[i + 1]! - edges[i]! > edges[widest + 1]! - edges[widest]!) widest = i;
    }
    return Math.round((edges[widest]! + edges[widest + 1]!) / 2);
  }

  addButton.addEventListener("click", () => {
    positions = [...positions, nextPosition()].sort((a, b) => a - b);
    render();
    changed();
  });
  render();

  return { positions: () => [...positions] };
}
