import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = process.cwd()
const MAP_PATH = resolve(ROOT, 'docs/wayfinder-map.md')

if (!existsSync(MAP_PATH)) {
  console.error('Missing docs/wayfinder-map.md')
  process.exit(1)
}

const mapText = readFileSync(MAP_PATH, 'utf8')
const resolutionsIdx = mapText.indexOf('## Resolutions log')
const resolutionsSection =
  resolutionsIdx >= 0 ? mapText.slice(resolutionsIdx) : ''

const ticketRegex =
  /^\d+\.\s+\[([^\]]+)\]\((\.wayfinder\/tickets\/[^)]+)\)\s+—\s+(open|in-progress|closed)\b/gm

const errors = []
let ticketCount = 0
let closedCount = 0

for (const match of mapText.matchAll(ticketRegex)) {
  ticketCount += 1
  const [, title, relPath, status] = match
  const fullPath = resolve(ROOT, relPath)

  if (!existsSync(fullPath)) {
    errors.push(`Missing ticket file for "${title}": ${relPath}`)
    continue
  }

  if (status === 'closed') {
    closedCount += 1
    const ticketBody = readFileSync(fullPath, 'utf8')
    const statusMatch = ticketBody.match(/^(?:status|\*\*Status\*\*):\s*(\S+)/im)
    if (statusMatch && statusMatch[1].toLowerCase() !== 'closed') {
      errors.push(
        `Ticket "${title}" (${relPath}) is closed in wayfinder-map.md but "${statusMatch[1]}" in ticket file`,
      )
    }

    const resLines = resolutionsSection
      .split(/\r?\n/)
      .filter((line) => line.includes(relPath))

    if (resLines.length === 0) {
      errors.push(
        `Closed ticket "${title}" (${relPath}) has no entry in ## Resolutions log`,
      )
      continue
    }

    for (const line of resLines) {
      for (const shaMatch of line.matchAll(/`([0-9a-f]{7,40})`/g)) {
        const sha = shaMatch[1]
        try {
          execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], {
            stdio: 'ignore',
          })
        } catch {
          errors.push(
            `Resolutions log cites unknown commit SHA ${sha} for ${relPath}`,
          )
        }
      }
    }
  }
}

if (ticketCount === 0) {
  errors.push('No tickets found in docs/wayfinder-map.md')
}

if (errors.length > 0) {
  for (const err of errors) {
    console.error(`wayfinder-check: ${err}`)
  }
  process.exit(1)
}

console.log(
  `wayfinder-check: ok (${ticketCount} tickets, ${closedCount} closed verified)`,
)
