export const project = {
  name:"Wraply",
  coverTitle:"Скины для",
  rublesPerWrap:1.8,
  steamFeePercent:5,
  preview: process.env.NEXT_PUBLIC_CATALOG_MODE !== "live",
} as const;

// Shared by the cart and profile in the storefront preview, in hundredths of a Wrap.
export const previewBalanceMinor = 5_000 * 100;
