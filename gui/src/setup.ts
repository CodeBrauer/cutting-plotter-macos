/** Finds out what is missing on this Mac and shows the one command that adds it. */
import * as backend from "./backend";
import { queueState } from "./core/queue";
import type { MachineProfile } from "./core/profile";
import { t } from "./i18n";

const POLL_MS = 2000;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Copies the text of the element named in data-copy, or selects it if that fails. */
export function initCopyButtons(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => {
    const source = element(button.dataset.copy!);
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(source.textContent ?? "").then(
        () => {
          button.textContent = t("common.copied");
          setTimeout(() => (button.textContent = t("common.copy")), POLL_MS);
        },
        () => getSelection()?.selectAllChildren(source),
      );
    });
  });
}

function mark(id: string, present: boolean): void {
  element(id).dataset.present = String(present);
  element(id).querySelector("output")!.textContent = t(present ? "setup.ready" : "setup.missing");
}

/**
 * Opens the setup window if anything is missing. Calls toolsReady once designs
 * can be converted, which works without the print queue.
 */
export async function initSetup(profile: MachineProfile, toolsReady: () => void): Promise<void> {
  const dialog = element<HTMLDialogElement>("setup");
  const button = element<HTMLButtonElement>("open-setup");
  let hasTools = false;
  let polling = false;

  async function check(): Promise<boolean> {
    const [{ hasPython, hasVpype }, report] = await Promise.all([
      backend.loadSetup(),
      backend.queueReport(profile),
    ]);
    const hasQueue = queueState(report) !== "missing";
    const complete = hasPython && hasVpype && hasQueue;
    mark("setup-python", hasPython);
    mark("setup-vpype", hasVpype);
    mark("setup-queue", hasQueue);
    element("setup-todo").hidden = complete;
    element("setup-done").hidden = !complete;
    button.hidden = complete;
    if (!hasTools) element("queue-label").textContent = t("plotter.setup-needed");
    if (hasPython && hasVpype && !hasTools) {
      hasTools = true;
      toolsReady();
    }
    return complete;
  }

  async function open(): Promise<void> {
    if (!dialog.open) dialog.showModal();
    if (polling) return;
    polling = true;
    while (dialog.open) {
      await check().catch(console.error);
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
    polling = false;
  }

  button.addEventListener("click", () => void open());
  if (!(await check())) void open();
}
