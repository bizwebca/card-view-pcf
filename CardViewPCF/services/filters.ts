import type { Attr, QuickFilter, Row, Settings, TableMeta } from "./types";
import { addDays, dayDiff, isoDay, laneKey, NO_VALUE, toDate } from "./values";

export type Op =
  | "contains"
  | "eq"
  | "ne"
  | "gt"
  | "ge"
  | "lt"
  | "le"
  | "in"
  | "null"
  | "on"
  | "onbefore"
  | "onafter"
  | "nextdays"
  | "lastdays";

export interface Condition {
  column: string;
  op: Op;
  value: string | string[];
  /** Readable value for the filter chip. */
  text?: string;
}

export interface Group {
  or?: boolean;
  items: (Condition | Group)[];
}

/** What the user has set on the toolbar. */
export interface FilterState {
  search: string;
  quick: QuickFilter[];
  or: boolean;
  conditions: Condition[];
}

export const NO_FILTER: FilterState = { search: "", quick: [], or: false, conditions: [] };

/** Operators offered per field type, limited to those model-driven apps support for datasets. */
export function opsFor(attr?: Attr): Op[] {
  switch (attr?.kind) {
    case "choice":
    case "status":
    case "state":
      return ["in", "ne", "null"];
    case "boolean":
      return ["eq"];
    case "lookup":
      return ["eq", "ne", "null"];
    case "date":
      return ["on", "onafter", "onbefore", "nextdays", "lastdays", "null"];
    case "number":
    case "money":
      return ["ge", "le", "gt", "lt", "eq", "null"];
    default:
      return ["contains", "eq", "ne", "null"];
  }
}

// PCF ConditionOperator number, then the FetchXML operator name.
const OPS: Record<Op, [number, string]> = {
  contains: [6, "like"],
  eq: [0, "eq"],
  ne: [1, "ne"],
  gt: [2, "gt"],
  ge: [4, "ge"],
  lt: [3, "lt"],
  le: [5, "le"],
  in: [8, "in"],
  null: [12, "null"],
  on: [25, "on"],
  onbefore: [26, "on-or-before"],
  onafter: [27, "on-or-after"],
  nextdays: [34, "next-x-days"],
  lastdays: [33, "last-x-days"],
};

const isGroup = (x: Condition | Group): x is Group => "items" in x;
const likeValue = (v: string) => `%${v.replace(/[%_[]/g, "[$&]")}%`;

const open: Condition = { column: "statecode", op: "eq", value: "0" };

export function quickConditions(q: QuickFilter, s: Settings, userId: string, now: Date): Condition[] {
  const state = s.hasState ? [open] : [];
  switch (q) {
    case "mine":
      return s.ownerColumn ? [{ column: s.ownerColumn, op: "eq", value: userId }] : [];
    case "high":
      return s.priorityColumn ? [{ column: s.priorityColumn, op: "in", value: s.highValues }] : [];
    case "unassigned":
      return s.ownerColumn ? [{ column: s.ownerColumn, op: "null", value: "" }] : [];
    case "overdue":
      return s.dueColumn ? [{ column: s.dueColumn, op: "onbefore", value: isoDay(addDays(now, -1)) }, ...state] : [];
    case "soon":
      return s.dueColumn
        ? [
            { column: s.dueColumn, op: "onafter", value: isoDay(now) },
            { column: s.dueColumn, op: "onbefore", value: isoDay(addDays(now, 30)) },
            ...state,
          ]
        : [];
  }
}

export function buildGroup(f: FilterState, s: Settings, searchColumns: string[], userId: string, now: Date): Group {
  const items: (Condition | Group)[] = f.quick.flatMap((q) => quickConditions(q, s, userId, now));
  const search = f.search.trim();
  if (search && searchColumns.length > 0) {
    items.push({ or: true, items: searchColumns.map((column) => ({ column, op: "contains", value: search })) });
  }
  if (f.conditions.length > 0) items.push({ or: f.or, items: f.conditions });
  return { items };
}

/** For dataset.filtering.setFilter(). */
export function toPcf(g: Group): any {
  const conditions = g.items.filter((i): i is Condition => !isGroup(i));
  const filters = g.items.filter(isGroup);
  return {
    filterOperator: g.or ? 1 : 0,
    conditions: conditions.map((c) => ({
      attributeName: c.column,
      conditionOperator: OPS[c.op][0],
      value: c.op === "contains" ? likeValue(String(c.value)) : c.value,
    })),
    ...(filters.length > 0 ? { filters: filters.map(toPcf) } : {}),
  };
}

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** For the totals query, which has to apply exactly the same filter. */
export function toFetch(g: Group): string {
  if (g.items.length === 0) return "";
  const body = g.items
    .map((i) => {
      if (isGroup(i)) return toFetch(i);
      const op = OPS[i.op][1];
      const start = `<condition attribute="${esc(i.column)}" operator="${op}"`;
      if (i.op === "null") return `${start}/>`;
      if (Array.isArray(i.value)) return `${start}>${i.value.map((v) => `<value>${esc(v)}</value>`).join("")}</condition>`;
      return `${start} value="${esc(i.op === "contains" ? likeValue(i.value) : i.value)}"/>`;
    })
    .join("");
  return `<filter type="${g.or ? "or" : "and"}">${body}</filter>`;
}

/** The same filter applied to loaded cards, so the board reacts before Dataverse answers. */
export function matches(g: Group, row: Row, meta: TableMeta, now: Date): boolean {
  if (g.items.length === 0) return true;
  const test = (i: Condition | Group) => (isGroup(i) ? matches(i, row, meta, now) : matchOne(i, row, meta, now));
  return g.or ? g.items.some(test) : g.items.every(test);
}

function matchOne(c: Condition, row: Row, meta: TableMeta, now: Date): boolean {
  const attr = meta.attrs[c.column];
  const { raw, text } = row.get(c.column);
  const key = laneKey(raw, attr);
  if (c.op === "null") return key === NO_VALUE;
  // Dataverse never matches a blank with any other operator, "not equal" included.
  if (key === NO_VALUE) return false;
  const value = String(c.value);
  if (c.op === "contains") return text.toLowerCase().includes(value.trim().toLowerCase());
  if (c.op === "in") return (Array.isArray(c.value) ? c.value : [c.value]).includes(key);
  if (attr?.kind === "date") {
    const d = toDate(raw, attr.dateOnly);
    if (!d) return false;
    if (c.op === "nextdays") return (attr.dateOnly ? dayDiff(d, now) >= 0 : d >= now) && dayDiff(d, now) <= Number(value);
    if (c.op === "lastdays") return (attr.dateOnly ? dayDiff(d, now) <= 0 : d <= now) && dayDiff(d, now) >= -Number(value);
    const target = toDate(value, true);
    const diff = target ? dayDiff(d, target) : NaN;
    return c.op === "on" ? diff === 0 : c.op === "onbefore" ? diff <= 0 : diff >= 0;
  }
  if (attr?.kind === "number" || attr?.kind === "money") {
    const n = Number(raw);
    const v = Number(value);
    return { eq: n === v, ne: n !== v, gt: n > v, ge: n >= v, lt: n < v, le: n <= v }[c.op as "eq"] ?? false;
  }
  const same = key.toLowerCase() === value.toLowerCase();
  return c.op === "ne" ? !same : same;
}

/** Turns a view's FetchXML into its filter and the joins that filter needs, for an aggregate query. */
export function aggregateBase(viewXml: string): { body: string; joined: boolean } | null {
  const doc = new DOMParser().parseFromString(viewXml, "text/xml");
  const entity = doc.querySelector("fetch > entity");
  if (!entity || doc.querySelector("parsererror")) return null;
  entity.querySelectorAll("attribute, all-attributes, order").forEach((n) => n.remove());
  const used = new Set(Array.from(entity.querySelectorAll("condition[entityname]")).map((n) => n.getAttribute("entityname")));
  // Deepest first, so a join kept only for a removed child goes too.
  Array.from(entity.querySelectorAll("link-entity"))
    .reverse()
    .forEach((l) => {
      const outer = l.getAttribute("link-type") === "outer";
      if (outer && !l.querySelector("filter, link-entity") && !used.has(l.getAttribute("alias"))) l.remove();
    });
  const xml = new XMLSerializer();
  return {
    body: Array.from(entity.children).map((n) => xml.serializeToString(n)).join(""),
    joined: !!entity.querySelector("link-entity"),
  };
}
