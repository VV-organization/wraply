import {createSafeStorage} from './browser-storage.ts';
import {readCartProducts} from './cart-products.ts';
import {loadProductsByIds} from './catalog-lookup.ts';
import type {Product} from './types';

const storage=createSafeStorage(()=>localStorage);
export const read=(key:string,fallback:string)=>storage.read(key,fallback);
function write(key:string,value:string){storage.write(key,value);window.dispatchEvent(new Event('wraply-store'));}
export function subscribe(listener:()=>void) {
  function external(event:StorageEvent){storage.invalidate(event.key);listener();}
  window.addEventListener('storage',external);
  window.addEventListener('wraply-store',listener);
  return ()=>{window.removeEventListener('storage',external);window.removeEventListener('wraply-store',listener);};
}
export function stringList(raw:string):string[]{
  try {const value:unknown=JSON.parse(raw);return Array.isArray(value)?[...new Set(value.filter((v):v is string=>typeof v==='string'))]:[];}
  catch{return [];}
}
const key='wraply:guest-basket:v1';
export function guestSnapshot(){
  const raw=read(key,'');
  if(raw)return raw;
  const ids=read('wraply:cart','[]');
  return ids==='[]'?'[]':JSON.stringify({ids,cache:read('wraply:cart-products','[]')});
}
export type GuestItem={id:string;slug?:string;priceRevision?:string;name:string;game?:Product['game'];marketHashName?:string};
function item(product:Product):GuestItem{
  return {id:product.id,slug:product.slug,priceRevision:product.priceRevision,name:product.name,game:product.game,marketHashName:product.marketHashName??product.name};
}
export function guestItems(raw:string,catalog:Product[]):GuestItem[]{
  try{
    const parsed=JSON.parse(raw);
    if(Array.isArray(parsed))return parsed.filter(row=>row&&typeof row.id==='string'&&row.id.length<=250&&typeof row.name==='string'&&(!row.slug||typeof row.slug==='string'&&row.slug.length<=250));
    const ids=stringList(parsed.ids),cached=readCartProducts(parsed.cache);
    return ids.map(id=>{
      const p=catalog.find(p=>p.id===id)??cached.find(p=>p.id===id);
      return p?{...item(p),priceRevision:undefined}:{id,name:id};
    });
  }catch{return [];}
}
export async function editGuest(catalog:Product[],incoming:Product[],remove:string[]=[]){
  const update=()=>{
    const rows=guestItems(guestSnapshot(),catalog).filter(p=>!remove.includes(p.id)&&!remove.includes(p.slug??p.id));
    const unique=new Map(rows.map(p=>[p.slug??p.id,p]));
    for(const p of incoming)unique.set(p.slug??p.id,item(p));
    if(unique.size>50)throw new Error('Cart limit');
    write(key,JSON.stringify([...unique.values()]));
  };
  if(navigator.locks)await navigator.locks.request('wraply-guest-cart',update);else update();
}

export type ResolvedItem = {saved:GuestItem; product?:Product; unavailable?:boolean};

// Look up the entire basket together. The API can return a different order or omit delisted items.
export async function resolveGuestBasket(saved: GuestItem[], catalog: Product[], signal: AbortSignal): Promise<ResolvedItem[]> {
  const keys = saved.map(item => item.slug || catalog.find(p => p.id===item.id)?.slug || item.id);
  const items = await loadProductsByIds(keys,catalog,signal);
  const byId = new Map(items.map(item=>[item.id,item]));
  return saved.map((row,index)=>{
    const product = byId.get(keys[index]);
    return product ? {saved:row,product} : {saved:row,unavailable:true};
  });
}
