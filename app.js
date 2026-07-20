"use strict";

const DATA_URL = "data/issues.json";
const ALL_CATEGORY = "전체";
const CATEGORIES = Object.freeze([
  "모델 출시",
  "기업/산업",
  "논란/사건",
  "연구",
  "정책/규제",
  "오픈소스",
  "기타",
]);
const CIRCULAR_GEOMETRY = Object.freeze({
  size: 1100,
  center: 550,
  ringRadius: 276,
  labelRadius: 330,
  cardRadius: 455,
  startAngle: -90,
  sweepAngle: 300,
  issueSpread: 24,
});
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

const state = {
  activeCategory: ALL_CATEGORY,
  activeView: "horizontal",
  circularIssueByKey: new Map(),
  circularPositioned: false,
  groups: [],
  scrollFrame: null,
  navigationReady: false,
  selectedCircularIssueKey: null,
  viewToggleReady: false,
};

function formatIssueDate(date, month) {
  const value = date || month;
  return typeof value === "string" ? value.replaceAll("-", ".") : "";
}

function getSafeSource(value) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }

    return {
      href: url.href,
      domain: url.hostname.replace(/^www\./, ""),
    };
  } catch {
    return null;
  }
}

function groupIssuesByMonth(issues) {
  const sortedIssues = [...issues].sort(
    (first, second) =>
      first.month.localeCompare(second.month) || first.rank - second.rank,
  );
  const groups = [];

  for (const issue of sortedIssues) {
    const currentGroup = groups.at(-1);
    if (!currentGroup || currentGroup.month !== issue.month) {
      groups.push({ month: issue.month, issues: [issue] });
    } else {
      currentGroup.issues.push(issue);
    }
  }

  return groups;
}

function filterGroupsByCategory(groups, category) {
  return groups
    .map((group) => ({
      month: group.month,
      issues:
        category === ALL_CATEGORY
          ? [...group.issues]
          : group.issues.filter((issue) => issue.category === category),
    }))
    .filter((group) => group.issues.length > 0);
}

function getYearBoundaryMonths(months) {
  return months.filter(
    (month, index) =>
      index > 0 && month.slice(0, 4) !== months[index - 1].slice(0, 4),
  );
}

function normalizeWheelDelta(delta, deltaMode, pageSize) {
  if (deltaMode === 1) {
    return delta * 16;
  }
  if (deltaMode === 2) {
    return delta * pageSize;
  }
  return delta;
}

function canScrollVertically(element, delta) {
  if (!element || delta === 0) {
    return false;
  }

  const maxScrollTop = Math.max(0, element.scrollHeight - element.clientHeight);
  return delta < 0 ? element.scrollTop > 0 : element.scrollTop < maxScrollTop;
}

function calculateMonthAngles(
  monthCount,
  startAngle = CIRCULAR_GEOMETRY.startAngle,
  sweepAngle = CIRCULAR_GEOMETRY.sweepAngle,
) {
  if (!Number.isInteger(monthCount) || monthCount <= 0) {
    return [];
  }
  if (monthCount === 1) {
    return [startAngle];
  }

  const angleStep = sweepAngle / (monthCount - 1);
  return Array.from(
    { length: monthCount },
    (_, index) => startAngle + angleStep * index,
  );
}

function calculateIssueAngles(
  monthAngle,
  issueCount,
  spreadAngle = CIRCULAR_GEOMETRY.issueSpread,
) {
  if (!Number.isInteger(issueCount) || issueCount <= 0) {
    return [];
  }

  const angles = [monthAngle];
  const pairCount = Math.ceil((issueCount - 1) / 2);
  const angleStep = pairCount > 0 ? spreadAngle / (pairCount * 2) : 0;

  for (let index = 1; index < issueCount; index += 1) {
    const distance = Math.ceil(index / 2) * angleStep;
    angles.push(monthAngle + (index % 2 === 1 ? -distance : distance));
  }

  return angles;
}

function isIssueDimmed(issueCategory, activeCategory) {
  return activeCategory !== ALL_CATEGORY && issueCategory !== activeCategory;
}

function getPolarPoint(angle, radius, center = CIRCULAR_GEOMETRY.center) {
  const radians = (angle * Math.PI) / 180;
  return {
    x: center + radius * Math.cos(radians),
    y: center + radius * Math.sin(radians),
  };
}

function describeArc(center, radius, startAngle, endAngle) {
  const start = getPolarPoint(startAngle, radius, center);
  const end = getPolarPoint(endAngle, radius, center);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;
  return [
    `M ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x} ${end.y}`,
  ].join(" ");
}

function assertTimelineData(data) {
  if (
    !data ||
    typeof data.updated !== "string" ||
    typeof data.methodology_ko !== "string" ||
    !Array.isArray(data.issues)
  ) {
    throw new Error("타임라인 데이터 형식이 올바르지 않습니다.");
  }

  for (const issue of data.issues) {
    const hasRequiredText =
      typeof issue?.month === "string" &&
      typeof issue?.title_ko === "string" &&
      typeof issue?.title_en === "string" &&
      typeof issue?.summary_ko === "string" &&
      typeof issue?.x_buzz_ko === "string" &&
      typeof issue?.category === "string";

    if (
      !hasRequiredText ||
      !Number.isInteger(issue.rank) ||
      !Array.isArray(issue.sources)
    ) {
      throw new Error("이슈 데이터 형식이 올바르지 않습니다.");
    }
  }
}

function createElement(tagName, options = {}) {
  const element = document.createElement(tagName);

  if (options.className) {
    element.className = options.className;
  }
  if (options.text !== undefined) {
    element.textContent = String(options.text);
  }
  if (options.attributes) {
    for (const [name, value] of Object.entries(options.attributes)) {
      element.setAttribute(name, String(value));
    }
  }

  return element;
}

function createSvgElement(tagName, attributes = {}) {
  const element = document.createElementNS(SVG_NAMESPACE, tagName);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
}

function positionCircularElement(element, point) {
  const size = CIRCULAR_GEOMETRY.size;
  element.style.left = `${(point.x / size) * 100}%`;
  element.style.top = `${(point.y / size) * 100}%`;
}

function getCircularIssueKey(issue) {
  return `${issue.month}-${issue.rank}`;
}

function createSourceFooter(sources) {
  const safeSources = sources.map(getSafeSource).filter(Boolean);
  if (safeSources.length === 0) {
    return null;
  }

  const footer = createElement("footer", { className: "card-sources" });
  const sourceList = createElement("ul", { className: "source-list" });

  for (const source of safeSources) {
    const sourceItem = createElement("li");
    const sourceLink = createElement("a", {
      className: "source-link",
      text: source.domain,
      attributes: {
        href: source.href,
        target: "_blank",
        rel: "noopener",
      },
    });
    sourceLink.append(
      createElement("span", {
        className: "sr-only",
        text: " (새 창에서 열림)",
      }),
    );
    sourceItem.append(sourceLink);
    sourceList.append(sourceItem);
  }

  footer.append(
    createElement("span", { className: "sources-label", text: "SOURCES" }),
    sourceList,
  );
  return footer;
}

function setIssueExpanded(column, expanded) {
  column.classList.toggle("is-expanded", expanded);
  const issueTitle = column.querySelector(".issue-title").textContent;
  column.querySelector(".issue-summary-excerpt").hidden = expanded;
  column.querySelector(".detail-copy").hidden = !expanded;

  for (const toggle of column.querySelectorAll("[data-issue-toggle]")) {
    toggle.setAttribute("aria-expanded", String(expanded));
    toggle.setAttribute(
      "aria-label",
      `${issueTitle} 상세 ${expanded ? "접기" : "펼치기"}`,
    );
  }

  column.querySelector(".card-read-label").textContent = expanded
    ? "CLOSE RECORD −"
    : "OPEN RECORD +";
  column.querySelector(".detail-toggle-label").textContent = expanded
    ? "CLOSE FULL TEXT −"
    : "READ FULL TEXT +";
}

function createIssueColumn(issue) {
  const titleId = `issue-${issue.month}-${issue.rank}`;
  const detailId = `detail-${issue.month}-${issue.rank}`;
  const detailCopyId = `${detailId}-copy`;
  const item = createElement("li", { className: "issue-column" });
  item.dataset.category = issue.category;
  item.dataset.rank = String(issue.rank);

  const article = createElement("article", {
    attributes: { "aria-labelledby": titleId },
  });
  const upper = createElement("div", { className: "issue-upper" });
  const card = createElement("div", { className: "issue-card" });
  card.dataset.rank = String(issue.rank);

  const cardToggle = createElement("button", {
    className: "card-toggle",
    attributes: {
      type: "button",
      "aria-controls": detailCopyId,
      "aria-expanded": "false",
      "aria-label": `${issue.title_ko} 상세 펼치기`,
      "data-issue-toggle": "",
    },
  });

  const rankLine = createElement("div", { className: "rank-line" });
  rankLine.append(
    createElement("span", { className: "rank-label", text: "RANK" }),
    createElement("strong", {
      className: "rank-number",
      text: String(issue.rank).padStart(2, "0"),
      attributes: { "aria-label": `${issue.rank}위` },
    }),
  );

  const category = createElement("span", {
    className: "category-badge",
    text: issue.category,
  });
  const title = createElement("h3", {
    className: "issue-title",
    text: issue.title_ko,
    attributes: { id: titleId },
  });
  const issueDate = createElement("time", {
    className: "issue-date",
    text: formatIssueDate(issue.date, issue.month),
    attributes: { datetime: issue.date || issue.month },
  });
  const readLabel = createElement("span", {
    className: "card-read-label",
    text: "OPEN RECORD +",
    attributes: { "aria-hidden": "true" },
  });

  card.append(cardToggle, rankLine, category, title, issueDate, readLabel);
  upper.append(
    card,
    createElement("span", {
      className: "issue-stem",
      attributes: { "aria-hidden": "true" },
    }),
    createElement("span", {
      className: "axis-dot",
      attributes: { "aria-hidden": "true" },
    }),
  );

  const detail = createElement("div", {
    className: "issue-detail",
    attributes: { id: detailId },
  });
  const detailToggle = createElement("button", {
    className: "detail-toggle",
    attributes: {
      type: "button",
      "aria-controls": detailCopyId,
      "aria-expanded": "false",
      "aria-label": `${issue.title_ko} 상세 펼치기`,
      "data-issue-toggle": "",
    },
  });
  detailToggle.append(
    createElement("span", {
      className: "detail-title",
      text: issue.title_en || issue.title_ko,
      attributes: { lang: issue.title_en ? "en" : "ko" },
    }),
    createElement("span", {
      className: "detail-toggle-label",
      text: "READ FULL TEXT +",
      attributes: { "aria-hidden": "true" },
    }),
  );

  const summaryExcerpt = createElement("p", {
    className: "issue-summary-excerpt",
    text: issue.summary_ko,
  });
  const detailCopy = createElement("div", {
    className: "detail-copy",
    attributes: { id: detailCopyId, hidden: "" },
  });
  detailCopy.append(
    createElement("p", {
      className: "issue-summary",
      text: issue.summary_ko,
    }),
  );

  const buzz = createElement("blockquote", { className: "buzz-quote" });
  buzz.append(
    createElement("span", { className: "buzz-label", text: "𝕏 REACTION" }),
    createElement("p", { text: issue.x_buzz_ko }),
  );
  detailCopy.append(buzz);

  const sourceFooter = createSourceFooter(issue.sources);
  if (sourceFooter) {
    detailCopy.append(sourceFooter);
  }

  detail.append(detailToggle, summaryExcerpt, detailCopy);
  article.append(upper, detail);
  item.append(article);

  for (const toggle of item.querySelectorAll("[data-issue-toggle]")) {
    toggle.addEventListener("click", () => {
      setIssueExpanded(item, !item.classList.contains("is-expanded"));
    });
  }

  return item;
}

function createMonthSection(group) {
  const headingId = `month-title-${group.month}`;
  const section = createElement("section", {
    className: "month-section",
    attributes: {
      id: `month-${group.month}`,
      "aria-labelledby": headingId,
    },
  });
  section.dataset.month = group.month;

  const yearBoundary = createElement("span", {
    className: "year-boundary",
    attributes: { "aria-hidden": "true" },
  });
  yearBoundary.append(
    createElement("span", {
      className: "year-boundary-label",
      text: `→ ${group.month.slice(0, 4)}`,
    }),
  );

  const heading = createElement("header", { className: "month-heading" });
  heading.append(
    createElement("h2", {
      text: formatIssueDate(null, group.month),
      attributes: { id: headingId },
    }),
    createElement("p", {
      className: "month-issue-count",
      text: `${group.issues.length} RECORDS`,
    }),
  );

  const issueList = createElement("ol", { className: "month-grid" });
  for (const issue of group.issues) {
    issueList.append(createIssueColumn(issue));
  }

  section.append(
    yearBoundary,
    createElement("span", {
      className: "decorative-orbit",
      attributes: { "aria-hidden": "true" },
    }),
    heading,
    issueList,
  );
  return section;
}

function createPresentMarker(month) {
  const marker = createElement("div", {
    className: "present-marker",
    attributes: { "aria-hidden": "true" },
  });
  marker.append(
    createElement("span", {
      className: "present-label",
      text: `LATEST / ${formatIssueDate(null, month)}`,
    }),
  );
  return marker;
}

function getReadableLabelRotation(angle) {
  let rotation = ((angle + 90 + 180) % 360) - 180;
  if (rotation > 90) {
    rotation -= 180;
  } else if (rotation < -90) {
    rotation += 180;
  }
  return rotation;
}

function createCircularGraphic(groups, monthAngles) {
  const { center, ringRadius, size, startAngle, sweepAngle } = CIRCULAR_GEOMETRY;
  const svg = createSvgElement("svg", {
    class: "circular-graphic",
    viewBox: `0 0 ${size} ${size}`,
    "aria-hidden": "true",
    focusable: "false",
  });

  const definitions = createSvgElement("defs");
  const arrowMarker = createSvgElement("marker", {
    id: "circular-arrowhead",
    viewBox: "0 0 10 10",
    refX: "8",
    refY: "5",
    markerWidth: "7",
    markerHeight: "7",
    orient: "auto-start-reverse",
  });
  arrowMarker.append(
    createSvgElement("path", {
      d: "M 0 0 L 10 5 L 0 10 z",
      class: "circular-arrowhead",
    }),
  );
  definitions.append(arrowMarker);

  const innerGuide = createSvgElement("circle", {
    class: "circular-ring-guide circular-ring-guide-inner",
    cx: center,
    cy: center,
    r: ringRadius - 34,
  });
  const outerGuide = createSvgElement("circle", {
    class: "circular-ring-guide circular-ring-guide-outer",
    cx: center,
    cy: center,
    r: ringRadius + 60,
  });
  const ring = createSvgElement("path", {
    class: "circular-ring",
    d: describeArc(
      center,
      ringRadius,
      startAngle,
      startAngle + sweepAngle,
    ),
  });

  svg.append(definitions, innerGuide, outerGuide, ring);

  for (const progress of [0.34, 0.67, 1]) {
    const endAngle = startAngle + sweepAngle * progress;
    svg.append(
      createSvgElement("path", {
        class: "circular-direction-segment",
        d: describeArc(center, ringRadius, endAngle - 4, endAngle),
        "marker-end": "url(#circular-arrowhead)",
      }),
    );
  }

  groups.forEach((group, index) => {
    const angle = monthAngles[index];
    const tickStart = getPolarPoint(angle, ringRadius - 13);
    const tickEnd = getPolarPoint(angle, ringRadius + 13);
    svg.append(
      createSvgElement("line", {
        class: "circular-month-tick",
        x1: tickStart.x,
        y1: tickStart.y,
        x2: tickEnd.x,
        y2: tickEnd.y,
      }),
    );

    const rankOne = group.issues.find((issue) => issue.rank === 1);
    if (!rankOne) {
      return;
    }

    const leaderStart = getPolarPoint(angle, ringRadius + 15);
    const leaderEnd = getPolarPoint(angle, CIRCULAR_GEOMETRY.cardRadius);
    svg.append(
      createSvgElement("line", {
        class: "circular-leader",
        x1: leaderStart.x,
        y1: leaderStart.y,
        x2: leaderEnd.x,
        y2: leaderEnd.y,
        "data-category": rankOne.category,
        "data-circular-filterable": "",
        "data-issue-key": getCircularIssueKey(rankOne),
      }),
    );
  });

  return svg;
}

function createCircularMonthLabel(month, angle) {
  const label = createElement("span", {
    className: "circular-month-label",
    text: formatIssueDate(null, month),
    attributes: { "aria-hidden": "true" },
  });
  label.style.setProperty(
    "--label-rotation",
    `${getReadableLabelRotation(angle)}deg`,
  );
  positionCircularElement(
    label,
    getPolarPoint(angle, CIRCULAR_GEOMETRY.labelRadius),
  );
  return label;
}

function createCircularIssueButton(issue, angle) {
  const issueKey = getCircularIssueKey(issue);
  const button = createElement("button", {
    className: `circular-issue-dot${issue.rank === 1 ? " is-rank-one" : ""}`,
    attributes: {
      type: "button",
      "aria-label": `${formatIssueDate(null, issue.month)} ${issue.rank}위 ${issue.title_ko}`,
      "aria-controls": "circular-center",
      "aria-pressed": "false",
      "data-category": issue.category,
      "data-circular-filterable": "",
      "data-issue-key": issueKey,
      "data-rank": issue.rank,
    },
  });
  positionCircularElement(
    button,
    getPolarPoint(angle, CIRCULAR_GEOMETRY.ringRadius),
  );
  button.addEventListener("click", () => selectCircularIssue(issueKey));
  return button;
}

function createCircularMiniCard(issue, angle) {
  const issueKey = getCircularIssueKey(issue);
  const card = createElement("button", {
    className: "circular-mini-card",
    attributes: {
      type: "button",
      "aria-label": `${formatIssueDate(null, issue.month)} ${issue.rank}위 ${issue.title_ko}`,
      "aria-controls": "circular-center",
      "aria-pressed": "false",
      "data-category": issue.category,
      "data-circular-filterable": "",
      "data-issue-key": issueKey,
    },
  });
  card.append(
    createElement("span", {
      className: "circular-card-kicker",
      text: `${formatIssueDate(null, issue.month)} / RANK 01`,
    }),
    createElement("strong", {
      className: "circular-card-title",
      text: issue.title_ko,
    }),
    createElement("span", {
      className: "circular-card-summary",
      text: issue.summary_ko,
    }),
    createElement("span", {
      className: "circular-card-action",
      text: "OPEN RECORD +",
      attributes: { "aria-hidden": "true" },
    }),
  );
  positionCircularElement(
    card,
    getPolarPoint(angle, CIRCULAR_GEOMETRY.cardRadius),
  );
  card.addEventListener("click", () => selectCircularIssue(issueKey));
  return card;
}

function renderCircularCenter(center, issue = null) {
  if (!issue) {
    const issueCount = state.groups.reduce(
      (total, group) => total + group.issues.length,
      0,
    );
    center.replaceChildren(
      createElement("span", {
        className: "circular-center-index",
        text: `RADIAL ARCHIVE / ${issueCount} RECORDS`,
      }),
      createElement("h2", {
        className: "circular-center-title",
        text: "AI 이슈 원형 연대기",
      }),
      createElement("p", {
        className: "circular-center-intro",
        text: "12시의 과거에서 출발해 붉은 원호를 시계 방향으로 따라가면 최신 기록에 닿습니다.",
      }),
      createElement("p", {
        className: "circular-center-guide",
        text: "링 위의 점 또는 바깥 카드를 선택해 이슈 상세를 확인하세요.",
      }),
      createElement("span", {
        className: "circular-center-accent",
        attributes: { "aria-hidden": "true" },
      }),
    );
    center.scrollTop = 0;
    return;
  }

  const heading = createElement("h2", {
    className: "circular-detail-title",
    text: issue.title_ko,
  });
  const metadata = createElement("div", { className: "circular-detail-meta" });
  metadata.append(
    createElement("time", {
      text: formatIssueDate(issue.date, issue.month),
      attributes: { datetime: issue.date || issue.month },
    }),
    createElement("span", { text: issue.category }),
  );

  const buzz = createElement("blockquote", { className: "circular-detail-buzz" });
  buzz.append(
    createElement("span", { className: "buzz-label", text: "𝕏 REACTION" }),
    createElement("p", { text: issue.x_buzz_ko }),
  );

  const content = [
    createElement("span", {
      className: "circular-center-index",
      text: `${formatIssueDate(null, issue.month)} / RANK ${String(issue.rank).padStart(2, "0")}`,
    }),
    heading,
  ];
  if (issue.title_en) {
    content.push(
      createElement("p", {
        className: "circular-detail-title-en",
        text: issue.title_en,
        attributes: { lang: "en" },
      }),
    );
  }
  content.push(
    metadata,
    createElement("p", {
      className: "circular-detail-summary",
      text: issue.summary_ko,
    }),
    buzz,
  );

  const sourceFooter = createSourceFooter(issue.sources);
  if (sourceFooter) {
    content.push(sourceFooter);
  }
  center.replaceChildren(...content);
  center.scrollTop = 0;
}

function selectCircularIssue(issueKey) {
  const issue = state.circularIssueByKey.get(issueKey);
  const stage = document.querySelector("#circular-timeline");
  if (!issue || stage.classList.contains("is-empty")) {
    return;
  }

  state.selectedCircularIssueKey = issueKey;
  for (const element of document.querySelectorAll(
    "#circular-timeline [data-issue-key]",
  )) {
    const isSelected = element.dataset.issueKey === issueKey;
    element.classList.toggle("is-selected", isSelected);
    if (element.matches("button")) {
      element.setAttribute("aria-pressed", String(isSelected));
    }
  }

  const center = document.querySelector("#circular-center");
  renderCircularCenter(center, issue);
  document.querySelector("#circular-status").textContent =
    `${formatIssueDate(null, issue.month)} ${issue.rank}위 ${issue.title_ko} 상세가 중앙에 표시되었습니다.`;
}

function resetCircularSelection() {
  state.selectedCircularIssueKey = null;
  for (const element of document.querySelectorAll(
    "#circular-timeline [data-issue-key]",
  )) {
    element.classList.remove("is-selected");
    if (element.matches("button")) {
      element.setAttribute("aria-pressed", "false");
    }
  }

  const center = document.querySelector("#circular-center");
  if (center) {
    renderCircularCenter(center);
  }
  document.querySelector("#circular-status").textContent =
    "카테고리 필터 변경으로 선택이 해제되었습니다.";
}

function renderCircularTimeline(container, groups) {
  const monthAngles = calculateMonthAngles(groups.length);
  const fragment = document.createDocumentFragment();
  state.circularIssueByKey.clear();
  state.circularPositioned = false;
  state.selectedCircularIssueKey = null;

  fragment.append(createCircularGraphic(groups, monthAngles));
  fragment.append(
    createElement("span", {
      className: "circular-poster-block circular-poster-block-one",
      attributes: { "aria-hidden": "true" },
    }),
    createElement("span", {
      className: "circular-poster-block circular-poster-block-two",
      attributes: { "aria-hidden": "true" },
    }),
  );

  groups.forEach((group, groupIndex) => {
    const monthAngle = monthAngles[groupIndex];
    const issues = [...group.issues].sort(
      (first, second) => first.rank - second.rank,
    );
    const issueAngles = calculateIssueAngles(
      monthAngle,
      issues.length,
      CIRCULAR_GEOMETRY.issueSpread,
    );

    fragment.append(createCircularMonthLabel(group.month, monthAngle));
    issues.forEach((issue, issueIndex) => {
      state.circularIssueByKey.set(getCircularIssueKey(issue), issue);
      fragment.append(createCircularIssueButton(issue, issueAngles[issueIndex]));
    });

    const rankOne = issues.find((issue) => issue.rank === 1);
    if (rankOne) {
      fragment.append(createCircularMiniCard(rankOne, monthAngle));
    }
  });

  const center = createElement("section", {
    className: "circular-center",
    attributes: {
      id: "circular-center",
      "aria-label": "원형 타임라인 안내 및 선택 이슈 상세",
    },
  });
  renderCircularCenter(center);

  const emptyState = createElement("div", {
    className: "empty-state circular-empty-state",
    attributes: { id: "circular-empty-state", hidden: "" },
  });
  emptyState.append(
    createElement("strong", { text: "표시할 기록이 없습니다." }),
    createElement("p", { text: "다른 카테고리를 선택해 주세요." }),
  );

  fragment.append(center, emptyState);
  container.replaceChildren(fragment);
  container.setAttribute("aria-busy", "false");
  if (state.activeView === "circular") {
    window.requestAnimationFrame(centerCircularViewport);
  }
}

function renderFilters(container) {
  const fragment = document.createDocumentFragment();

  for (const category of [ALL_CATEGORY, ...CATEGORIES]) {
    const button = createElement("button", {
      className: "filter-chip",
      text: category,
      attributes: {
        type: "button",
        "aria-pressed": category === ALL_CATEGORY ? "true" : "false",
      },
    });
    button.dataset.category = category;
    button.addEventListener("click", () => applyCategoryFilter(category));
    fragment.append(button);
  }

  container.replaceChildren(fragment);
  container.setAttribute("aria-busy", "false");
}

function renderTimeline(container, groups) {
  const fragment = document.createDocumentFragment();

  for (const group of groups) {
    fragment.append(createMonthSection(group));
  }

  fragment.append(createPresentMarker(groups.at(-1)?.month || ""));

  const emptyState = createElement("div", {
    className: "empty-state",
    attributes: { id: "empty-state", hidden: "" },
  });
  emptyState.append(
    createElement("strong", { text: "표시할 기록이 없습니다." }),
    createElement("p", { text: "다른 카테고리를 선택해 주세요." }),
  );
  fragment.append(emptyState);

  container.replaceChildren(fragment);
  container.setAttribute("aria-busy", "false");
}

function renderMonthNavigation(container, groups) {
  const fragment = document.createDocumentFragment();

  groups.forEach((group, index) => {
    const item = createElement("li");
    item.dataset.month = group.month;
    const link = createElement("a", {
      text: formatIssueDate(null, group.month),
      attributes: { href: `#month-${group.month}` },
    });
    link.dataset.month = group.month;
    if (index === 0) {
      link.setAttribute("aria-current", "location");
    }
    link.addEventListener("click", (event) => {
      event.preventDefault();
      scrollToMonth(group.month);
    });
    item.append(link);
    fragment.append(item);
  });

  container.replaceChildren(fragment);
}

function setActiveMonth(month) {
  for (const link of document.querySelectorAll("#month-nav-list a[data-month]")) {
    if (link.dataset.month === month) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}

function getScrollBehavior() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

function scrollToMonth(month) {
  const scroller = document.querySelector("#main-content");
  const section = document.querySelector(`#month-${month}:not([hidden])`);
  if (!scroller || !section) {
    return;
  }

  scroller.scrollTo({
    left: Math.max(0, section.offsetLeft - 28),
    behavior: getScrollBehavior(),
  });
  setActiveMonth(month);
}

function updateActiveMonthFromScroll() {
  state.scrollFrame = null;
  const scroller = document.querySelector("#main-content");
  const sections = [...document.querySelectorAll(".month-section:not([hidden])")];
  if (!scroller || sections.length === 0) {
    return;
  }

  const scrollerRect = scroller.getBoundingClientRect();
  const readingLine = scrollerRect.left + Math.min(scrollerRect.width * 0.28, 210);
  let activeSection = sections[0];
  let closestDistance = Number.POSITIVE_INFINITY;

  for (const section of sections) {
    const rect = section.getBoundingClientRect();
    if (rect.left <= readingLine && rect.right >= readingLine) {
      activeSection = section;
      break;
    }

    const distance = Math.min(
      Math.abs(rect.left - readingLine),
      Math.abs(rect.right - readingLine),
    );
    if (distance < closestDistance) {
      closestDistance = distance;
      activeSection = section;
    }
  }

  setActiveMonth(activeSection.dataset.month);
}

function requestActiveMonthUpdate() {
  if (state.scrollFrame !== null) {
    return;
  }
  state.scrollFrame = window.requestAnimationFrame(updateActiveMonthFromScroll);
}

function centerCircularViewport() {
  const viewport = document.querySelector("#circular-view");
  if (!viewport || viewport.hidden) {
    return;
  }

  viewport.scrollLeft = Math.max(
    0,
    (viewport.scrollWidth - viewport.clientWidth) / 2,
  );
  viewport.scrollTop = Math.max(
    0,
    (viewport.scrollHeight - viewport.clientHeight) / 2,
  );
  state.circularPositioned = true;
}

function setTimelineView(view) {
  if (view !== "horizontal" && view !== "circular") {
    return;
  }

  state.activeView = view;
  const isCircular = view === "circular";
  const horizontalView = document.querySelector("#main-content");
  const circularView = document.querySelector("#circular-view");
  const monthNavigation = document.querySelector(".month-nav");
  horizontalView.hidden = isCircular;
  circularView.hidden = !isCircular;
  monthNavigation.hidden = isCircular;
  document.querySelector(".site-header").dataset.timelineView = view;
  document.querySelector(".skip-link").setAttribute(
    "href",
    isCircular ? "#circular-view" : "#main-content",
  );

  for (const button of document.querySelectorAll("[data-timeline-view]")) {
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.timelineView === view),
    );
  }

  if (isCircular && !state.circularPositioned) {
    window.requestAnimationFrame(centerCircularViewport);
  } else if (!isCircular) {
    requestActiveMonthUpdate();
  }
}

function setupViewToggle() {
  if (state.viewToggleReady) {
    return;
  }

  for (const button of document.querySelectorAll("[data-timeline-view]")) {
    button.addEventListener("click", () => {
      setTimelineView(button.dataset.timelineView);
    });
  }
  window.addEventListener(
    "resize",
    () => {
      state.circularPositioned = false;
      if (state.activeView === "circular") {
        window.requestAnimationFrame(centerCircularViewport);
      }
    },
    { passive: true },
  );
  state.viewToggleReady = true;
  setTimelineView(state.activeView);
}

function setupHorizontalNavigation() {
  if (state.navigationReady) {
    return;
  }

  const scroller = document.querySelector("#main-content");
  if (!scroller) {
    return;
  }

  scroller.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        return;
      }

      const delta = normalizeWheelDelta(
        event.deltaY,
        event.deltaMode,
        scroller.clientWidth,
      );
      const nestedDetail = event.target?.closest?.(
        ".issue-column.is-expanded .issue-detail",
      );
      if (canScrollVertically(nestedDetail, delta)) {
        return;
      }

      const maxScrollLeft = scroller.scrollWidth - scroller.clientWidth;
      const canMove =
        (delta < 0 && scroller.scrollLeft > 0) ||
        (delta > 0 && scroller.scrollLeft < maxScrollLeft);
      if (!canMove) {
        return;
      }

      event.preventDefault();
      scroller.scrollLeft += delta;
    },
    { passive: false },
  );

  scroller.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }

    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    scroller.scrollBy({
      left: direction * Math.max(240, scroller.clientWidth * 0.7),
      behavior: getScrollBehavior(),
    });
  });

  scroller.addEventListener("scroll", requestActiveMonthUpdate, { passive: true });
  window.addEventListener("resize", requestActiveMonthUpdate, { passive: true });
  state.navigationReady = true;
}

function syncYearBoundaries(visibleMonths) {
  const boundaryMonths = new Set(getYearBoundaryMonths(visibleMonths));

  for (const section of document.querySelectorAll(".month-section")) {
    const isBoundary = boundaryMonths.has(section.dataset.month);
    section.classList.toggle("is-year-boundary", isBoundary);
    if (isBoundary) {
      section.querySelector(".year-boundary-label").textContent =
        `→ ${section.dataset.month.slice(0, 4)}`;
    }
  }
}

function applyCircularCategoryFilter(category, visibleIssueCount) {
  const stage = document.querySelector("#circular-timeline");
  if (!stage) {
    return;
  }

  for (const element of stage.querySelectorAll("[data-circular-filterable]")) {
    const isDimmed = isIssueDimmed(element.dataset.category, category);
    element.classList.toggle("is-dimmed", isDimmed);
  }

  const selectedIssue = state.circularIssueByKey.get(
    state.selectedCircularIssueKey,
  );
  if (selectedIssue && isIssueDimmed(selectedIssue.category, category)) {
    resetCircularSelection();
  }

  const isEmpty = visibleIssueCount === 0;
  stage.classList.toggle("is-empty", isEmpty);
  const center = document.querySelector("#circular-center");
  const emptyState = document.querySelector("#circular-empty-state");
  if (center) {
    center.hidden = isEmpty;
  }
  if (emptyState) {
    emptyState.hidden = !isEmpty;
  }
}

function applyCategoryFilter(category) {
  state.activeCategory = category;
  const visibleGroups = filterGroupsByCategory(state.groups, category);
  const visibleCounts = new Map(
    visibleGroups.map((group) => [group.month, group.issues.length]),
  );
  const visibleMonths = visibleGroups.map((group) => group.month);

  for (const button of document.querySelectorAll(".filter-chip[data-category]")) {
    button.setAttribute(
      "aria-pressed",
      button.dataset.category === category ? "true" : "false",
    );
  }

  for (const section of document.querySelectorAll(".month-section")) {
    const visibleCount = visibleCounts.get(section.dataset.month) || 0;

    for (const item of section.querySelectorAll(".issue-column")) {
      const isVisible =
        category === ALL_CATEGORY || item.dataset.category === category;
      item.hidden = !isVisible;
      if (!isVisible && item.classList.contains("is-expanded")) {
        setIssueExpanded(item, false);
      }
    }

    section.querySelector(".month-issue-count").textContent =
      `${visibleCount} ${visibleCount === 1 ? "RECORD" : "RECORDS"}`;
    section.hidden = visibleCount === 0;
  }

  const visibleMonthSet = new Set(visibleMonths);
  for (const item of document.querySelectorAll("#month-nav-list li[data-month]")) {
    item.hidden = !visibleMonthSet.has(item.dataset.month);
  }

  const visibleIssueCount = visibleGroups.reduce(
    (total, group) => total + group.issues.length,
    0,
  );
  const timeline = document.querySelector("#timeline");
  const emptyState = document.querySelector("#empty-state");
  const presentMarker = document.querySelector(".present-marker");
  timeline.classList.toggle("is-empty", visibleIssueCount === 0);
  emptyState.hidden = visibleIssueCount !== 0;
  presentMarker.hidden = visibleIssueCount === 0;

  if (visibleIssueCount > 0) {
    presentMarker.querySelector(".present-label").textContent =
      `LATEST / ${formatIssueDate(null, visibleGroups.at(-1).month)}`;
  }

  document.querySelector("#result-count").textContent =
    category === ALL_CATEGORY
      ? `ALL / ${visibleIssueCount}`
      : `${category} / ${visibleIssueCount}`;

  applyCircularCategoryFilter(category, visibleIssueCount);

  syncYearBoundaries(visibleMonths);
  setActiveMonth(visibleMonths[0] || "");
  if (visibleMonths.length > 0) {
    scrollToMonth(visibleMonths[0]);
  }
  requestActiveMonthUpdate();
}

function renderPeriod(groups) {
  const firstMonth = groups[0]?.month || "";
  const lastMonth = groups.at(-1)?.month || "";
  document.querySelector("#period-start").textContent =
    `ARCHIVE START — ${formatIssueDate(null, firstMonth)}`;
  document.querySelector("#period-end").textContent =
    `LATEST — ${formatIssueDate(null, lastMonth)}`;
}

async function loadTimeline() {
  const status = document.querySelector("#timeline-status");
  const timeline = document.querySelector("#timeline");
  const circularTimeline = document.querySelector("#circular-timeline");
  const filters = document.querySelector("#category-filters");
  setupViewToggle();

  try {
    const response = await fetch(DATA_URL);
    if (!response.ok) {
      throw new Error(`데이터 요청 실패: ${response.status}`);
    }

    const data = await response.json();
    assertTimelineData(data);
    state.groups = groupIssuesByMonth(data.issues);

    const updatedDate = document.querySelector("#updated-date");
    updatedDate.textContent = formatIssueDate(data.updated, data.updated.slice(0, 7));
    updatedDate.setAttribute("datetime", data.updated);
    document.querySelector("#methodology-text").textContent = data.methodology_ko;
    renderPeriod(state.groups);

    renderFilters(filters);
    renderTimeline(timeline, state.groups);
    renderCircularTimeline(circularTimeline, state.groups);
    renderMonthNavigation(document.querySelector("#month-nav-list"), state.groups);
    setupHorizontalNavigation();
    applyCategoryFilter(ALL_CATEGORY);

    status.textContent = "타임라인을 불러왔습니다.";
    status.classList.add("is-hidden");
    const circularStatus = document.querySelector("#circular-status");
    circularStatus.textContent = "원형 타임라인을 불러왔습니다.";
    circularStatus.classList.add("is-hidden");
  } catch {
    status.classList.add("is-error");
    status.textContent =
      "데이터를 불러오지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.";
    document.querySelector("#updated-date").textContent = "확인할 수 없음";
    document.querySelector("#period-start").textContent = "ARCHIVE START — ERROR";
    document.querySelector("#period-end").textContent = "LATEST — ERROR";
    timeline.setAttribute("aria-busy", "false");
    circularTimeline.setAttribute("aria-busy", "false");
    const circularStatus = document.querySelector("#circular-status");
    circularStatus.classList.add("is-error");
    circularStatus.textContent =
      "데이터를 불러오지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.";
    filters.setAttribute("aria-busy", "false");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ALL_CATEGORY,
    CATEGORIES,
    calculateIssueAngles,
    calculateMonthAngles,
    canScrollVertically,
    filterGroupsByCategory,
    formatIssueDate,
    getSafeSource,
    getYearBoundaryMonths,
    groupIssuesByMonth,
    isIssueDimmed,
    normalizeWheelDelta,
  };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadTimeline, { once: true });
  } else {
    loadTimeline();
  }
}
