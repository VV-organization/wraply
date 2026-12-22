import {DatabaseService} from '../../common/database/database.service';
import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {CatalogService} from './catalog.service';

const databaseUrl=process.env.WRAPLY_TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)('catalog category counts',()=>{
 let database: DatabaseService;
 let service: CatalogService;
 beforeAll(() => {
  if (!databaseUrl) throw new Error('test database missing');
  // list() issues independent product, facet and count queries through the production pool.
  database = new DatabaseService({enabled: true, databaseUrl});
  service = new CatalogService(database);
 });
 afterAll(async () => { await database.onModuleDestroy(); });
 it.each([
  ['cs2', 'StatTrak™ M4A4 | Temukau (Factory New)', 'StatTrak™ Desert Eagle | Ocean Drive (Factory New)'],
  ['rust', 'Rainbow Door', 'Tempered Chest Plate'],
  ['tf2', 'The Allbrero', 'The Nostromo Napalmer'],
 ])('applies the Wraply picks to %s before pagination, but preserves search and explicit sorting', async (game, first, second) => {
  try {
   const names = ['Popular', second, first];
   for (const [index, name] of names.entries()) {
    await database.query(`INSERT INTO catalog_products
     (id,slug,kind,category,game,product_type,title,description,price_coin_minor,availability,
      fulfillment_mode,popularity,meta,keywords,details,public_enabled,supplier_provider,supplier_item_id)
     VALUES ($1,$1,'skins','Skins',$2,'fixture','featured test','',$3,'available','steam-trade',$4,
      '{}','{}','{"specifications":[],"fulfillment":{"title":"","description":"","requirements":[]}}',true,'sih',$5)`,
     [`example-${index}`, game, 500 + index, 10 - index, name]);
   }
   const one = {game, limit: '1', sort: 'relevance'};
   expect((await service.list(one)).items[0]?.marketHashName).toBe(first);
   expect((await service.list({...one, offset: '1'})).items[0]?.marketHashName).toBe(second);
   expect((await service.list({...one, q: 'featured'})).items[0]?.marketHashName).toBe('Popular');
   expect((await service.list({...one, sort: 'price_asc'})).items[0]?.marketHashName).toBe('Popular');
  } finally {
   await database.query("DELETE FROM catalog_products WHERE id LIKE 'example-%'");
  }
 });
 it('counts all matching categories before pagination while preserving every non-category filter',async()=>{
  try{
   const rows=[
    ['knife',500,'FN',true,'AK-47',true,'needle'],
    ['knife',600,'FN',true,'AK-47',true,'needle'],
    ['rifle',700,'FN',true,'AK-47',true,'needle'],
    ['other',800,'FN',true,'AK-47',true,'needle'],
    [null,800,'FN',true,'AK-47',true,'needle'],
    ['knife',100,'FN',true,'AK-47',true,'needle'],
    ['knife',900,'FN',true,'AK-47',true,'needle'],
    ['knife',500,'MW',true,'AK-47',true,'needle'],
    ['knife',500,'FN',false,'AK-47',true,'needle'],
    ['knife',500,'FN',true,'AWP',true,'needle'],
    ['knife',500,'FN',true,'AK-47',false,'needle'],
    ['knife',500,'FN',true,'AK-47',true,'different'],
   ];
   for(const [index,row] of rows.entries()){
    await database.query(`INSERT INTO catalog_products
     (id,slug,kind,category,game,product_type,title,description,price_coin_minor,availability,fulfillment_mode,popularity,meta,keywords,details,category_id,condition_code,stattrak,weapon,public_enabled)
     VALUES ($1,$1,'skins','Skins','cs2','test-type',$2,'', $3,'unavailable','steam-trade',1,'{}','{}','{"specifications":[],"fulfillment":{"title":"","description":"","requirements":[]}}',$4,$5,$6,$7,$8)`,
     [`vv163-count-${index}`,`vv163-count ${row[6]}`,row[1],row[0],row[2],row[3],row[4],row[5]]);
   }
   const filters={q:'vv163-count needle',categoryId:'knife',condition:'FN',stattrak:'true',weapon:'AK-47',min:'4',max:'8',type:'test-type',game:'cs2',limit:'1',offset:'1'};
   const page=await service.list(filters);
   expect(page.items).toHaveLength(1);
   expect(page.categoryCounts).toEqual({all:5,byCategory:{knife:2,rifle:1,other:2}});
   expect(page.pagination).toEqual({total:2,limit:1,offset:1,hasMore:false});
   const all=await service.list({...filters,categoryId:'',offset:'0'});
   expect(all.categoryCounts).toEqual(page.categoryCounts);
   expect(all.pagination.total).toBe(5);
   expect((await service.list({...filters,categoryId:'other'})).pagination.total).toBe(2);
   // Supplier repricing must affect both the list and the grouped counts.
   const sync=await database.query<{id:string}>("INSERT INTO catalog_sync_runs(source,game,status,observed_at,row_count) VALUES ('sih','cs2','promoted',now(),1) RETURNING id");
   await database.query("INSERT INTO supplier_listings(supplier,game,market_hash_name,available_quantity,price_microusd,last_sync_run_id) VALUES ('sih','cs2','vv163-price',1,10000,$1)",[sync.rows[0]?.id]);
   await database.query("UPDATE catalog_products SET supplier_provider='sih',supplier_item_id='vv163-price' WHERE id='vv163-count-0'");
   const repriced=await service.list(filters);
   expect(repriced.categoryCounts).toEqual({all:4,byCategory:{knife:1,rifle:1,other:2}});
   expect(repriced.pagination.total).toBe(1);
   await database.query("UPDATE catalog_products SET supplier_provider=NULL,supplier_item_id=NULL WHERE id='vv163-count-0'");
   const emptyCategory=await service.list({...filters,categoryId:'gloves'});
   expect(emptyCategory.items).toEqual([]);
   expect(emptyCategory.pagination.total).toBe(0);
   expect(emptyCategory.categoryCounts).toEqual(page.categoryCounts);
   expect((await service.list({...filters,status:'available'})).pagination.total).toBe(0);
   expect((await service.list({...filters,q:'no-vv163-count-match'})).categoryCounts).toEqual({all:0,byCategory:{}});
  } finally {
   await database.query("DELETE FROM catalog_products WHERE id LIKE 'vv163-count-%'");
   await database.query("DELETE FROM supplier_listings WHERE market_hash_name='vv163-price'");
  }
 });
});
