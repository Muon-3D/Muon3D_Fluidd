// Renders the studio pictures and writes the two files the cards load:
// src/components/printers/cards/print-cards-atlas.png and pieces.json.
//   node tools/print-cards/make.mjs          renders (about a minute), then packs
//   node tools/print-cards/make.mjs --pack   packs the pictures already rendered
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))

function run (command, args) {
  const { status, error } = spawnSync(command, args, { stdio: 'inherit' })
  if (status !== 0) throw error ?? new Error(command + ' failed')
}

if (!process.argv.includes('--pack')) {
  mkdirSync('.work/pieces', { recursive: true })
  run(process.env.CC ?? 'clang', ['-O3', '-ffast-math', '-std=c11', 'studio.c', '-lm', '-lpthread', '-o', '.work/studio'])
  run('.work/studio', ['.work/pieces'])
}
await import('./pack.mjs')
