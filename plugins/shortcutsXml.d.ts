export type Shortcut = { id: string; labelRes: string; label: string; uri: string };
export const SHORTCUTS: Shortcut[];
export function buildShortcutsXml(pkg: string, shortcuts: Shortcut[]): string;
