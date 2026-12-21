import { readFileSync, writeFileSync } from 'node:fs'
const f = process.argv[2]
let s = readFileSync(f, 'utf8')
const rep = (a, b) => { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 60)); s = s.replace(a, b) }
rep(`onclick={() => setLevel(fewer)} disabled={level === 0 || level === -1 || (level === null && bottom === 0)}`, `onclick={() => fewer !== undefined && setLevel(fewer)} disabled={fewer === undefined}`)
rep(`onclick={() => setLevel(more === 'all' ? null : more)}`, `onclick={() => more !== undefined && setLevel(more)}`)
rep(`title={more !== null && !canMore ?`, `title={more !== undefined && !canMore ?`)
writeFileSync(f, s)
