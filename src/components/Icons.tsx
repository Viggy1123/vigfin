// Inline SVG icons (no icon font download, no layout shift).
const p = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': true } as const;
export const IPlay = () => (<svg {...p}><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" /></svg>);
export const IPause = () => (<svg {...p}><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>);
export const IHeart = ({ on }: { on?: boolean }) => (<svg {...p} fill={on ? '#f43f5e' : 'currentColor'}><path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.2 3.3 4.5 7 4.5c2 0 3.6 1.1 5 2.8 1.4-1.7 3-2.8 5-2.8 3.7 0 5.9 3.7 4.5 7.2C19.5 16.4 12 21 12 21Z" /></svg>);
export const ICheck = ({ on }: { on?: boolean }) => (<svg {...p} fill="none" stroke={on ? '#22c55e' : 'currentColor'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>);
export const IBookmark = ({ on }: { on?: boolean }) => (<svg {...p} fill={on ? '#a78bfa' : 'none'} stroke={on ? '#a78bfa' : 'currentColor'} strokeWidth="2"><path d="M6 3.5h12v17l-6-4-6 4z" strokeLinejoin="round" /></svg>);
export const ISearch = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>);
export const IChevL = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m15 5-7 7 7 7" /></svg>);
export const IChevR = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m9 5 7 7-7 7" /></svg>);
export const IBack = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5m6-7-7 7 7 7" /></svg>);
export const IStar = () => (<svg {...p} width={13} height={13} fill="#facc15"><path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" /></svg>);
export const IFull = () => (<svg {...p} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>);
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
