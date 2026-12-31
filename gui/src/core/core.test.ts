import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobBox, parseHpgl, type Point } from "./hpgl";
import { toMaterial, plotRotation, TURNS } from "./material";
import { parseProfile } from "./profile";
import { buildOptions, defaultSettings, describeChanges, type JobSettings } from "./settings";

const REPO = resolve(import.meta.dirname, "../../..");
const FIXTURES = join(REPO, "tests/fixtures");
const UNITS_PER_MM = 40;

const fixture = (name: string) => parseHpgl(readFileSync(join(FIXTURES, `${name}.hpgl`), "utf8"));

/** Everything the blade cuts, without the alignment cut every job starts with. */
function cutPaths(name: string): Point[][] {
  return fixture(name)
    .filter((s) => s.penDown)
    .map((s) => s.points.map((p) => toMaterial(p, UNITS_PER_MM)))
    .filter((points) => points.length > 2);
}

function corners(points: Point[]): string[] {
  const minX = Math.min(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  return [...new Set(points.map((p) => `${p.x - minX},${p.y - minY}`))].sort();
}

describe("orientation on the material", () => {
  // The outline drawn in tests/mirror-test-f.svg, moved to 0,0.
  const F: Point[] = [
    [0, 0], [30, 0], [30, 8], [10, 8], [10, 20],
    [25, 20], [25, 28], [10, 28], [10, 50], [0, 50],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  const mirrored = F.map(({ x, y }) => ({ x: 30 - x, y }));
  const halfTurn = F.map(({ x, y }) => ({ x: 30 - x, y: 50 - y }));

  it("shows the F as designed at 270 degrees", () => {
    expect(corners(cutPaths("f-rotate-270")[0]!)).toEqual(corners(F));
  });

  it("shows the F half-turned, not mirrored, at the default rotation", () => {
    expect(corners(cutPaths("f-default")[0]!)).toEqual(corners(halfTurn));
  });

  it("shows a mirrored job mirrored", () => {
    const upright = cutPaths("f-mirror")[0]!.map(({ x, y }) => ({ x: -x, y: -y }));
    expect(corners(upright)).toEqual(corners(mirrored));
  });

  it("extends to the left of and away from the origin", () => {
    expect(toMaterial({ x: 400, y: 800 }, UNITS_PER_MM)).toEqual({ x: -20, y: -10 });
  });
});

describe("agreement with lib/hpgl_preview.py", () => {
  let dir: string;
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "preview-")); });
  afterAll(() => rmSync(dir, { recursive: true }));

  // The area test cuts nothing, so there is nothing to draw.
  const names = readdirSync(FIXTURES)
    .map((f) => f.replace(/\.hpgl$/, ""))
    .filter((name) => fixture(name).some((s) => s.penDown));

  it.each(names)("draws %s identically", (name) => {
    const out = join(dir, `${name}.svg`);
    execFileSync(join(REPO, "lib/hpgl_preview.py"), [join(FIXTURES, `${name}.hpgl`), "-o", out], {
      stdio: "ignore",
    });
    const expected = [...readFileSync(out, "utf8").matchAll(/ d="([^"]+)"/g)].flatMap(([, d]) =>
      [...d!.matchAll(/([-\d.]+),([-\d.]+)/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) })),
    );
    const actual = fixture(name)
      .filter((s) => s.penDown)
      .flatMap((s) => s.points.map((p) => toMaterial(p, UNITS_PER_MM)));

    expect(actual.length).toBe(expected.length);
    // The preview is cropped to the job, so both differ by a constant offset.
    const dx = expected[0]!.x - actual[0]!.x;
    const dy = expected[0]!.y - actual[0]!.y;
    actual.forEach((p, i) => {
      expect(p.x + dx).toBeCloseTo(expected[i]!.x, 1);
      expect(p.y + dy).toBeCloseTo(expected[i]!.y, 1);
    });
  });
});

describe("job size", () => {
  it.each([
    ["calibration", 100, 50],
    ["f-default", 30, 50],
    ["f-rotate-0", 50, 30],
    ["f-width-60mm", 60, 100],
    ["f-source-300dpi", 9.6, 16],
    ["f-frame-5mm", 40, 60],
  ])("%s is %d x %d mm", (name, widthMm, lengthMm) => {
    const size = jobBox(fixture(name), UNITS_PER_MM);
    expect(size.widthMm).toBeCloseTo(widthMm, 1);
    expect(size.lengthMm).toBeCloseTo(lengthMm, 1);
  });

  it("is zero without any moves", () => {
    expect(jobBox(parseHpgl("IN;SP0;"), UNITS_PER_MM)).toEqual({
      fromRightMm: 0, fromFrontMm: 0, widthMm: 0, lengthMm: 0,
    });
  });

  it("knows the distance to the origin", () => {
    expect(jobBox(fixture("f-offsets"), UNITS_PER_MM)).toEqual({
      fromRightMm: 10, fromFrontMm: 20.5, widthMm: 40, lengthMm: 60,
    });
  });

  it("rejects incomplete coordinates", () => {
    expect(() => parseHpgl("PD1,2,3;")).toThrow("Odd number of coordinates");
  });
});

// Built from tests/overcut-shapes.svg with -c 3 and -c 0.
describe("overcut", () => {
  const blade = (name: string) => fixture(name).filter((s) => s.penDown).map((s) => s.points);
  const before = blade("overcut-off");
  const after = blade("overcut");
  const lengthMm = (points: Point[]) =>
    points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0) /
    UNITS_PER_MM;
  /** The outline that starts at this point, and what the overcut adds to it. */
  const outline = (x: number, y: number) => {
    const index = before.findIndex((points) => points[0]!.x === x && points[0]!.y === y);
    return { plain: before[index]!, cut: after[index]!, added: after[index]!.slice(before[index]!.length - 1) };
  };

  it("keeps every path and its order", () => {
    expect(after.map((points, i) => points.slice(0, before[i]!.length))).toEqual(before);
  });

  it("goes on along a closed curve", () => {
    const { plain, added } = outline(600, 1000);
    expect(lengthMm(added)).toBeCloseTo(3, 1);
    expect(added.slice(1, -1)).toEqual(plain.slice(1, added.length - 1));
  });

  it("passes a corner and stops within a side", () => {
    expect(outline(200, 1400).added).toEqual([
      { x: 200, y: 1400 }, { x: 200, y: 1480 }, { x: 240, y: 1480 },
    ]);
  });

  it("goes round a short outline once more at most", () => {
    const { plain, added } = outline(200, 1800);
    expect(added).toEqual(plain);
  });

  it("closes a small gap before going on", () => {
    expect(outline(200, 2200).added).toEqual([
      { x: 206, y: 2200 }, { x: 200, y: 2200 }, { x: 200, y: 2320 },
    ]);
  });

  it("cuts the weeding frame past its start", () => {
    expect(outline(0, 0).plain).toHaveLength(2);   // the blade alignment cut stays
    expect(after.at(-1)!.slice(-2)).toEqual([{ x: 0, y: 0 }, { x: 120, y: 0 }]);
  });

  it("leaves open lines alone", () => {
    // The open shape, the long line and both pieces of the line through the frame.
    for (const [x, y] of [[200, 2800], [1400, 3400], [800, 0], [800, 977]] as const) {
      const { plain, cut } = outline(x, y);
      expect(cut).toEqual(plain);
    }
  });

  it("does not change the size of the job", () => {
    expect(jobBox(fixture("overcut"), UNITS_PER_MM)).toEqual(jobBox(fixture("overcut-off"), UNITS_PER_MM));
  });
});

describe("machine profile", () => {
  const text = readFileSync(join(REPO, "devices/vevor-sk720l/profile.env"), "utf8");

  it("reads the SK-720L profile", () => {
    expect(parseProfile(text)).toEqual({
      deviceName: "VEVOR SK-720L",
      cupsQueue: "VEVOR_SK720L",
      unitsPerMm: 40,
      cuttingWidthMm: 600,
      usbVendorId: 0x1a86,
      usbProductId: 0x5750,
    });
  });

  it.each([
    [/^UNITS_PER_MM=.*$/m, "", "no UNITS_PER_MM"],
    [/^UNITS_PER_MM=.*$/m, "UNITS_PER_MM=abc", "invalid UNITS_PER_MM"],
  ])("rejects a broken profile (%s -> '%s')", (from, to, message) => {
    expect(() => parseProfile(text.replace(from, to))).toThrow(message);
  });
});

describe("options for ./plot", () => {
  const base = defaultSettings(600);
  const build = (changes: Partial<JobSettings>) => buildOptions({ ...base, ...changes }, "job.hpgl");

  it("builds a file with the defaults", () => {
    expect(build({})).toEqual(["-O", "-o", "job.hpgl", "-W", "600", "-r", "270", "-R", "0", "-F", "0", "-s", "0.05mm", "-c", "1"]);
  });

  it("passes every setting on", () => {
    expect(
      build({
        turn: 90,
        mirror: true,
        size: { mode: "fit-width", widthMm: 600 },
        simplifyMm: 0,
        speed: 30,
        precut: false,
        overcutMm: 1.5,
        frameMm: 5,
        frameLines: { mode: "custom", positions: [20, 75] },
        mergeShapes: true,
        material: { widthMm: 297, lengthMm: 210 },
        fromRightMm: 10,
        fromFrontMm: 20.5,
      }),
    ).toEqual([
      "-O", "-o", "job.hpgl", "-W", "297", "-r", "0", "-L", "210", "-R", "10", "-F", "20.5",
      "-w", "600", "-s", "0", "-m", "-v", "30", "-P", "-c", "1.5", "-u", "-f", "5", "-x", "20,75",
    ]);
  });

  it("ignores the line without a frame, which plot would refuse", () => {
    expect(build({ frameLines: { mode: "gaps" } })).not.toContain("-x");
  });

  it("passes the source DPI on", () => {
    expect(build({ size: { mode: "source-dpi", dpi: 300 } })).toContain("-D");
  });

  it("cuts no overcut when it is off", () => {
    expect(build({ overcutMm: null })).not.toContain("-c");
  });

  it("never builds options without an output file, which would send the job", () => {
    expect(() => buildOptions(base, "")).toThrow("output path");
  });

  it.each<[string, Partial<JobSettings>]>([
    ["width 0", { size: { mode: "fit-width", widthMm: 0 } }],
    ["DPI NaN", { size: { mode: "source-dpi", dpi: Number.NaN } }],
    ["negative speed", { speed: -1 }],
    ["frame 0", { frameMm: 0 }],
    ["overcut 0", { overcutMm: 0 }],
    ["empty overcut", { overcutMm: Number.NaN }],
    ["material width NaN", { material: { widthMm: Number.NaN, lengthMm: null } }],
    ["sheet length 0", { material: { widthMm: 210, lengthMm: 0 } }],
    ["negative distance", { fromRightMm: -1 }],
    ["empty distance", { fromFrontMm: Number.NaN }],
    ["infinite tolerance", { simplifyMm: Number.POSITIVE_INFINITY }],
    ["line at the edge", { frameMm: 5, frameLines: { mode: "custom", positions: [50, 100] } }],
    ["no lines", { frameMm: 5, frameLines: { mode: "custom", positions: [] } }],
    ["negative tolerance", { simplifyMm: -0.1 }],
  ])("rejects %s", (_, changes) => {
    expect(() => build(changes)).toThrow(RangeError);
  });
});

describe("summary before cutting", () => {
  const MACHINE_WIDTH = 600;
  const changes = (settings: Partial<JobSettings>) =>
    describeChanges({ ...defaultSettings(MACHINE_WIDTH), ...settings }, MACHINE_WIDTH);

  it("stays empty for the defaults", () => {
    expect(changes({})).toEqual([]);
  });

  it("names what changes the cut", () => {
    expect(
      changes({
        mirror: true,
        turn: 90,
        size: { mode: "fit-width", widthMm: 60 },
        fromRightMm: 10,
        simplifyMm: 0,
        precut: false,
        speed: 100,
      }),
    ).toEqual([
      "Mirrored",
      "Turned by 90°",
      "Scaled to a width of 60 mm",
      "10 mm kept free on the right",
      "Curves not simplified",
      "Blade not aligned first",
      "Speed 100 VS",
    ]);
  });

  it("names an overcut that differs from the default", () => {
    expect(changes({ overcutMm: 2 })).toEqual(["Overcut of 2 mm"]);
    expect(changes({ overcutMm: null })).toEqual(["No overcut"]);
  });

  it("tells sheets from rolls", () => {
    expect(changes({ material: { widthMm: 297, lengthMm: 210 } })).toEqual(["Sheet of 297 × 210 mm"]);
    expect(changes({ material: { widthMm: 300, lengthMm: null } })).toEqual(["Material 300 mm wide"]);
  });

  it("describes the lines through the frame", () => {
    expect(changes({ frameMm: 5 })).toEqual(["Weeding frame at 5 mm"]);
    expect(changes({ frameMm: 5, frameLines: { mode: "gaps" } })).toEqual([
      "Weeding frame at 5 mm, lines between the rows",
    ]);
    expect(changes({ frameMm: 5, frameLines: { mode: "custom", positions: [50] } })).toEqual([
      "Weeding frame at 5 mm, 1 custom line",
    ]);
  });
});

describe("rotation dial", () => {
  /** Where the top of the F is: its bar is longer than the foot of the stem. */
  const topOf = (name: string) => {
    const points = cutPaths(name)[0]!;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const extent = (values: number[]) => Math.max(...values) - Math.min(...values);
    const sides = {
      up: extent(points.filter((p) => p.y === Math.min(...ys)).map((p) => p.x)),
      down: extent(points.filter((p) => p.y === Math.max(...ys)).map((p) => p.x)),
      left: extent(points.filter((p) => p.x === Math.min(...xs)).map((p) => p.y)),
      right: extent(points.filter((p) => p.x === Math.max(...xs)).map((p) => p.y)),
    };
    return extent(ys) > extent(xs)
      ? sides.up > sides.down ? "up" : "down"
      : sides.left > sides.right ? "left" : "right";
  };

  it.each([[0, "up"], [90, "right"], [180, "down"], [270, "left"]] as const)(
    "%d degrees points the top %s",
    (turn, direction) => {
      const rotation = plotRotation(turn, false);
      expect(topOf(rotation === 90 ? "f-default" : `f-rotate-${rotation}`)).toBe(direction);
    },
  );

  it("turns the same way when mirrored", () => {
    expect(TURNS.map((turn) => plotRotation(turn, true))).toEqual([270, 0, 90, 180]);
  });
});
