import { ViewPlugin } from '@codemirror/view'

// #1117: the code text size changes in place, in editors already open. CodeMirror measures its
// lines again when its box resizes, but new letters in the same box don't resize it, so each
// editor is told.

/** The code text size, in pixels: its limits and its default. */
export const CODE_SIZE = { min: 12, max: 20, default: 13 }

const EVENT = 'gitrevenge:code-size'

/** Tells the open editors the code text size has changed. */
export function codeSizeChanged() {
  document.dispatchEvent(new Event(EVENT))
}

/** An editor that measures its lines again, and so redraws its gutters, when the size changes. */
export const followCodeSize = ViewPlugin.define((view) => {
  const measure = () => view.requestMeasure()
  document.addEventListener(EVENT, measure)
  return { destroy: () => document.removeEventListener(EVENT, measure) }
})
