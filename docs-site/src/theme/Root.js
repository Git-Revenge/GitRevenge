import React from 'react';

// Around every page: the filter that gives the rose and teal brush strokes their rough edge,
// which CSS uses as url(#wc-edge).
export default function Root({ children }) {
  return (
    <>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
        <filter id="wc-edge" x="-10%" y="-40%" width="120%" height="180%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="6" />
        </filter>
      </svg>
      {children}
    </>
  );
}
