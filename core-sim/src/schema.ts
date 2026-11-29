export interface SchemaIssue {
  readonly path: string;
  readonly message: string;
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly SchemaIssue[] };

export interface Ctx {
  issues: SchemaIssue[];
}

export function createCtx(): Ctx {
  return { issues: [] };
}

export function fail(ctx: Ctx, path: string, message: string): void {
  ctx.issues.push({ path, message });
}

export function failure<T>(ctx: Ctx): ParseResult<T> {
  return { ok: false, issues: ctx.issues };
}

/** Build a value only when every check passed. */
export function succeed<T>(ctx: Ctx, build: () => T): ParseResult<T> {
  if (ctx.issues.length > 0) return failure(ctx);
  return { ok: true, value: build() };
}

export function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`schema invariant failed at ${label}`);
  }
  return value;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function readExact(
  value: unknown,
  path: string,
  ctx: Ctx,
  keys: readonly string[],
): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    fail(ctx, path, "expected an object");
    return undefined;
  }
  for (const key of Object.keys(value).sort()) {
    if (!keys.includes(key)) {
      fail(ctx, path === "$" ? `$.${key}` : `${path}.${key}`, "unknown field");
    }
  }
  return value;
}

export function readArray(value: unknown, path: string, ctx: Ctx): readonly unknown[] | undefined {
  if (!Array.isArray(value)) {
    fail(ctx, path, "expected an array");
    return undefined;
  }
  return value;
}

export function readBoolean(value: unknown, path: string, ctx: Ctx): boolean | undefined {
  if (typeof value !== "boolean") {
    fail(ctx, path, "expected a boolean");
    return undefined;
  }
  return value;
}

export function readString(
  value: unknown,
  path: string,
  ctx: Ctx,
  bounds: { readonly min: number; readonly max: number },
): string | undefined {
  if (typeof value !== "string" || value.trim() !== value) {
    fail(ctx, path, "expected a string");
    return undefined;
  }
  if (value.length < bounds.min || value.length > bounds.max) {
    fail(ctx, path, `expected ${bounds.min} to ${bounds.max} characters`);
    return undefined;
  }
  return value;
}

export function readInt(
  value: unknown,
  path: string,
  ctx: Ctx,
  bounds: { readonly min: number; readonly max: number },
): number | undefined {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    fail(ctx, path, "expected an integer");
    return undefined;
  }
  if (value < bounds.min || value > bounds.max) {
    fail(ctx, path, `expected an integer from ${bounds.min} to ${bounds.max}`);
    return undefined;
  }
  return value;
}

export function readFinite(value: unknown, path: string, ctx: Ctx): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(ctx, path, "expected a finite number");
    return undefined;
  }
  return value;
}

export function readEnum<T extends string>(
  value: unknown,
  path: string,
  ctx: Ctx,
  allowed: readonly T[],
): T | undefined {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(ctx, path, `expected one of ${allowed.join(", ")}`);
    return undefined;
  }
  return value as T;
}

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function readBrandedId<T extends string>(
  value: unknown,
  path: string,
  ctx: Ctx,
  brand: (id: string) => T,
): T | undefined {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    fail(ctx, path, "expected an id");
    return undefined;
  }
  return brand(value);
}

export const MAX_SAFE_COUNT = Number.MAX_SAFE_INTEGER;
