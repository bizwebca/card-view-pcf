import test from "node:test";
import assert from "node:assert/strict";
import {
  canMove, compactMoney, compareRows, dateFromInput, dateToInput, groupRows, inFlowOrder, laneKey, lanePatches, NO_VALUE, normalize, parseLookup,
  restorePatch, rowFlags,
} from "../CardViewPCF/services/values.ts";
import { buildGroup, matches, NO_FILTER, toFetch, toPcf } from "../CardViewPCF/services/filters.ts";
import { mergeProperties, resolveSettings } from "../CardViewPCF/services/settings.ts";
import { placeCard } from "../CardViewPCF/services/sorting.ts";
import type { Attr, Lane, Row, TableMeta } from "../CardViewPCF/services/types.ts";

const GUID = "11111111-AAAA-4111-8111-111111111111";
const attr = (name: string, kind: Attr["kind"], more: Partial<Attr> = {}): Attr => ({ name, label: name, kind, canUpdate: true, canCreate: true, ...more });
const meta: TableMeta = {
  name: "new_job", setName: "new_jobs", idColumn: "new_jobid", nameColumn: "new_name", label: "Job", pluralLabel: "Jobs",
  quickCreate: false, hasNotes: true, enforceTransitions: true,
  attrs: Object.fromEntries([
    attr("new_name", "text"), attr("ownerid", "lookup"), attr("new_client", "lookup"), attr("new_fee", "money"),
    attr("new_duedate", "date", { dateOnly: true }), attr("modifiedon", "date", { showTime: true }), attr("new_active", "boolean"),
    attr("new_priority", "choice", { options: [{ value: 1, label: "Low" }, { value: 2, label: "Urgent" }] }),
    attr("new_stage", "choice", { options: [{ value: 10, label: "A" }, { value: 20, label: "B" }] }),
    attr("new_tags", "multichoice"),
    attr("statecode", "state", { options: [{ value: 0, label: "Active" }, { value: 1, label: "Inactive" }] }),
    attr("statuscode", "status", { options: [{ value: 1, label: "Open", state: 0, transitions: [2] }, { value: 2, label: "Done", state: 1 }] }),
  ].map((a) => [a.name, a])),
};
const row = (id: string, v: Record<string, any>): Row => ({
  id, title: v.new_name ?? "", get: (c) => ({ raw: v[c] ?? null, text: v[c]?.name ?? (v[c] == null ? "" : String(v[c])) }),
});
const lane = (value: any, more: Partial<Lane> = {}): Lane => ({ key: String(value), value, label: String(value), color: "#000000", ...more });
const view = ["new_name", "new_client", "new_fee", "new_duedate", "new_priority", "new_stage", "new_tags"].map((name, order) => ({ name, order }));
const settings = resolveSettings({}, meta, view);
const now = new Date(2026, 2, 10, 12);

test("lookups, booleans, choices and blanks each find their column", () => {
  const ref = { id: { guid: GUID }, etn: "account", name: "Contoso" };
  assert.deepEqual(parseLookup([ref]), { id: GUID.toLowerCase(), entityName: "account", name: "Contoso" });
  for (const raw of [null, "text", 5, [ref, ref], []]) assert.equal(parseLookup(raw), null);
  assert.equal(laneKey(ref), GUID.toLowerCase());
  assert.equal(laneKey("1", meta.attrs.new_active), "true");
  assert.equal(laneKey(false, meta.attrs.new_active), "false");
  assert.equal(laneKey(null), NO_VALUE);
  const g = groupRows([row("a", { new_stage: 10 }), row("b", {})], [lane(10), { ...lane(null), key: NO_VALUE }], "new_stage", meta.attrs.new_stage);
  assert.deepEqual([g.get("10")!.length, g.get(NO_VALUE)!.length], [1, 1]);
});

test("settings are matched to any table, and none switches a field off", () => {
  assert.equal(settings.groupColumn, "statuscode");
  assert.deepEqual([settings.dueColumn, settings.priorityColumn, settings.metricColumn, settings.subtitleColumn], ["new_duedate", "new_priority", "new_fee", "new_client"]);
  assert.deepEqual(settings.highValues, ["2"]);
  assert.deepEqual(settings.cardColumns, ["new_stage", "new_tags"]);
  assert.equal(settings.allow.delete, true);
  const s = resolveSettings({ groupColumn: "new_stage", dueDateColumn: "none", metricColumn: "missing", pageSize: 9999, allowDelete: "no", groupColors: "10=#ff0000,20=red" }, meta, view);
  assert.deepEqual([s.groupColumn, s.dueColumn, s.pageSize, s.allow.delete], ["new_stage", undefined, 250, false]);
  assert.deepEqual([s.unknownColumns, s.groupColors], [["missing"], { "10": "#ff0000" }]);
});

test("JSON settings win, and bad JSON is reported instead of breaking the board", () => {
  assert.equal(mergeProperties({ pageSize: 50, configJson: '{"pageSize":80}' }).raw.pageSize, 80);
  assert.ok(mergeProperties({ pageSize: 50, configJson: "{oops" }).error);
});

test("status moves carry their status and follow the allowed transitions", () => {
  const open = lane(1, { state: 0, transitions: [2] });
  assert.deepEqual(lanePatches("statuscode", lane(2, { state: 1 }), meta).map((p) => [p.column, p.value]), [["statuscode", 2], ["statecode", 1]]);
  assert.equal(canMove(open, lane(2), meta), true);
  assert.equal(canMove(open, lane(3), meta), false);
  assert.equal(canMove(open, lane(3), { ...meta, enforceTransitions: false }), true);
});

test("the server filter, the totals filter and the loaded cards agree", () => {
  const f = { ...NO_FILTER, search: "50%", quick: ["overdue" as const], or: true, conditions: [
    { column: "new_priority", op: "in" as const, value: ["2"] }, { column: "new_fee", op: "ge" as const, value: "100" },
  ] };
  const g = buildGroup(f, settings, ["new_name"], GUID, now);
  const pcf = toPcf(g);
  assert.equal(pcf.filterOperator, 0);
  assert.deepEqual(pcf.conditions[0], { attributeName: "new_duedate", conditionOperator: 26, value: "2026-03-09" });
  assert.equal(pcf.filters[0].conditions[0].value, "%50[%]%");
  assert.equal(pcf.filters[1].filterOperator, 1);
  assert.match(toFetch(g), /operator="in"><value>2<\/value><\/condition>/);
  const base = { new_name: "Save 50% now", new_duedate: "2026-03-09", statecode: 0, new_priority: 1, new_fee: 100 };
  const hit = (v: object) => matches(g, row("a", { ...base, ...v }), meta, now);
  assert.deepEqual([hit({}), hit({ new_fee: 99 }), hit({ new_duedate: "2026-03-10" }), hit({ statecode: 1 }), hit({ new_name: "x" })], [true, false, false, false, false]);
  assert.match(toFetch({ items: [{ column: "a", op: "eq", value: `<"&'` }] }), /&lt;&quot;&amp;&apos;/);
});

test("a blank never matches 'is not', like in Dataverse", () => {
  const g = { items: [{ column: "new_stage", op: "ne" as const, value: "10" }] };
  assert.deepEqual([matches(g, row("a", {}), meta, now), matches(g, row("b", { new_stage: 20 }), meta, now)], [false, true]);
});

test("due, overdue, stale and closed records", () => {
  const f = (v: object) => rowFlags(row("a", { statecode: 0, modifiedon: "2026-03-10T08:00:00Z", ...v }), settings, meta, now);
  assert.equal(f({ new_duedate: "2026-03-10" }).dueIn, 0);
  assert.equal(f({ new_duedate: "2026-03-09" }).overdue, true);
  assert.equal(f({ new_duedate: "2026-03-09", statecode: 1 }).overdue, false);
  assert.equal(f({ modifiedon: "2026-01-01T00:00:00Z" }).staleDays! >= 60, true);
  assert.equal(f({ new_priority: 2 }).high, true);
});

test("dates keep their calendar day in every time zone, and undo restores them", () => {
  const day = meta.attrs.new_duedate;
  assert.equal(dateToInput("2026-03-01", day), "2026-03-01");
  assert.equal(dateFromInput("2026-03-01", day), "2026-03-01");
  const zoneless = attr("z", "date", { dateOnly: true, zoneless: true, showTime: true });
  assert.equal(dateFromInput(dateToInput("2026-03-01T09:30:00Z", zoneless), zoneless), "2026-03-01T09:30:00Z");
  const at = "2026-03-01T14:45:00.000Z";
  assert.equal(restorePatch(row("a", { modifiedon: at }), "modifiedon", meta.attrs.modifiedon).value, at);
  assert.equal(normalize("2026-03-01T14:45:00Z", meta.attrs.modifiedon), normalize(at, meta.attrs.modifiedon));
  assert.equal(restorePatch(row("a", { new_client: { id: { guid: GUID }, etn: "account", name: "C" } }), "new_client", meta.attrs.new_client).lookup?.entityName, "account");
});

test("sorting puts blanks last both ways", () => {
  const rows = [row("a", { new_fee: 5 }), row("b", {}), row("c", { new_fee: 40 })];
  const order = (desc: boolean) => [...rows].sort((a, b) => compareRows(a, b, { column: "new_fee", desc }, meta)).map((r) => r.id).join("");
  assert.deepEqual([order(false), order(true)], ["acb", "cab"]);
});

test("manual order uses the gap between neighbours, and renumbers when there is none", () => {
  const col = (...p: (number | undefined)[]) => p.map((position, i) => ({ id: "abc"[i], position }));
  const place = (c: ReturnType<typeof col>, i: number) => placeCard(c, i, "m").map((u) => `${u.id}${u.position}`).join();
  assert.equal(place(col(1000, 2000), 1), "m1500");
  assert.equal(place(col(1000, 2000), 0), "m0");
  assert.equal(place(col(1000, 2000), 2), "m3000");
  assert.equal(place([], 0), "m1000");
  assert.equal(place(col(undefined, undefined), 1), "a1000,m2000,b3000");
  assert.equal(place(col(5, 5.02), 1), "a1000,m2000,b3000");
  assert.equal(place(col(7, 7), 1), "a1000,m2000,b3000");
});

test("process stages follow the designer, and unknown stages go last", () => {
  const stages = ["C", "A", "B"].map((x) => ({ processstageid: x.toLowerCase().repeat(8) }));
  const ids = (d?: string | null) => inFlowOrder(stages, d).map((s) => s.processstageid[0]).join("");
  assert.deepEqual([ids('{"s":["AAAAAAAA","BBBBBBBB"]}'), ids(null)], ["abc", "cab"]);
});

test("short amounts keep the currency symbol where it was", () => {
  assert.match(compactMoney(4_280_000, "$1,250.00"), /^\$4[.,]28\s?M/i);
  assert.match(compactMoney(1500, "1.250,00 €"), /€$/);
});
