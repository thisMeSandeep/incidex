const coupons = {
  WELCOME10: { percent: 10 },
  STAFF50: { percent: 50 },
};

/** Takes the coupon's percentage off every line. */
export function applyCoupon(lines, code) {
  const coupon = coupons[code];
  if (!coupon) throw new Error(`Unknown coupon: ${code}`);
  for (const line of lines) {
    line.product.price = Math.round(
      (line.product.price * (100 - coupon.percent)) / 100,
    );
  }
  return lines;
}
