# sd

Git 저장소 안에서 `sd`를 실행하고 터미널에 표시되는 주소를 엽니다. 실행한 디렉터리가 속한 저장소를 종료할 때까지 비교합니다. 종료하려면 Ctrl+C를 누릅니다.

## 실행

JDK 21 이상, Node.js 22.12 이상, npm이 필요합니다. 처음 실행할 때 Gradle Wrapper(9.2.0)로 `installDist`를 실행해 서버와 웹을 빌드합니다.

저장소 루트에서 아래 명령으로 현재 셸의 PATH에 추가합니다.

```bash
export PATH="$PWD:$PATH"
sd
```

기본 포트는 `39399`입니다. 다른 포트가 필요하면 `SD_PORT=8787 sd`처럼 실행합니다.

| 비교 기준 | Git 명령 |
| --- | --- |
| 작업 트리 | `git diff` |
| 스테이징 | `git diff --cached` |
| HEAD | `git diff HEAD` |

변경 목록에는 Git이 추적하는 파일만 나옵니다. Java는 Spoon/GumTree로 분석합니다. 실행 중인 JDK의 문법 수준까지 지원하며 Spoon의 분석 수준은 최대 Java 25입니다. 더 최신 문법을 사용한 파일은 해당 버전의 JDK로 실행하세요. 이동 판정은 노드 매칭에 따라 달라집니다. 구문 오류가 있거나 구조 변경을 찾지 못한 경우 원본을 텍스트로 비교합니다. 바이너리, UTF-8로 읽을 수 없는 파일, 서브모듈은 상태만 표시합니다.

## 터미널과 에이전트에서 비교하기

`sd diff`는 웹 서버를 열지 않고 한 번 비교한 뒤 종료합니다. 이전 버전을 설치했다면 저장소에서 `./gradlew installDist`로 갱신할 수 있습니다.

```bash
sd diff
sd diff --cached --summary --json
sd diff HEAD --stat
sd diff --kind move,update --symbol A.first -U0 -- src/A.java
sd diff --staged --quiet --kind delete
```

기준을 생략하면 인덱스와 작업 트리를 비교합니다. `--cached`와 `--staged`는 HEAD와 인덱스, `HEAD`는 HEAD와 작업 트리를 비교합니다. `--` 뒤에는 현재 디렉터리 기준 Git pathspec을 여러 개 줄 수 있습니다. 출력 경로는 저장소 루트 기준입니다.

| 출력 수준 | 내용 |
| --- | --- |
| `--name-only` | 파일 경로. 필터가 없으면 소스 분석 생략 |
| `--stat` | 파일별 및 전체 변경 수 |
| `--summary` | 변경 종류, 노드, 심볼, 전후 위치 |
| 기본 | 요약과 코드. `-U0` 또는 `--unified=0`으로 기본 3줄인 주변 문맥 조절 |

예를 들어 메서드를 이동하면서 인자를 수정하면 `sd diff -U0`은 다음처럼 표시합니다.

```diff
diff --sd a/A.java b/A.java
semantic java +0 ~1 >1 -0 modified
@@ >~ METHOD A.first() -2,1 +3,1 @@
- void first() { run(1); }
+ void first() { run(2); }
```

- `--kind insert,update,move,delete`에서 원하는 종류를 쉼표로 연결합니다. 기호는 각각 `+`, `~`, `>`, `-`입니다. `--include-format`은 Java의 줄 양끝 공백 변경(`=`)도 포함합니다. `--kind format`은 공백 변경만 선택합니다.
- `--symbol A.first`는 이름으로 오버로드 전체를, `--symbol 'A.first(java.lang.String)'`은 시그니처로 하나를 선택합니다. 심볼과 종류를 함께 주면 둘 다 일치해야 합니다. 텍스트 비교에는 심볼이 없습니다.
- `--color auto|always|never`로 색상을 지정합니다. 자동 모드는 콘솔에서만 동작하며 `NO_COLOR`를 존중합니다.

### JSON v1

에이전트는 먼저 `sd diff --summary --json`으로 파일과 심볼을 찾고, 같은 비교 기준에 `--symbol`과 경로를 지정해 상세 코드를 요청할 수 있습니다. 모든 출력 수준에서 `--json`을 붙이면 stdout에 색상 없는 JSON 객체 하나를 출력합니다. 진단은 stderr로 보냅니다.

- `schemaVersion`은 1입니다. `comparison.base`와 `comparison.target`은 각각 비교 시작과 끝입니다. `stats.files`는 선택된 파일 수입니다.
- `files[]`에는 `path`, `oldPath`, `status`가 있습니다. 이름 전용 출력을 제외하면 `language`, `mode`, `reason`, `stats`도 반환합니다. `ast`는 GumTree 연산, `text`는 행 단위로 집계합니다. `binary`는 비교 불가능한 파일도 포함하며 이유를 함께 반환합니다.
- 요약과 상세의 `changes[]`에는 `id`, `kind`, `node`, `symbol`, `parentId`, `before`, `after`가 있습니다. ID는 응답 안에서만 유효합니다. 이동 내부 수정의 `parentId`는 같은 응답에 포함된 이동을 가리킵니다. 참조할 이동이나 심볼, 위치가 없으면 해당 값은 `null`입니다.
- 위치의 `startLine`과 `endLine`은 1부터 시작하며 끝 줄을 포함합니다. 상세에는 문맥 포함 첫 줄 `contextStartLine`과 줄바꿈을 제외한 문자열 배열 `lines`가 추가됩니다.

기본 종료 코드는 0입니다. `--exit-code`는 선택한 파일이 있으면 1을 반환하고, `--quiet`은 같은 기준으로 결과 출력을 생략합니다. 종류나 심볼 필터가 없으면 이름 변경, 공백만 바뀐 파일, 바이너리 등 Git 변경 전체가 대상입니다. 필터가 있으면 일치하는 연산이 있는 파일만 셉니다. 인자 오류는 2, Git 또는 파일 읽기 실패는 3, 분석 중단이나 처리 실패는 4입니다. Java 분석 실패 후 텍스트 비교에 성공하면 정상 결과로 처리합니다.

## 파일 검토

화면 너비가 960px 이상이면 첫 파일이 자동으로 열립니다. 상단 왼쪽의 파일 목록 버튼으로 사이드바를 접거나 펼 수 있습니다. 왼쪽 목록에서 파일을 바꾸면 이전 코드와 이후 코드가 나란히 표시됩니다. 두 열의 긴 줄은 자동으로 줄 바꿈합니다. ‘한 열 보기’로 전환하면 같은 화면에서 다른 파일을 선택해도 설정이 유지됩니다. 작은 화면에서는 파일을 선택한 뒤 ‘변경 파일’이나 브라우저 뒤로가기로 목록에 돌아갑니다.

| 유형 | 기호 | 배경 |
| --- | --- | --- |
| 추가 | `+` | 초록 |
| 변경 | `~` | 파랑 |
| 이동 | `↔` | 보라 |
| 제거 | `−` | 빨강 |

변경과 이동에서 기호 뒤의 `−`는 이전 코드, `+`는 이후 코드를 뜻합니다. 구조 변경에서 이동 전후 위치를 선택하면 해당 코드로 이동합니다. 텍스트 비교에서는 이동을 추정하지 않습니다.

서버를 시작하면 작업 트리의 첫 16개 파일을 백그라운드에서 비교합니다. 서버는 최근 결과를 최대 32개까지 메모리에 보관하고 큰 결과는 제외합니다. 브라우저는 목록 앞쪽 16개 파일과 포인터나 키보드 포커스가 닿은 파일을 미리 가져옵니다. 작업 중 파일이나 인덱스를 수정했다면 목록의 새로고침 버튼으로 다시 읽을 수 있습니다.

## 모바일에서 열기

Codespaces에서는 `sd`가 `gh`로 포트를 전달한 뒤 브라우저 주소를 출력합니다. 해당 Codespace에 접근할 수 있는 GitHub 계정으로 브라우저에 로그인합니다.

서버는 127.0.0.1에서 실행합니다. `SD_PORT=8787 sd`로 포트를 고정하고 휴대폰의 SSH 클라이언트에서 로컬 포트 8787을 개발 머신의 127.0.0.1:8787로 전달합니다. 터널을 연결한 상태에서 터미널에 나온 주소를 경로까지 그대로 엽니다. 실행할 때마다 새 경로가 발급됩니다.

## 개발

저장소 루트에서 `./gradlew test`로 서버 테스트를 실행합니다. `./gradlew build`는 웹 빌드도 실행합니다. 코드를 수정한 뒤 `sd`로 변경 사항을 확인하려면 `./gradlew installDist`로 다시 빌드합니다.

웹은 Vite, React, TypeScript, TanStack Query를 사용합니다. `web` 디렉터리에서 `npm ci`, `npm test`, `npm run build` 순으로 실행하면 변경 유형 분류, 타입 검사, 번들 빌드를 확인할 수 있습니다.

### 서버 코드 읽는 순서

진입점은 `Main`입니다. HTTP 요청은 `ReviewHttp`가 해석하고, 사용자 동작별 흐름은 `ReviewSession`에서 시작합니다.

| 동작 | 시작 메서드 | 처리 흐름 |
| --- | --- | --- |
| 서버 시작 | `warmUp()` | 작업 트리의 앞쪽 파일을 가상 스레드에서 미리 비교합니다. |
| 목록 조회 | `listFiles(base)` | `GitRepository`가 변경 목록을 읽고 `GitDiffParser`가 경로와 줄 수를 연결합니다. 세션은 비교 기준별로 최신 목록을 보관합니다. |
| 파일 선택 | `openFile(base, id, token)` | 목록에서 파일을 찾습니다. 토큰이 오래됐으면 Git에서 다시 확인합니다. |

사전 분석과 파일 선택은 같은 `compare` 메서드를 거칩니다. 다음은 일반 파일을 열 때의 호출 순서입니다.

```mermaid
sequenceDiagram
    participant S as ReviewSession
    participant G as GitRepository
    participant C as DiffCache
    participant D as SourceDiff
    S->>G: after(base, change)
    G-->>S: 변경 후 내용
    S->>C: get(path, oldHash, after, compute)
    alt 같은 비교가 진행 중이거나 완료됨
        C-->>S: 기존 계산 결과
    else 새 비교가 필요함
        C->>G: before(change)
        G-->>C: 변경 전 내용
        C->>D: compare(path, before, after)
        D-->>C: DiffResponse
        C-->>S: 새 계산 결과
    end
```

`DiffCache`는 세션이 전달한 계산 함수만 실행합니다. `SourceDiff`는 `LineAlignment`로 행을 맞춘 뒤 Java 파일이면 `JavaChanges`에 구조 분석을 요청합니다. `JavaSyntax`의 구문 검사나 GumTree 분석이 실패해도 정렬한 행은 텍스트 비교에 그대로 사용합니다.
