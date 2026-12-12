// Applies the shared site templates to the hand-written pages (see ref-template.mjs):
//   node scripts/site/apply-template.mjs           rewrite website/*.html in place
//   node scripts/site/apply-template.mjs --check   fail if a page is not up to date (CI)
// The API page is built by scripts/build-api-docs.mjs, which applies the same template itself.
// The brand guide is a standalone page with its own layout and is intentionally not ref-wrapped.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyRef, applyFooter } from './ref-template.mjs'

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'website')
const check = process.argv.includes('--check')
const PAGES = {
  'index.html': html => applyFooter(html),
  'docs.html': html => applyRef(html),
  'about.html': html => applyRef(html),
  'privacy.html': html => applyRef(html),
}
let stale = 0
for (const [name, fn] of Object.entries(PAGES)) {
  const f = path.join(web, name)
  const before = fs.readFileSync(f, 'utf8')
  const after = fn(before)
  if (after === before) continue
  if (check) { console.error(`${name} is not up to date: node scripts/site/apply-template.mjs`); stale++ } else { fs.writeFileSync(f, after); console.log(`${name} updated`) }
}
if (stale) process.exit(1)
