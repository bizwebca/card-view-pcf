import * as React from "react";
import type { CardAction, Density, Lane, LookupRef, Row, Settings, TableMeta } from "../services/types";
import type { RowFlags } from "../services/values";

export type Translate = (key: string, ...args: (string | number)[]) => string;

/** What cards, rows and panels need to draw themselves. Stable between renders, so cards can be memoized. */
export interface Ui {
  t: Translate;
  meta: TableMeta;
  settings: Settings;
  lanes: Lane[];
  groupColumn: string;
  density: Density;
  now: Date;
  /** What this user may do, combining the admin's switches with table permissions. */
  can: { create: boolean; edit: boolean; delete: boolean; clone: boolean; assign: boolean; bulk: boolean; move: boolean };
  flags: (row: Row) => RowFlags;
  act: (action: CardAction, row: Row) => void;
  move: (row: Row, lane: Lane) => void;
  toggleSelect: (id: string, range?: boolean) => void;
  openLookup: (ref: LookupRef) => void;
}

export const UiContext = React.createContext<Ui>(null as unknown as Ui);
export const useUi = (): Ui => React.useContext(UiContext);

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
  action?: { label: string; run: () => void };
}
