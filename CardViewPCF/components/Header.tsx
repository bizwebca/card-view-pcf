import * as React from "react";
import {
  Button,
  Menu,
  MenuDivider,
  MenuGroup,
  MenuGroupHeader,
  MenuItem,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Tab,
  TabList,
  Tooltip,
} from "@fluentui/react-components";
import type { Attr, Layout } from "../services/types";
import type { ViewInfo } from "../services/dataverse";
import { Icon, type IconName } from "./icons";
import { useUi } from "./ui";

export interface HeaderProps {
  viewName: string;
  viewId?: string;
  views: ViewInfo[];
  canSwitch: boolean;
  onView: (v: ViewInfo) => void;
  onNew: () => void;
  onQuickNew?: () => void;
  onRefresh: () => void;
  onHelp: () => void;
  loading: boolean;
  layout: Layout;
  layouts: Layout[];
  onLayout: (l: Layout) => void;
  groupFields: Attr[];
  multiFields: Attr[];
  onGroup: (column: string) => void;
  onFullScreen: () => void;
  settingsButton: React.ReactNode;
}

const LAYOUT_ICONS: Record<Layout, IconName> = { board: "board", cards: "cards", list: "list", timeline: "timeline" };

export const Header: React.FC<HeaderProps> = (p) => {
  const { t, meta, can, groupColumn } = useUi();
  const group = meta.attrs[groupColumn];
  const kind = group && (group.kind === "status" || group.kind === "state" ? "KindStatus" : group.kind === "boolean" ? "KindYesNo" : group.kind === "lookup" ? "KindLookup" : "KindChoice");
  const system = p.views.filter((v) => v.type === "savedquery");
  const personal = p.views.filter((v) => v.type === "userquery");
  return (
    <header className="cvp-header">
      <div className="cvp-header__top">
        <span className="cvp-tile"><Icon name="table" size={20} /></span>
        <div className="cvp-header__names">
          <h1>{meta.pluralLabel}</h1>
          {p.canSwitch && p.views.length > 0 ? (
            <Menu checkedValues={{ view: p.viewId ? [p.viewId] : [] }}>
              <MenuTrigger disableButtonEnhancement>
                <button type="button" className="cvp-viewname" aria-label={t("SwitchView", p.viewName)}>
                  <span className="cvp-ellipsis">{p.viewName}</span> <Icon name="chevronDown" size={12} />
                </button>
              </MenuTrigger>
              <MenuPopover className="cvp-menu">
                <MenuList>
                  {[[t("SystemViews"), system], [t("PersonalViews"), personal]].map(([name, list]) =>
                    (list as ViewInfo[]).length > 0 && (
                      <MenuGroup key={name as string}>
                        <MenuGroupHeader>{name as string}</MenuGroupHeader>
                        {(list as ViewInfo[]).map((v) => (
                          <MenuItemRadio key={v.id} name="view" value={v.id} onClick={() => p.onView(v)}>{v.name}</MenuItemRadio>
                        ))}
                      </MenuGroup>
                    ),
                  )}
                </MenuList>
              </MenuPopover>
            </Menu>
          ) : (
            <span className="cvp-viewname">{p.viewName}</span>
          )}
        </div>
        <div className="cvp-header__actions">
          {can.create && (
            <Button appearance="primary" icon={<Icon name="plus" />} onClick={p.onNew}>{t("New", meta.label)}</Button>
          )}
          <Button icon={<Icon name="refresh" />} onClick={p.onRefresh} disabled={p.loading}>{t("Refresh")}</Button>
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" icon={<Icon name="more" />} aria-label={t("MoreActions")} />
            </MenuTrigger>
            <MenuPopover className="cvp-menu">
              <MenuList>
                {p.onQuickNew && <MenuItem icon={<Icon name="plus" />} onClick={p.onQuickNew}>{t("QuickCreate")}</MenuItem>}
                {p.onQuickNew && <MenuDivider />}
                <MenuItem icon={<Icon name="info" />} onClick={p.onHelp}>{t("Shortcuts")}</MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>
      </div>
      <div className="cvp-header__tabs">
        <TabList size="small" selectedValue={p.layout} onTabSelect={(_, d) => p.onLayout(d.value as Layout)}>
          {p.layouts.map((l) => <Tab key={l} value={l} icon={<Icon name={LAYOUT_ICONS[l]} />}>{t(`Layout_${l}`)}</Tab>)}
        </TabList>
        <div className="cvp-header__view">
          <Menu checkedValues={{ group: [groupColumn] }}>
            <MenuTrigger disableButtonEnhancement>
              <Button size="small" iconPosition="after" icon={<Icon name="chevronDown" size={12} />}>
                {t("GroupBy")}: <b>{group?.label}</b>{kind && <span className="cvp-muted"> ({t(kind)})</span>}
              </Button>
            </MenuTrigger>
            <MenuPopover className="cvp-menu">
              <MenuList>
                {p.groupFields.map((a) => (
                  <MenuItemRadio key={a.name} name="group" value={a.name} onClick={() => p.onGroup(a.name)}>{a.label}</MenuItemRadio>
                ))}
                {p.multiFields.map((a) => (
                  <MenuItem key={a.name} disabled>{t("MultiNotSupported", a.label)}</MenuItem>
                ))}
              </MenuList>
            </MenuPopover>
          </Menu>
          {p.settingsButton}
          <Tooltip content={t("FullScreen")} relationship="label">
            <Button size="small" appearance="subtle" icon={<Icon name="expand" />} onClick={p.onFullScreen} />
          </Tooltip>
        </div>
      </div>
    </header>
  );
};
