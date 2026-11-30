import { Link } from 'react-router-dom'
import { parseOrgTimestamp, shortDate } from '@/model/orgDate'
import { isDone, type Node } from '@/model/types'

function MetaDate({ kind, value }: { kind: 'scheduled' | 'deadline' | 'closed'; value: string }) {
  const t = parseOrgTimestamp(value)
  return (
    <span className={`meta-date meta-date--${kind}`}>
      {kind.toUpperCase()}{' '}
      {t ? (
        <>
          <time dateTime={t.date}>{shortDate(t.date)}</time>
          {t.time && ` ${t.time}`}
          {t.rest && ` ${t.rest}`}
        </>
      ) : (
        value
      )}
    </span>
  )
}

/** The priority cookie on the headline, after the state (org: `* TODO [#A] Title`). Null without one. */
export function PriorityCookie({ node }: { node: Node }) {
  return node.priority ? (
    <span className="meta-priority" data-priority={node.priority}>
      [#{node.priority}]
    </span>
  ) : null
}

/** The tags at the right end of the headline, org style `:work:home:`, each a link to its tag page. Null without any. */
export function HeadlineTags({ node }: { node: Node }) {
  if (node.tags.length === 0) return null
  return (
    <span className="row-tags">
      {node.tags.map((tag) => (
        <Link key={tag} className="meta-tag" to={`/tag/${encodeURIComponent(tag)}`}>
          {tag}
        </Link>
      ))}
    </span>
  )
}

/** The planning line under a headline: SCHEDULED, DEADLINE, and CLOSED when done. Null when there is none. */
export function TaskMeta({ node, inline }: { node: Node; inline?: boolean }) {
  const closed = isDone(node.todo) ? node.closed : null
  if (!node.scheduled && !node.deadline && !closed) return null
  return (
    <div className={inline ? 'task-meta task-meta--inline' : 'task-meta'}>
      {node.scheduled && <MetaDate kind="scheduled" value={node.scheduled} />}
      {node.deadline && <MetaDate kind="deadline" value={node.deadline} />}
      {closed && <MetaDate kind="closed" value={closed} />}
    </div>
  )
}
