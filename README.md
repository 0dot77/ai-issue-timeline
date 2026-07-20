# AI Issue Timeline

X(Twitter)에서 가장 화제가 된 월별 AI 이슈 Top 5 타임라인 (2025년 10월 ~ 현재)

**Live**: https://0dot77.github.io/ai-issue-timeline/

## 구조

- `index.html` / `styles.css` / `app.js` — 정적 타임라인 페이지 (빌드 스텝·의존성 없음)
- `data/issues.json` — 월별 이슈 데이터. 같은 스키마로 항목을 추가하면 페이지에 자동 반영된다.

## 데이터 스키마

```json
{
  "month": "2026-07",
  "rank": 1,
  "date": "2026-07-17",
  "title_ko": "...",
  "title_en": "...",
  "summary_ko": "...",
  "category": "모델 출시 | 기업/산업 | 논란/사건 | 연구 | 정책/규제 | 오픈소스 | 기타",
  "x_buzz_ko": "X에서 화제가 된 이유",
  "sources": ["https://..."]
}
```

`date`가 `null`이면 월 단위로만 표시된다.

## 선정 방법론

월별 AI 뉴스 회고 기사·언론 보도를 교차 검증해 X에서의 화제성(트렌딩, 밈 확산, 논쟁 규모)을 기준으로 선정·순위화했다. X의 실제 트래픽 지표가 아닌 공개 보도 기반의 편집적 판단이다.
