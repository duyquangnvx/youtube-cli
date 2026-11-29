import { z } from "zod";

export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
export const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;

export const Count = z.number().int().nonnegative();
export const CountString = z.string().regex(/^\d+$/).transform(Number);

export const counted = (count: number, noun: string): string =>
  `${count.toLocaleString("en-US")} ${noun}`;

const twoDigits = (n: number): string => String(n).padStart(2, "0");

export const clockOf = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return hours > 0
    ? `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${minutes}:${twoDigits(seconds)}`;
};
