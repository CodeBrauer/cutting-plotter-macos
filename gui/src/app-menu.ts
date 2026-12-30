/** The macOS menu bar. Its own entries press the controls of the window. */
import { invoke } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";

/** Matches Website in main.rs. */
type Website = "documentation" | "issues" | "repository";
type Control = HTMLButtonElement | HTMLInputElement;

const separator = () => PredefinedMenuItem.new({ item: "Separator" });
const dialogIsOpen = () => document.querySelector("dialog[open]") !== null;

/** An entry that presses a control and is available whenever the control is. */
async function press(text: string, selector: string, accelerator?: string): Promise<MenuItem> {
  const control = document.querySelector<Control>(selector);
  if (!control) throw new Error(`No control for the menu entry ${text}`);
  const available = () => !control.disabled && !control.hidden;
  const item = await MenuItem.new({
    text,
    accelerator,
    enabled: available(),
    action: () => {
      if (!dialogIsOpen() && available()) control.click();
    },
  });
  const sync = () => void item.setEnabled(available());
  new MutationObserver(sync).observe(control, { attributeFilter: ["disabled", "hidden"] });
  sync();
  return item;
}

const website = (text: string, page: Website) =>
  MenuItem.new({
    text,
    action: () => void invoke("open_website", { page }).catch(console.error),
  });

export async function installMenu(): Promise<void> {
  const app = await Submenu.new({
    text: "Cutting Plotter",
    items: [
      { item: { About: null } },
      { item: "Separator" },
      { item: "Services" },
      { item: "Separator" },
      { item: "Hide" },
      { item: "HideOthers" },
      { item: "ShowAll" },
      { item: "Separator" },
      { item: "Quit" },
    ],
  });
  const file = await Submenu.new({
    text: "File",
    items: [
      await press("Open SVG…", "#open", "Cmd+O"),
      // Without a shortcut here, as ⌫ also has to work in number fields.
      await press("Remove Design", "#remove"),
      await press("Undo Remove", "#undo"),
      await separator(),
      await press("Cut…", "#cut", "Cmd+P"),
      await separator(),
      await PredefinedMenuItem.new({ item: "CloseWindow" }),
    ],
  });
  const edit = await Submenu.new({
    text: "Edit",
    items: [
      { item: "Undo" },
      { item: "Redo" },
      { item: "Separator" },
      { item: "Cut" },
      { item: "Copy" },
      { item: "Paste" },
      { item: "SelectAll" },
    ],
  });
  const view = await Submenu.new({
    text: "View",
    items: [
      await press("Whole Width", '[name="zoom"][value="roll"]', "Cmd+1"),
      await press("Zoom to Job", '[name="zoom"][value="job"]', "Cmd+2"),
      await separator(),
      await press("Play or Pause Simulation", "#play"),
      await separator(),
      await PredefinedMenuItem.new({ item: "Fullscreen" }),
    ],
  });
  const plotter = await Submenu.new({
    text: "Plotter",
    items: [await press("Print Center", "#print-center"), await press("Set Up…", "#open-setup")],
  });
  const windows = await Submenu.new({
    text: "Window",
    items: [{ item: "Minimize" }, { item: "Maximize" }],
  });
  const help = await Submenu.new({
    text: "Help",
    items: [
      await website("Documentation", "documentation"),
      await website("Report an Issue", "issues"),
      await separator(),
      await website("GitHub Repository", "repository"),
    ],
  });

  const menu = await Menu.new({ items: [app, file, edit, view, plotter, windows, help] });
  await menu.setAsAppMenu();
  await windows.setAsWindowsMenuForNSApp();
  await help.setAsHelpMenuForNSApp();
}
