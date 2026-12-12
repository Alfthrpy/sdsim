import type { ReactElement } from "react";

const base = {
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  focusable: false,
};

const make = (d: ReactElement) => (): ReactElement => <svg {...base}>{d}</svg>;

export const IPlay = (): ReactElement => (
  <svg {...base}>
    <path d="M7 5v14l11-7z" fill="currentColor" stroke="none" />
  </svg>
);
export const IPause = make(
  <>
    <path d="M8 5v14" />
    <path d="M16 5v14" />
  </>,
);
export const IRestart = make(
  <>
    <path d="M4 12a8 8 0 1 0 2.3-5.7" />
    <path d="M4 4v4h4" />
  </>,
);
export const ILeft = make(<path d="M15 6l-6 6 6 6" />);
export const IRight = make(<path d="M9 6l6 6-6 6" />);
export const IArrow = make(
  <>
    <path d="M5 12h14" />
    <path d="M13 6l6 6-6 6" />
  </>,
);
export const ICheck = make(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const ICross = make(
  <>
    <path d="M6 6l12 12" />
    <path d="M18 6L6 18" />
  </>,
);
export const IMenu = make(
  <>
    <path d="M4 7h16" />
    <path d="M4 12h16" />
    <path d="M4 17h16" />
  </>,
);
export const IBulb = make(
  <>
    <path d="M9 18h6" />
    <path d="M10 21h4" />
    <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" />
  </>,
);
export const ILock = make(
  <>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </>,
);
export const IHome = make(
  <>
    <path d="M4 11l8-6 8 6" />
    <path d="M6 10v9h12v-9" />
  </>,
);
export const IBars = make(
  <>
    <path d="M6 19v-6" />
    <path d="M12 19V7" />
    <path d="M18 19v-9" />
  </>,
);
