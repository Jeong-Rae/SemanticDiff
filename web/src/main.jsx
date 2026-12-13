import {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BaseStyles, Button, Label, Spinner, ThemeProvider} from '@primer/react'
import {
  ArrowLeftIcon, ChevronRightIcon, DiffIcon, FileAddedIcon, FileDiffIcon,
  FileRemovedIcon, FileIcon, GitBranchIcon, GitCommitIcon, RepoIcon,
  StackIcon, SyncIcon,
} from '@primer/octicons-react'
import '@primer/primitives/dist/css/functional/themes/light.css'
import 'highlight.js/styles/github.css'
import {DiffView} from './DiffView.jsx'
import './style.css'

const bases = {
  work: {label: '작업 트리', icon: RepoIcon},
  staged: {label: '스테이징', icon: StackIcon},
  head: {label: 'HEAD', icon: GitCommitIcon},
}

const fileStatus = {
  A: {label: '추가', icon: FileAddedIcon, variant: 'success'},
  D: {label: '삭제', icon: FileRemovedIcon, variant: 'danger'},
  M: {label: '수정', icon: FileDiffIcon, variant: 'attention'},
  R: {label: '이름 변경', icon: FileIcon, variant: 'accent'},
  T: {label: '유형 변경', icon: FileIcon, variant: 'accent'},
}

const formatCount = new Intl.NumberFormat('ko-KR').format

function readRoute() {
  const query = new URLSearchParams(window.location.search)
  const base = query.get('base')
  return {base: Object.hasOwn(bases, base) ? base : 'work', id: query.get('file')}
}

function routeHref({base, id}) {
  const query = new URLSearchParams()
  if (base !== 'work') query.set('base', base)
  if (id !== null) query.set('file', id)
  return `?${query}`
}

async function fetchJson(path, signal) {
  const response = await fetch(path, {signal})
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
  return payload
}

const order = new Intl.Collator('en', {numeric: true})

function comparePaths(a, b) {
  const [folderA, nameA] = pathParts(a.path)
  const [folderB, nameB] = pathParts(b.path)
  return order.compare(folderA, folderB) || order.compare(nameA, nameB)
}

function useListing(base) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    const cache = new Map()

    function loadDiff(id) {
      if (!cache.has(id)) {
        const query = new URLSearchParams({base, id})
        const request = fetchJson(`api/diff?${query}`, signal).catch(error => {
          cache.delete(id)
          throw error
        })
        cache.set(id, request)
      }
      return cache.get(id)
    }

    async function load() {
      try {
        const data = await fetchJson(`api/files?${new URLSearchParams({base})}`, signal)
        if (signal.aborted) return
        data.files.sort(comparePaths)
        setResult({base, attempt, data, loadDiff})
        // One background request at a time keeps an opened file ahead of the queue.
        for (const file of data.files) {
          if (signal.aborted) break
          await loadDiff(file.id).catch(() => {})
        }
      } catch (error) {
        if (!signal.aborted) setResult({base, attempt, error: error.message})
      }
    }

    load()
    return () => controller.abort()
  }, [base, attempt])

  const current = result?.base === base && result.attempt === attempt ? result : null
  return {...current, retry: () => setAttempt(value => value + 1)}
}

function useDetail(id, loadDiff) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (id === null || !loadDiff) return
    let active = true
    loadDiff(id).then(data => {
      if (active) setResult({id, loadDiff, data})
    }, error => {
      if (active) setResult({id, loadDiff, error: error.message})
    })
    return () => { active = false }
  }, [id, loadDiff, attempt])
  return {
    ...(result?.id === id && result.loadDiff === loadDiff ? result : null),
    retry: () => {
      setResult(null)
      setAttempt(value => value + 1)
    },
  }
}

function RouteLink({route, navigate, ...props}) {
  return (
    <a
      {...props}
      href={routeHref(route)}
      onClick={event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        navigate(route)
      }}
    />
  )
}

function StatusPanel({title, detail, retry, loading = false}) {
  return (
    <div className="status-panel" role={retry ? 'alert' : 'status'}>
      {loading ? <Spinner size="small" /> : <DiffIcon size={24} />}
      <p className="status-title">{title}</p>
      {detail && <p className="muted">{detail}</p>}
      {retry && <Button onClick={retry}>다시 시도</Button>}
    </div>
  )
}

function FileCount({added, deleted}) {
  return (
    <div className="file-count" aria-label={`${formatCount(added)}줄 추가, ${formatCount(deleted)}줄 삭제`}>
      <span className="positive">+{formatCount(added)}</span>
      <span className="negative">−{formatCount(deleted)}</span>
    </div>
  )
}

function pathParts(path) {
  const separator = path.lastIndexOf('/')
  return [path.slice(0, separator + 1), path.slice(separator + 1)]
}

function ListView({base, model, navigate, retry}) {
  if (model.error) return <StatusPanel title="파일 목록을 불러오지 못했습니다" detail={model.error} retry={retry} />
  if (!model.data) return <StatusPanel title="변경 파일을 불러오는 중" loading />

  const {files} = model.data
  const totals = files.reduce((total, file) => ({
    added: total.added + file.added,
    deleted: total.deleted + file.deleted,
  }), {added: 0, deleted: 0})

  return (
    <>
      <dl className="totals" aria-label="변경 요약">
        <div><dt><FileDiffIcon /> 변경 파일</dt><dd>{formatCount(files.length)}<small>개</small></dd></div>
        <div><dt><FileAddedIcon /> 추가된 줄</dt><dd className="positive">+{formatCount(totals.added)}</dd></div>
        <div><dt><FileRemovedIcon /> 삭제된 줄</dt><dd className="negative">−{formatCount(totals.deleted)}</dd></div>
      </dl>
      {files.length === 0 ? (
        <StatusPanel title="변경된 파일이 없습니다" detail="비교 기준을 바꿔 다른 변경을 확인할 수 있습니다." />
      ) : (
        <section className="panel file-panel" aria-label="변경 파일 목록">
          <div className="panel-header file-table-header"><span>파일 경로</span><span>변경량</span></div>
          <ul className="file-list">
            {files.map(file => {
              const status = fileStatus[file.status]
              const [parent, name] = pathParts(file.path)
              return (
                <li key={file.id}>
                  <RouteLink className="file-row" route={{base, id: file.id}} navigate={navigate}>
                    <span className={`file-icon file-${file.status}`}><status.icon /></span>
                    <span className="file-name">
                      <strong>{name}</strong>
                      {parent && <span className="file-path" title={parent}>{parent}</span>}
                      {file.oldPath && file.oldPath !== file.path && (
                        <span className="file-path previous-path" title={file.oldPath}>이전 경로 {file.oldPath}</span>
                      )}
                    </span>
                    <Label size="small" variant={status.variant}>{status.label}</Label>
                    <FileCount added={file.added} deleted={file.deleted} />
                    <ChevronRightIcon className="row-chevron" />
                  </RouteLink>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </>
  )
}

function App() {
  const [route, setRoute] = useState(readRoute)
  const {base, id} = route
  const listing = useListing(base)
  const detail = useDetail(id, listing.loadDiff)
  const file = listing.data?.files.find(item => item.id === id)
  const repo = listing.data?.repo

  useEffect(() => {
    function onPopState() { setRoute(readRoute()) }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(next) {
    if (next.base === base && next.id === id) return
    window.history.pushState(null, '', routeHref(next))
    setRoute(next)
    window.scrollTo(0, 0)
  }

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <RouteLink route={{base, id: null}} navigate={navigate} className="brand">
            <span className="brand-mark"><DiffIcon size={19} /></span>
            <span>Semantic Diff</span>
          </RouteLink>
          {repo && <span className="repo-name" title={repo}><RepoIcon /><span>{repo.replace(/[\\/]$/, '').split(/[\\/]/).at(-1)}</span></span>}
          {listing.data?.branch && (
            <span className="branch" title={listing.data.branch}><GitBranchIcon /><span>{listing.data.branch}</span></span>
          )}
        </div>
      </header>
      <main className={`page${id === null ? '' : ' detail-page'}`}>
        {id === null ? (
          <>
            <div className="page-heading">
              <h1>변경 파일</h1>
              <div className="base-controls">
                <div className="segments" role="group" aria-label="비교 기준">
                  {Object.entries(bases).map(([value, option]) => (
                    <button key={value} type="button" aria-pressed={base === value}
                      onClick={() => navigate({base: value, id: null})}>
                      <option.icon />{option.label}
                    </button>
                  ))}
                </div>
                <Button className="refresh" aria-label="새로고침" title="새로고침" onClick={listing.retry}><SyncIcon /></Button>
              </div>
            </div>
            <ListView base={base} model={listing} navigate={navigate} retry={listing.retry} />
          </>
        ) : (
          <>
            <RouteLink className="back-link" route={{base, id: null}} navigate={navigate}>
              <ArrowLeftIcon /> 변경 파일
            </RouteLink>
            <div className="detail-heading">
              <div className="detail-path">
                {file && pathParts(file.path)[0] && <div className="path-parent">{pathParts(file.path)[0]}</div>}
                <h1>{file ? pathParts(file.path)[1] : '파일 상세'}</h1>
                {file?.oldPath && file.oldPath !== file.path && <p className="muted previous-path">이전 경로 {file.oldPath}</p>}
              </div>
              {file && <FileCount added={file.added} deleted={file.deleted} />}
            </div>
            {listing.error ? <StatusPanel title="파일 목록을 불러오지 못했습니다" detail={listing.error} retry={listing.retry} />
              : detail.error ? <StatusPanel title="변경을 불러오지 못했습니다" detail={detail.error} retry={detail.retry} />
              : detail.data ? <DiffView key={`${base}:${id}`} model={detail.data} path={file?.path ?? ''} />
              : <StatusPanel title="파일 변경을 불러오는 중" loading />}
          </>
        )}
      </main>
    </>
  )
}

createRoot(document.getElementById('root')).render(
  <ThemeProvider colorMode="day">
    <BaseStyles><App /></BaseStyles>
  </ThemeProvider>,
)
