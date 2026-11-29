import { ORDER_CAPS } from "@winter-quarters/core-sim";

/**
 * Authoritative turn server entry.
 * Combat, order validation, and weather seeds stay in core-sim.
 */
console.log(
  JSON.stringify({
    service: "@winter-quarters/server",
    orderCaps: ORDER_CAPS,
  }),
);
