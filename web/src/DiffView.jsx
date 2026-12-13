import {Fragment, useLayoutEffect, useMemo, useState} from 'react'
import {Checkbox, CounterLabel, Label} from '@primer/react'
import {
  ArrowDownIcon, ArrowRightIcon, ChevronDownIcon, ChevronUpIcon,
  CodeIcon, DiffAddedIcon, DiffModifiedIcon, DiffRemovedIcon, FileBinaryIcon,
  FileCodeIcon, GearIcon, GitCompareIcon,
} from '@primer/octicons-react'
import {readSource} from './source.js'

const changeTypes = {
  insert: {label: '추가', icon: DiffAddedIcon},
  delete: {label: '삭제', icon: DiffRemovedIcon},
  move: {label: '이동', icon: GitCompareIcon},
  update: {label: '수정', icon: DiffModifiedIcon},
}

const contextSize = 3

function rangeLabel(range) {
  return range.line === range.endLine ? `${range.line}행` : `${range.line}–${range.endLine}행`
}

function Structure({changes, jump}) {
  const [collapsed, setCollapsed] = useState(changes.length > 4)

  return (
    <section className={`panel structure${collapsed ? ' structure-collapsed' : ''}`} aria-labelledby="structure-title">
      <div className="panel-header structure-header">
        <h2 id="structure-title"><GitCompareIcon /> 구조 변경</h2>
        <div className="structure-controls">
          <CounterLabel>{changes.length}</CounterLabel>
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
                            {change.before && <button type="button" onClick={() => jump('left', change.before)}
                              aria-label={`${change.label} 이전 위치 ${rangeLabel(change.before)}`}>
                              이전 {rangeLabel(change.before)}
                            </button>}
                            {change.before && change.after && <ArrowRightIcon size={12} />}
                            {change.after && <button type="button" onClick={() => jump('right', change.after)}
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

function containsLine(target, row) {
  if (!target) return false
  const line = row[target.side]
  return line !== null && line >= target.range.line && line <= target.range.endLine
}

function rowGroups(rows, fold, hideFormat, target) {
  if (!fold) return [{visible: true, start: 0, rows}]

  const visible = new Uint8Array(rows.length)
  for (const [index, row] of rows.entries()) {
    const unchanged = row.kind === 'equal' || row.kind === 'format' && hideFormat
    if (!unchanged || containsLine(target, row)) {
      visible.fill(1, Math.max(0, index - contextSize), index + contextSize + 1)
    }
  }

  const groups = []
  for (let index = 0; index < rows.length; index += 1) {
    if (index === 0 || visible[index - 1] !== visible[index]) {
      groups.push({visible: Boolean(visible[index]), start: index, rows: []})
    }
    groups.at(-1).rows.push(rows[index])
  }
  return groups
}

function LineText({line, range}) {
  if (!line?.text) return '\u00a0'

  let offset = line.offset
  return line.tokens.map(({text, classes}, index) => {
    const end = offset + text.length
    let content = text
    if (range && range.start < end && range.end > offset) {
      const startInToken = Math.max(0, range.start - offset)
      const endInToken = Math.min(text.length, range.end - offset)
      content = <>{text.slice(0, startInToken)}<mark>{text.slice(startInToken, endInToken)}</mark>{text.slice(endInToken)}</>
    }
    offset = end
    return classes ? <span key={index} className={classes}>{content}</span> : <Fragment key={index}>{content}</Fragment>
  })
}

function CodeLine({left, right, kind, marker, line, target}) {
  const selected = containsLine(target, {left, right})
  const landing = selected && target.range.line === (target.side === 'left' ? left : right)

  return (
    <div className={`code-line line-${kind}${selected ? ' line-selected' : ''}`}
      id={landing ? 'jump-target' : undefined} tabIndex={landing ? -1 : undefined}>
      <span className="line-number" aria-label={left === null ? undefined : `이전 ${left}행`}>{left}</span>
      <span className="line-number" aria-label={right === null ? undefined : `이후 ${right}행`}>{right}</span>
      <span className="line-marker" aria-hidden="true">{marker}</span>
      <code><LineText line={line} range={selected ? target.range : null} /></code>
    </div>
  )
}

function groupEdits(rows, hideFormat, target) {
  const output = []
  let additions = []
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

function CodeRow({row, sources, hideFormat, target}) {
  const {left, right, kind} = row
  const before = sources.before[left - 1]
  const after = sources.after[right - 1]
  if (kind === 'equal' || kind === 'format' && hideFormat && !containsLine(target, row)) {
    const line = target?.side === 'left' && containsLine(target, row) ? before : after ?? before
    return <CodeLine left={left} right={right} kind="equal" line={line} target={target} />
  }

  return (
    <>
      {left !== null && <CodeLine left={left} right={null} kind={kind === 'format' ? 'format' : 'delete'}
        marker={kind === 'format' ? '≈' : '−'} line={before} target={target} />}
      {right !== null && <CodeLine left={null} right={right} kind={kind === 'format' ? 'format' : 'insert'}
        marker={kind === 'format' ? '≈' : '+'} line={after} target={target} />}
    </>
  )
}

export function DiffView({model, path}) {
  const [hideFormat, setHideFormat] = useState(true)
  const [fold, setFold] = useState(true)
  const [wrap, setWrap] = useState(false)
  const [expanded, setExpanded] = useState({})
  const [target, setTarget] = useState(null)
  const {before, after, mode, changes, rows, message} = model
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
          <Label size="small" variant={mode === 'ast' ? 'accent' : 'secondary'}>{mode === 'ast' ? 'Java AST' : '텍스트'}</Label>
        </div>
        {message && <p className="diff-message muted">{message}</p>}
        {rows.length ? (
          <>
            <div className="code-toolbar">
              <span className="gutter-key"><span>이전</span><span>이후</span></span>
              <details className="options">
                <summary><GearIcon /> <span>보기 옵션</span> <ChevronDownIcon size={12} /></summary>
                <div className="options-menu">
                  <label><Checkbox checked={hideFormat} onChange={event => setHideFormat(event.target.checked)} /> 서식 변경 숨기기</label>
                  <label><Checkbox checked={fold} onChange={event => setFold(event.target.checked)} /> 변경 주변만 보기</label>
                  <label><Checkbox checked={wrap} onChange={event => setWrap(event.target.checked)} /> 긴 줄 바꾸기</label>
                </div>
              </details>
            </div>
            {hideFormat && formatCount > 0 && (
              <div className="format-notice">서식 변경 {formatCount}줄 숨김 <button type="button" onClick={() => setHideFormat(false)}>표시</button></div>
            )}
            <div className={`code-scroll${wrap ? ' code-wrap' : ''}`} tabIndex={0} aria-label="코드 비교">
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
                      {open && groupEdits(group.rows, hideFormat, target).map((row, index) => (
                        <CodeRow key={group.start + index} row={row} sources={sources} hideFormat={hideFormat} target={target} />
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
