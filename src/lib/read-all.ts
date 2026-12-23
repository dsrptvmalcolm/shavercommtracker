/** Rows asked for per request. The server may cap lower, so never treat a short page as the last one. */
const PAGE_SIZE = 1000;

/**
 * Every row of a query that can outgrow Supabase's row cap, where one request silently drops the rest.
 * `fetchPage` must apply `.range(from, to)` to a query with a unique sort order.
 */
export const readAll = async <T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> => {
  const rows: T[] = [];
  for (;;) {
    const { data, error } = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) return rows;
    rows.push(...data);
  }
};
