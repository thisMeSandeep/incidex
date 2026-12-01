// Prices in cents.
const products = new Map(
  [
    { sku: "mug", name: "Mug", price: 1200 },
    { sku: "shirt", name: "T-shirt", price: 2500 },
    { sku: "bag", name: "Tote bag", price: 1800 },
  ].map((product) => [product.sku, product]),
);

export function findProduct(sku) {
  const product = products.get(sku);
  if (!product) throw new Error(`Unknown product: ${sku}`);
  return product;
}
