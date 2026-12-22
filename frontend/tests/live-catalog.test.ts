import { favoriteKey, hasLiveOffer, inCart, productHref } from '../src/lib/games.ts';
import { guestItems, resolveGuestBasket } from '../src/lib/guest-basket.ts';
import { readCatalogPage } from '../src/lib/catalog-adapter.ts';
import showcase from '../src/data/showcase-products.json' with { type: 'json' };
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyFilters } from '../src/lib/filters.ts';
import {
  catalogQuery,
  mapProduct,
  savedCatalogPage,
  type CatalogApiProduct,
} from '../src/lib/catalog-adapter.ts';
import { curatedCatalog } from '../src/lib/catalog.ts';
import {
  legacyCategory,
  mergeReferenceOffer,
  expandSnapshot,
  type ReferenceSnapshot,
} from '../src/lib/reference-catalog.ts';
import { curatedColors } from '../src/lib/discovery.ts';

const offer: CatalogApiProduct = {
  slug: 'server-assigned-slug',
  kind: 'skins',
  game: 'CS2',
  categoryId: 'rifle',
  title: 'AK-47 | Asiimov (Minimal Wear)',
  marketHashName: 'AK-47 | Asiimov (Minimal Wear)',
  description: 'Test',
  condition: 'MW',
  stattrak: false,
  weapon: 'AK-47',
  image: 'https://example.com/image.png',
  meta: [],
  price: { amountMinor: 98765 },
  availability: 'available',
  priceRevision: 'revision',
  pricingSettingId: 'setting',
};
test('curated joins backend offers by exact game and hash; every discovery ID and artwork survives stock loss', () => {
  const catalog = curatedCatalog([mapProduct(offer)]);
  assert.equal(catalog.products.length, 96);
  assert.ok(
    Object.values(curatedColors)
      .flat()
      .every((id) => catalog.products.some((p) => p.id === id)),
  );
  assert.ok(catalog.products.every((p) => p.float === null));
  const match = catalog.products.find((p) => p.id === 'swap-ba19f94fd9cd')!;
  assert.equal(match.slug, offer.slug);
  assert.equal(match.priceMinor, 98765);
  assert.match(match.imageUrl, /catalog-hd/);
  assert.deepEqual(
    catalog.products.filter((p) => p.availability === 'available').map((p) => p.id),
    [match.id],
  );
  assert.ok(
    curatedCatalog([mapProduct({ ...offer, game: 'rust' })]).products.every(
      (p) => p.availability === 'unavailable' && p.priceMinor === 0,
    ),
  );
});
test('live price, wear and action are gated by backend offer state', () => {
  assert.equal(mapProduct(offer).condition, 'Немного поношенное');
  assert.equal(mapProduct({ ...offer, game: 'tf2' }).condition, '');
  for (const dto of [
    { ...offer, availability: 'on-request' },
    { ...offer, priceRevision: '' },
    { ...offer, price: { amountMinor: 0 } },
    { ...offer, availability: 'unavailable' },
  ]) {
    assert.equal(mapProduct(dto).availability, 'unavailable');
    assert.equal(mapProduct(dto).priceMinor, 0);
  }
});
test('server query scopes games, translations, numeric ranges and pagination', () => {
  const query = catalogQuery(
    'cs2',
    {
      ...emptyFilters,
      category: 'rifle',
      query: 'азимов',
      sort: 'price-desc',
      condition: 'FT',
      stattrak: true,
      min: '20,5',
      max: '1 000',
    },
    48,
  );
  assert.equal(query.get('game'), 'cs2');
  assert.equal(query.get('category'), 'skins');
  assert.equal(query.get('categoryId'), 'rifle');
  assert.equal(query.get('min'), '20.50');
  assert.equal(query.get('max'), '1000.00');
  assert.equal(query.get('stattrak'), '1');
  assert.equal(query.get('condition'), 'FT');
  assert.equal(query.get('q'), 'азимов');
  assert.equal(query.get('sort'), 'price-desc');
  assert.equal(query.get('limit'), '24');
  assert.equal(query.get('offset'), '48');
  const rust = catalogQuery('rust', { ...emptyFilters, condition: 'FT', stattrak: true }, 0);
  assert.equal(rust.has('condition'), false);
  assert.equal(rust.has('stattrak'), false);
});
test('favorites use the full saved selection, combine filters and count categories before category selection', () => {
  const p = mapProduct(offer);
  const items = [
    p,
    { ...p, id: 'another', categoryId: 'pistol' },
    { ...p, id: 'rust', game: 'rust' as const },
    { ...p, id: 'expensive', priceMinor: 999999 },
  ];
  const saved = savedCatalogPage(
    items,
    'cs2',
    { ...emptyFilters, query: 'Asiimov', condition: 'MW', category: 'rifle', max: '1000' },
    0,
  );
  assert.deepEqual(
    saved.products.map((p) => p.id),
    [p.id],
  );
  assert.equal(saved.total, 1);
  assert.deepEqual(saved.counts, { all: 2, byCategory: { rifle: 1, pistol: 1 } });
});
test('historical UUID detail preserves its ID and only accepts an exact game and market hash', () => {
  const snapshot: ReferenceSnapshot = {
    game: 'rust',
    capturedAt: '',
    categories: [{ id: 'rust:Armor', name: 'Armor' }],
    rows: [['uuid', 'Шапка', 'rust:Armor', '', 120, '', '', 'Hat']],
  };
  const reference = expandSnapshot(snapshot).products[0];
  assert.equal(
    mergeReferenceOffer(reference, [mapProduct({ ...offer, marketHashName: 'Hat' })]).availability,
    'unavailable',
  );
  assert.equal(
    mergeReferenceOffer(reference, [mapProduct({ ...offer, game: 'rust', marketHashName: 'hat' })])
      .priceMinor,
    0,
  );
  const item = mergeReferenceOffer(reference, [
    mapProduct({ ...offer, game: 'rust', marketHashName: 'Hat' }),
  ]);
  assert.equal(item.id, 'ref-rust-uuid');
  assert.equal(item.slug, offer.slug);
  assert.equal(item.priceMinor, 98765);
});

test('a generic Doppler listing cannot fulfill a phase-specific editorial card', () => {
  const hash = '★ Bayonet | Doppler (Factory New)';
  const slot = curatedCatalog([mapProduct({ ...offer, marketHashName: hash })]).products.find(
    (p) => p.id === 'swap-a360a2cd8d9d',
  )!;
  assert.equal(slot.finish, 'Doppler Phase 3');
  assert.equal(slot.availability, 'unavailable');
  assert.equal(slot.slug, undefined);
  assert.equal(slot.priceMinor, 0);
});

test('saved filter URLs retain the same Rust and TF2 category after migration', () => {
  assert.equal(legacyCategory('scmm:12d264de09a571d6851defcd'), 'rust:Clothing');
  assert.equal(legacyCategory('tf2_autobot:646b1045ad1e525978a10d5a'), 'tf2:Apparel');
  assert.equal(legacyCategory('rust:Clothing'), 'rust:Clothing');
});

test('all storefront art has live prices, consistent favorites and a single cart identity', () => {
  const offers = showcase.map((p, index) => mapProduct({
    ...offer, marketHashName:p.marketHashName, title:p.name, slug:'item-' + index,
    categoryId:p.categoryId, price:{amountMinor:index + 500}, weapon:p.weapon,
  }));
  const catalog = curatedCatalog(offers);
  assert.equal(offers.length,28);
  for (const [index,p] of showcase.entries()) {
    const product = catalog.products.find(item => item.id === p.id)!;
    assert.equal(product.imageUrl,p.imageUrl);
    assert.equal(offers[index].imageUrl,p.imageUrl);
    assert.equal(product.priceMinor,500+index);
    assert.equal(product.priceRevision,offer.priceRevision);
    assert.equal(hasLiveOffer(product),true);
    assert.equal(inCart([offers[index]],product),true);
    assert.equal(favoriteKey(product,[]),offers[index].slug);
    assert.equal(favoriteKey(product,[p.id]),p.id);
    assert.equal(productHref(product),'/item?game=cs2&id='+p.referenceId);
  }
  assert.ok(curatedCatalog([]).products.every(p=>!hasLiveOffer(p) && p.priceMinor === 0 && p.imageUrl));
});

test('one lookup refreshes a guest cart, restores original order and marks delisted items', async t => {
  const guest = guestItems(JSON.stringify(['a','b','c'].map(slug=>({
    slug,id:'slot-'+slug,name:'item '+slug,priceMinor:1,priceRevision:'old',
  }))),[]);
  const lookup = t.mock.method(globalThis,'fetch',async (url:string, init:RequestInit) => {
    assert.equal(url,'/api/catalog/lookup');
    assert.equal(init.method,'POST');
    assert.deepEqual(JSON.parse(String(init.body)),{slugs:['a','b','c']});
    return Response.json({items:[{...offer,slug:'c'},{...offer,slug:'a'}]});
  });
  const result = await resolveGuestBasket(guest,[],new AbortController().signal);
  assert.equal(lookup.mock.calls.length,1);
  assert.deepEqual(result.map(row=>row.product?.slug),['a',undefined,'c']);
  assert.ok(result[1].unavailable);
  assert.equal(result[0].product?.priceMinor,offer.price.amountMinor);
  assert.equal(result[2].product?.priceRevision,offer.priceRevision);
});

test('featured catalog uses server ranking, totals and category counts', async t => {
  const counts={all:147,byCategory:{rifle:32,pistol:115}};
  const lookup=t.mock.method(globalThis,'fetch',async (url:string)=>{
    const params=new URL(url,'http://localhost').searchParams;
    assert.equal(params.get('sort'),'relevance');
    assert.equal(params.get('offset'),'24');
    assert.equal(params.get('categoryId'),'rifle');
    return Response.json({items:[offer],categoryCounts:counts,pagination:{total:32}});
  });
  const page=await readCatalogPage('cs2',{...emptyFilters,category:'rifle'},24,new AbortController().signal);
  assert.equal(page.total,32);
  assert.deepEqual(page.counts,counts);
  assert.equal(page.products[0].slug,offer.slug);
  await readCatalogPage('cs2',{...emptyFilters,min:'20',max:'10'},0,new AbortController().signal);
  assert.equal(lookup.mock.calls.length,1);
});
