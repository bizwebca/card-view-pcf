import type { Density, Layout, SortBy } from "./types";
import type { FilterState } from "./filters";

/** One user's own choices for one view. Kept in the browser, never in Dataverse. */
export interface Prefs {
  layout?: Layout;
  density?: Density;
  groupColumn?: string;
  sort?: SortBy | null;
  filter?: FilterState;
  hideEmpty?: boolean;
  showKpis?: boolean;
  /** Per grouping field: column order, hidden and collapsed columns, and sorting inside a column. */
  columns?: Record<string, ColumnPrefs>;
}

export interface ColumnPrefs {
  order?: string[];
  hidden?: string[];
  collapsed?: string[];
  sort?: Record<string, SortBy>;
}

export interface Preset {
  name: string;
  filter: FilterState;
}

// Storage can be blocked or full. The board then simply works without remembering.
export function load<T>(key: string, fallback: T, store: () => Storage = () => localStorage): T {
  try {
    return JSON.parse(store().getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown, store: () => Storage = () => localStorage): void {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch {
    // Nothing to do, see above.
  }
}
