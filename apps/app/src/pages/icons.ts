/**
 * Server-rendered inline SVG definitions mirrored from public/static/vendor/xxd/icons.js.
 * Rendering the exact `<svg class="ui-icon">` markup on the server avoids the FOUC/layout-shift
 * flash that happens when `<i data-xxd-icon>` placeholders wait for DOMContentLoaded hydration.
 */
const ICON_SHAPES = {
  ArrowLeft: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  ArrowRight: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  Bell: '<path d="M10 20h4"/><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5Z"/>',
  Bot: '<rect x="4.5" y="8" width="15" height="12"/><path d="M12 8V4.5M10 4.5h4"/><path d="M9 13v1.5M15 13v1.5"/><path d="M2.5 12.5v4M21.5 12.5v4"/>',
  Check: '<path d="m6 12 4 4 8-8"/>',
  ChevronDown: '<path d="m6 9 6 6 6-6"/>',
  Clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  Columns2: '<rect x="3.5" y="4" width="17" height="16"/><path d="M12 4v16"/>',
  Copy: '<rect x="8" y="8" width="12" height="12"/><path d="M16 4H4v12"/>',
  Database: '<path d="M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Z"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  ExternalLink: '<path d="M11 4H4v16h16v-7"/><path d="M14 4h6v6m-10 4L20 4"/>',
  FileX: '<path d="M5 3.5h9.5L19 8v12.5H5ZM14.5 3.5V8H19"/><path d="m9.5 10 5 5m0-5-5 5"/>',
  Flag: '<path d="M5 21V4"/><path d="M5 4h13l-3 4.5 3 4.5H5"/>',
  Ellipsis: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  Globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c-5 5-5 12 0 17 5-5 5-12 0-17Z"/>',
  History: '<path d="M3.5 11a8.5 8.5 0 1 1 2 6"/><path d="M3.5 4v7H10"/><path d="M12 7v5l3 2"/>',
  House: '<path d="m4 10 8-6.5 8 6.5"/><path d="M6 8.5V20h4v-6h4v6h4V8.5"/>',
  Inbox: '<path d="M3.5 13 6 4.5h12l2.5 8.5v7.5h-17Z"/><path d="M3.5 13H8l1.5 2.5h5L16 13h4.5"/>',
  LayoutGrid: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
  Link: '<path d="M10 7H4v10h6M14 7h6v10h-6M8 12h8"/>',
  Lock: '<rect x="5" y="10" width="14" height="10.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  LockKeyhole: '<rect x="5" y="10" width="14" height="10.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  LogOut: '<path d="M10 4H4v16h6"/><path d="M10 12h11m-4-4 4 4-4 4"/>',
  MailCheck: '<path d="M20.5 12V5h-17v14H12"/><path d="m3.5 5 8.5 7 8.5-7"/><path d="m15 18 2.5 2.5L22 15"/>',
  MailX: '<path d="M20.5 12V5h-17v14H12"/><path d="m3.5 5 8.5 7 8.5-7"/><path d="m15.5 15.5 5 5m0-5-5 5"/>',
  MessageSquare: '<path d="M3.5 4h17v13H9l-5.5 4Z"/>',
  MessageSquareText: '<path d="M3.5 4h17v13H9l-5.5 4Z"/><path d="M8 8.5h8M8 12.5h5"/>',
  Pen: '<path d="m4 16 12-12 4 4-12 12-5 1Z"/><path d="m14 6 4 4"/>',
  Plus: '<path d="M12 5v14M5 12h14"/>',
  RotateCcw: '<path d="M4 10a8.5 8.5 0 1 1 1 8M4 4v6h6"/>',
  SearchX: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/><path d="m8 8 5 5m0-5-5 5"/>',
  Search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  Settings: '<path d="M4 7h8m4 0h4M4 17h3m4 0h9"/><path d="M12 4v6m-5 4v6"/>',
  Share2: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.7 7.6-4.4m-7.6 7 7.6 4.4"/>',
  ShieldCheck: '<path d="M12 3 4.5 6v6c0 4 3 7 7.5 9 4.5-2 7.5-5 7.5-9V6Z"/><path d="m8 11.5 3 3 5-5"/>',
  Trash2: '<path d="M4 6.5h16M9 6.5V3.5h6v3"/><path d="M6 6.5v14h12v-14"/><path d="M10 10v7m4-7v7"/>',
  TriangleAlert: '<path d="m12 3 10 18H2Z"/><path d="M12 9v5m0 3h.01"/>',
  UserMinus: '<circle cx="9" cy="7" r="3.5"/><path d="M3.5 20v-3a5.5 5.5 0 0 1 11 0v3"/><path d="M16 11h6"/>',
  UserPlus: '<circle cx="9" cy="7" r="3.5"/><path d="M3.5 20v-3a5.5 5.5 0 0 1 11 0v3"/><path d="M19 7v8m-4-4h8"/>',
  UserRound: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20v-3a7 7 0 0 1 14 0v3"/>',
  Users: '<circle cx="9" cy="7" r="3.5"/><path d="M3.5 20v-3a5.5 5.5 0 0 1 11 0v3"/><path d="M16 4a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2"/>',
  X: '<path d="m6 6 12 12M18 6 6 18"/>',
} as const

/** Kit icon names the pages use; the union keeps a misspelt name from reaching the browser. */
export type IconName = keyof typeof ICON_SHAPES

/** Sizes on the kit's icon scale: beside text, inside controls, toolbar, navigation. */
export type IconSize = 14 | 16 | 18 | 20 | 24

const ICON_ATTRS = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="miter" aria-hidden="true" focusable="false"'

export function renderIconSvg(name: IconName, size: IconSize = 16): string {
  return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" ${ICON_ATTRS}>${ICON_SHAPES[name]}</svg>`
}
