import * as React from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Link,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  ProgressBar,
  Skeleton,
  SkeletonItem,
} from "@fluentui/react-components";
import type { Kpi, Lane, Option } from "../services/types";
import { Icon, type IconName } from "./icons";
import { useUi, type Toast, type Translate } from "./ui";

export interface KpiTile {
  kpi: Kpi;
  label: string;
  value: string;
  hint: string;
  on: boolean;
  run?: () => void;
}

const KPI_ICONS: Record<Kpi, IconName> = {
  value: "money",
  total: "table",
  overdue: "warning",
  soon: "calendar",
  high: "flag",
  mine: "person",
};

/** Totals across the top. Tiles that match a quick filter switch it on and off. */
export const KpiStrip: React.FC<{ tiles: KpiTile[] }> = ({ tiles }) => (
  <div className="cvp-kpis">
    {tiles.map((k) => {
      const body = (
        <>
          <span className="cvp-kpi__icon"><Icon name={KPI_ICONS[k.kpi]} size={20} /></span>
          <span>
            <strong>{k.value}</strong>
            <span className="cvp-kpi__label">{k.label}</span>
          </span>
        </>
      );
      return k.run ? (
        <button key={k.kpi} type="button" className={`cvp-kpi cvp-kpi--${k.kpi}${k.on ? " is-on" : ""}`} title={k.hint} aria-pressed={k.on} onClick={k.run}>{body}</button>
      ) : (
        <div key={k.kpi} className={`cvp-kpi cvp-kpi--${k.kpi}`} title={k.hint}>{body}</div>
      );
    })}
  </div>
);

export interface BulkBarProps {
  count: number;
  lanes: Lane[];
  priorities: Option[];
  canDue: boolean;
  onMove: (l: Lane) => void;
  onPriority: (o: Option) => void;
  onAssign: () => void;
  onDue: () => void;
  onDelete: () => void;
  onAll: () => void;
  onClear: () => void;
  progress?: { done: number; of: number };
}

export const BulkBar: React.FC<BulkBarProps> = (p) => {
  const { t, can, meta, groupColumn, settings: s } = useUi();
  const busy = !!p.progress;
  const pick = (name: string, icon: IconName, items: { key: string; label: string; run: () => void }[]) => (
    <Menu>
      <MenuTrigger disableButtonEnhancement>
        <Button size="small" disabled={busy} icon={<Icon name={icon} />}>{name}</Button>
      </MenuTrigger>
      <MenuPopover className="cvp-menu">
        <MenuList>{items.map((x) => <MenuItem key={x.key} onClick={x.run}>{x.label}</MenuItem>)}</MenuList>
      </MenuPopover>
    </Menu>
  );
  return (
    <div className="cvp-bulk" role="toolbar" aria-label={t("BulkActions")}>
      <strong role="status">{p.progress ? t("BulkProgress", p.progress.done, p.progress.of) : t("SelectedCount", p.count)}</strong>
      {p.progress && <ProgressBar className="cvp-bulk__bar" value={p.progress.done} max={p.progress.of} aria-label={t("Saving")} />}
      {can.move && pick(meta.attrs[groupColumn].label, "board", p.lanes.map((l) => ({ key: l.key, label: l.label, run: () => p.onMove(l) })))}
      {can.edit && p.priorities.length > 0 && pick(meta.attrs[s.priorityColumn!].label, "flag", p.priorities.map((o) => ({ key: String(o.value), label: o.label, run: () => p.onPriority(o) })))}
      {can.assign && <Button size="small" disabled={busy} icon={<Icon name="person" />} onClick={p.onAssign}>{t("act_assign")}</Button>}
      {p.canDue && <Button size="small" disabled={busy} icon={<Icon name="calendar" />} onClick={p.onDue}>{t("act_due")}</Button>}
      {can.delete && <Button size="small" disabled={busy} className="cvp-danger" icon={<Icon name="trash" />} onClick={p.onDelete}>{t("act_delete")}</Button>}
      <span className="cvp-grow" />
      <Button size="small" appearance="transparent" disabled={busy} onClick={p.onAll}>{t("SelectAll")}</Button>
      <Button size="small" appearance="transparent" disabled={busy} onClick={p.onClear}>{t("ClearSelection")}</Button>
    </div>
  );
};

export type Ask =
  | { kind: "delete"; names: string[]; run: () => void }
  | { kind: "due"; value: string; withTime: boolean; label: string; run: (value: string) => void }
  | { kind: "failures"; items: { name: string; reason: string }[]; done: number; run: () => void }
  | { kind: "help" };

const SHORTCUTS = ["/", "n", "r", "Arrows", "Enter", "Space", "m", "e", "x", "Ctrl+A", "Delete", "Ctrl+Z", "Esc", "?"];

export const AskDialog: React.FC<{ ask: Ask; onClose: () => void }> = ({ ask, onClose }) => {
  const { t } = useUi();
  const [value, setValue] = React.useState(ask.kind === "due" ? ask.value : "");
  const run = () => {
    onClose();
    if (ask.kind === "due") ask.run(value);
    else if (ask.kind !== "help") ask.run();
  };
  const title = {
    delete: () => (ask.kind === "delete" && ask.names.length > 1 ? t("DeleteManyTitle", ask.names.length) : t("DeleteTitle")),
    due: () => (ask.kind === "due" ? ask.label : ""),
    failures: () => (ask.kind === "failures" ? t("FailuresTitle", ask.items.length) : ""),
    help: () => t("Shortcuts"),
  }[ask.kind]();
  return (
    <Dialog open modalType={ask.kind === "delete" ? "alert" : "modal"} onOpenChange={(_, d) => !d.open && onClose()}>
      <DialogSurface className="cvp-dialog">
        <DialogBody>
          <DialogTitle>{title}</DialogTitle>
          <DialogContent>
            {ask.kind === "delete" && (
              <>
                <p>{t("DeleteBody")}</p>
                <ul>
                  {ask.names.slice(0, 5).map((n, i) => <li key={i}>{n}</li>)}
                  {ask.names.length > 5 && <li>{t("AndMore", ask.names.length - 5)}</li>}
                </ul>
              </>
            )}
            {ask.kind === "due" && (
              <Input type={ask.withTime ? "datetime-local" : "date"} value={value} aria-label={ask.label} onChange={(_, d) => setValue(d.value)} />
            )}
            {ask.kind === "failures" && (
              <>
                <p>{t("FailuresBody", ask.done)}</p>
                <ul>{ask.items.map((x, i) => <li key={i}><b>{x.name}</b>: {x.reason}</li>)}</ul>
              </>
            )}
            {ask.kind === "help" && (
              <dl className="cvp-keys">
                {SHORTCUTS.map((k) => (
                  <React.Fragment key={k}><dt><kbd>{k}</kbd></dt><dd>{t(`Key_${k}`)}</dd></React.Fragment>
                ))}
              </dl>
            )}
          </DialogContent>
          <DialogActions>
            <Button appearance={ask.kind === "help" ? "primary" : "secondary"} onClick={onClose}>{t(ask.kind === "help" || ask.kind === "failures" ? "Close" : "Cancel")}</Button>
            {ask.kind !== "help" && (
              <Button appearance="primary" className={ask.kind === "delete" ? "cvp-dangerbtn" : undefined} onClick={run}>
                {t(ask.kind === "delete" ? "act_delete" : ask.kind === "due" ? "Save" : "RetryFailed")}
              </Button>
            )}
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
};

/** Messages live inside the board. Fluent's Toaster can block clicks and drags on some hosts. */
export const Toasts: React.FC<{ toasts: Toast[]; dismiss: (id: number) => void }> = ({ toasts, dismiss }) => {
  const { t } = useUi();
  return (
    <div className="cvp-toasts" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`cvp-toast cvp-toast--${x.kind}`} role={x.kind === "error" ? "alert" : undefined}>
          <Icon name={x.kind === "error" ? "warning" : x.kind === "success" ? "check" : "info"} />
          <span>{x.text}</span>
          {x.action && (
            <Button size="small" appearance="transparent" onClick={() => { dismiss(x.id); x.action!.run(); }}>{x.action.label}</Button>
          )}
          <Button size="small" appearance="transparent" icon={<Icon name="close" size={12} />} aria-label={t("Close")} onClick={() => dismiss(x.id)} />
        </div>
      ))}
    </div>
  );
};

export const BoardSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <Skeleton className="cvp-skeleton" aria-label={label}>
    {[3, 2, 4, 1].map((n, i) => (
      <div key={i} className="cvp-skeleton__col">
        <SkeletonItem size={36} />
        {Array.from({ length: n }, (_, j) => <SkeletonItem key={j} className="cvp-skeleton__card" />)}
      </div>
    ))}
  </Skeleton>
);

export const Message: React.FC<{ icon: IconName; title: string; body?: string; children?: React.ReactNode }> = ({ icon, title, body, children }) => (
  <div className="cvp-message">
    <Icon name={icon} size={32} />
    <h2>{title}</h2>
    {body && <p>{body}</p>}
    {children && <div className="cvp-row">{children}</div>}
  </div>
);

export const Credit: React.FC<{ t: Translate }> = ({ t }) => (
  <span className="cvp-credit">
    <Link href="https://www.bizweb.ca" target="_blank" rel="noopener noreferrer">bizweb.ca</Link>
    <span aria-hidden="true">|</span>
    <span>{t("DevelopedBy")}</span>
  </span>
);
