/** Queue status, confirmation and sending. */
import * as backend from "./backend";
import { initDeviceChoice } from "./devices";
import { queueState, type QueueState } from "./core/queue";
import type { MachineProfile } from "./core/profile";
import { describeError } from "./errors";
import { t } from "./i18n";

const POLL_MS = 2000;

/** What the confirmation shows and what is sent. */
export interface Job {
  hpgl: string;
  fileName: string;
  size: string;
  changes: string[];
  warnings: string[];
}

interface Outcome {
  text: string;
  failed: boolean;
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Status {
  state: QueueState | "checking" | "unknown";
  waiting: number;
}

function label({ state, waiting }: Status): string {
  switch (state) {
    case "checking":
      return t("plotter.checking");
    case "unknown":
      return t("plotter.unknown");
    case "missing":
      return t("plotter.missing");
    case "stopped":
      return t("plotter.stopped");
    case "disconnected":
      return t("plotter.disconnected");
    case "busy":
      return waiting > 1 ? t("plotter.busy-waiting", { count: waiting }) : t("plotter.busy");
    case "ready":
      return t("plotter.ready");
  }
}

function hint({ state, waiting }: Status): string {
  switch (state) {
    case "missing":
      return t("plotter.missing-hint");
    case "stopped":
      return t("plotter.stopped-hint");
    case "disconnected":
      return waiting > 0
        ? t("plotter.disconnected-waiting", { count: waiting })
        : t("plotter.disconnected-hint");
    default:
      return "";
  }
}

function fillList(id: string, texts: string[]): void {
  const list = element(id);
  list.hidden = texts.length === 0;
  list.replaceChildren(
    ...texts.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
}

/** Returns a function to call whenever the current job changes. */
export function initSending(profile: MachineProfile, currentJob: () => Job | null): () => void {
  const cut = element<HTMLButtonElement>("cut");
  const openDevices = element<HTMLButtonElement>("open-devices");
  const dialog = element<HTMLDialogElement>("confirm");
  element("queue-command").textContent =
    `cancel -a ${profile.cupsQueue} && cupsenable ${profile.cupsQueue}`;
  let status: Status = { state: "checking", waiting: 0 };
  let sending = false;
  let outcome: Outcome | null = null;

  function render(): void {
    element("queue").dataset.state = sending ? "busy" : status.state;
    element("queue-label").textContent = sending ? t("plotter.sending") : label(status);
    const fault = hint(status);
    // Instructions for a fault come first, and "sent" would contradict them.
    if (fault && !outcome?.failed) outcome = null;
    element("queue-hint").textContent = [fault, outcome?.text].filter(Boolean).join("\n");
    element("queue-fix").hidden = status.state !== "stopped";
    element("open-setup").hidden = status.state !== "missing";
    openDevices.hidden = status.state !== "disconnected";
    // A waiting job would start on the chosen device at once.
    openDevices.disabled = sending || status.waiting > 0;
    cut.disabled = sending || status.state !== "ready" || currentJob() === null;
  }

  async function refresh(): Promise<void> {
    try {
      const report = await backend.queueReport(profile);
      status = { state: queueState(report), waiting: report.waitingJobs };
    } catch {
      status = { state: "unknown", waiting: 0 };
    }
    render();
  }

  async function poll(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    if (!document.hidden) await refresh();
    void poll();
  }

  async function send(areaTest: boolean): Promise<void> {
    const job = currentJob();
    if (job === null || sending) return;
    sending = true;
    outcome = null;
    render();
    try {
      await backend.sendJob(job.hpgl, areaTest);
      // CUPS only knows about the transfer, not about the blade.
      const text = t(areaTest ? "plotter.area-test-sent" : "plotter.job-sent");
      outcome = { text, failed: false };
    } catch (error) {
      outcome = { text: `${t("plotter.not-sent")} ${describeError(error)}`, failed: true };
    }
    sending = false;
    await refresh();
  }

  cut.addEventListener("click", () => {
    const job = currentJob();
    if (job === null) return;
    outcome = null;
    render();
    element("confirm-file").textContent = job.fileName;
    element("confirm-size").textContent = job.size;
    fillList("confirm-changes", job.changes);
    fillList("confirm-warnings", job.warnings);
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "cut") void send(false);
    if (dialog.returnValue === "area-test") void send(true);
  });
  element("print-center").addEventListener("click", () => {
    backend.openPrintCenter().catch((error: unknown) => {
      outcome = { text: describeError(error), failed: true };
      render();
    });
  });

  initDeviceChoice(profile, () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh();
  });
  render();
  void refresh();
  void poll();
  return () => {
    outcome = null;
    render();
  };
}
