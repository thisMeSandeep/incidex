import { findProduct } from "./catalog.js";
import { applyCoupon } from "./discounts.js";

const FREE_SHIPPING_FROM = 5000;
const SHIPPING = 490;

/** `items` is [{ sku, quantity }]. Returns amounts in cents. */
export function quote(items, { coupon } = {}) {
  let lines = items.map(({ sku, quantity }) => ({
    product: findProduct(sku),
    quantity,
  }));
  if (coupon) lines = applyCoupon(lines, coupon);

  const subtotal = lines.reduce(
    (sum, line) => sum + line.product.price * line.quantity,
    0,
  );
  const shipping = subtotal >= FREE_SHIPPING_FROM ? 0 : SHIPPING;
  return { subtotal, shipping, total: subtotal + shipping };
}
