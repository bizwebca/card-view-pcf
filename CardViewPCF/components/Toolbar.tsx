import * as React from "react";
import {
  Button,
  Field,
  Input,
  Popover,
  PopoverSurface,
  PopoverTrigger,
  Radio,
  RadioGroup,
  Select,
  Switch,
} from "@fluentui/react-components";
import type { Attr, Density, Lane, LookupRef, QuickFilter, SortBy } from "../services/types";
import { NO_FILTER, opsFor, type Condition, type FilterState, type Op } from "../services/filters";
import type { Preset } from "../services/prefs";
import { Icon, type IconName } from "./icons";
import { useUi } from "./ui";

const QUICK_ICONS: Record<QuickFilter, IconName> = {
  mine: "person",
  high: "flag",
  overdue: "warning",
  soon: "calendar",
  unassigned: "person",
};

export interface ToolbarProps {
  filter: FilterState;
  onFilter: (f: FilterState) => void;
  quick: QuickFilter[];
  fields: Attr[];
  presets: Preset[];
  onPresets: (p: Preset[]) => void;
  pickLookup: (column: string) => Promise<LookupRef | null>;
  recordText: string;
  recordHint: string;
  searchRef: React.RefObject<HTMLInputElement>;
}

export const Toolbar: React.FC<ToolbarProps> = ({ filter, onFilter, quick, fields, presets, onPresets, pickLookup, recordText, recordHint, searchRef }) => {
  const { t, meta } = useUi();
  const [text, setText] = React.useState(filter.search);
  const [open, setOpen] = React.useState(false);
  const [presetName, setPresetName] = React.useState("");
  React.useEffect(() => setText(filter.search), [filter.search]);
  // Wait until typing stops, so each letter does not start a query.
  React.useEffect(() => {
    if (text === filter.search) return;
    const timer = window.setTimeout(() => onFilter({ ...filter, search: text }), 350);
    return () => window.clearTimeout(timer);
  }, [text, filter, onFilter]);

  const active = filter.quick.length + filter.conditions.length;
  const any = active > 0 || !!filter.search;

  return (
    <div className="cvp-toolbar" role="search">
      <Input
        ref={searchRef}
        className="cvp-search"
        value={text}
        placeholder={t("SearchIn", meta.pluralLabel)}
        aria-label={t("SearchIn", meta.pluralLabel)}
        contentBefore={<Icon name="search" />}
        contentAfter={text ? <Button size="small" appearance="transparent" icon={<Icon name="close" size={12} />} aria-label={t("ClearSearch")} onClick={() => setText("")} /> : undefined}
        onChange={(_, d) => setText(d.value)}
      />
      <Popover open={open} onOpenChange={(_, d) => setOpen(d.open)} trapFocus positioning="below-start">
        <PopoverTrigger disableButtonEnhancement>
          <Button className={active > 0 ? "cvp-filterbtn is-on" : "cvp-filterbtn"} icon={<Icon name="filter" />}>
            {active > 0 ? t("FiltersCount", active) : t("Filters")}
          </Button>
        </PopoverTrigger>
        <PopoverSurface className="cvp-popover" aria-label={t("Filters")}>
          {open && (
            <FilterEditor
              filter={filter}
              fields={fields}
              pickLookup={pickLookup}
              onApply={(f) => {
                onFilter(f);
                setOpen(false);
              }}
            />
          )}
        </PopoverSurface>
      </Popover>
      {quick.map((q) => {
        const on = filter.quick.includes(q);
        return (
          <button
            key={q}
            type="button"
            className={`cvp-chip${on ? " is-on" : ""}`}
            aria-pressed={on}
            onClick={() => onFilter({ ...filter, quick: on ? filter.quick.filter((x) => x !== q) : [...filter.quick, q] })}
          >
            <Icon name={QUICK_ICONS[q]} size={14} /> {t(`Quick_${q}`)}
          </button>
        );
      })}
      {filter.conditions.map((c, i) => {
        const name = `${meta.attrs[c.column]?.label ?? c.column} ${t(`Op_${c.op}`)} ${c.text ?? c.value}`.trim();
        return (
          <span key={i} className="cvp-chip is-on">
            <span className="cvp-ellipsis" title={name}>{name}</span>
            <button type="button" aria-label={t("RemoveFilter", name)} onClick={() => onFilter({ ...filter, conditions: filter.conditions.filter((_, j) => j !== i) })}>
              <Icon name="close" size={12} />
            </button>
          </span>
        );
      })}
      {any && <Button size="small" appearance="transparent" onClick={() => onFilter(NO_FILTER)}>{t("ClearAll")}</Button>}
      {(any || presets.length > 0) && (
        <Popover trapFocus positioning="below-start">
          <PopoverTrigger disableButtonEnhancement>
            <Button size="small" appearance="transparent" iconPosition="after" icon={<Icon name="chevronDown" size={12} />}>{t("Presets")}</Button>
          </PopoverTrigger>
          <PopoverSurface className="cvp-popover" aria-label={t("Presets")}>
            {presets.map((x) => (
              <div key={x.name} className="cvp-row">
                <button type="button" className="cvp-link" onClick={() => onFilter(x.filter)}>{x.name}</button>
                <Button size="small" appearance="subtle" icon={<Icon name="trash" />} aria-label={t("DeletePreset", x.name)} onClick={() => onPresets(presets.filter((y) => y !== x))} />
              </div>
            ))}
            {any && (
              <form
                className="cvp-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = presetName.trim();
                  if (!name) return;
                  onPresets([...presets.filter((x) => x.name !== name), { name, filter }]);
                  setPresetName("");
                }}
              >
                <Input value={presetName} placeholder={t("PresetName")} aria-label={t("PresetName")} onChange={(_, d) => setPresetName(d.value)} />
                <Button type="submit" disabled={!presetName.trim()}>{t("Save")}</Button>
              </form>
            )}
          </PopoverSurface>
        </Popover>
      )}
      <span className="cvp-count" title={recordHint} role="status">{recordText} <Icon name="info" size={14} /></span>
    </div>
  );
};

const FilterEditor: React.FC<{
  filter: FilterState;
  fields: Attr[];
  pickLookup: ToolbarProps["pickLookup"];
  onApply: (f: FilterState) => void;
}> = ({ filter, fields, pickLookup, onApply }) => {
  const { t, meta } = useUi();
  const blank = (a: Attr): Condition => ({ column: a.name, op: opsFor(a)[0], value: a.kind === "boolean" ? "true" : "" });
  const [rows, setRows] = React.useState<Condition[]>(filter.conditions.length > 0 ? filter.conditions : [blank(fields[0])]);
  const [or, setOr] = React.useState(filter.or);
  const set = (i: number, c: Partial<Condition>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const complete = (c: Condition) => c.op === "null" || (Array.isArray(c.value) ? c.value.length > 0 : c.value.trim() !== "");

  const describe = (c: Condition): Condition => {
    const a = meta.attrs[c.column];
    if (c.op === "null") return { ...c, value: "", text: "" };
    if (!a.options) return c.op === "nextdays" || c.op === "lastdays" ? { ...c, text: t("Days", String(c.value)) } : c;
    const values = Array.isArray(c.value) ? c.value : [c.value];
    return { ...c, text: a.options.filter((o) => values.includes(String(o.value))).map((o) => o.label).join(", ") };
  };

  return (
    <form
      className="cvp-filters"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ ...filter, or, conditions: rows.filter(complete).map(describe) });
      }}
    >
      <RadioGroup layout="horizontal" value={or ? "or" : "and"} onChange={(_, d) => setOr(d.value === "or")} aria-label={t("MatchMode")}>
        <Radio value="and" label={t("MatchAll")} />
        <Radio value="or" label={t("MatchAny")} />
      </RadioGroup>
      {rows.map((c, i) => {
        const a = meta.attrs[c.column];
        const values = Array.isArray(c.value) ? c.value : [c.value];
        const change = (value: string | string[]) => set(i, { value, text: undefined });
        return (
          <div key={i} className="cvp-filters__row">
            <Select value={c.column} aria-label={t("Field")} onChange={(_, d) => set(i, { ...blank(meta.attrs[d.value]), text: undefined })}>
              {fields.map((f) => <option key={f.name} value={f.name}>{f.label}</option>)}
            </Select>
            <Select value={c.op} aria-label={t("Operator")} onChange={(_, d) => set(i, { op: d.value as Op, value: a.options && d.value === "in" ? [] : a.kind === "boolean" ? "true" : "", text: undefined })}>
              {opsFor(a).map((o) => <option key={o} value={o}>{t(`Op_${o}`)}</option>)}
            </Select>
            {c.op === "null" ? <span /> : c.op === "in" ? (
              <div className="cvp-filters__options" role="group" aria-label={a.label}>
                {a.options!.map((o) => {
                  const v = String(o.value);
                  return (
                    <label key={v}>
                      <input type="checkbox" checked={values.includes(v)} onChange={(e) => change(e.target.checked ? [...values.filter(Boolean), v] : values.filter((x) => x !== v))} />
                      {o.label}
                    </label>
                  );
                })}
              </div>
            ) : a.options ? (
              <Select value={values[0]} aria-label={t("FilterValue")} onChange={(_, d) => change(d.value)}>
                {values[0] === "" && <option value="" />}
                {a.options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
              </Select>
            ) : a.kind === "lookup" ? (
              <Button type="button" onClick={() => void pickLookup(a.name).then((l) => l && set(i, { value: l.id, text: l.name }))}>
                {c.text ?? t("Choose")}
              </Button>
            ) : (
              <Input
                value={values[0]}
                aria-label={t("FilterValue")}
                type={c.op === "nextdays" || c.op === "lastdays" || a.kind === "number" || a.kind === "money" ? "number" : a.kind === "date" ? "date" : "text"}
                min={c.op === "nextdays" || c.op === "lastdays" ? 1 : undefined}
                onChange={(_, d) => change(d.value)}
              />
            )}
            <Button type="button" appearance="subtle" icon={<Icon name="close" />} aria-label={t("RemoveCondition")} onClick={() => setRows((r) => r.filter((_, j) => j !== i))} />
          </div>
        );
      })}
      <div className="cvp-row">
        <Button type="button" appearance="subtle" icon={<Icon name="plus" />} onClick={() => setRows((r) => [...r, blank(fields[0])])}>{t("AddCondition")}</Button>
        <Button type="submit" appearance="primary">{t("Apply")}</Button>
      </div>
    </form>
  );
};

export interface ViewSettingsProps {
  density: Density;
  onDensity: (d: Density) => void;
  sort?: SortBy;
  sortFields: Attr[];
  onSort: (s: SortBy | null) => void;
  showKpis: boolean;
  onShowKpis: (v: boolean) => void;
  hideEmpty: boolean;
  onHideEmpty: (v: boolean) => void;
  lanes: Lane[];
  hidden: string[];
  onToggleLane: (key: string) => void;
  onShift: (key: string, by: number) => void;
  onReset: () => void;
}

export const ViewSettings: React.FC<ViewSettingsProps> = (p) => {
  const { t } = useUi();
  return (
    <Popover trapFocus positioning="below-end">
      <PopoverTrigger disableButtonEnhancement>
        <Button size="small" icon={<Icon name="settings" />}>{t("ViewSettings")}</Button>
      </PopoverTrigger>
      <PopoverSurface className="cvp-popover cvp-settings" aria-label={t("ViewSettings")}>
        <Field label={t("Density")}>
          <Select value={p.density} onChange={(_, d) => p.onDensity(d.value as Density)}>
            {(["compact", "comfortable", "detailed"] as const).map((d) => <option key={d} value={d}>{t(`Density_${d}`)}</option>)}
          </Select>
        </Field>
        <Field label={t("SortBy")}>
          <div className="cvp-row">
            <Select value={p.sort?.column ?? ""} onChange={(_, d) => p.onSort(d.value ? { column: d.value, desc: p.sort?.desc ?? false } : null)}>
              <option value="">{t("ViewOrder")}</option>
              {p.sortFields.map((a) => <option key={a.name} value={a.name}>{a.label}</option>)}
            </Select>
            <Button
              disabled={!p.sort}
              icon={<Icon name={p.sort?.desc ? "down" : "up"} />}
              aria-label={t(p.sort?.desc ? "Descending" : "Ascending")}
              onClick={() => p.sort && p.onSort({ ...p.sort, desc: !p.sort.desc })}
            />
          </div>
        </Field>
        <Switch checked={p.showKpis} label={t("ShowSummary")} onChange={(_, d) => p.onShowKpis(d.checked)} />
        <Switch checked={p.hideEmpty} label={t("HideEmpty")} onChange={(_, d) => p.onHideEmpty(d.checked)} />
        <h3>{t("Columns")}</h3>
        <ul className="cvp-settings__lanes">
          {p.lanes.map((l, i) => (
            <li key={l.key} className="cvp-row">
              <label className="cvp-ellipsis">
                <input type="checkbox" checked={!p.hidden.includes(l.key)} onChange={() => p.onToggleLane(l.key)} />
                <span className="cvp-dot" style={{ background: l.color }} /> {l.label}
              </label>
              <span>
                <Button size="small" appearance="subtle" disabled={i === 0} icon={<Icon name="up" size={12} />} aria-label={t("MoveUp", l.label)} onClick={() => p.onShift(l.key, -1)} />
                <Button size="small" appearance="subtle" disabled={i === p.lanes.length - 1} icon={<Icon name="down" size={12} />} aria-label={t("MoveDown", l.label)} onClick={() => p.onShift(l.key, 1)} />
              </span>
            </li>
          ))}
        </ul>
        <Button appearance="subtle" onClick={p.onReset}>{t("ResetView")}</Button>
      </PopoverSurface>
    </Popover>
  );
};
