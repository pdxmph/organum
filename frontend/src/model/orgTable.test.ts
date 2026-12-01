import { describe, expect, it } from 'vitest'
import { alignTable, parseTable, tableBlockAt, tableBlocks, tableCells, tableMove } from './orgTable'

/** A text with "^" marking the caret: the text without it, and the caret's offset. */
function at(marked: string): [string, number] {
  const i = marked.indexOf('^')
  return [marked.slice(0, i) + marked.slice(i + 1), i]
}

/** A move's result with the caret marked "^". */
function run(move: Parameters<typeof tableMove>[2], marked: string): string | null {
  const [text, caret] = at(marked)
  const r = tableMove(text, caret, move)
  return r && r.text.slice(0, r.caret) + '^' + r.text.slice(r.caret)
}

describe('tableBlockAt / tableBlocks', () => {
  const text = 'intro\n| a | b |\n|---+---|\n  | c | d |\nafter\n|x|'
  it('finds the run of | lines holding the caret', () => {
    const b = tableBlockAt(text, text.indexOf('c'))!
    expect(text.slice(b.start, b.end)).toBe('| a | b |\n|---+---|\n  | c | d |')
  })
  it('is null off a table line', () => {
    expect(tableBlockAt(text, 2)).toBeNull()
    expect(tableBlockAt(text, text.indexOf('after') + 2)).toBeNull()
  })
  it('lists every block', () => {
    expect(tableBlocks(text).map((b) => text.slice(b.start, b.end))).toEqual(['| a | b |\n|---+---|\n  | c | d |', '|x|'])
  })
  it('counts a caret at the end of a table line', () => {
    expect(tableBlockAt('|a', 2)).not.toBeNull()
  })
  it('does not take a | that is not first on its line', () => {
    expect(tableBlocks('a | b | c')).toEqual([])
  })
})

describe('parseTable', () => {
  it('splits cells, trailing | optional, and spots hlines', () => {
    expect(parseTable('|name|qty\n|-\n| x | 1 |').rows).toEqual([
      { hline: false, cells: ['name', 'qty'] },
      { hline: true, cells: [] },
      { hline: false, cells: ['x', '1'] },
    ])
  })
  it('keeps the first row\'s indentation', () => {
    expect(parseTable('  |a|').indent).toBe('  ')
  })
})

describe('alignTable', () => {
  it('pads columns to their widest cell, hlines with +', () => {
    expect(alignTable('|name|qty\n|-\n|apples|12|\n|x')).toBe(
      '| name   | qty |\n|--------+-----|\n| apples | 12  |\n| x      |     |',
    )
  })
  it('gives an empty column a width of one', () => {
    expect(alignTable('|')).toBe('|   |')
  })
  it('indents every row as the first', () => {
    expect(alignTable('  |a|\n|bb|')).toBe('  | a  |\n  | bb |')
  })
})

describe('tableMove next (Tab)', () => {
  it('aligns a fresh row and goes to the next cell', () => {
    expect(run('next', '|name^|qty')).toBe('| name | ^qty |')
  })
  it('wraps to the next row\'s first cell', () => {
    expect(run('next', '|a|b^|\n|c|d|')).toBe('| a | b |\n| ^c | d |')
  })
  it('skips an hline', () => {
    expect(run('next', '|a|b^|\n|-\n|c|d|')).toBe('| a | b |\n|---+---|\n| ^c | d |')
  })
  it('adds a row past the end', () => {
    expect(run('next', '|a|b^|')).toBe('| a | b |\n| ^  |   |')
  })
  it('keeps text after the table', () => {
    expect(run('next', 'x\n|a|b^|\nafter')).toBe('x\n| a | b |\n| ^  |   |\nafter')
  })
  it('expands |- into an hline and goes below it', () => {
    expect(run('next', '|name|qty|\n|-^')).toBe('| name | qty |\n|------+-----|\n| ^     |     |')
    expect(run('next', '|a|\n|-^\n|b|')).toBe('| a |\n|---|\n| ^b |')
  })
  it('is null off a table', () => {
    expect(run('next', 'plain^')).toBeNull()
  })
})

describe('tableMove prev (Shift+Tab)', () => {
  it('goes to the previous cell', () => {
    expect(run('prev', '| a | b^ |')).toBe('| ^a | b |')
  })
  it('wraps back over an hline to the previous row\'s last cell', () => {
    expect(run('prev', '| a | b |\n|---+---|\n| ^c | d |')).toBe('| a | ^b |\n|---+---|\n| c | d |')
  })
  it('stays in the first cell', () => {
    expect(run('prev', '| a^ | b |')).toBe('| ^a | b |')
  })
})

describe('tableMove down (Enter)', () => {
  it('goes to the same column one row down', () => {
    expect(run('down', '| a | b^ |\n| c | d |')).toBe('| a | b |\n| c | ^d |')
  })
  it('adds a row at the end', () => {
    expect(run('down', '| a | b^ |')).toBe('| a | b |\n|   | ^  |')
  })
  it('adds a row above an hline instead of crossing it', () => {
    expect(run('down', '| a^ |\n|---|\n| c |')).toBe('| a |\n| ^  |\n|---|\n| c |')
  })
})

describe('tableMove align (Opt+X)', () => {
  it('stays at the same place in the cell', () => {
    expect(run('align', '|apples|1|\n|x|ab^c|')).toBe('| apples | 1   |\n| x      | ab^c |')
  })
  it('clamps an offset in the cell\'s padding', () => {
    expect(run('align', '| a     ^ |')).toBe('| a^ |')
  })
})

describe('tableCells', () => {
  it('gives each cell\'s trimmed text as a range of the body', () => {
    const text = 'x\n| ab | c |\n|-'
    const rows = tableCells(text, tableBlockAt(text, 3)!)
    expect(rows[1]).toEqual({ hline: true })
    const cells = (rows[0] as { cells: { start: number; end: number }[] }).cells
    expect(cells.map((c) => text.slice(c.start, c.end))).toEqual(['ab', 'c'])
    expect(tableCells('|a|b', { start: 0, end: 4 })[0]).toEqual({ hline: false, cells: [{ start: 1, end: 2 }, { start: 3, end: 4 }] })
  })
})
