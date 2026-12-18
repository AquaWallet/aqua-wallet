/** Message of an unknown thrown value, for logging and wrapping. */
export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
