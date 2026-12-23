import { Platform } from 'react-native';
import { requestWidgetUpdate, type WidgetTaskHandlerProps } from 'react-native-android-widget';
import { secrets } from '../storage/secrets';
import { createCoalescer } from '../util/singleFlight';
import { CardsWidget } from './CardsWidget';
import { buildWidgetModel, type WidgetModel } from './model';

/** Must match the widget `name` in app.json's react-native-android-widget plugin config. */
export const WIDGET_NAME = 'Cards';

export async function loadWidgetModel(): Promise<WidgetModel> {
  const [silpo, atb, atbUpdatedAt] = await Promise.all([
    secrets.getSilpoCardPayload(),
    secrets.getAtbCardPayload(),
    secrets.getAtbCardUpdatedAt(),
  ]);
  return buildWidgetModel({ silpo, atb, atbUpdatedAt, now: new Date() });
}

/** Headless handler: Android asks for a render when the widget is added, resized or due. */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
      props.renderWidget(<CardsWidget model={await loadWidgetModel()} />);
      break;
    default:
      break;
  }
}

/** Parallel code writes (↻ refreshes Silpo + ATB) must not let an older read draw last. */
const coalescedRefresh = createCoalescer(async () => {
  const model = await loadWidgetModel();
  await requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: () => <CardsWidget model={model} />,
    widgetNotFound: () => {},
  });
});

/** Re-render placed widgets from the cached codes. Android only; never throws. */
export async function refreshCardsWidget(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await coalescedRefresh();
  } catch (e) {
    console.warn('[widget] refresh failed', e);
  }
}
