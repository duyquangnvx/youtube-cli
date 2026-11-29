import { z } from "zod";

export const DATA_API = "https://www.googleapis.com/youtube/v3";
export const ANALYTICS_API = "https://youtubeanalytics.googleapis.com/v2";
export const UPLOAD_API = "https://www.googleapis.com/upload/youtube/v3";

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

type RefusalDetails = { readonly httpCode: number; readonly reason?: string };

export interface Refusal {
  readonly details: RefusalDetails;
  readonly answer: string;
}

export const refusalOf = (httpCode: number, body: unknown): Refusal => {
  const error = GoogleError.safeParse(body).data?.error;
  const reason = error?.errors[0]?.reason;
  const googleSays = [reason, error?.message].filter((part) => part !== undefined).join(": ");
  return {
    details: { httpCode, ...(reason === undefined ? {} : { reason }) },
    answer: googleSays === "" ? `${httpCode}.` : `${httpCode} ${googleSays}`,
  };
};
