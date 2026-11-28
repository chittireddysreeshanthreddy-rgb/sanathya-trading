// Small 18px stroke icons used by the chart toolbar and right-click menu
const P = {
  reset: 'M4 9a5 5 0 1 0 1.5-3.6M4 3v3h3',
  copy: 'M6 6h8v9H6zM4 3h8v2',
  paste: 'M5 4h8v11H5zM7 3h4v2H7z',
  alert: 'M9 3a4 4 0 0 1 4 4v3l1.5 2.5h-11L5 10V7a4 4 0 0 1 4-4zM7.5 14.5a1.5 1.5 0 0 0 3 0',
  vline: 'M9 2v14M6 5l3-3 3 3M6 13l3 3 3-3',
  table: 'M3 4h12v10H3zM3 8h12M3 11h12M7 4v10',
  tree: 'M4 4h4v3H4zM10 11h4v3h-4zM6 7v5.5h4',
  template: 'M3 3h5v5H3zM10 3h5v5h-5zM3 10h5v5H3zM10 10h5v5h-5z',
  trash: 'M4 5h10M7 5V3h4v2M5 5l1 10h6l1-10',
  settings: 'M9 6.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5zM9 2v2M9 14v2M2 9h2M14 9h2M4 4l1.4 1.4M12.6 12.6L14 14M4 14l1.4-1.4M12.6 5.4L14 4',
  clone: 'M6 6h8v8H6zM4 4h8v1M4 4v8h1',
  hide: 'M2 9s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5zM3 3l12 12',
  show: 'M2 9s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5zM9 7a2 2 0 1 0 0 4a2 2 0 1 0 0-4z',
  lock: 'M5 8h8v7H5zM6.5 8V6a2.5 2.5 0 0 1 5 0v2',
  unlock: 'M5 8h8v7H5zM6.5 8V6a2.5 2.5 0 0 1 5 0',
  camera: 'M3 6h3l1.5-2h3L12 6h3v8H3zM9 8a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z',
  fullscreen: 'M3 7V3h4M11 3h4v4M15 11v4h-4M7 15H3v-4',
  search: 'M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10zM12 12l3.5 3.5',
  chevron: 'M5 7l4 4 4-4',
  plus: 'M9 4v10M4 9h10',
  compare: 'M9 2.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM9 6v6M6 9h6',
  replay: 'M3 4v10M14 4L7 9l7 5z',
  play: 'M5 3.5l10 5.5-10 5.5z',
  pause: 'M5 3h3v12H5zM10 3h3v12h-3z',
  step: 'M4 3.5l8 5.5-8 5.5zM13 3v12',
  back: 'M14 3.5L6 9l8 5.5zM5 3v12',
  exit: 'M4 4l10 10M14 4L4 14',
  // chart types
  bars: 'M5 3v12M3 6h2M5 12h2M12 4v11M10 7h2M12 11h2',
  candles: 'M6 3v12M4.5 6h3v6h-3zM12 2v12M10.5 4h3v5h-3z',
  hollow: 'M6 3v12M4.5 6h3v6h-3zM12 2v12M10.5 4h3v5h-3z',
  heikin: 'M5 4v10M3.5 6h3v6h-3zM9 3v11M7.5 5h3v5h-3zM13 5v10M11.5 7h3v5h-3z',
  line: 'M2 13l4-5 3 3 6-7',
  area: 'M2 13l4-5 3 3 6-7v11H2z',
  baseline: 'M2 9h14M2 12l4-6 3 4 3-5 4 3',
};

export default function MenuIcon({ name, size = 18, filled }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name] || P.settings} />
    </svg>
  );
}
