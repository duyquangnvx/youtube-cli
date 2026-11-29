import { z } from "zod";

export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 60 * SECONDS_PER_MINUTE;
export const SECONDS_PER_DAY = 24 * SECONDS_PER_HOUR;

export const Count = z.number().int().nonnegative();
export const CountString = z.string().regex(/^\d+$/).transform(Number);

export const counted = (count: number, noun: string): string =>
  `${count.toLocaleString("en-US")} ${noun}`;
