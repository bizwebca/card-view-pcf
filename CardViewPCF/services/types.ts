export interface LookupRef {
  id: string;
  entityName: string;
  name?: string;
}

/** One value of one record. `raw` keeps the shape the host or the Web API returned. */
export interface Cell {
  raw: any;
  text: string;
}

export interface Row {
  id: string;
  title: string;
  get: (column: string) => Cell;
}

export type AttrKind =
  | "text"
  | "memo"
  | "number"
  | "money"
  | "date"
  | "choice"
  | "status"
  | "state"
  | "boolean"
  | "lookup"
  | "multichoice"
  | "other";

export interface Option {
  value: number | boolean;
  label: string;
  /** Hex color from Dataverse, or undefined when the maker set none. */
  color?: string;
  /** Status reasons only: the parent status, and the status reasons this one may change to. */
  state?: number;
  transitions?: number[];
}

export interface Attr {
  name: string;
  label: string;
  kind: AttrKind;
  /** Dates that are plain calendar days, with no time zone conversion. */
  dateOnly?: boolean;
  /** Calendar days that Dataverse still stores as a date and time ("time zone independent"). */
  zoneless?: boolean;
  /** The field is shown with a time of day. */
  showTime?: boolean;
  autoNumber?: boolean;
  /** Holds whole numbers only, so there is no room between two values. */
  whole?: boolean;
  canUpdate: boolean;
  canCreate: boolean;
  options?: Option[];
}

export interface TableMeta {
  name: string;
  setName: string;
  idColumn: string;
  nameColumn: string;
  label: string;
  pluralLabel: string;
  quickCreate: boolean;
  hasNotes: boolean;
  enforceTransitions: boolean;
  attrs: Record<string, Attr>;
}

/** A board column: one value of the grouping field. */
export interface Lane {
  /** Stable string key, see laneKey(). */
  key: string;
  value: string | number | boolean | null;
  label: string;
  color: string;
  state?: number;
  transitions?: number[];
  /** Lookup lanes: the table the value points at. */
  entityName?: string;
}

export type Layout = "board" | "cards" | "list" | "timeline";
export type Density = "compact" | "comfortable" | "detailed";
export type CardColorBy = "group" | "priority" | "due" | "none";
export type QuickFilter = "mine" | "high" | "overdue" | "unassigned" | "soon";
export type Kpi = "total" | "value" | "overdue" | "soon" | "high" | "mine";
export type CardAction =
  | "preview"
  | "open"
  | "quickEdit"
  | "assign"
  | "due"
  | "notes"
  | "clone"
  | "delete";

export interface SortBy {
  column: string;
  desc: boolean;
}

/** What the administrator configured, after defaults and automatic field matching. */
export interface Settings {
  groupColumn: string;
  titleColumn: string;
  subtitleColumn?: string;
  idColumn?: string;
  cardColumns: string[];
  ownerColumn?: string;
  dueColumn?: string;
  priorityColumn?: string;
  highValues: string[];
  metricColumn?: string;
  hasState: boolean;
  columnOrder: string[];
  hiddenColumns: string[];
  groupColors: Record<string, string>;
  priorityColors: Record<string, string>;
  cardColorBy: CardColorBy;
  accentColumn?: string;
  defaultSort?: SortBy;
  manualSortColumn?: string;
  pageSize: number;
  layout: Layout;
  density: Density;
  staleDays: number;
  quickActions: CardAction[];
  kpis: Kpi[];
  allow: { create: boolean; edit: boolean; delete: boolean; clone: boolean; bulk: boolean };
  /** Configured column names that do not exist on this table. */
  unknownColumns: string[];
}

export interface Patch {
  column: string;
  /** Value to store: number, boolean, string or null. For lookups, use `lookup`. */
  value: any;
  text: string;
  lookup?: LookupRef;
}
