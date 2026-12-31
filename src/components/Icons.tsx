// Inline SVG icons (no icon font download, no layout shift).
const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true } as const;
export const IPlay = () => (<svg {...p}><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" /></svg>);
export const IPause = () => (<svg {...p}><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>);
export const IHeart = ({ on }: { on?: boolean }) => (<svg {...p} fill={on ? '#f43f5e' : 'none'} stroke={on ? '#f43f5e' : 'currentColor'} strokeWidth="2" strokeLinejoin="round"><path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.2 3.3 4.5 7 4.5c2 0 3.6 1.1 5 2.8 1.4-1.7 3-2.8 5-2.8 3.7 0 5.9 3.7 4.5 7.2C19.5 16.4 12 21 12 21Z" /></svg>);
export const ICheck = ({ on }: { on?: boolean }) => (<svg {...p} fill="none" stroke={on ? '#22c55e' : 'currentColor'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>);
export const IBookmark = ({ on }: { on?: boolean }) => (<svg {...p} fill={on ? '#a78bfa' : 'none'} stroke={on ? '#a78bfa' : 'currentColor'} strokeWidth="2"><path d="M6 3.5h12v17l-6-4-6 4z" strokeLinejoin="round" /></svg>);
export const ISearch = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>);
export const IChevL = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 5-7 7 7 7" /></svg>);
export const IChevR = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>);
export const IChevUp = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 15.5 7-7 7 7" /></svg>);
export const IChevDown = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 8.5 7 7 7-7" /></svg>);
export const IBack = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m6-7-7 7 7 7" /></svg>);
export const IStar = () => (<svg {...p} width={13} height={13} fill="#facc15"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" /></svg>);
/** Fullscreen corners. When `on` (already fullscreen) each corner flips 180° to point inward: the exit icon. */
export const IFull = ({ on }: { on?: boolean }) => (
  <svg {...p} className={`ifull ${on ? 'ifull--on' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path className="ifull__c ifull__tl" d="M4 9V4h5" />
    <path className="ifull__c ifull__tr" d="M20 9V4h-5" />
    <path className="ifull__c ifull__bl" d="M4 15v5h5" />
    <path className="ifull__c ifull__br" d="M20 15v5h-5" />
  </svg>
);
export const ICC = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10.5 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6" strokeLinecap="round" /></svg>);
export const IAudio = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" /></svg>);
export const IDownload = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg>);
export const IMenu = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg>);
export const ISkip = ({ back }: { back?: boolean }) => (
  <svg {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={back ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" />
    <text x="12" y="15.5" fontSize="7" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="700" style={back ? { transform: 'scaleX(-1)', transformOrigin: '12px 12px' } : undefined}>10</text>
  </svg>
);
const o = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
export const IUndo = () => (<svg {...o}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>);
export const IRedo = () => (<svg {...o}><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></svg>);
export const IRew = () => (<svg {...p} width={22} height={22}><path d="M11 6.5v11L3 12zM20 6.5v11L12 12z" /></svg>);
export const IFwd = () => (<svg {...p} width={22} height={22}><path d="M13 6.5v11l8-5.5zM4 6.5v11l8-5.5z" /></svg>);
export const IVol = ({ level }: { level: number }) => (
  <svg {...o}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" />
    {level === 0 ? <path d="m16 9.5 5 5m0-5-5 5" /> : <path d="M15.5 9a4 4 0 0 1 0 6" />}
    {level > 0.5 && <path d="M18.5 6.5a7.5 7.5 0 0 1 0 11" />}
  </svg>
);
export const IGear = () => (<svg {...o}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>);
export const IPip = () => (<svg {...o}><rect x="3" y="5" width="18" height="14" rx="2" /><rect x="12" y="11.5" width="6.5" height="5" rx="1" fill="currentColor" /></svg>);
export const IAirPlay = () => (<svg {...o}><path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1" /><path d="m12 15 5 6H7z" fill="currentColor" /></svg>);
export const ICast = () => (<svg {...o}><path d="M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" /><path d="M2 12a9 9 0 0 1 8 8M2 16a5 5 0 0 1 4 4" /><circle cx="2.5" cy="20" r=".8" fill="currentColor" /></svg>);
export const IClose = () => (<svg {...o}><path d="M6 6l12 12M18 6 6 18" /></svg>);
export const INextEp = () => (<svg {...p}><path d="M4 5.5v13a.8.8 0 0 0 1.2.7l10-6.5a.8.8 0 0 0 0-1.4l-10-6.5A.8.8 0 0 0 4 5.5Z" /><rect x="17.5" y="5" width="2.6" height="14" rx=".6" /></svg>);
export const IEpisodes = () => (<svg {...o}><rect x="2.5" y="8" width="15" height="12" rx="1.5" /><path d="M6 4.5h14a1.5 1.5 0 0 1 1.5 1.5v10" /></svg>);
export const ISubsBubble = () => (<svg {...o}><path d="M3.5 5.5h17v11H12l-4.5 3.5v-3.5h-4z" /><path d="M7 10h4M13 10h4M7 13h7" /></svg>);
export const ISpeed = () => (<svg {...o}><path d="M4.2 17.5A9 9 0 1 1 19.8 17.5" /><path d="m12 13 4-5" /><circle cx="12" cy="13" r="1.2" fill="currentColor" /></svg>);
export const IHelp = () => (<svg {...o}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .9c0 1.8-2.5 2.2-2.5 3.8" /><circle cx="12" cy="17.2" r=".6" fill="currentColor" /></svg>);
export const ISkip10 = ({ back }: { back?: boolean }) => (
  <svg {...o} width={30} height={30}>
    {back ? <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 3.5v3.7h3.7" /> : <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v3.7h-3.7" />}
    <text x="12" y="15.3" fontSize="7.6" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="700" fontFamily="inherit">10</text>
  </svg>
);
export const IPlus = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>);
export const IInfo = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 11v7M12 6.2v.1" /></svg>);
export const IMore = () => (<svg {...p}><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>);
/** Watched. Struck through until it is, so it can't be mistaken for the check mark that means "on my list". */
export const IEye = ({ on }: { on?: boolean }) => (
  <svg {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="2.8" fill={on ? 'currentColor' : 'none'} />
    {!on && <path d="M4 20 20 4" />}
  </svg>
);
// badges on cards
const b = { ...p, width: 12, height: 12, fill: 'none', stroke: 'currentColor', strokeWidth: 3.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const BCheck = () => (<svg {...b}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>);
export const BClock = () => (<svg {...b} strokeWidth={2.8}><circle cx="12" cy="12" r="9" /><path d="M12 7v5.5l3.5 2" /></svg>);
/** Watch party: two people and a play sign. */
export const IParty = () => (
  <svg {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="7.5" r="3.2" />
    <path d="M2 19.5c.3-3.7 2.7-6 6-6 1.5 0 2.8.5 3.8 1.3" />
    <path d="M15.2 4.6a3.2 3.2 0 0 1 0 5.8" />
    <path d="m15 14 6 3.5-6 3.5z" fill="currentColor" />
  </svg>
);
export const ICrown = () => (<svg {...p} width={14} height={14} aria-label="Host"><path d="M3 7.5 7.5 11 12 4.5l4.5 6.5L21 7.5 19.5 18h-15z" /></svg>);
export const IMic = ({ off }: { off?: boolean }) => (
  <svg {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="3" width="6" height="11" rx="3" fill={off ? 'none' : 'currentColor'} />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    {off && <path d="M4 3.5 20 20.5" />}
  </svg>
);
export const ICam = ({ off }: { off?: boolean }) => (
  <svg {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2.5" y="6" width="13" height="12" rx="2.5" fill={off ? 'none' : 'currentColor'} />
    <path d="m15.5 10.5 6-3.5v10l-6-3.5" />
    {off && <path d="M4 3.5 20 20.5" />}
  </svg>
);
export const IPin = () => (<svg {...o}><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><rect x="12" y="7.5" width="6.5" height="5" rx="1" fill="currentColor" /></svg>);
export const IPopOut = () => (<svg {...o}><path d="M10 5H5a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 5 20h12a1.5 1.5 0 0 0 1.5-1.5V14" /><path d="M14 3.5h6.5V10M20 4l-8.5 8.5" /></svg>);
export const IHangUp = () => (
  <svg {...p}>
    <path d="M12 9.2c-3.6 0-6.8 1-9.2 2.9a1.6 1.6 0 0 0-.5 1.8l.8 2.2c.3.7 1 1.1 1.7 1l2.7-.6c.7-.2 1.2-.8 1.2-1.5v-1.6a12 12 0 0 1 6.6 0V15c0 .7.5 1.3 1.2 1.5l2.7.6c.7.1 1.4-.3 1.7-1l.8-2.2a1.6 1.6 0 0 0-.5-1.8A15 15 0 0 0 12 9.2Z" />
  </svg>
);
