/**
 * Розбір назви товару з чека / каталогу / акції у структуру для порівняння.
 * Парсимо один раз на назву (кеш), далі матчинг працює лише зі структурою.
 *
 * Обидві мережі ставлять «що це» першим словом, а склад / смак — після прийменника:
 * «Тістечка зі згущеним молоком» — тістечка, не молоко. Тому тип беремо лише з голови назви.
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
  /** Ключ бренду (стеми слів через пробіл, див. brandKey); null — не відомий. */
  brand: string | null;
  /** Тип товару (milk, kefir, fillet…); null — не розпізнано. */
  type: string | null;
  /** Стеми слів, що визначили тип. */
  typeStems: string[];
  /** Стеми голови назви: до першого прийменника, без бренду й «лапок», ≤ 3 слів; тип — з перших двох. */
  head: string[];
  /** Слово, що визначило тип, як воно стоїть у назві («огірки», «батон»). */
  typeWord: string | null;
  /**
   * Ймовірний бренд, коли словник його не знає: слово після фасовки (чек АТБ «Батон 350 г Агробізнес …»)
   * або латиниця («Nuts Duo»). Лише для пошуку й замінників — не для відмови.
   */
  brandGuess: string[];
  /** Бренд, як він написаний (з короткими словами: «день у день»); для пошуку. */
  brandText: string | null;
  /** Чек АТБ обрізає назву на 48 символах: останнє слово може бути неповним («швидкоз»). Його стем. */
  truncatedTail: string | null;
  meat: string | null;
  /** Жирність / міцність / вміст какао — число перед «%». */
  fatPct: number | null;
  volumeMl: number | null;
  weightG: number | null;
  count: number | null;
  /** Смаки / наповнювачі (strawberry, banana…), крім слова, що визначило тип. */
  flavors: string[];
  /** Категорія яєць: c0 (вища, відбірні) / c1 / c2. */
  grade: string | null;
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

/** Країни, які АТБ пише в поле бренду для овочів і фруктів. */
const COUNTRIES = new Set([
  'україна', 'еквадор', 'туреччина', 'польща', 'іспанія', 'італія', 'греція', 'єгипет', 'марокко',
  'колумбія', 'коста рика', 'перу', 'чилі', 'аргентина', 'пар', 'китай', 'ізраїль', 'грузія',
  'молдова', 'азербайджан', 'узбекистан', 'нідерланди', 'німеччина', 'франція', 'бельгія', 'сша',
  'індія', 'вєтнам', 'таїланд', 'кенія', 'португалія', 'сербія', 'македонія', 'домінікана',
  'без тм', 'тм',
]);

/**
 * Порівнюваний ключ бренду: «Яготинський» / «Яготинська» / «Яготинське» → «яготинськ»,
 * «ПРОСТОНАШЕ» = «Простонаше». Країна походження й «Без ТМ» — не бренд.
 */
export function brandKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const words = normalizeItemName(name)
    .split(' ')
    .filter((w) => w.length >= 2 && /[a-zа-яіїєґ]/.test(w));
  if (!words.length || COUNTRIES.has(words.join(' '))) return null;
  return words.map(stemUk).join(' ');
}

/** Той самий бренд або його лінійка: «яготинськ» ~ «яготинськ для діт». */
export function brandsCompatible(a: string, b: string): boolean {
  return a === b || `${a} `.startsWith(`${b} `) || `${b} `.startsWith(`${a} `);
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
  ['полов', 'половинка'],
  ['наріз', 'нарізаний'],
  ['скиб', 'скибочки'],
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
  экстра: 'екстра',
};

/** Канонічна назва бренду → як його пишуть. Для назв без поля бренду (чеки, акції). */
const BRANDS: [string, RegExp][] = [
  ['премія', /(^| )(премія|premia|premiya)( |$)/],
  ['повна чаша', /(^| )повна чаш(а|ка)( |$)/],
  ['своя лінія', /(^| )своя (лінія|линия)( |$)/],
  ['розумний вибір', /(^| )(розумний вибір|разумный выбор)( |$)/],
  ['щоденний збір', /(^| )щоденний збір( |$)/],
  ['день у день', /(^| )день у день( |$)/],
  ['яготинське', /(^| )(яготинськ|яготинск|yagotynsk)/],
  ['моршинська', /(^| )(моршинськ|моршинск|morshynsk)/],
  ['наша ряба', /(^| )наш(а|ої) ряб/],
  ['селянське', /(^| )селянськ/],
  ['галичина', /(^| )галичин/],
  ['молокія', /(^| )молокі(я|ї)/],
  ['простоквашино', /(^| )простоквашин/],
  ['простонаше', /(^| )простонаш/],
  ['ферма', /(^| )ферма( |$)/],
  ['лактель', /(^| )(лактель|lactel)/],
  ['комо', /(^| )комо( |$)/],
  ['миргородська', /(^| )миргородськ/],
  ['боржомі', /(^| )(боржомі|borjomi)/],
  ['coca cola', /(^| )(coca cola|кока кола)/],
  ['львівське', /(^| )львівськ/],
  ['чернігівське', /(^| )чернігівськ/],
];
const BRAND_KEYS = BRANDS.map(([name, re]) => [brandKey(name)!, re, name] as const);

/** Ключ бренду з поля каталогу; відомі написання зводимо до одного («Borjomi» = «Боржомі», «PREMIA» = «Премія»). */
export function catalogBrandKey(name: string | null | undefined): string | null {
  const key = brandKey(name);
  if (!key) return null;
  const n = normalizeItemName(name ?? '');
  return BRAND_KEYS.find(([, re]) => re.test(n))?.[0] ?? key;
}
const WATER_BRANDS = new Set(['моршинська', 'миргородська', 'боржомі'].map((b) => brandKey(b)));

/** Тип береться з перших слів голови назви; перемагає слово, що стоїть раніше. */
const TYPE_RULES: [string, RegExp][] = [
  ['milk', /^молок(о|а)$/],
  ['condensed_milk', /^згущен(ка|ки)$/],
  ['kefir', /^кефір(у|чик)?$/],
  ['drink', /^нап(ій|ої|ою)$/],
  ['cocktail', /^коктейл/],
  ['ryazhanka', /^ряжанк/],
  ['ayran', /^(айран|тан)$/],
  ['yogurt', /^(йогурт|біфідойогурт)(у|и)?$/],
  ['sour_cream', /^сметан(а|и)$/],
  ['cottage_cheese', /^творог$/],
  ['curd_bar', /^сирок|^сирк(и|ів)$/],
  ['dessert', /^десерт/],
  ['cheese', /^(сир|сиру|сири)$/],
  ['butter', /^масл(о|а)$/],
  ['oil', /^олі(я|ї)$/],
  ['cream', /^вершки$/],
  ['egg_white', /^білок$/],
  ['eggs', /^(яйц|яєц)/],
  ['beer', /^пив(о|а)$/],
  ['wine', /^вин(о|а)$/],
  ['cider', /^сидр/],
  ['sparkling_wine', /^(шампанськ|ігрист)/],
  ['water', /^вод(а|и)$/],
  ['juice', /^(сік|нектар|соку)$/],
  ['puree', /^пюре$/],
  ['baby_food', /^(харчування|суміш)$/],
  ['porridge', /^каш(а|і)$/],
  ['chocolate', /^шоколад(ка)?$/],
  ['bar', /^батончик/],
  ['candy', /^цукерк|^цукерок$/],
  ['cookie', /^печив/],
  ['pastry', /^(тістечк|тістечок|слойк|круасан|штрудел|штолен)/],
  ['bun', /^(булочк|булка|булки)/],
  ['cake', /^торт/],
  ['roll', /^рулет/],
  ['crackers', /^(крекер|сухарик|хлібц)/],
  ['chips', /^чіпс|^чипс/],
  ['snack', /^снек/],
  ['nuts', /^(арахіс|горіх|мигдал|фундук|кешю|фісташк)/],
  ['salad', /^салат$/],
  ['soup', /^(суп|борщ|солянк|бограч|юшк)/],
  ['dumplings', /^(вареник|пельмен)/],
  ['pate', /^паштет/],
  ['sausage', /^(ковбас(а|и|ки|ка)|сосис(ка|ки|ок)|сардельк(а|и)?|кабанос(и)?)$/],
  ['bread', /^(хліб|батон)$/],
  ['baguette', /^багет/],
  ['lavash', /^лаваш/],
  ['pasta', /^(макарон|спагет|вермішел|локшин)/],
  ['paste', /^паст(а|и)$/],
  ['mayonnaise', /^майонез/],
  ['ketchup', /^кетчуп/],
  ['sauce', /^соус/],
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

/** Смаки й наповнювачі: «полуничний» = «з полуницею»; різний набір — різний товар. */
const FLAVOR_RULES: [string, RegExp][] = [
  ['strawberry', /^(полуни|суниц|суничн)/],
  ['raspberry', /^малин/],
  ['blueberry', /^(чорниц|чорнич|лохин)/],
  ['currant', /^смородин/],
  ['cranberry', /^журавлин/],
  ['cherry', /^(вишн|вишен|черешн)/],
  ['apricot', /^(абрикос|кураг)/],
  ['peach', /^(персик|нектарин)/],
  ['plum', /^(слив(а|и|ов)|чорнослив)/],
  ['apple', /^(яблу|яблуч)/],
  ['pear', /^груш/],
  ['orange', /^апельсин/],
  ['mandarin', /^мандарин/],
  ['lemon', /^лимон/],
  ['lime', /^лайм/],
  ['grapefruit', /^грейпфрут/],
  ['pineapple', /^ананас/],
  ['mango', /^манго/],
  ['passion_fruit', /^маракуй/],
  ['banana', /^банан/],
  ['kiwi', /^ківі/],
  ['coconut', /^кокос/],
  ['grape', /^виноград/],
  ['pomegranate', /^гранат/],
  ['sea_buckthorn', /^обліпих/],
  ['chocolate', /^(шоколад|какао)/],
  ['vanilla', /^ваніл/],
  ['caramel', /^карамел/],
  ['nut', /^(горіх|горіш|фундук|мигдал|арахіс|кешю|фісташ)/],
  ['honey', /^(мед|медов)$|^медом$/],
  ['mint', /^(мят|мятн)/],
  ['raisin', /^родзин/],
  ['coffee', /^кавов/],
  ['blackberry', /^ожин/],
  ['cookie', /^(печив|орео|oreo)/],
  ['tomato', /^томат/],
  ['carrot', /^морквян/],
  ['pumpkin', /^гарбуз/],
  ['multivitamin', /^мультивітамін/],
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
  ['smoked', /(^| )(копчен|в к( |$)|с к( |$)|к в( |$)|підкопчен)/],
  ['cooked', /(^| )(варен(?!ик)|запечен|томлен|sous vide)/],
  ['marinated', /(^| )(марин|терияк)/],
  ['salted', /(^| )(солен|солон|слабосол|малосол|посольськ|посольск)/],
  ['canned', /(^| )(консервован|стерилізован)/],
  ['chips', /(^| )(чіпс|чипс|діпи)/],
  ['deli', /(^| )(пастрам|балик|грудинк|нарізка|слайс)/],
];

/** Голова назви закінчується на прийменнику: далі склад, смак, призначення. */
const PREPOSITIONS = new Set(['з', 'зі', 'із', 'в', 'у', 'на', 'для', 'по', 'від', 'до', 'під', 'без', 'with']);
/** «Лапки» Сільпо — бренд або назва лінійки, ніколи не сам товар. */
const QUOTED_RE = /[«"“„]([^«»"“”„]*)[»"”“]/g;

const PERCENT_RE = /(\d+(?:[.,]\d+)?)\s*%/;
const FAT_WORD_RE = /(?:^|[^a-zа-яіїєґ])(?:ж\.|жирн(?:ість|\.)?)\s*(\d+(?:[.,]\d+)?)/;
const SKIM_RE = /(^| )(нежирн|знежирен|обезжирен)/;
/** Голе «2,5» без одиниці — жирність для молочки. */
const BARE_DECIMAL_RE = /(?:^|\s)(\d[.,]\d)(?=\s|$)/;
const DAIRY = new Set(['milk', 'kefir', 'ryazhanka', 'yogurt', 'sour_cream', 'cream', 'cottage_cheese']);

const GRADE_C0_RE = /(^| )((с|c) ?0|св|xl)( |$)|вищ(а|ої|ий|ого)? категор|відбірн/;
const GRADE_C1_RE = /(^| )((с|c) ?1|1 категор)|перш(а|ої) категор/;
const GRADE_C2_RE = /(^| )((с|c) ?2|2 категор)|друг(а|ої) категор/;

const NOT_LETTER = '(?![a-zа-яіїєґ])';
const UNIT = '(кг|kg|мл|ml|гр|г|g|л|l)';
const MULTIPACK_RE = new RegExp(`(\\d+)\\s*[xх×*]\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT}${NOT_LETTER}`);
const SIZE_RE = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${UNIT}${NOT_LETTER}`);
const COUNT_RE = new RegExp(`(\\d+)\\s*(?:шт|pcs)${NOT_LETTER}`);
const PER_100_RE = new RegExp(`(?:за\\s*|/\\s*)100\\s*(?:г|g)${NOT_LETTER}`);

function num(s: string): number {
  return Number(s.replace(',', '.'));
}

/** Чек АТБ: «Тип [ознака] 350 г Бренд …» — слово одразу після фасовки. */
const AFTER_SIZE_RE = /^[^\d«"]+?\s\d+(?:[.,]\d+)?\s*(?:кг|kg|гр|г|g|мл|ml|л|l|шт)(?![a-zа-яіїєґ])\.?\s+([^\s,«»"]+)/;

/** Латинські двійники кирилиці: чек АТБ пише «Агpобізнеc», «Пивo», «Папiр». */
const HOMOGLYPHS: Record<string, string> = {
  a: 'а', c: 'с', e: 'е', i: 'і', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к',
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', I: 'І', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х',
};
const CYR = /[А-ЯЁа-яёІіЇїЄєҐґ]/;

/**
 * Змішане письмо в одному слові: латинські двійники → кирилиця («Агpобізнеc» → «Агробізнес»);
 * склеєне латиниця+кирилиця розділяємо («ProbioActiveГранЕхін» → «ProbioActive ГранЕхін»).
 * Також відокремлюємо цифри, приліплені до слова («ГранЕхін1,5»).
 */
export function fixScripts(raw: string): string {
  return raw
    .replace(/[A-Za-zА-ЯЁа-яёІіЇїЄєҐґ]+/g, (w) => {
      const chars = [...w];
      const cyr = chars.filter((ch) => CYR.test(ch)).length;
      if (!cyr || cyr === chars.length) return w;
      if (chars.every((ch) => CYR.test(ch) || HOMOGLYPHS[ch]) && cyr >= chars.length - cyr) {
        return chars.map((ch) => HOMOGLYPHS[ch] ?? ch).join('');
      }
      return w.replace(/([A-Za-z])(?=[А-ЯЁа-яёІіЇїЄєҐґ])|([А-ЯЁа-яёІіЇїЄєҐґ])(?=[A-Za-z])/g, '$1$2 ');
    })
    .replace(/([A-Za-zА-ЯЁа-яёІіЇїЄєҐґ]{3,})(\d)/g, '$1 $2')
    // «1гат» → «1 гат»; одиниці з 1–2 літер («350г», «10шт») не чіпаємо
    .replace(/(\d)([A-Za-zА-ЯЁа-яёІіЇїЄєҐґ]{3,})/g, '$1 $2');
}

/** Скорочення Сільпо без крапки: «н/газ», «в марин охол в/у». */
const WORD_ABBR: [RegExp, string][] = [
  [/(^|[^a-zа-яіїєґ])н\/газ(?![a-zа-яіїєґ])/g, '$1 негазована '],
  [/(^|[^a-zа-яіїєґ])сл\/газ(?![a-zа-яіїєґ])/g, '$1 слабогазована '],
  [/(^|[^a-zа-яіїєґ])с\/газ(?![a-zа-яіїєґ])/g, '$1 сильногазована '],
  [/(^|[^a-zа-яіїєґ])охол(?![a-zа-яіїєґ.])/g, '$1охолоджене'],
  [/(^|[^a-zа-яіїєґ])марин(?![a-zа-яіїєґ.])/g, '$1маринований'],
];

/** Довжина, на якій АТБ обрізає назву в чеку. */
const RECEIPT_CUT = [47, 48];

const isWordToken = (t: string) => t.length >= 2 && !/^\d+$/.test(t) && t !== 'кг' && t !== 'шт';

/** Слово, що саме по собі означає товар або смак (не годиться як бренд зі словника). */
export function isFlavorWord(word: string): boolean {
  const w = word.toLowerCase();
  return FLAVOR_RULES.some(([, re]) => re.test(w));
}

/** Описові слова, що в чеку АТБ теж стоять одразу після фасовки, але не бренд. */
const DESCRIPTOR_RE =
  /^(швидко|заморож|охолодж|свіж|фасован|нарізан|нарізн|пастериз|ультрапаст|стерилізов|негазов|газов|слабогаз|сильногаз|мінеральн|натуральн|питн|пшенич|житн|цільнозерн|висівков|відновлен|освітлен|рафінов|нерафінов|солодк|солон|копчен|варен|сушен|молочн|чорн|біл|черв)/;

const ADJECTIVE_RE = /(ий|ій|ні|на|не|ня|ька|ьке|ькі|ая|ое|ые)$/;
/** Снеки «солоні» за рецептом — це не засолювання. */
const SALTED_IS_RECIPE = new Set(['crackers', 'chips', 'nuts', 'snack', 'butter', 'cheese', 'bar', 'cookie']);

export function isProductWord(word: string): boolean {
  const w = word.toLowerCase();
  return TYPE_RULES.some(([, re]) => re.test(w)) || FLAVOR_RULES.some(([, re]) => re.test(w));
}

const CACHE = new Map<string, ProductName>();

/**
 * `brandHint` — поле бренду з каталогу (Сільпо `brandTitle`, АТБ `brand`): точніше за словник,
 * і слова бренду не стають типом («Лаваш Цар Хліб» — не хліб).
 */
export function parseProductName(raw: string, brandHint?: string | null): ProductName {
  const key = brandHint ? `${raw}\u0000${brandHint}` : raw;
  const cached = CACHE.get(key);
  if (cached) return cached;
  if (CACHE.size > 5000) CACHE.clear();
  const parsed = parse(raw, brandHint ?? null);
  CACHE.set(key, parsed);
  return parsed;
}

function parse(original: string, brandHint: string | null): ProductName {
  const raw = fixScripts(original);
  const trimmed = original.trim();
  const truncated = RECEIPT_CUT.includes(trimmed.length) && /[a-zа-яіїєґ]$/i.test(trimmed);
  // «ProbioActive» → «Probio Active»: злите в чеку слово вітрина пише окремо
  let text = raw.replace(/([a-z])([A-Z][a-z])/g, '$1 $2').toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ‘`´]/g, '');
  for (const [re, full] of WORD_ABBR) text = text.replace(re, full);

  const afterSize = text.replace(QUOTED_RE, ' ').match(AFTER_SIZE_RE)?.[1] ?? null;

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
    .filter(isWordToken)
    .map((t) => RUSSIAN[t] ?? t);
  const joined = tokens.join(' ');
  // Однолітерні «с/м», «б/а», «в/к» губляться в токенах — перевіряємо по повній нормалізації.
  const norm = normalizeItemName(raw);
  const flagText = `${joined} ${normalizeItemName(text)}`;

  // Бренд: поле каталогу, інакше словник
  let brand = catalogBrandKey(brandHint);
  const brandWords = new Set<string>();
  let brandText: string | null = brand ? normalizeItemName(brandHint ?? '') : null;
  if (brand) {
    for (const w of normalizeItemName(brandHint ?? '').split(' ')) if (w) brandWords.add(w);
  } else {
    // Повний текст, з однолітерними словами: «день у день»
    const full = (normalizeItemName(text).split(' ').map((w) => RUSSIAN[w] ?? w)).join(' ');
    for (const [name, re, canonical] of BRAND_KEYS) {
      const m = full.match(re);
      if (m) {
        brand = name;
        brandText = canonical;
        // Слово цілком, а не префікс, яким його впізнав regex («яготинськ» → «яготинське»)
        const start = full.indexOf(m[0].trim());
        const end = full.indexOf(' ', start + m[0].trim().length);
        for (const w of full.slice(start, end < 0 ? undefined : end).split(' ')) brandWords.add(w);
        break;
      }
    }
  }

  // Голова: до першого прийменника, без «лапок» і бренду. Бренд вирізаємо фразою й один раз,
  // бо його слова бувають і товаром: «Хліб Цар хліб Ризький».
  let headText = ` ${normalizeItemName(text.replace(QUOTED_RE, ' '))} `;
  const phrase = [...brandWords].join(' ');
  if (phrase && headText.includes(` ${phrase} `)) {
    const at = headText.lastIndexOf(` ${phrase} `);
    headText = `${headText.slice(0, at)} ${headText.slice(at + phrase.length + 2)}`;
  }
  const head: string[] = [];
  for (const w of headText.trim().split(' ')) {
    if (PREPOSITIONS.has(w)) break;
    if (!isWordToken(w)) continue;
    const word = RUSSIAN[w] ?? w;
    head.push(word);
    if (head.length >= 3) break;
  }

  let type: string | null = null;
  let typeStems: string[] = [];
  let typeToken: string | null = null;
  // Лише перші два слова: «Айран Селянський огірок» — айран, а не огірки
  // Латиниця посеред укр. назви — бренд («Крупа Attuale гречана»), її пропускаємо
  for (const token of head.filter((t) => !/^[a-z]/.test(t)).slice(0, 2)) {
    const rule = TYPE_RULES.find(([, re]) => re.test(token));
    if (rule) {
      type = rule[0];
      typeToken = token;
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
  else if (type === 'eggs' && ((weightG && !count) || has(/(^| )(шоколад|kinder|сюрприз)/))) {
    type = 'chocolate_egg';
  }
  if (type === 'bread' && /(^| )багет/.test(joined)) type = 'baguette';
  // «Сосиска в тісті» — випічка
  if (/(^| )в тісті( |$)/.test(norm)) type = 'pastry';

  if (!type && brand && WATER_BRANDS.has(brand)) type = 'water';

  const meat = MEATS.find(([, re]) => re.test(joined))?.[0] ?? null;

  if (fatPct == null && bare && type && DAIRY.has(type)) fatPct = num(bare[1]);
  if (fatPct == null && SKIM_RE.test(joined)) fatPct = 0;

  let grade: string | null = null;
  if (type === 'eggs') {
    grade = GRADE_C0_RE.test(norm) ? 'c0' : GRADE_C1_RE.test(norm) ? 'c1' : GRADE_C2_RE.test(norm) ? 'c2' : null;
  }

  // Ймовірний бренд: словник, інакше латиниця, інакше слово після фасовки (формат чека АТБ)
  let brandGuess = [...brandWords].filter(isWordToken).map(stemUk);
  if (!brandGuess.length) {
    const start = tokens.findIndex((t) => /^[a-z]/.test(t));
    if (start >= 0) {
      let end = start;
      while (end < tokens.length && /^[a-z][a-z0-9]*$/.test(tokens[end])) end += 1;
      brandGuess = tokens.slice(start, end).map(stemUk);
    }
  }
  if (!brandGuess.length && afterSize) {
    const word = normalizeItemName(afterSize).split(' ')[0] ?? '';
    // Прикметник після фасовки — сорт («Голландський», «Справжній»), а не бренд
    if (isWordToken(word) && !isProductWord(word) && !DESCRIPTOR_RE.test(word) && !ADJECTIVE_RE.test(word)) {
      brandGuess = [stemUk(RUSSIAN[word] ?? word)];
    }
  }

  const flavors = [
    ...new Set(
      tokens
        .filter((t) => t !== typeToken && !brandWords.has(t))
        .flatMap((t) => FLAVOR_RULES.filter(([, re]) => re.test(t)).map(([id]) => id)),
    ),
  ].sort();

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
      ([id, re]) =>
        !(id === 'deli' && type === 'bread') &&
        !(id === 'cooked' && type === 'sausage') &&
        !(id === 'salted' && SALTED_IS_RECIPE.has(type ?? '')) &&
        re.test(flagText),
    ).map(([id]) => id),
    flavored: /(^| )(смак|з лимон|з мят|з яблук|з полуниц|з персик|з лайм|з банан)/.test(joined),
    carbonation,
  };

  return {
    raw: original,
    norm,
    tokens,
    stems: tokens.map(stemUk),
    brand,
    type,
    typeStems,
    head: head.map(stemUk),
    typeWord: typeToken,
    brandGuess,
    brandText:
      brandText ?? (brandGuess.length ? tokens.filter((t) => brandGuess.includes(stemUk(t))).join(' ') : null),
    truncatedTail: truncated && tokens.length > 1 ? stemUk(tokens[tokens.length - 1]) : null,
    meat,
    fatPct,
    volumeMl,
    weightG,
    count,
    flavors,
    grade,
    flags,
  };
}
