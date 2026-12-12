#!/usr/bin/env node
// Rasterize one SVG brand asset with resvg, including embedded mascot PNGs.
import fs from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const [input, output, widthArg, heightArg] = process.argv.slice(2)
const width = Number(widthArg)
const height = Number(heightArg)
if (!input || !output || !Number.isInteger(width) || !Number.isInteger(height)) {
  console.error('usage: node scripts/brand/render-assets.mjs input.svg output.png width height')
  process.exit(2)
}
const svg = fs.readFileSync(input)
const renderer = new Resvg(svg, {
  fitTo: { mode: 'width', value: width },
  font: { loadSystemFonts: true },
})
const image = renderer.render()
if (image.width !== width || image.height !== height) {
  throw new Error(`SVG rendered at ${image.width}x${image.height}; expected ${width}x${height}`)
}
fs.writeFileSync(output, image.asPng())
console.log(`${input} -> ${output} (${width}x${height})`)
