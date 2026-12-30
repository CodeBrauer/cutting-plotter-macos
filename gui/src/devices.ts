/** Lets the user point the print queue to one of the connected USB printers. */
import * as backend from "./backend";
import type { MachineProfile } from "./core/profile";
import { parseDeviceUri } from "./core/queue";

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function deviceItem(uri: string): HTMLLIElement {
  const device = parseDeviceUri(uri);
  const input = document.createElement("input");
  input.type = "radio";
  input.name = "device";
  input.value = uri;
  const label = document.createElement("label");
  label.className = "check";
  label.append(input, ` ${device?.product || uri}`);
  const detail = document.createElement("span");
  detail.className = "hint";
  detail.textContent = [device?.vendor, device?.serial].filter(Boolean).join(" · ");
  const item = document.createElement("li");
  item.append(label, detail);
  return item;
}

/** Calls changed once the queue points to another device. */
export function initDeviceChoice(profile: MachineProfile, changed: () => void): void {
  const dialog = element<HTMLDialogElement>("devices");
  const list = element("device-list");
  const status = element("devices-status");
  const refresh = element<HTMLButtonElement>("refresh-devices");
  const use = element<HTMLButtonElement>("use-device");
  let working = false;

  const selected = () => list.querySelector<HTMLInputElement>("input:checked")?.value;

  function render(): void {
    list.hidden = list.childElementCount === 0;
    refresh.disabled = working;
    use.disabled = working || selected() === undefined;
  }

  /** Runs one request at a time and shows its message, or why it failed. */
  async function run(progress: string, request: () => Promise<string>): Promise<void> {
    if (working) return;
    working = true;
    status.textContent = progress;
    render();
    try {
      status.textContent = await request();
    } catch (error) {
      status.textContent = String(error);
    }
    working = false;
    render();
  }

  const load = () =>
    run("Looking for USB printers…", async () => {
      list.replaceChildren();
      render();
      const uris = await backend.listDevices(profile);
      list.replaceChildren(...uris.map(deviceItem));
      return uris.length > 0
        ? ""
        : "No USB printer found. Switch the plotter on, check the USB cable and refresh.";
    });

  element("open-devices").addEventListener("click", () => {
    dialog.showModal();
    void load();
  });
  refresh.addEventListener("click", () => void load());
  list.addEventListener("change", render);
  use.addEventListener("click", () => {
    const uri = selected();
    if (uri === undefined) return;
    void run("Changing the print queue…", async () => {
      await backend.chooseDevice(profile, uri);
      dialog.close();
      changed();
      return "";
    });
  });
}
