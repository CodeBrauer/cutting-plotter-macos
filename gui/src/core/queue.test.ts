import { describe, expect, it } from "vitest";
import { queueState } from "./queue";

const options = (state: number) =>
  `copies=1 printer-info='VEVOR SK-720L (HPGL raw)' printer-state=${state} ` +
  "printer-state-change-time=1796560679 printer-state-reasons=none";

describe("queue state", () => {
  it.each([
    ["no queue", { options: "", waitingJobs: 0, connected: true }, "missing"],
    ["idle", { options: options(3), waitingJobs: 0, connected: true }, "ready"],
    ["processing", { options: options(4), waitingJobs: 1, connected: true }, "busy"],
    ["idle with a waiting job", { options: options(3), waitingJobs: 1, connected: true }, "busy"],
    ["unplugged", { options: options(3), waitingJobs: 0, connected: false }, "disconnected"],
    ["stopped", { options: options(5), waitingJobs: 2, connected: true }, "stopped"],
    ["stopped and unplugged", { options: options(5), waitingJobs: 0, connected: false }, "stopped"],
  ])("%s", (_, report, expected) => {
    expect(queueState(report)).toBe(expected);
  });
});
