import { expect } from "vitest";
import type { ParseResult } from "../schema.js";

export function expectOk<T>(result: ParseResult<T>): T {
  if (!result.ok) {
    throw new Error(`expected ok parse, got ${JSON.stringify(result.issues)}`);
  }
  return result.value;
}

export function expectIssue(
  result: ParseResult<unknown>,
  path: string,
  messageIncludes?: string,
): void {
  expect(result.ok).toBe(false);
  if (result.ok) return;
  const match = result.issues.find(
    (issue) =>
      issue.path === path &&
      (messageIncludes === undefined || issue.message.includes(messageIncludes)),
  );
  expect(match, `missing issue at ${path}: ${JSON.stringify(result.issues)}`).toBeDefined();
}
