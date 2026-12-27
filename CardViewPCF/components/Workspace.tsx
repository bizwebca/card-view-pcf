import * as React from "react";
import { Button, Spinner } from "@fluentui/react-components";
import type { IInputs } from "../generated/ManifestTypes";
import type { CardAction, Kpi, Lane, Layout, LookupRef, Patch, QuickFilter, Row, Settings, SortBy, TableMeta } from "../services/types";
import type { Dataverse, Totals, ViewInfo } from "../services/dataverse";
import { errorText } from "../services/dataverse";
import { aggregateBase, buildGroup, matches, NO_FILTER, quickConditions, toFetch, toPcf, type FilterState } from "../services/filters";
import { load, save as store, type ColumnPrefs, type Prefs, type Preset } from "../services/prefs";
import { visibleColumns } from "../services/settings";
import { placeCard } from "../services/sorting";
import { NO_VALUE_COLOR, paletteColor } from "../services/colors";
import {
  cleanId,
  compactMoney,
  compareRows,
  dateFromInput,
  dateText,
  dateToInput,
  groupRows,
  laneKey,
  lanePatches,
  NO_VALUE,
  parseLookup,
  restorePatch,
  rowFlags,
} from "../services/values";
import { BoardLayout, type ColumnActions, type ColumnData, type Selection } from "./BoardLayout";
import { AskDialog, BoardSkeleton, BulkBar, Credit, KpiStrip, Message, Toasts, type Ask, type KpiTile } from "./Bits";
import { Header } from "./Header";
import { CardsLayout, ListLayout, TimelineLayout } from "./OtherLayouts";
import { Panel, type PanelMode } from "./Panel";
import { Toolbar, ViewSettings } from "./Toolbar";
import { UiContext, type Toast, type Translate, type Ui } from "./ui";
import { ConflictError, useRecords } from "./useRecords";

const NARROW = 640;
const WORKERS = 4;
const SEARCHABLE = 8;

export interface WorkspaceProps {
  context: ComponentFramework.Context<IInputs>;
  dataverse: Dataverse;
  meta: TableMeta;
  settings: Settings;
  warnings: string[];
  t: Translate;
}

/** A value kept in browser storage as well as in state. */
function useStored<T>(key: string, fallback: T): [T, (update: (old: T) => T) => void] {
  const [value, setValue] = React.useState<T>(() => load(key, fallback));
  const set = React.useCallback((update: (old: T) => T) => setValue((old) => {
    const next = update(old);
    store(key, next);
    return next;
  }), [key]);
  return [value, set];
}

/** Always calls the newest version of a function through one stable reference. */
function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = React.useRef(fn);
  ref.current = fn;
  return React.useCallback((...args: A) => ref.current(...args), []);
}

export const Workspace: React.FC<WorkspaceProps> = ({ context, dataverse, meta, settings, warnings, t }) => {
  const dataset = context.parameters.records;
  const paging = dataset.paging;
  const userId = cleanId(context.userSettings?.userId ?? "");
  const viewId = cleanId((dataset as any).getViewId?.() ?? "");
  const tableKey = `cvp:${location.host}:${userId}:${meta.name}`;
  const key = `${tableKey}:${viewId}`;

  const [prefs, setPrefs] = useStored<Prefs>(key, {});
  const [presets, setPresets] = useStored<Preset[]>(`${tableKey}:presets`, []);
  const patchPrefs = (p: Partial<Prefs>) => setPrefs((old) => ({ ...old, ...p }));

  const now = React.useMemo(() => new Date(), [dataset]);
  const known = (c?: string) => !!c && !!meta.attrs[c];
  const groupColumn = known(prefs.groupColumn) ? prefs.groupColumn! : settings.groupColumn;
  const groupAttr = meta.attrs[groupColumn];
  const density = prefs.density ?? settings.density;
  const sort = prefs.sort === undefined ? settings.defaultSort : (prefs.sort ?? undefined);
  const filter = React.useMemo<FilterState>(() => {
    const f = prefs.filter ?? NO_FILTER;
    // A saved filter can outlive the column it was built on.
    return f.conditions.every((c) => known(c.column)) ? f : { ...f, conditions: f.conditions.filter((c) => known(c.column)) };
  }, [prefs.filter, meta]);

  // ---- Records -------------------------------------------------------------------------------

  const view = visibleColumns(dataset.columns as any[]).map((c) => c.name).filter(known);
  const viewKey = view.join();
  const sumColumn = settings.metricColumn && (known(`${settings.metricColumn}_base`) ? `${settings.metricColumn}_base` : settings.metricColumn);
  const needed = React.useMemo(
    () =>
      Array.from(new Set([
        meta.nameColumn, groupColumn, settings.titleColumn, settings.subtitleColumn, settings.idColumn, settings.ownerColumn,
        settings.dueColumn, settings.priorityColumn, settings.metricColumn, sumColumn, settings.accentColumn,
        settings.manualSortColumn, "statecode", "modifiedon", sort?.column,
        ...settings.cardColumns, ...filter.conditions.map((c) => c.column),
      ])).filter((c): c is string => known(c)),
    [meta, settings, groupColumn, sumColumn, sort?.column, filter.conditions],
  );
  const records = useRecords(dataset, meta, needed, dataverse);
  const { rows: allRows } = records;

  const searchColumns = React.useMemo(
    () => [meta.nameColumn, ...view.filter((c) => c !== meta.nameColumn && meta.attrs[c].kind === "text")].slice(0, SEARCHABLE),
    [viewKey, meta],
  );
  const condition = React.useMemo(
    () => buildGroup(filter, settings, searchColumns, userId, now),
    [filter, settings, searchColumns, userId, now.toDateString()],
  );
  const rows = React.useMemo(() => {
    const list = records.extraError ? allRows : allRows.filter((r) => matches(condition, r, meta, now));
    const by = sort ?? (settings.manualSortColumn ? { column: settings.manualSortColumn, desc: false } : undefined);
    return by ? [...list].sort((a, b) => compareRows(a, b, by, meta)) : list;
  }, [allRows, condition, sort?.column, sort?.desc, settings, meta, records.extraError]);
  const rowsRef = React.useRef(allRows);
  rowsRef.current = allRows;
  const rowOf = (id: string) => rowsRef.current.find((r) => r.id === id);

  // The host's own sorting and filter are kept, so clearing ours gives the view back.
  const host = React.useRef<{ sorting: any[]; filter: any } | null>(null);
  const conditionKey = JSON.stringify(condition);
  const sortKey = sort && view.includes(sort.column) ? `${sort.column} ${sort.desc}` : "";
  const applied = React.useRef("");
  const [serverFilter, setServerFilter] = React.useState(true);
  React.useEffect(() => {
    if (!host.current) {
      const f = dataset.filtering?.getFilter?.();
      host.current = {
        sorting: [...(dataset.sorting ?? [])],
        filter: f && ((f.conditions?.length ?? 0) > 0 || ((f as any).filters?.length ?? 0) > 0) ? f : null,
      };
      applied.current = `${JSON.stringify({ items: [] })}|`;
      if (paging?.setPageSize && ((paging as any).pageSize ?? 0) < settings.pageSize) {
        paging.setPageSize(settings.pageSize);
        applied.current = "";
      }
    }
    const wanted = `${serverFilter ? conditionKey : JSON.stringify({ items: [] })}|${sortKey}`;
    if (applied.current === wanted) return;
    applied.current = wanted;
    // Changing the sort order resets the filter, so the filter is always set last.
    const sorting = sortKey ? [{ name: sort!.column, sortDirection: sort!.desc ? 1 : 0 }] : host.current.sorting;
    dataset.sorting?.splice(0, dataset.sorting.length, ...(sorting as any[]));
    const base = host.current.filter;
    if (serverFilter && condition.items.length > 0) {
      const mine = toPcf(condition);
      dataset.filtering?.setFilter(base ? ({ filterOperator: 0, conditions: [], filters: [base, mine] } as any) : mine);
    } else if (base) dataset.filtering?.setFilter(base);
    else dataset.filtering?.clearFilter?.();
    dataset.refresh();
  }, [conditionKey, sortKey, serverFilter]);

  // A filter the server rejects must not leave the user without a board.
  const datasetError = !!(dataset as any).error;
  React.useEffect(() => {
    if (datasetError && serverFilter && condition.items.length > 0) {
      setServerFilter(false);
      toast("info", t("FilterLocal"));
    }
  }, [datasetError]);

  const allLoaded = !paging?.hasNextPage;
  const reported = paging?.totalResultCount ?? -1;
  const loading = !!dataset.loading;

  // ---- Columns -------------------------------------------------------------------------------

  const [baseLanes, setBaseLanes] = React.useState<{ column: string; lanes: Lane[]; error?: string } | null>(null);
  const loadLanes = useStable(() => {
    const column = groupColumn;
    dataverse
      .lanes(meta, column, column === settings.groupColumn ? settings.groupColors : {})
      .then((lanes) => (setBaseLanes({ column, lanes }), null))
      .catch((e) => setBaseLanes({ column, lanes: [], error: errorText(e) }));
  });
  React.useEffect(loadLanes, [groupColumn, meta]);

  const columnPrefs: ColumnPrefs = prefs.columns?.[groupColumn] ?? {};
  const setColumnPrefs = (p: Partial<ColumnPrefs>) =>
    setPrefs((old) => ({ ...old, columns: { ...old.columns, [groupColumn]: { ...old.columns?.[groupColumn], ...p } } }));

  const isAdminGroup = groupColumn === settings.groupColumn;
  const lanes = React.useMemo(() => {
    if (baseLanes?.column !== groupColumn) return [];
    const list = [...baseLanes.lanes];
    const seen = new Set(list.map((l) => l.key));
    // Values outside the list: lookups in use, deactivated choices, and blanks.
    allRows.forEach((r) => {
      const { raw, text } = r.get(groupColumn);
      const k = laneKey(raw, groupAttr);
      if (seen.has(k)) return;
      seen.add(k);
      const ref = parseLookup(raw);
      list.push(
        k === NO_VALUE
          ? { key: k, value: null, label: t("NoValue", groupAttr.label), color: NO_VALUE_COLOR }
          : { key: k, value: ref?.id ?? raw, label: text || k, color: paletteColor(list.length), entityName: ref?.entityName },
      );
    });
    const order = columnPrefs.order ?? (isAdminGroup ? settings.columnOrder : []);
    const rank = (l: Lane) => {
      const i = order.findIndex((o) => o === l.key || o.toLowerCase() === l.label.toLowerCase());
      return i < 0 ? order.length : i;
    };
    return list.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  }, [baseLanes, allRows, groupColumn, columnPrefs.order, settings, t]);
  const laneSignature = JSON.stringify(lanes);
  const stableLanes = React.useMemo(() => lanes, [laneSignature]);

  const hidden = columnPrefs.hidden ?? (isAdminGroup
    ? lanes.filter((l) => settings.hiddenColumns.some((h) => h === l.key || h.toLowerCase() === l.label.toLowerCase())).map((l) => l.key)
    : []);
  const flip = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const shift = (k: string, by: number) => {
    // Step over hidden columns, so one click always moves the column by one visible place.
    const order = lanes.map((l) => l.key);
    const i = order.indexOf(k);
    let j = i + by;
    while (order[j] !== undefined && hidden.includes(order[j])) j += by;
    if (order[j] === undefined) return;
    order.splice(i, 1);
    order.splice(j, 0, k);
    setColumnPrefs({ order });
  };

  // ---- Permissions and shared card context ---------------------------------------------------

  const can = React.useMemo(() => {
    const { allow } = settings;
    const write = allow.edit && dataverse.can(meta.name, "write");
    const move = write && groupColumn !== "stageid" && !!groupAttr?.canUpdate;
    const remove = allow.delete && dataverse.can(meta.name, "delete");
    const owner = settings.ownerColumn;
    return {
      create: allow.create && dataverse.can(meta.name, "create"),
      edit: write,
      delete: remove,
      clone: allow.clone && dataverse.can(meta.name, "create"),
      assign: write && !!owner && meta.attrs[owner].canUpdate && (owner !== "ownerid" || dataverse.can(meta.name, "assign")),
      bulk: allow.bulk && (write || remove),
      move,
    };
  }, [settings, meta, groupColumn, dataverse]);

  const act = useStable((action: CardAction, row: Row) => runAction(action, row));
  const move = useStable((row: Row, lane: Lane) => void change([row.id], () => lanePatches(groupColumn, lane, meta), t("MovedTo", lane.label)));
  const toggleSelect = useStable((id: string, range?: boolean) => {
    const anchor = lastSelected.current;
    lastSelected.current = id;
    setSelected((old) => {
      const next = new Set(old);
      const a = anchor ? displayed.indexOf(anchor) : -1;
      const b = displayed.indexOf(id);
      if (range && a >= 0 && b >= 0) displayed.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => next.add(x));
      else if (!next.delete(id)) next.add(id);
      return next;
    });
  });
  const openLookup = useStable((ref: LookupRef) => void dataverse.openForm(ref.entityName, ref.id));
  const flags = React.useCallback((row: Row) => rowFlags(row, settings, meta, now), [settings, meta, now]);
  const ui = React.useMemo<Ui>(
    () => ({ t, meta, settings, lanes: stableLanes, groupColumn, density, now, can, flags, act, move, toggleSelect, openLookup }),
    [t, meta, settings, stableLanes, groupColumn, density, now, can, flags],
  );

  // ---- Messages ------------------------------------------------------------------------------

  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const toastId = React.useRef(0);
  const undoRef = React.useRef<(() => void) | null>(null);
  const live = React.useRef(true);
  React.useEffect(() => () => void (live.current = false), []);
  const dismiss = (id: number) => live.current && setToasts((x) => x.filter((y) => y.id !== id));
  const toast = (kind: Toast["kind"], text: string, action?: Toast["action"]) => {
    const id = ++toastId.current;
    setToasts((x) => [...x.slice(-2), { id, kind, text, action }]);
    window.setTimeout(() => dismiss(id), kind === "error" ? 15000 : 7000);
  };
  const fullScreen = React.useRef(false);
  const [ask, setAsk] = React.useState<Ask | null>(null);

  // ---- Saving --------------------------------------------------------------------------------

  const [progress, setProgress] = React.useState<{ done: number; of: number }>();

  /** Runs a job for each record, a few at a time, and reports every failure by name. */
  const each = async (ids: string[], job: (row: Row) => Promise<void>, again: (ids: string[]) => void): Promise<string[]> => {
    const queue = [...ids];
    const done: string[] = [];
    const failed: { id: string; name: string; reason: string }[] = [];
    const many = ids.length > 1;
    if (many) setProgress({ done: 0, of: ids.length });
    const worker = async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const row = rowOf(id);
        try {
          if (row) await job(row);
          done.push(id);
        } catch (e) {
          failed.push({ id, name: row?.title || id, reason: e instanceof ConflictError ? t("Conflict") : errorText(e) });
        }
        if (many) setProgress({ done: done.length + failed.length, of: ids.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(WORKERS, ids.length) }, worker));
    if (many) setProgress(undefined);
    const retry = () => again(failed.map((f) => f.id));
    if (failed.length === 1 && !many) toast("error", t("SaveFailed", failed[0].name, failed[0].reason), { label: t("Retry"), run: retry });
    else if (failed.length > 0) setAsk({ kind: "failures", items: failed, done: done.length, run: retry });
    return done;
  };

  /** Every edit goes through here: saves, reports, and offers undo. */
  const change = async (ids: string[], patchesFor: (row: Row) => Patch[], done: string, check = true): Promise<boolean> => {
    const before = new Map<string, Patch[]>();
    const saved = await each(
      ids,
      async (row) => {
        const patches = patchesFor(row);
        const old = patches.map((p) => restorePatch(row, p.column, meta.attrs[p.column]));
        await records.save(row, patches, check);
        before.set(row.id, old);
      },
      (again) => void change(again, patchesFor, done, check),
    );
    if (saved.length > 0) offerUndo(saved.length > 1 ? `${done} (${saved.length})` : done, before);
    return saved.length === ids.length;
  };

  const offerUndo = (text: string, before: Map<string, Patch[]>) => {
    const undo = () => {
      undoRef.current = null;
      void each(Array.from(before.keys()), (row) => records.save(row, before.get(row.id)!), undo)
        .then((d) => (d.length > 0 && toast("info", t("Undone")), null));
    };
    undoRef.current = undo;
    toast("success", text, { label: t("Undo"), run: undo });
  };

  const drop = (ids: string[], lane: Lane, beforeId?: string) => {
    const manual = settings.manualSortColumn;
    if (!manual || !ordered || ids.length > 1) {
      const moving = ids.filter((id) => laneKey(rowOf(id)?.get(groupColumn).raw, groupAttr) !== lane.key);
      if (moving.length > 0) void change(moving, () => lanePatches(groupColumn, lane, meta), t("MovedTo", lane.label));
      return;
    }
    const [id] = ids;
    const others = (grouped.get(lane.key) ?? []).filter((r) => r.id !== id);
    const at = beforeId ? others.findIndex((r) => r.id === beforeId) : others.length;
    const updates = placeCard(
      others.map((r) => ({ id: r.id, position: r.get(manual).raw == null ? undefined : Number(r.get(manual).raw) })),
      at < 0 ? others.length : at,
      id,
    );
    const moved = laneKey(rowOf(id)?.get(groupColumn).raw, groupAttr) !== lane.key;
    const patches = new Map(updates.map((u) => [u.id, [
      ...(u.id === id && moved ? lanePatches(groupColumn, lane, meta) : []),
      { column: manual, value: u.position, text: String(u.position) },
    ]]));
    void change(updates.map((u) => u.id), (r) => patches.get(r.id)!, moved ? t("MovedTo", lane.label) : t("Reordered"));
  };

  const assign = async (ids: string[]) => {
    const column = settings.ownerColumn!;
    const who = await dataverse.pickLookup(meta, column).catch((e) => (toast("error", errorText(e)), null));
    if (who) await change(ids, () => [{ column, value: null, text: who.name ?? "", lookup: who }], t("AssignedTo", who.name ?? ""));
  };

  const setDue = (ids: string[]) => {
    const attr = meta.attrs[settings.dueColumn!];
    setAsk({
      kind: "due",
      label: attr.label,
      withTime: !!attr.showTime,
      value: ids.length === 1 ? dateToInput(rowOf(ids[0])?.get(attr.name).raw, attr) : "",
      run: (input) => {
        const value = dateFromInput(input, attr);
        void change(ids, () => [{ column: attr.name, value, text: dateText(value, attr) }], t("Saved"));
      },
    });
  };

  const remove = (ids: string[]) =>
    setAsk({
      kind: "delete",
      names: ids.map((id) => rowOf(id)?.title || t("Untitled")),
      run: () => {
        const go = (list: string[]) =>
          void each(list, async (row) => {
            await dataverse.remove(meta, row.id);
            records.forget(row.id);
          }, go).then((done) => {
            if (done.length > 0) {
              // Undo cannot bring a deleted record back, and must not touch one either.
              undoRef.current = null;
              toast("success", t("Deleted", done.length));
            }
            setSelected((s) => new Set(Array.from(s).filter((x) => !done.includes(x))));
            if (panel && done.includes(panel.id)) setPanel(null);
            return null;
          });
        go(ids);
      },
    });

  const clone = async (row: Row) => {
    try {
      const id = await dataverse.clone(meta, row.id, [settings.idColumn], (name) => t("CopyOf", name));
      toast("success", t("Cloned", row.title), { label: t("act_open"), run: () => void openRecord(id) });
      records.refresh();
    } catch (e) {
      toast("error", t("SaveFailed", row.title, errorText(e)), { label: t("Retry"), run: () => void clone(row) });
    }
  };

  const openRecord = async (id: string) => {
    const { closed } = await dataverse.openDialog(meta.name, id);
    // It may have been edited or deleted in the dialog.
    if (closed && live.current) await records.reread(id).catch(() => records.refresh());
  };

  const create = async (lane?: Lane) => {
    const { created } = await dataverse.openDialog(meta.name);
    if (!created || !live.current) return;
    if (lane && lane.value !== null) {
      await dataverse.update(meta, created, lanePatches(groupColumn, lane, meta)).catch((e) => toast("error", t("CreatedElsewhere", lane.label, errorText(e))));
    }
    records.refresh();
  };

  const runAction = (action: CardAction, row: Row) => {
    switch (action) {
      case "preview":
        return setPanel({ id: row.id, mode: "view" });
      case "quickEdit":
        return setPanel({ id: row.id, mode: "edit" });
      case "notes":
        return setPanel({ id: row.id, mode: "notes" });
      case "open":
        return void openRecord(row.id);
      case "assign":
        return void assign([row.id]);
      case "due":
        return setDue([row.id]);
      case "clone":
        return void clone(row);
      case "delete":
        return remove([row.id]);
    }
  };

  // ---- What is on screen ---------------------------------------------------------------------

  const [width, setWidth] = React.useState(1200);
  const rootRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!rootRef.current) return;
    const watch = new ResizeObserver((e) => setWidth(e[0].contentRect.width));
    watch.observe(rootRef.current);
    return () => watch.disconnect();
  }, []);
  const narrow = width < NARROW;
  const layouts: Layout[] = settings.dueColumn ? ["cards", "list", "board", "timeline"] : ["cards", "list", "board"];
  const chosen = prefs.layout ?? settings.layout;
  const layout = layouts.includes(chosen) ? chosen : "board";
  // Side-by-side columns and wide tables do not fit a phone, so those show compact cards.
  const drawn: Layout = narrow && layout !== "timeline" ? "cards" : layout;
  const ordered = !!settings.manualSortColumn && !sort && can.edit && !!meta.attrs[settings.manualSortColumn]?.canUpdate &&
    meta.attrs[settings.manualSortColumn].kind === "number" && !meta.attrs[settings.manualSortColumn].whole;

  const grouped = React.useMemo(() => {
    const map = groupRows(rows, stableLanes, groupColumn, groupAttr);
    Object.entries(columnPrefs.sort ?? {}).forEach(([k, by]) => {
      if (known(by.column)) map.get(k)?.sort((a, b) => compareRows(a, b, by, meta));
    });
    return map;
  }, [rows, stableLanes, groupColumn, columnPrefs.sort]);

  const visibleLanes = lanes.filter((l) => !hidden.includes(l.key) && (!prefs.hideEmpty || (grouped.get(l.key)?.length ?? 0) > 0));
  const displayed = drawn === "board" ? visibleLanes.flatMap((l) => (grouped.get(l.key) ?? []).map((r) => r.id)) : rows.map((r) => r.id);

  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const lastSelected = React.useRef<string>();
  const [focusId, setFocusId] = React.useState<string>();
  const [panel, setPanel] = React.useState<{ id: string; mode: PanelMode } | null>(null);
  const selectedIds = Array.from(selected).filter((id) => displayed.includes(id));
  const selectionKey = selectedIds.join();
  // Tells the command bar what is selected, so it can offer the matching commands.
  React.useEffect(() => void (dataset as any).setSelectedRecordIds?.(selectedIds), [selectionKey]);
  const selection = React.useMemo<Selection>(
    () => ({ ids: new Set(selectedIds), saving: records.saving, focusId: focusId && displayed.includes(focusId) ? focusId : displayed[0] }),
    [selectionKey, records.saving, focusId, displayed.join()],
  );
  const panelRow = panel && allRows.find((r) => r.id === panel.id);

  // ---- Totals --------------------------------------------------------------------------------

  const [views, setViews] = React.useState<ViewInfo[]>([]);
  React.useEffect(() => {
    dataverse.views(meta.name).then((v) => (setViews(v), null)).catch((e) => console.warn("[Card View PCF] views", e));
  }, [meta]);
  const currentView = views.find((v) => v.id === viewId);

  const quick = (["mine", "high", "overdue", "soon", "unassigned"] as QuickFilter[]).filter((q) => {
    if (q === "high") return !!settings.priorityColumn && settings.highValues.length > 0;
    if (q === "mine") return !!settings.ownerColumn;
    // Every record has an owner, so "unassigned" only makes sense for another person field.
    if (q === "unassigned") return !!settings.ownerColumn && settings.ownerColumn !== "ownerid";
    return !!settings.dueColumn;
  });
  const kpis = settings.kpis.filter((k) => (k === "total" ? true : k === "value" ? !!sumColumn : quick.includes(k as QuickFilter)));
  const showKpis = (prefs.showKpis ?? true) && kpis.length > 0;

  /** Totals for the whole view, when not all of its records are loaded. */
  const [remote, setRemote] = React.useState<{ all: Totals; kpi: Partial<Record<Kpi, number>>; joined: boolean } | null>(null);
  React.useEffect(() => {
    setRemote(null);
    if (allLoaded || !currentView || loading) return;
    const base = aggregateBase(currentView.fetchXml);
    if (!base) return;
    let current = true;
    const timer = window.setTimeout(() => {
      const body = base.body + toFetch(condition);
      const metric = base.joined ? undefined : sumColumn;
      const group = groupColumn === "stageid" ? undefined : groupColumn;
      Promise.all([
        dataverse.totals(meta, body, base.joined, group, metric),
        ...kpis.filter((k) => k !== "total" && k !== "value").map(async (k): Promise<[Kpi, number]> => [
          k,
          (await dataverse.totals(meta, body + toFetch({ items: quickConditions(k as QuickFilter, settings, userId, now) }), base.joined)).count,
        ]),
      ])
        .then(([all, ...rest]) => {
          // A subgrid or a host filter narrows the records in ways the view does not know about.
          const same = reported < 0 || reported >= 5000 || reported === all.count;
          if (current && same) setRemote({ all, kpi: Object.fromEntries(rest), joined: base.joined });
          return null;
        })
        .catch((e) => console.warn("[Card View PCF] totals", e));
    }, 400);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [allLoaded, loading, currentView, conditionKey, groupColumn, records.version, reported, kpis.join(), sumColumn]);

  const sample = sumColumn ? (rows.find((r) => r.get(sumColumn).text)?.get(sumColumn).text ?? "") : "";
  const isMoney = !!settings.metricColumn && meta.attrs[settings.metricColumn].kind === "money";
  const money = (n: number) => compactMoney(n, isMoney ? sample : "");
  const sumOf = (list: Row[]) => list.reduce((n, r) => n + (Number(r.get(sumColumn!).raw) || 0), 0);
  const useRemoteSum = !!remote && !remote.joined;
  const count: Record<Kpi, () => number> = {
    total: () => rows.length,
    value: () => sumOf(rows),
    overdue: () => rows.filter((r) => flags(r).overdue).length,
    soon: () => rows.filter((r) => { const d = flags(r).dueIn; return d !== null && d >= 0 && d <= 30; }).length,
    high: () => rows.filter((r) => flags(r).high).length,
    mine: () => rows.filter((r) => parseLookup(r.get(settings.ownerColumn!).raw)?.id === userId).length,
  };
  const tiles: KpiTile[] = !showKpis ? [] : kpis.map((k) => {
    const exact = allLoaded || (remote !== null && (k !== "value" || useRemoteSum));
    const n = !remote || allLoaded ? count[k]()
      : k === "total" ? remote.all.count
      : k === "value" ? (useRemoteSum ? Array.from(remote.all.groups.values()).reduce((a, g) => a + g.sum, 0) : count.value())
      : remote.kpi[k] ?? count[k]();
    const q = quick.find((x) => x === k);
    return {
      kpi: k,
      label: k === "value" ? t("Kpi_value", meta.attrs[settings.metricColumn!].label) : t(`Kpi_${k}`),
      value: k === "value" ? money(n) : n.toLocaleString(),
      hint: t(exact ? "ExactHint" : "LoadedHint"),
      on: !!q && filter.quick.includes(q),
      run: q && (() => patchPrefs({ filter: { ...filter, quick: flip(filter.quick, q) as QuickFilter[] } })),
    };
  });

  const columns: ColumnData[] = visibleLanes.map((lane) => {
    const list = grouped.get(lane.key) ?? [];
    const g = !allLoaded && remote ? remote.all.groups.get(lane.key) ?? { count: 0, sum: 0 } : undefined;
    const total = g && groupColumn !== "stageid" ? Math.max(g.count, list.length) : undefined;
    const sum = !sumColumn ? undefined : g && useRemoteSum ? g.sum : allLoaded ? sumOf(list) : undefined;
    return { lane, rows: list, total, sum: sum ? money(sum) : undefined, collapsed: (columnPrefs.collapsed ?? []).includes(lane.key), sort: columnPrefs.sort?.[lane.key] };
  });

  const columnActions: ColumnActions = {
    create: (lane) => void create(lane),
    collapse: (k) => setColumnPrefs({ collapsed: flip(columnPrefs.collapsed ?? [], k) }),
    hide: (k) => setColumnPrefs({ hidden: flip(hidden, k) }),
    shift,
    sort: (k, by) => {
      const { [k]: _old, ...rest } = columnPrefs.sort ?? {};
      setColumnPrefs({ sort: by ? { ...rest, [k]: by } : rest });
    },
    selectAll: (list) => setSelected((s) => new Set([...Array.from(s), ...list.map((r) => r.id)])),
  };

  const groupFields = React.useMemo(() => {
    const choices = Object.values(meta.attrs).filter(
      (a) => a.name === settings.groupColumn || (["choice", "status", "state", "boolean"].includes(a.kind) && a.canUpdate && a.options?.length),
    );
    const inView = (a: { name: string }) => (a.name === settings.groupColumn ? 0 : view.includes(a.name) ? 1 : 2);
    return choices.sort((a, b) => inView(a) - inView(b) || a.label.localeCompare(b.label));
  }, [meta, settings, viewKey]);
  const multiFields = view.map((c) => meta.attrs[c]).filter((a) => a.kind === "multichoice");
  const fieldsFor = (test: (kind: string) => boolean) =>
    Array.from(new Set([...view, ...needed])).map((c) => meta.attrs[c]).filter((a) => test(a.kind) && !a.name.endsWith("_base"));
  const filterFields = fieldsFor((k) => k !== "other" && k !== "multichoice");
  const sortFields = view.map((c) => meta.attrs[c]).filter((a) => a.kind !== "other" && a.kind !== "multichoice");
  const listColumns = view.length > 0 ? view : [settings.titleColumn, groupColumn];
  const setSort = (by: SortBy | null) => patchPrefs({ sort: by });
  const setFilter = useStable((f: FilterState) => patchPrefs({ filter: f }));
  const pickLookup = (c: string) => dataverse.pickLookup(meta, c).catch((e) => (toast("error", errorText(e)), null));

  const loadMore = () => {
    try {
      paging.loadNextPage();
    } catch (e) {
      toast("error", errorText(e));
    }
  };

  // ---- Keyboard ------------------------------------------------------------------------------

  const searchRef = React.useRef<HTMLInputElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as HTMLElement;
    // React sends events from menus and dialogs here too, although they sit elsewhere on the page.
    if (!rootRef.current?.contains(el) || document.body.classList.contains("cvp-dragging")) return;
    if (el.closest("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
    const card = el.closest<HTMLElement>("[data-card]");
    const row = card ? rowOf(card.dataset.card!) : undefined;
    const onCard = !!row && el === card;
    const ctrl = e.ctrlKey || e.metaKey;
    const run = (f: () => void) => {
      e.preventDefault();
      f();
    };
    if (ctrl) {
      if (e.key === "z" && undoRef.current) run(undoRef.current);
      if (e.key === "a" && row && can.bulk) run(() => setSelected(new Set(displayed)));
      return;
    }
    if (e.altKey) return;
    if (onCard) {
      if (e.key.startsWith("Arrow")) return run(() => focusNext(card, e.key));
      if (e.key === "Enter") return run(() => act("preview", row));
      if (e.key === "e" && can.edit) return run(() => act("quickEdit", row));
      if (e.key === "x" && can.bulk) return run(() => toggleSelect(row.id));
      if (e.key === "m") return run(() => card.querySelector<HTMLElement>("[aria-haspopup=menu]")?.click());
      if (e.key === "Delete" && can.delete) return run(() => remove(selectedIds.length > 1 && selected.has(row.id) ? selectedIds : [row.id]));
    }
    if (e.key === "/") run(() => searchRef.current?.focus());
    else if (e.key === "n" && can.create) run(() => void create());
    else if (e.key === "r") run(records.refresh);
    else if (e.key === "?") run(() => setAsk({ kind: "help" }));
    else if (e.key === "Escape" && (panel || selectedIds.length > 0)) run(() => (panel ? setPanel(null) : setSelected(new Set())));
  };

  const focusNext = (card: HTMLElement, arrow: string) => {
    const lists = Array.from(rootRef.current!.querySelectorAll<HTMLElement>("[data-lane]")).filter((l) => l.querySelector("[data-card]"));
    const at = lists.findIndex((l) => l.contains(card));
    const cards = (l?: HTMLElement) => Array.from(l?.querySelectorAll<HTMLElement>("[data-card]") ?? []);
    const i = cards(lists[at]).indexOf(card);
    const step = arrow === "ArrowDown" || arrow === "ArrowRight" ? 1 : -1;
    const sideways = arrow === "ArrowLeft" || arrow === "ArrowRight";
    const next = sideways && drawn === "board"
      ? cards(lists[at + step])[Math.min(i, cards(lists[at + step]).length - 1)]
      : cards(lists[at])[i + step] ?? (drawn === "timeline" ? cards(lists[at + step])[step > 0 ? 0 : cards(lists[at + step]).length - 1] : undefined);
    next?.focus();
  };

  // ---- Scroll position -----------------------------------------------------------------------

  const scrollKey = `${key}:${drawn}`;
  const scrolls = React.useRef<Record<string, [number, number]>>({});
  const scrollTimer = React.useRef(0);
  const onScroll = (e: React.UIEvent) => {
    const el = e.target as HTMLElement;
    if (!el.dataset?.scroll) return;
    scrolls.current[el.dataset.scroll] = [el.scrollLeft, el.scrollTop];
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => store(scrollKey, scrolls.current, () => sessionStorage), 250);
  };
  const ready = rows.length > 0 && baseLanes?.column === groupColumn;
  React.useLayoutEffect(() => {
    if (!ready) return;
    scrolls.current = load(scrollKey, {}, () => sessionStorage);
    rootRef.current?.querySelectorAll<HTMLElement>("[data-scroll]").forEach((el) => {
      const at = scrolls.current[el.dataset.scroll!];
      if (at) el.scrollTo(at[0], at[1]);
    });
  }, [ready, scrollKey]);

  // ---- Drawing -------------------------------------------------------------------------------

  const filtering = condition.items.length > 0;
  const recordText = allLoaded ? t("Records", rows.length) : t("LoadedOf", rows.length, remote?.all.count ?? (reported > 0 ? reported : "?"));

  const body = () => {
    if (datasetError && !(serverFilter && filtering)) {
      return (
        <Message icon="warning" title={t("LoadFailed")} body={String((dataset as any).errorMessage ?? "")}>
          <Button appearance="primary" onClick={records.refresh}>{t("Retry")}</Button>
        </Message>
      );
    }
    if (baseLanes?.error && drawn === "board") {
      return (
        <Message icon="warning" title={t("LoadFailed")} body={baseLanes.error}>
          <Button appearance="primary" onClick={loadLanes}>{t("Retry")}</Button>
        </Message>
      );
    }
    if (baseLanes?.column !== groupColumn || (loading && allRows.length === 0)) return <BoardSkeleton label={t("Loading")} />;
    if (rows.length === 0) {
      return filtering ? (
        <Message icon="search" title={t("NoMatch")} body={t("NoMatchHint")}>
          <Button appearance="primary" onClick={() => setFilter(NO_FILTER)}>{t("ClearAll")}</Button>
        </Message>
      ) : (
        <Message icon="cards" title={t("NoRecords", meta.pluralLabel)} body={t("NoRecordsHint")}>
          {can.create && <Button appearance="primary" icon={undefined} onClick={() => void create()}>{t("New", meta.label)}</Button>}
        </Message>
      );
    }
    switch (drawn) {
      case "cards":
        return <CardsLayout rows={rows} selection={selection} compact={narrow} />;
      case "timeline":
        return <TimelineLayout rows={rows} selection={selection} compact={narrow} />;
      case "list":
        return (
          <ListLayout
            rows={rows}
            columns={listColumns}
            selection={selection}
            sort={sort}
            onSort={(c) => setSort({ column: c, desc: sort?.column === c && !sort.desc })}
            onSelectAll={() => setSelected(displayed.every((id) => selected.has(id)) ? new Set() : new Set(displayed))}
          />
        );
      default:
        return (
          <BoardLayout
            columns={columns}
            selection={selection}
            actions={columnActions}
            sortFields={sortFields.map((a) => a.name)}
            ordered={ordered}
            onDrop={drop}
          />
        );
    }
  };

  const notices = [
    ...warnings,
    ...(records.extraError ? [t("ExtraFailed", records.extraError)] : []),
    ...(groupColumn === "stageid" ? [t("StagesReadOnly")] : []),
  ];

  return (
    <UiContext.Provider value={ui}>
      <div
        ref={rootRef}
        className={`cvp-root${narrow ? " is-narrow" : ""}`}
        onKeyDown={onKeyDown}
        onScrollCapture={onScroll}
        onFocusCapture={(e) => {
          const id = (e.target as HTMLElement).closest<HTMLElement>("[data-card]")?.dataset.card;
          if (id) setFocusId(id);
        }}
      >
        <Header
          viewName={currentView?.name ?? (dataset as any).getTitle?.() ?? ""}
          viewId={viewId}
          views={views}
          canSwitch={dataverse.canSwitchView()}
          onView={(v) => void dataverse.switchView(meta.name, v).catch((e) => toast("error", errorText(e)))}
          onNew={() => void create()}
          onQuickNew={meta.quickCreate && can.create ? () => void dataverse.openForm(meta.name, undefined, { useQuickCreateForm: true }).then((r) => (r?.savedEntityReference?.length && records.refresh(), null)).catch((e) => toast("error", errorText(e))) : undefined}
          onRefresh={records.refresh}
          onHelp={() => setAsk({ kind: "help" })}
          loading={loading}
          layout={drawn}
          layouts={narrow ? layouts.filter((l) => l === "cards" || l === "timeline") : layouts}
          onLayout={(l) => patchPrefs({ layout: l })}
          groupFields={groupFields}
          multiFields={multiFields}
          onGroup={(c) => patchPrefs({ groupColumn: c })}
          onFullScreen={() => {
            fullScreen.current = !fullScreen.current;
            context.mode.setFullScreen(fullScreen.current);
          }}
          settingsButton={
            <ViewSettings
              density={density}
              onDensity={(d) => patchPrefs({ density: d })}
              sort={sort}
              sortFields={sortFields}
              onSort={setSort}
              showKpis={prefs.showKpis ?? true}
              onShowKpis={(v) => patchPrefs({ showKpis: v })}
              hideEmpty={!!prefs.hideEmpty}
              onHideEmpty={(v) => patchPrefs({ hideEmpty: v })}
              lanes={lanes}
              hidden={hidden}
              onToggleLane={columnActions.hide}
              onShift={shift}
              onReset={() => setPrefs(() => ({}))}
            />
          }
        />
        <Toolbar
          filter={filter}
          onFilter={setFilter}
          quick={quick}
          fields={filterFields}
          presets={presets}
          onPresets={(p) => setPresets(() => p)}
          pickLookup={pickLookup}
          recordText={recordText}
          recordHint={t(allLoaded || remote ? "ExactHint" : "LoadedHint")}
          searchRef={searchRef}
        />
        {notices.map((n) => <div key={n} className="cvp-notice" role="status">{n}</div>)}
        {tiles.length > 0 && <KpiStrip tiles={tiles} />}
        <div className="cvp-main">
          <div className="cvp-content">{body()}</div>
          {panel && panelRow && (
            <Panel
              row={panelRow}
              mode={panel.mode}
              columns={Array.from(new Set([...view, ...needed])).filter((c) => !c.endsWith("_base") && !["statecode", "modifiedon"].includes(c) || view.includes(c))}
              setMode={(mode) => setPanel((p) => p && { ...p, mode })}
              onClose={() => {
                const { id } = panel;
                setPanel(null);
                rootRef.current?.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus();
              }}
              onSave={(row, patches) => change([row.id], () => patches, t("Saved"))}
              pickLookup={pickLookup}
              loadNotes={(id) => dataverse.notes(id)}
              addNote={(row, text) => dataverse.addNote(meta, row.id, text)}
            />
          )}
          <Toasts toasts={toasts} dismiss={dismiss} />
        </div>
        {(selectedIds.length > 0 || progress) && (
          <BulkBar
            count={selectedIds.length}
            lanes={lanes.filter((l) => l.value !== null || groupAttr?.kind === "choice")}
            priorities={(settings.priorityColumn && meta.attrs[settings.priorityColumn].canUpdate && meta.attrs[settings.priorityColumn].options) || []}
            canDue={can.edit && !!settings.dueColumn && meta.attrs[settings.dueColumn].canUpdate}
            progress={progress}
            onMove={(l) => void change(selectedIds, () => lanePatches(groupColumn, l, meta), t("MovedTo", l.label))}
            onPriority={(o) => void change(selectedIds, () => [{ column: settings.priorityColumn!, value: o.value, text: o.label }], t("Saved"))}
            onAssign={() => void assign(selectedIds)}
            onDue={() => setDue(selectedIds)}
            onDelete={() => remove(selectedIds)}
            onAll={() => setSelected(new Set(displayed))}
            onClear={() => setSelected(new Set())}
          />
        )}
        <footer className="cvp-footer">
          {loading ? <Spinner size="extra-tiny" label={t("Loading")} /> : !allLoaded && <Button size="small" onClick={loadMore}>{t("LoadMore")}</Button>}
          <Credit t={t} />
        </footer>
        {ask && <AskDialog key={ask.kind} ask={ask} onClose={() => setAsk(null)} />}
      </div>
    </UiContext.Provider>
  );
};
