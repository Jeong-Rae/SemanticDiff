export type Base = 'work' | 'staged' | 'head'
export interface Worktrees {
  current: string
  worktrees: {path: string, branch: string}[]
}
export interface Commit {
  id: string
  shortId: string
  subject: string
}
export interface LogPage {
  commits: Commit[]
  hasMore: boolean
}
export interface FileInfo {
  id: string
  path: string
  oldPath: string
  status: string
  added: number
  deleted: number
}
export interface Listing {
  token: string
  repo: string
  branch: string
  files: FileInfo[]
}
export interface Span {
  start: number
  end: number
  line: number
  endLine: number
}
export type Kind = 'insert' | 'delete' | 'move' | 'update'
export interface Change {
  kind: Kind
  label: string
  before: Span | null
  after: Span | null
}
export interface Row {
  left: number | null
  right: number | null
  kind: Exclude<Kind, 'move'> | 'equal' | 'format'
}
export interface Diff {
  before: string
  after: string
  mode: 'ast' | 'text' | 'binary'
  message: string
  changes: Change[]
  rows: Row[]
}
