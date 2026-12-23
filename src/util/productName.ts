/**
 * Розбір назви товару з чека / каталогу / акції у структуру для порівняння.
 * Парсимо один раз на назву (кеш), далі матчинг працює лише зі структурою.
 */
import { normalizeItemName } from '../db/frequency';

export type ProductFlags = {
  lactoseFree: boolean;
  organic: boolean;
  frozen: boolean;
  nonAlcoholic: boolean;
  /** Обробка мʼяса/риби/фруктів: копчений, вʼялений, сушений… */
  processing: string[];
  flavored: boolean;
  carbonation: 'still' | 'mild' | 'strong' | null;
};

export type ProductName = {
  raw: string;
  norm: string;
  /** Слова без розмірів і відсотків, з розкритими скороченнями. */
  tokens: string[];
  stems: string[];
  brand: string | null;
  /** Тип товару (milk, kefir, fillet…); null — не розпізнано. */
  type: string | null;
  /** Стеми слів, що визначили тип. */
  typeStems: string[];
  meat: string | null;
  /** Жирність / міцність / вміст какао — число перед «%». */
  fatPct: number | null;
  volumeMl: number | null;
  weightG: number | null;
  count: number | null;
  flags: ProductFlags;
};

/** Грубі стем-форми для укр. закінчень (досить для grocery). */
export function stemUk(token: string): string {
  const t = token.toLowerCase();
  if (/^(кур|курка|курки|курча|курчати|куряч.*|курин.*)$/.test(t)) return 'куряч';
  if (/^(яйц|яєц|яєч|яйк)/.test(t)) return 'яйц';
  if (/^молок(о|а|у|ом)$/.test(t)) return 'молок';
  if (/^вод(а|и|у|ою)$/.test(t)) return 'вода';
  if (/^(сік|соку|соки)$/.test(t)) return 'сік';
  if (t.length <= 4) return t;
  const endings = [
    'ями', 'ами', 'ові', 'еві', 'ая', 'ої', 'ою', 'ую', 'ий', 'ій', 'ів', 'ей', 'ам', 'ом', 'ем',
    'и', 'і', 'ї', 'у', 'ю', 'а', 'я', 'е', 'о',
  ];
  for (const e of endings) {
    if (t.endsWith(e) && t.length - e.length >= 3) return t.slice(0, -e.length);
  }
  return t;
}

/** Скорочення з чеків: «кур.», «пастер.», «охол.». */
const ABBREVIATIONS: [string, string][] = [
  ['кур', 'курячий'],
  ['пастер', 'пастеризоване'],
  ['паст', 'пастеризоване'],
  ['ультрапаст', 'ультрапастеризоване'],
  ['стер', 'стерилізоване'],
  ['охол', 'охолоджене'],
  ['охолод', 'охолоджене'],
  ['зам', 'заморожене'],
  ['заморож', 'заморожене'],
  ['негаз', 'негазована'],
  ['слабогаз', 'слабогазована'],
  ['сильногаз', 'сильногазована'],
  ['газ', 'газована'],
  ['вершк', 'вершкове'],
  ['ковб', 'ковбаса'],
  ['смет', 'сметана'],
  ['шок', 'шоколад'],
  ['безлакт', 'безлактозне'],
  ['безалк', 'безалкогольне'],
  ['свин', 'свинячий'],
  ['ялов', 'яловичий'],
];
const ABBR_RE = ABBREVIATIONS.map(
  ([short, full]) => [new RegExp(`(^|[^a-zа-яіїєґ])${short}\\.`, 'g'), `$1${full} `] as const,
);

/** Часті російські написання → українські. */
const RUSSIAN: Record<string, string> = {
  филе: 'філе',
  куриное: 'куряче',
  куриный: 'курячий',
  куриная: 'куряча',
  кефир: 'кефір',
  яйца: 'яйця',
  сыр: 'сир',
  сливочное: 'вершкове',
  охлажденное: 'охолоджене',
  замороженное: 'заморожене',
  замороженная: 'заморожена',
  хлеб: 'хліб',
  колбаса: 'ковбаса',
  газированная: 'газована',
  негазированная: 'негазована',
  сильногазированная: 'сильногазована',
  подсолнечное: 'соняшникова',
  безлактозное: 'безлактозне',
  безалкогольное: 'безалкогольне',
  печенье: 'печиво',
  яблоко: 'яблуко',
  сок: 'сік',
};

/** Канонічна назва бренду → префікси, як його пишуть. */
const BRANDS: [string, RegExp][] = [
  ['премія', /(^| )(премія|premia|premiya)( |$)/],
  ['повна чаша', /(^| )повна чаш(а|ка)( |$)/],
  ['своя лінія', /(^| )своя (лінія|линия)( |$)/],
  ['розумний вибір', /(^| )(розумний вибір|разумный выбор)( |$)/],
  ['яготинське', /(^| )(яготинськ|яготинск|yagotynsk)/],
  ['моршинська', /(^| )(моршинськ|моршинск|morshynsk)/],
  ['наша ряба', /(^| )наш(а|ої) ряб/],
  ['селянське', /(^| )селянськ/],
  ['галичина', /(^| )галичин/],
  ['молокія', /(^| )молокі(я|ї)/],
  ['простоквашино', /(^| )простоквашин/],
  ['ферма', /(^| )ферма( |$)/],
  ['лактель', /(^| )(лактель|lactel)/],
  ['комо', /(^| )комо( |$)/],
  ['миргородська', /(^| )миргородськ/],
  ['боржомі', /(^| )(боржомі|borjomi)/],
  ['coca cola', /(^| )(coca cola|кока кола)/],
  ['львівське', /(^| )львівськ/],
  ['чернігівське', /(^| )чернігівськ/],
];

/** Порядок не важливий: перемагає слово, що стоїть раніше в назві. */
const TYPE_RULES: [string, RegExp][] = [
  ['milk', /^молок(о|а)$/],
  ['condensed_milk', /^згущен(ка|ки)$/],
  ['kefir', /^кефір(у|чик)?$/],
  ['drink', /^нап(ій|ої|ою)$/],
  ['ryazhanka', /^ряжанк/],
  ['yogurt', /^(йогурт|біфідойогурт)(у|и)?$/],
  ['sour_cream', /^сметан(а|и)$/],
  ['cottage_cheese', /^творог$/],
  ['curd_bar', /^сирок|^сирк(и|ів)$/],
  ['dessert', /^десерт/],
  ['cheese', /^(сир|сиру|сири)$/],
  ['butter', /^масл(о|а)$/],
  ['oil', /^олі(я|ї)$/],
  ['cream', /^вершки$/],
  ['eggs', /^(яйц|яєц)/],
  ['beer', /^пив(о|а)$/],
  ['water', /^вод(а|и)$/],
  ['juice', /^(сік|нектар|соку)$/],
  ['puree', /^пюре$/],
  ['baby_food', /^(харчування|суміш)$/],
  ['porridge', /^каш(а|і)$/],
  ['chocolate', /^шоколад(ка)?$/],
  ['candy', /^цукерк|^цукерок$/],
  ['cookie', /^печив/],
  ['chips', /^чіпс|^чипс/],
  ['snack', /^снек/],
  ['salad', /^салат$/],
  ['sausage', /^(ковбас(а|и|ки)|сосис(ки|ок)|сардельк(и)?|кабанос(и)?)$/],
  ['bread', /^(хліб|батон|багет)$/],
  ['pasta', /^(макарон|спагет|вермішел|локшин)/],
  ['paste', /^паст(а|и)$/],
  ['starter', /^закваск/],
  ['buckwheat', /^(гречка|гречана)$/],
  ['rice', /^рис$/],
  ['sugar', /^цук(ор|ру)$/],
  ['flour', /^борошно$/],
  ['coffee', /^кав(а|и)$/],
  ['tea', /^чай$/],
  ['ice_cream', /^морозиво$/],
  ['pie', /^пиріг|^пиріж/],
  ['banana', /^банан(и|ів)?$/],
  ['apple', /^(яблуко|яблука|яблук)$/],
  ['pear', /^груш(а|і)$/],
  ['orange', /^апельсин(и|ів)?$/],
  ['mandarin', /^мандарин(и|ів)?$/],
  ['lemon', /^лимон(и|ів)?$/],
  ['potato', /^картопля$/],
  ['carrot', /^морква$/],
  ['cucumber', /^огірк(и|ів)$|^огірок$/],
  ['tomato', /^(помідор(и|ів)?|томат(и|ів)?)$/],
  ['onion', /^цибуля$/],
  ['garlic', /^часник$/],
  ['cabbage', /^капуста$/],
  ['fillet', /^(філе|фільє)$/],
  ['mince', /^фарш$/],
  ['drumstick', /^(гомілк|голінк)/],
  ['thigh', /^(стегн|стегенц)/],
  ['wing', /^(крил|крильц)/],
  ['quarter', /^четверт/],
  ['carcass', /^(тушка|тушки)$/],
  ['breast', /^грудк/],
];

const MEATS: [string, RegExp][] = [
  ['chicken', /(^| )(куряч|курк|курч|курин|кур( |$))/],
  ['turkey', /(^| )індич/],
  ['pork', /(^| )свин/],
  ['beef', /(^| )(ялович|теляч)/],
  ['fish', /(^| )(оселед|лосос|сьомг|хек|минта|скумбр|форел|тунц|тунец|рибн)/],
];

const PROCESSING: [string, RegExp][] = [
  ['dried_cured', /(^| )(вялен|в ялен)/],
  ['dried', /(^| )сушен/],
  ['smoked', /(^| )(копчен|в к( |$)|с к( |$)|підкопчен)/],
  ['cooked', /(^| )(варен(?!ик)|запечен|томлен|sous vide)/],
  ['marinated', /(^| )(марин|терияк)/],
  ['salted', /(^| )(солен|слабосолен)/],
  ['deli', /(^| )(пастрам|балик|грудинк|нарізка|слайс)/],
];

const PERCENT_RE = /(\d+(?:[.,]\d+)?)\s*%/;
const FAT_WORD_RE = /(?:^|[^a-zа-яіїєґ])(?:ж\.|жирн(?:ість|\.)?)\s*(\d+(?:[.,]\d+)?)/;
/** Голе «2,5» без одиниці — жирність для молочки. */
const BARE_DECIMAL_RE = /(?:^|\s)(\d[.,]\d)(?=\s|$)/;
const DAIRY = new Set(['milk', 'kefir', 'ryazhanka', 'yogurt', 'sour_cream', 'cream', 'cottage_cheese']);

const NOT_LETTER = '(?![a-zа-яіїєґ])';
const UNIT = '(кг|kg|мл|ml|гр|г|g|л|l)';
const MULTIPACK_RE = new RegExp(`(\\d+)\\s*[xх×*]\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT}${NOT_LETTER}`);
const SIZE_RE = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${UNIT}${NOT_LETTER}`);
const COUNT_RE = new RegExp(`(\\d+)\\s*(?:шт|pcs)${NOT_LETTER}`);
const PER_100_RE = new RegExp(`(?:за\\s*|/\\s*)100\\s*(?:г|g)${NOT_LETTER}`);

function num(s: string): number {
  return Number(s.replace(',', '.'));
}

const CACHE = new Map<string, ProductName>();

export function parseProductName(raw: string): ProductName {
  const cached = CACHE.get(raw);
  if (cached) return cached;
  if (CACHE.size > 5000) CACHE.clear();
  const parsed = parse(raw);
  CACHE.set(raw, parsed);
  return parsed;
}

function parse(raw: string): ProductName {
  let text = raw.toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ‘`´]/g, '');

  let fatPct: number | null = null;
  const fatWord = text.match(FAT_WORD_RE);
  const percent = text.match(PERCENT_RE);
  if (percent) fatPct = num(percent[1]);
  else if (fatWord) fatPct = num(fatWord[1]);
  text = text.replace(new RegExp(FAT_WORD_RE.source, 'g'), ' ').replace(new RegExp(PERCENT_RE.source, 'g'), ' ');

  for (const [re, full] of ABBR_RE) text = text.replace(re, full);

  let volumeMl: number | null = null;
  let weightG: number | null = null;
  let count: number | null = null;
  const addSize = (value: number, unit: string) => {
    if (unit === 'л' || unit === 'l') volumeMl = Math.round(value * 1000);
    else if (unit === 'мл' || unit === 'ml') volumeMl = Math.round(value);
    else if (unit === 'кг' || unit === 'kg') weightG = Math.round(value * 1000);
    else weightG = Math.round(value);
  };
  text = text.replace(PER_100_RE, ' ');
  const multi = text.match(MULTIPACK_RE);
  if (multi) {
    addSize(Number(multi[1]) * num(multi[2]), multi[3]);
    text = text.replace(multi[0], ' ');
  } else {
    const size = text.match(SIZE_RE);
    if (size) {
      addSize(num(size[1]), size[2]);
      text = text.replace(size[0], ' ');
    }
  }
  const pieces = text.match(COUNT_RE);
  if (pieces) {
    count = Number(pieces[1]);
    text = text.replace(pieces[0], ' ');
  }

  const bare = text.match(BARE_DECIMAL_RE);
  if (bare) text = text.replace(bare[0], ' ');

  const tokens = normalizeItemName(text)
    .split(' ')
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t) && t !== 'кг' && t !== 'шт')
    .map((t) => RUSSIAN[t] ?? t);
  const joined = tokens.join(' ');
  // Однолітерні «с/м», «б/а», «в/к» губляться в токенах — перевіряємо по повній нормалізації.
  const norm = normalizeItemName(raw);
  const flagText = `${joined} ${normalizeItemName(text)}`;

  let type: string | null = null;
  let typeStems: string[] = [];
  for (const token of tokens) {
    const rule = TYPE_RULES.find(([, re]) => re.test(token));
    if (rule) {
      type = rule[0];
      typeStems = [stemUk(token)];
      break;
    }
  }

  // Складені типи
  const has = (re: RegExp) => re.test(joined);
  if (type === 'milk' && has(/(^| )згущ/)) type = 'condensed_milk';
  else if (type === 'milk' && has(/(^| )(кокос|вівсян|соєв|мигдал|рисов|гречан)/)) type = 'plant_milk';
  else if (
    (type === 'cheese' && has(/(^| )(кисломолочн|домашн)/)) ||
    (type == null && has(/(^| )кисломолочний сир/))
  ) {
    type = 'cottage_cheese';
  } else if ((type === 'cheese' || type === 'curd_bar') && has(/(^| )плавлен/)) type = 'processed_cheese';
  else if (type === 'baby_food' && has(/(^| )(овоч|гриб|ягід|фрукт|горіх|гавайськ|мексиканськ)/)) {
    type = 'mix';
  } else if (type === 'fillet' && has(/(^| )(стегн|стегенц)/)) type = 'thigh_fillet';
  else if (type === 'breast') type = 'fillet';

  let brand: string | null = null;
  for (const [name, re] of BRANDS) {
    if (re.test(joined)) {
      brand = name;
      break;
    }
  }
  if (!type && (brand === 'моршинська' || brand === 'миргородська' || brand === 'боржомі')) {
    type = 'water';
  }

  const meat = MEATS.find(([, re]) => re.test(joined))?.[0] ?? null;

  if (fatPct == null && bare && type && DAIRY.has(type)) fatPct = num(bare[1]);

  const carbonation: ProductFlags['carbonation'] = /негазован|без газу|(^| )still( |$)/.test(joined)
    ? 'still'
    : /слабогазован|середньогазован|легка газ/.test(joined)
      ? 'mild'
      : /газован/.test(joined)
        ? 'strong'
        : null;

  const flags: ProductFlags = {
    lactoseFree: /безлактоз|без лактоз|lactose free/.test(joined),
    organic: /(^| )(органік|органічн|organic|біо( |$))/.test(joined),
    frozen: /(^| )((швидко)?заморож|швидкоз|с м( |$))/.test(flagText),
    nonAlcoholic: /безалкогол|(^| )б а( |$)/.test(flagText) || (type === 'beer' && (fatPct ?? 1) <= 0.5),
    processing: PROCESSING.filter(
      // «нарізка» хліба та «варена» ковбаса — норма, а не інший товар
      ([id, re]) => !(id === 'deli' && type === 'bread') && !(id === 'cooked' && type === 'sausage') && re.test(flagText),
    ).map(([id]) => id),
    flavored: /(^| )(смак|з лимон|з мят|з яблук|з полуниц|з персик|з лайм|з банан)/.test(joined),
    carbonation,
  };

  return {
    raw,
    norm,
    tokens,
    stems: tokens.map(stemUk),
    brand,
    type,
    typeStems,
    meat,
    fatPct,
    volumeMl,
    weightG,
    count,
    flags,
  };
}
