import * as React from "react";
import type { Cell, Patch, Row, TableMeta } from "../services/types";
import type { Dataverse } from "../services/dataverse";
import { cleanId, EMPTY, normalize, patchCell } from "../services/values";

type DataSet = ComponentFramework.PropertyTypes.DataSet;
type Cells = Record<string, Cell>;

/** A value read from the server after the view was loaded. `was` is what the view said at that time. */
interface Newer {
  was: string | undefined;
  cell: Cell;
}

export class ConflictError extends Error {}

export interface Records {
  rows: Row[];
  /** Records with a save in progress. */
  saving: Set<string>;
  save: (row: Row, patches: Patch[], check?: boolean) => Promise<void>;
  /** Forget everything read outside the view and ask the host for fresh data. */
  refresh: () => void;
  /** Read one record again, for example after its form was open. Rejects if it no longer exists. */
  reread: (id: string) => Promise<void>;
  /** Hides a record that no longer exists until the view catches up. */
  forget: (id: string) => void;
  /** Goes up after each save, so totals know when to refresh. */
  version: number;
  /** Set when fields that are not in the view could not be read. */
  extraError?: string;
}

/** The view's records, plus the two things a dataset does not give: fields that are not in the view,
 *  and values this control just saved. The host does not re-read a record after we update it. */
export function useRecords(dataset: DataSet, meta: TableMeta, needed: string[], dataverse: Dataverse): Records {
  const [newer, setNewer] = React.useState<Record<string, Record<string, Newer>>>({});
  const [pending, setPending] = React.useState<Record<string, Cells>>({});
  const [removed, setRemoved] = React.useState<Set<string>>(new Set());
  const [version, setVersion] = React.useState(0);
  const [epoch, setEpoch] = React.useState(0);
  const [extraError, setExtraError] = React.useState<string>();

  const viewColumns = React.useMemo(
    () => new Set((dataset.columns ?? []).map((c) => c.name)),
    [(dataset.columns ?? []).map((c) => c.name).join()],
  );
  const extra = needed.filter((c) => meta.attrs[c] && !viewColumns.has(c)).sort();
  const extraKey = extra.join();

  const latest = React.useRef({ dataset, viewColumns, newer });
  latest.current = { dataset, viewColumns, newer };

  const hostCell = (id: string, column: string): Cell | undefined => {
    const { dataset: ds, viewColumns: cols } = latest.current;
    if (!cols.has(column) || !ds.records[id]) return undefined;
    return { raw: ds.records[id].getValue(column) ?? null, text: ds.records[id].getFormattedValue(column) ?? "" };
  };

  // Read the fields the view does not have, for records that do not have them yet.
  const ids = dataset.sortedRecordIds ?? [];
  const idKey = ids.join();
  React.useEffect(() => {
    const missing = extra.length > 0 ? ids.filter((id) => extra.some((c) => !latest.current.newer[id]?.[c])) : [];
    if (missing.length === 0) return;
    let live = true;
    dataverse
      .read(meta, missing, extra)
      .then((read) => {
        if (!live) return null;
        setExtraError(undefined);
        setNewer((n) => {
          const next = { ...n };
          missing.forEach((id) => {
            const cells = read[cleanId(id)];
            next[id] = { ...next[id] };
            extra.forEach((c) => (next[id][c] = { was: undefined, cell: cells?.[c] ?? EMPTY }));
          });
          return next;
        });
        return null;
      })
      .catch((e) => {
        if (live) setExtraError(String(e?.message ?? e));
      });
    return () => {
      live = false;
    };
  }, [idKey, extraKey, epoch, meta]);

  // Once the host delivers something newer than what we read, the host is right again.
  React.useEffect(() => {
    setNewer((n) => {
      let changed = false;
      const next: typeof n = {};
      Object.entries(n).forEach(([id, columns]) => {
        const kept = Object.entries(columns).filter(([column, v]) => {
          if (v.was === undefined) return true;
          const host = hostCell(id, column);
          return !host || normalize(host.raw, meta.attrs[column]) === v.was;
        });
        if (kept.length !== Object.keys(columns).length) changed = true;
        next[id] = kept.length === Object.keys(columns).length ? columns : Object.fromEntries(kept);
      });
      return changed ? next : n;
    });
  }, [dataset, meta]);

  // Unchanged records keep the same Row object, so saving one card does not redraw the others.
  const cache = React.useRef(new Map<string, { from: unknown[]; row: Row }>());
  const rows = React.useMemo(
    () =>
      ids
        .filter((id) => dataset.records[id] && !removed.has(id))
        .map((id): Row => {
          const from = [dataset.records[id], pending[id], newer[id], viewColumns, meta];
          const hit = cache.current.get(id);
          if (hit?.from.every((x, i) => x === from[i])) return hit.row;
          const memo: Cells = {};
          const get = (column: string): Cell =>
            (memo[column] ??= pending[id]?.[column] ?? newer[id]?.[column]?.cell ?? hostCell(id, column) ?? EMPTY);
          const row = { id, title: get(meta.nameColumn).text, get };
          cache.current.set(id, { from, row });
          return row;
        }),
    [dataset, idKey, viewColumns, newer, pending, removed, meta],
  );

  const store = (id: string, cells: Cells) =>
    setNewer((n) => {
      const columns = { ...n[id] };
      Object.entries(cells).forEach(([column, cell]) => {
        const host = hostCell(id, column);
        columns[column] = { was: host && normalize(host.raw, meta.attrs[column]), cell };
      });
      return { ...n, [id]: columns };
    });

  const allColumns = (more: string[] = []) => Array.from(new Set([...more, ...needed, ...latest.current.viewColumns]));

  const save = async (row: Row, patches: Patch[], check = true): Promise<void> => {
    const { id } = row;
    const columns = patches.map((p) => p.column);
    const optimistic = Object.fromEntries(patches.map((p) => [p.column, patchCell(p)]));
    setPending((p) => ({ ...p, [id]: { ...p[id], ...optimistic } }));
    try {
      if (check) {
        // context.webAPI cannot send If-Match, so compare first. A change inside the short gap
        // before the update still goes through as last write wins.
        const server = await dataverse.readOne(meta, id, columns);
        const stale = columns.some(
          (c) => normalize(server[c]?.raw, meta.attrs[c]) !== normalize(row.get(c).raw, meta.attrs[c]),
        );
        if (stale) {
          store(id, server);
          throw new ConflictError();
        }
      }
      await dataverse.update(meta, id, patches);
      // Rules and plug-ins can change other fields too, so show what Dataverse actually stored.
      const stored = await dataverse.readOne(meta, id, allColumns(columns)).catch(() => optimistic);
      store(id, stored);
      setVersion((v) => v + 1);
    } finally {
      setPending((p) => {
        const mine = { ...p[id] };
        columns.forEach((c) => {
          if (mine[c] === optimistic[c]) delete mine[c];
        });
        const { [id]: _done, ...rest } = p;
        return Object.keys(mine).length > 0 ? { ...rest, [id]: mine } : rest;
      });
    }
  };

  const refresh = () => {
    setNewer({});
    setRemoved(new Set());
    setEpoch((e) => e + 1);
    setVersion((v) => v + 1);
    latest.current.dataset.refresh();
  };

  return {
    rows,
    saving: React.useMemo(() => new Set(Object.keys(pending)), [pending]),
    save,
    refresh,
    reread: async (id) => {
      store(id, await dataverse.readOne(meta, id, allColumns()));
      setVersion((v) => v + 1);
    },
    forget: (id) => {
      setRemoved((r) => new Set(r).add(id));
      setVersion((v) => v + 1);
    },
    version,
    extraError,
  };
}
