import snapshot from '../data/catalog.json' with { type: 'json' };
import hashes from '../data/curated-hashes.json' with { type: 'json' };
import showcase from '../data/showcase-products.json' with { type: 'json' };
import type { Catalog, Product } from './types.ts';

const marketHashes: Record<string, string> = hashes;
export function curatedCatalog(offers: Product[]): Catalog {
  const byHash = new Map(offers.filter((p) => p.game === 'cs2').map((p) => [p.marketHashName, p]));
  const products = [...snapshot.products, ...showcase].map((original): Product => {
    const marketHashName = 'marketHashName' in original ? original.marketHashName : marketHashes[original.id];
    // Generic Doppler hashes do not identify the phase depicted and named on these cards.
    const offer = /\bPhase [1-4]\b/i.test(original.name) ? undefined : byHash.get(marketHashName);
    return {
      ...original,
      game: 'cs2',
      categoryName: snapshot.categories.find((c) => c.id === original.categoryId)?.name,
      imageUrl: (process.env.NEXT_PUBLIC_BASE_PATH ?? '') + original.imageUrl,
      marketHashName,
      description: offer?.description || original.description,
      float: null,
      availability: offer?.availability ?? 'unavailable',
      priceMinor: offer?.priceMinor ?? 0,
      slug: offer?.slug,
      priceRevision: offer?.priceRevision,
      pricingSettingId: offer?.pricingSettingId,
    };
  });
  return { mode: 'live', products, categories: snapshot.categories, capturedAt: '' };
}
export function getCatalog(): Catalog {
  return { ...curatedCatalog([]), mode: 'unavailable' };
}

export const featuredIds = ["ref-cs2-eacc941f-a04f-4438-b217-1cdd4d5d2b73", "ref-cs2-01483978-1e42-4a9e-92ad-a20e4b421404", "ref-cs2-21c3eb4a-4dee-43b2-b399-66f2afec39ae", "ref-cs2-ba8ee685-a94d-4f3a-9ef7-50505fbf8182", "ref-cs2-b16db14e-9368-4f08-98fe-56320ab20078", "ref-cs2-b1d023df-05d5-450d-851b-71caca0e7220", "ref-cs2-1cec11dd-7341-4ba4-b1f7-7c615ea61a00", "ref-cs2-d9c63058-72a2-43ae-951c-1cd77c8e77e1"];
export function featuredProducts(products: Product[]) {
  return featuredIds.map(id => products.find(p=>p.id===id)).filter((p):p is Product => Boolean(p));
}
