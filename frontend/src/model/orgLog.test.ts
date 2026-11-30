import { describe, expect, it } from 'vitest'
import type { StoredLogEntry } from './log'
import { orgLogbook } from './orgLog'
import { newNode } from './types'

const entry = (id: string, at: string, text: string, deleted = false): StoredLogEntry => ({
  id, at, text, deleted, ts: 1, op_id: 'o',
})

describe('orgLogbook', () => {
  it("writes the spec's example byte for byte, newest first", () => {
    const node = newNode({
      id: 'n',
      log: [
        entry('01A', '[2026-11-21 Sat 09:10]', 'Called the permit office, closed Fridays.'),
        entry('01B', '[2026-11-23 Mon 14:02]', 'Form needs the old plate number; asked Cody.'),
      ],
    })
    expect(orgLogbook(node, '   ')).toBe(
      [
        '   :LOGBOOK:',
        '   - Note taken on [2026-11-23 Mon 14:02] \\\\',
        '     Form needs the old plate number; asked Cody.',
        '   - Note taken on [2026-11-21 Sat 09:10] \\\\',
        '     Called the permit office, closed Fridays.',
        '   :END:',
      ].join('\n'),
    )
  })

  it('continues a multi-line note at the text indent', () => {
    const node = newNode({ id: 'n', log: [entry('01A', '[2026-11-23 Mon 14:02]', 'first\nsecond')] })
    expect(orgLogbook(node)).toBe(
      ':LOGBOOK:\n- Note taken on [2026-11-23 Mon 14:02] \\\\\n  first\n  second\n:END:',
    )
  })

  it('is empty with no live entries; deleted entries are left out', () => {
    expect(orgLogbook(newNode({ id: 'n' }))).toBe('')
    expect(orgLogbook(newNode({ id: 'n', log: [entry('01A', '[2026-11-23 Mon 14:02]', '', true)] }))).toBe('')
  })
})
