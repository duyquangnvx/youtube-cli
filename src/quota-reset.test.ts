import { assert, constantFrom, date, integer, oneof, property } from "fast-check";
import { expect, test } from "vitest";

import { quotaResetAfter } from "./quota-reset.ts";
import { HOUR_MS } from "./testing/google.ts";

const MAX_WAIT_MS = 25 * HOUR_MS;

const pacificClock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
});

const pacificMidnights = [
  "2026-03-08T08:00:00Z",
  "2026-03-09T07:00:00Z",
  "2026-11-01T07:00:00Z",
  "2026-11-02T08:00:00Z",
  "2026-11-29T08:00:00Z",
  "2026-07-04T07:00:00Z",
].map((at) => new Date(at));

const instants = oneof(
  constantFrom(...pacificMidnights),
  date({
    min: new Date("1990-01-01T00:00:00Z"),
    max: new Date("2100-01-01T00:00:00Z"),
    noInvalidDate: true,
  }),
  constantFrom(
    "2026-03-08T09:59:59.999Z",
    "2026-03-08T10:00:00Z",
    "2026-03-08T07:59:59.999Z",
    "2026-03-08T08:00:00Z",
    "2026-11-01T08:59:59.999Z",
    "2026-11-01T09:00:00Z",
    "2026-11-01T06:59:59.999Z",
    "2026-11-01T07:00:00Z",
    "2026-10-31T07:00:00Z",
    "2026-03-07T08:00:00Z",
  ).chain((at) =>
    integer({ min: -2 * HOUR_MS, max: 2 * HOUR_MS }).map(
      (shift) => new Date(Date.parse(at) + shift),
    ),
  ),
);

test("the quota resets after the instant, within 25 hours, at 00:00 in America/Los_Angeles", () => {
  assert(
    property(instants, (instant) => {
      const reset = quotaResetAfter(instant.getTime());

      expect(reset.getTime()).toBeGreaterThan(instant.getTime());
      expect(reset.getTime() - instant.getTime()).toBeLessThanOrEqual(MAX_WAIT_MS);
      expect(pacificClock.format(reset)).toBe("00:00:00.000");
    }),
    { numRuns: 2000 },
  );
});
