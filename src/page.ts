import type { ListContext, Page } from "@duyquangnvx/agentcli";

export interface PageRequest {
  readonly limit: number;
  readonly cursor: string | undefined;
}

export interface ListedPage<T> {
  readonly items: T[];
  readonly cursor: string | undefined;
}

export const pageOut = <T>(
  ctx: Pick<ListContext, "page">,
  { items, cursor }: ListedPage<T>,
): T[] | Page<T[]> => (cursor === undefined ? items : ctx.page(items, cursor));
