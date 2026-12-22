import { resolveInRepo } from './paths'

/**
 * What the page is told it may load, set first thing in its <head>: nothing at all from the
 * network. Its own styles and the pictures handed to it as data URLs are all it gets.
 */
export const PAGE_POLICY = "default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline'"

/**
 * Elements that run code, load something of their own, or replace the page, which go. So does
 * a <template>: what's in one is out of reach of the cleaning below, and the frame would show
 * it, links and all, if it asks to be a shadow root.
 */
const GONE = 'script, iframe, frame, frameset, object, embed, applet, portal, base, link, meta[http-equiv], template'

/** An address to go to or load from: href, and SVG's older xlink:href. */
const HREF = /(^|:)href$/i

/** SVG's animations, which can write an attribute after the page has been cleaned. */
const ANIMATION = /^(set|animate\w*)$/i

/**
 * An HTML file from the repository, made safe to show in a sandboxed frame. The frame already
 * runs no scripts, submits no forms and opens nothing; this also keeps the page from reaching
 * the network or the frame from being navigated away:
 *
 * - scripts, frames, plug-ins, <base>, <link> and <meta http-equiv> (a refresh) are removed,
 *   and so is every on… attribute;
 * - links keep their text and lose their address, which goes in their tooltip. That goes for
 *   a link in an SVG drawing or a formula too, and for an animation that would write one back;
 *   a drawing keeps the addresses of its own parts (#…) and of pictures inside it (data:);
 * - a picture in the repository is read at the same version and inlined; one on the web is
 *   left out, its alt text in its place;
 * - the policy above goes first in <head>, for anything a stylesheet still asks for.
 *
 * The parsing is the browser's own (DOMParser), which loads nothing and runs nothing.
 */
export async function sandboxedPage(text: string, path: string, loadImage: (file: string) => Promise<string>): Promise<{ html: string; removed: number; remote: number }> {
  const doc = new DOMParser().parseFromString(text, 'text/html')
  let removed = 0
  let remote = 0
  for (const el of doc.querySelectorAll(GONE)) {
    el.remove()
    removed++
  }
  for (const el of doc.querySelectorAll('*')) {
    if (ANIMATION.test(el.localName) && HREF.test(el.getAttribute('attributeName')?.trim() ?? '')) {
      el.remove()
      continue
    }
    const link = /^(a|area)$/i.test(el.localName)
    const picture = /^(image|feImage)$/i.test(el.localName)
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on') || name === 'srcset' || name === 'formaction' || name === 'ping') el.removeAttribute(attr.name)
      // A javascript: address anywhere is dead weight in a frame that runs no script.
      else if (/^\s*javascript:/i.test(attr.value)) el.removeAttribute(attr.name)
      else if (HREF.test(name) && (link || !(picture ? /^\s*(#|data:image\/)/i : /^\s*#/).test(attr.value))) {
        el.removeAttribute(attr.name)
        if (link && attr.value && !attr.value.startsWith('#') && !el.getAttribute('title')) el.setAttribute('title', attr.value)
      }
    }
  }
  for (const form of doc.querySelectorAll('form')) form.removeAttribute('action')
  await Promise.all(
    [...doc.querySelectorAll('img[src], video[poster], source[src], video[src], audio[src]')].map(async (el) => {
      const attr = el.hasAttribute('poster') && !el.hasAttribute('src') ? 'poster' : 'src'
      const src = el.getAttribute(attr) ?? ''
      if (/^data:image\//i.test(src)) return
      const file = resolveInRepo(path, src)
      const data = file && el.tagName === 'IMG' ? await loadImage(file).catch(() => '') : ''
      if (data) el.setAttribute(attr, data)
      else if (el.tagName === 'IMG') {
        // A picture that can't be shown becomes its words, not a broken-image icon.
        if (!file) remote++
        const words = doc.createElement('span')
        words.textContent = `[${el.getAttribute('alt') || src.split('/').pop() || 'picture'}]`
        words.setAttribute('title', file ? `${file}, which isn't in the repository at this version` : `${src}, which isn't fetched`)
        if (el.id) words.id = el.id
        el.replaceWith(words)
      } else {
        if (!file) remote++
        el.removeAttribute(attr)
      }
    }),
  )
  const policy = doc.createElement('meta')
  policy.setAttribute('http-equiv', 'Content-Security-Policy')
  policy.setAttribute('content', PAGE_POLICY)
  doc.head.prepend(policy)
  return { html: '<!doctype html>\n' + doc.documentElement.outerHTML, removed, remote }
}
