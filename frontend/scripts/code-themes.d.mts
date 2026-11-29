// Types for code-themes.mjs, for the tests that read it.
export function selectors(id: string, version: 'light' | 'dark'): string[]
export function build(sources: unknown): { css: string; ts: string; report: string[] }
