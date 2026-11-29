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

const GoogleReason = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })).min(1) }),
});

export interface RefusalDetails {
  readonly [field: string]: string | number;
  readonly httpCode: number;
}

export const refusalDetails = (httpCode: number, body: unknown): RefusalDetails => {
  const reason = GoogleReason.safeParse(body).data?.error.errors[0]?.reason;
  return { httpCode, ...(reason === undefined ? {} : { reason }) };
};
