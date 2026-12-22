import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {categoryLabel} from '../src/lib/catalog-labels.ts';

test('all imported English categories have Russian display labels', () => {
  for (const game of ['cs2', 'rust', 'tf2']) {
    const snapshot = JSON.parse(readFileSync(new URL(`../public/catalog-data/${game}.json`, import.meta.url), 'utf8'));
    for (const {name} of snapshot.categories as {name:string}[]) {
      const label = categoryLabel(name);
      assert.match(label, /[А-Яа-яЁё]/u, `${game}: ${name}`);
      if (/[А-Яа-яЁё]/u.test(name)) assert.equal(label, name);
    }
  }
});

test('TF2 inventory categories have Russian labels while item names remain intact', () => {
  const categories = [
    'Antlers', 'Arcade Machine', 'Axe', 'Bagpipes', 'Balaclava', 'Balloon', 'Bandanna', 'Bandolier',
    'Barbeque', 'Bat', 'Battle Banner', 'Bear Head', 'Bell', 'Bells', 'Blanket', 'Blueprints',
    'Bones', 'Bongos', 'Bottle', 'Bottles', 'Bow Tie', 'Bust of Hippocrates', 'Butler', 'Camera',
    'Candy Cane', 'Candy Canes', 'Cauldron', 'Championship Belt', 'Cleaver', 'Coffin', 'Conscience',
    'Cooler', 'Cosmetic Axe', 'Crown', 'Decorative Bullets', 'Decorative Knife', 'Decorative Medkit',
    'Dented Pan', 'Dog Head', 'Dragon Head', 'Duck', 'Ears', 'Electronic Device', 'Eye Patch',
    'Eye Stalks', 'Fishcake', 'Flip-Flops', 'Flower Pot', 'Focused Wave Projector', 'Fuel Tank',
    'Futuristic Sound Device', 'Gambeson', 'Garden Rake', 'Garland', 'Gas-Like Substance', 'Ghost',
    'Gift', 'Glove', 'Gloves', 'Goggles', 'Golf Club', 'Golf Clubs', 'Good Samaritan', 'Guitar',
    'Gunbai', 'Handsome Hand', 'Head Mirror', 'Headband', 'Headset', 'Holiday Hat', 'Holster',
    'Hooves', 'Horns', 'Ice Cream Cone', 'Idol', 'Indivisible Particle Smasher', 'Infestation',
    'Jars', 'Jersey', 'Journal', 'Killstreak Kit', 'Kukri', 'Lantern', 'Lazers', 'Life Support',
    'Lunch Box', 'Lunchbox', 'Machete', 'Mail Bag', 'Mailbox', 'Makeshift Club', 'Medallion',
    'Medi Gun Prototype', 'Muzzle', 'Mystical Lamp', 'Neck Brace', 'Necklace', 'Non-Milk Substance',
    'Overalls', 'Package', 'Pads', 'Parachute', 'Parka', 'Party Favor', 'PDA', 'Peppergun',
    'Photograph', 'Pickaxe', 'Pin', 'Pipe', 'Pocket Square', 'Pork Product', 'Pouch',
    'Professional Killstreak Kit', 'Provisions', 'Pyrovision Goggles', 'Quiver', 'Refreshment',
    'Riding Crop', 'RIFT Fire Axe', 'RIFT Fire Mace', 'Robotic Head', 'Rocket Pack', 'Rose',
    'Safety Apparatus', 'Scar', 'Server Enchantment', 'Severed Arm', 'Shield', 'Shorts',
    'Shoulder Pads', 'Shovel', 'Shroud', 'Skateboard', 'Skull Bat', 'Slacks', 'Slap', 'Sled',
    'Slippers', 'Snack', 'Snow Globe', 'Snowboard', 'Socks', 'Sombrero', 'Speaker',
    'Specialized Killstreak Kit', 'Spikes', 'Spirit Animal', 'Spooky Companion', 'Spurs', 'Staff',
    'Stethoscope', 'Stick Bomb', 'Stocking', 'Strangifier', 'Supplies', 'Tattoos', 'Tool Belt',
    'Tools', 'Towel', 'Treats', 'Tunic', 'Tuxedo', 'Undead Pet', 'Unusualifier', 'Usable Item',
    'Vaccinator', "Veteran's Beret", 'Visor', 'Wetsuit', 'Wings', 'Wound', 'Wrap',
  ];
  for (const key of categories) assert.match(categoryLabel(key), /[А-Яа-яЁё]/u, key);
  assert.equal(categoryLabel('Shield'), 'Щиты');
  assert.equal(categoryLabel("Veteran's Beret"), 'Береты ветеранов');
  assert.equal(categoryLabel('RIFT Fire Axe'), 'Огненные топоры RIFT');
  assert.equal(categoryLabel('Garden Rake'), 'Садовые грабли');
  assert.equal(categoryLabel('Riding Crop'), 'Стеки для верховой езды');
  assert.equal(categoryLabel('Wingstick'), 'Wingstick');
  assert.equal(categoryLabel('Flair!'), 'Flair!');
  assert.equal(categoryLabel('The Vaccinator'), 'The Vaccinator');
});

test('unknown labels remain intact rather than being replaced by a generic category', () => {
  assert.equal(categoryLabel('New category'), 'New category');
});

test('English wear names become Russian attributes rather than part of the finish', async()=>{
 const {expandSnapshot}=await import('../src/lib/reference-catalog.ts');
 const catalog=expandSnapshot({game:'cs2',capturedAt:'2026-10-12',categories:[{id:'rifle',name:'Винтовки'}],rows:[['sample','SCAR-20 | Sirocco Script (Battle-Scarred)','rifle','',100,'SCAR-20','','SCAR-20 | Sirocco Script (Battle-Scarred)']]});
 assert.equal(catalog.products[0].condition,'Закалённое в боях');
 assert.equal(catalog.products[0].finish,'Sirocco Script');
});
