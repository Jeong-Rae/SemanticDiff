import type {ReactNode} from 'react'
import type {Change, Diff, Kind, Row, Span} from './model'
import type {SourceLine} from './source'
import type {ReviewRow} from './semantics'
import {Fragment, useLayoutEffect, useMemo, useState} from 'react'
import {
  ArrowDownIcon, ArrowRightIcon, ChevronDownIcon, ChevronUpIcon,
  CodeIcon, DiffAddedIcon, DiffModifiedIcon, DiffRemovedIcon, FileBinaryIcon,
  FileCodeIcon, GearIcon, GitCompareIcon,
} from '@primer/octicons-react'
import {classifyRows} from './semantics'
import {readSource} from './source'

const changeTypes = {
  insert: {label: '추가', icon: DiffAddedIcon, symbol: '+'},
  update: {label: '변경', icon: DiffModifiedIcon, symbol: '~'},
  move: {label: '이동', icon: GitCompareIcon, symbol: '↔'},
  delete: {label: '제거', icon: DiffRemovedIcon, symbol: '−'},
}

type Side = 'left' | 'right'
type Target = {side: Side, range: Span} | null
type Positions = Pick<Row, 'left' | 'right'>

const contextSize = 3

function rangeLabel(range: Span) {
  return range.line === range.endLine ? `${range.line}행` : `${range.line}–${range.endLine}행`
}

function Structure({changes, jump}: {changes: Change[], jump: (side: Side, range: Span) => void}) {
  const [collapsed, setCollapsed] = useState(changes.length > 4)

  return (
    <section className={`panel structure${collapsed ? ' structure-collapsed' : ''}`} aria-labelledby="structure-title">
      <div className="panel-header structure-header">
        <h2 id="structure-title"><GitCompareIcon /> 구조 변경</h2>
        <div className="structure-controls">
          <span className="badge">{changes.length}</span>
          {changes.length > 0 && (
            <button type="button" className="structure-toggle" aria-expanded={!collapsed}
              aria-label={collapsed ? '구조 변경 펼치기' : '구조 변경 접기'} aria-controls="structure-changes"
              onClick={() => setCollapsed(value => !value)}>
              {collapsed ? <ChevronDownIcon /> : <ChevronUpIcon />}
            </button>
          )}
        </div>
      </div>
      <div id="structure-changes" className="structure-changes">
        {changes.length === 0 ? <p className="structure-empty muted">구조 변경이 없습니다.</p> : (
        Object.entries(changeTypes).map(([kind, type]) => {
          const entries = changes.filter(change => change.kind === kind)
          if (!entries.length) return null

          return (
            <div className="change-group" key={kind}>
              <h3 className={`change-group-title change-${kind}`}><type.icon />{type.label}<span>{entries.length}</span></h3>
              <ul className="change-entries">
                {entries.map((change, index) => {
                  const side = change.after ? 'right' : 'left'
                  const range = change.after ?? change.before
                  return (
                    <li key={index}>
                      {!range ? (
                        <div className="change-entry">
                          <span className="change-name">{change.label}</span>
                          <span className="entry-location">위치 없음</span>
                        </div>
                      ) : kind === 'move' ? (
                        <div className="move-entry">
                          <span className="change-name">{change.label}</span>
                          <div className="move-links">
                            {change.before && <button type="button" onClick={() => jump('left', change.before!)}
                              aria-label={`${change.label} 이전 위치 ${rangeLabel(change.before)}`}>
                              이전 {rangeLabel(change.before)}
                            </button>}
                            {change.before && change.after && <ArrowRightIcon size={12} />}
                            {change.after && <button type="button" onClick={() => jump('right', change.after!)}
                              aria-label={`${change.label} 새 위치 ${rangeLabel(change.after)}`}>
                              이후 {rangeLabel(change.after)}
                            </button>}
                          </div>
                        </div>
                      ) : (
                        <button className="change-entry" type="button" onClick={() => jump(side, range)}>
                          <span className="change-name">{change.label}</span>
                          <span className="entry-location">{rangeLabel(range)} <ArrowDownIcon size={12} /></span>
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })
        )}
      </div>
    </section>
  )
}

function containsLine(target: Target, row: Positions): target is NonNullable<Target> {
  if (!target) return false
  const line = row[target.side]
  return line !== null && line >= target.range.line && line <= target.range.endLine
}

function rowGroups(rows: ReviewRow[], fold: boolean, hideFormat: boolean, target: Target) {
  if (!fold) return [{visible: true, start: 0, rows}]

  const visible = new Uint8Array(rows.length)
  for (const [index, row] of rows.entries()) {
    const unchanged = row.kind === 'equal' || row.kind === 'format' && hideFormat
    if (row.moved || !unchanged || containsLine(target, row)) {
      visible.fill(1, Math.max(0, index - contextSize), index + contextSize + 1)
    }
  }

  const groups: {visible: boolean, start: number, rows: ReviewRow[]}[] = []
  for (let index = 0; index < rows.length; index += 1) {
    if (index === 0 || visible[index - 1] !== visible[index]) {
      groups.push({visible: Boolean(visible[index]), start: index, rows: []})
    }
    groups.at(-1)!.rows.push(rows[index])
  }
  return groups
}

function LineText({line, range}: {line?: SourceLine, range: Span | null}) {
  if (!line?.text) return '\u00a0'

  let offset = line.offset
  return line.tokens.map(({text, classes}, index) => {
    const end = offset + text.length
    let content: ReactNode = text
    if (range && range.start < end && range.end > offset) {
      const startInToken = Math.max(0, range.start - offset)
      const endInToken = Math.min(text.length, range.end - offset)
      content = <>{text.slice(0, startInToken)}<mark>{text.slice(startInToken, endInToken)}</mark>{text.slice(endInToken)}</>
    }
    offset = end
    return classes ? <span key={index} className={classes}>{content}</span> : <Fragment key={index}>{content}</Fragment>
  })
}

function CodeLine({left, right, kind, line, target}: Positions & {
  kind: Kind | Row['kind']
  line?: SourceLine
  target: Target
}) {
  const type = kind === 'format' || kind === 'equal' ? undefined : changeTypes[kind]
  const direction = left === null ? '+' : right === null ? '−' : ''
  const marker = kind === 'format' ? '≈' : kind === 'move' || kind === 'update' ? changeTypes[kind].symbol + direction : type?.symbol
  const selected = containsLine(target, {left, right})
  const landing = selected && target.range.line === (target.side === 'left' ? left : right)

  return (
    <div className={`code-line line-${kind}${selected ? ' line-selected' : ''}`}
      id={landing ? 'jump-target' : undefined} tabIndex={landing ? -1 : undefined}>
      <span className="line-number" aria-label={left === null ? undefined : `이전 ${left}행`}>{left}</span>
      <span className="line-number" aria-label={right === null ? undefined : `이후 ${right}행`}>{right}</span>
      <span className="line-marker" title={type?.label}>
        <span aria-hidden="true">{marker}</span>
        {type && <span className="sr-only">{type.label}</span>}
      </span>
      <code><LineText line={line} range={selected ? target.range : null} /></code>
    </div>
  )
}

function groupEdits(rows: ReviewRow[], hideFormat: boolean, target: Target) {
  const output: ReviewRow[] = []
  let additions: ReviewRow[] = []
  for (const row of rows) {
    if (row.kind === 'equal' || (row.kind === 'format' && hideFormat && !containsLine(target, row))) {
      for (const addition of additions) output.push(addition)
      additions = []
      output.push(row)
    } else {
      if (row.left !== null) output.push({...row, right: null})
      if (row.right !== null) additions.push({...row, left: null})
    }
  }
  return output.concat(additions)
}

function CodeRow({row, sources, hideFormat, target, split}: {
  split: boolean
  row: ReviewRow
  sources: {before: SourceLine[], after: SourceLine[]}
  hideFormat: boolean
  target: Target
}) {
  const {left, right, kind} = row
  const before = left === null ? undefined : sources.before[left - 1]
  const after = right === null ? undefined : sources.after[right - 1]
  const unchanged = kind === 'equal' || (kind === 'format' && hideFormat && !containsLine(target, row))
  if (split) {
    const baseKind = row.moved ? 'move' : unchanged ? 'equal' : kind
    return (
      <div className="split-row">
        {left === null ? <div className="line-gap" aria-hidden="true" /> :
          <CodeLine left={left} right={null} kind={row.leftKind ?? baseKind} line={before} target={target} />}
        {right === null ? <div className="line-gap" aria-hidden="true" /> :
          <CodeLine left={null} right={right} kind={row.rightKind ?? baseKind} line={after} target={target} />}
      </div>
    )
  }
  if (unchanged) {
    const line = target?.side === 'left' && containsLine(target, row) ? before : after ?? before
    return <CodeLine left={left} right={right} kind={row.moved ? 'move' : 'equal'} line={line} target={target} />
  }

  // groupEdits has already split replacements into before and after rows.
  const semantic = left !== null ? row.leftKind : row.rightKind
  return <CodeLine left={left} right={right} kind={row.moved ? 'move' : semantic ?? kind}
    line={left !== null ? before : after} target={target} />
}

export type ReviewLayout = {wide: boolean, split: boolean, setSplit: (value: boolean) => void}

export function DiffView({model, path, layout}: {model: Diff, path: string, layout: ReviewLayout}) {
  const {wide, split, setSplit} = layout
  const [hideFormat, setHideFormat] = useState(true)
  const [fold, setFold] = useState(true)
  const [wrap, setWrap] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [target, setTarget] = useState<Target>(null)
  const {before, after, mode, changes, rows: rawRows, message} = model
  const rows = useMemo(() => classifyRows(rawRows, changes), [rawRows, changes])
  const highlightJava = mode === 'ast' || /\.java$/i.test(path)
  const sources = useMemo(() => ({before: readSource(before, highlightJava), after: readSource(after, highlightJava)}),
    [before, after, highlightJava])
  const groups = useMemo(() => rowGroups(rows, fold, hideFormat, target), [rows, fold, hideFormat, target])

  useLayoutEffect(() => {
    if (!target) return
    const line = document.getElementById('jump-target')
    line?.focus({preventScroll: true})
    line?.scrollIntoView({block: 'center'})
  }, [target])

  if (mode === 'binary') {
    return (
      <div className="status-panel" role="status">
        <FileBinaryIcon size={24} />
        <p className="status-title">바이너리 파일</p>
        <p className="muted">{message || '이 파일의 코드 변경을 표시할 수 없습니다.'}</p>
      </div>
    )
  }

  const formatCount = rows.filter(row => row.kind === 'format').length

  return (
    <div className={`review-layout${mode === 'ast' ? ' has-structure' : ''}`}>
      {mode === 'ast' && <Structure changes={changes} jump={(side, range) => setTarget({side, range})} />}
      <section className="panel code-panel" aria-labelledby="code-title">
        <div className="panel-header code-header">
          <h2 id="code-title"><FileCodeIcon /> 코드 변경</h2>
          <div className="legend" aria-label="변경 유형">
            {Object.entries(changeTypes).map(([kind, type]) => (
              <span key={kind} className={`change-${kind}`}><b>{type.symbol}</b>{type.label}</span>
            ))}
          </div>
          <span className="badge">{mode === 'ast' ? 'Java AST' : '텍스트'}</span>
        </div>
        {message && <p className="diff-message muted">{message}</p>}
        {rows.length ? (
          <>
            <div className="code-toolbar">
              {wide ? (
                <div className="view-switch" role="group" aria-label="비교 화면">
                  <button type="button" aria-pressed={split} onClick={() => setSplit(true)}>나란히 보기</button>
                  <button type="button" aria-pressed={!split} onClick={() => setSplit(false)}>한 열 보기</button>
                </div>
              ) : <span className="gutter-key"><span>이전</span><span>이후</span></span>}
              <details className="options">
                <summary><GearIcon /> <span>보기 옵션</span> <ChevronDownIcon size={12} /></summary>
                <div className="options-menu">
                  <label><input type="checkbox" checked={hideFormat} onChange={event => setHideFormat(event.target.checked)} /> 서식 변경 숨기기</label>
                  <label><input type="checkbox" checked={fold} onChange={event => setFold(event.target.checked)} /> 변경 주변만 보기</label>
                  {!split && <label><input type="checkbox" checked={wrap} onChange={event => setWrap(event.target.checked)} /> 긴 줄 바꾸기</label>}
                </div>
              </details>
            </div>
            {hideFormat && formatCount > 0 && (
              <div className="format-notice">서식 변경 {formatCount}줄 숨김 <button type="button" onClick={() => setHideFormat(false)}>표시</button></div>
            )}
            {split && <div className="split-heading"><span>이전</span><span>이후</span></div>}
            {wide && !split && <div className="gutter-key"><span>이전</span><span>이후</span></div>}
            <div className={`code-scroll${split || wrap ? ' code-wrap' : ''}`} tabIndex={0} aria-label="코드 비교">
              <div className="code-grid">
                {groups.map(group => {
                  const key = `${group.start}-${group.rows.length}`
                  const open = group.visible || expanded[key]
                  return (
                    <Fragment key={key}>
                      {!group.visible && (
                        <button className="fold-row" type="button" aria-expanded={Boolean(open)}
                          onClick={() => setExpanded(value => ({...value, [key]: !value[key]}))}>
                          {open ? <ChevronUpIcon size={14} /> : <ChevronDownIcon size={14} />}
                          변경 없는 {group.rows.length}줄 {open ? '접기' : '펼치기'}
                        </button>
                      )}
                      {open && (split ? group.rows : groupEdits(group.rows, hideFormat, target)).map((row, index) => (
                        <CodeRow split={split} key={group.start + index} row={row} sources={sources} hideFormat={hideFormat} target={target} />
                      ))}
                    </Fragment>
                  )
                })}
              </div>
            </div>
          </>
        ) : (
          <div className="code-empty muted"><CodeIcon /> 표시할 코드 변경이 없습니다.</div>
        )}
      </section>
    </div>
  )
}
