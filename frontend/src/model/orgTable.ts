/**
 * Org tables in a body: runs of lines whose first non-blank character is "|". Pure string code: finding
 * a table, aligning it, and org's moves between cells (Tab, Shift+Tab, Enter, C-c C-c). Widths are
 * UTF-16 code units, so wide characters (CJK, emoji) can misalign.
 */

/** A table's range in a text: start of its first line to the end of its last (no trailing "\n"). */
export type TableBlock = { start: number; end: number }

export type TableRow = { hline: true; cells: [] } | { hline: false; cells: string[] }

export type ParsedTable = { indent: string; rows: TableRow[] }

/** What a move asks for: Tab, Shift+Tab, Enter, or realign in place. */
export type TableMove = 'next' | 'prev' | 'down' | 'align'

const TABLE_LINE = /^[ \t]*\|/
const HLINE = /^[ \t]*\|-/

export function isTableLine(line: string): boolean {
  return TABLE_LINE.test(line)
}

/** Every line of text with where it starts and ends. */
function lines(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = []
  let start = 0
  for (;;) {
    const nl = text.indexOf('\n', start)
    const end = nl === -1 ? text.length : nl
    out.push({ start, end, text: text.slice(start, end) })
    if (nl === -1) return out
    start = nl + 1
  }
}

/** Every table in the text, in order. */
export function tableBlocks(text: string): TableBlock[] {
  if (!text.includes('|')) return []
  const out: TableBlock[] = []
  let open: TableBlock | null = null
  for (const l of lines(text)) {
    if (isTableLine(l.text)) {
      if (open) open.end = l.end
      else open = { start: l.start, end: l.end }
    } else if (open) {
      out.push(open)
      open = null
    }
  }
  if (open) out.push(open)
  return out
}

/** The table holding offset's line, or null when that line is not a table line. */
export function tableBlockAt(text: string, offset: number): TableBlock | null {
  return tableBlocks(text).find((b) => offset >= b.start && offset <= b.end) ?? null
}

/** A row's cells: the text between its "|"s, trimmed; the last "|" may be left off. */
function splitCells(line: string): string[] {
  const body = line.replace(/^[ \t]*\|/, '')
  const parts = body.split('|')
  if (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop()
  return parts.map((c) => c.trim())
}

export function parseTable(source: string): ParsedTable {
  const ls = source.split('\n')
  const indent = /^[ \t]*/.exec(ls[0])![0]
  return {
    indent,
    rows: ls.map((l): TableRow => (HLINE.test(l) ? { hline: true, cells: [] } : { hline: false, cells: splitCells(l) })),
  }
}

/** An aligned table: its lines, and where each data row's cells' text starts in its line. */
type Laid = { lines: string[]; cellStarts: number[][]; widths: number[] }

function layout(t: ParsedTable): Laid {
  const cols = Math.max(1, ...t.rows.map((r) => r.cells.length))
  const widths = Array.from({ length: cols }, (_, c) => Math.max(1, ...t.rows.map((r) => r.cells[c]?.length ?? 0)))
  const out: Laid = { lines: [], cellStarts: [], widths }
  for (const r of t.rows) {
    if (r.hline) {
      out.lines.push(`${t.indent}|${widths.map((w) => '-'.repeat(w + 2)).join('+')}|`)
      out.cellStarts.push([])
      continue
    }
    let line = `${t.indent}|`
    const starts: number[] = []
    widths.forEach((w, c) => {
      starts.push(line.length + 1)
      line += ` ${(r.cells[c] ?? '').padEnd(w)} |`
    })
    out.lines.push(line)
    out.cellStarts.push(starts)
  }
  return out
}

/** The table's source, aligned: columns padded to their widest cell, hlines drawn to match. */
export function alignTable(source: string): string {
  return layout(parseTable(source)).lines.join('\n')
}

/** Which cell of a line the column col is in, and how far into the cell's trimmed text. */
function cellAt(line: string, col: number): { cell: number; into: number } {
  const lead = /^[ \t]*\|?/.exec(line)![0].length
  let cell = 0
  let from = lead
  for (let i = lead; i < col && i < line.length; i++) {
    if (line[i] === '|') {
      cell++
      from = i + 1
    }
  }
  const raw = line.slice(from, line.indexOf('|', from) === -1 ? line.length : line.indexOf('|', from))
  const pad = raw.length - raw.trimStart().length
  const into = Math.max(0, Math.min(col - from - pad, raw.trim().length))
  return { cell, into }
}

/**
 * A move in the table at caret: the text with the table realigned (and a row added when the move
 * runs past the end), and the caret's new offset. Null when the caret is not on a table line.
 */
export function tableMove(text: string, caret: number, move: TableMove): { text: string; caret: number } | null {
  const block = tableBlockAt(text, caret)
  if (!block) return null
  const source = text.slice(block.start, block.end)
  const table = parseTable(source)
  const srcLines = source.split('\n')
  // The caret's row and its column in that row's source line.
  let row = 0
  let lineStart = block.start
  while (row < srcLines.length - 1 && caret > lineStart + srcLines[row].length) {
    lineStart += srcLines[row].length + 1
    row++
  }
  const here = cellAt(srcLines[row], caret - lineStart)
  const cols = Math.max(1, ...table.rows.map((r) => r.cells.length))
  const cell = Math.min(here.cell, cols - 1)
  const isData = (i: number) => i < table.rows.length && !table.rows[i].hline
  const blank = (): TableRow => ({ hline: false, cells: Array<string>(cols).fill('') })

  let target: { row: number; cell: number; into: number }
  switch (move) {
    case 'align':
      // On an hline the caret goes to the line's end (an hline has no cells).
      target = { row, cell, into: here.into }
      break
    case 'next': {
      if (!table.rows[row].hline && cell < cols - 1) {
        target = { row, cell: cell + 1, into: 0 }
        break
      }
      let r = row + 1
      while (r < table.rows.length && table.rows[r].hline) r++
      if (r >= table.rows.length) {
        table.rows.push(blank())
        r = table.rows.length - 1
      }
      target = { row: r, cell: 0, into: 0 }
      break
    }
    case 'prev': {
      if (!table.rows[row].hline && cell > 0) {
        target = { row, cell: cell - 1, into: 0 }
        break
      }
      let r = row - 1
      while (r >= 0 && table.rows[r].hline) r--
      // Nothing before: the first cell (on an hline at the top, the first data row's).
      if (r < 0) r = table.rows.findIndex((x, i) => i >= row && !x.hline)
      target = r === -1 ? { row, cell: 0, into: 0 } : { row: r, cell: r < row ? cols - 1 : 0, into: 0 }
      break
    }
    case 'down': {
      if (isData(row + 1)) {
        target = { row: row + 1, cell, into: 0 }
        break
      }
      table.rows.splice(row + 1, 0, blank())
      target = { row: row + 1, cell, into: 0 }
      break
    }
  }

  const laid = layout(table)
  const aligned = laid.lines.join('\n')
  let off = block.start
  for (let i = 0; i < target.row; i++) off += laid.lines[i].length + 1
  const starts = laid.cellStarts[target.row]
  off += starts.length ? starts[target.cell] + target.into : laid.lines[target.row].length
  return { text: text.slice(0, block.start) + aligned + text.slice(block.end), caret: off }
}

/** A cell's trimmed text, by its absolute range in the body. */
export type CellRange = { start: number; end: number }

/** A table's rows for drawing: hlines, and data rows with each cell's trimmed text as a range of text. */
export function tableCells(text: string, block: TableBlock): ({ hline: true } | { hline: false; cells: CellRange[] })[] {
  const out: ({ hline: true } | { hline: false; cells: CellRange[] })[] = []
  let lineStart = block.start
  for (const line of text.slice(block.start, block.end).split('\n')) {
    if (HLINE.test(line)) out.push({ hline: true })
    else {
      const cells: CellRange[] = []
      let from = /^[ \t]*\|/.exec(line)![0].length
      for (;;) {
        const bar = line.indexOf('|', from)
        const to = bar === -1 ? line.length : bar
        const raw = line.slice(from, to)
        // The empty piece after a closing "|" is not a cell.
        if (bar === -1 && raw.trim() === '' && cells.length > 0) break
        const s = from + (raw.length - raw.trimStart().length)
        cells.push({ start: lineStart + s, end: lineStart + s + raw.trim().length })
        if (bar === -1) break
        from = bar + 1
      }
      out.push({ hline: false, cells })
    }
    lineStart += line.length + 1
  }
  return out
}
