import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {after, before, test} from 'node:test'
import {chromium} from 'playwright'

const directory = mkdtempSync(join(tmpdir(), 'sd-review-'))
const git = (...args) => execFileSync('git', args, {cwd: directory})
const adaptor = 'PlayerAuthenticationRepositoryAdaptor'
const domain = 'PlayerAuthentication'
const persistence = 'PlayerPersistenceMapper'
const mapper = 'PlayerAuthenticationMapper'
const repository = 'PlayerRepositoryAdapter'
let browser
let server
let page
const rendered = new Map()

// Each fixture is one full-context Git hunk. Rebuild both versions without trusting its path.
function extract(name) {
  const patch = readFileSync(new URL(name + '.diff', import.meta.url), 'utf8')
  const [, oldCount, newCount, hunk] = patch.match(/^@@ -1,(\d+) \+1,(\d+) @@\n([\s\S]*)/m)
  const lines = hunk.trimEnd().split('\n')
  function source(sign, count) {
    const version = lines.filter(line => line.startsWith(' ') || line.startsWith(sign))
    assert.equal(version.length, Number(count), name)
    return version.map(line => line.slice(1)).join('\n') + '\n'
  }
  return {name, before: source('-', oldCount), after: source('+', newCount)}
}

before(async () => {
  const files = [adaptor, domain, persistence, mapper, repository].map(extract)
  const move = {
    name: 'MoveExample',
    before: 'class A {\n void first() { run(); }\n void last() { stop(); }\n}',
    after: 'class A {\n void last() { stop(); }\n void first() { run(); }\n}',
  }
  git('init', '-q')
  for (const file of [...files, move]) writeFileSync(join(directory, file.name + '.java'), file.before)
  git('add', '.')
  for (const file of [...files, move]) writeFileSync(join(directory, file.name + '.java'), file.after)

  server = spawn(join(import.meta.dirname, '..', 'sd'), [], {
    cwd: directory,
    env: {...process.env, CODESPACE_NAME: '', SD_PORT: '0'},
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const output = createInterface({input: server.stdout})
  let address
  for await (const line of output) {
    if (line.startsWith('sd  http')) {
      address = line.split(' ').at(-1)
      break
    }
  }
  assert.ok(address, 'sd 시작 실패')
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH})
  page = await browser.newPage({viewport: {width: 390, height: 840}})
  page.setDefaultTimeout(180000)
  page.on('pageerror', error => console.error(error.message))
  page.on('response', response => { if (!response.ok()) console.error(response.status(), response.url()) })
  await page.goto(address)
  for (const {name} of files) {
    console.log('검토', name)
    const href = await page.getByText(name + '.java', {exact: true}).evaluate(node => node.closest('a').href)
    await page.goto(href)
    await page.waitForLoadState('networkidle')
    await page.locator('.code-line').first().waitFor()
    await page.locator('.options summary').click()
    await page.getByLabel('변경 주변만 보기').uncheck()
    await page.locator('.fold-row').first().waitFor({state: 'hidden'})
    const rows = await page.locator('.code-line').evaluateAll(lines => lines.map(line => {
      const [left, right] = [...line.querySelectorAll('.line-number')].map(cell => cell.textContent)
      if (left && right) return left + '=' + right
      return left ? '-' + left : '+' + right
    }))
    rendered.set(name, rows)
    await page.locator('.back-link').click()
  }
})

after(async () => {
  await browser?.close()
  server?.kill()
  rmSync(directory, {recursive: true, force: true})
})

function expectBlock(title, file, expected) {
  test(title, () => {
    const rows = rendered.get(file)
    const start = rows.indexOf(expected[0])
    assert.notEqual(start, -1, file + ' ' + expected[0])
    assert.deepEqual(rows.slice(start, start + expected.length), expected)
  })
}

function range(sign, first, last) {
  return Array.from({length: last - first + 1}, (_, index) => sign + (first + index))
}

expectBlock('삭제 / save를 닫은 뒤 두 메서드를 삭제한다', adaptor,
  ['-58', '+55', '59=56', '60=57', '61=58', '-62', '+59', '63=60', ...range('-', 64, 80), '81=61'])
expectBlock('삭제 / deleteAccount 뒤의 해시 함수만 삭제한다', adaptor,
  ['85=65', ...range('-', 86, 93), '94=66'])
expectBlock('삭제 / saveExperience 삭제가 save에 섞이지 않는다', repository,
  ['41=41', ...range('-', 42, 46), '47=42'])

expectBlock('추가 / roles 다음에 토큰 접근자를 추가한다', domain,
  ['45=50', '46=51', '+52', '+53', '+54'])
expectBlock('추가 / 교체와 폐기 메서드를 순서대로 추가한다', domain,
  range('+', 56, 62))
expectBlock('추가 / 토큰 검증 메서드를 닫고 기존 인증 검사로 돌아간다', domain,
  [...range('+', 64, 67), '47=68'])

expectBlock('수정 / restore의 두 줄을 삭제한 뒤 세 줄을 추가한다', domain,
  ['-90', '-91', '+112', '+113', '+114', '92=115'])
expectBlock('수정 / toDomain 생성자 인자를 다섯 줄로 펼친다', persistence,
  ['-10', ...range('+', 11, 15), '11=16'])
expectBlock('수정 / toEntity 인자 확장을 다음 메서드와 분리한다', mapper,
  ['-43', ...range('+', 44, 50), '44=51', '45=52'])

test('모바일에서 파일 선택 후 브라우저 뒤로가기로 목록에 돌아간다', async () => {
  await page.locator('.file-row').first().click()
  await page.locator('.code-line').first().waitFor()
  assert.equal(await page.locator('.files').count(), 0)
  assert.equal(await page.locator('.split-row').count(), 0)
  await page.goBack()
  await page.locator('.file-row').first().waitFor()
})

test('데스크톱에서 GumTree 이동 위치를 확인하고 목록에서 바로 파일을 바꾼다', async () => {
  await page.setViewportSize({width: 1280, height: 850})
  await page.locator('.line-move').first().waitFor()
  assert.equal(await page.locator('.detail h1').innerText(), 'MoveExample.java')
  assert.deepEqual(await page.locator('.split-heading span').allTextContents(), ['이전', '이후'])
  await page.locator('.move-links button').first().click()
  await page.locator('.split-row > #jump-target:first-child').waitFor()
  await page.locator('.move-links button').last().click()
  await page.locator('.split-row > #jump-target.line-move:last-child').waitFor()
  await page.locator('.file-row').filter({hasText: domain + '.java'}).click()
  await page.locator('.detail').getByRole('heading', {name: domain + '.java', exact: true}).waitFor()
  assert.equal(await page.locator('.file-row[aria-current]').count(), 1)
  assert.equal(await page.locator('.back-link').count(), 0)
})

test('데스크톱에서 교체 행을 좌우로 정렬하고 파일 전환 시 보기 방식을 유지한다', async () => {
  const pair = page.locator('.split-row:has(> .line-update + .line-update)').first()
  await pair.waitFor({timeout: 10000})
  const [left, right] = await pair.locator('.code-line').evaluateAll(lines => lines.map(line => {
    const {x, y, width} = line.getBoundingClientRect()
    return {x, y, width}
  }))
  assert.equal(left.y, right.y)
  assert.equal(left.x + left.width, right.x)
  assert.ok(await page.locator('.split-row > .line-gap:first-child + .line-insert').count())
  await page.getByRole('button', {name: '한 열 보기'}).click()
  await page.locator('.file-row').first().click()
  await page.locator('.line-move').first().waitFor()
  assert.equal(await page.locator('.split-row').count(), 0)
  await page.getByRole('button', {name: '나란히 보기'}).click()
  await page.locator('.split-row .line-move').first().waitFor()
})

test('파일 목록을 접고 펼쳐도 같은 파일과 분할 보기를 유지한다', async () => {
  const code = page.locator('.code-panel')
  const initial = await code.boundingBox()
  const url = page.url()
  await page.getByRole('button', {name: '파일 목록 접기'}).click()
  assert.equal(await page.locator('.files').isVisible(), false)
  assert.ok((await code.boundingBox()).width > initial.width + 300)
  assert.equal(await page.locator('.split-heading').isVisible(), true)
  await page.getByRole('button', {name: '파일 목록 펼치기'}).click()
  assert.equal((await code.boundingBox()).width, initial.width)
  assert.equal(page.url(), url)
})

test('미리 받은 파일을 열 때 재요청하지 않고 새로고침하면 변경을 반영한다', async () => {
  await page.waitForLoadState('networkidle')
  const requests = []
  const record = request => {
    if (request.url().includes('/api/diff?')) requests.push(request.url())
  }
  page.on('request', record)
  await page.locator('.file-row').filter({hasText: domain + '.java'}).click()
  await page.locator('.line-update').first().waitFor()
  page.off('request', record)
  assert.deepEqual(requests, [])
  const path = join(directory, domain + '.java')
  writeFileSync(path, readFileSync(path, 'utf8') + '// refresh-check\n')
  await page.getByRole('button', {name: '새로고침'}).click()
  await page.locator('.code-line code').filter({hasText: 'refresh-check'}).first().waitFor({timeout: 15000})
})

test('연결된 작업 트리에서 부모 또는 지정한 커밋과 비교한다', async () => {
  const linked = join(directory, 'linked tree')
  git('config', 'user.name', 'Reviewer')
  git('config', 'user.email', 'review@example.org')
  const tree = git('write-tree').toString().trim()
  const start = git('commit-tree', tree, '-m', 'Initial').toString().trim()
  git('worktree', 'add', '-q', '--detach', linked, start)
  const notes = join(linked, 'notes.txt')
  const commits = []
  for (const value of ['first', 'second', 'third']) {
    writeFileSync(notes, value + '\n')
    git('-C', linked, 'add', 'notes.txt')
    git('-C', linked, 'commit', '-q', '-m', value)
    commits.push(git('-C', linked, 'rev-parse', 'HEAD').toString().trim())
  }
  writeFileSync(notes, 'working\n')
  const review = await browser.newPage({viewport: {width: 1280, height: 850}})
  review.setDefaultTimeout(15000)
  await review.goto(page.url().split('?')[0])
  const lines = review.locator('.code-line code')
  await review.getByRole('combobox', {name: '작업 트리'}).selectOption(linked)
  await lines.filter({hasText: 'working'}).waitFor()
  await review.getByRole('combobox', {name: '커밋 기록'}).selectOption(commits[2])
  await lines.filter({hasText: 'second'}).waitFor()
  assert.deepEqual(await lines.allTextContents(), ['second', 'third'])
  await review.getByRole('combobox', {name: '비교 기준 커밋'}).selectOption(commits[0])
  await lines.filter({hasText: 'first'}).waitFor()
  assert.deepEqual(await lines.allTextContents(), ['first', 'third'])
  await review.goBack()
  await lines.filter({hasText: 'second'}).waitFor()
  await review.close()
})
