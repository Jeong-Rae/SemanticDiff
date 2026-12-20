# MasterServer 변경 비교 인수 테스트

MasterServer의 `936a771` 기준 인덱스와 작업 트리 사이에서 `git diff -U9999`로 추출한 Java 파일 5개를 사용합니다. 각 패치에는 변경 전후 파일을 복원할 수 있도록 전체 문맥을 담았습니다. 실행할 때 MasterServer나 GitHub에 접근할 필요가 없습니다.

## 실행

SemanticDiff 루트에서 실행합니다. JDK 21 이상, Node.js 22.12 이상, npm과 Git이 필요합니다.

```bash
./gradlew installDist
cd acceptance
npm ci
npx playwright install chromium
npm test
```

설치된 Chromium을 사용하려면 `CHROMIUM_PATH`에 실행 파일의 절대 경로를 지정합니다.

테스트는 임시 Git 저장소의 인덱스에 이전 파일을 넣고 작업 트리에 새 파일을 씁니다. 실제 sd 서버와 390px 브라우저에서 변경 주변만 보기 옵션을 끄고 각 코드 행의 이전/이후 번호를 읽습니다. 기대값은 서버가 계산한 결과와 독립적으로 review.test.mjs에 작성합니다.

## 합격 기준

`-62`는 이전 62행 삭제, `+59`는 새 59행 추가, `63=60`은 이전 63행과 새 60행이 한 줄에 표시된다는 뜻입니다. 각 기대 행은 중간에 다른 행이 끼지 않고 순서대로 나타나야 합니다.

| 상황 | 입력 | 기대 화면 |
| --- | --- | --- |
| 뒤따르는 메서드 삭제 | PlayerAuthenticationRepositoryAdaptor | savePassword → save의 호출 교체 직후 63=60으로 메서드를 닫고 이전 64~80행 삭제 |
| 마지막 보조 메서드 삭제 | PlayerAuthenticationRepositoryAdaptor | deleteAccount의 85=65 뒤에 86~93행 삭제, 클래스 끝 94=66 |
| 마지막 구현 메서드 삭제 | PlayerRepositoryAdapter | save의 41=41 뒤에 42~46행 삭제, 클래스 끝 47=42 |
| 접근자 추가 | PlayerAuthentication | roles의 45=50과 빈 줄 다음에 새 52~54행 추가 |
| 연속 메서드 추가 | PlayerAuthentication | 교체/폐기 메서드의 56~62행을 연속 추가 |
| 기존 메서드 앞 추가 | PlayerAuthentication | 검증 메서드와 빈 줄 64~67행 추가 후 47=68에서 기존 코드 재개 |
| 서명과 본문 동시 수정 | PlayerAuthentication | restore의 이전 90~91행을 먼저 삭제하고 새 112~114행 추가 |
| 생성자 호출 확장 | PlayerPersistenceMapper | toDomain의 이전 10행을 새 11~15행으로 교체하고 11=16에서 종료 |
| 다음 메서드와 경계 유지 | PlayerAuthenticationMapper | toEntity의 이전 43행을 새 44~50행으로 교체하고 44=51에서 종료 |
