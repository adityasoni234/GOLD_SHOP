/**
 * Fixed A4 layout sizes (mm) shared by the printed invoice and validation,
 * so the "max items" rule always matches what actually fits on one page.
 */
export const ITEMS_AREA_MM = 126; // item table area without old gold/silver
export const ITEM_HEAD_MM = 6;
export const ITEM_ROW_MM = 7.5;
export const ITEM_FOOT_MM = 5;
export const SUMMARY_MM = 29; // words | bank | totals row
export const OLD_METAL_ROW_MM = 8.6; // one old gold/silver entry under the notes line
const SUMMARY_FREE_MM = 4.4; // spare space already in the summary's left box

/** The summary row grows by one block per old gold/silver entry; the item area shrinks by the same. */
export function summaryHeightMm(oldCount) {
  return oldCount ? SUMMARY_MM + oldCount * OLD_METAL_ROW_MM - SUMMARY_FREE_MM : SUMMARY_MM;
}

export function itemsAreaMm(oldCount) {
  return ITEMS_AREA_MM - (summaryHeightMm(oldCount) - SUMMARY_MM);
}

/** Jewellery rows that fit on one A4 page (14 with no or one old-metal entry, 13 with both). */
export function maxItemsFor(oldCount) {
  const usable = itemsAreaMm(oldCount) - ITEM_HEAD_MM - ITEM_FOOT_MM - 0.5;
  return Math.min(14, Math.floor(usable / ITEM_ROW_MM));
}
