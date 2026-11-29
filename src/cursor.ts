import { z } from "zod";

export const invalidCursorError = {
  INVALID_CURSOR: {
    exit: "usage",
    description:
      "--cursor is not one this command handed out for these arguments and this Channel; pass the one from the last call's next line.",
  },
} as const;

export const INVALID_CURSOR_MESSAGE =
  "--cursor is not one this command handed out for these arguments and this Channel.";
export const INVALID_CURSOR_HINT =
  "Pass the cursor from the last call's next line, with the same arguments and --account.";

export interface CursorCodec<T> {
  readonly encode: (value: T) => string;
  readonly decode: (cursor: string) => T | undefined;
}

export const cursorCodec = <T>(schema: z.ZodType<T>): CursorCodec<T> => ({
  encode: (value) => Buffer.from(JSON.stringify(value)).toString("base64url"),
  decode: (cursor) => {
    try {
      return schema.safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))).data;
    } catch (error) {
      if (error instanceof SyntaxError) return undefined;
      throw error;
    }
  },
});
