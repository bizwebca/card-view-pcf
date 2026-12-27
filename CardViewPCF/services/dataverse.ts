import type { IInputs } from "../generated/ManifestTypes";
import type { Attr, AttrKind, Cell, Lane, LookupRef, Option, Patch, TableMeta } from "./types";
import { hexColor, paletteColor } from "./colors";
import { cleanId, inFlowOrder } from "./values";

type Context = ComponentFramework.Context<IInputs>;

export interface ViewInfo {
  id: string;
  name: string;
  type: "savedquery" | "userquery";
  fetchXml: string;
}

export interface Note {
  id: string;
  text: string;
  file?: string;
  by: string;
  on: string;
}

export interface Totals {
  /** Lane key to record count and metric sum, across the whole view. */
  groups: Map<string, { count: number; sum: number }>;
  count: number;
}

const FORMATTED = "@OData.Community.Display.V1.FormattedValue";
const TARGET = "@Microsoft.Dynamics.CRM.lookuplogicalname";
const NAVIGATION = "@Microsoft.Dynamics.CRM.associatednavigationproperty";
const LOOKUP_LANES = 50;

const KINDS: Record<string, AttrKind> = {
  String: "text",
  Memo: "memo",
  Integer: "number",
  BigInt: "number",
  Decimal: "number",
  Double: "number",
  Money: "money",
  DateTime: "date",
  Picklist: "choice",
  Status: "status",
  State: "state",
  Boolean: "boolean",
  Lookup: "lookup",
  Customer: "lookup",
  Owner: "lookup",
};

const label = (l: any, fallback: string): string => l?.UserLocalizedLabel?.Label ?? l?.LocalizedLabels?.[0]?.Label ?? fallback;

export const errorText = (e: unknown): string => String((e as any)?.message ?? e);

/** Everything the control asks of Dataverse. Security, business rules and plug-ins run on every write. */
export class Dataverse {
  private cache = new Map<string, Promise<any>>();

  constructor(private readonly ctx: () => Context) {}

  private once<T>(key: string, load: () => Promise<T>): Promise<T> {
    let hit = this.cache.get(key);
    if (!hit) {
      // A failed request is forgotten, so "Try again" really tries again.
      hit = load().catch((e) => {
        this.cache.delete(key);
        throw e;
      });
      this.cache.set(key, hit);
    }
    return hit;
  }

  /** Table definitions are not available through context.webAPI. */
  private async definition(path: string): Promise<any> {
    const base =
      (this.ctx() as any).page?.getClientUrl?.() ??
      (window as any).Xrm?.Utility?.getGlobalContext?.()?.getClientUrl?.() ??
      "";
    const resp = await fetch(`${base}/api/data/v9.2/EntityDefinitions(LogicalName='${path}`, {
      headers: { Accept: "application/json", "OData-Version": "4.0", "OData-MaxVersion": "4.0" },
      credentials: "include",
    });
    if (!resp.ok) {
      const body = await resp.json().catch(() => null);
      throw new Error(body?.error?.message ?? `${resp.status} ${resp.statusText}`);
    }
    return resp.json();
  }

  table(entity: string): Promise<TableMeta> {
    return this.once(`table:${entity}`, async () => {
      const typed = (type: string, query: string) =>
        this.definition(`${entity}')/Attributes/Microsoft.Dynamics.CRM.${type}AttributeMetadata?$select=LogicalName${query}`)
          .then((r) => r.value as any[]);
      const optionSet = "&$expand=OptionSet";
      const [def, dates, texts, picklists, statuses, states, booleans] = await Promise.all([
        this.definition(
          `${entity}')?$select=EntitySetName,PrimaryIdAttribute,PrimaryNameAttribute,DisplayName,DisplayCollectionName,` +
            `IsQuickCreateEnabled,HasNotes,EnforceStateTransitions&$expand=Attributes($select=LogicalName,AttributeType,` +
            `AttributeTypeName,AttributeOf,DisplayName,IsValidForRead,IsValidForUpdate,IsValidForCreate)`,
        ),
        typed("DateTime", ",Format,DateTimeBehavior"),
        typed("String", ",AutoNumberFormat"),
        typed("Picklist", `${optionSet},GlobalOptionSet`),
        typed("Status", optionSet),
        typed("State", optionSet),
        typed("Boolean", optionSet),
      ]);

      const attrs: Record<string, Attr> = {};
      def.Attributes.forEach((a: any) => {
        if (a.AttributeOf || a.IsValidForRead === false) return;
        const multi = a.AttributeTypeName?.Value === "MultiSelectPicklistType";
        attrs[a.LogicalName] = {
          name: a.LogicalName,
          label: label(a.DisplayName, a.LogicalName),
          kind: multi ? "multichoice" : (KINDS[a.AttributeType] ?? "other"),
          canUpdate: !!a.IsValidForUpdate,
          canCreate: !!a.IsValidForCreate,
          whole: a.AttributeType === "Integer" || a.AttributeType === "BigInt",
        };
      });

      const option = (o: any): Option => ({
        value: o.Value,
        label: label(o.Label, String(o.Value)),
        color: hexColor(o.Color),
        state: typeof o.State === "number" ? o.State : undefined,
        transitions: o.TransitionData
          ? Array.from(String(o.TransitionData).matchAll(/tostatusid=\\?["'](\d+)/g), (m) => Number(m[1]))
          : undefined,
      });
      [...picklists, ...statuses, ...states].forEach((p) => {
        const options = p.OptionSet?.Options ?? p.GlobalOptionSet?.Options ?? [];
        if (attrs[p.LogicalName]) attrs[p.LogicalName].options = options.map(option);
      });
      booleans.forEach((b) => {
        const { FalseOption: no, TrueOption: yes } = b.OptionSet ?? {};
        if (!attrs[b.LogicalName]) return;
        attrs[b.LogicalName].options = [
          { value: false, label: label(no?.Label, "No"), color: hexColor(no?.Color) },
          { value: true, label: label(yes?.Label, "Yes"), color: hexColor(yes?.Color) },
        ];
      });
      dates.forEach((d) => {
        const a = attrs[d.LogicalName];
        if (!a) return;
        const behavior = d.DateTimeBehavior?.Value;
        a.zoneless = behavior === "TimeZoneIndependent";
        a.dateOnly = behavior === "DateOnly" || a.zoneless;
        a.showTime = d.Format === "DateAndTime" && behavior !== "DateOnly";
      });
      texts.forEach((s) => {
        if (attrs[s.LogicalName]) attrs[s.LogicalName].autoNumber = !!s.AutoNumberFormat;
      });

      return {
        name: entity,
        setName: def.EntitySetName,
        idColumn: def.PrimaryIdAttribute,
        nameColumn: def.PrimaryNameAttribute,
        label: label(def.DisplayName, entity),
        pluralLabel: label(def.DisplayCollectionName, entity),
        quickCreate: !!def.IsQuickCreateEnabled,
        hasNotes: !!def.HasNotes,
        enforceTransitions: !!def.EnforceStateTransitions,
        attrs,
      };
    });
  }

  private targets(entity: string, column: string): Promise<string[]> {
    return this.once(`targets:${entity}:${column}`, () =>
      this.definition(`${entity}')/Attributes(LogicalName='${column}')/Microsoft.Dynamics.CRM.LookupAttributeMetadata?$select=Targets`)
        .then((r) => r.Targets ?? []),
    );
  }

  private basics(entity: string): Promise<{ set: string; id: string; name: string }> {
    return this.once(`basics:${entity}`, () =>
      this.definition(`${entity}')?$select=EntitySetName,PrimaryIdAttribute,PrimaryNameAttribute`).then((d) => ({
        set: d.EntitySetName,
        id: d.PrimaryIdAttribute,
        name: d.PrimaryNameAttribute,
      })),
    );
  }

  /** @odata.bind needs the navigation property, whose name and case can differ from the column's. */
  private navigation(entity: string, column: string, target: string): Promise<string> {
    return this.once(`nav:${entity}:${column}:${target}`, async () => {
      const r = await this.definition(
        `${entity}')/ManyToOneRelationships?$select=ReferencedEntity,ReferencingEntityNavigationPropertyName` +
          `&$filter=ReferencingAttribute eq '${column}'`,
      );
      const list: any[] = r.value ?? [];
      const match = list.find((x) => x.ReferencedEntity === target) ?? (list.length === 1 ? list[0] : undefined);
      return match?.ReferencingEntityNavigationPropertyName ?? column;
    });
  }

  /** The board's columns for a grouping field. Lookups add the values found on loaded records later. */
  lanes(meta: TableMeta, column: string, colors: Record<string, string>): Promise<Lane[]> {
    return this.once(`lanes:${meta.name}:${column}`, async () => {
      const attr = meta.attrs[column];
      if (column === "stageid") return this.stageLanes(meta.name);
      if (attr?.kind === "lookup") {
        const targets = await this.targets(meta.name, column);
        // Customer and owner fields point at several tables, so only values in use become columns.
        if (targets.length !== 1) return [];
        const t = await this.basics(targets[0]);
        const rows = await this.ctx().webAPI.retrieveMultipleRecords(
          targets[0],
          `?$select=${t.id},${t.name}&$orderby=${t.name}&$top=${LOOKUP_LANES}`,
        );
        return rows.entities.map((e: any, i: number) => ({
          key: cleanId(e[t.id]),
          value: cleanId(e[t.id]),
          label: e[t.name] ?? "",
          color: colors[cleanId(e[t.id])] ?? paletteColor(i),
          entityName: targets[0],
        }));
      }
      return (attr?.options ?? []).map((o, i) => ({
        key: String(o.value),
        value: o.value,
        label: o.label,
        color: colors[String(o.value)] ?? o.color ?? paletteColor(i),
        state: o.state,
        transitions: o.transitions,
      }));
    });
  }

  private async stageLanes(entity: string): Promise<Lane[]> {
    const api = this.ctx().webAPI;
    const flows = await api.retrieveMultipleRecords(
      "workflow",
      `?$select=workflowid,clientdata&$filter=primaryentity eq '${entity}' and category eq 4 and statecode eq 1`,
    );
    const flow = flows.entities[0];
    if (!flow) return [];
    const stages = await api.retrieveMultipleRecords(
      "processstage",
      `?$select=processstageid,stagename&$filter=_processid_value eq ${flow.workflowid}`,
    );
    return inFlowOrder(stages.entities as any[], flow.clientdata).map((s, i) => ({
      key: String(s.processstageid),
      value: s.processstageid,
      label: s.stagename ?? "",
      color: paletteColor(i),
    }));
  }

  views(entity: string): Promise<ViewInfo[]> {
    return this.once(`views:${entity}`, async () => {
      const load = async (type: ViewInfo["type"]): Promise<ViewInfo[]> => {
        const r = await this.ctx().webAPI.retrieveMultipleRecords(
          type,
          `?$select=${type}id,name,fetchxml&$filter=returnedtypecode eq '${entity}' and querytype eq 0 and statecode eq 0&$orderby=name`,
        );
        return r.entities.map((v: any) => ({ id: cleanId(v[`${type}id`]), name: v.name, type, fetchXml: v.fetchxml }));
      };
      const [system, personal] = await Promise.all([load("savedquery"), load("userquery").catch(() => [])]);
      return [...system, ...personal];
    });
  }

  private select(meta: TableMeta, columns: string[]): string {
    return columns
      .filter((c) => meta.attrs[c])
      .map((c) => (meta.attrs[c].kind === "lookup" ? `_${c}_value` : c))
      .join(",");
  }

  private cells(meta: TableMeta, columns: string[], e: any): Record<string, Cell> {
    const out: Record<string, Cell> = {};
    columns.forEach((c) => {
      if (!meta.attrs[c]) return;
      const key = meta.attrs[c].kind === "lookup" ? `_${c}_value` : c;
      const raw = e[key] ?? null;
      const text = e[key + FORMATTED] ?? (raw === null ? "" : String(raw));
      out[c] =
        meta.attrs[c].kind === "lookup" && raw !== null
          ? { raw: { id: { guid: raw }, etn: e[key + TARGET], name: text }, text }
          : { raw, text };
    });
    return out;
  }

  /** Current server values for a set of records. */
  async read(meta: TableMeta, ids: string[], columns: string[]): Promise<Record<string, Record<string, Cell>>> {
    const out: Record<string, Record<string, Cell>> = {};
    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
    await Promise.all(
      chunks.map(async (chunk) => {
        const list = chunk.map((id) => `'${cleanId(id)}'`).join(",");
        const r = await this.ctx().webAPI.retrieveMultipleRecords(
          meta.name,
          `?$select=${this.select(meta, columns)}&$filter=Microsoft.Dynamics.CRM.In(PropertyName='${meta.idColumn}',PropertyValues=[${list}])`,
        );
        r.entities.forEach((e: any) => (out[cleanId(e[meta.idColumn])] = this.cells(meta, columns, e)));
      }),
    );
    return out;
  }

  async readOne(meta: TableMeta, id: string, columns: string[]): Promise<Record<string, Cell>> {
    const e = await this.ctx().webAPI.retrieveRecord(meta.name, id, `?$select=${this.select(meta, columns)}`);
    return this.cells(meta, columns, e);
  }

  async update(meta: TableMeta, id: string, patches: Patch[]): Promise<void> {
    const payload: Record<string, unknown> = {};
    for (const p of patches) {
      if (meta.attrs[p.column]?.kind !== "lookup") {
        payload[p.column] = p.value;
        continue;
      }
      const target = p.lookup?.entityName ?? (await this.targets(meta.name, p.column))[0];
      const nav = await this.navigation(meta.name, p.column, target);
      payload[`${nav}@odata.bind`] = p.lookup ? `/${(await this.basics(target)).set}(${p.lookup.id})` : null;
    }
    await this.ctx().webAPI.updateRecord(meta.name, id, payload);
  }

  async remove(meta: TableMeta, id: string): Promise<void> {
    await this.ctx().webAPI.deleteRecord(meta.name, id);
  }

  /** Copies the fields the user may set on create. Status, owner and numbering start fresh. */
  async clone(meta: TableMeta, id: string, skip: (string | undefined)[], copyName: (name: string) => string): Promise<string> {
    const source: any = await this.ctx().webAPI.retrieveRecord(meta.name, id);
    const payload: Record<string, unknown> = {};
    const system = ["overriddencreatedon", "importsequencenumber", "timezoneruleversionnumber", "utcconversiontimezonecode", "ownerid"];
    for (const a of Object.values(meta.attrs)) {
      if (!a.canCreate || a.autoNumber || a.kind === "status" || a.kind === "state" || a.kind === "other") continue;
      if (a.name === meta.idColumn || system.includes(a.name) || skip.includes(a.name)) continue;
      if (a.kind === "lookup") {
        const key = `_${a.name}_value`;
        const target = source[key + TARGET];
        if (!source[key] || !target) continue;
        const nav = source[key + NAVIGATION] ?? (await this.navigation(meta.name, a.name, target));
        payload[`${nav}@odata.bind`] = `/${(await this.basics(target)).set}(${source[key]})`;
      } else if (source[a.name] != null) {
        payload[a.name] = source[a.name];
      }
    }
    if (typeof payload[meta.nameColumn] === "string") payload[meta.nameColumn] = copyName(payload[meta.nameColumn] as string);
    const created: any = await this.ctx().webAPI.createRecord(meta.name, payload);
    return cleanId(created.id?.guid ?? created.id);
  }

  async notes(id: string): Promise<Note[]> {
    const r = await this.ctx().webAPI.retrieveMultipleRecords(
      "annotation",
      `?$select=notetext,subject,filename,createdon,_createdby_value&$filter=_objectid_value eq ${cleanId(id)}&$orderby=createdon desc&$top=20`,
    );
    return r.entities.map((n: any) => ({
      id: n.annotationid,
      text: n.notetext ?? n.subject ?? "",
      file: n.filename ?? undefined,
      by: n["_createdby_value" + FORMATTED] ?? "",
      on: n["createdon" + FORMATTED] ?? "",
    }));
  }

  async addNote(meta: TableMeta, id: string, text: string): Promise<void> {
    await this.ctx().webAPI.createRecord("annotation", {
      notetext: text,
      [`objectid_${meta.name}@odata.bind`]: `/${meta.setName}(${cleanId(id)})`,
    });
  }

  /** Counts and sums over every record in the view, not just the loaded ones. `body` is view filter XML. */
  async totals(meta: TableMeta, body: string, distinct: boolean, group?: string, metric?: string): Promise<Totals> {
    const count =
      `<attribute name="${meta.idColumn}" alias="cvp_count" aggregate="countcolumn"${distinct ? ' distinct="true"' : ""}/>`;
    const sum = metric ? `<attribute name="${metric}" alias="cvp_sum" aggregate="sum"/>` : "";
    const by = group ? `<attribute name="${group}" alias="cvp_group" groupby="true"/>` : "";
    const xml = `<fetch aggregate="true"><entity name="${meta.name}">${count}${sum}${by}${body}</entity></fetch>`;
    const r = await this.ctx().webAPI.retrieveMultipleRecords(meta.name, `?fetchXml=${encodeURIComponent(xml)}`);
    const groups = new Map<string, { count: number; sum: number }>();
    let total = 0;
    r.entities.forEach((e: any) => {
      const n = Number(e.cvp_count ?? 0);
      total += n;
      groups.set(e.cvp_group == null ? "__none__" : String(e.cvp_group), { count: n, sum: Number(e.cvp_sum ?? 0) });
    });
    return { groups, count: total };
  }

  async pickLookup(meta: TableMeta, column: string): Promise<LookupRef | null> {
    const targets = column === "ownerid" ? ["systemuser", "team"] : await this.targets(meta.name, column);
    const picked: any[] = await (this.ctx() as any).utils.lookupObjects({
      entityTypes: targets,
      defaultEntityType: targets[0],
      allowMultiSelect: false,
    });
    const p = picked?.[0];
    return p ? { id: cleanId(p.id?.guid ?? p.id), entityName: p.entityType ?? p.etn, name: p.name } : null;
  }

  /** Table-level permission. Record-level access is checked by Dataverse on each save. */
  can(entity: string, action: "create" | "write" | "delete" | "assign"): boolean {
    try {
      const type = { create: 1, write: 3, delete: 4, assign: 5 }[action] as any;
      return (this.ctx() as any).utils.hasEntityPrivilege(entity, type, 0) !== false;
    } catch {
      return true;
    }
  }

  openForm(entityName: string, entityId?: string, options: Record<string, unknown> = {}): Promise<any> {
    return Promise.resolve(this.ctx().navigation.openForm({ entityName, entityId, ...options } as any));
  }

  /** Opens a record, or a blank form, in a dialog and waits until it closes. `created` is the new
   *  record's id. `closed` is false if the host has no dialogs and the full form was opened instead. */
  async openDialog(entityName: string, entityId?: string): Promise<{ closed: boolean; created?: string }> {
    const navigation = (window as any).Xrm?.Navigation;
    const page = (this.ctx() as any).page;
    // On a form, a new record gets its link to the parent from the table's column mappings.
    const createFromEntity =
      !entityId && page?.entityId ? { entityType: page.entityTypeName, id: cleanId(page.entityId) } : undefined;
    if (navigation?.navigateTo) {
      try {
        const r = await navigation.navigateTo(
          { pageType: "entityrecord", entityName, entityId, createFromEntity },
          { target: 2, position: 1, width: { value: 70, unit: "%" }, height: { value: 80, unit: "%" } },
        );
        const id = r?.savedEntityReference?.[0]?.id;
        return { closed: true, created: id && cleanId(id) };
      } catch (e) {
        console.warn("[Card View PCF] record dialog failed, opening the full form instead", e);
      }
    }
    await this.openForm(entityName, entityId, createFromEntity && { createFromEntity });
    return { closed: false };
  }

  /** Main grid pages only. A subgrid's view is chosen by the form. */
  canSwitchView(): boolean {
    return !!(window as any).Xrm?.Navigation?.navigateTo && !(this.ctx() as any).page?.entityId;
  }

  switchView(entityName: string, view: ViewInfo): Promise<void> {
    return (window as any).Xrm.Navigation.navigateTo({ pageType: "entitylist", entityName, viewId: view.id, viewType: view.type });
  }
}
