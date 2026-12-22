import type {Product} from './types.ts';
import type {GameId} from './games.ts';

// Keep saved items in the same editorial order as the server's relevance sort.
const picks:Record<GameId,string[]>={
  cs2:["StatTrak™ M4A4 | Temukau (Factory New)","StatTrak™ Desert Eagle | Ocean Drive (Factory New)","StatTrak™ M4A1-S | Vaporwave (Factory New)","StatTrak™ UMP-45 | Wild Child (Factory New)","StatTrak™ AK-47 | Head Shot (Factory New)","Souvenir Desert Eagle | Starcade (Factory New)"],
  rust:["Rainbow Door","Tempered Chest Plate","No Mercy SKS","Neon Tree Frozen Door"],
  tf2:["The Allbrero","The Nostromo Napalmer","Specialized Killstreak Dragon Slayer Dragon's Fury (Factory New)","Courtly Cuirass"],
};
export function curateCatalog(products:Product[],game:GameId){
  const ranks=new Map(picks[game].map((id,index)=>[id,index]));
  return [...products].sort((a,b)=>(ranks.get(a.marketHashName??'')??ranks.size)-(ranks.get(b.marketHashName??'')??ranks.size) || Number(!a.imageUrl)-Number(!b.imageUrl));
}
