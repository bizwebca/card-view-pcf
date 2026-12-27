import type { Attr, Cell, Lane, LookupRef, Patch, Row, Settings, SortBy, TableMeta } from "./types";

export const NO_VALUE = "__none__";
export const EMPTY: Cell = { raw: null, text: "" };

const pad = (n: number) => String(n).padStart(2, "0");

export const cleanId = (id: unknown): string => String(id).replace(/[{}]/g, "").toLowerCase();

/** The record a lookup points at. Null when it is empty or holds several records, like email recipients.
 *  Grids give { id: { guid }, etn }, the lookup dialog gives { id, entityType }. */
export function parseLookup(raw: any): LookupRef | null {
  const [target, ...others] = [raw].flat();
  if (others.length > 0 || !target?.id) return null;
  const id = target.id.guid ?? target.id;
  const entityName = target.etn ?? target.entityType ?? target.entityName;
  return typeof id === "string" && entityName ? { id: cleanId(id), entityName, name: target.name } : null;
}

/** Process stages in the order the process designer saved them. Stages it does not mention go last. */
export function inFlowOrder<T extends { processstageid: string }>(stages: T[], definition?: string | null): T[] {
  const text = (definition ?? "").toLowerCase();
  const place = (stage: T) => {
    const at = text.indexOf(cleanId(stage.processstageid));
    return at < 0 ? text.length : at;
  };
  return [...stages].sort((a, b) => place(a) - place(b));
}

/** The board column a raw value belongs to. */
export function laneKey(raw: any, attr?: Attr): string {
  if (raw == null || raw === "") return NO_VALUE;
  if (attr?.kind === "boolean") return String(raw === true || raw === 1 || raw === "1" || raw === "true");
  if (Array.isArray(raw) && raw.length === 0) return NO_VALUE;
  if (typeof raw !== "object") return String(raw);
  return parseLookup(raw)?.id ?? cleanId(raw.id?.guid ?? raw.id ?? raw.value ?? raw);
}

/** Date-only values are calendar days, so they must not shift with the user's time zone. */
export function toDate(raw: any, dateOnly?: boolean): Date | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string") {
    const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
    if (day && (dateOnly || raw.length === 10)) return new Date(+day[1], +day[2] - 1, +day[3]);
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
}

/** Whole calendar days from `now` to `date`; negative means the date has passed. */
export function dayDiff(date: Date, now: Date): number {
  return Math.round((addDays(date, 0).getTime() - addDays(now, 0).getTime()) / 86_400_000);
}

/** The value for a date input, and back. An existing time of day is kept when only the day is edited. */
export function dateToInput(raw: any, attr: Attr): string {
  if (attr.zoneless && attr.showTime && typeof raw === "string") return raw.slice(0, 16);
  const d = toDate(raw, attr.dateOnly);
  if (!d) return "";
  return attr.showTime ? `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` : isoDay(d);
}

export function dateFromInput(input: string, attr: Attr): string | null {
  if (!input) return null;
  if (attr.dateOnly && !attr.zoneless) return input.slice(0, 10);
  const full = input.length === 10 ? `${input}T${attr.showTime ? "17:00" : "00:00"}` : input;
  if (attr.zoneless) return `${full}:00Z`;
  const d = new Date(full);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function dateText(value: string | null, attr: Attr): string {
  if (!value) return "";
  if (attr.zoneless && attr.showTime) return new Date(value.replace("Z", "")).toLocaleString();
  const d = toDate(value, attr.dateOnly);
  if (!d) return "";
  return attr.showTime ? d.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : d.toLocaleDateString();
}

/** A comparable form of a value, so host and Web API shapes of the same value match. */
export function normalize(raw: any, attr?: Attr): string {
  if (raw == null || raw === "") return "";
  if (attr?.kind === "date") {
    const d = toDate(raw, attr.dateOnly);
    return d ? (attr.dateOnly ? isoDay(d) : String(Math.floor(d.getTime() / 1000))) : "";
  }
  if (attr?.kind === "number" || attr?.kind === "money") return String(Number(raw));
  if (attr?.kind === "text" || attr?.kind === "memo") return String(raw);
  const key = laneKey(raw, attr);
  return key === NO_VALUE ? "" : key;
}

export function compareRows(a: Row, b: Row, sort: SortBy, meta: TableMeta): number {
  const attr = meta.attrs[sort.column];
  const x = a.get(sort.column);
  const y = b.get(sort.column);
  const xEmpty = x.raw == null || x.raw === "";
  const yEmpty = y.raw == null || y.raw === "";
  // Blanks go last in both directions.
  if (xEmpty || yEmpty) return xEmpty === yEmpty ? 0 : xEmpty ? 1 : -1;
  let r: number;
  if (attr?.kind === "date") {
    r = (toDate(x.raw, attr.dateOnly)?.getTime() ?? 0) - (toDate(y.raw, attr.dateOnly)?.getTime() ?? 0);
  } else if (attr?.kind === "number" || attr?.kind === "money") {
    r = Number(x.raw) - Number(y.raw);
  } else {
    r = x.text.localeCompare(y.text, undefined, { numeric: true, sensitivity: "base" });
  }
  return sort.desc ? -r : r;
}

export function groupRows(rows: Row[], lanes: Lane[], column: string, attr?: Attr): Map<string, Row[]> {
  const map = new Map<string, Row[]>(lanes.map((l) => [l.key, []]));
  rows.forEach((r) => (map.get(laneKey(r.get(column).raw, attr)) ?? map.get(NO_VALUE))?.push(r));
  return map;
}

/** Whether Dataverse's status reason transitions allow this move. The server still has the last word. */
export function canMove(from: Lane | undefined, to: Lane, meta: TableMeta): boolean {
  if (from?.key === to.key) return true;
  if (!meta.enforceTransitions || !from?.transitions) return true;
  return from.transitions.includes(Number(to.value));
}

/** The change that puts a record in a lane. A status reason is only valid with its own status. */
export function lanePatches(column: string, lane: Lane, meta: TableMeta): Patch[] {
  const patch: Patch = { column, value: lane.value, text: lane.value === null ? "" : lane.label };
  if (lane.entityName && lane.value !== null) {
    patch.lookup = { id: String(lane.value), entityName: lane.entityName, name: lane.label };
  }
  if (meta.attrs[column]?.kind !== "status" || lane.state === undefined) return [patch];
  const state = meta.attrs.statecode?.options?.find((o) => o.value === lane.state);
  return [patch, { column: "statecode", value: lane.state, text: state?.label ?? "" }];
}

export function patchCell(p: Patch): Cell {
  if (p.lookup) return { raw: { id: { guid: p.lookup.id }, etn: p.lookup.entityName, name: p.text }, text: p.text };
  return { raw: p.value, text: p.text };
}

/** The patch that restores a record's current value. */
export function restorePatch(row: Row, column: string, attr?: Attr): Patch {
  const { raw, text } = row.get(column);
  if (attr?.kind === "lookup") return { column, value: null, text, lookup: parseLookup(raw) ?? undefined };
  if (raw == null || raw === "") return { column, value: null, text: "" };
  if (attr?.kind === "date") return { column, value: dateFromInput(dateToInput(raw, attr), attr), text };
  if (attr?.kind === "boolean") return { column, value: laneKey(raw, attr) === "true", text };
  if (attr && ["choice", "status", "state", "number", "money"].includes(attr.kind)) {
    return { column, value: Number(raw), text };
  }
  return { column, value: raw, text };
}

export interface RowFlags {
  overdue: boolean;
  /** Days until due, or null when there is no due date or the record is closed. */
  dueIn: number | null;
  high: boolean;
  closed: boolean;
  recent: boolean;
  /** Days since the last change when that exceeds the configured limit. */
  staleDays: number | null;
}

export function rowFlags(row: Row, s: Settings, meta: TableMeta, now: Date): RowFlags {
  const closed = s.hasState && row.get("statecode").raw != null && Number(row.get("statecode").raw) !== 0;
  const due = s.dueColumn ? toDate(row.get(s.dueColumn).raw, meta.attrs[s.dueColumn]?.dateOnly) : null;
  const dueIn = due && !closed ? dayDiff(due, now) : null;
  const modified = meta.attrs.modifiedon ? toDate(row.get("modifiedon").raw) : null;
  const age = modified ? now.getTime() - modified.getTime() : null;
  const idle = age === null ? 0 : Math.floor(age / 86_400_000);
  return {
    closed,
    dueIn,
    overdue: dueIn !== null && dueIn < 0,
    high: !!s.priorityColumn && s.highValues.includes(laneKey(row.get(s.priorityColumn).raw)),
    recent: age !== null && age < 86_400_000,
    staleDays: !closed && s.staleDays > 0 && idle >= s.staleDays ? idle : null,
  };
}

/** "$4.28M" from a number, borrowing the currency symbol and its side from a formatted value. */
export function compactMoney(n: number, sample: string): string {
  const [, before = "", after = ""] = /^([^\d.,-]*)[\d.,\s-]*(.*)$/.exec(sample.trim()) ?? [];
  const value = new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: Math.abs(n) >= 1000 ? 2 : 0,
  } as Intl.NumberFormatOptions).format(n);
  return `${before}${value}${after ? " " + after.trim() : ""}`;
}
