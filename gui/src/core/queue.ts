/** Interprets what CUPS and the USB registry say about the plotter. */

export interface QueueReport {
  /** Output of `lpoptions -p <queue>`, empty when the queue does not exist. */
  options: string;
  waitingJobs: number;
  /** The connected USB devices as listed by `ioreg`. */
  usbDevices: string;
}

export interface UsbDevice {
  vendor: string;
  product: string;
  serial: string | null;
}

export type QueueState = "missing" | "stopped" | "disconnected" | "busy" | "ready";

/** IPP printer-state. Numeric because CUPS localises its wording. */
const IPP_PROCESSING = "4";
const IPP_STOPPED = "5";

const SERIAL_KEYS = ["USB Serial Number", "kUSBSerialNumberString"];

/** Reads a CUPS URI such as `usb://vendor/product?serial=123`. */
export function parseDeviceUri(uri: string): UsbDevice | null {
  const [, vendor, product, query = ""] = /^usb:\/\/([^/?]*)\/([^?]*)(?:\?(.*))?$/.exec(uri) ?? [];
  if (vendor === undefined || product === undefined) return null;
  const serial = /(?:^|&)serial=([^&]+)/.exec(query)?.[1];
  return {
    vendor: decodeURIComponent(vendor),
    product: decodeURIComponent(product),
    serial: serial === undefined ? null : decodeURIComponent(serial),
  };
}

/** Whether the device the queue points to is among the connected ones. */
function isConnected(options: string, usbDevices: string): boolean {
  const uri = /(?:^|\s)device-uri='?([^\s']+)/.exec(options)?.[1];
  const wanted = uri === undefined ? null : parseDeviceUri(uri);
  if (!wanted) return false;
  return usbDevices.split("+-o ").some((entry) => {
    const texts = [...entry.matchAll(/"([^"]+)" = "(.*)"$/gm)];
    const has = (key: string, value: string) =>
      texts.some(([, name, text]) => name === key && text!.trim() === value.trim());
    if (!has("USB Vendor Name", wanted.vendor) || !has("USB Product Name", wanted.product)) {
      return false;
    }
    // The key depends on the macOS version. Without a serial number the names decide.
    const serials = texts.filter(([, name]) => SERIAL_KEYS.includes(name!));
    return (
      wanted.serial === null || serials.length === 0 ||
      SERIAL_KEYS.some((key) => has(key, wanted.serial!))
    );
  });
}

export function queueState({ options, waitingJobs, usbDevices }: QueueReport): QueueState {
  const state = /(?:^|\s)printer-state=(\d+)/.exec(options)?.[1];
  if (!state) return "missing";
  if (state === IPP_STOPPED) return "stopped";
  if (!isConnected(options, usbDevices)) return "disconnected";
  if (state === IPP_PROCESSING || waitingJobs > 0) return "busy";
  return "ready";
}
