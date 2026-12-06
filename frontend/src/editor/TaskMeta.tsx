import { Link } from 'react-router-dom'
import { parseOrgTimestamp, shortDate } from '@/model/orgDate'
import { isDone, type Node } from '@/model/types'
import { orgPlanning } from '@/look'

const LABEL = { scheduled: 'Scheduled', deadline: 'Deadline', closed: 'Closed' } as const

function MetaDate({ kind, value }: { kind: 'scheduled' | 'deadline' | 'closed'; value: string }) {
  const t = parseOrgTimestamp(value)
  return (
    <span className={`meta-date meta-date--${kind}`}>
      {LABEL[kind]}{' '}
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

/** The priority on the headline, after the state (org's `[#A]`, shown as the letter alone). Null without one. */
export function PriorityCookie({ node, org = false }: { node: Node; org?: boolean }) {
  return node.priority ? (
    <span className="meta-priority" data-priority={node.priority} aria-label={`Priority ${node.priority}`} title={`Priority ${node.priority}`}>
      {/* Org look (issue #89): org's cookie, [#A]. */}
      {org ? `[#${node.priority}]` : node.priority}
    </span>
  ) : null
}

/** The tags at the right end of the headline (org's `:work:home:`, shown as plain words), each a link to its tag page. Null without any. */
export function HeadlineTags({ node, org = false }: { node: Node; org?: boolean }) {
  if (node.tags.length === 0) return null
  // Org look (issue #89): `:work:home:`, the colons muted, each tag still a link.
  if (org) {
    return (
      <span className="row-tags row-tags--org">
        <span className="org-colon">:</span>
        {node.tags.map((tag) => (
          <span key={tag}>
            <Link className="meta-tag" to={`/tag/${encodeURIComponent(tag)}`}>
              {tag}
            </Link>
            <span className="org-colon">:</span>
          </span>
        ))}
      </span>
    )
  }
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
export function TaskMeta({ node, inline, org = false }: { node: Node; inline?: boolean; org?: boolean }) {
  const closed = isDone(node.todo) ? node.closed : null
  if (!node.scheduled && !node.deadline && !closed) return null
  // Org look (issue #89): the planning line as org writes it, raw stamps in the mono face.
  if (org) {
    return (
      <div className={inline ? 'task-meta task-meta--inline task-meta--org' : 'task-meta task-meta--org'}>
        {orgPlanning({ deadline: node.deadline, scheduled: node.scheduled, closed }).map((p) => (
          <span key={p} className={`meta-date meta-date--${p.slice(0, p.indexOf(':')).toLowerCase()}`}>
            {p}
          </span>
        ))}
      </div>
    )
  }
  return (
    <div className={inline ? 'task-meta task-meta--inline' : 'task-meta'}>
      {node.scheduled && <MetaDate kind="scheduled" value={node.scheduled} />}
      {node.deadline && <MetaDate kind="deadline" value={node.deadline} />}
      {closed && <MetaDate kind="closed" value={closed} />}
    </div>
  )
}
