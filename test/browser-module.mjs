import { readFileSync } from 'node:fs'

// Browser .js files live in a CommonJS package. Resolve their shared ES modules
// from disk so the numerical tests exercise the same engine as the browser.
export function load(file) {
  const base = new URL('../', import.meta.url)
  const source = readFileSync(new URL(file, base), 'utf8')
    .replaceAll("from './lab/", "from '" + base.href + 'lab/')
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
}
