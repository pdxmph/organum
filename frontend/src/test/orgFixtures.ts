import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Tree } from '@/model/tree'
import type { Node } from '@/model/types'

const ORG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../fixtures/org')

export type OrgFixture = { nodes: Node[]; expect: string }

/** Every hand-written fixtures/org/export-*.json, by file name. */
export function orgFixtures(): Array<[string, OrgFixture]> {
  return fs
    .readdirSync(ORG)
    .filter((f) => f.startsWith('export-') && f.endsWith('.json'))
    .sort()
    .map((f) => [f, JSON.parse(fs.readFileSync(path.join(ORG, f), 'utf8')) as OrgFixture])
}

export function treeOf(nodes: Node[]): Tree {
  const t = new Tree()
  t.load(nodes.map((n) => ({ ...n, log: n.log ?? [] })))
  return t
}
