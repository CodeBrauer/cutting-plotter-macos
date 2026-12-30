import { describe, expect, it } from "vitest";
import { parseDeviceUri, queueState } from "./queue";

const URI = "usb://wch.cn/USB2.0%20To%20Serial%20Port?serial=WCH454545TS2";
const options = (state: number, uri = URI) =>
  `copies=1 device-uri=${uri} printer-info='VEVOR SK-720L (HPGL raw)' printer-state=${state} ` +
  "printer-state-change-time=1796560679 printer-state-reasons=none";

const usbDevice = (vendor: string, product: string, serial = "") => `\
+-o ${product}@01100000  <class IOUSBHostDevice, id 0x1>
    {
      "idVendor" = 1155
      "USB Vendor Name" = "${vendor}"
      "USB Product Name" = "${product}"
${serial}
    }

`;
const PRODUCT = "USB2.0 To Serial Port";
const SERIAL = '      "USB Serial Number" = "WCH454545TS2"';
const OTHER_SERIAL = '      "USB Serial Number" = "WCH454545TS"';
const KEYBOARD = usbDevice("Apple", "Keyboard");
const PLOTTER = KEYBOARD + usbDevice("wch.cn", PRODUCT, SERIAL);

describe("queue state", () => {
  it.each([
    ["no queue", { options: "", waitingJobs: 0, usbDevices: PLOTTER }, "missing"],
    ["idle", { options: options(3), waitingJobs: 0, usbDevices: PLOTTER }, "ready"],
    ["processing", { options: options(4), waitingJobs: 1, usbDevices: PLOTTER }, "busy"],
    ["idle with a waiting job", { options: options(3), waitingJobs: 1, usbDevices: PLOTTER }, "busy"],
    ["unplugged", { options: options(3), waitingJobs: 0, usbDevices: KEYBOARD }, "disconnected"],
    ["stopped", { options: options(5), waitingJobs: 2, usbDevices: PLOTTER }, "stopped"],
    ["stopped and unplugged", { options: options(5), waitingJobs: 0, usbDevices: KEYBOARD }, "stopped"],
  ])("%s", (_, report, expected) => {
    expect(queueState(report)).toBe(expected);
  });
});

describe("connection", () => {
  const NO_SERIAL = "usb://wch.cn/USB2.0%20To%20Serial%20Port";

  it.each([
    ["same serial number", URI, PLOTTER, "ready"],
    ["serial number under its newer key", URI,
      usbDevice("wch.cn", PRODUCT, '      "kUSBSerialNumberString" = "WCH454545TS2"'), "ready"],
    ["another serial number", URI, usbDevice("wch.cn", PRODUCT, OTHER_SERIAL), "disconnected"],
    ["device that reports no serial number", URI, usbDevice("wch.cn", PRODUCT), "ready"],
    ["URI without a serial number", NO_SERIAL, PLOTTER, "ready"],
    ["URI with a location only", `${NO_SERIAL}?location=1100000`, PLOTTER, "ready"],
    ["names of two different devices", URI,
      usbDevice("wch.cn", "Hub") + usbDevice("Apple", PRODUCT, SERIAL), "disconnected"],
    ["no USB devices", URI, "", "disconnected"],
    ["queue for a network printer", "ipp://printer.local/ipp", PLOTTER, "disconnected"],
  ])("%s", (_, uri, usbDevices, expected) => {
    expect(queueState({ options: options(3, uri), waitingJobs: 0, usbDevices })).toBe(expected);
  });
});

describe("device URI", () => {
  it("decodes the names", () => {
    expect(parseDeviceUri(URI)).toEqual({ vendor: "wch.cn", product: PRODUCT, serial: "WCH454545TS2" });
    expect(parseDeviceUri("usb://A%2FB/C%26D?location=1&serial=1%202")).toEqual({
      vendor: "A/B", product: "C&D", serial: "1 2",
    });
  });

  it("knows only USB devices", () => {
    expect(parseDeviceUri("ipp://printer.local/ipp")).toBeNull();
  });
});
