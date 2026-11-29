# 스도쿠 클럽

게임 화면과 전체 플레이어 랭킹 API를 하나의 Cloudflare Worker에서 제공합니다. 공개 순위표는 SQLite 기반 Durable Object에 저장하며 Workers Free에서 사용할 수 있습니다.

## Cloudflare에 게시

1. Cloudflare 대시보드에서 **Workers & Pages → Create application**을 열고 GitHub 저장소 **HanDaWoon/sudoku**를 연결합니다.
2. 프로덕션 브랜치는 `main`, 프로젝트 이름은 `sudoku-club`, 루트는 저장소 최상위로 둡니다. 빌드 명령은 비워 두고 배포 명령은 `npm run deploy`를 사용합니다.
3. 배포 후 Worker의 `workers.dev` 주소를 엽니다. 처음 사용하는 계정은 Workers & Pages에서 계정의 workers.dev 서브도메인을 먼저 선택해야 할 수 있습니다.

CLI로 배포할 때는 Node.js 22.12 이상에서 `npm ci`, `npx wrangler login`, `npm run deploy` 순서로 실행합니다. Wrangler가 정적 파일을 올리고 첫 배포 시 랭킹 저장소를 생성합니다. 로컬에서는 `npm ci` 후 `npm run dev`로 같은 앱을 실행합니다.

## 점수와 순위

일반 게임은 완료 점수를 표시합니다. 전체 순위에 참여하려면 **전체 랭킹 → 공개 닉네임 → 도전 시작**을 선택합니다. 닉네임, 난이도, 시간, 점수가 공개됩니다. 서버가 발급한 퍼즐을 24시간 안에 완성해야 하며 점수는 서버가 정답을 받은 시각을 기준으로 계산합니다.

기본 점수는 난이도 순서대로 1,000점, 2,000점, 3,000점입니다. 최종 점수는 기본 점수에 `floor(기본 점수 × 600 / (600 + 완료 시간(초)))`을 더한 값입니다. 서버는 브라우저별 최고 기록 하나를 보관하고 상위 20개를 반환합니다. 동점이면 짧은 완료 시간, 그다음에는 먼저 달성한 기록이 앞섭니다. 익명 참가라서 다른 브라우저를 쓰거나 브라우저 데이터를 지우면 새 참가자로 집계됩니다.
