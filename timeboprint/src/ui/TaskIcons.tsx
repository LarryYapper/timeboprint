import type { ReactNode } from 'react';

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function PaperclipIcon() {
  return (
    <Svg>
      <path d="M13.2 7.3L7.5 13a3.5 3.5 0 0 1-5-5l6-6a2.3 2.3 0 0 1 3.3 3.3l-6 6a1.15 1.15 0 0 1-1.6-1.6l5.3-5.3" />
    </Svg>
  );
}

export function ScheduleIcon() {
  return (
    <Svg>
      <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
      <path d="M8 5.8v4.4M5.8 8h4.4" />
    </Svg>
  );
}

export function TomorrowIcon() {
  return (
    <Svg>
      <path d="M2.5 8h8M7.5 4.5L11 8l-3.5 3.5M13.5 3.5v9" />
    </Svg>
  );
}

export function UnscheduleIcon() {
  return (
    <Svg>
      <path d="M6 4.5L2.5 8 6 11.5M3 8h7a3.5 3.5 0 0 1 0 7H8.5" />
    </Svg>
  );
}

export function HideIcon() {
  return (
    <Svg>
      <path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4z" />
      <path d="M2.5 13.5l11-11" />
    </Svg>
  );
}

export function TrashIcon() {
  return (
    <Svg>
      <path d="M2.5 4.5h11M6 2.5h4M5.5 7v5M10.5 7v5M3.5 4.5l.7 8.5a1 1 0 0 0 1 .9h5.6a1 1 0 0 0 1-.9l.7-8.5" />
    </Svg>
  );
}

export function CheckIcon() {
  return (
    <Svg>
      <path d="M3 8.5l3.2 3.2L13 4.8" />
    </Svg>
  );
}

export function EditIcon() {
  return (
    <Svg>
      <path d="M11.2 2.8l2 2L5.5 12.5H3.5v-2l7.7-7.7z" />
    </Svg>
  );
}

function ReschedSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function TodayDotIcon() {
  return (
    <ReschedSvg>
      <rect x="3" y="4" width="14" height="13" rx="2" />
      <path d="M7 2.5v3M13 2.5v3M3 8h14" />
      <circle cx="10" cy="12.5" r="1.6" fill="currentColor" stroke="none" />
    </ReschedSvg>
  );
}

export function SunIcon() {
  return (
    <ReschedSvg>
      <circle cx="10" cy="10" r="3.3" />
      <path d="M10 2.4v2.1M10 15.5v2.1M2.4 10h2.1M15.5 10h2.1M4.6 4.6l1.5 1.5M13.9 13.9l1.5 1.5M15.4 4.6l-1.5 1.5M6.1 13.9l-1.5 1.5" />
    </ReschedSvg>
  );
}

export function CouchIcon() {
  return (
    <ReschedSvg>
      <path d="M5 9V6.5A1.5 1.5 0 0 1 6.5 5h7A1.5 1.5 0 0 1 15 6.5V9" />
      <path d="M3.5 9A1.5 1.5 0 0 0 2 10.5v3A1.5 1.5 0 0 0 3.5 15h13a1.5 1.5 0 0 0 1.5-1.5v-3A1.5 1.5 0 0 0 16.5 9A1.5 1.5 0 0 0 15 10.5V12H5v-1.5A1.5 1.5 0 0 0 3.5 9z" />
      <path d="M4.5 15v1.8M15.5 15v1.8" />
    </ReschedSvg>
  );
}

export function BriefcaseIcon() {
  return (
    <ReschedSvg>
      <rect x="2.5" y="6.5" width="15" height="10" rx="1.8" />
      <path d="M7.2 6.5V4.8A1.3 1.3 0 0 1 8.5 3.5h3a1.3 1.3 0 0 1 1.3 1.3v1.7" />
      <path d="M2.5 11.2h15M10 10v2.4" />
    </ReschedSvg>
  );
}

export function NoDateIcon() {
  return (
    <ReschedSvg>
      <circle cx="10" cy="10" r="6.3" />
      <path d="M5.5 14.5l9-9" />
    </ReschedSvg>
  );
}

function ToolbarSvg({ size = 15, children }: { size?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function BookIcon() {
  return (
    <ToolbarSvg>
      <path d="M2.5 3.5h4.2c.7 0 1.3.5 1.3 1.2v8.1c0-.5-.6-.9-1.3-.9H2.5V3.5z" />
      <path d="M13.5 3.5H9.3c-.7 0-1.3.5-1.3 1.2v8.1c0-.5.6-.9 1.3-.9h4.2V3.5z" />
    </ToolbarSvg>
  );
}

export function TvIcon() {
  return (
    <ToolbarSvg>
      <rect x="2" y="4.2" width="12" height="8.6" rx="1.6" />
      <path d="M5.5 2L8 4.2L10.5 2M6 14.3h4" />
    </ToolbarSvg>
  );
}

export function FilmIcon() {
  return (
    <ToolbarSvg>
      <rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.4" />
      <path d="M5 2.8v10.4M11 2.8v10.4M2.2 6.2H5M2.2 9.8H5M11 6.2h2.8M11 9.8h2.8" />
    </ToolbarSvg>
  );
}

export function CalendarSyncIcon() {
  return (
    <ToolbarSvg>
      <rect x="2.2" y="3.2" width="11.6" height="10.5" rx="1.6" />
      <path d="M5.2 2v2.4M10.8 2v2.4M2.2 6.5h11.6" />
      <path d="M5.5 9.5h1.5M9 9.5h1.5M5.5 11.7h1.5" />
    </ToolbarSvg>
  );
}

export function TodoistIcon() {
  return (
    <ToolbarSvg>
      <rect x="2.2" y="2.5" width="11.6" height="11" rx="2.2" />
      <path d="M4.8 6l2 1.2L11.2 5M4.8 9.7l2 1.2L11.2 8.7" />
    </ToolbarSvg>
  );
}

export function PrinterIcon() {
  return (
    <ToolbarSvg>
      <path d="M4.5 5.5V2.5h7v3" />
      <rect x="2.2" y="5.5" width="11.6" height="5.5" rx="1.2" />
      <rect x="4.5" y="9" width="7" height="4.5" fill="var(--paper, #fff)" />
      <path d="M4.5 9h7v4.5h-7z" />
    </ToolbarSvg>
  );
}

export function SettingsIcon() {
  return (
    <ToolbarSvg>
      <circle cx="8" cy="8" r="2.1" />
      <path d="M6.9 2h2.2l.4 1.5a4.6 4.6 0 0 1 1.2.7l1.5-.5 1.1 1.9-1.1 1.1c.1.4.2.9.2 1.3s-.1.9-.2 1.3l1.1 1.1-1.1 1.9-1.5-.5c-.4.3-.8.5-1.2.7L9.1 14H6.9l-.4-1.5a4.6 4.6 0 0 1-1.2-.7l-1.5.5-1.1-1.9 1.1-1.1a4.7 4.7 0 0 1 0-2.6L2.7 5.6l1.1-1.9 1.5.5c.4-.3.8-.5 1.2-.7L6.9 2Z" />
    </ToolbarSvg>
  );
}

export function BreakIcon() {
  return (
    <ToolbarSvg size={13}>
      <path d="M3 6.5h7.5v3.2a3.2 3.2 0 0 1-3.2 3.2H6.2A3.2 3.2 0 0 1 3 9.7V6.5z" />
      <path d="M10.5 7.2h1.3a1.4 1.4 0 0 1 0 2.8h-1.3M5 2.5v2M8 2.5v2" />
    </ToolbarSvg>
  );
}

export function SnackIcon() {
  return (
    <ToolbarSvg size={13}>
      <path d="M8 5.2c1.8-.3 3.8.8 3.8 3.3 0 2.7-1.6 4.7-3 4.7-.5 0-.8-.2-1.1-.2s-.6.2-1.1.2c-1.4 0-3-2-3-4.7 0-2.5 2-3.6 3.8-3.3z" />
      <path d="M8 5.2c0-1.4.8-2.4 2-2.7" />
    </ToolbarSvg>
  );
}

export function SunriseIcon() {
  return (
    <ToolbarSvg>
      <path d="M8 2.2v2.4M6.2 3.8L8 2.1l1.8 1.7" />
      <path d="M3 11.4a5 5 0 0 1 10 0" />
      <path d="M1.8 11.4h12.4M4 13.6h8" />
    </ToolbarSvg>
  );
}

export function PlusIcon({ size = 15 }: { size?: number }) {
  return (
    <ToolbarSvg size={size}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </ToolbarSvg>
  );
}

export function GridDayIcon() {
  return (
    <ToolbarSvg size={18}>
      <rect x="2.2" y="2.5" width="11.6" height="11" rx="1.6" />
      <path d="M5.6 2.5v11M2.2 6.2h11.6M2.2 9.8h11.6" />
    </ToolbarSvg>
  );
}

export function TasksListIcon() {
  return (
    <ToolbarSvg size={18}>
      <circle cx="3.8" cy="4.8" r="1.2" />
      <circle cx="3.8" cy="8.2" r="1.2" />
      <circle cx="3.8" cy="11.6" r="1.2" />
      <path d="M7 4.8h6.5M7 8.2h6.5M7 11.6h4.8" />
    </ToolbarSvg>
  );
}

export function MediaSummaryIcon() {
  return (
    <ToolbarSvg size={18}>
      <rect x="2.2" y="3" width="5.2" height="10" rx="1.1" />
      <rect x="9" y="3" width="4.8" height="4.4" rx="1.1" />
      <rect x="9" y="8.6" width="4.8" height="4.4" rx="1.1" />
    </ToolbarSvg>
  );
}

export function DisplayModeIcon() {
  return (
    <ToolbarSvg>
      <rect x="1.8" y="2.8" width="12.4" height="8.6" rx="1.6" />
      <path d="M5.5 13.6h5M8 11.4v2.2" />
      <path d="M4.5 7.1h4.6" strokeWidth="1.8" />
    </ToolbarSvg>
  );
}
