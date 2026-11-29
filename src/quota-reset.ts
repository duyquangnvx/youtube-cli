const QUOTA_TIME_ZONE = "America/Los_Angeles";

const wallClock = new Intl.DateTimeFormat("en-US", {
  timeZone: QUOTA_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

interface WallTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

const wallTimeAt = (instant: number): WallTime => {
  const parts = new Map(
    wallClock.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.get(type);
    if (value === undefined) throw new Error(`Intl gave no ${type} for ${QUOTA_TIME_ZONE}.`);
    return value;
  };
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  };
};

const offsetAt = (instant: number): number => {
  const wall = wallTimeAt(instant);
  const wallAsUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  return wallAsUtc - Math.floor(instant / 1000) * 1000;
};

export const quotaResetAfter = (instant: number): Date => {
  const today = wallTimeAt(instant);
  const nextMidnightAsUtc = Date.UTC(today.year, today.month - 1, today.day + 1);
  const guess = nextMidnightAsUtc - offsetAt(nextMidnightAsUtc);
  return new Date(nextMidnightAsUtc - offsetAt(guess));
};
