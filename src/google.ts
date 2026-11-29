import { z } from "zod";

export const DATA_API = "https://www.googleapis.com/youtube/v3";

export const CHANNEL_PICKER_HINT =
  "Run yt auth login and pick the Channel at Google's channel picker.";

type Json =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly error: SyntaxError };

export const jsonOf = async (response: Response): Promise<Json> => {
  const text = await response.text();
  try {
    return { ok: true, body: JSON.parse(text) };
  } catch (error) {
    if (error instanceof SyntaxError) return { ok: false, error };
    throw error;
  }
};

const GoogleError = z.object({
  error: z.object({
    message: z.string().optional(),
    errors: z.array(z.object({ reason: z.string() })).min(1),
  }),
});

interface RefusalDetails {
  readonly [field: string]: string | number;
  readonly httpCode: number;
}

export interface Refusal {
  readonly details: RefusalDetails;
  readonly reason: string | undefined;
  readonly message: string | undefined;
}

export const refusalOf = (httpCode: number, body: unknown): Refusal => {
  const error = GoogleError.safeParse(body).data?.error;
  const reason = error?.errors[0]?.reason;
  return {
    details: { httpCode, ...(reason === undefined ? {} : { reason }) },
    reason,
    message: error?.message,
  };
};
