/** Interprets what CUPS and the USB registry say about the plotter. */

export interface QueueReport {
  /** Output of `lpoptions -p <queue>`, empty when the queue does not exist. */
  options: string;
  waitingJobs: number;
  connected: boolean;
}

export type QueueState = "missing" | "stopped" | "disconnected" | "busy" | "ready";

/** IPP printer-state. Numeric because CUPS localises its wording. */
const IPP_PROCESSING = "4";
const IPP_STOPPED = "5";

export function queueState({ options, waitingJobs, connected }: QueueReport): QueueState {
  const state = /(?:^|\s)printer-state=(\d+)/.exec(options)?.[1];
  if (!state) return "missing";
  if (state === IPP_STOPPED) return "stopped";
  if (!connected) return "disconnected";
  if (state === IPP_PROCESSING || waitingJobs > 0) return "busy";
  return "ready";
}
