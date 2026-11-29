import { z } from "zod";

import type { GoogleAnswer, GoogleAnswers, GoogleRequest, Responder } from "./google.ts";
import { ALICE } from "./signed-in.ts";

export const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";
export const VIDEO_ID = "dQw4w9WgXcQ";
export const UPLOADED_AT = "2026-11-29T03:00:05Z";

const RESUME_INCOMPLETE = 308;
const CHUNK_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;
const QUERY_RANGE = /^bytes \*\/(\d+)$/;

export const sessionUrl = (session: number): string =>
  `${UPLOAD}?uploadType=resumable&upload_id=fake-session-${session}`;

const SessionStart = z.object({
  snippet: z.record(z.string(), z.unknown()),
  status: z.object({ privacyStatus: z.string() }).catchall(z.unknown()),
});

const rangeOf = (received: number): Readonly<Record<string, string>> =>
  received === 0 ? {} : { range: `bytes=0-${received - 1}` };

export const incomplete =
  (headers: Readonly<Record<string, string>> = {}) =>
  (received: number): GoogleAnswer => ({
    httpCode: RESUME_INCOMPLETE,
    headers: { ...rangeOf(received), ...headers },
  });

export const answered = (answer: GoogleAnswer) => (): GoogleAnswer => answer;

type Answer = "drop" | ((received: number) => GoogleAnswer);

interface Trouble {
  readonly chunk: number;
  readonly keep: number;
  readonly answer: Answer;
}

interface SessionOptions {
  readonly troubles?: readonly Trouble[];
  readonly queries?: "answer" | Answer;
  readonly startAnswer?: GoogleAnswers[string];
  readonly videoId?: string;
}

export interface ResumableSession {
  readonly answers: GoogleAnswers;
  readonly received: () => Uint8Array;
  readonly puts: () => readonly GoogleRequest[];
  readonly ranges: () => readonly (string | null)[];
}

const connectionDropped = (): TypeError =>
  new TypeError("fetch failed", {
    cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
  });

export const resumableSession = ({
  troubles = [],
  queries = "answer",
  startAnswer,
  videoId = VIDEO_ID,
}: SessionOptions = {}): ResumableSession => {
  const puts: GoogleRequest[] = [];
  let parts: Uint8Array[] = [];
  let received = 0;
  let chunks = 0;
  let sessions = 0;
  let started: z.infer<typeof SessionStart> | undefined;

  const done = (): GoogleAnswer => {
    if (started === undefined) throw new Error("The fake upload session was never started.");
    return {
      httpCode: 200,
      body: {
        kind: "youtube#video",
        id: videoId,
        snippet: { publishedAt: UPLOADED_AT, channelId: ALICE.id, ...started.snippet },
        status: {
          uploadStatus: "uploaded",
          license: "youtube",
          embeddable: true,
          publicStatsViewable: true,
          ...started.status,
        },
      },
    };
  };

  const start: Responder = (request) => {
    started = SessionStart.parse(JSON.parse(request.body ?? ""));
    sessions += 1;
    parts = [];
    received = 0;
    return { headers: { location: sessionUrl(sessions) } };
  };

  const put: Responder = (request) => {
    puts.push(request);
    if (request.url.href !== sessionUrl(sessions))
      throw new Error(
        `The fake upload session is ${sessionUrl(sessions)}, not ${request.url.href}.`,
      );
    const contentRange = request.headers.get("content-range") ?? "";
    const query = QUERY_RANGE.exec(contentRange);
    if (query !== null) {
      if (queries === "drop") throw connectionDropped();
      if (queries !== "answer") return queries(received);
      return received === Number(query[1]) ? done() : incomplete()(received);
    }
    const [, first = "", last = "", total = ""] = CHUNK_RANGE.exec(contentRange) ?? [];
    if (Number(first) !== received || Number(last) - Number(first) + 1 !== request.bytes.length)
      throw new Error(
        `The fake upload session holds ${received} bytes but got Content-Range ${contentRange} with ${request.bytes.length} bytes.`,
      );
    const trouble = troubles.find((candidate) => candidate.chunk === chunks);
    chunks += 1;
    const kept = trouble === undefined ? request.bytes : request.bytes.subarray(0, trouble.keep);
    parts.push(kept);
    received += kept.length;
    if (trouble?.answer === "drop") throw connectionDropped();
    if (trouble !== undefined) return trouble.answer(received);
    return received === Number(total) ? done() : incomplete()(received);
  };

  return {
    answers: { [`POST ${UPLOAD}`]: startAnswer ?? start, [`PUT ${UPLOAD}`]: put },
    received: () => {
      const all = new Uint8Array(received);
      parts.reduce((at, part) => {
        all.set(part, at);
        return at + part.length;
      }, 0);
      return all;
    },
    puts: () => puts,
    ranges: () => puts.map((request) => request.headers.get("content-range")),
  };
};
