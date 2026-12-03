import { useEffect } from 'react'
import { SECTIONS, type WhichKeyEntry } from './emacs'
import { dropPrefix, useEcho, useKeyBindings, useWhichKeyMenu } from './emacsMode'

/** The most entries one column of a section holds before the section starts another. */
export const SECTION_ROWS = 8

export type MenuSection = { heading: string | null; columns: WhichKeyEntry[][] }

/**
 * The which-key menu's entries grouped by what they're for, under small headings, in `SECTIONS`'
 * order with anything unsectioned last as "More" (issue #44): the menu is a training aid, so it
 * shows the keys by kind. A section longer than `rows` runs on into another column. With no entry
 * sectioned, one section without a heading.
 */
export function menuSections(entries: WhichKeyEntry[], rows = SECTION_ROWS): MenuSection[] {
  const anyHeading = entries.some((e) => e.section)
  const sections: MenuSection[] = []
  for (const name of [...SECTIONS, null]) {
    const these = entries.filter((e) => (e.section ?? null) === name)
    if (these.length === 0) continue
    const columns: WhichKeyEntry[][] = []
    for (let i = 0; i < these.length; i += rows) columns.push(these.slice(i, i + rows))
    sections.push({ heading: name ?? (anyHeading ? 'More' : null), columns })
  }
  return sections
}

/**
 * Emacs keys' echo area, at the bottom of the window: a pending prefix ("C-c C-x-"), "Quit" after
 * C-g, "C-c C-y is undefined". A field losing the keyboard drops a pending prefix. Above it, with
 * which-key on (Doom, or Emacs with the setting), the keys that can follow the prefix (issue #27).
 */
export function EchoLine() {
  const keys = useKeyBindings()
  const echo = useEcho()
  const menu = useWhichKeyMenu()
  const on = keys !== 'organon'
  useEffect(() => {
    if (!on) return
    document.addEventListener('focusout', dropPrefix)
    return () => document.removeEventListener('focusout', dropPrefix)
  }, [on])
  if (!on && echo === '') return null
  return (
    <>
      {menu && (
        <div className="which-key" data-testid="which-key" aria-label={`Keys after ${menu.prefix}`}>
          <div className="which-key-prefix">{menu.prefix}</div>
          <div className="which-key-sections">
            {menuSections(menu.entries).map((section) => (
              <section className="which-key-section" key={section.heading ?? ''}>
                {section.heading && <h3 className="which-key-heading">{section.heading}</h3>}
                <div className="which-key-columns">
                  {section.columns.map((column, i) => (
                    <ul className="which-key-entries" key={i}>
                      {column.map((entry) => (
                        <li key={entry.key}>
                          <kbd>{entry.key}</kbd>
                          <span className="which-key-arrow" aria-hidden="true">
                            →
                          </span>
                          <span className={entry.isGroup ? 'which-key-group' : undefined}>{entry.label}</span>
                        </li>
                      ))}
                    </ul>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
      <div className="echo-line" role="status" aria-live="polite">
        {echo}
      </div>
    </>
  )
}
