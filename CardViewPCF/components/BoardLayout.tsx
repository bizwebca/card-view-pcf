import * as React from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  Button,
  Menu,
  MenuDivider,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Portal,
} from "@fluentui/react-components";
import type { Lane, Row, SortBy } from "../services/types";
import { canMove } from "../services/values";
import { Card, laneOf } from "./Card";
import { Icon, type IconName } from "./icons";
import { useUi } from "./ui";

const CHUNK = 40;

/** Draws a long list in steps while the user scrolls, so a big column does not slow the page down. */
export function useWindow(length: number): [number, (el: HTMLElement | null) => void] {
  const [count, setCount] = React.useState(CHUNK);
  const observer = React.useRef<IntersectionObserver | null>(null);
  const sentinel = React.useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new IntersectionObserver(
      (e) => e.some((x) => x.isIntersecting) && setCount((c) => c + CHUNK),
      { rootMargin: "400px" },
    );
    observer.current.observe(el);
  }, [count]);
  return [Math.min(count, length), sentinel];
}

export interface Selection {
  ids: Set<string>;
  saving: Set<string>;
  focusId?: string;
}

const DraggableCard: React.FC<{ row: Row; selection: Selection; ordered: boolean }> = ({ row, selection, ordered }) => {
  const { can } = useUi();
  const disabled = !can.move || selection.saving.has(row.id);
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: row.id, disabled });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: `before:${row.id}`, disabled: !ordered || isDragging });
  const drag = React.useMemo(
    () => ({
      ref: (el: HTMLElement | null) => {
        setNodeRef(el);
        dropRef(el);
      },
      listeners: disabled ? undefined : listeners,
      attributes: disabled ? undefined : { "aria-describedby": attributes["aria-describedby"] },
    }),
    [setNodeRef, dropRef, listeners, disabled, attributes["aria-describedby"]],
  );
  return (
    <Card
      row={row}
      selected={selection.ids.has(row.id)}
      selecting={selection.ids.size > 0}
      saving={selection.saving.has(row.id)}
      tabbable={selection.focusId === row.id}
      drag={drag}
      className={isDragging ? "is-dragging" : isOver ? "is-before" : undefined}
    />
  );
};

export interface ColumnActions {
  create: (lane: Lane) => void;
  collapse: (key: string) => void;
  hide: (key: string) => void;
  shift: (key: string, by: number) => void;
  sort: (key: string, sort: SortBy | null) => void;
  selectAll: (rows: Row[]) => void;
}

export interface ColumnData {
  lane: Lane;
  rows: Row[];
  /** Records in the whole view, or undefined when only the loaded ones are known. */
  total?: number;
  sum?: string;
  collapsed: boolean;
  sort?: SortBy;
}

const Column: React.FC<{
  data: ColumnData;
  selection: Selection;
  actions: ColumnActions;
  sortFields: string[];
  ordered: boolean;
  dragFrom?: Lane[];
}> = ({ data, selection, actions, sortFields, ordered, dragFrom }) => {
  const ui = useUi();
  const { t } = ui;
  const { lane, rows, collapsed } = data;
  const blocked = !!dragFrom && !dragFrom.every((from) => canMove(from, lane, ui.meta));
  const { setNodeRef, isOver } = useDroppable({ id: `lane:${lane.key}`, disabled: blocked });
  const [shown, sentinel] = useWindow(rows.length);
  const count = data.total ?? rows.length;
  const canCreate = ui.can.create && lane.value !== null && ui.meta.attrs[ui.groupColumn]?.canCreate && ui.can.move;
  const style = { "--cvp-lane": lane.color } as React.CSSProperties;
  const countTitle = count > rows.length ? t("LoadedOf", rows.length, count) : t("Records", count);

  if (collapsed) {
    return (
      <section ref={setNodeRef} className={`cvp-col is-collapsed${isOver ? " is-over" : ""}${blocked ? " is-blocked" : ""}`} style={style}>
        <button type="button" className="cvp-col__stub" aria-expanded={false} aria-label={`${t("ExpandColumn", lane.label)}, ${countTitle}`} onClick={() => actions.collapse(lane.key)}>
          <Icon name="chevronRight" />
          <span className="cvp-pill">{count}</span>
          <span className="cvp-col__stubname">{lane.label}</span>
        </button>
      </section>
    );
  }

  return (
    <section
      ref={setNodeRef}
      className={`cvp-col${isOver ? " is-over" : ""}${blocked ? " is-blocked" : ""}`}
      style={style}
      aria-label={`${lane.label}, ${countTitle}`}
      data-lane={lane.key}
    >
      <header className="cvp-col__head">
        <span className="cvp-col__icon"><Icon name={laneIcon(lane)} size={14} /></span>
        <div className="cvp-col__name">
          <h3 title={lane.label}>{lane.label}</h3>
          {data.sum && <span className="cvp-col__sum">{data.sum}</span>}
        </div>
        <span className="cvp-pill" title={countTitle}>{count}</span>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" appearance="transparent" icon={<Icon name="more" />} aria-label={t("ColumnActions", lane.label)} />
          </MenuTrigger>
          <MenuPopover className="cvp-menu">
            <MenuList>
              {canCreate && <MenuItem icon={<Icon name="plus" />} onClick={() => actions.create(lane)}>{t("NewHere")}</MenuItem>}
              {ui.can.bulk && rows.length > 0 && (
                <MenuItem icon={<Icon name="check" />} onClick={() => actions.selectAll(rows)}>{t("SelectColumn")}</MenuItem>
              )}
              <Menu>
                <MenuTrigger disableButtonEnhancement><MenuItem icon={<Icon name="list" />}>{t("SortColumn")}</MenuItem></MenuTrigger>
                <MenuPopover className="cvp-menu">
                  <MenuList>
                    <MenuItem onClick={() => actions.sort(lane.key, null)}>{t("SortAsBoard")}{!data.sort && " ✓"}</MenuItem>
                    {sortFields.flatMap((c) =>
                      [false, true].map((desc) => (
                        <MenuItem key={`${c}${desc}`} onClick={() => actions.sort(lane.key, { column: c, desc })}>
                          {ui.meta.attrs[c].label}, {t(desc ? "Descending" : "Ascending")}
                          {data.sort?.column === c && data.sort.desc === desc && " ✓"}
                        </MenuItem>
                      )),
                    )}
                  </MenuList>
                </MenuPopover>
              </Menu>
              <MenuDivider />
              <MenuItem icon={<Icon name="chevronLeft" />} onClick={() => actions.shift(lane.key, -1)}>{t("MoveLeft")}</MenuItem>
              <MenuItem icon={<Icon name="chevronRight" />} onClick={() => actions.shift(lane.key, 1)}>{t("MoveRight")}</MenuItem>
              <MenuItem icon={<Icon name="chevronDown" />} onClick={() => actions.collapse(lane.key)}>{t("Collapse")}</MenuItem>
              <MenuItem icon={<Icon name="eye" />} onClick={() => actions.hide(lane.key)}>{t("HideColumn")}</MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
      </header>
      <div className="cvp-col__body" data-scroll={lane.key}>
        {rows.slice(0, shown).map((r) => <DraggableCard key={r.id} row={r} selection={selection} ordered={ordered} />)}
        {shown < rows.length && <div ref={sentinel} className="cvp-sentinel" />}
        {rows.length === 0 && <p className="cvp-col__empty">{t(count > 0 ? "NoneLoaded" : "EmptyColumn")}</p>}
        {canCreate && (
          <button type="button" className="cvp-col__add" onClick={() => actions.create(lane)}>
            <Icon name="plus" size={14} /> {t("NewHere")}
          </button>
        )}
      </div>
    </section>
  );
};

/** Closed statuses get a check mark, so state does not depend on color alone. */
const laneIcon = (l: Lane): IconName => (l.value === null ? "info" : l.state !== undefined && l.state !== 0 ? "check" : "dot");

const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  const hits = within.length > 0 ? within : rectIntersection(args);
  // With manual order on, a card under the pointer says more than the column around it.
  const card = hits.find((h) => String(h.id).startsWith("before:") && h.id !== `before:${args.active.id}`);
  return card ? [card] : hits.filter((h) => String(h.id).startsWith("lane:"));
};

/** Arrow keys during a keyboard drag: left and right jump between columns, up and down move inside one. */
const keyboardStep: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  const { x, y } = currentCoordinates;
  if (event.code === "ArrowUp") return { x, y: y - 60 };
  if (event.code === "ArrowDown") return { x, y: y + 60 };
  if (event.code !== "ArrowLeft" && event.code !== "ArrowRight") return undefined;
  const lanes = context.droppableContainers
    .getEnabled()
    .filter((c) => String(c.id).startsWith("lane:"))
    .map((c) => context.droppableRects.get(c.id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => a.left - b.left);
  const next = event.code === "ArrowRight" ? lanes.find((r) => r.left > x + 20) : lanes.reverse().find((r) => r.left < x - 20);
  if (!next) return undefined;
  event.preventDefault();
  return { x: next.left + 8, y: Math.min(Math.max(y, next.top + 60), next.bottom - 20) };
};

export interface BoardLayoutProps {
  columns: ColumnData[];
  selection: Selection;
  actions: ColumnActions;
  sortFields: string[];
  /** Cards can be put in order by hand. */
  ordered: boolean;
  onDrop: (ids: string[], lane: Lane, beforeId?: string) => void;
}

export const BoardLayout: React.FC<BoardLayoutProps> = ({ columns, selection, actions, sortFields, ordered, onDrop }) => {
  const ui = useUi();
  const { t } = ui;
  const [active, setActive] = React.useState<Row | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardStep,
      // Enter opens a card, so only Space starts a drag.
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );
  const rowById = React.useMemo(() => new Map(columns.flatMap((c) => c.rows.map((r) => [r.id, r] as const))), [columns]);
  const dragged = !active ? [] : selection.ids.has(active.id) ? Array.from(selection.ids).filter((id) => rowById.has(id)) : [active.id];
  const from = active ? dragged.map((id) => laneOf(rowById.get(id)!, ui)).filter((l): l is Lane => !!l) : undefined;

  const target = (overId: string | undefined): { lane: Lane; before?: string } | undefined => {
    if (!overId) return undefined;
    const [kind, id] = [overId.slice(0, overId.indexOf(":")), overId.slice(overId.indexOf(":") + 1)];
    const column = columns.find((c) => (kind === "lane" ? c.lane.key === id : c.rows.some((r) => r.id === id)));
    return column && { lane: column.lane, before: kind === "before" ? id : undefined };
  };
  const end = () => {
    setActive(null);
    document.body.classList.remove("cvp-dragging");
  };
  React.useEffect(() => () => document.body.classList.remove("cvp-dragging"), []);
  const name = (id: unknown) => rowById.get(String(id))?.title ?? "";

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      autoScroll={{ canScroll: (el: Element) => el.classList.contains("cvp-board") || el.classList.contains("cvp-col__body") }}
      accessibility={{
        screenReaderInstructions: { draggable: t("DragHelp") },
        announcements: {
          onDragStart: ({ active: a }: DragStartEvent) => t("DragStart", name(a.id)),
          onDragOver: ({ over }: DragOverEvent) => (over ? t("DragOver", target(String(over.id))?.lane.label ?? "") : undefined),
          onDragEnd: ({ active: a, over }: DragEndEvent) =>
            over ? t("DragEnd", name(a.id), target(String(over.id))?.lane.label ?? "") : t("DragCancel"),
          onDragCancel: () => t("DragCancel"),
        },
      }}
      onDragStart={(e: DragStartEvent) => {
        setActive(rowById.get(String(e.active.id)) ?? null);
        document.body.classList.add("cvp-dragging");
      }}
      onDragCancel={end}
      onDragEnd={(e: DragEndEvent) => {
        const to = target(e.over ? String(e.over.id) : undefined);
        if (to && from?.every((f) => canMove(f, to.lane, ui.meta))) onDrop(dragged, to.lane, to.before);
        end();
      }}
    >
      <div className="cvp-board" data-scroll="board">
        {columns.map((c) => (
          <Column
            key={c.lane.key}
            data={c}
            selection={selection}
            actions={actions}
            sortFields={sortFields}
            ordered={ordered && !c.sort}
            dragFrom={from}
          />
        ))}
      </div>
      {/* The host clips and transforms its own containers, so the dragged card is drawn on the page body. */}
      <Portal>
        <DragOverlay dropAnimation={null} zIndex={1000001}>
          {active && (
            <div className="cvp-overlay">
              <Card row={active} selected={false} selecting={false} saving={false} tabbable={false} overlay />
              {dragged.length > 1 && <span className="cvp-overlay__count">{dragged.length}</span>}
            </div>
          )}
        </DragOverlay>
      </Portal>
    </DndContext>
  );
};
