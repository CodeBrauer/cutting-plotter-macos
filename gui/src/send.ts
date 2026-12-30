/** Queue status, confirmation and sending. */
import * as backend from "./backend";
import { initDeviceChoice } from "./devices";
import { queueState, type QueueState } from "./core/queue";
import type { MachineProfile } from "./core/profile";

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
      return "Checking the plotter…";
    case "unknown":
      return "Plotter status unavailable";
    case "missing":
      return "Plotter not set up";
    case "stopped":
      return "Queue stopped";
    case "disconnected":
      return "Plotter not connected";
    case "busy":
      return waiting > 1 ? `Transferring, ${waiting} jobs waiting` : "Transferring";
    case "ready":
      return "Plotter ready";
  }
}

function hint({ state, waiting }: Status): string {
  switch (state) {
    case "missing":
      return "Create the print queue once, with the plotter connected.";
    case "stopped":
      return "A transfer failed. This clears the queue, so the backlog is not cut, and resumes it:";
    case "disconnected":
      return waiting > 0
        ? `${waiting} waiting, cut as soon as the plotter is connected. Cancel in Print Center if unwanted.`
        : "Switch it on and check the USB cable. If that does not help, choose it yourself.";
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
    element("queue-label").textContent = sending ? "Sending…" : label(status);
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
      const text = areaTest
        ? "Area test sent. The plotter traces the outline with the blade up."
        : "Job sent. The app cannot see when the plotter has finished cutting.";
      outcome = { text, failed: false };
    } catch (error) {
      outcome = { text: `Not sent. ${String(error)}`, failed: true };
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
      outcome = { text: String(error), failed: true };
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
