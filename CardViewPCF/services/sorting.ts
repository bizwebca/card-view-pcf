/** Room left between two cards when a column is numbered from scratch. */
const STEP = 1000;

/** Decimal columns can be set to keep only two decimals, so a smaller gap has no safe middle. */
const SMALLEST_GAP = 0.03;

export interface Position {
  id: string;
  position?: number;
}

/**
 * The positions to save when card `id` is dropped into `column` (the other cards, in order) at `index`.
 * Usually that is one record. The whole column is numbered again when there is no usable gap.
 */
export function placeCard(column: Position[], index: number, id: string): Required<Position>[] {
  const above = column[index - 1];
  const below = column[index];
  const unnumbered = [above, below].some((card) => card && card.position === undefined);
  const tooClose = above && below && below.position! - above.position! < SMALLEST_GAP;

  if (unnumbered || tooClose) {
    const ids = column.map((card) => card.id);
    ids.splice(index, 0, id);
    return ids.map((cardId, i) => ({ id: cardId, position: (i + 1) * STEP }));
  }

  const low = above?.position ?? (below ? below.position! - 2 * STEP : 0);
  const high = below?.position ?? low + 2 * STEP;
  return [{ id, position: (low + high) / 2 }];
}
