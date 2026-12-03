/**
 * The Views nav's icons: one family, drawn here (no icon font), 1.5 stroke in currentColor at the text's
 * size, so they sit with the words and take the theme. Each names its shape in data-icon for tests.
 */
type IconName = 'search' | 'fold-all' | 'unfold-all' | 'help' | 'settings'

const PATHS: Record<IconName, string> = {
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.2 15.2 20 20',
  'fold-all': 'M7 11l5-5 5 5M7 18l5-5 5 5',
  'unfold-all': 'M7 6l5 5 5-5M7 13l5 5 5-5',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.8M12 17.2v.1',
  settings:
    'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
}

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" data-icon={name} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  )
}
