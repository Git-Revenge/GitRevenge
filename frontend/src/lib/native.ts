// What the frontend asks of Wails itself, rather than of the app's Go API: the system
// browser, the clipboard, and the backend's events. Everything else goes through the
// generated bindings in frontend/bindings.
import { Browser, Clipboard, Events } from '@wailsio/runtime'

/** Opens a web address in the system browser. Like a link, it reports nothing back. */
export function openInBrowser(url: string): void {
  Browser.OpenURL(url).catch(() => {})
}

/** Puts text on the clipboard: true if it took it, false if it couldn't. */
export async function copyText(text: string): Promise<boolean> {
  try {
    const took: unknown = await Clipboard.SetText(text)
    return took !== false
  } catch {
    return false
  }
}

/** Listens for an event the backend sends, and returns the function that stops listening. */
export function listen<T>(name: string, callback: (data: T) => void): () => void {
  return Events.On(name, (event) => callback(event.data as T))
}
