/** The only module that knows about Tauri. */
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";

export interface Setup {
  profile: string;
  jobPath: string;
  hasVpype: boolean;
  hasPython: boolean;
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
