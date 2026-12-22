'use client';
import {useCallback,useEffect,useEffectEvent,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {mapProduct} from './catalog-adapter';
import {CommerceError,request,type CartResult,type Customer} from './commerce';
import {editGuest,guestItems,guestSnapshot,subscribe,resolveGuestBasket,type ResolvedItem as Resolved} from './guest-basket';
import {hasLiveOffer} from './games';
import type {Product} from './types';

type Identity={user:Customer;csrf:string};
type Basket={owner:string;result:CartResult};
type Notice={label:string;count:number};
type SessionState='loading'|'ready'|'failed';

export function useShopCart(catalog:Product[],identity:Identity|null,sessionState:SessionState,onNotice:(notice:Notice)=>void){
  const [basket,setBasket]=useState<Basket|null>(null);
  const [cartError,setCartError]=useState('');
  const [pending,setPending]=useState(0);
  const [revision,setRevision]=useState(0);
  const [guestResult,setGuestResult]=useState<{key:string;rows:Resolved[];failed?:boolean}|null>(null);
  const customer=identity?.user.steam.connected?identity:null;
  const owner=customer?.user.id;
  const snapshot=useSyncExternalStore(subscribe,guestSnapshot,()=>'[]');
  const saved=useMemo(()=>guestItems(snapshot,catalog),[catalog,snapshot]);
  const guestKey=JSON.stringify([saved,revision]);
  useEffect(()=>{
    if(!saved.length)return;
    const controller=new AbortController();
    resolveGuestBasket(saved,catalog,controller.signal).then(rows=>{
      if(!controller.signal.aborted)setGuestResult({key:guestKey,rows});
    }).catch(()=>{if(!controller.signal.aborted)setGuestResult({key:guestKey,rows:[],failed:true});});
    return ()=>controller.abort();
  },[catalog,guestKey,saved]);
  const resolved=guestResult?.key===guestKey?guestResult:null;
  const refreshCart=useCallback(()=>setRevision(n=>n+1),[]);
  const current=basket?.owner===owner?basket?.result:null;
  const channel=useRef<BroadcastChannel|null>(null);
  useEffect(()=>{
    if(!owner)return;
    const updates=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('wraply-customer-cart'):null;
    channel.current=updates;
    if(updates)updates.onmessage=event=>{if(event.data===owner)refreshCart();};
    const visible=()=>{if(document.visibilityState==='visible')refreshCart();};
    window.addEventListener('focus',refreshCart);document.addEventListener('visibilitychange',visible);
    return ()=>{updates?.close();channel.current=null;window.removeEventListener('focus',refreshCart);document.removeEventListener('visibilitychange',visible);};
  },[owner,refreshCart]);
  const queue=useRef<Promise<void>>(Promise.resolve());
  const accept=useCallback((owner:string,result:CartResult)=>{
    setBasket(previous=>previous?.owner===owner&&previous.result.version>result.version?previous:{owner,result});
  },[]);
  const [loaded,setLoaded]=useState('');
  const [loadFailed,setLoadFailed]=useState('');
  const loadKey=JSON.stringify([owner,revision]);
  useEffect(()=>{
    if(!owner)return;
    const controller=new AbortController();
    request<CartResult>('/cart',undefined,{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted){accept(owner,result);setLoaded(loadKey);setLoadFailed('');}
    }).catch(()=>{if(!controller.signal.aborted){setLoaded(loadKey);setLoadFailed(loadKey);}});
    return ()=>controller.abort();
  },[owner,loadKey,accept]);
  const mutate=useCallback((work:(version:number,csrf:string)=>Promise<CartResult>,success?:()=>Promise<void>|void,onError?:()=>void)=>{
    if(!customer)return;
    setPending(n=>n+1);
    queue.current=queue.current.then(async()=>{
      // Read inside the queue so concurrent tabs and consecutive clicks use a current version.
      const latest=await request<CartResult>('/cart');
      const result=await work(latest.version,customer.csrf);
      accept(customer.user.id,result);
      channel.current?.postMessage(customer.user.id);
      await success?.();
    }).catch(error=>{
      onError?.();
      setCartError(error instanceof CommerceError && error.status===409?'Цена, наличие или состав корзины изменились. Проверьте выбор ещё раз.':'Не удалось обновить корзину. Повторите действие.');
      refreshCart();
    }).finally(()=>setPending(n=>n-1));
  },[customer,accept,refreshCart]);
  const merge=useCallback((products:Product[],success?:()=>Promise<void>|void,onError?:()=>void)=>{
    if(products.length===0 || !products.every(hasLiveOffer)){setCartError('Один из предметов недоступен. Проверьте выбор.');return;}
    const items=[...new Map(products.map(p=>[p.slug,{productSlug:p.slug,priceRevision:p.priceRevision}])).values()];
    const key=crypto.randomUUID();
    mutate((expectedCartVersion,csrf)=>request<CartResult>('/cart/items/merge',{expectedCartVersion,items},{key,csrf}),success,onError);
  },[mutate]);
  const migrationToken=useRef('');
  const [skipped,setSkipped]=useState('');
  const [mergeFailure,setMergeFailure]=useState('');
  const migrationId=JSON.stringify([owner,saved]);
  const changes=resolved?.rows.some(({saved,product})=>!product||!hasLiveOffer(product)||product.priceRevision!==saved.priceRevision);
  const migrate=useCallback((rows:Resolved[])=>{
    const products=rows.flatMap(row=>row.product&&hasLiveOffer(row.product)?[row.product]:[]);
    const ids=rows.filter(row=>row.product&&hasLiveOffer(row.product)).map(row=>row.saved.id);
    merge(products,()=>editGuest(catalog,[],ids),()=>setMergeFailure(migrationId));
  },[merge,catalog,migrationId]);
  useEffect(()=>{
    if(!owner||!current||!resolved?.rows.length||changes||migrationToken.current===migrationId)return;
    migrationToken.current=migrationId;
    migrate(resolved.rows);
  },[owner,current,resolved,changes,migrationId,migrate]);
  const mergePending=!!owner&&saved.length>0;
  const review=mergePending&&resolved?.rows.length&&changes&&skipped!==migrationId?resolved.rows:null;
  const retryMerge=mergePending&&resolved?.rows.length&&mergeFailure===migrationId?()=>{setMergeFailure('');migrate(resolved.rows);}:null;
  const additions=useRef(new Map<string,{products:Product[];owner?:string}>());
  const [awaitingSession,setAwaitingSession]=useState(false);
  function cancelAdditions(){
    additions.current.clear();
    setAwaitingSession(false);
  }
  function saveProducts(products:Product[]){
    const notice=()=>onNotice({count:products.length,label:products.length===1?products[0].name:products.map(p=>p.weapon).join(' + ')});
    if(customer){merge(products,notice);return;}
    void editGuest(catalog,products).then(notice).catch(()=>setCartError('Не удалось сохранить предметы. В корзине может быть до 50 предметов.'));
  }
  const resumeAdditions=useEffectEvent(()=>{
    const pending=[...additions.current.values()];
    cancelAdditions();
    for(const intent of pending){
      if(intent.owner&&intent.owner!==owner)setCartError('Аккаунт изменился. Добавьте выбранные предметы ещё раз.');
      else saveProducts(intent.products);
    }
  });
  useEffect(()=>{
    if(sessionState!=='ready'||!awaitingSession)return;
    let active=true;
    queueMicrotask(()=>{if(active)resumeAdditions();});
    return ()=>{active=false;};
  },[sessionState,awaitingSession,owner]);
  function addMany(products:Product[]){
    if(!products.length||!products.every(hasLiveOffer)){setCartError('Один из предметов недоступен. Проверьте выбор.');return;}
    const unique=[...new Map(products.map(p=>[p.slug,p])).values()];
    if(sessionState==='ready'){saveProducts(unique);return;}
    const key=JSON.stringify(unique.map(p=>p.slug).sort());
    additions.current.set(key,{products:unique,owner});
    setAwaitingSession(true);
  }
  function remove(id:string){
    if(!customer){const savedId=resolved?.rows.find(row=>row.product?.slug===id)?.saved.id;void editGuest(catalog,[],savedId?[id,savedId]:[id]);return;}
    mutate((expectedCartVersion,csrf)=>request<CartResult>('/cart/items/'+encodeURIComponent(id),{expectedCartVersion},{method:'DELETE',csrf,key:crypto.randomUUID()}));
  }
  const guestCart=saved.flatMap(row=>{
    const record=resolved?.rows.find(r=>r.saved.id===row.id);
    if(record?.unavailable)return [];
    const p=record?.product??catalog.find(p=>p.id===row.id||!!row.slug&&p.slug===row.slug);
    return p?[p]:[];
  });
  const cart=current&&owner?current.items.map(line=>({...mapProduct(line.product),priceMinor:line.unitPriceCoinMinor})):owner?[]:guestCart;
  const guestMissing=!owner&&resolved?resolved.rows.filter(r=>!r.product):[];
  return {cart,guestMissing,cartVersion:current?.version??0,canCheckout:!!current?.canCheckout,
    cartLoading:pending>0||!!owner&&loaded!==loadKey||!!saved.length&&!resolved,
    awaitingSession:awaitingSession&&sessionState==='loading',sessionFailed:awaitingSession&&sessionState==='failed',cancelAdditions,
    cartError,cartReadFailed:!!resolved?.failed||loadFailed===loadKey,retryMerge,
    dismissError:()=>setCartError(''),refreshCart,
    review,skipReview:()=>setSkipped(migrationId),confirmReview:()=>{if(review)migrate(review);},
    discardReview:()=>editGuest(catalog,[],saved.map(row=>row.id)),
    add:(p:Product)=>addMany([p]),addMany,remove};
}
