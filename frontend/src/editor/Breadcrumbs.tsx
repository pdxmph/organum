import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useStore, useStoreContext } from '@/store/useStore'
import { ShownTitle } from '@/editor/useLinkTitles'

/** "Home" plus the zoomed node's ancestors, each a link that zooms there. Nothing at the root. */
export function Breadcrumbs({ zoomId }: { zoomId: string | null }) {
  const store = useStoreContext()
  const tree = useStore(store, (s) => s.tree)
  const ancestors = useMemo(() => (zoomId ? tree.ancestors(zoomId) : []), [tree, zoomId])
  if (zoomId === null) return null
  return (
    <nav aria-label="Breadcrumbs" className="breadcrumbs">
      <Link to="/outline">Home</Link>
      {ancestors.map((node) => (
        <Link key={node.id} to={`/n/${node.id}`}>
          <ShownTitle title={node.title} />
        </Link>
      ))}
    </nav>
  )
}
