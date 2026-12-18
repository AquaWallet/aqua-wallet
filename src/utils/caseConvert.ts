export function toCamel<T = unknown>(value: unknown): T {
  if (Array.isArray(value)) {
    return value.map(toCamel) as T;
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
        toCamel(v),
      ]),
    ) as T;
  }

  return value as T;
}

export function toSnake<T = unknown>(value: unknown): T {
  if (Array.isArray(value)) {
    return value.map(toSnake) as T;
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k.replace(/([A-Z])/g, c => `_${c.toLowerCase()}`),
        toSnake(v),
      ]),
    ) as T;
  }

  return value as T;
}
