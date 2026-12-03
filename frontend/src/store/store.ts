import { decodeTime, isValid, monotonicFactory } from 'ulidx'
import { runCommand, type Command, type Focus, type Result } from '../model/commands'
import type { LogEntry } from '../model/log'
import { Tree } from '../model/tree'
import {
  DEFAULT_TODO_STATES,
  TODO_STATES_KEY,
  asTodoStates,
  sameStates,
  setTodoStates,
  todoStatesProblem,
  type TodoStates,
} from '../model/todoStates'
import { wins, type NodeField, type Op, type Stamp, type StoredNode } from '../model/types'
import { openDb, type Db, type PutOptions } from './db'

/**
 * A synced setting as this device holds it (issue #39): the value, its last-writer-wins stamp, and whether it waits
 * to be sent. Kept in the meta store under `setting:<key>`.
 */
export type SettingRecord = { value: unknown; ts: number; op_id: string; dirty: boolean }

/** A setting as the server answers with it. */
export type RemoteSetting = { value: unknown; ts: number; op_id: string }

const settingMeta = (key: string) => `setting:${key}`

/** How long consecutive typing on one field collapses into a single op. */
export const COALESCE_MS = 500

/** The caret in one note of a node's log (the drawer's entry `entryId`), at `offset` or else the text's end. */
export type NoteFocus = { kind: 'note'; id: string; entryId: string; offset?: number }

/** Where the caret is: a row's title or body (the model's Focus), or one of its notes. */
export type EditorFocus = Focus | NoteFocus

export function isNoteFocus(f: EditorFocus | null | undefined): f is NoteFocus {
  return !!f && 'kind' in f && f.kind === 'note'
}

/** An undo or redo: the replayed ops, and the focus it returns to (which may be a note). */
export type HistoryResult = Omit<Result, 'focus'> & { focus?: EditorFocus }

/** One undo step: a dispatched command's ops, its inverse, and the focus on either side. */
type Entry = { ops: Op[]; inverse: Op[]; focusBefore: EditorFocus | null; focusAfter: EditorFocus | null }

/** The typing group the top undo entry belongs to: one field of one node, since `since`. */
type TypingGroup = { id: string; field: 'title' | 'body'; since: number }

export type DispatchOptions = {
  /** false: apply and persist, but put nothing on the undo stack (boot-time scaffolding). */
  history?: boolean
  /**
   * true: a scaffold row. Its create is held out of the outbox (never
   * pushed) until a local op uses the row; unused, it is purged with no op
   * (purgeScaffold). Use with history: false.
   */
  held?: boolean
}

export type BootOptions = {
  /** Opens a fresh connection after a failed write (tests inject one). */
  reopen?: () => Promise<Db | null>
}

/**
 * One write: ops and the nodes they touch (with their stamps), as they were
 * when the ops ran. `remote` batches hold pulled ops.
 */
type Batch = {
  ops: Op[]
  nodes: StoredNode[]
  remote: boolean
  /** Local batches: hold the ops, or release held ones (see PutOptions). */
  put?: PutOptions
  /** Instead of a put: delete these node rows and ops (a purged scaffold). */
  purge?: { nodes: string[]; ops: string[] }
}

/**
 * Typing ops waiting to be written: the latest op for one (node_id, field),
 * the node after it, and the held creates the typing released.
 */
type Buffer = { op: Op; node: StoredNode; release: string[]; timer: ReturnType<typeof setTimeout> }

/** The node ids an op refers to: its own, and the parent a create or a move puts something under. */
function referenced(op: Op): string[] {
  const ids = [op.node_id]
  if (op.kind === 'set' && op.field === 'parent_id' && typeof op.value === 'string') ids.push(op.value)
  if (op.kind === 'create') {
    const parent = (op.value as { parent_id?: unknown } | undefined)?.parent_id
    if (typeof parent === 'string') ids.push(parent)
  }
  return ids
}

/** A row nothing has been put in: live, no title, no body, no children (deleted ones included). */
function unused(tree: Tree, id: string): boolean {
  const n = tree.nodes.get(id)
  return (
    !!n &&
    n.deleted_at === null &&
    n.title === '' &&
    n.body === '' &&
    !tree.storedChildren.get(id)?.size
  )
}

/** Whether an undo step is the addLogEntry of entryId on node id: one live entry set, undone by its tombstone. */
function addsEntry(entry: Entry, id: string, entryId: string): boolean {
  const [op, ...rest] = entry.ops
  const [undo, ...more] = entry.inverse
  const only = (o: Op | undefined, deleted: boolean) =>
    o?.kind === 'set' &&
    o.field === 'log' &&
    o.node_id === id &&
    Array.isArray(o.value) &&
    o.value.length === 1 &&
    (o.value[0] as LogEntry).id === entryId &&
    (o.value[0] as LogEntry).deleted === deleted
  return rest.length === 0 && more.length === 0 && only(op, false) && only(undo, true)
}

/** Whether this device can reach the API: 'signed_out' once the server wants a fresh sign-in. */
export type AuthState = 'ok' | 'signed_out'

/** The one word the corner shows. */
export type SyncState = 'synced' | 'syncing' | 'offline' | 'signed_out'

/**
 * The caret on either side of a text edit (the store never sees the caret
 * while typing): undo puts it where the change began, redo where it ended.
 */
function editFocus(id: string, field: Focus['field'], before: string, after: string): [Focus, Focus] {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = 0
  const room = Math.min(before.length, after.length) - start
  while (end < room && before[before.length - 1 - end] === after[after.length - 1 - end]) end++
  return [
    { id, field, offset: start },
    { id, field, offset: after.length - end },
  ]
}

/** The ULID time limit (2^48 - 1 ms); ulidx throws past it. */
const ULID_TIME_MAX = 2 ** 48 - 1

/**
 * One millisecond past the time of the newest ULID among ids (sorted keys,
 * so the last valid one), or 0 when there is none. Ids that are not ULIDs
 * (a test's or another client's) are passed over.
 */
function floorAfter(ids: string[]): number {
  for (let i = ids.length - 1; i >= 0; i--) {
    if (!isValid(ids[i])) continue
    // isValid passes a key past the ULID time limit (first character above
    // '7'), which decodeTime throws on; it sorts last, so skip it too.
    try {
      return Math.min(decodeTime(ids[i]) + 1, ULID_TIME_MAX)
    } catch {
      continue
    }
  }
  return 0
}

/**
 * The single in-memory state the UI reads. Commands change `tree` and notify
 * subscribers synchronously; persistence follows asynchronously, ops before
 * the nodes they touch, so the log is always at least as new as the nodes.
 *
 * `tree` is replaced (never mutated) on every change, so it is safe to select
 * by reference.
 */
/** The pickers a row opens: the whole task picker (Opt+K), or one focused on a single field (issue #72). */
export type PickerKind = 'task' | 'scheduled' | 'deadline' | 'tags' | 'state'

/** The [[ heading picker's place: the row and field it inserts into, and where the typed "[[" starts. */
export type LinkPickerState = { id: string; field: 'title' | 'body'; start: number }

export class Store {
  tree = new Tree()
  deviceId = ''
  storageUnavailable = false
  focus: EditorFocus | null = null
  zoomId: string | null = null
  /** The node the task picker is open for, or null when it is closed. */
  picker: string | null = null
  /** Which picker `picker` names: the whole task picker, or a focused one (issue #72). Read only while `picker` is set. */
  pickerKind: PickerKind = 'task'
  /** The row the teleport palette is open for, or null when it is closed. */
  teleport: string | null = null
  /** The [[ heading picker: the field it inserts into and where the typed "[[" starts, or null when closed. */
  linkPicker: LinkPickerState | null = null
  /**
   * The rows whose log drawer is open. Per device and per session: never
   * persisted or synced. Replaced (never mutated) on change, so it is safe to select by reference.
   */
  openDrawers: ReadonlySet<string> = new Set()
  /**
   * The row whose notes the docked panel shows. Per device and per session:
   * never persisted or synced, and independent of `openDrawers`.
   */
  notesPanel: string | null = null
  auth: AuthState = 'ok'
  sync: SyncState = 'synced'
  /** How many ops sync gave up on (meta `quarantine`); the client sets it after each push. */
  quarantined = 0
  /**
   * False only while a sync loop's first run since boot is still going (the
   * loop clears it as it starts and sets it when that run ends, however it
   * ends). With no loop (no storage) there is nothing to wait for. A deep
   * link to a node this device does not have yet waits for it before giving up.
   */
  firstSyncSettled = true
  /**
   * Counts local changes (dispatch, undo, redo), so the sync loop can tell a
   * notify that added to the outbox from one that only moved focus or
   * applied pulled ops.
   */
  localOpCount = 0
  /**
   * The TODO states (issue #39), mirrored into model/todoStates' registry. Replaced (never mutated) on change, so
   * views that style by state select it to re-render.
   */
  todoStates: TodoStates = DEFAULT_TODO_STATES

  private db: Db | null = null
  /** Synced settings by key (only `todo_states` so far). */
  private settings = new Map<string, SettingRecord>()
  private reopen: () => Promise<Db | null> = openDb
  /** Batches not yet written, oldest first. A failed write leaves them here for the next attempt. */
  private unsent: Batch[] = []
  /**
   * Every op_id this store has applied or found in the log at boot, local
   * and remote, so a pulled op seen before (our own echoed back, or a
   * re-pulled page) is skipped without touching the tree.
   */
  private applied = new Set<string>()
  /** Scaffold rows whose create is held out of the outbox: node id to the create's op_id. */
  private held = new Map<string, string>()
  private listeners = new Set<() => void>()
  private undoStack: Entry[] = []
  private redoStack: Entry[] = []
  private buffer: Buffer | null = null
  /** Set while the top undo entry is typing that later keystrokes may join. */
  private typing: TypingGroup | null = null
  /** The tail of the IndexedDB write chain; writes run one batch at a time, in order. */
  private writes: Promise<void> = Promise.resolve()
  /** Monotonic, so ops stamped in the same millisecond still order by op_id. */
  private readonly ulid = monotonicFactory()
  /**
   * The least time a new id may encode: just past the newest op_id in the
   * log at boot. The outbox is sent in op_id order, so an id from a clock
   * that stepped back between sessions must still sort after every earlier
   * op (a set pushed ahead of its node's create would fold to nothing).
   */
  private idFloor = 0
  private readonly newId = () => this.ulid(Math.max(Date.now(), this.idFloor))

  /** Loads the persisted outline. A null db (or one that fails to load) runs in memory only. */
  static async boot(db: Db | null, { reopen = openDb }: BootOptions = {}): Promise<Store> {
    const store = new Store()
    store.reopen = reopen
    if (db) {
      try {
        // Keys only: the op log is not read at boot.
        const [{ nodes, meta }, ids, held] = await Promise.all([db.loadNodesAndMeta(), db.opIds(), db.heldOps()])
        store.tree.load(nodes)
        store.applied = new Set(ids)
        for (const op of held) if (op.kind === 'create' && store.tree.nodes.has(op.node_id)) store.held.set(op.node_id, op.op_id)
        store.idFloor = floorAfter(ids)
        store.deviceId = meta.device_id ?? ''
        store.loadSettings(meta)
        if (!store.deviceId) {
          store.deviceId = store.newId()
          await db.setMeta('device_id', store.deviceId)
        }
        store.db = db
      } catch {
        store.tree = new Tree()
        store.applied = new Set()
        store.held = new Map()
      }
    }
    if (!store.db) {
      store.storageUnavailable = true
      store.deviceId ||= store.newId()
    }
    return store
  }

  /** Runs cmd against the tree. Returns null (and changes nothing) when the command does nothing. */
  dispatch(cmd: Command, { history = true, held = false }: DispatchOptions = {}): Result | null {
    const now = Date.now()
    const run = (ts: number) =>
      runCommand(this.tree, cmd, {
        deviceId: this.deviceId,
        now: () => ts,
        newId: () => this.newId(),
        zoomId: this.zoomId,
      })
    let result = run(now)
    if (!result) return null
    // A field it writes carries a stamp ahead of this clock (a pulled op
    // from a device running ahead): run again stamped past it, so the edit
    // still wins. The command is a pure function of the tree, so the rerun
    // writes the same values (Review Focus 3: nothing typed is lost).
    const ts = this.pastStamps(result.ops, now)
    if (ts !== now) result = run(ts)!
    if (history) this.record(cmd, result, now)
    else this.typing = null
    this.apply(result.ops, result.focus ?? null, true, held)
    return result
  }

  /** Whether id is a scaffold row whose create is still held out of the outbox. */
  isHeld(id: string): boolean {
    return this.held.has(id)
  }

  /**
   * Removes a held scaffold that is still unused (no title, body or
   * children) as if it never existed: out of the tree, its row and its
   * create deleted from IndexedDB, no op. Returns false, changing nothing,
   * for any other row (a released scaffold is a real row now).
   */
  purgeScaffold(id: string): boolean {
    if (!this.held.has(id) || !unused(this.tree, id)) return false
    const tree = this.tree.clone()
    this.purgeIn(tree, id)
    this.tree = tree
    this.pruneDialogs()
    this.notify()
    return true
  }

  /** Takes a held scaffold out of tree (a clone about to be swapped in) and queues its purge. */
  private purgeIn(tree: Tree, id: string) {
    const opId = this.held.get(id)!
    this.held.delete(id)
    this.applied.delete(opId)
    tree.remove(id)
    if (this.db) this.queue({ ops: [], nodes: [], remote: false, purge: { nodes: [id], ops: [opId] } })
  }

  /**
   * After remote changes to `changed`: purges each held, unused scaffold
   * they crowd, one whose view now holds other live rows, or whose parent
   * is gone. A view is touched when a changed node sits in it or is its parent.
   */
  private purgeCrowded(tree: Tree, changed: Set<string>) {
    if (this.held.size === 0) return
    const touched = new Set<string | null>()
    for (const id of changed) {
      touched.add(id)
      touched.add(tree.nodes.get(id)?.parent_id ?? null)
      touched.add(tree.effectiveParent(id))
    }
    for (const id of [...this.held.keys()]) {
      if (!unused(tree, id)) continue
      const stored = tree.nodes.get(id)!.parent_id
      const view = tree.effectiveParent(id)
      if (!touched.has(stored) && !touched.has(view)) continue
      const parent = stored === null ? null : tree.nodes.get(stored)
      const orphaned = stored !== null && (!parent || parent.deleted_at !== null)
      if (orphaned || tree.children(view).length > 1) this.purgeIn(tree, id)
    }
  }

  /** The held creates ops use (by node_id, or as the parent they put something under), released here. */
  private releaseFor(ops: Op[]): string[] {
    if (this.held.size === 0) return []
    const out: string[] = []
    for (const op of ops) {
      for (const id of referenced(op)) {
        const opId = this.held.get(id)
        if (opId === undefined) continue
        this.held.delete(id)
        out.push(opId)
      }
    }
    return out
  }

  /**
   * now, or just past the current stamp of the fields ops touch, each
   * (node_id, field) checked against its own stamp, when one is ahead of
   * now. Local commands, undo and redo use it so they beat a pulled op from
   * a clock running ahead. A stamp in the same millisecond is left to the
   * op_id tie-break.
   */
  private pastStamps(ops: Op[], now: number): number {
    let ts = now
    for (const op of ops) {
      // A create replays as an undelete when the node exists (see replay).
      const field = op.kind === 'set' ? op.field : 'deleted_at'
      const stamp = field && this.tree.fieldTs.get(op.node_id)?.[field]
      if (stamp && stamp.ts > ts) ts = stamp.ts + 1
    }
    return ts
  }

  /**
   * Pushes an undo entry. Typing on the same field of the same node within
   * COALESCE_MS of the group's first keystroke joins the top entry instead
   * (as the op log coalesces it): the newer set op replaces the older one,
   * and the entry keeps its original inverse and focusBefore.
   */
  private record(cmd: Command, result: Result, now: number) {
    this.redoStack = []
    const typed =
      cmd.type === 'setTitle'
        ? { id: cmd.id, field: 'title' as const, text: cmd.title }
        : cmd.type === 'setBody'
          ? { id: cmd.id, field: 'body' as const, text: cmd.body }
          : null
    let focusBefore: EditorFocus | null = this.focus
    let focusAfter: EditorFocus | null = result.focus ?? null
    if (typed) {
      const prior = this.tree.nodes.get(typed.id)![typed.field]
      ;[focusBefore, focusAfter] = editFocus(typed.id, typed.field, prior, typed.text)
    }
    const g = this.typing
    const top = this.undoStack[this.undoStack.length - 1]
    if (typed && g && top && g.id === typed.id && g.field === typed.field && now - g.since < COALESCE_MS) {
      top.ops = result.ops
      top.focusAfter = focusAfter
      return
    }
    this.undoStack.push({ ops: result.ops, inverse: result.inverse, focusBefore, focusAfter })
    this.typing = typed && { id: typed.id, field: typed.field, since: now }
  }

  /** Reverses the last dispatch with freshly stamped ops. */
  undo(): HistoryResult | null {
    const entry = this.undoStack.pop()
    if (!entry) return null
    this.typing = null
    this.redoStack.push(entry)
    return this.replay(entry.inverse, entry.ops, entry.focusBefore)
  }

  /** Re-applies the last undone dispatch with freshly stamped ops. */
  redo(): HistoryResult | null {
    const entry = this.redoStack.pop()
    if (!entry) return null
    this.typing = null
    this.undoStack.push(entry)
    return this.replay(entry.ops, entry.inverse, entry.focusAfter)
  }

  /**
   * Applies ops pulled from the server under last-writer-wins. Ops already
   * applied are skipped; a stale op loses to the stamp it meets and changes
   * nothing, but is still logged. Never touches undo, redo or the typing
   * group: remote changes are not the user's to undo. Notifies once when
   * anything changed; the ops (and the nodes they changed) are written as
   * remote, behind any buffered typing so no node lands ahead of its op.
   * `applied` counts the ops not seen before (whether or not they won).
   */
  applyRemote(ops: Op[]): { changed: string[]; applied: number } {
    const fresh: Op[] = []
    for (const op of ops) {
      if (this.applied.has(op.op_id)) continue
      this.applied.add(op.op_id)
      fresh.push(op)
    }
    if (fresh.length === 0) return { changed: [], applied: 0 }
    const tree = this.tree.clone()
    const changed = new Set<string>()
    for (const op of fresh) if (tree.applyOp(op)) changed.add(op.node_id)
    if (changed.size > 0) {
      this.purgeCrowded(tree, changed)
      this.tree = tree
      this.pruneDialogs()
      this.notify()
    }
    this.flushBuffer()
    this.write(fresh, this.storedNodes(changed), true)
    return { changed: [...changed], applied: fresh.length }
  }

  /**
   * Takes the ts the server stored for local ops it clamped (what
   * `Db.markSynced` returns) into the tree's stamps, and persists the
   * re-stamped nodes. Values do not change; a later op between the clamped
   * and the original ts can now win, as it does on the server.
   */
  restamp(ops: Op[]) {
    const tree = this.tree.clone()
    const changed = new Set<string>()
    for (const op of ops) if (tree.restamp(op)) changed.add(op.node_id)
    if (changed.size === 0) return
    this.tree = tree
    this.notify()
    this.flushBuffer()
    this.write([], this.storedNodes(changed), false)
  }

  /**
   * Merges nodes from a server snapshot (first sync on this device) under
   * per-field last-writer-wins, through the same applyOp as everything else:
   * a node not here yet is created from the row at its earliest stamp, then
   * each field is set at its own stamp, so a field edited here more recently
   * keeps the local value. `log` merges entry by entry, each at its own
   * stored stamp (a set op would stamp every entry with the field's newest
   * stamp, so a later edit of an older note would lose here and win on the
   * server). No ops are logged (the snapshot carries none);
   * changed nodes are written as remote. Never touches undo or the typing group.
   */
  mergeSnapshot(nodes: StoredNode[]): { changed: string[] } {
    const tree = this.tree.clone()
    const changed = new Set<string>()
    for (const { _ts, ...node } of nodes) {
      const stamps = Object.entries(_ts ?? {}).filter(([f]) => f in node && f !== 'id') as Array<[NodeField, Stamp]>
      const synthetic = (s: Stamp, kind: Op['kind'], field?: NodeField): Op => ({
        op_id: s.op_id,
        device_id: '',
        node_id: node.id,
        kind,
        ...(field ? { field, value: node[field] } : { value: node }),
        ts: s.ts,
      })
      if (!tree.nodes.has(node.id)) {
        const first = stamps.reduce<Stamp>(
          (m, [, s]) => (s.ts < m.ts || (s.ts === m.ts && s.op_id < m.op_id) ? s : m),
          stamps[0]?.[1] ?? { ts: 0, op_id: '' },
        )
        // The create carries no notes when the row stamps its log: those are
        // merged below at their own stamps (a create would stamp them all).
        const create = synthetic(first, 'create')
        if (stamps.some(([f]) => f === 'log')) create.value = { ...node, log: [] }
        if (tree.applyOp(create)) changed.add(node.id)
      }
      for (const [field, s] of stamps) {
        // Notes merge entry by entry at each entry's own stored stamp, not the field's.
        const applied = field === 'log'
          ? tree.mergeStoredLog(node.id, Array.isArray(node.log) ? node.log : [], s)
          : tree.applyOp(synthetic(s, 'set', field))
        if (applied) changed.add(node.id)
      }
    }
    if (changed.size === 0) return { changed: [] }
    this.purgeCrowded(tree, changed)
    this.tree = tree
    this.pruneDialogs()
    this.notify()
    this.flushBuffer()
    this.write([], this.storedNodes(changed), true)
    return { changed: [...changed] }
  }

  /**
   * The one-time log reload (meta `log_reload`, set when the database is
   * upgraded from a build before notes): for each snapshot node that exists
   * here, its log and `log` stamp are replaced outright by the snapshot's,
   * erasing any partial log an older build saved. Nodes not here are left to
   * the pull; no other field is touched and no op is logged.
   *
   * The snapshot does not hold this device's unsent note edits, so they are
   * applied again on top: `pending` (the outbox, read by the caller) and the
   * local ops not yet written (the typing buffer, unsent batches). The log
   * merges by entry and stamp, so an op applied twice changes nothing.
   * Changed nodes are written as remote. Never touches undo or the typing group.
   */
  reloadLogs(nodes: StoredNode[], pending: Op[] = []): { changed: string[] } {
    const tree = this.tree.clone()
    const changed = new Set<string>()
    for (const node of nodes) {
      const stamp = node._ts?.log ?? { ts: 0, op_id: '' }
      if (tree.replaceLog(node.id, Array.isArray(node.log) ? node.log : [], stamp)) changed.add(node.id)
    }
    if (changed.size === 0) return { changed: [] }
    const local = [
      ...pending,
      ...this.unsent.filter((b) => !b.remote && !b.purge).flatMap((b) => b.ops),
      ...(this.buffer ? [this.buffer.op] : []),
    ]
    for (const op of local) if (op.kind === 'set' && op.field === 'log' && changed.has(op.node_id)) tree.applyOp(op)
    this.tree = tree
    this.notify()
    this.flushBuffer()
    this.write([], this.storedNodes(changed), true)
    return { changed: [...changed] }
  }

  /** Adds an empty note to a live node (one undo step). Returns the entry's id, or null when the node is missing or deleted. */
  addNote(id: string): string | null {
    const entryId = this.newId()
    return this.dispatch({ type: 'addLogEntry', id, entryId }) ? entryId : null
  }

  setNoteText(id: string, entryId: string, text: string) {
    this.dispatch({ type: 'setLogText', id, entryId, text })
  }

  deleteNote(id: string, entryId: string) {
    this.dispatch({ type: 'deleteLogEntry', id, entryId })
  }

  /**
   * Removes a note left empty (the drawer calls it on blur): a tombstone
   * that syncs like any delete, but not an undo step, since it was never a
   * note. When the top undo step is the add of this entry, that step goes
   * too, so undo does not bring the empty note back.
   */
  discardNote(id: string, entryId: string) {
    if (!this.dispatch({ type: 'deleteLogEntry', id, entryId }, { history: false })) return
    const top = this.undoStack[this.undoStack.length - 1]
    if (top && addsEntry(top, id, entryId)) this.undoStack.pop()
  }

  setAuth(auth: AuthState) {
    if (this.auth === auth) return
    this.auth = auth
    this.notify()
  }

  setFirstSyncSettled(settled: boolean) {
    if (this.firstSyncSettled === settled) return
    this.firstSyncSettled = settled
    this.notify()
  }

  setQuarantined(n: number) {
    if (this.quarantined === n) return
    this.quarantined = n
    this.notify()
  }

  setSync(sync: SyncState) {
    if (this.sync === sync) return
    this.sync = sync
    this.notify()
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  /** A note's focus opens its drawer too, so the entry is there to take the caret. */
  setFocus(f: Store['focus']) {
    this.focus = f
    this.openDrawerFor(f)
    this.notify()
  }

  /** A note focus needs its drawer open to show the entry (no notification: the caller notifies). */
  private openDrawerFor(f: EditorFocus | null) {
    if (isNoteFocus(f) && f.id !== this.notesPanel && !this.openDrawers.has(f.id)) this.openDrawers = new Set(this.openDrawers).add(f.id)
  }

  openNotesPanel(id: string) {
    if (this.notesPanel === id) return
    this.notesPanel = id
    this.notify()
  }

  closeNotesPanel() {
    if (this.notesPanel === null) return
    this.notesPanel = null
    this.notify()
  }

  openDrawer(id: string) {
    if (this.openDrawers.has(id)) return
    this.openDrawers = new Set(this.openDrawers).add(id)
    this.notify()
  }

  closeDrawer(id: string) {
    if (!this.openDrawers.has(id)) return
    const next = new Set(this.openDrawers)
    next.delete(id)
    this.openDrawers = next
    this.notify()
  }

  toggleDrawer(id: string) {
    if (this.openDrawers.has(id)) this.closeDrawer(id)
    else this.openDrawer(id)
  }

  /** One dialog at a time: opening the picker closes the teleport palette (one notification). */
  setPicker(id: string | null, kind: PickerKind = 'task') {
    if (this.picker === id && (id === null || this.pickerKind === kind)) return
    this.picker = id
    if (id !== null) this.pickerKind = kind
    if (id !== null) {
      this.teleport = null
      this.linkPicker = null
    }
    this.notify()
  }

  /** One dialog at a time: opening the teleport palette closes the picker (one notification). */
  setTeleport(id: string | null) {
    if (this.teleport === id) return
    this.teleport = id
    if (id !== null) {
      this.picker = null
      this.linkPicker = null
    }
    this.notify()
  }

  /** One dialog at a time: opening the [[ heading picker closes the others (one notification). */
  setLinkPicker(state: LinkPickerState | null) {
    if (this.linkPicker === state) return
    this.linkPicker = state
    if (state !== null) {
      this.picker = null
      this.teleport = null
    }
    this.notify()
  }

  /** After a tree swap: the picker, the teleport palette and the notes panel close when their node is gone or deleted. */
  private pruneDialogs() {
    const gone = (id: string | null) => {
      if (id === null) return false
      const n = this.tree.nodes.get(id)
      return !n || n.deleted_at !== null
    }
    if (gone(this.picker)) this.picker = null
    if (gone(this.teleport)) this.teleport = null
    if (gone(this.linkPicker?.id ?? null)) this.linkPicker = null
    if (gone(this.notesPanel)) this.notesPanel = null
  }

  setZoom(id: string | null) {
    this.zoomId = id
    this.notify()
  }

  /** Writes any buffered typing now and resolves once every pending write has finished. */
  async flush(): Promise<void> {
    this.flushBuffer()
    await this.writes
  }

  /**
   * flush, retrying any batches an earlier failed write left unsent, and
   * resolves true only when everything applied so far is in IndexedDB. Sync
   * moves its cursor only on true: a pulled page held only in memory would be
   * lost with the tab and never pulled again.
   */
  async flushPersisted(): Promise<boolean> {
    if (!this.db) return false
    if (this.unsent.length > 0) this.writes = this.writes.then(() => this.drain()).catch(() => {})
    await this.flush()
    return this.unsent.length === 0 && !this.storageUnavailable
  }

  /** Whether a failed write left batches waiting for the next attempt. */
  get hasUnwritten(): boolean {
    return this.unsent.length > 0
  }

  /** The current IndexedDB handle (a failed write may have reopened it); null without storage. */
  get database(): Db | null {
    return this.db
  }

  /**
   * Applies ops as new ops: each gets a fresh op_id and ts, so it beats the
   * op it reverses under last-writer-wins. A create of a node that already
   * exists (redo after undo deleted it) becomes an undelete, since a second
   * create is ignored. `other` is returned as the inverse.
   */
  private replay(ops: Op[], other: Op[], focus: EditorFocus | null): HistoryResult {
    const ts = this.pastStamps(ops, Date.now())
    const stamp = (op: Op): Op => ({ ...op, op_id: this.newId(), ts })
    const fresh = ops.map((op) =>
      op.kind === 'create' && this.tree.nodes.has(op.node_id)
        ? { op_id: this.newId(), device_id: op.device_id, node_id: op.node_id, kind: 'undelete' as const, ts }
        : stamp(op),
    )
    // A fresh copy: the focus an undo step kept may be the very object the
    // editor last placed, and it places only a focus it has not placed yet.
    const back = focus && { ...focus }
    this.apply(fresh, back, false)
    const result: HistoryResult = { ops: fresh, inverse: other.map(stamp) }
    if (back) result.focus = back
    return result
  }

  /**
   * Swaps in a new tree with ops applied, notifies, then queues the writes.
   * held ops become held scaffolds; any other ops release the held creates
   * they use, in the same write (op_id order keeps each create ahead).
   */
  private apply(ops: Op[], focus: EditorFocus | null, coalesce: boolean, held = false) {
    const tree = this.tree.clone()
    for (const op of ops) {
      tree.applyOp(op)
      this.applied.add(op.op_id)
      if (held && op.kind === 'create') this.held.set(op.node_id, op.op_id)
    }
    const release = held ? [] : this.releaseFor(ops)
    this.tree = tree
    this.localOpCount++
    if (focus) {
      this.focus = focus
      this.openDrawerFor(focus)
    }
    this.pruneDialogs()
    this.notify()
    this.persist(ops, coalesce && !held, held ? { held } : { release })
  }

  private persist(ops: Op[], coalesce: boolean, put: PutOptions) {
    if (!this.db) return
    const op = ops.length === 1 ? ops[0] : undefined
    const typing = coalesce && op?.kind === 'set' && (op.field === 'title' || op.field === 'body')
    const node = op && this.tree.stored(op.node_id)
    const release = put.release ?? []
    if (typing && node) {
      const b = this.buffer
      if (b && b.op.node_id === op.node_id && b.op.field === op.field) {
        b.op = op
        b.node = node
        b.release.push(...release)
        return
      }
      this.flushBuffer()
      this.buffer = { op, node, release: [...release], timer: setTimeout(() => this.flushBuffer(), COALESCE_MS) }
      return
    }
    this.flushBuffer()
    this.write(ops, this.storedNodes(new Set(ops.map((o) => o.node_id))), false, put)
  }

  private flushBuffer() {
    const b = this.buffer
    if (!b) return
    this.buffer = null
    clearTimeout(b.timer)
    this.write([b.op], [b.node], false, { release: b.release })
  }

  /** The current state and stamps of each node, taken now so later changes cannot run ahead of their ops. */
  private storedNodes(ids: Iterable<string>): StoredNode[] {
    const out: StoredNode[] = []
    for (const id of ids) {
      const n = this.tree.stored(id)
      if (n) out.push(n)
    }
    return out
  }

  /** Queues a batch; writes run one at a time, in order, each in one transaction (ops before nodes). */
  private write(ops: Op[], nodes: StoredNode[], remote: boolean, put?: PutOptions) {
    if (!this.db) return
    this.queue({ ops, nodes, remote, ...(put && { put }) })
  }

  private queue(batch: Batch) {
    this.unsent.push(batch)
    // Terminal catch: drain handles write failures itself, but a subscriber
    // throwing in notify must not leave the chain rejected for every later write.
    this.writes = this.writes.then(() => this.drain()).catch(() => {})
  }

  /**
   * Writes the unsent batches in order. On a rejection the db is reopened
   * once and the batch retried; if that fails too, storage is marked
   * unavailable and the batches stay queued, so the next write tries them again.
   */
  private async drain(): Promise<void> {
    let reopened = false
    while (this.unsent.length > 0) {
      const batch = this.unsent[0]
      try {
        if (batch.purge) await this.db!.purge(batch.purge.nodes, batch.purge.ops)
        else if (batch.remote) await this.db!.putRemote(batch.ops, batch.nodes)
        else await this.db!.putBatch(batch.ops, batch.nodes, batch.put)
      } catch {
        const fresh = reopened ? null : await this.reopen().catch(() => null)
        reopened = true
        if (fresh) {
          this.db = fresh
          continue
        }
        this.setStorageUnavailable(true)
        return
      }
      this.unsent.shift()
      reopened = false
      this.setStorageUnavailable(false)
    }
  }

  private setStorageUnavailable(value: boolean) {
    if (this.storageUnavailable === value) return
    this.storageUnavailable = value
    this.notify()
  }

  private notify() {
    for (const fn of this.listeners) fn()
  }

  // --- Synced settings (issue #39) ---------------------------------------------------------------

  private loadSettings(meta: Record<string, string>) {
    const raw = meta[settingMeta(TODO_STATES_KEY)]
    if (raw === undefined) return
    try {
      const rec = JSON.parse(raw) as SettingRecord
      if (typeof rec.ts !== 'number' || typeof rec.op_id !== 'string') return
      this.settings.set(TODO_STATES_KEY, rec)
      this.useStates(rec.value)
    } catch {
      // A damaged record reads as never set.
    }
  }

  /** Adopts `value` as the states when it is a valid set; anything else keeps the current ones. */
  private useStates(value: unknown): boolean {
    const s = asTodoStates(value)
    if (!s || sameStates(s, this.todoStates)) return false
    this.todoStates = s
    setTodoStates(s)
    return true
  }

  private persistSetting(key: string, rec: SettingRecord) {
    this.settings.set(key, rec)
    const db = this.db
    if (db) void db.setMeta(settingMeta(key), JSON.stringify(rec)).catch(() => {})
  }

  /**
   * Sets the TODO states here, stamped now; the sync sends them. Returns the reason when `s` isn't a valid set
   * (nothing changes then), else null.
   */
  setStates(s: TodoStates): string | null {
    const problem = todoStatesProblem(s)
    if (problem) return problem
    if (sameStates(s, this.todoStates)) return null
    const prev = this.settings.get(TODO_STATES_KEY)
    // Past the stamp it replaces, so a clock behind the last writer's still wins.
    const ts = Math.max(Date.now(), (prev?.ts ?? 0) + 1)
    this.persistSetting(TODO_STATES_KEY, { value: { active: [...s.active], closed: [...s.closed] }, ts, op_id: this.newId(), dirty: true })
    this.useStates(s)
    this.localOpCount++
    this.notify()
    return null
  }

  /** The setting waiting to be sent, or null. */
  pendingSetting(key: string): SettingRecord | null {
    const rec = this.settings.get(key)
    return rec?.dirty ? rec : null
  }

  /**
   * Takes a setting the server holds. `sent` is the op_id of the local record just sent, which the answer settles
   * (it stops waiting to be sent). The remote value is adopted when its stamp wins; a local change made since the
   * send stays pending.
   */
  adoptSetting(key: string, remote: RemoteSetting, sent?: string) {
    if (key !== TODO_STATES_KEY) return
    if (typeof remote?.ts !== 'number' || typeof remote.op_id !== 'string') return
    let local = this.settings.get(key)
    if (local && sent !== undefined && local.op_id === sent && local.dirty) {
      local = { ...local, dirty: false }
      this.persistSetting(key, local)
    }
    const stamp: Stamp = { ts: remote.ts, op_id: remote.op_id }
    if (local && !wins(stamp, { ts: local.ts, op_id: local.op_id })) return
    if (todoStatesProblem(remote.value) !== null) return
    this.persistSetting(key, { value: remote.value, ts: remote.ts, op_id: remote.op_id, dirty: false })
    if (this.useStates(remote.value)) this.notify()
  }

  /** Stops trying to send a setting the server refused (a bad value): it stays here as it is. */
  dropPendingSetting(key: string, opId: string) {
    const local = this.settings.get(key)
    if (local && local.op_id === opId && local.dirty) this.persistSetting(key, { ...local, dirty: false })
  }
}
