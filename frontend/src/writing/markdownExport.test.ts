import { describe, expect, it } from 'vitest'
import { Store } from '@/store/store'
import { exportBlocks, exportMarkdown, headingSlug, markdownFileName, orgInlineToMarkdown } from './markdownExport'

const add = (store: Store, parentId: string | null, title: string, body?: string) =>
  store.dispatch({ type: 'createChild', parentId, title, body })!.focus!.id

describe('markdownExport (the Mac cases)', () => {
  it('inline org markup becomes Markdown', () => {
    expect(orgInlineToMarkdown('*b*')).toBe('**b**')
    expect(orgInlineToMarkdown('/i/')).toBe('*i*')
    expect(orgInlineToMarkdown('=c=')).toBe('`c`')
    expect(orgInlineToMarkdown('~c~')).toBe('`c`')
    expect(orgInlineToMarkdown('[[https://x.y][X]]')).toBe('[X](https://x.y)')
    expect(orgInlineToMarkdown('[[https://x.y]]')).toBe('<https://x.y>')
    expect(orgInlineToMarkdown('- [ ] a')).toBe('- [ ] a')
    expect(orgInlineToMarkdown('- [x] a')).toBe('- [x] a')
    expect(orgInlineToMarkdown('a\nb')).toBe('a\nb')
    expect(orgInlineToMarkdown('- one\n1. two')).toBe('- one\n1. two')
  })

  it('a subtree exports as headings and prose, without task metadata', async () => {
    const store = await Store.boot(null)
    const essay = add(store, null, 'Essay', 'Intro *now*')
    store.dispatch({ type: 'setTaskField', id: essay, field: 'priority', value: 'A' })
    store.dispatch({ type: 'cycleTodo', id: essay })
    const part = add(store, essay, 'Part', 'P')
    add(store, part, 'Sub')
    expect(exportMarkdown(exportBlocks(store.tree, essay)!)).toBe('# Essay\n\nIntro **now**\n\n## Part\n\nP\n\n### Sub\n')
  })

  it('levels cap at six', async () => {
    const store = await Store.boot(null)
    let parent: string | null = null
    let root = ''
    for (let n = 1; n <= 8; n++) {
      parent = add(store, parent, `L${n}`)
      if (n === 1) root = parent
    }
    const levels = exportBlocks(store.tree, root)!.flatMap((b) => (b.kind === 'heading' ? [b.level] : []))
    expect(levels).toEqual([1, 2, 3, 4, 5, 6, 6, 6])
  })

  it('an empty title is Untitled and a blank body adds nothing', async () => {
    const store = await Store.boot(null)
    const id = add(store, null, '', '\n\n')
    expect(exportBlocks(store.tree, id)).toEqual([{ kind: 'heading', level: 1, text: 'Untitled' }])
  })

  it('a deleted root exports nothing', async () => {
    const store = await Store.boot(null)
    const id = add(store, null, 'Gone')
    add(store, null, 'Kept')
    store.dispatch({ type: 'deleteNode', id })
    expect(exportBlocks(store.tree, id)).toBeNull()
  })

  it('an empty heading below the root adds no heading line, but keeps its prose and children', async () => {
    const store = await Store.boot(null)
    const root = add(store, null, 'Essay')
    const empty = add(store, root, ' ', 'Loose prose')
    add(store, empty, 'Deeper')
    expect(exportMarkdown(exportBlocks(store.tree, root)!)).toBe('# Essay\n\nLoose prose\n\n### Deeper\n')
  })

  it('heading links export by their live title, as anchors inside the piece', async () => {
    const store = await Store.boot(null)
    const essay = add(store, null, 'Essay')
    const other = add(store, null, 'Elsewhere')
    const part = add(store, essay, 'Data retention: why?')
    store.dispatch({ type: 'setBody', id: essay, body: `See [[id:${part}][old name]] and [[id:${other}][x]] and [[id:GONE][lost]].` })
    expect(exportMarkdown(exportBlocks(store.tree, essay)!)).toContain(
      'See [Data retention: why?](#data-retention-why) and Elsewhere and lost.',
    )
    expect(headingSlug('Data retention: why?')).toBe('data-retention-why')
    expect(headingSlug('A  B_c-d!')).toBe('a--b_c-d')
  })

  it('file names drop characters file systems refuse', () => {
    expect(markdownFileName('A/B: notes?')).toBe('AB notes.md')
    expect(markdownFileName('  ')).toBe('Untitled.md')
  })

  it('an org table becomes a GFM table, set off by blank lines, markup converted', () => {
    expect(orgInlineToMarkdown('Shopping:\n| item | qty |\n|------+-----|\n| *milk* | 2 |\n| eggs |\nThen go.')).toBe(
      'Shopping:\n\n| item | qty |\n| --- | --- |\n| **milk** | 2 |\n| eggs |  |\n\nThen go.',
    )
  })

  it('a table alone needs no blank lines; without an hline the first row is the header', () => {
    expect(orgInlineToMarkdown('|a|b|\n|c|d|')).toBe('| a | b |\n| --- | --- |\n| c | d |')
  })
})
