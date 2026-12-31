/** Everything Tauri does for the interface. Only this module and app-menu.ts know about it. */
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import type { MachineProfile } from "./core/profile";
import type { QueueReport } from "./core/queue";

export { installMenu } from "./app-menu";

export interface Setup {
  profile: string;
  jobPath: string;
  hasVpype: boolean;
  hasPython: boolean;
  /** Installs whatever is missing, to be run in Terminal. */
  setupCommand: string;
}

/** What failing calls throw. Matches Error in error.rs. */
export interface BackendError {
  code:
    | "not-svg" | "unreadable-file" | "plot" | "devices-not-listed" | "device-not-offered"
    | "queue-not-changed" | "queue-not-idle" | "print-center" | "unexpected";
  detail: string;
}

export interface BuildResult {
  exitCode: number;
  hpgl: string | null;
  message: string;
}

export const loadSetup = () => invoke<Setup>("load_setup");

export const readSvg = (path: string) => invoke<string>("read_svg", { path });

export const buildJob = (input: string, options: string[]) =>
  invoke<BuildResult>("build_job", { input, options });

export const sendJob = (hpgl: string, areaTest: boolean) =>
  invoke<void>("send_job", { hpgl, areaTest });

export const queueReport = (profile: MachineProfile) =>
  invoke<QueueReport>("queue_report", { queue: profile.cupsQueue });

/** Asks the USB printers for their names, so only call it when the user wants the list. */
export const listDevices = (profile: MachineProfile) =>
  invoke<string[]>("list_devices", { queue: profile.cupsQueue });

/** Accepts only a device from the latest list. */
export const chooseDevice = (profile: MachineProfile, uri: string) =>
  invoke<void>("choose_device", { queue: profile.cupsQueue, uri });

export const openPrintCenter = () => invoke<void>("open_print_center");

export const chooseSvg = () =>
  open({ multiple: false, directory: false, filters: [{ name: "SVG", extensions: ["svg"] }] });

export function onFileDrop(handlers: {
  hover: (active: boolean) => void;
  drop: (path: string) => void;
}): void {
  void getCurrentWebview().onDragDropEvent(({ payload }) => {
    handlers.hover(payload.type === "enter" || payload.type === "over");
    if (payload.type === "drop" && payload.paths[0]) handlers.drop(payload.paths[0]);
  });
}
