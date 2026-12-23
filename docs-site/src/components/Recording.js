import React, { useEffect, useRef, useState } from 'react';
import { useColorMode } from '@docusaurus/theme-common';

// A walkthrough's recording, an animated WebP, with a button that stops it. A browser can't
// pause an animated picture, so stopping draws its first frame over it: a canvas is always
// given an animation's first frame. Where the system asks for less motion it starts stopped.
export default function Recording({ sources, alt, children }) {
  const { colorMode } = useColorMode();
  const [playing, setPlaying] = useState(true);
  const picture = useRef(null);
  const still = useRef(null);
  const src = sources[colorMode];

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPlaying(false);
    }
  }, []);

  const draw = () => {
    const { naturalWidth, naturalHeight } = picture.current;
    if (naturalWidth > 0) {
      still.current.width = naturalWidth;
      still.current.height = naturalHeight;
      still.current.getContext('2d').drawImage(picture.current, 0, 0);
    }
  };

  return (
    <figure className="recording">
      <div className="recording__frame">
        <img
          key={src}
          ref={picture}
          className="shot"
          src={src}
          alt={alt}
          width="1280"
          height="800"
          loading="lazy"
          onLoad={draw}
        />
        <canvas ref={still} aria-hidden="true" hidden={playing} />
      </div>
      <figcaption>
        {children}
        <button
          type="button"
          className="as-link"
          onClick={() => {
            draw();
            setPlaying(!playing);
          }}
        >
          {playing ? 'Stop the recording' : 'Play the recording'}
        </button>
      </figcaption>
    </figure>
  );
}
