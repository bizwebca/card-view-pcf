import * as React from "react";
import { Button, createDarkTheme, createLightTheme, FluentProvider, type BrandVariants } from "@fluentui/react-components";
import type { IInputs } from "../generated/ManifestTypes";
import type { Settings, TableMeta } from "../services/types";
import { Dataverse, errorText } from "../services/dataverse";
import { mergeProperties, resolveSettings } from "../services/settings";
import { BoardSkeleton, Message } from "./Bits";
import type { Translate } from "./ui";
import { Workspace } from "./Workspace";

const PURPLE: BrandVariants = {
  10: "#06020f", 20: "#1a0b36", 30: "#2b1059", 40: "#391575", 50: "#471c8f", 60: "#5524a8", 70: "#632ebf", 80: "#6d38d1",
  90: "#7c4ddb", 100: "#8b62e3", 110: "#9a77ea", 120: "#a98cf0", 130: "#b8a1f5", 140: "#c8b6f9", 150: "#d7cbfc", 160: "#e8e0fe",
};
const LIGHT = createLightTheme(PURPLE);
const DARK = { ...createDarkTheme(PURPLE), colorBrandForeground1: PURPLE[120], colorBrandForeground2: PURPLE[130], colorBrandForegroundLink: PURPLE[120], colorBrandForegroundLinkHover: PURPLE[140] };

// Inline on purpose: Fluent copies the provider's class names onto its popups, so a full-size class
// here would cover the whole page whenever a menu opens.
const ROOT_STYLE: React.CSSProperties = {
  height: "100%",
  maxHeight: "100vh",
  minHeight: 380,
  width: "100%",
  background: "transparent",
  // Keeps the board's own layers from painting over the host's dialogs.
  isolation: "isolate",
};

/** Loads the table definition and works out the settings. Dynamics calls updateView for many small
 *  reasons, so both keep their identity until something they depend on really changes. */
export const App: React.FC<{ context: ComponentFramework.Context<IInputs> }> = ({ context }) => {
  const latest = React.useRef(context);
  latest.current = context;
  const dataverse = React.useMemo(() => new Dataverse(() => latest.current), []);
  const t = React.useCallback<Translate>((key, ...args) => {
    const text = latest.current.resources.getString(key) || key;
    return args.reduce<string>((s, a, i) => s.split(`{${i}}`).join(String(a)), text);
  }, []);

  const { parameters } = context;
  const dataset = parameters.records;
  const entity = dataset?.getTargetEntityType?.() ?? "";

  const [meta, setMeta] = React.useState<TableMeta | null>(null);
  const [error, setError] = React.useState("");
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (!entity) return;
    let live = true;
    setError("");
    dataverse
      .table(entity)
      .then((m) => (live && setMeta(m), null))
      .catch((e) => live && setError(errorText(e)));
    return () => {
      live = false;
    };
  }, [entity, attempt, dataverse]);

  const properties = Object.fromEntries(
    Object.entries(parameters).filter(([k]) => k !== "records").map(([k, v]) => [k, (v as { raw?: unknown })?.raw ?? null]),
  );
  const propertyKey = JSON.stringify(properties);
  const { raw, error: jsonError } = React.useMemo(() => mergeProperties(properties), [propertyKey]);
  const ready = meta?.name === entity && (dataset.columns?.length ?? 0) > 0;
  const settingsKey = ready ? JSON.stringify(resolveSettings(raw, meta!, dataset.columns as any[])) : "";
  const settings = React.useMemo<Settings | null>(() => (settingsKey ? JSON.parse(settingsKey) : null), [settingsKey]);

  const mode = String(raw.themeMode ?? "auto");
  const dark = mode === "dark" || (mode !== "light" && !!(context as any).fluentDesignLanguage?.isDarkTheme);

  const warnings = React.useMemo(
    () => [
      ...(jsonError ? [t("BadJson", jsonError)] : []),
      ...(settings?.unknownColumns.length ? [t("UnknownColumns", settings.unknownColumns.join(", "))] : []),
      ...(settings && !settings.groupColumn ? [t("NoGroupColumn")] : []),
    ],
    [jsonError, settings, t],
  );

  const content = () => {
    if (!entity) return <Message icon="info" title={t("NotBound")} />;
    if (error) {
      return (
        <Message icon="warning" title={t("LoadFailed")} body={error}>
          <Button appearance="primary" onClick={() => setAttempt((a) => a + 1)}>{t("Retry")}</Button>
        </Message>
      );
    }
    if (!settings) return <BoardSkeleton label={t("Loading")} />;
    if (!settings.groupColumn) return <Message icon="info" title={warnings[0]} />;
    const viewId = (dataset as any).getViewId?.() ?? "";
    return (
      <Workspace key={`${entity}:${viewId}`} context={context} dataverse={dataverse} meta={meta!} settings={settings} warnings={warnings} t={t} />
    );
  };

  return <FluentProvider theme={dark ? DARK : LIGHT} style={ROOT_STYLE}>{content()}</FluentProvider>;
};
