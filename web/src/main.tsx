import type {AnchorHTMLAttributes} from 'react'
import type {Base, Diff, FileInfo, Listing} from './model'
import {useEffect, useState, useSyncExternalStore} from 'react'
import {QueryClient, useQuery} from '@tanstack/react-query'
import {createRoot} from 'react-dom/client'
import {
  ArrowLeftIcon, ChevronRightIcon, DiffIcon, FileAddedIcon, FileDiffIcon,
  FileRemovedIcon, FileIcon, GitBranchIcon, GitCommitIcon, RepoIcon,
  StackIcon, SyncIcon,
} from '@primer/octicons-react'
import 'highlight.js/styles/github.css'
import {DiffView, type ReviewLayout} from './DiffView'
import './style.css'

type Route = {base: Base, id: string | null}
type Navigation = {route: Route, navigate: (next: Route) => void}

const bases = {
  work: {label: '작업 트리', icon: RepoIcon},
  staged: {label: '스테이징', icon: StackIcon},
  head: {label: 'HEAD', icon: GitCommitIcon},
}

const fileStatus: Record<string, {label: string, icon: typeof FileIcon}> = {
  A: {label: '추가', icon: FileAddedIcon},
  D: {label: '제거', icon: FileRemovedIcon},
  M: {label: '변경', icon: FileDiffIcon},
  R: {label: '이름 변경', icon: FileIcon},
  U: {label: '충돌', icon: FileDiffIcon},
  T: {label: '유형 변경', icon: FileIcon},
}

const formatCount = new Intl.NumberFormat('ko-KR').format

function readRoute(): Route {
  const query = new URLSearchParams(window.location.search)
  const base = query.get('base')
  return {base: base === 'staged' || base === 'head' ? base : 'work', id: query.get('file')}
}

function routeHref({base, id}: Route) {
  const query = new URLSearchParams()
  if (base !== 'work') query.set('base', base)
  if (id !== null) query.set('file', id)
  return `?${query}`
}

async function fetchJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, {signal})
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
  return payload
}

const order = new Intl.Collator('en', {numeric: true})

function comparePaths(a: FileInfo, b: FileInfo) {
  const [folderA, nameA] = pathParts(a.path)
  const [folderB, nameB] = pathParts(b.path)
  return order.compare(folderA, folderB) || order.compare(nameA, nameB)
}

const desktop = window.matchMedia('(min-width: 960px)')
function watchDesktop(listener: () => void) {
  desktop.addEventListener('change', listener)
  return () => desktop.removeEventListener('change', listener)
}

function diffQuery(base: Base, id: string | null, token: string) {
  return {
    queryKey: ['diff', base, token, id],
    queryFn: ({signal}: {signal: AbortSignal}) => fetchJson<Diff>(`api/diff?${new URLSearchParams({base, id: id ?? '', token})}`, signal),
  }
}

function useReview(base: Base, requestedId: string | null, wide: boolean) {
  // Scope prefetched diffs to one snapshot of the working tree.
  const [client] = useState(() => new QueryClient({
    defaultOptions: {queries: {retry: false, staleTime: Infinity}},
  }))
  useEffect(() => () => client.clear(), [client])
  const listing = useQuery({
    queryKey: ['files', base],
    queryFn: async ({signal}) => {
      const data = await fetchJson<Listing>(`api/files?${new URLSearchParams({base})}`, signal)
      data.files.sort(comparePaths)
      return data
    },
  }, client)
  const token = listing.data?.token ?? ''
  const files = listing.data?.files
  const id = requestedId ?? (wide ? files?.[0]?.id : null) ?? null
  const file = files?.find(item => item.id === id)
  const detail = useQuery({...diffQuery(base, id, token), enabled: Boolean(file)}, client)

  useEffect(() => {
    if (!files) return
    let active = true
    const prefetch = async () => {
      for (const item of files.slice(0, 16)) {
        if (!active) return
        await client.prefetchQuery(diffQuery(base, item.id, token))
      }
    }
    prefetch()
    return () => { active = false }
  }, [base, client, files, token])

  const preload = (id: string) => client.prefetchQuery(diffQuery(base, id, token))
  return {listing, detail, file, id, preload}
}

function RouteLink({route, navigate, ...props}: Navigation & AnchorHTMLAttributes<HTMLAnchorElement>) {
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

function StatusPanel({title, detail, retry, loading = false}: {title: string, detail?: string, retry?: () => void, loading?: boolean}) {
  return (
    <div className="status-panel" role={retry ? 'alert' : 'status'}>
      {loading ? <SyncIcon className="spinner" /> : <DiffIcon size={24} />}
      <p className="status-title">{title}</p>
      {detail && <p className="muted">{detail}</p>}
      {retry && <button type="button" onClick={retry}>다시 시도</button>}
    </div>
  )
}

function FileCount({added, deleted}: Pick<FileInfo, 'added' | 'deleted'>) {
  return (
    <div className="file-count" aria-label={`${formatCount(added)}줄 추가, ${formatCount(deleted)}줄 삭제`}>
      <span className="positive">+{formatCount(added)}</span>
      <span className="negative">−{formatCount(deleted)}</span>
    </div>
  )
}

function pathParts(path: string) {
  const separator = path.lastIndexOf('/')
  return [path.slice(0, separator + 1), path.slice(separator + 1)]
}

function ListView({base, model, navigate, retry, selected, preload}: {
  preload: (id: string) => void
  base: Base
  model: ReturnType<typeof useReview>['listing']
  navigate: Navigation['navigate']
  retry: () => void
  selected: string | null
}) {
  if (model.error) return <StatusPanel title="파일 목록을 불러오지 못했습니다" detail={model.error.message} retry={retry} />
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
              const status = fileStatus[file.status] ?? fileStatus.M
              const [parent, name] = pathParts(file.path)
              return (
                <li key={file.id}>
                  <RouteLink onPointerEnter={() => preload(file.id)} onFocus={() => preload(file.id)}
                    className="file-row" aria-current={selected === file.id ? 'page' : undefined} route={{base, id: file.id}} navigate={navigate}>
                    <span className={`file-icon file-${file.status}`}><status.icon /></span>
                    <span className="file-name">
                      <strong>{name}</strong>
                      {parent && <span className="file-path" title={parent}>{parent}</span>}
                      {file.oldPath && file.oldPath !== file.path && (
                        <span className="file-path previous-path" title={file.oldPath}>이전 경로 {file.oldPath}</span>
                      )}
                    </span>
                    <span className={`status-label file-${file.status}`}>{status.label}</span>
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
  const wide = useSyncExternalStore(watchDesktop, () => desktop.matches)
  const [split, setSplit] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    function onPopState() { setRoute(readRoute()) }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(next: Route) {
    if (next.base === route.base && next.id === route.id) return
    window.history.pushState(null, '', routeHref(next))
    setRoute(next)
    window.scrollTo(0, 0)
  }

  return <Review key={`${route.base}:${revision}`} route={route} navigate={navigate}
    layout={{wide, split: wide && split, setSplit}} refresh={() => setRevision(value => value + 1)} />
}

function Review({route, navigate, refresh, layout}: Navigation & {refresh: () => void, layout: ReviewLayout}) {
  const {base} = route
  const {wide} = layout
  const {listing, detail, file, id, preload} = useReview(base, route.id, wide)
  const [collapsed, setCollapsed] = useState(false)
  const hidden = wide && collapsed && Boolean(file)
  const toggleLabel = hidden ? '파일 목록 펼치기' : '파일 목록 접기'
  const repo = listing.data?.repo

  useEffect(() => {
    if (wide && file) document.querySelector('.file-row[aria-current]')?.scrollIntoView({block: 'nearest'})
  }, [wide, file])

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          {wide && file && (
            <button type="button" className="sidebar-toggle" aria-label={toggleLabel} title={toggleLabel}
              aria-controls="files" aria-expanded={!hidden} onClick={() => setCollapsed(value => !value)}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="1.5" y="2.5" width="17" height="15" rx="3" />
                <path d="M7 3v14" />
                <path d={hidden ? 'm11.5 7 3 3-3 3' : 'm14 7-3 3 3 3'} />
              </svg>
            </button>
          )}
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
      <main data-collapsed={hidden} className={`page${id === null ? '' : ' detail-page'}`}>
        {(wide || id === null) && (
          <aside id="files" className="files" hidden={hidden}>
            <div className="page-heading">
              <h1>변경 파일</h1>
              <div className="base-controls">
                <div className="segments" role="group" aria-label="비교 기준">
                  {(Object.keys(bases) as Base[]).map(value => {
                    const option = bases[value]
                    return (
                      <button key={value} type="button" aria-pressed={base === value}
                        onClick={() => navigate({base: value, id: null})}>
                        <option.icon />{option.label}
                      </button>
                    )
                  })}
                </div>
                <button type="button" className="refresh" aria-label="새로고침" title="새로고침" onClick={refresh}><SyncIcon /></button>
              </div>
            </div>
            <ListView base={base} model={listing} navigate={navigate} retry={refresh} selected={id} preload={preload} />
          </aside>
        )}
        {id !== null && (!wide || listing.data) && (
          <article className="detail" key={id}>
            {!wide && <RouteLink className="back-link" route={{base, id: null}} navigate={navigate}>
              <ArrowLeftIcon /> 변경 파일
            </RouteLink>}
            <div className="detail-heading">
              <div className="detail-path">
                {file && pathParts(file.path)[0] && <div className="path-parent">{pathParts(file.path)[0]}</div>}
                <h1>{file ? pathParts(file.path)[1] : '파일 상세'}</h1>
                {file?.oldPath && file.oldPath !== file.path && <p className="muted previous-path">이전 경로 {file.oldPath}</p>}
              </div>
              {file && <FileCount added={file.added} deleted={file.deleted} />}
            </div>
            {listing.error ? <StatusPanel title="파일 목록을 불러오지 못했습니다" detail={listing.error.message} retry={refresh} />
              : listing.data && !file ? <StatusPanel title="목록에 없는 파일입니다" detail="변경 파일 목록에서 다른 파일을 선택해 주세요." />
              : detail.error ? <StatusPanel title="변경을 불러오지 못했습니다" detail={detail.error.message} retry={() => detail.refetch()} />
              : detail.data ? <DiffView layout={layout} key={`${base}:${id}`} model={detail.data} path={file?.path ?? ''} />
              : <StatusPanel title="파일 변경을 불러오는 중" loading />}
          </article>
        )}
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
