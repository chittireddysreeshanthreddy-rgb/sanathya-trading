// Small stroke icons (28x28) for the drawing toolbar.
const P = {
  cross: 'M14 4v20M4 14h20',
  pointer: 'M8 4l12 11h-6l3.5 7-2.5 1.2L11.5 16 8 20z',
  eraser: 'M5 19l9-11 9 8-7 8H9zM10 24h14M10 13l9 8',

  trend: 'M5 22L23 6M5 22m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M23 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  ray: 'M6 21L26 5M6 21m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  info: 'M5 22L21 8M15 5h9v6h-9z',
  extended: 'M2 25L26 3M10 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M18 11m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  angle: 'M5 22L22 7M5 22h18M13 22a8 8 0 0 0-2-6',
  hline: 'M2 14h24M14 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  hray: 'M8 14h18M8 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  vline: 'M14 2v24M14 14m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  crossline: 'M2 14h24M14 2v24',

  channel: 'M3 16L19 4M9 24L25 12',
  regression: 'M3 20L25 8M3 14L25 2M3 26L25 14',
  pitchfork: 'M4 22L14 14M14 14l11-3M14 14l9 9M9 6l5 8M9 6l16 5M14 14l9 9',
  schiff: 'M4 18l5-2M9 16l16-6M7 8l18 4M11 24l14-4',

  fib: 'M4 5h20M4 10h20M4 15h20M4 20h20M4 25h20',
  anchoredvwap: 'M5 6v16M5 18c5-1 7-8 11-8s5 3 8 2M3 22h4',
  volprofile: 'M5 3v22M5 6h6M5 10h10M5 14h16M5 18h9M5 22h5M3 14h22',
  cycliclines: 'M5 3v22M12 3v22M19 3v22M26 3v22',
  timecycles: 'M3 20a5 5 0 0 1 10 0M13 20a5 5 0 0 1 10 0M2 20h24',
  sineline: 'M2 14c3-8 6-8 8 0s5 8 8 0 5-8 8 0',
  pitchfan: 'M4 22L25 4M4 22L25 10M4 22L25 16M4 22L25 22M25 4v18',
  flattop: 'M3 7h22M3 22L25 12',
  rotrect: 'M8 4l16 7-6 13-16-7z',
  arc: 'M4 22a12 12 0 0 1 20 0',
  cypher: 'M3 22l5-14 5 8 6-12 6 16',
  threedrives: 'M2 24l4-8 3 4 5-10 3 4 5-10 3 3',
  fibtimeext: 'M3 22l5-14 5 8M17 3v22M21 3v22M25 3v22',
  fibext: 'M3 24l6-10 5 6M14 6h12M14 12h12M14 18h12',
  fibchannel: 'M3 12L25 4M3 17L25 9M3 22L25 14M3 27L25 19',
  fibtime: 'M4 3v22M8 3v22M12 3v22M17 3v22M25 3v22',
  fibfan: 'M4 24L25 4M4 24L25 10M4 24L25 16M4 24L25 22',
  fibcircles: 'M14 14m-4 0a4 4 0 1 0 8 0a4 4 0 1 0-8 0M14 14m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M14 14m-12 0a12 12 0 1 0 24 0a12 12 0 1 0-24 0',
  gannbox: 'M4 4h20v20H4zM4 11h20M4 17h20M11 4v20M17 4v20',
  gannfan: 'M4 24L25 3M4 24L25 12M4 24L25 20M4 24L13 3',

  xabcd: 'M3 22L8 6l6 12 5-9 6 14M3 22l11-4M8 6l11 3',
  abcd: 'M4 22L10 6l7 11 8-12',
  trianglepattern: 'M3 6l5 16 6-12 5 8 6-5M3 6l22 8M8 22l17-8',
  headshoulders: 'M2 22l4-9 4 6 4-14 4 14 4-6 4 9M8 19h14',
  elliott: 'M3 23l4-9 4 4 6-14 3 6 5-7',
  elliottabc: 'M3 6l8 14 6-8 8 12',
  elliotttri: 'M3 6l5 16 5-12 4 9 4-6 4 4',
  elliottwxy: 'M3 6l7 12 6-6 9 12',

  long: 'M4 4h20v9H4zM4 13h20v11H4z',
  short: 'M4 4h20v11H4zM4 15h20v9H4z',
  pricerange: 'M14 4v20M10 8l4-4 4 4M10 20l4 4 4-4M5 4h18M5 24h18',
  daterange: 'M4 14h20M8 10l-4 4 4 4M20 10l4 4-4 4M4 5v18M24 5v18',
  datepricerange: 'M4 4h20v20H4zM14 4v20M4 14h20',

  brush: 'M4 22c4-1 5-5 8-6s4 3 7 1 3-8 5-12',
  highlighter: 'M6 22l12-12 4 4-12 12H6zM16 8l4-4 4 4-4 4',
  rect: 'M4 7h20v14H4z',
  circle: 'M14 14m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0',
  ellipse: 'M14 14m-11 0a11 7 0 1 0 22 0a11 7 0 1 0-22 0',
  triangle: 'M14 4l11 19H3z',
  path: 'M3 22l6-10 6 6 10-14',
  curve: 'M3 22Q14-4 25 22',

  text: 'M6 6h16M14 6v17M10 23h8',
  note: 'M5 5h18v13l-5 5H5zM18 23v-5h5',
  callout: 'M5 5h18v11H12l-5 6v-6H5z',
  pricelabel: 'M4 9h14l6 5-6 5H4z',
  arrow: 'M5 23L22 6M14 6h8v8',
  arrowup: 'M14 4l8 9h-5v11h-6V13H6z',
  arrowdown: 'M14 24l8-9h-5V4h-6v11H6z',
  flag: 'M7 25V4M7 5h14l-4 5 4 5H7',

  magnet: 'M7 4v10a7 7 0 0 0 14 0V4h-5v10a2 2 0 0 1-4 0V4zM7 9h5M16 9h5',
  stay: 'M9 5h10v7l3 3v2H6v-2l3-3zM14 17v8',
  lock: 'M8 13h12v11H8zM10 13V9a4 4 0 0 1 8 0v4',
  unlock: 'M8 13h12v11H8zM10 13V9a4 4 0 0 1 8 0',
  eye: 'M2 14s5-8 12-8 12 8 12 8-5 8-12 8S2 14 2 14zM14 14m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  eyeoff: 'M2 14s5-8 12-8 12 8 12 8-5 8-12 8S2 14 2 14zM4 4l20 20',
  trash: 'M5 7h18M10 7V4h8v3M7 7l1 17h12l1-17M12 11v9M16 11v9',
  clone: 'M9 9h14v14H9zM5 5h14v4M5 5v14h4',
  undo: 'M8 10H18a6 6 0 0 1 0 12h-6M8 10l4-4M8 10l4 4',
};

export default function Icon({ name, size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={P[name] || P.trend} />
    </svg>
  );
}
