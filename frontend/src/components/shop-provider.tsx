"use client";
import {createContext,useCallback,useContext,useEffect,useState,type ReactNode} from "react";
import Link, {MotionButton} from "@/components/motion-button";
import {usePathname} from "next/navigation";
import type {Catalog,Product} from "@/lib/types";
import {CommerceError,request,type Customer,type StoreConfig,type Wallet} from '@/lib/commerce';
import {useFavorites} from '@/lib/use-favorites';
import {useShopCart} from '@/lib/use-shop-cart';
import {useResource} from '@/lib/use-resource';
import {Modal} from "./modal";
import {Icon} from "./icon";
import {formatMinor} from '@/lib/money';

type Identity={user:Customer;csrf:string};
type Notice={label:string;count:number};
type Shop=Catalog & ReturnType<typeof useShopCart> & {
  notice:Notice|null;dismissNotice:()=>void;favorites:string[];toggleFavorite:(id:string)=>void;
  user:Customer|null;csrf:string;loggedIn:boolean;sessionLoading:boolean;sessionError:string;refreshSession:()=>void;
  login:(mode?:'steam'|'email',returnTo?:string)=>void;logout:()=>void;tradeConfigured:boolean;saveTradeUrl:(url:string)=>Promise<void>;
  wallet:Wallet|undefined;walletError:boolean;refreshWallet:()=>void;config:StoreConfig|undefined;
  previewProduct:Product|null;setPreviewProduct:(p:Product|null)=>void;
};
const ShopContext=createContext<Shop|null>(null);
export function useShop(){const value=useContext(ShopContext);if(!value)throw new Error("Missing shop");return value;}

async function readIdentity(signal:AbortSignal):Promise<Identity>{
  const {token}=await request<{token:string}>('/session/csrf',undefined,{signal});
  const user=await request<Customer>('/session/me',undefined,{signal});
  if(!token||!user.id||typeof user.steam?.connected!=='boolean')throw new Error('Invalid session');
  return {user,csrf:token};
}

export function ShopProvider({catalog,children}:{catalog:Catalog;children:ReactNode}) {
  const pathname=usePathname();
  const [identity,setIdentity]=useState<Identity|null>(null);
  const [sessionLoading,setSessionLoading]=useState(true);
  const [sessionError,setSessionError]=useState('');
  const [revision,setRevision]=useState(0);
  const refreshSession=useCallback(()=>{setSessionLoading(true);setRevision(n=>n+1);},[]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('wraply-identity'):null;
    if(channel)channel.onmessage=refreshSession;
    const visible=()=>{if(document.visibilityState==='visible')refreshSession();};
    document.addEventListener('visibilitychange',visible);
    window.addEventListener('pageshow',refreshSession);
    return ()=>{channel?.close();document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',refreshSession);};
  },[refreshSession]);
  useEffect(()=>{
    const controller=new AbortController();
    async function load(){
      setSessionLoading(true);setSessionError('');
      try{
        let identity:Identity;
        try{identity=await readIdentity(controller.signal);}
        catch(error){
          if(controller.signal.aborted||!(error instanceof TypeError||error instanceof CommerceError&&error.status>=500))throw error;
          identity=await readIdentity(controller.signal);
        }
        if(!controller.signal.aborted)setIdentity(previous=>previous?.csrf===identity.csrf&&JSON.stringify(previous.user)===JSON.stringify(identity.user)?previous:identity);
      }catch(error){
        if(controller.signal.aborted)return;
        setIdentity(null);
        if(!(error instanceof CommerceError&&error.status===401))setSessionError('Не удалось проверить сессию. Попробуйте ещё раз.');
      }finally{if(!controller.signal.aborted)setSessionLoading(false);}
    }
    void load();return ()=>controller.abort();
  },[revision]);
  const user=identity?.user??null,owner=user?.id??'';
  const wallet=useResource<Wallet>(user?.steam.connected?'/wallet/me':null,owner);
  const config=useResource<StoreConfig>('/storefront/config');
  const trade=useResource<{configured:boolean}>(user?.steam.connected?'/me/steam-trade-url/status':null,owner);
  const [savedFor,setSavedFor]=useState('');
  const [notice,setNotice]=useState<Notice|null>(null);
  const cart=useShopCart(catalog.products,identity,sessionLoading?'loading':sessionError?'failed':'ready',setNotice);
  const [previewProduct,setPreviewProduct]=useState<Product|null>(null);
  const [returnTo,setReturnTo]=useState<string>();
  const [dialog,setDialog]=useState<'steam'|'email'|'logout'|null>(null);
  const [previous,setPrevious]=useState({pathname,owner});
  if(previous.pathname!==pathname||previous.owner!==owner){
    setPrevious({pathname,owner});setNotice(null);setPreviewProduct(null);setDialog(null);
    if(previous.owner!==owner)setSavedFor('');
  }
  const {favorites,toggleFavorite,favoritesError,retryFavorites}=useFavorites(identity,!sessionLoading&&!sessionError,request);
  async function saveTradeUrl(url:string){
    if(!identity)throw new Error('Session expired');
    const result=await request<{configured:boolean}>('/me/steam-trade-url',{tradeUrl:url},{method:'PUT',csrf:identity.csrf});
    if(result?.configured!==true)throw new Error('Trade URL was not confirmed');
    setSavedFor(identity.user.id);trade.reload();
  }
  function changed(){
    setDialog(null);refreshSession();
    if(typeof BroadcastChannel!=='undefined'){const channel=new BroadcastChannel('wraply-identity');channel.postMessage('changed');channel.close();}
  }
  return <ShopContext.Provider value={{...catalog,...cart,user,csrf:identity?.csrf??'',loggedIn:!!user,sessionLoading,sessionError,refreshSession,
    login:(mode='steam',target)=>{setReturnTo(target);setDialog(mode);},logout:()=>setDialog('logout'),saveTradeUrl,tradeConfigured:!!owner&&(trade.data?.configured===true||savedFor===owner),
    wallet:wallet.data,walletError:wallet.failed,refreshWallet:wallet.reload,config:config.data,previewProduct,setPreviewProduct,
    notice,dismissNotice:()=>setNotice(null),favorites,toggleFavorite}}>
    {children}
    {favoritesError&&<div className="cart-notice" role="alert">{favoritesError} <MotionButton className="text-link" onClick={retryFavorites}>Повторить</MotionButton></div>}
    {!previewProduct&&<CartNotice/>}
    {dialog&&<IdentityDialog mode={dialog} target={returnTo} close={()=>setDialog(null)} changed={changed}/>}
    {cart.sessionFailed&&<Modal title="Корзина" onClose={cart.cancelAdditions}><h2>Корзина</h2><p role="alert">{sessionError}</p><div className="dialog-actions"><MotionButton className="button primary" onClick={refreshSession}>Повторить</MotionButton><MotionButton className="button secondary" onClick={cart.cancelAdditions}>Отмена</MotionButton></div></Modal>}
    {cart.cartError&&<Modal title="Корзина" onClose={cart.dismissError}><h2>Корзина</h2><p role="alert">{cart.cartError}</p><MotionButton className="button primary" onClick={cart.dismissError}>Закрыть</MotionButton></Modal>}
    {!cart.cartError&&cart.review&&<Modal title="Проверьте корзину" onClose={cart.skipReview}><h2>Проверьте корзину</h2><p className="muted">Цена или наличие изменились с момента выбора.</p>
      {cart.review.map(({saved,product})=><p key={saved.id}>{product?.name??saved.name} · {product?.availability==='available'?formatMinor(product.priceMinor)+' Wraps':'Недоступен'}</p>)}
      <MotionButton className="button primary full" disabled={cart.cartLoading||!cart.review.some(row=>row.product?.availability==='available')} onClick={cart.confirmReview}>Добавить доступные предметы</MotionButton>
      <MotionButton className="button secondary full" disabled={cart.cartLoading} onClick={()=>void cart.discardReview()}>Убрать из гостевой корзины</MotionButton>
    </Modal>}
  </ShopContext.Provider>;
}

function IdentityDialog({mode,close,changed,target}:{target?:string;mode:'steam'|'email'|'logout';close:()=>void;changed:()=>void}){
  const shop=useShop();
  const [email,setEmail]=useState(shop.user?.email?.address??'');
  const [challenge,setChallenge]=useState(''),[code,setCode]=useState('');
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function submit(){
    if(busy)return;
    setBusy(true);setMessage('');
    try{
      if(mode==='logout'){await request('/session/logout',{},{csrf:shop.csrf});changed();return;}
      if(challenge){
        await request('/auth/email/challenges/'+encodeURIComponent(challenge)+'/verify',{code},{csrf:shop.csrf});
        changed();
      }else{
        const response=await request<{id:string}>('/auth/email/challenges',{email:email.trim(),purpose:'link_email'},{csrf:shop.csrf});
        setChallenge(response.id);
      }
    }catch(error){
      if(error instanceof CommerceError && error.status===429) setMessage('Слишком много попыток. Попробуйте через минуту.');
      else if(error instanceof CommerceError && error.code==='EMAIL_ALREADY_LINKED') setMessage('Эта почта уже привязана к другому аккаунту.');
      else if(error instanceof CommerceError && error.code==='ACCOUNT_EMAIL_EXISTS') setMessage('В этом аккаунте уже есть подтверждённая почта.');
      else if(error instanceof CommerceError && error.code==='EMAIL_DELIVERY_UNAVAILABLE') setMessage('Сейчас не удаётся отправить письмо. Повторите позже.');
      else if(mode==='logout') setMessage('Не удалось завершить сессию.');
      else setMessage(challenge?'Не удалось подтвердить код. Проверьте его или запросите новый.':'Не удалось отправить код. Проверьте почту и повторите.');
    }finally{setBusy(false);}
  }
  if(mode==='logout')return <Modal title="Выйти из аккаунта?" onClose={close}><h2>Выйти из аккаунта?</h2><p className="muted">Выбранные скины останутся в корзине аккаунта.</p><div className="dialog-actions"><MotionButton className="button primary" autoFocus onClick={close}>Остаться</MotionButton><MotionButton className="button secondary" disabled={busy} onClick={()=>void submit()}>Выйти</MotionButton></div>{message&&<p role="alert">{message}</p>}</Modal>;
  if(mode==='steam'){
    const returnTo=target?.startsWith('/account?')?target:window.location.pathname==='/'?'/account':window.location.pathname+window.location.search;
    return <Modal title="Личный кабинет" onClose={close}><div className="dialog-symbol"><Icon name="steam" size={32}/></div><h2>Личный кабинет</h2><p className="muted">Сохраните ссылку на обмен и настройте получение предметов в личном кабинете.</p><form action="/api/auth/steam/start" method="get">
      <input type="hidden" name="returnTo" value={returnTo}/>
      <MotionButton className="button primary full" type="submit">Войти через Steam <Icon name="arrow"/></MotionButton>
    </form></Modal>;
  }
  return <Modal title="Подтвердить почту" onClose={close}><h2>Подтвердить почту</h2><p className="muted">Подтвердите почту один раз для пополнения баланса Wraps. Если уже пополняли Steam, укажите ту же почту, чтобы увидеть платежи в истории.</p>
    <form className="ym-hide-content ym-disable-submit" onSubmit={e=>{e.preventDefault();void submit();}}>
      <label className="field-label" htmlFor="auth-email">Электронная почта</label>
      <input className="text-input" id="auth-email" type="email" autoComplete="email" disabled={!!challenge||busy} required value={email} onChange={e=>setEmail(e.target.value)}/>
      {challenge&&<><label className="field-label" htmlFor="auth-code">Код из письма</label><p className="fine-print">Введите 6 цифр. Код действует 10 минут.</p><input id="auth-code" className="text-input" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" value={code} required maxLength={6} onChange={e=>setCode(e.target.value)}/><MotionButton className="text-link" type="button" disabled={busy} onClick={()=>{setCode('');setMessage('');setChallenge('');}}>Изменить почту или запросить новый код</MotionButton></>}
      <MotionButton className="button primary full" type="submit" disabled={busy}>{busy?'Подождите…':challenge?'Подтвердить':'Получить код'} <Icon name="arrow"/></MotionButton>
      {message&&<p role="alert">{message}</p>}
    </form>
  </Modal>;
}
export function CartNotice(){
 const shop=useShop();
 return <div role="status" aria-live="polite" aria-atomic="true">{shop.awaitingSession?<div className="cart-notice"><Icon name="clock"/><div><strong>Проверяем сессию…</strong></div><MotionButton className="icon-button" aria-label="Отменить добавление" onClick={shop.cancelAdditions}><Icon name="close" size={18}/></MotionButton></div>:shop.notice&&<div className="cart-notice"><span className="notice-check"><Icon name="check"/></span><div><strong>{shop.notice.count>1?"Пара добавлена в корзину":"Добавлено в корзину"}</strong><span>{shop.notice.label}</span></div><Link href="/cart" onClick={()=>{shop.dismissNotice();shop.setPreviewProduct(null);}}>В корзину <Icon name="arrow" size={16}/></Link><MotionButton className="icon-button" aria-label="Закрыть уведомление" onClick={shop.dismissNotice}><Icon name="close" size={18}/></MotionButton></div>}</div>;
}
