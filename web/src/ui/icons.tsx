/** Chalk's own drawings, in the weight and proportions of the system's. */
const line = {
  plus: 'M12 4.5v15M4.5 12h15',
  minus: 'M4.5 12h15',
  left: 'M15 4.5 7.5 12l7.5 7.5',
  right: 'M9 4.5 16.5 12 9 19.5',
  upDown: 'm8 9 4-4 4 4M8 15l4 4 4-4',
  arrowRight: 'M4 12h16M13.5 5.5 20 12l-6.5 6.5',
  newRow: 'M19.5 5v6a3 3 0 0 1-3 3H5M9.5 9.5 5 14l4.5 4.5',
  search: 'M10.5 17.5a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM15.6 15.6l5 5',
  check: 'm5 12.5 4.8 5L19 6.5',
  grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2.2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 10.5h18',
  building: 'M4 20.5v-15a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M14 9.5h5a1 1 0 0 1 1 1v10M2.5 20.5h19M7.5 8.5h3M7.5 12h3M7.5 15.5h3M17 13.5v.01M17 17v.01',
  gear: 'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM10.6 3h2.8l.5 2.4 1.7.7 2-1.4 2 2-1.4 2 .7 1.7 2.4.5v2.8l-2.4.5-.7 1.7 1.4 2-2 2-2-1.4-1.7.7-.5 2.4h-2.8l-.5-2.4-1.7-.7-2 1.4-2-2 1.4-2-.7-1.7L3 13.4v-2.8l2.4-.5.7-1.7-1.4-2 2-2 2 1.4 1.7-.7Z',
  pencil: 'm4 20 1-4.2L16.2 4.6a1.8 1.8 0 0 1 2.6 0l.6.6a1.8 1.8 0 0 1 0 2.6L8.2 19ZM14 6.8l3.2 3.2',
  goal: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM12 2v5M12 17v5M2 12h5M17 12h5',
  ruler: 'M2.8 8h18.4v8H2.8zM6.5 8v3M10.2 8v4M13.8 8v3M17.5 8v4',
  swap: 'M20 8H5M8.5 4 4.5 8l4 4M4 16h15M15.5 12l4 4-4 4',
  trash: 'M4.5 6.5h15M9.5 6.5V4.8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.7M6.2 6.5l.8 12a1.6 1.6 0 0 0 1.6 1.5h6.8a1.6 1.6 0 0 0 1.6-1.5l.8-12M10 10.5l.2 5.5M14 10.5l-.2 5.5',
  stack: 'm12 3 9 4.5-9 4.5-9-4.5ZM3.5 12 12 16.3l8.5-4.3M3.5 16.3 12 20.6l8.5-4.3',
  backspace: 'M8.3 5.5h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-11L2.5 12ZM11.5 9.5l5 5M16.5 9.5l-5 5',
  share: 'M12 15V3.5M8 7l4-3.8L16 7M8 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-2',
  restore: 'M12 3.5V15M8 11.5l4 3.8 4-3.8M8 8.5H6A1.5 1.5 0 0 0 4.5 10v9A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 18 8.5h-2',
  tray: 'M3 13.5 5.8 5.7A1.5 1.5 0 0 1 7.2 4.7h9.6a1.5 1.5 0 0 1 1.4 1L21 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18ZM3 13.5h5a4 4 0 0 0 8 0h5',
  merge: 'M6 3.5v4c0 3 6 4 6 8v5M18 3.5v4c0 3-6 4-6 8M8.5 17.5l3.5 3.5 3.5-3.5',
  archive: 'M3.5 4.5h17v4h-17zM5 8.5v9A2 2 0 0 0 7 19.5h10a2 2 0 0 0 2-2v-9M9.5 12.5h5',
  handle: 'M4 8h16M4 12h16M4 16h16',
  warning: 'M12 4 2.8 19.5h18.4ZM12 10v4.5M12 17v.01',
  person: 'M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4.5 20.5c0-3.8 3.3-6 7.5-6s7.5 2.2 7.5 6Z',
  signOut: 'M13.5 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20h7M10 12h11M17.5 8l4 4-4 4',
  more: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM7.9 12v.01M12 12v.01M16.1 12v.01',
} as const;
/** Discs with a mark cut out of them. */
const filled = {
  clear: 'm8.7 8.7 6.6 6.6M15.3 8.7l-6.6 6.6',
  checked: 'm7.5 12.3 3.2 3.3L16.5 8.8',
  remove: 'M7.5 12h9',
  add: 'M12 7.5v9M7.5 12h9',
  moreFilled: 'M8 12v.01M12 12v.01M16 12v.01',
} as const;
export type IconName = keyof typeof line | keyof typeof filled;

export function Icon({ name, class: className = '' }: { name: IconName; class?: string }) {
  const isFilled = name in filled;
  return (
    <svg class={`icon ${isFilled ? 'icon-filled' : ''} ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      {isFilled && <circle cx="12" cy="12" r="10" />}
      <path d={isFilled ? filled[name as keyof typeof filled] : line[name as keyof typeof line]} />
    </svg>
  );
}
