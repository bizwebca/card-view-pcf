import * as React from "react";
import {
  Avatar,
  Button,
  Checkbox,
  Menu,
  MenuDivider,
  MenuItem,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Spinner,
  Tooltip,
} from "@fluentui/react-components";
import type { CardAction, Lane, Row } from "../services/types";
import { canMove, laneKey, parseLookup } from "../services/values";
import { hexColor } from "../services/colors";
import { Icon, type IconName } from "./icons";
import { useUi, type Ui } from "./ui";

export const ACTION_ICONS: Record<CardAction, IconName> = {
  preview: "eye",
  open: "open",
  quickEdit: "edit",
  assign: "person",
  due: "calendar",
  notes: "note",
  clone: "copy",
  delete: "trash",
};

export function allowed(action: CardAction, ui: Ui): boolean {
  switch (action) {
    case "quickEdit":
      return ui.can.edit;
    case "assign":
      return ui.can.assign;
    case "due":
      return ui.can.edit && !!ui.settings.dueColumn && ui.meta.attrs[ui.settings.dueColumn].canUpdate;
    case "notes":
      return ui.meta.hasNotes;
    case "clone":
      return ui.can.clone;
    case "delete":
      return ui.can.delete;
    default:
      return true;
  }
}

export const laneOf = (row: Row, ui: Ui): Lane | undefined => {
  const key = laneKey(row.get(ui.groupColumn).raw, ui.meta.attrs[ui.groupColumn]);
  return ui.lanes.find((l) => l.key === key);
};

const ALL: CardAction[] = ["preview", "open", "quickEdit", "assign", "due", "notes", "clone", "delete"];

/** The full menu of one record. It is also the way to change status without dragging. */
export const CardMenuItems: React.FC<{ row: Row }> = ({ row }) => {
  const ui = useUi();
  const from = laneOf(row, ui);
  const items = ALL.filter((a) => a !== "delete" && allowed(a, ui));
  return (
    <MenuList>
      {items.map((a) => (
        <MenuItem key={a} icon={<Icon name={ACTION_ICONS[a]} />} onClick={() => ui.act(a, row)}>
          {ui.t(`act_${a}`)}
        </MenuItem>
      ))}
      {ui.can.move && (
        <Menu checkedValues={{ lane: from ? [from.key] : [] }}>
          <MenuTrigger disableButtonEnhancement>
            <MenuItem icon={<Icon name="board" />}>{ui.t("MoveTo", ui.meta.attrs[ui.groupColumn].label)}</MenuItem>
          </MenuTrigger>
          <MenuPopover className="cvp-menu">
            <MenuList>
              {ui.lanes.map((l) => (
                <MenuItemRadio
                  key={l.key}
                  name="lane"
                  value={l.key}
                  disabled={!canMove(from, l, ui.meta)}
                  onClick={() => ui.move(row, l)}
                >
                  {l.label}
                </MenuItemRadio>
              ))}
            </MenuList>
          </MenuPopover>
        </Menu>
      )}
      {ui.can.bulk && (
        <MenuItem icon={<Icon name="check" />} onClick={() => ui.toggleSelect(row.id)}>
          {ui.t("SelectToggle")}
        </MenuItem>
      )}
      {allowed("delete", ui) && <MenuDivider />}
      {allowed("delete", ui) && (
        <MenuItem className="cvp-danger" icon={<Icon name="trash" />} onClick={() => ui.act("delete", row)}>
          {ui.t("act_delete")}
        </MenuItem>
      )}
    </MenuList>
  );
};

export const LaneBadge: React.FC<{ lane: Lane }> = ({ lane }) => (
  <span className="cvp-badge"><span className="cvp-dot" style={{ background: lane.color }} />{lane.label}</span>
);

export const PriorityBadge: React.FC<{ row: Row }> = ({ row }) => {
  const { settings: s, meta, flags } = useUi();
  if (!s.priorityColumn) return null;
  const { raw, text } = row.get(s.priorityColumn);
  if (!text) return null;
  const key = laneKey(raw);
  const color =
    s.priorityColors[key] ?? meta.attrs[s.priorityColumn].options?.find((o) => String(o.value) === key)?.color;
  const high = flags(row).high;
  return (
    <span className={`cvp-badge${high ? " cvp-badge--high" : ""}`} title={meta.attrs[s.priorityColumn].label}>
      {color ? <span className="cvp-dot" style={{ background: color }} /> : <Icon name="flag" size={12} />}
      {text}
    </span>
  );
};

export const DueBadge: React.FC<{ row: Row }> = ({ row }) => {
  const { settings: s, meta, flags, t } = useUi();
  const text = s.dueColumn ? row.get(s.dueColumn).text : "";
  if (!text) return null;
  const { dueIn } = flags(row);
  const [tone, note] =
    dueIn === null
      ? ["", ""]
      : dueIn < 0
        ? ["late", t("OverdueBy", -dueIn)]
        : dueIn === 0
          ? ["soon", t("DueToday")]
          : dueIn <= 3
            ? ["soon", t("DueIn", dueIn)]
            : ["", ""];
  return (
    <span className={`cvp-meta${tone ? ` cvp-meta--${tone}` : ""}`} title={`${meta.attrs[s.dueColumn!].label}: ${text}`}>
      <Icon name={tone === "late" ? "warning" : "calendar"} size={14} />
      <span className="cvp-ellipsis">{note ? `${text}, ${note}` : text}</span>
    </span>
  );
};

/** A field value. Lookups open the related record. */
export const Value: React.FC<{ row: Row; column: string }> = ({ row, column }) => {
  const ui = useUi();
  const { raw, text } = row.get(column);
  const ref = ui.meta.attrs[column]?.kind === "lookup" ? parseLookup(raw) : null;
  if (!ref) return <span className="cvp-ellipsis" title={text}>{text}</span>;
  return (
    <button
      type="button"
      className="cvp-link cvp-ellipsis"
      title={text}
      onClick={(e) => {
        e.stopPropagation();
        ui.openLookup(ref);
      }}
    >
      {text}
    </button>
  );
};

/** Clicks on a card's own controls must not also open the card. */
const fromControl = (e: React.SyntheticEvent): boolean => {
  const control = (e.target as HTMLElement).closest("button, a, input, label, [role=menu], [role=menuitem]");
  return !e.currentTarget.contains(e.target as Node) || (!!control && e.currentTarget.contains(control));
};

export interface CardProps {
  row: Row;
  selected: boolean;
  selecting: boolean;
  saving: boolean;
  tabbable: boolean;
  overlay?: boolean;
  compact?: boolean;
  /** Names the group on the card, for layouts without column headings. */
  showLane?: boolean;
  drag?: { ref: (el: HTMLElement | null) => void; listeners?: Record<string, any>; attributes?: Record<string, any> };
  className?: string;
}

const CardBase: React.FC<CardProps> = ({ row, selected, selecting, saving, tabbable, overlay, compact, showLane, drag, className }) => {
  const ui = useUi();
  const { settings: s, t, meta } = ui;
  const density = compact ? "compact" : ui.density;
  const [open, setOpen] = React.useState<boolean | null>(null);
  const [menu, setMenu] = React.useState(false);
  const flags = ui.flags(row);
  const lane = laneOf(row, ui);
  const laneBadge = showLane && ui.groupColumn !== s.priorityColumn ? lane : undefined;

  const title = row.get(s.titleColumn).text || t("Untitled");
  const details = s.cardColumns.filter((c) => row.get(c).text);
  const expanded = open ?? density === "detailed";
  const owner = s.ownerColumn ? row.get(s.ownerColumn).text : "";
  const metric = s.metricColumn ? row.get(s.metricColumn).text : "";
  const accent =
    (s.accentColumn && hexColor(row.get(s.accentColumn).raw)) ||
    (s.cardColorBy === "group" && lane?.color) ||
    (s.cardColorBy === "priority" && (flags.high ? "#d13438" : undefined)) ||
    (s.cardColorBy === "due" && (flags.overdue ? "#d13438" : flags.dueIn !== null && flags.dueIn <= 3 ? "#d97706" : undefined)) ||
    undefined;

  const label = [
    title,
    lane && `${meta.attrs[ui.groupColumn].label}: ${lane.label}`,
    s.priorityColumn && row.get(s.priorityColumn).text && `${meta.attrs[s.priorityColumn].label}: ${row.get(s.priorityColumn).text}`,
    flags.overdue && t("OverdueBy", -(flags.dueIn ?? 0)),
    owner,
    selected && t("Selected"),
  ].filter(Boolean).join(", ");

  return (
    <div
      ref={drag?.ref}
      {...drag?.listeners}
      {...drag?.attributes}
      role="group"
      aria-roledescription={t("CardRole")}
      aria-label={label}
      aria-busy={saving}
      tabIndex={overlay ? undefined : tabbable ? 0 : -1}
      data-card={overlay ? undefined : row.id}
      className={`cvp-card cvp-card--${density}${selected ? " is-selected" : ""}${selecting ? " is-selecting" : ""}${
        saving ? " is-saving" : ""}${overlay ? " is-overlay" : ""}${accent ? "" : " is-plain"}${className ? ` ${className}` : ""}`}
      style={accent ? ({ "--cvp-stripe": accent } as React.CSSProperties) : undefined}
      onClick={(e) => {
        if (fromControl(e)) return;
        if (ui.can.bulk && (e.ctrlKey || e.metaKey || e.shiftKey || selecting)) ui.toggleSelect(row.id, e.shiftKey);
        else ui.act("preview", row);
      }}
      onDoubleClick={(e) => {
        if (!fromControl(e)) ui.act("open", row);
      }}
      onContextMenu={(e) => {
        if (fromControl(e)) return;
        e.preventDefault();
        setMenu(true);
      }}
    >
      <div className="cvp-card__top">
        {ui.can.bulk && (
          <Checkbox
            className="cvp-card__check"
            checked={selected}
            aria-label={t("SelectCard", title)}
            tabIndex={-1}
            onClick={(e) => e.shiftKey && ui.toggleSelect(row.id, true)}
            onChange={(e) => !(e.nativeEvent as MouseEvent).shiftKey && ui.toggleSelect(row.id)}
          />
        )}
        <span className="cvp-card__title" title={title}>{title}</span>
        {saving && <Spinner size="extra-tiny" aria-label={t("Saving")} />}
        {!overlay && (
          <Menu open={menu} onOpenChange={(_, d) => setMenu(d.open)}>
            <MenuTrigger disableButtonEnhancement>
              <Button
                className="cvp-card__more"
                appearance="subtle"
                size="small"
                tabIndex={-1}
                icon={<Icon name="more" />}
                aria-label={t("MoreFor", title)}
              />
            </MenuTrigger>
            <MenuPopover className="cvp-menu">{menu && <CardMenuItems row={row} />}</MenuPopover>
          </Menu>
        )}
      </div>

      {(s.subtitleColumn || s.idColumn) && (
        <div className="cvp-card__sub">
          {s.idColumn && row.get(s.idColumn).text && <span className="cvp-card__id">{row.get(s.idColumn).text}</span>}
          {s.subtitleColumn && <Value row={row} column={s.subtitleColumn} />}
        </div>
      )}

      {(laneBadge || metric || flags.staleDays !== null || flags.recent || (s.priorityColumn && row.get(s.priorityColumn).text)) && (
        <div className="cvp-card__line">
          {metric && (
            <span className="cvp-meta cvp-meta--money" title={`${meta.attrs[s.metricColumn!].label}: ${metric}`}>
              <Icon name="money" size={14} />
              {metric}
            </span>
          )}
          {laneBadge && <LaneBadge lane={laneBadge} />}
          <PriorityBadge row={row} />
          {flags.staleDays !== null && (
            <span className="cvp-meta" title={t("StaleHint", flags.staleDays)}>
              <Icon name="clock" size={14} />
              {t("Stale", flags.staleDays)}
            </span>
          )}
          {flags.recent && <span className="cvp-meta" title={t("RecentHint")}>{t("Recent")}</span>}
        </div>
      )}

      {expanded && details.length > 0 && (
        <dl className="cvp-card__details">
          {details.map((c) => (
            <React.Fragment key={c}>
              <dt title={meta.attrs[c].label}>{meta.attrs[c].label}</dt>
              <dd><Value row={row} column={c} /></dd>
            </React.Fragment>
          ))}
        </dl>
      )}

      <div className="cvp-card__foot">
        {owner && (
          <span className="cvp-meta" title={`${meta.attrs[s.ownerColumn!].label}: ${owner}`}>
            <Avatar name={owner} size={20} color="colorful" aria-hidden />
            <span className="cvp-ellipsis">{owner}</span>
          </span>
        )}
        <DueBadge row={row} />
        {details.length > 0 && density !== "compact" && (
          <button
            type="button"
            className="cvp-card__toggle"
            tabIndex={-1}
            aria-expanded={expanded}
            aria-label={t(expanded ? "HideDetails" : "ShowDetails")}
            onClick={() => setOpen(!expanded)}
          >
            <span className={expanded ? "cvp-flip" : ""}><Icon name="chevronDown" size={14} /></span>
          </button>
        )}
      </div>

      {!overlay && !selecting && s.quickActions.length > 0 && (
        <div className="cvp-card__quick">
          {s.quickActions.filter((a) => allowed(a, ui)).map((a) => (
            <Tooltip key={a} content={t(`act_${a}`)} relationship="label">
              <Button size="small" appearance="subtle" tabIndex={-1} icon={<Icon name={ACTION_ICONS[a]} />} onClick={() => ui.act(a, row)} />
            </Tooltip>
          ))}
        </div>
      )}
    </div>
  );
};

export const Card = React.memo(CardBase, (a, b) =>
  a.row === b.row && a.selected === b.selected && a.selecting === b.selecting && a.saving === b.saving &&
  a.tabbable === b.tabbable && a.className === b.className && a.drag === b.drag && a.compact === b.compact);
