import React from 'react';
import clsx from 'clsx';

// Two short lists joined the way the app's ribbon diff joins two versions of a file: a curved
// band runs from each old line to what became of it, and closes to a point where nothing did.
// The curve is bandPath's, in frontend/src/lib/diff/blocks.ts.
//
// The heights are fixed, so it needs no script to measure anything: in sixteenths of a rem,
// so they grow with the reader's text. Wording that takes more lines needs taller rows here.
const GAP = 4; // left clear above and below a line, inside its row
const PAD = 8; // above the first row and below the last
const wide = { old: 76, kept: 108, gone: 44 };
const narrow = { old: 96, kept: 120, gone: 72 };

/** Where each line and what became of it sit, and how tall the whole is. */
function layout(rows, size) {
  let left = 0;
  let right = 0;
  const places = rows.map(({ gone }) => {
    const height = gone ? size.gone : size.kept;
    const place = {
      from: [left + GAP, left + size.old - GAP],
      box: gone ? [right, right + height] : [right + GAP, right + height - GAP],
    };
    const middle = right + height / 2;
    place.to = gone ? [middle, middle] : place.box;
    left += size.old;
    right += height;
    return place;
  });
  return { places, height: Math.max(left, right) };
}

function Band({ place, height, gone, className }) {
  const [a, b] = place.from;
  const [c, d] = place.to;
  const kind = clsx('band', gone && 'band--gone');
  return (
    <svg
      className={clsx('ribbon__gap', className)}
      viewBox={`0 0 100 ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g className={kind}>
        <path className="band__fill" d={`M0 ${a} C50 ${a} 50 ${c} 100 ${c} L100 ${d} C50 ${d} 50 ${b} 0 ${b} Z`} />
        <path className="band__edge" d={`M0 ${a} C50 ${a} 50 ${c} 100 ${c}`} />
        <path className="band__edge" d={`M0 ${b} C50 ${b} 50 ${d} 100 ${d}`} />
      </g>
    </svg>
  );
}

const at = (name, [top, bottom]) => ({ [`--${name}-top`]: top + PAD, [`--${name}-height`]: bottom - top });

/** rows: [{ theirs, ours, gone }], where gone says that nothing took the old line's place. */
export default function Ribbon({ before, after, rows }) {
  const w = layout(rows, wide);
  const n = layout(rows, narrow);
  const gone = rows.filter((row) => row.gone).length;
  return (
    <div className="ribbon-box">
      <div className="ribbon">
        <svg className="ribbon__defs" aria-hidden="true">
          <linearGradient id="ribbon-change">
            <stop className="ribbon__from" offset="0" />
            <stop className="ribbon__to" offset="1" />
          </linearGradient>
        </svg>
        <p className="ribbon__count">
          <span>
            <i /> {rows.length - gone} changes
          </span>
          <span>
            <i className="is-gone" /> {gone} left out
          </span>
        </p>
        <div className="ribbon__heads">
          <p>{before}</p>
          <p>{after}</p>
        </div>
        <ul
          className="ribbon__rows"
          style={{ '--wide': w.height + 2 * PAD, '--narrow': n.height + 2 * PAD }}
        >
          {rows.map((row, i) => (
            <li
              key={row.ours}
              style={{
                ...at('wide-old', w.places[i].from),
                ...at('wide-new', w.places[i].box),
                ...at('narrow-old', n.places[i].from),
                ...at('narrow-new', n.places[i].box),
              }}
            >
              <span className="ribbon__old">{row.theirs}</span>
              <Band place={w.places[i]} height={w.height} gone={row.gone} className="is-wide" />
              <Band place={n.places[i]} height={n.height} gone={row.gone} className="is-narrow" />
              <span className={row.gone ? 'ribbon__gone' : 'ribbon__new'}>
                <span className="ribbon__say">{after}: </span>
                {row.ours}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
