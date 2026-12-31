/** The macOS menu bar. Its own entries press the controls of the window. */
import { invoke } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { t } from "./i18n";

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
      { item: { About: null }, text: t("menu.about") },
      { item: "Separator" },
      { item: "Services", text: t("menu.services") },
      { item: "Separator" },
      { item: "Hide", text: t("menu.hide") },
      { item: "HideOthers", text: t("menu.hide-others") },
      { item: "ShowAll", text: t("menu.show-all") },
      { item: "Separator" },
      { item: "Quit", text: t("menu.quit") },
    ],
  });
  const file = await Submenu.new({
    text: t("menu.file"),
    items: [
      await press(t("design.open"), "#open", "Cmd+O"),
      // Without a shortcut here, as ⌫ also has to work in number fields.
      await press(t("menu.remove-design"), "#remove"),
      await press(t("menu.undo-remove"), "#undo"),
      await separator(),
      await press(t("actions.cut"), "#cut", "Cmd+P"),
      await separator(),
      await PredefinedMenuItem.new({ item: "CloseWindow", text: t("menu.close-window") }),
    ],
  });
  const edit = await Submenu.new({
    text: t("menu.edit"),
    items: [
      { item: "Undo", text: t("menu.undo") },
      { item: "Redo", text: t("menu.redo") },
      { item: "Separator" },
      { item: "Cut", text: t("menu.cut") },
      { item: "Copy", text: t("menu.copy") },
      { item: "Paste", text: t("menu.paste") },
      { item: "SelectAll", text: t("menu.select-all") },
    ],
  });
  const view = await Submenu.new({
    text: t("menu.view"),
    items: [
      await press(t("menu.whole-width"), '[name="zoom"][value="roll"]', "Cmd+1"),
      await press(t("menu.zoom-to-job"), '[name="zoom"][value="job"]', "Cmd+2"),
      await separator(),
      await press(t("menu.simulation"), "#play"),
      await separator(),
      await PredefinedMenuItem.new({ item: "Fullscreen", text: t("menu.full-screen") }),
    ],
  });
  const plotter = await Submenu.new({
    text: t("plotter.title"),
    items: [await press(t("actions.print-center"), "#print-center"), await press(t("menu.set-up"), "#open-setup")],
  });
  const windows = await Submenu.new({
    text: t("menu.window"),
    items: [{ item: "Minimize", text: t("menu.minimize") }, { item: "Maximize", text: t("menu.zoom") }],
  });
  const help = await Submenu.new({
    text: t("menu.help"),
    items: [
      await website(t("menu.documentation"), "documentation"),
      await website(t("menu.report-issue"), "issues"),
      await separator(),
      await website(t("menu.repository"), "repository"),
    ],
  });

  const menu = await Menu.new({ items: [app, file, edit, view, plotter, windows, help] });
  await menu.setAsAppMenu();
  await windows.setAsWindowsMenuForNSApp();
  await help.setAsHelpMenuForNSApp();
}
