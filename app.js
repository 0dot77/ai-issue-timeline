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

const state = {
  activeCategory: ALL_CATEGORY,
  groups: [],
  scrollFrame: null,
  navigationReady: false,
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
  const filters = document.querySelector("#category-filters");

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
    renderMonthNavigation(document.querySelector("#month-nav-list"), state.groups);
    setupHorizontalNavigation();
    applyCategoryFilter(ALL_CATEGORY);

    status.textContent = "타임라인을 불러왔습니다.";
    status.classList.add("is-hidden");
  } catch {
    status.classList.add("is-error");
    status.textContent =
      "데이터를 불러오지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.";
    document.querySelector("#updated-date").textContent = "확인할 수 없음";
    document.querySelector("#period-start").textContent = "ARCHIVE START — ERROR";
    document.querySelector("#period-end").textContent = "LATEST — ERROR";
    timeline.setAttribute("aria-busy", "false");
    filters.setAttribute("aria-busy", "false");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ALL_CATEGORY,
    CATEGORIES,
    canScrollVertically,
    filterGroupsByCategory,
    formatIssueDate,
    getSafeSource,
    getYearBoundaryMonths,
    groupIssuesByMonth,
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
