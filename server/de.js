// German colour names for catalogue entries that only come in English.
// Bambu Lab uses its official German names (see catalog.js); everything else is translated here.

// Base colours: can end a compound ("Hell" + "blau").
const BASE = {
  black: 'Schwarz', white: 'Weiß', grey: 'Grau', gray: 'Grau', red: 'Rot', blue: 'Blau', green: 'Grün', yellow: 'Gelb',
  orange: 'Orange', purple: 'Lila', violet: 'Violett', pink: 'Pink', brown: 'Braun', gold: 'Gold', silver: 'Silber',
  beige: 'Beige', turquoise: 'Türkis', bronze: 'Bronze', copper: 'Kupfer', magenta: 'Magenta', cyan: 'Cyan',
};

// Form a word takes directly in front of a base colour: "Sky Blue" becomes "Himmelblau".
const PREFIX = {
  light: 'Hell', dark: 'Dunkel', deep: 'Tief', jet: 'Tief', bright: 'Leucht', pastel: 'Pastell', neon: 'Neon', fluo: 'Neon',
  sky: 'Himmel', navy: 'Marine', marine: 'Marine', royal: 'Royal', midnight: 'Mitternachts', night: 'Nacht', ice: 'Eis', snow: 'Schnee',
  ocean: 'Ozean', sea: 'Meeres', water: 'Wasser', aqua: 'Aqua', azure: 'Azur', cobalt: 'Kobalt', sapphire: 'Saphir', indigo: 'Indigo', steel: 'Stahl',
  forest: 'Wald', grass: 'Gras', army: 'Armee', military: 'Militär', olive: 'Oliv', mint: 'Mint', lime: 'Limetten', emerald: 'Smaragd',
  jade: 'Jade', pine: 'Kiefern', apple: 'Apfel', jungle: 'Dschungel', pistachio: 'Pistazien', moss: 'Moos',
  lemon: 'Zitronen', sun: 'Sonnen', sunny: 'Sonnen', sunshine: 'Sonnen', sunflower: 'Sonnenblumen', almond: 'Mandel', banana: 'Bananen', signal: 'Signal', traffic: 'Verkehrs',
  fire: 'Feuer', blood: 'Blut', wine: 'Wein', cherry: 'Kirsch', brick: 'Ziegel', coral: 'Korallen', raspberry: 'Himbeer', ruby: 'Rubin', crimson: 'Karmin',
  bone: 'Knochen', pure: 'Rein', cold: 'Kalt', warm: 'Warm', milky: 'Milch', cream: 'Creme', ivory: 'Elfenbein', pearl: 'Perl', cotton: 'Baumwoll',
  chocolate: 'Schokoladen', coffee: 'Kaffee', mocha: 'Mokka', chestnut: 'Kastanien', earth: 'Erd', sand: 'Sand', clay: 'Lehm', cocoa: 'Kakao',
  ash: 'Asch', slate: 'Schiefer', iron: 'Eisen', graphite: 'Graphit', anthracite: 'Anthrazit', charcoal: 'Anthrazit', stone: 'Stein', cement: 'Zement', mouse: 'Maus', space: 'Space',
  hot: 'Knall', baby: 'Baby', candy: 'Candy', rose: 'Rosen', peach: 'Pfirsich', lavender: 'Lavendel', lilac: 'Flieder', grape: 'Trauben',
  desert: 'Wüsten', autumn: 'Herbst', honey: 'Honig', mustard: 'Senf', copper: 'Kupfer', gold: 'Gold', silver: 'Silber',
  savannah: 'Savannen', lava: 'Lava', fossil: 'Fossil', seafoam: 'Meerschaum', lotus: 'Lotus', sakura: 'Sakura', sunrise: 'Sonnenaufgangs', electric: 'Elektro', wood: 'Holz', muted: 'Gedeckt', periwinkle: 'Immergrün',
  lake: 'See', misty: 'Nebel', mist: 'Nebel', strawberry: 'Erdbeer', ceramic: 'Keramik', caramel: 'Karamell', turquoise: 'Türkis', glacier: 'Gletscher', arctic: 'Arktis', titan: 'Titan', smoke: 'Rauch', smoky: 'Rauch',
};

// Standalone words.
const WORD = {
  ...BASE,
  light: 'Hell', dark: 'Dunkel', deep: 'Tief', bright: 'Leuchtend', pastel: 'Pastell', neon: 'Neon', fluo: 'Neon', fluorescent: 'Fluoreszierend', fluorescence: 'Fluoreszierend',
  luminous: 'Leuchtend', glow: 'Nachleuchtend', matte: 'Matt', matt: 'Matt', glossy: 'Glänzend', satin: 'Satin', metallic: 'Metallic', metal: 'Metall',
  marble: 'Marmor', wood: 'Holz', glitter: 'Glitzer', sparkle: 'Glitzer', rainbow: 'Regenbogen', multicolor: 'Mehrfarbig', multicolour: 'Mehrfarbig',
  dual: 'Zweifarbig', tri: 'Dreifarbig', gradient: 'Verlauf', color: 'Farbe', colour: 'Farbe', colors: 'Farben',
  transparent: 'Transparent', translucent: 'Transluzent', clear: 'Klar', natural: 'Natur', nature: 'Natur', frosted: 'Gefrostet', strawberry: 'Erdbeere', ceramic: 'Keramik', lake: 'See', misty: 'Nebel',
  golden: 'Gold', teal: 'Petrol', olive: 'Oliv', mint: 'Mint', lime: 'Limette', lemon: 'Zitrone', peach: 'Pfirsich', apple: 'Apfel', cherry: 'Kirsche',
  grape: 'Traube', raspberry: 'Himbeere', banana: 'Banane', watermelon: 'Wassermelone', apricot: 'Aprikose', tangerine: 'Mandarine',
  chocolate: 'Schokolade', coffee: 'Kaffee', mocha: 'Mokka', caramel: 'Karamell', sand: 'Sand', khaki: 'Khaki', tan: 'Hellbraun', skin: 'Hautfarbe', bone: 'Knochen',
  lavender: 'Lavendel', lilac: 'Flieder', mauve: 'Malve', rose: 'Rosé', coral: 'Koralle', fuchsia: 'Fuchsia', burgundy: 'Burgunder', wine: 'Weinrot',
  navy: 'Marineblau', sky: 'Himmel', ocean: 'Ozean', sea: 'Meer', water: 'Wasser', ice: 'Eis', snow: 'Schnee', fire: 'Feuer', forest: 'Wald', grass: 'Gras',
  pine: 'Kiefer', army: 'Armee', military: 'Militär', midnight: 'Mitternacht', night: 'Nacht', cream: 'Creme', ivory: 'Elfenbein', pearl: 'Perlmutt',
  crystal: 'Kristall', diamond: 'Diamant', glass: 'Glas', steel: 'Stahl', iron: 'Eisen', aluminium: 'Aluminium', aluminum: 'Aluminium',
  anthracite: 'Anthrazit', charcoal: 'Anthrazit', graphite: 'Graphit', slate: 'Schiefer', ash: 'Asche', emerald: 'Smaragd', sapphire: 'Saphir',
  cobalt: 'Kobalt', azure: 'Azur', burnt: 'Gebrannt', brick: 'Ziegel', clay: 'Lehm', terracotta: 'Terrakotta', earth: 'Erde', desert: 'Wüste',
  autumn: 'Herbst', sunny: 'Sonnig', sunshine: 'Sonnenschein', sunrise: 'Sonnenaufgang', sunset: 'Sonnenuntergang', sunflower: 'Sonnenblume',
  oak: 'Eiche', walnut: 'Walnuss', maple: 'Ahorn', chestnut: 'Kastanie', birch: 'Birke', rosewood: 'Palisander', bamboo: 'Bambus', champagne: 'Champagner',
  almond: 'Mandel', pistachio: 'Pistazie', mushroom: 'Pilz', cotton: 'Baumwolle', jungle: 'Dschungel', arctic: 'Arktis', glacier: 'Gletscher',
  cloud: 'Wolke', shadow: 'Schatten', flame: 'Flamme', blood: 'Blut', honey: 'Honig', mustard: 'Senf', stone: 'Stein', cement: 'Zement',
  cool: 'Kühl', cold: 'Kalt', warm: 'Warm', soft: 'Sanft', muted: 'Gedeckt', vivid: 'Kräftig', medium: 'Mittel', milky: 'Milchig', pure: 'Rein', very: 'Sehr',
  periwinkle: 'Immergrünblau', peanut: 'Erdnuss', ice: 'Eis', moss: 'Moos', seafoam: 'Meerschaum', indigo: 'Indigo', teal: 'Petrol', coral: 'Koralle',
  velvet: 'Samt', stardust: 'Sternenstaub', starlight: 'Sternenlicht', nebula: 'Nebel', lipstick: 'Lippenstift', bubblegum: 'Kaugummi',
  support: 'Stützmaterial', for: 'für', to: 'zu', and: 'und', with: 'mit', the: '',
};

const SPECIAL = { 'wine burgundy': 'Burgunderrot', 'arctic teal': 'Arktis-Petrol', 'electric indigo': 'Elektro-Indigo', 'rose gold': 'Roségold', 'off white': 'Altweiß', 'space gray': 'Space Grau', 'space grey': 'Space Grau', 'gun metal': 'Gunmetal' };

const title = (w) => (w.length > 3 && w === w.toUpperCase() ? w[0] + w.slice(1).toLowerCase() : w);

export function germanName(name) {
  if (!name) return '';
  name = String(name).replace(/glow[- ]in[- ](the[- ])?dark/gi, 'Glow');
  const parts = name.split(/([A-Za-zÀ-ÿ]+)/); // odd indices are words, even indices separators
  const out = [parts[0]];
  for (let i = 1; i < parts.length; i += 2) {
    const w = parts[i].toLowerCase();
    const sep = parts[i + 1] ?? '';
    const next = sep === ' ' && parts[i + 2] ? parts[i + 2].toLowerCase() : null;
    if (next && SPECIAL[`${w} ${next}`]) { out.push(SPECIAL[`${w} ${next}`], parts[i + 3] ?? ''); i += 2; continue; }
    // modifier or colour directly in front of a base colour: one German compound
    const prev = i >= 3 ? parts[i - 2].toLowerCase() : '', after = parts[i + 4] ? parts[i + 4].toLowerCase() : '';
    const pair = BASE[w] && w !== next && !BASE[prev] && !BASE[after]; // "Blue Gray" yes, "Red Green Blue" no
    if (next && BASE[next] && ((PREFIX[w] && !BASE[w]) || pair)) {
      out.push((PREFIX[w] || BASE[w]) + BASE[next].toLowerCase(), parts[i + 3] ?? '');
      i += 2;
      continue;
    }
    const t = WORD[w];
    if (t === '') { continue; }
    out.push(t !== undefined ? t : title(parts[i]), sep);
  }
  return out.join('').replace(/\s+/g, ' ').trim() || String(name);
}
