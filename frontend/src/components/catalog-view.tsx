"use client";
import {MotionButton} from '@/components/motion-button';
import {useEffect,useRef,useState} from "react";
import {usePathname,useSearchParams} from "next/navigation";
import {invalidPriceRange,type Filters} from "@/lib/filters";
import {games,gameId,itemNoun,type GameId} from "@/lib/games";
import {useShop} from "./shop-provider";
import {ProductCard} from "./products";
import {Modal} from "./modal";
import {Icon} from "./icon";
import {ChoicePanel} from "./choice-panel";
import {categoryLabel} from "@/lib/catalog-labels";
import {legacyCategory} from "@/lib/reference-catalog";
import {useGameCatalog,useSavedProducts} from "./use-game-catalog";
export function CatalogView(){
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{root.current?.removeAttribute("data-motion-pending");},[]);
  const shop=useShop();const params=useSearchParams();
  const pathname=(process.env.NEXT_PUBLIC_BASE_PATH??"")+usePathname();
  const saved=params.get('saved')==='1';
  const favorites=useSavedProducts(shop.favorites,shop.products);
  const game=gameId(params.get('game')??(saved?favorites.products?.[0]?.game:null));
  const selectedGame=games.find(g=>g.id===game)!;
  const [showFilters,setShowFilters]=useState(false);
  const category=legacyCategory(params.get('category')??'all');
  const filters:Filters={query:params.get("q")??"",category,condition:game==='cs2'?params.get("condition")??"":"",min:params.get("min")??"",max:params.get("max")??"",sort:params.get("sort")??"featured",stattrak:game==='cs2'&&params.get("stattrak")==="1"};
  function update(values:Record<string,string|boolean>){const next=new URLSearchParams(window.location.search);for(const [key,value] of Object.entries(values)){if(value===false||value===""||value==="all")next.delete(key);else next.set(key,value===true?"1":String(value));}window.history.replaceState(null,"",`${pathname}?${next}`);}
  function selectGame(value:GameId){update({game:value,category:'',condition:'',stattrak:false,sort:filters.sort==='float'?'price-asc':filters.sort});}
  function reset(){window.history.replaceState(null,'',`${pathname}?game=${game}`);}
  const invalidRange=invalidPriceRange(filters.min,filters.max);
  const result=useGameCatalog(game,filters,saved,saved?favorites.products:undefined);
  const {catalog,total,counts,hasMore,loading,more}=result;
  const error=result.error||(saved&&favorites.error);
  const retry=saved&&favorites.error?favorites.retry:result.retry;
  const products=catalog?.products??[];
  const savedCount=favorites.products?.filter(p=>p.game===game).length??0;
  const active=Boolean(filters.query||category!=='all'||filters.condition||filters.min||filters.max||filters.stattrak||saved);
  const sorts=[{value:'featured',label:'Выбор Wraply'},{value:'price-asc',label:'Сначала дешевле'},{value:'price-desc',label:'Сначала дороже'},{value:'name-asc',label:'Название А–Я'},{value:'name-desc',label:'Название Я–А'}];
  return <div ref={root} data-motion-pending="" className="page-container catalog-page">
    <div className="catalog-intro"><h1>Каталог скинов</h1><p>Предметы для Counter-Strike 2, Rust и Team Fortress 2.</p></div>
    <div className="catalog-games" role="group" aria-label="Выбор игры">{games.map(g=><MotionButton key={g.id} aria-pressed={game===g.id} onClick={()=>selectGame(g.id)}><span className="game-name">{g.id==='tf2'?<><span className="game-full-name">{g.name}</span><span className="game-short-name">TF2</span></>:g.name}</span><span className="game-description">{g.description}</span><span className="game-mark" aria-hidden="true"><Icon name={game===g.id?'diagonal':'plus'} size={24}/></span></MotionButton>)}</div>
    <div className="catalog-toolbar multi-game-toolbar">
      <label className="search-input"><Icon name="search"/><input type="search" aria-label="Поиск по предметам" placeholder={`Найти в ${selectedGame.name}`} value={filters.query} onChange={e=>update({q:e.target.value})}/>{filters.query&&<MotionButton aria-label="Очистить поиск" onClick={()=>update({q:''})}><Icon name="close" size={16}/></MotionButton>}</label>
      <div className="category-control"><ChoicePanel drawer label="Категория" value={category} disabled={!catalog} options={[{value:'all',label:'Все категории',detail:`${counts.all.toLocaleString('ru')} ${itemNoun(counts.all)}`},...(catalog?.categories??[]).map(c=>({value:c.id,label:categoryLabel(c.name),detail:`${counts.byCategory[c.id]??0} ${itemNoun(counts.byCategory[c.id]??0)}`}))]} onChange={value=>update({category:value})}/></div>
      <div className="sort-control"><ChoicePanel drawer label="Сортировка" value={filters.sort} options={sorts} onChange={value=>update({sort:value})}/></div>
      <MotionButton className="button secondary filter-toggle" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}><Icon name="filter"/>Фильтры</MotionButton>
    </div>
    <div className="catalog-layout">
      {showFilters&&<Modal title="Фильтры каталога" className="catalog-drawer" onClose={()=>setShowFilters(false)} footer={<MotionButton className="button primary full" onClick={()=>setShowFilters(false)}>Показать {total.toLocaleString("ru")} {itemNoun(total)} <Icon name="arrow"/></MotionButton>}><aside className={`catalog-filters ${showFilters?'filters-open':''} ${game!=='cs2'?'simple-filters':''}`} aria-label="Фильтры каталога">
        <div className="filter-heading"><h2>Фильтры</h2>{active&&<MotionButton className="subtle-button" onClick={reset}>Сбросить</MotionButton>}</div>
        <fieldset><legend>Цена в Wraps</legend><div className="price-range"><input aria-label="Цена от, Wraps" placeholder="От" inputMode="decimal" value={filters.min} onChange={e=>update({min:e.target.value})}/><span>—</span><input aria-label="Цена до, Wraps" placeholder="До" inputMode="decimal" value={filters.max} onChange={e=>update({max:e.target.value})}/></div><p className="fine-print">1 Wraps = 1,8 ₽</p>{invalidRange&&<p className="form-message" role="alert">Проверьте диапазон цен.</p>}</fieldset>
        {game==='cs2'&&<><fieldset><legend>Состояние</legend>{[["","Любое"],["FN","Прямо с завода"],["MW","Немного поношенное"],["FT","После полевых испытаний"],["WW","Поношенное"],["BS","Закалённое в боях"]].map(([code,name])=><label className="filter-option" key={code}><input type="radio" name="condition" checked={filters.condition===code} onChange={()=>update({condition:code})}/><span>{name}</span>{code&&<small>{code}</small>}</label>)}</fieldset><label className="filter-option stattrak-filter"><input type="checkbox" checked={filters.stattrak} onChange={e=>update({stattrak:e.target.checked})}/><span>Только StatTrak™</span></label></>}
      </aside></Modal>}
      <section className="catalog-results" aria-label="Результаты поиска" aria-busy={loading&&!error}>
        <div className="catalog-results-bar"><div className="results-count" role="status"><span>{catalog?total.toLocaleString('ru'):'—'}</span> {itemNoun(total)} · {selectedGame.name}</div><MotionButton className={`saved-filter ${saved?'active':''}`} aria-pressed={saved} onClick={()=>update({saved:!saved})}><Icon name="heart" size={17}/>Избранное <span>{savedCount}</span></MotionButton></div>
        {active&&<div className="filter-chips" aria-label="Активные фильтры">{filters.query&&<MotionButton onClick={()=>update({q:''})}>«{filters.query}» ×</MotionButton>}{category!=='all'&&<MotionButton onClick={()=>update({category:''})}>{categoryLabel(catalog?.categories.find(c=>c.id===category)?.name??category)} ×</MotionButton>}{filters.condition&&<MotionButton onClick={()=>update({condition:''})}>{filters.condition} ×</MotionButton>}{filters.stattrak&&<MotionButton onClick={()=>update({stattrak:false})}>StatTrak™ ×</MotionButton>}{(filters.min||filters.max)&&<MotionButton onClick={()=>update({min:'',max:''})}>Цена: {filters.min||'0'} — {filters.max||'∞'} Wraps ×</MotionButton>}{saved&&<MotionButton onClick={()=>update({saved:false})}>Избранное ×</MotionButton>}<MotionButton onClick={reset}>Сбросить всё</MotionButton></div>}
        {error?<div className="empty-state" role="alert"><h2>Каталог не загрузился</h2><p>Проверьте подключение и повторите загрузку.</p><MotionButton className="button primary" onClick={retry}>Повторить</MotionButton></div>:!catalog?<div className="catalog-loading" role="status"><span className="loading-mark" aria-hidden="true">/</span>Загружаем предметы {selectedGame.name}</div>:products.length?<><h2 className="sr-only">Предметы каталога</h2><div className="product-grid">{products.map((p,index)=><ProductCard key={p.id} product={p} imagePriority={index<3}/>)}</div><div className="catalog-pagination"><span role="status">Показано {products.length} из {total.toLocaleString('ru')}</span>{hasMore&&<MotionButton className="button secondary" onClick={more} disabled={loading}>Показать ещё <Icon name="plus"/></MotionButton>}</div></>:<div className="empty-state"><Icon name="search" size={34}/><h2>Ничего не нашлось</h2><p>Измените название в поиске или снимите фильтры.</p><MotionButton className="button primary" onClick={reset}>Сбросить фильтры</MotionButton></div>}
      </section>
    </div>
  </div>;
}
