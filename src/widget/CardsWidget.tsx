import { FlexWidget, SvgWidget, TextWidget, type HexColor } from 'react-native-android-widget';
import { t } from '../i18n/uk';
import { colors, onWhite } from '../theme';
import type { WidgetModel } from './model';

const hex = (c: string) => c as HexColor;

/** Headless widget layout: Silpo barcode on the left, ATB "open code" tile on the right. */
export function CardsWidget({ model }: { model: WidgetModel }) {
  const { silpo, atb } = model;
  return (
    <FlexWidget
      style={{
        height: 'match_parent',
        width: 'match_parent',
        flexDirection: 'row',
        backgroundColor: hex(colors.bg),
        borderRadius: 16,
        padding: 8,
        flexGap: 8,
      }}
    >
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: silpo.uri }}
        style={{
          flex: 3,
          height: 'match_parent',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: hex(silpo.kind === 'barcode' ? '#FFFFFF' : colors.surface),
          borderRadius: 12,
          padding: 6,
        }}
      >
        <TextWidget
          text={t.stores.silpo}
          style={{ fontSize: 12, fontWeight: 'bold', color: hex(silpo.kind === 'barcode' ? onWhite.silpo : colors.silpo) }}
        />
        {silpo.kind === 'barcode' ? (
          <FlexWidget style={{ width: 'match_parent', flexDirection: 'column', alignItems: 'center' }}>
            <SvgWidget svg={silpo.svg} style={{ height: 56, width: 'match_parent' }} />
            <TextWidget text={silpo.value} style={{ fontSize: 11, letterSpacing: 0.1, color: hex('#111111') }} />
          </FlexWidget>
        ) : (
          <TextWidget
            text={silpo.kind === 'open' ? t.widget.openCode : t.widget.silpoEmpty}
            style={{ fontSize: 13, color: hex(colors.text), textAlign: 'center' }}
          />
        )}
      </FlexWidget>

      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: atb.uri }}
        style={{
          flex: 2,
          height: 'match_parent',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: hex(colors.surface),
          borderRadius: 12,
          padding: 6,
          flexGap: 4,
        }}
      >
        <TextWidget text={t.stores.atb} style={{ fontSize: 12, fontWeight: 'bold', color: hex(colors.atb) }} />
        <TextWidget
          text={atb.kind === 'ready' ? t.widget.atbOpen : t.widget.atbEmpty}
          style={{ fontSize: 14, fontWeight: 'bold', color: hex(colors.text), textAlign: 'center' }}
        />
        {atb.kind === 'ready' ? (
          <TextWidget text={atb.updated} style={{ fontSize: 11, color: hex(colors.muted) }} />
        ) : null}
      </FlexWidget>
    </FlexWidget>
  );
}
