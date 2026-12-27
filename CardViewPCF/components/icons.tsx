import * as React from "react";

const PATHS = {
  table: "M3 4h14v12H3zM3 8h14M8 8v8",
  plus: "M10 4v12M4 10h12",
  refresh: "M16 10a6 6 0 1 1-1.8-4.3M16 3v3.5h-3.5",
  more: "M4.5 10h.01M10 10h.01M15.5 10h.01",
  chevronDown: "M5 8l5 5 5-5",
  chevronRight: "M8 5l5 5-5 5",
  chevronLeft: "M12 5l-5 5 5 5",
  up: "M10 16V4M5 9l5-5 5 5",
  down: "M10 4v12M5 11l5 5 5-5",
  search: "M9 3.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM13 13l4 4",
  filter: "M3 5h14M6 10h8M8.5 15h3",
  close: "M5 5l10 10M15 5L5 15",
  expand: "M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6",
  settings: "M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4",
  info: "M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM10 9v5M10 6.5h.01",
  calendar: "M3.5 5h13v11.5h-13zM3.5 8.5h13M7 3v3.5M13 3v3.5",
  person: "M10 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM4 17c.6-3 3-4.5 6-4.5s5.400 1.500 6 4.500",
  money: "M13.500 6.500C12.800 5.500 11.500 5 10 5c-2 0-3.500 1-3.500 2.500 0 3.500 7 1.500 7 5 0 1.500-1.500 2.500-3.500 2.500-1.600 0-3-.6-3.700-1.700M10 3v14",
  flag: "M5 17V3.500h10l-2.500 3.500L15 10.500H5",
  warning: "M10 3l7.500 13.500h-15zM10 8.500v3.500M10 14.300h.01",
  clock: "M10 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM10 6v4.300l3 1.700",
  check: "M4 10.500l4 4 8-9",
  edit: "M4 16l.8-3.500L13.500 3.800l2.700 2.700L7.500 15.200zM11.800 5.500l2.700 2.700",
  open: "M11 3.500h5.500V9M16.500 3.500L9 11M14 11.500v5H3.500V6h5",
  eye: "M2 10s3-5.500 8-5.500 8 5.500 8 5.500-3 5.500-8 5.500S2 10 2 10zM10 7.800a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400z",
  note: "M4 3.500h12V12l-4.500 4.500H4zM16 12h-4.500v4.500M7 7h6M7 10h4",
  copy: "M7 7h9.500v9.500H7zM13 7V3.500H3.500V13H7",
  trash: "M4 5.500h12M8 5.500V3.500h4v2M5.500 5.500l.7 11h7.600l.7-11M8.500 8.500v5M11.500 8.500v5",
  board: "M3 4h4v12H3zM8 4h4v8H8zM13 4h4v10h-4z",
  cards: "M3 4h6v5H3zM11 4h6v5h-6zM3 11h6v5H3zM11 11h6v5h-6z",
  list: "M3 5h14M3 10h14M3 15h14",
  timeline: "M4 3v14M4 5h9M4 10h12M4 15h6",
  link: "M8.500 11.500l3-3M9 6l1.500-1.500a3.500 3.500 0 0 1 5 5L14 11M11 14l-1.500 1.500a3.500 3.500 0 0 1-5-5L6 9",
  dot: "M10 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
};

export type IconName = keyof typeof PATHS;

export const Icon: React.FC<{ name: IconName; size?: number }> = ({ name, size = 16 }) => (
  <svg
    className="cvp-icon"
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth={name === "more" ? 2.6 : 1.5}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path d={PATHS[name]} />
  </svg>
);
