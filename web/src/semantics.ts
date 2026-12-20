import type {Change, Kind, Row} from './model'

export type ReviewRow = Row & {leftKind?: Kind, rightKind?: Kind, moved?: boolean}

// Git aligns lines independently of the AST. Index each version separately
// so an edit inside a moved method keeps its more specific meaning.
function indexRanges(changes: Change[], side: 'before' | 'after') {
  const lines = new Map<number, {kind: Kind, size: number}>()
  for (const change of changes) {
    const range = change[side]
    if (!range) continue
    const size = range.end - range.start
    for (let line = range.line; line <= range.endLine; line++) {
      const current = lines.get(line)
      if (!current || size < current.size || (size === current.size && change.kind === 'update')) {
        lines.set(line, {kind: change.kind, size})
      }
    }
  }
  return lines
}

export function classifyRows(rows: Row[], changes: Change[]): ReviewRow[] {
  const before = indexRanges(changes, 'before')
  const after = indexRanges(changes, 'after')
  return rows.map(row => {
    const leftKind = before.get(row.left ?? 0)?.kind
    const rightKind = after.get(row.right ?? 0)?.kind
    if (row.kind === 'equal' || row.kind === 'format') {
      // A moved block can be the part Git chose as its unchanged anchor.
      return leftKind === 'move' || rightKind === 'move' ? {...row, moved: true} : row
    }
    return {...row, leftKind: leftKind ?? row.kind, rightKind: rightKind ?? row.kind}
  })
}
