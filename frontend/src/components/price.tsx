import {formatMinor,wrapsToRub} from "@/lib/money";
export function Price({minor,large=false,available=true}:{minor:number;large?:boolean;available?:boolean}) {
  if (!available) return <div className="price"><span className="price-main">Нет в продаже</span></div>;
  return <div className={`price ${large?"price-large":""} ${minor>=100_000_000?"price-long":""}`}><span className="price-main">{formatMinor(minor)} <small>Wraps</small></span><small className="price-rub">≈ {formatMinor(wrapsToRub(minor))} ₽</small></div>;
}
