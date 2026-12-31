/**
 * The handful of icons the interface uses, inline.
 *
 * Inline rather than from a library: three glyphs do not justify a dependency,
 * and drawn at the same size and stroke they sit together properly.
 *
 * The drawing does not fill its square. Before the words of a button, a small
 * negative margin makes up for it, or the button looks wider on that side.
 */

import type { ReactNode } from 'react'

interface IconProps {
  className?: string
}

/** The stroke of the small sizes, in the 24-unit grid the icons are drawn
 * on. The usual 1.75 shrinks with the icon, and at 14 pixels and under it
 * is a hairline beside the text it sits with: these keep it at about 1.3
 * pixels, a little over what it is at 16. */
const SMALL_STROKES: [RegExp, number][] = [
  [/(?:^|\s)size-2\.5(?=\s|$)/, 3],
  [/(?:^|\s)size-3(?=\s|$)/, 2.5],
  [/(?:^|\s)size-3\.5(?=\s|$)/, 2.25],
]

function strokeFor(className: string) {
  return SMALL_STROKES.find(([size]) => size.test(className))?.[1] ?? 1.75
}

function Icon({ children, className = 'size-4' }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor(className)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {children}
    </svg>
  )
}

export function SunIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </Icon>
  )
}

export function MoonIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z" />
    </Icon>
  )
}

export function MonitorIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </Icon>
  )
}

export function TrashIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
    </Icon>
  )
}

export function KeyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.7 12.3 8.3-8.3M17 6l2 2M14 9l2 2" />
    </Icon>
  )
}

export function HomeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6 10v9h12v-9" />
    </Icon>
  )
}

export function ChartIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 20v-6M12 20V5M19 20v-10" />
    </Icon>
  )
}

export function TableIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 9.5h18M3 15h18M9.5 4v16" />
    </Icon>
  )
}

export function TagIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12.5 3.5H5.5V10.5L14 19L20 13L12.5 3.5Z" />
      <circle cx="8.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
    </Icon>
  )
}

export function BuildingIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="3" width="10" height="18" />
      <path d="M15 8h4v13H9M8 7h1M11 7h1M8 10h1M11 10h1M8 13h1M11 13h1M8 16h1M11 16h1" />
    </Icon>
  )
}

export function BriefcaseIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="7.5" width="18" height="12" rx="1.5" />
      <path d="M8 7.5V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5M3 12.5h18" />
    </Icon>
  )
}

export function DeviceIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="2.5" y="5" width="19" height="12" rx="1.5" />
      <path d="M8 21h8" />
    </Icon>
  )
}

export function SearchIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m20 20-4.35-4.35" />
    </Icon>
  )
}

export function PlusIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  )
}

export function XIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Icon>
  )
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 15 6-6 6 6" />
    </Icon>
  )
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m6 9 6 6 6-6" />
    </Icon>
  )
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m15 18-6-6 6-6" />
    </Icon>
  )
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m9 18 6-6-6-6" />
    </Icon>
  )
}

export function CalendarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="5" width="18" height="16" rx="1.5" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </Icon>
  )
}

export function StarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.2 5.9-.8L12 3.5Z" />
    </Icon>
  )
}

export function ImageIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <path d="m21 15-5-5L5 21" />
    </Icon>
  )
}

export function UploadIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15M12 15V4M7.5 8.5 12 4l4.5 4.5" />
    </Icon>
  )
}

/** Saves a file to the device. */
export function DownloadIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15M12 4v11M7.5 10.5 12 15l4.5-4.5" />
    </Icon>
  )
}

export function CropIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14" />
    </Icon>
  )
}

export function CloudOffIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m3 3 18 18" />
      <path d="M6.2 6.2A6.5 6.5 0 0 0 7.5 19H17a4 4 0 0 0 1.3-.2" />
      <path d="M21.2 16.4A4 4 0 0 0 17.5 10.5h-.9A6.5 6.5 0 0 0 10.4 5" />
    </Icon>
  )
}

export function RefreshIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M20 12a8 8 0 1 1-2.3-5.7L20 8.6" />
      <path d="M20 4v4.6h-4.6" />
    </Icon>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 13l4 4L19 7" />
    </Icon>
  )
}

export function SignOutIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9M16 16l4-4-4-4M20 12H9" />
    </Icon>
  )
}

export function UserIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20c1.4-4 4-6 7.5-6s6.1 2 7.5 6" />
    </Icon>
  )
}

export function CameraIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.5" r="3.2" />
    </Icon>
  )
}

export function GridIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1" />
    </Icon>
  )
}

/** Two sections, one above the other: the grid's squares, joined by rows. */
export function SectionsIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="18" height="7.5" rx="1" />
      <rect x="3" y="13.5" width="18" height="7.5" rx="1" />
    </Icon>
  )
}

/** Two arrows, one down and one up: the order of a list. */
export function SortIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5" />
    </Icon>
  )
}

/** Which way an order runs: an arrow down beside three bars, short to long
 * (ascending) or long to short (descending). The bars flip over from one to
 * the other. */
export function SortDirectionIcon({ desc, ...props }: IconProps & { desc: boolean }) {
  return (
    <Icon {...props}>
      <path d="M7 4v16M3.5 16.5 7 20l3.5-3.5" />
      <g
        className={`origin-center transition-transform duration-200 ease-out [transform-box:fill-box] motion-reduce:transition-none ${desc ? '-scale-y-100' : ''}`}
      >
        <path d="M12 6h4M12 12h6.5M12 18h9" />
      </g>
    </Icon>
  )
}

/** Nine small squares: the grid with its smallest covers. */
export function GridSmallIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="4.5" height="4.5" rx="0.75" />
      <rect x="9.75" y="3" width="4.5" height="4.5" rx="0.75" />
      <rect x="16.5" y="3" width="4.5" height="4.5" rx="0.75" />
      <rect x="3" y="9.75" width="4.5" height="4.5" rx="0.75" />
      <rect x="9.75" y="9.75" width="4.5" height="4.5" rx="0.75" />
      <rect x="16.5" y="9.75" width="4.5" height="4.5" rx="0.75" />
      <rect x="3" y="16.5" width="4.5" height="4.5" rx="0.75" />
      <rect x="9.75" y="16.5" width="4.5" height="4.5" rx="0.75" />
      <rect x="16.5" y="16.5" width="4.5" height="4.5" rx="0.75" />
    </Icon>
  )
}

/** One large square: the grid with its largest covers. */
export function GridLargeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="3" width="18" height="18" rx="1.5" />
    </Icon>
  )
}

export function PencilIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 20l.9-4.2L15.8 5a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.2 19.1 4 20Z" />
    </Icon>
  )
}

/** An arrow up to a line: to the first place of a row. */
export function MoveFirstIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4.5 5v14M20 12H9M13.5 7.5 9 12l4.5 4.5" />
    </Icon>
  )
}

/** A two-pane layout: the standard "toggle sidebar" glyph most apps with a
 * collapsible left nav use. Always drawn the same way regardless of state
 * (see Sidebar's own pin/unpin button): the action it performs is what
 * changes, conveyed by its tooltip, not the icon itself. */
export function SidebarIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M10 4v16" />
    </Icon>
  )
}

/** A link that leaves the app, such as a company's page on IGDB. */
export function ExternalLinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </Icon>
  )
}

/** Shows what a password field holds (see Field). */
export function EyeIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </Icon>
  )
}

/** Hides it again. */
export function EyeOffIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6C4 8.3 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5" />
      <path d="M10 10a2.75 2.75 0 0 0 4 4" />
      <path d="M3 3l18 18" />
    </Icon>
  )
}

/** More about something, in its tooltip. */
/** A funnel: the filters of a list. */
export function FilterIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" />
    </Icon>
  )
}

/** "Aa", as the search box's exact match button draws it: matching the
 * text as written. Lettering rather than a drawing, at an icon's size. */
export function MatchCaseIcon({ className = '' }: IconProps) {
  return (
    <span aria-hidden="true" className={`inline-flex items-center justify-center text-[10px] font-semibold ${className}`}>
      Aa
    </span>
  )
}

/** Three sliders, each at its own setting: preferences. */
export function SlidersIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </Icon>
  )
}

/** A closed padlock: security. */
export function LockIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v2" />
    </Icon>
  )
}

/** A box with its lid on: kept copies, backups. */
export function ArchiveIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="3.5" y="4" width="17" height="4.5" rx="1" />
      <path d="M5 8.5v10A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-10M10 12.5h4" />
    </Icon>
  )
}

/** Something that needs fixing. */
export function WarningIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10.3 4.3 2.9 17.2A2 2 0 0 0 4.6 20h14.8a2 2 0 0 0 1.7-2.8L13.7 4.3a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4.5M12 17.25v.01" />
    </Icon>
  )
}

export function InfoIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.75v.01" />
    </Icon>
  )
}

/** A tip: something worth knowing about the app. */
export function BulbIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5A5.5 5.5 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6M10 21.5h4" />
    </Icon>
  )
}

/** The user guide. */
export function BookIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 6.75C10.2 5.3 7.8 4.5 4.5 4.5a1 1 0 0 0-1 1V17a1 1 0 0 0 1 1c3.3 0 5.7.8 7.5 2.25 1.8-1.45 4.2-2.25 7.5-2.25a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1c-3.3 0-5.7.8-7.5 2.25Z" />
      <path d="M12 6.75v13.5" />
    </Icon>
  )
}

/** Copies something to the clipboard. */
export function CopyIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </Icon>
  )
}

/** A link, to copy. */
export function LinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
    </Icon>
  )
}

/** The same link, taken off. */
export function UnlinkIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M3 3l18 18" />
      <path d="M13.9 6.6 15.2 5.34a4 4 0 0 1 5.66 5.66l-3 3" />
      <path d="M10.1 17.4 8.8 18.66A4 4 0 0 1 3.14 13l3-3" />
    </Icon>
  )
}

/** A whole page, opened in place of a panel. */
export function ExpandIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" />
    </Icon>
  )
}

/** More things to do: brings out a row's actions (see RowActions). */
export function MoreIcon(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="5" cy="12" r="1" fill="currentColor" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
      <circle cx="19" cy="12" r="1" fill="currentColor" />
    </Icon>
  )
}
