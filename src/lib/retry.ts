/** Try once more, except when the server has clearly answered: a title that is gone stays gone. */
export const retryQuery = (failures: number, error: unknown) => failures < 1 && ![400, 401, 403, 404].includes((error as { status?: number })?.status ?? 0);
