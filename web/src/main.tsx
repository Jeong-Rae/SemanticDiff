import type {AnchorHTMLAttributes} from 'react'
import type {Base, Commit, Diff, FileInfo, Listing, LogPage, Worktrees} from './model'
import {useEffect, useState, useSyncExternalStore} from 'react'
import {QueryClient, useInfiniteQuery, useQuery} from '@tanstack/react-query'
import {createRoot} from 'react-dom/client'
import {
  ArrowLeftIcon, ChevronRightIcon, DiffIcon, FileAddedIcon, FileDiffIcon,
  FileRemovedIcon, FileIcon, GitBranchIcon, GitCommitIcon, RepoIcon,
  StackIcon, SyncIcon,
} from '@primer/octicons-react'
import 'highlight.js/styles/github.css'
import {DiffView, type ReviewLayout} from './DiffView'
import './style.css'

type Comparison = {
  base: Base | 'commit'
  worktree: string | null
  commit: string | null
  against: string | null
}
type Route = Comparison & {id: string | null}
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
  const commit = base === 'commit' ? query.get('commit') : null
  return {
    base: commit ? 'commit' : base === 'staged' || base === 'head' ? base : 'work',
    worktree: query.get('worktree'),
    commit,
    against: commit ? query.get('against') : null,
    id: query.get('file'),
  }
}

function comparisonQuery({base, worktree, commit, against}: Comparison) {
  const query = new URLSearchParams({base})
  if (worktree !== null) query.set('worktree', worktree)
  if (commit !== null) query.set('commit', commit)
  if (against !== null) query.set('against', against)
  return query
}

function routeHref(route: Route) {
  const query = comparisonQuery(route)
  if (route.base === 'work') query.delete('base')
  if (route.id !== null) query.set('file', route.id)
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

function diffQuery(comparison: string, id: string | null, token: string) {
  const query = new URLSearchParams(comparison)
  query.set('id', id ?? '')
  query.set('token', token)
  return {
    queryKey: ['diff', comparison, token, id],
    queryFn: ({signal}: {signal: AbortSignal}) => fetchJson<Diff>(`api/diff?${query}`, signal),
  }
}

function useReview(route: Route, wide: boolean) {
  const comparison = comparisonQuery(route).toString()
  // Scope prefetched diffs to one snapshot of the working tree.
  const [client] = useState(() => new QueryClient({
    defaultOptions: {queries: {retry: false, staleTime: Infinity}},
  }))
  useEffect(() => () => client.clear(), [client])
  const listing = useQuery({
    queryKey: ['files', comparison],
    queryFn: async ({signal}) => {
      const data = await fetchJson<Listing>(`api/files?${comparison}`, signal)
      data.files.sort(comparePaths)
      return data
    },
  }, client)
  const token = listing.data?.token ?? ''
  const files = listing.data?.files
  const id = route.id ?? (wide ? files?.[0]?.id : null) ?? null
  const file = files?.find(item => item.id === id)
  const detail = useQuery({...diffQuery(comparison, id, token), enabled: Boolean(file)}, client)

  useEffect(() => {
    if (!files) return
    let active = true
    const prefetch = async () => {
      for (const item of files.slice(0, 16)) {
        if (!active) return
        await client.prefetchQuery(diffQuery(comparison, item.id, token))
      }
    }
    prefetch()
    return () => { active = false }
  }, [comparison, client, files, token])

  const preload = (id: string) => client.prefetchQuery(diffQuery(comparison, id, token))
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

function ListView({route, model, navigate, retry, selected, preload}: {
  preload: (id: string) => void
  route: Route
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
                    className="file-row" aria-current={selected === file.id ? 'page' : undefined} route={{...route, id: file.id}} navigate={navigate}>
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

function CommitOptions({commits, selected}: {commits: Commit[], selected: string | null}) {
  return <>
    {selected && !commits.some(commit => commit.id === selected) && (
      <option value={selected}>{selected.slice(0, 12)}</option>
    )}
    {commits.map(commit => (
      <option key={commit.id} value={commit.id}>{commit.shortId} {commit.subject}</option>
    ))}
  </>
}

function CommitHistory({route, navigate, client}: Navigation & {client: QueryClient}) {
  const log = useInfiniteQuery({
    queryKey: ['log', route.worktree],
    initialPageParam: 0,
    staleTime: Infinity,
    queryFn: ({signal, pageParam: offset}) => {
      const query = new URLSearchParams({offset: String(offset)})
      if (route.worktree !== null) query.set('worktree', route.worktree)
      return fetchJson<LogPage>(`api/log?${query}`, signal)
    },
    getNextPageParam: (page, _, offset) => page.hasMore ? offset + page.commits.length : undefined,
  }, client)
  const commits = log.data?.pages.flatMap(page => page.commits) ?? []

  return (
    <section aria-label="커밋 기록" className="comparison-controls commit-controls">
      {log.error && <p role="alert">커밋 기록을 불러오지 못했습니다. <button type="button" onClick={() => log.refetch()}>다시 시도</button></p>}
      {log.isPending && <p role="status">커밋 기록을 불러오는 중</p>}
      {log.data && commits.length === 0 && <p role="status">표시할 커밋이 없습니다.</p>}
      <label>
        커밋 기록
        <select value={route.commit ?? ''} onChange={event => {
          const commit = event.target.value
          navigate({...route, base: 'commit', commit, against: null, id: null})
        }}>
          <option value="" disabled>커밋 선택</option>
          <CommitOptions commits={commits} selected={route.commit} />
        </select>
      </label>
      <label>
        비교 기준 커밋
        <select disabled={route.commit === null} value={route.against ?? ''} onChange={event => {
          navigate({...route, against: event.target.value || null, id: null})
        }}>
          <option value="">첫 번째 부모 커밋</option>
          <CommitOptions commits={commits} selected={route.against} />
        </select>
      </label>
      {log.hasNextPage && (
        <button type="button" disabled={log.isFetching} onClick={() => log.fetchNextPage()}>이전 커밋 더 보기</button>
      )}
    </section>
  )
}

function App() {
  const [route, setRoute] = useState(readRoute)
  const wide = useSyncExternalStore(watchDesktop, () => desktop.matches)
  const [split, setSplit] = useState(true)
  const [client] = useState(() => new QueryClient({defaultOptions: {queries: {retry: false}}}))
  const worktrees = useQuery({
    queryKey: ['worktrees'],
    queryFn: ({signal}) => fetchJson<Worktrees>('api/worktrees', signal),
  }, client)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    function onPopState() {
      const next = readRoute()
      setRoute(next)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  function navigate(next: Route) {
    if (routeHref(next) === routeHref(route)) return
    window.history.pushState(null, '', routeHref(next))
    setRoute(next)
    window.scrollTo(0, 0)
  }

  function refresh() {
    setRevision(value => value + 1)
    void worktrees.refetch()
    void client.invalidateQueries({queryKey: ['log']})
  }

  const current = worktrees.data?.current ?? ''
  const trees = worktrees.data?.worktrees ?? []
  const worktree = route.worktree ?? current
  const showWorktrees = trees.length > 1 || route.worktree !== null

  return <Review key={`${comparisonQuery(route)}:${revision}`} route={route} navigate={navigate}
    layout={{wide, split: wide && split, setSplit}} refresh={refresh}
    controls={
      <>
        <div className="comparison-controls tree-controls">
          {showWorktrees && (
            <label>
              작업 트리
              <select value={worktree} onChange={event => {
                navigate({base: 'work', worktree: event.target.value === current ? null : event.target.value,
                  commit: null, against: null, id: null})
              }}>
                {!trees.some(tree => tree.path === worktree) && <option value={worktree}>{worktree}</option>}
                {trees.map(tree => <option key={tree.path} value={tree.path}>{tree.branch} · {tree.path}</option>)}
              </select>
            </label>
          )}
          {worktrees.error && <p role="alert">작업 트리를 불러오지 못했습니다. <button type="button" onClick={() => worktrees.refetch()}>다시 시도</button></p>}
        </div>
        <CommitHistory route={route} navigate={navigate} client={client} />
      </>
    } />
}

function Review({route, navigate, refresh, layout, controls}: Navigation & {
  refresh: () => void, layout: ReviewLayout, controls: React.ReactNode
}) {
  const {base} = route
  const {wide} = layout
  const {listing, detail, file, id, preload} = useReview(route, wide)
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
          <RouteLink route={{...route, id: null}} navigate={navigate} className="brand">
            <span className="brand-mark"><DiffIcon size={19} /></span>
            <span>Semantic Diff</span>
          </RouteLink>
          {repo && <span className="repo-name" title={repo}><RepoIcon /><span>{repo.replace(/[\\/]$/, '').split(/[\\/]/).at(-1)}</span></span>}
          {listing.data?.branch && (
            <span className="branch" title={listing.data.branch}><GitBranchIcon /><span>{listing.data.branch}</span></span>
          )}
        </div>
      </header>
      <div className="review-selection">{controls}</div>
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
                        onClick={() => navigate({...route, base: value, commit: null, against: null, id: null})}>
                        <option.icon />{option.label}
                      </button>
                    )
                  })}
                </div>
                <button type="button" className="refresh" aria-label="새로고침" title="새로고침" onClick={refresh}><SyncIcon /></button>
              </div>
            </div>
            <ListView route={route} model={listing} navigate={navigate} retry={refresh} selected={id} preload={preload} />
          </aside>
        )}
        {id !== null && (!wide || listing.data) && (
          <article className="detail" key={id}>
            {!wide && <RouteLink className="back-link" route={{...route, id: null}} navigate={navigate}>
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
