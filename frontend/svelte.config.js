import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'

// Deprecated in Svelte 5.62 and still working. Hundreds of these would bury every other
// warning, so they're left out until the code moves off them (#1451).
const later = new Set(['class_directive_deprecated', 'const_tag_deprecated', 'action_deprecated'])

export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    warningFilter: (warning) => !later.has(warning.code),
  },
}
