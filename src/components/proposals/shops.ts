import { t } from '../../i18n/uk';
import { colors } from '../../theme';

/** Назва й колір магазину на картках і в шторці. */
export const SHOPS = {
  silpo: { label: t.stores.silpo.toUpperCase(), name: t.stores.silpo, accent: colors.silpo },
  atb: { label: t.stores.atb.toUpperCase(), name: t.stores.atb, accent: colors.atb },
} as const;
