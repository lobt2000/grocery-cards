import { plural } from '../components/insights/math';

const days = (n: number) => `${n} ${plural(n, 'день', 'дні', 'днів')}`;
const items = (n: number) => `${n} ${plural(n, 'товар', 'товари', 'товарів')}`;
const MONTHS = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];

export const ti = {
  title: 'Аналітика',
  sync: 'Синхронізувати',
  emptyTitle: 'Ще немає чеків',
  emptyHint: 'Увійдіть у Сільпо чи АТБ і синхронізуйте чеки — тут зʼявиться аналітика.',
  loginSilpo: 'Вхід у Сільпо',
  loginAtb: 'Вхід в АТБ',

  runningLow: 'Закінчується',
  runningLowEmpty: 'Поки нічого не закінчується. Прогноз потребує щонайменше 3 покупок товару.',
  everyDays: (gap: number) => {
    const n = Math.max(1, Math.round(gap));
    if (n === 1) return 'купуєте щодня';
    const every = n % 10 === 1 && n % 100 !== 11 ? 'кожен' : 'кожні';
    return `купуєте ${every} ~${days(n)}`;
  },
  lastAgo: (n: number) =>
    n <= 0 ? 'останній раз сьогодні' : n === 1 ? 'останній раз учора' : `останній раз ${days(n)} тому`,
  due: (inDays: number) =>
    inDays < 0 ? `прострочено на ${days(-inDays)}` : inDays === 0 ? 'сьогодні' : `через ${days(inDays)}`,
  confidence: (c: number) =>
    c >= 0.6 ? 'прогноз надійний' : c >= 0.35 ? 'прогноз приблизний' : 'прогноз орієнтовний',

  spendTitle: 'Витрати за 6 місяців',
  spendEmpty: 'За останні 6 місяців чеків немає.',
  month: (key: string) => MONTHS[Number(key.slice(5, 7)) - 1] ?? key,

  inflationTitle: 'Ваша інфляція',
  inflationHeadline: (percent: string) => `Ваша інфляція: ${percent}`,
  inflationBasis: (n: number) => `За 6 місяців, ${items(n)}: перша ціна → остання в тій самій мережі.`,
  inflationEmpty: 'Замало повторних покупок з цінами, щоб порахувати зміну.',

  basketTitle: 'Кошик: Сільпо vs АТБ',
  basketCheaper: (store: string, diff: string) => `${store} дешевше на ${diff}`,
  basketEqual: 'Однаково за ціною',
  basketBasis: (comparable: number, total: number) =>
    `Порівняно ${comparable} з ${total} ${plural(total, 'товару', 'товарів', 'товарів')} звичного кошика за останніми відомими цінами.`,
  basketEmpty: 'Немає товарів із відомою ціною в обох мережах.',

  historyTitle: 'Історія ціни',
  historyEmpty: 'Для цього товару немає збережених цін.',
  close: 'Закрити',
};
