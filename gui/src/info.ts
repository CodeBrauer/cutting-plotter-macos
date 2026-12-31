/** Shows the explanation of an option next to its info button. */
import type { MessageKey } from "./core/message";
import { t } from "./i18n";

const GAP_PX = 12;
const EDGE_PX = 8;

export function initInfoBubbles(): void {
  const bubble = document.getElementById("info-bubble")!;
  let owner: HTMLElement | null = null;

  function show(button: HTMLElement): void {
    owner = button;
    bubble.textContent = t(button.dataset.info as MessageKey);
    bubble.showPopover();
    const anchor = button.getBoundingClientRect();
    const { width, height } = bubble.getBoundingClientRect();
    const middle = anchor.top + anchor.height / 2;
    const top = Math.min(Math.max(middle - height / 2, EDGE_PX), innerHeight - height - EDGE_PX);
    const left = Math.min(anchor.right + GAP_PX, innerWidth - width - EDGE_PX);
    bubble.style.top = `${top}px`;
    bubble.style.left = `${left}px`;
    bubble.style.setProperty("--arrow", `${middle - top}px`);
  }

  function hide(): void {
    owner = null;
    bubble.hidePopover();
  }

  for (const button of document.querySelectorAll<HTMLElement>("[data-info]")) {
    button.setAttribute("aria-describedby", bubble.id);
    button.addEventListener("pointerenter", () => show(button));
    button.addEventListener("focus", () => show(button));
    button.addEventListener("click", () => show(button));
    button.addEventListener("blur", hide);
    button.addEventListener("pointerleave", () => {
      if (document.activeElement !== button) hide();
    });
  }
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && owner) hide();
  });
  document.getElementById("settings")!.addEventListener("scroll", () => {
    if (owner) hide();
  });
}
