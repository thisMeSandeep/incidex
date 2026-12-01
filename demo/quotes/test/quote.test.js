import assert from "node:assert/strict";
import { test } from "node:test";
import { quote } from "../src/quote.js";

test("adds shipping to a small order", () => {
  assert.deepEqual(quote([{ sku: "bag", quantity: 1 }]), {
    subtotal: 1800,
    shipping: 490,
    total: 2290,
  });
});

test("takes a coupon off the price", () => {
  const { subtotal } = quote([{ sku: "shirt", quantity: 1 }], {
    coupon: "WELCOME10",
  });
  assert.equal(subtotal, 2250);
});

test("ships large orders for free", () => {
  assert.deepEqual(quote([{ sku: "shirt", quantity: 2 }]), {
    subtotal: 5000,
    shipping: 0,
    total: 5000,
  });
});

test("refuses an unknown product", () => {
  assert.throws(() => quote([{ sku: "hat", quantity: 1 }]), /Unknown product/);
});
