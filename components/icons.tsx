// Plain (server-safe) icon set: importable from both server and client components.
export const ICONS = {
  today: "M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M3 12h2M19 12h2M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  pipeline: "M4 6h4v12H4zM10 6h4v8h-4zM16 6h4v5h-4z",
  calls: "M5 4h3l2 5-2.5 1.5a11 11 0 0 0 6 6L15 14l5 2v3a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  settings: "M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4",
  arrow: "M9 6l6 6-6 6",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  check: "M5 12l5 5 9-10",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  hammer: "M14 6l4 4M3 21l9-9M12 4l6 6-3 3-6-6z",
  send: "M4 12l16-8-6 16-2-7z",
  ext: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  reply: "M4 5h16v11H8l-4 4z",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  image: "M4 5h16v14H4zM4 15l5-5 5 5 3-3 3 3",
  map: "M12 21s-7-6.2-7-11a7 7 0 1 1 14 0c0 4.8-7 11-7 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  refresh: "M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4",
};

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}


const EV: Record<string, string> = {
  found: ICONS.search,
  lead_search: ICONS.search,
  status: "M4 12l8-8 8 8-8 8zM12 9v6",
  email_sent: ICONS.mail,
  followup_sent: ICONS.refresh,
  test_send: ICONS.mail,
  postcard_sent: ICONS.mail,
  scan: ICONS.eye,
  view: ICONS.eye,
  reply: "M4 5h16v11H8l-4 4z",
  you_replied: ICONS.check,
  handled: ICONS.check,
  call: ICONS.calls,
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  bounce: "M12 4l9 16H3zM12 10v4M12 17v.5",
  error: "M12 4l9 16H3zM12 10v4M12 17v.5",
  unsubscribe: "M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  send_run: ICONS.send,
  inbox_check: ICONS.mail,
};

/** Small round icon for an activity-feed event. */
export function EventIcon({ type }: { type: string }) {
  const tone = ["reply", "view", "scan"].includes(type) ? "good" : ["bounce", "error", "unsubscribe"].includes(type) ? "bad" : "";
  return (
    <span className={`ico ${tone}`}>
      <Icon d={EV[type] ?? ICONS.check} size={13} />
    </span>
  );
}
