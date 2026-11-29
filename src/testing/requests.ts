import type { GoogleRequest } from "./google.ts";

export const queryOf = (url: URL | undefined): Readonly<Record<string, string>> =>
  Object.fromEntries(url?.searchParams ?? []);

export const routeOf = (request: Pick<GoogleRequest, "method" | "url"> | undefined): string =>
  `${request?.method} ${request?.url.origin}${request?.url.pathname}`;

export const bodyOf = (request: Pick<GoogleRequest, "body"> | undefined): unknown =>
  request?.body === undefined ? undefined : JSON.parse(request.body);
