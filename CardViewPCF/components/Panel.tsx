import * as React from "react";
import { Button, Field, Input, Select, Spinner, Textarea } from "@fluentui/react-components";
import type { Attr, Patch, Row } from "../services/types";
import { errorText, type Note } from "../services/dataverse";
import { canMove, dateFromInput, dateText, dateToInput, laneKey, lanePatches, NO_VALUE, parseLookup } from "../services/values";
import type { LookupRef } from "../services/types";
import { ACTION_ICONS, allowed, DueBadge, LaneBadge, laneOf, PriorityBadge, Value } from "./Card";
import { Icon } from "./icons";
import { useUi } from "./ui";

export type PanelMode = "view" | "edit" | "notes";

const EDITABLE = ["text", "memo", "number", "money", "date", "choice", "status", "boolean", "lookup"];

export interface PanelProps {
  row: Row;
  mode: PanelMode;
  /** Every field worth showing, in view order. */
  columns: string[];
  setMode: (m: PanelMode) => void;
  onClose: () => void;
  onSave: (row: Row, patches: Patch[]) => Promise<boolean>;
  pickLookup: (column: string) => Promise<LookupRef | null>;
  loadNotes: (id: string) => Promise<Note[]>;
  addNote: (row: Row, text: string) => Promise<void>;
}

/** Side panel with a record's fields, quick edit and notes. The board stays usable next to it. */
export const Panel: React.FC<PanelProps> = (p) => {
  const ui = useUi();
  const { t, meta, settings: s } = ui;
  const { row, mode } = p;
  const ref = React.useRef<HTMLElement>(null);
  React.useEffect(() => ref.current?.focus(), [row.id]);
  const title = row.get(s.titleColumn).text || t("Untitled");
  const lane = laneOf(row, ui);

  return (
    <aside ref={ref} className="cvp-panel" tabIndex={-1} aria-label={t("PanelFor", title)}>
      <header className="cvp-panel__head">
        <h2 title={title}>{title}</h2>
        <Button appearance="subtle" icon={<Icon name="close" />} aria-label={t("Close")} onClick={p.onClose} />
      </header>
      <div className="cvp-panel__badges">
        {lane && <LaneBadge lane={lane} />}
        <PriorityBadge row={row} />
        <DueBadge row={row} />
      </div>
      <div className="cvp-panel__tabs" role="group" aria-label={t("PanelSections")}>
        {(["view", "edit", "notes"] as const)
          .filter((m) => (m === "edit" ? ui.can.edit : m === "notes" ? meta.hasNotes : true))
          .map((m) => (
            <Button key={m} size="small" appearance={mode === m ? "primary" : "subtle"} aria-pressed={mode === m} onClick={() => p.setMode(m)}>
              {t(`Panel_${m}`)}
            </Button>
          ))}
      </div>
      <div className="cvp-panel__body">
        {mode === "view" && (
          <dl className="cvp-panel__fields">
            {p.columns.map((c) => (
              <React.Fragment key={c}>
                <dt>{meta.attrs[c].label}</dt>
                <dd>{row.get(c).text ? <Value row={row} column={c} /> : <span className="cvp-muted">{t("Blank")}</span>}</dd>
              </React.Fragment>
            ))}
          </dl>
        )}
        {mode === "edit" && <QuickEdit key={row.id} {...p} />}
        {mode === "notes" && <Notes key={row.id} {...p} />}
      </div>
      {mode === "view" && (
        <footer className="cvp-panel__foot">
          {(["open", "assign", "clone", "delete"] as const).filter((a) => allowed(a, ui)).map((a) => (
            <Button key={a} size="small" appearance={a === "open" ? "primary" : "secondary"} icon={<Icon name={ACTION_ICONS[a]} />} onClick={() => ui.act(a, row)}>
              {t(`act_${a}`)}
            </Button>
          ))}
        </footer>
      )}
    </aside>
  );
};

/** What the form shows for a value, and the patch for what the user typed. */
const inputOf = (row: Row, a: Attr): string => {
  const { raw } = row.get(a.name);
  if (a.kind === "date") return dateToInput(raw, a);
  if (a.kind === "text" || a.kind === "memo" || a.kind === "number" || a.kind === "money") return raw == null ? "" : String(raw);
  const key = laneKey(raw, a);
  return key === NO_VALUE ? "" : key;
};

const QuickEdit: React.FC<PanelProps> = ({ row, columns, onSave, pickLookup, setMode }) => {
  const ui = useUi();
  const { t, meta } = ui;
  const fields = columns.map((c) => meta.attrs[c]).filter((a) => a.canUpdate && EDITABLE.includes(a.kind));
  const initial = React.useMemo(() => Object.fromEntries(fields.map((a) => [a.name, inputOf(row, a)])), []);
  const [values, setValues] = React.useState<Record<string, string>>(initial);
  const [lookups, setLookups] = React.useState<Record<string, LookupRef | null>>({});
  const [busy, setBusy] = React.useState(false);
  const set = (name: string, v: string) => setValues((x) => ({ ...x, [name]: v }));

  const patches = fields.flatMap((a): Patch[] => {
    const v = values[a.name];
    if (a.kind === "lookup") {
      const l = lookups[a.name];
      if (l === undefined || (l?.id ?? "") === (parseLookup(row.get(a.name).raw)?.id ?? "")) return [];
      return [{ column: a.name, value: null, text: l?.name ?? "", lookup: l ?? undefined }];
    }
    if (v === initial[a.name]) return [];
    if (a.kind === "date") {
      const value = dateFromInput(v, a);
      return [{ column: a.name, value, text: dateText(value, a) }];
    }
    if (a.kind === "number" || a.kind === "money") return [{ column: a.name, value: v === "" ? null : Number(v), text: v }];
    if (a.kind === "text" || a.kind === "memo") return [{ column: a.name, value: v || null, text: v }];
    const o = a.options?.find((x) => String(x.value) === v);
    return lanePatches(a.name, { key: v, value: o?.value ?? null, label: o?.label ?? "", color: "", state: o?.state }, meta);
  });
  const nameMissing = values[meta.nameColumn] === "" && initial[meta.nameColumn] !== "";

  return (
    <form
      className="cvp-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (patches.length === 0 || nameMissing) return;
        setBusy(true);
        void onSave(row, patches).then((ok) => {
          setBusy(false);
          if (ok) setMode("view");
          return null;
        });
      }}
    >
      {fields.map((a) => {
        const v = values[a.name];
        const required = a.name === meta.nameColumn && nameMissing;
        return (
          <Field key={a.name} label={a.label} validationMessage={required ? t("Required") : undefined}>
            {a.kind === "memo" ? (
              <Textarea value={v} resize="vertical" onChange={(_, d) => set(a.name, d.value)} />
            ) : a.kind === "lookup" ? (
              <div className="cvp-form__lookup">
                <span className="cvp-ellipsis">{(lookups[a.name] === undefined ? row.get(a.name).text : lookups[a.name]?.name) || t("Blank")}</span>
                <Button size="small" onClick={() => void pickLookup(a.name).then((l) => l && setLookups((x) => ({ ...x, [a.name]: l })))}>{t("Change")}</Button>
                {a.name !== "ownerid" && (
                  <Button size="small" appearance="subtle" onClick={() => setLookups((x) => ({ ...x, [a.name]: null }))}>{t("Clear")}</Button>
                )}
              </div>
            ) : a.options ? (
              <Select value={v} onChange={(_, d) => set(a.name, d.value)}>
                {(v === "" || (a.kind === "choice")) && <option value="">{t("Blank")}</option>}
                {a.options.map((o) => {
                  const from = a.options!.find((x) => String(x.value) === initial[a.name]);
                  const blocked = a.kind === "status" && !!from && !canMove(asLane(from), asLane(o), meta);
                  return <option key={String(o.value)} value={String(o.value)} disabled={blocked}>{o.label}</option>;
                })}
              </Select>
            ) : (
              <Input
                value={v}
                type={a.kind === "date" ? (a.showTime ? "datetime-local" : "date") : a.kind === "text" ? "text" : "number"}
                step={a.kind === "number" || a.kind === "money" ? "any" : undefined}
                onChange={(_, d) => set(a.name, d.value)}
              />
            )}
          </Field>
        );
      })}
      <footer className="cvp-panel__foot">
        <Button type="submit" appearance="primary" disabled={busy || patches.length === 0 || nameMissing} icon={busy ? <Spinner size="extra-tiny" /> : undefined}>
          {t(busy ? "Saving" : "Save")}
        </Button>
        <Button onClick={() => setMode("view")}>{t("Cancel")}</Button>
      </footer>
    </form>
  );
};

const asLane = (o: { value: number | boolean; label: string; transitions?: number[] }) => ({
  key: String(o.value),
  value: o.value,
  label: o.label,
  color: "",
  transitions: o.transitions,
});

const plainText = (text: string): string =>
  /<\/?[a-z][^>]*>/i.test(text) ? (new DOMParser().parseFromString(text, "text/html").body.textContent ?? "") : text;

const Notes: React.FC<PanelProps> = ({ row, loadNotes, addNote }) => {
  const { t, can } = useUi();
  const [notes, setNotes] = React.useState<Note[] | null>(null);
  const [error, setError] = React.useState("");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const live = React.useRef(true);
  React.useEffect(() => () => void (live.current = false), []);

  const run = async (job: () => Promise<Note[]>) => {
    setBusy(true);
    setError("");
    try {
      const n = await job();
      if (live.current) setNotes(n);
    } catch (e) {
      if (live.current) setError(errorText(e));
    }
    if (live.current) setBusy(false);
  };
  React.useEffect(() => void run(() => loadNotes(row.id)), []);

  return (
    <div className="cvp-notes">
      {can.edit && (
        <form
          className="cvp-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await addNote(row, text.trim());
              if (live.current) setText("");
              return loadNotes(row.id);
            });
          }}
        >
          <Textarea value={text} resize="vertical" placeholder={t("NotePlaceholder")} aria-label={t("NotePlaceholder")} onChange={(_, d) => setText(d.value)} />
          <Button type="submit" size="small" appearance="primary" disabled={busy || !text.trim()}>{t("AddNote")}</Button>
        </form>
      )}
      {error && <p className="cvp-error" role="alert">{error}</p>}
      {busy && !notes && <Spinner size="tiny" label={t("Loading")} />}
      {notes?.length === 0 && <p className="cvp-muted">{t("NoNotes")}</p>}
      {notes?.map((n) => (
        <article key={n.id} className="cvp-note">
          {/* Notes written in the rich text editor are HTML. Only their text is shown. */}
          <p>{plainText(n.text)}</p>
          {n.file && <p className="cvp-muted"><Icon name="link" size={12} /> {n.file}</p>}
          <small>{n.by}, {n.on}</small>
        </article>
      ))}
    </div>
  );
};
