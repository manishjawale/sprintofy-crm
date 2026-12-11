import React from 'react';

// Simple line icons (24×24, stroke = currentColor).
const P = {
  dashboard: 'M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z',
  leads: 'M3 5h18l-7 8v6l-4 2v-8z',
  deals: 'M4 7h16v12H4zM9 7V5h6v2M4 12h16',
  customers: 'M16 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21c1-4 4.5-6 8-6s7 2 8 6',
  performance: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2',
  projects: 'M3 7h7l2 2h9v10H3z',
  teams: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM17 11a2.5 2.5 0 1 0 0-5M3 20c.8-3 3.2-5 6-5s5.2 2 6 5M17 14c2 .3 3.5 2 4 5',
  invoices: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h4',
  calls: 'M5 4h4l2 5-3 2a11 11 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  meetings: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h3',
  quotes: 'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6M9 8h2',
  expenses: 'M3 7h18v12H3zM3 11h18M16 15h2',
  packages: 'M12 3l9 5-9 5-9-5zM3 8v8l9 5 9-5V8M12 13v8',
  users: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4.5-6 8-6s7 2 8 6',
  roles: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  lists: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1c.6.5 1.3.9 2 1.2L10 21h4l.5-2.6c.7-.3 1.4-.7 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21c1-3.5 3.8-5.5 7-5.5s6 2 7 5.5',
  delivery: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 15l2.5 2.5L16 13',
  'my-day': 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  workload: 'M7 7h13l-4-4M17 17H4l4 4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

export function Icon({ name }) {
  const d = P[name] || P.more;
  return (
    <svg className="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.5 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
