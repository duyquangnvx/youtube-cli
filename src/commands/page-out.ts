import type { ListContext, Page } from "@duyquangnvx/agentcli";

import type { YoutubePage } from "../youtube.ts";

export const pageOut = <T>(
  ctx: Pick<ListContext, "page">,
  { items, cursor }: YoutubePage<T>,
): T[] | Page<T[]> => (cursor === undefined ? items : ctx.page(items, cursor));
