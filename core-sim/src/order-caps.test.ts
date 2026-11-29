import { describe, expect, it } from "vitest";
import { ORDER_CAPS, tacticalOrderCap } from "./order-caps.js";

describe("order caps", () => {
  it("matches the design budget", () => {
    expect(ORDER_CAPS.reinforcementTargets).toBe(2);
    expect(ORDER_CAPS.baseTacticalOrders).toBe(3);
    expect(ORDER_CAPS.commandArsenalTacticalOrders).toBe(4);
    expect(ORDER_CAPS.mapPings).toBe(2);
    expect(ORDER_CAPS.minGarrison).toBe(1);
  });

  it("raises the tactical cap only while a Command Arsenal is held", () => {
    expect(tacticalOrderCap(false)).toBe(3);
    expect(tacticalOrderCap(true)).toBe(4);
  });
});
