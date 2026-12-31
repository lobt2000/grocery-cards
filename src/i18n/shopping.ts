const pad = (n: number) => String(n).padStart(2, '0');

/** Shopping list copy. */
export const ts = {
  title: 'Список',
  toBuy: 'Купити',
  inBasket: 'У кошику',
  addPlaceholder: 'Знайти або додати товар',
  add: 'Додати',
  clear: 'Очистити пошук',
  searchFailed: 'Не вдалося завантажити. Дотик — спробувати ще раз',
  searchEmpty: 'Нічого не знайдено',
  showAll: (n: number) => `Показати всі (${n})`,
  addHint: 'Додати у список',
  alreadyAdded: 'Уже у списку',
  added: 'Додано у список',
  perKg: '/кг',
  /** «Сільпо · 54.90 ₴ (30.12)» — the price on the day it was picked. */
  picked: (store: string, price: string | null, day: string) => {
    const [, m, d] = day.split('-');
    return price ? `${store} · ${price} (${d}.${m})` : store;
  },
  filterAll: 'Усе',
  onSale: 'акція',
  rowHint: 'Дотик — у кошик · довге натискання — прибрати',
  emptyNoHistory: 'Ще немає чеків. Синхронізуйте Сільпо чи АТБ — і тут зʼявиться те, що закінчується.',
  emptyNothing: 'Нічого не закінчується. Додайте товар вручну, якщо треба.',
  emptyFilter: 'У цьому магазині зараз немає акцій на ваш список.',
  snoozeA11y: 'Не потрібно',
  snoozeA11yHint: 'Подвійний дотик — у кошик. Дія «Не потрібно» сховає до наступної покупки',
  removeA11y: 'Прибрати',
  removeA11yHint: 'Подвійний дотик — у кошик. Дія «Прибрати» видалить товар зі списку',
  /** Undo toast after removing an item the user added. */
  removed: 'Прибрано зі списку',
  hidden: (n: number) => `Приховані (${n})`,
  restoreHint: 'Дотик — повернути у список',
  /** Undo toast after «не потрібно». */
  hiddenUntil: (day: string) => {
    const [, m, d] = day.split('-');
    return `Сховано до ${d}.${m}`;
  },
  /** «зазвичай раз на 7 дн · востаннє 12.12» */
  usual: (gapDays: number, lastBoughtDay: string) => {
    const [, m, d] = lastBoughtDay.split('-');
    const gap = Math.max(1, Math.round(gapDays));
    return `зазвичай раз на ${gap} дн · востаннє ${pad(Number(d))}.${pad(Number(m))}`;
  },
} as const;
