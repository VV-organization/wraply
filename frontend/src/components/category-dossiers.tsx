'use client';

import {useState} from 'react';
import Link from '@/components/motion-button';
import Image from 'next/image';
import type {Catalog} from '@/lib/types';
import {games, type GameId} from '@/lib/games';
import {categoryLabel} from '@/lib/catalog-labels';
import {Icon} from './icon';
import {Ink} from './ink';
import {GameTabs} from './game-tabs';
import showcase from '@/data/showcase-art.json';
import categoryArt from '@/data/category-art.json';

function CategoryLinks({catalog, game}: {catalog: Catalog; game: GameId}) {
  const categories = game === 'cs2' ? catalog.categories
    : Object.keys(showcase.categoryItems[game]).map(name=>({id:game+':'+name, name}));
  return <div className="class-list">
    {categories.map(category => {
      const sample = (showcase.categoryItems[game] as Record<string,string>)[game==='cs2'?category.id:category.name];
      const image = categoryArt[sample as keyof typeof categoryArt] ?? showcase.assets[sample as keyof typeof showcase.assets];
      return <Link key={category.id} className="class-line"
        href={`/catalog?game=${game}&category=${encodeURIComponent(category.id)}`}>
        {image && <Image src={(process.env.NEXT_PUBLIC_BASE_PATH??'')+image} alt="" width={180} height={106}/>}
        <span>{categoryLabel(category.name)}<Ink/></span><Icon name="diagonal"/>
      </Link>;
    })}
    <Link className="text-link category-all" href={`/catalog?game=${game}`}>
      Все предметы {games.find(item => item.id === game)?.name}<Icon name="diagonal" size={16}/>
    </Link>
  </div>;
}

export function CategoryDossiers({catalog}: {catalog: Catalog}) {
  const [game, setGame] = useState<GameId>('cs2');
  return <section className="wrap-categories" id="categories" aria-labelledby="categories-title">
    <h2 id="categories-title">Категории скинов</h2>
    <GameTabs value={game} onChange={setGame} label="Игра для категорий"/>
    <CategoryLinks catalog={catalog} game={game}/>
  </section>;
}
