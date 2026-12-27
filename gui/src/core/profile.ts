/** Reads the machine profile, devices/<name>/profile.env. */

export interface MachineProfile {
  deviceName: string;
  cupsQueue: string;
  unitsPerMm: number;
  cuttingWidthMm: number;
  defaultRotate: Rotation;
  usbVendorId: number;
  usbProductId: number;
}

export const ROTATIONS = [0, 90, 180, 270] as const;
export type Rotation = (typeof ROTATIONS)[number];

const ASSIGNMENT = /^([A-Z_]+)=(?:"([^"]*)"|(\S*))/gm;

export function parseProfile(text: string): MachineProfile {
  const values = new Map<string, string>();
  for (const [, key, quoted, bare] of text.matchAll(ASSIGNMENT)) {
    values.set(key!, quoted ?? bare ?? "");
  }

  const read = (key: string): string => {
    const value = values.get(key);
    if (!value) throw new Error(`Machine profile has no ${key}`);
    return value;
  };
  const readPositive = (key: string): number => {
    const value = Number(read(key));
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Machine profile has an invalid ${key}: ${read(key)}`);
    }
    return value;
  };

  const defaultRotate = ROTATIONS.find((r) => String(r) === read("DEFAULT_ROTATE"));
  if (defaultRotate === undefined) {
    throw new Error(`Machine profile has an invalid DEFAULT_ROTATE: ${read("DEFAULT_ROTATE")}`);
  }

  const unitsPerMm = readPositive("UNITS_PER_MM");
  return {
    deviceName: read("DEVICE_NAME"),
    cupsQueue: read("CUPS_QUEUE"),
    unitsPerMm,
    cuttingWidthMm: readPositive("MAX_CROSSFEED_UNITS") / unitsPerMm,
    defaultRotate,
    usbVendorId: readPositive("USB_VENDOR_ID"),
    usbProductId: readPositive("USB_PRODUCT_ID"),
  };
}
