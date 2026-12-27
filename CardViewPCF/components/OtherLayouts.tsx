import * as React from "react";
import { Button, Checkbox, Menu, MenuPopover, MenuTrigger } from "@fluentui/react-components";
import type { Row, SortBy } from "../services/types";
import { useWindow, type Selection } from "./BoardLayout";
import { Card, CardMenuItems, DueBadge, LaneBadge, laneOf, PriorityBadge, Value } from "./Card";
import { Icon } from "./icons";
import { useUi } from "./ui";

const PlainCard: React.FC<{ row: Row; selection: Selection; compact?: boolean }> = ({ row, selection, compact }) => (
  <Card
    row={row}
    selected={selection.ids.has(row.id)}
    selecting={selection.ids.size > 0}
    saving={selection.saving.has(row.id)}
    tabbable={selection.focusId === row.id}
    compact={compact}
    showLane
  />
);

export const CardsLayout: React.FC<{ rows: Row[]; selection: Selection; compact: boolean }> = ({ rows, selection, compact }) => {
  const [shown, sentinel] = useWindow(rows.length);
  return (
    <div className="cvp-grid" data-lane="all" data-scroll="cards">
      {rows.slice(0, shown).map((r) => <PlainCard key={r.id} row={r} selection={selection} compact={compact} />)}
      {shown < rows.length && <div ref={sentinel} className="cvp-sentinel" />}
    </div>
  );
};

/** Records on a time line by due date, most urgent first. */
export const TimelineLayout: React.FC<{ rows: Row[]; selection: Selection; compact: boolean }> = ({ rows, selection, compact }) => {
  const { t, flags, now } = useUi();
  const toWeekEnd = 6 - now.getDay();
  const buckets = [
    { key: "Overdue", test: (d: number) => d < 0 },
    { key: "Today", test: (d: number) => d === 0 },
    { key: "ThisWeek", test: (d: number) => d <= toWeekEnd },
    { key: "NextWeek", test: (d: number) => d <= toWeekEnd + 7 },
    { key: "Later", test: () => true },
  ].map((b) => ({ ...b, rows: [] as Row[] }));
  const undated: Row[] = [];
  const due = new Map(rows.map((r) => [r.id, flags(r).dueIn]));
  [...rows]
    .sort((a, b) => (due.get(a.id) ?? 0) - (due.get(b.id) ?? 0))
    .forEach((r) => {
      const d = due.get(r.id);
      if (d == null) undated.push(r);
      else buckets.find((b) => b.test(d))!.rows.push(r);
    });
  return (
    <div className="cvp-timeline" data-scroll="timeline">
      {[...buckets, { key: "NoDue", rows: undated }]
        .filter((b) => b.rows.length > 0)
        .map((b) => (
          <section key={b.key} className={`cvp-bucket cvp-bucket--${b.key.toLowerCase()}`} aria-label={t(`When_${b.key}`)}>
            <h3>{t(`When_${b.key}`)} <span className="cvp-pill">{b.rows.length}</span></h3>
            <div className="cvp-bucket__cards" data-lane={b.key}>
              {b.rows.map((r) => <PlainCard key={r.id} row={r} selection={selection} compact={compact} />)}
            </div>
          </section>
        ))}
    </div>
  );
};

export interface ListLayoutProps {
  rows: Row[];
  columns: string[];
  selection: Selection;
  sort?: SortBy;
  onSort: (column: string) => void;
  onSelectAll: () => void;
}

export const ListLayout: React.FC<ListLayoutProps> = ({ rows, columns, selection, sort, onSort, onSelectAll }) => {
  const ui = useUi();
  const { t, meta, settings: s } = ui;
  const [shown, sentinel] = useWindow(rows.length);
  const all = rows.length > 0 && rows.every((r) => selection.ids.has(r.id));
  return (
    <div className="cvp-list" data-scroll="list">
      <table>
        <thead>
          <tr>
            {ui.can.bulk && (
              <th className="cvp-list__check">
                <Checkbox aria-label={t("SelectAll")} checked={all ? true : selection.ids.size > 0 ? "mixed" : false} onChange={onSelectAll} />
              </th>
            )}
            {columns.map((c) => (
              <th key={c} aria-sort={sort?.column === c ? (sort.desc ? "descending" : "ascending") : "none"}>
                <button type="button" onClick={() => onSort(c)}>
                  {meta.attrs[c].label}
                  {sort?.column === c && <Icon name={sort.desc ? "down" : "up"} size={12} />}
                </button>
              </th>
            ))}
            <th><span className="cvp-hidden">{t("Actions")}</span></th>
          </tr>
        </thead>
        <tbody data-lane="all">
          {rows.slice(0, shown).map((r) => {
            const lane = laneOf(r, ui);
            const selected = selection.ids.has(r.id);
            return (
              <tr
                key={r.id}
                data-card={r.id}
                tabIndex={selection.focusId === r.id ? 0 : -1}
                aria-selected={selected}
                className={`${selected ? "is-selected" : ""}${selection.saving.has(r.id) ? " is-saving" : ""}`}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("button, input, label, [role^=menu]")) return;
                  if (ui.can.bulk && (e.ctrlKey || e.metaKey || e.shiftKey)) ui.toggleSelect(r.id, e.shiftKey);
                  else ui.act("preview", r);
                }}
                onDoubleClick={() => ui.act("open", r)}
              >
                {ui.can.bulk && (
                  <td className="cvp-list__check">
                    <Checkbox tabIndex={-1} aria-label={t("SelectCard", r.title)} checked={selected} onChange={() => ui.toggleSelect(r.id)} />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c} className={c === s.titleColumn ? "cvp-list__title" : undefined}>
                    {c === ui.groupColumn && lane ? (
                      <LaneBadge lane={lane} />
                    ) : c === s.priorityColumn ? (
                      <PriorityBadge row={r} />
                    ) : c === s.dueColumn ? (
                      <DueBadge row={r} />
                    ) : (
                      <Value row={r} column={c} />
                    )}
                  </td>
                ))}
                <td className="cvp-list__menu">
                  <Menu>
                    <MenuTrigger disableButtonEnhancement>
                      <Button size="small" appearance="subtle" tabIndex={-1} icon={<Icon name="more" />} aria-label={t("MoreFor", r.title)} />
                    </MenuTrigger>
                    <MenuPopover className="cvp-menu"><CardMenuItems row={r} /></MenuPopover>
                  </Menu>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {shown < rows.length && <div ref={sentinel} className="cvp-sentinel" />}
    </div>
  );
};
