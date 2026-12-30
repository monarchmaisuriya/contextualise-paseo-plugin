// Test only. The Paseo API a call receives, as Paseo 0.23 scopes it: usable until the handler
// returns, and refusing every use after that.
export function callScoped<T extends object>(api: T): { api: T; end(): void } {
  let ended = false;
  const wrap = (value: unknown, owner?: unknown): unknown => {
    if (typeof value === "function") {
      return (...args: unknown[]) => {
        if (ended) throw new Error("Caller-scoped context.paseo cannot be used after its handler returned");
        return wrap(Reflect.apply(value, owner, args));
      };
    }
    if (value === null || typeof value !== "object" || value instanceof Promise || Array.isArray(value)) return value;
    return new Proxy(value, { get: (target, key) => wrap(Reflect.get(target, key), target) });
  };
  return { api: wrap(api) as T, end: () => void (ended = true) };
}
