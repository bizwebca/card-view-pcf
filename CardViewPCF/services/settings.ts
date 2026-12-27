import type { Attr, CardAction, CardColorBy, Density, Kpi, Layout, Settings, SortBy, TableMeta } from "./types";
import { hexColor } from "./colors";

type Raw = Record<string, unknown>;

const KPIS: Kpi[] = ["total", "value", "overdue", "soon", "high", "mine"];
const ACTIONS: CardAction[] = ["preview", "open", "quickEdit", "assign", "due", "notes", "clone", "delete"];

export interface ViewColumn {
  name: string;
  displayName?: string;
  order?: number;
  isHidden?: boolean;
}

export const visibleColumns = <T extends ViewColumn>(columns: T[] | undefined): T[] =>
  (columns ?? [])
    .filter((c) => !c.isHidden && (c.order ?? 0) >= 0)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : String(v ?? "").split(",")).map((x) => String(x).trim()).filter(Boolean);

/** "1=#ff0000, 2=#00ff00", or a JSON object. */
function colorMap(v: unknown): Record<string, string> {
  const pairs: [string, unknown][] =
    v && typeof v === "object"
      ? Object.entries(v)
      : list(v).map((p) => {
          const [key, color] = p.split("=");
          return [key.trim(), (color ?? "").trim()];
        });
  const out: Record<string, string> = {};
  pairs.forEach(([k, c]) => {
    const color = hexColor(c);
    if (color) out[k] = color;
  });
  return out;
}

/** Merges the control's properties with the optional JSON configuration. JSON wins. */
export function mergeProperties(props: Raw): { raw: Raw; error?: string } {
  const json = String(props.configJson ?? "").trim();
  if (!json) return { raw: props };
  try {
    return { raw: { ...props, ...JSON.parse(json) } };
  } catch (e) {
    return { raw: props, error: String((e as Error).message) };
  }
}

/** Works out the effective configuration. Blank field mappings are matched from the view's own
 *  columns by type and name; "none" switches a mapping off. No table names are assumed. */
export function resolveSettings(raw: Raw, meta: TableMeta, columns: ViewColumn[]): Settings {
  const unknownColumns: string[] = [];
  const text = (key: string) => String(raw[key] ?? "").trim();
  const view = visibleColumns(columns)
    .map((c) => meta.attrs[c.name])
    .filter((a): a is Attr => !!a);

  const known = (name: string): string | undefined => {
    if (meta.attrs[name]) return name;
    unknownColumns.push(name);
    return undefined;
  };
  const mapped = (key: string, auto: () => string | undefined): string | undefined => {
    const v = text(key);
    if (v.toLowerCase() === "none") return undefined;
    return (v ? known(v) : undefined) ?? auto();
  };
  const inView = (test: (a: Attr) => boolean) => view.find(test)?.name;

  const status = meta.attrs.statuscode ? "statuscode" : undefined;
  const groupColumn =
    mapped("groupColumn", () => status ?? inView((a) => a.kind === "choice" || a.kind === "boolean")) ??
    status ??
    Object.values(meta.attrs).find((a) => a.kind === "choice")?.name ??
    "";
  const titleColumn = mapped("titleColumn", () => meta.nameColumn) ?? meta.nameColumn;
  const ownerColumn = mapped("ownerColumn", () => (meta.attrs.ownerid ? "ownerid" : undefined));
  const dueColumn = mapped("dueDateColumn", () =>
    inView((a) => a.kind === "date" && a.canUpdate && /due|deadline|scheduledend|estimatedclose|resolveby|expir|target/.test(a.name)),
  );
  const priorityColumn = mapped("priorityColumn", () =>
    inView((a) => a.kind === "choice" && /priority|severity|urgency/.test(a.name)),
  );
  const metricColumn = mapped("metricColumn", () => inView((a) => a.kind === "money"));
  const idColumn = mapped("recordIdColumn", () => undefined);
  const taken = [titleColumn, ownerColumn, dueColumn, priorityColumn, metricColumn, idColumn, groupColumn, "statuscode", "statecode"];
  const subtitleColumn = mapped("subtitleColumn", () => inView((a) => a.kind === "lookup" && !taken.includes(a.name)));
  const cardColumns = text("cardColumns")
    ? list(raw.cardColumns).filter((c) => c.toLowerCase() !== "none" && known(c))
    : view.map((a) => a.name).filter((n) => !taken.includes(n) && n !== subtitleColumn).slice(0, 6);

  const options = (priorityColumn && meta.attrs[priorityColumn]?.options) || [];
  const highValues = text("highPriorityValues")
    ? list(raw.highPriorityValues)
    : options.filter((o) => /high|urgent|critical|immediate/i.test(o.label)).map((o) => String(o.value));

  const sortText = text("defaultSort");
  const sortName = sortText.split(/\s+/)[0];
  const defaultSort: SortBy | undefined =
    sortText && known(sortName) ? { column: sortName, desc: /\sdesc$/i.test(sortText) } : undefined;

  const pick = <T extends string>(key: string, allowed: T[], fallback: T): T =>
    allowed.includes(text(key) as T) ? (text(key) as T) : fallback;
  const count = (key: string, fallback: number, max: number) => {
    const n = Number(raw[key] ?? NaN);
    return raw[key] === "" || raw[key] == null || !Number.isFinite(n) ? fallback : Math.min(max, Math.max(0, Math.floor(n)));
  };
  const on = (key: string) => !["no", "false"].includes(text(key).toLowerCase());
  const subset = <T extends string>(key: string, all: T[], fallback: T[]): T[] =>
    text(key) ? list(raw[key]).filter((x): x is T => all.includes(x as T)) : fallback;

  return {
    groupColumn,
    titleColumn,
    subtitleColumn,
    idColumn,
    cardColumns,
    ownerColumn,
    dueColumn,
    priorityColumn,
    highValues,
    metricColumn,
    hasState: !!meta.attrs.statecode,
    columnOrder: list(raw.columnOrder),
    hiddenColumns: list(raw.hiddenColumns),
    groupColors: colorMap(raw.groupColors),
    priorityColors: colorMap(raw.priorityColors),
    cardColorBy: pick<CardColorBy>("cardColorBy", ["group", "priority", "due", "none"], "group"),
    accentColumn: text("accentColorColumn") ? known(text("accentColorColumn")) : undefined,
    defaultSort,
    manualSortColumn: text("manualSortColumn") ? known(text("manualSortColumn")) : undefined,
    pageSize: Math.max(10, count("pageSize", 100, 250)),
    layout: pick<Layout>("defaultLayout", ["board", "cards", "list", "timeline"], "board"),
    density: pick<Density>("density", ["compact", "comfortable", "detailed"], "comfortable"),
    staleDays: count("staleDays", 30, 3650),
    quickActions: subset("quickActions", ACTIONS, ["preview", "quickEdit", "assign"]),
    kpis: subset("kpis", KPIS, ["total", "value", "overdue", "soon", "high", "mine"]),
    allow: {
      create: on("allowCreate"),
      edit: on("allowEdit"),
      delete: on("allowDelete"),
      clone: on("allowClone"),
      bulk: on("allowBulk"),
    },
    unknownColumns: Array.from(new Set(unknownColumns)),
  };
}
