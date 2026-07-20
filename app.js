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
  monthObserver: null,
  revealObserver: null,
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
      second.month.localeCompare(first.month) || first.rank - second.rank,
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

function createIssueCard(issue) {
  const item = createElement("li", { className: "issue-item" });
  item.dataset.category = issue.category;

  const titleId = `issue-${issue.month}-${issue.rank}`;
  const article = createElement("article", {
    className: "issue-card",
    attributes: { "aria-labelledby": titleId },
  });
  article.dataset.category = issue.category;
  article.dataset.rank = String(issue.rank);

  const rankColumn = createElement("div", { className: "rank-column" });
  rankColumn.append(
    createElement("span", { className: "rank-label", text: "순위" }),
    createElement("strong", {
      className: "rank-number",
      text: issue.rank,
      attributes: { "aria-label": `${issue.rank}위` },
    }),
  );

  const cardContent = createElement("div", { className: "card-content" });
  const cardMeta = createElement("div", { className: "card-meta" });
  const issueDate = createElement("time", {
    className: "issue-date",
    text: formatIssueDate(issue.date, issue.month),
    attributes: { datetime: issue.date || issue.month },
  });
  const categoryBadge = createElement("span", {
    className: "category-badge",
    text: issue.category,
  });
  categoryBadge.dataset.category = issue.category;
  cardMeta.append(issueDate, categoryBadge);

  const title = createElement("h3", {
    className: "issue-title",
    text: issue.title_ko,
    attributes: { id: titleId },
  });
  const englishTitle = createElement("p", {
    className: "issue-title-en",
    text: issue.title_en,
    attributes: { lang: "en" },
  });
  const summary = createElement("p", {
    className: "issue-summary",
    text: issue.summary_ko,
  });

  const buzzQuote = createElement("blockquote", { className: "buzz-quote" });
  buzzQuote.append(
    createElement("span", { className: "buzz-label", text: "𝕏 반응" }),
    createElement("p", { text: issue.x_buzz_ko }),
  );

  cardContent.append(cardMeta, title, englishTitle, summary, buzzQuote);

  const safeSources = issue.sources.map(getSafeSource).filter(Boolean);
  if (safeSources.length > 0) {
    const sources = createElement("footer", { className: "card-sources" });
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

    sources.append(
      createElement("span", { className: "sources-label", text: "출처" }),
      sourceList,
    );
    cardContent.append(sources);
  }

  article.append(rankColumn, cardContent);
  item.append(article);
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

  const node = createElement("span", {
    className: "month-node",
    attributes: { "aria-hidden": "true" },
  });
  const heading = createElement("header", { className: "month-heading" });
  heading.append(
    createElement("h2", {
      text: formatIssueDate(null, group.month),
      attributes: { id: headingId },
    }),
    createElement("p", {
      className: "month-issue-count",
      text: `${group.issues.length}개 이슈`,
    }),
  );

  const issueList = createElement("ol", { className: "issue-list" });
  for (const issue of group.issues) {
    issueList.append(createIssueCard(issue));
  }

  section.append(node, heading, issueList);
  return section;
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

  const emptyState = createElement("div", {
    className: "empty-state",
    attributes: { id: "empty-state", hidden: "" },
  });
  emptyState.append(
    createElement("strong", { text: "표시할 이슈가 없습니다." }),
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
    item.append(link);
    fragment.append(item);
  });

  container.replaceChildren(fragment);
}

function setActiveMonth(month) {
  const links = document.querySelectorAll("#month-nav-list a[data-month]");

  for (const link of links) {
    if (link.dataset.month === month) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
}

function setupMonthObserver() {
  state.monthObserver?.disconnect();

  const sections = [...document.querySelectorAll(".month-section:not([hidden])")];
  if (sections.length === 0 || !("IntersectionObserver" in window)) {
    return;
  }

  const visibleSections = new Map();
  state.monthObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          visibleSections.set(entry.target, entry);
        } else {
          visibleSections.delete(entry.target);
        }
      }

      const current = [...visibleSections.values()].sort(
        (first, second) =>
          second.intersectionRatio - first.intersectionRatio ||
          Math.abs(first.boundingClientRect.top) -
            Math.abs(second.boundingClientRect.top),
      )[0];

      if (current) {
        setActiveMonth(current.target.dataset.month);
      }
    },
    {
      rootMargin: "-16% 0px -58% 0px",
      threshold: [0, 0.15, 0.35, 0.6],
    },
  );

  for (const section of sections) {
    state.monthObserver.observe(section);
  }
}

function setupRevealObserver() {
  const cards = [...document.querySelectorAll(".issue-card")];
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  for (const card of cards) {
    card.classList.add("reveal-pending");
  }

  if (reduceMotion || !("IntersectionObserver" in window)) {
    for (const card of cards) {
      card.classList.add("is-visible");
    }
    return;
  }

  state.revealObserver = new IntersectionObserver(
    (entries, observer) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: "0px 0px -6%", threshold: 0.08 },
  );

  for (const card of cards) {
    state.revealObserver.observe(card);
  }
}

function applyCategoryFilter(category) {
  state.activeCategory = category;
  const filterButtons = document.querySelectorAll(".filter-chip[data-category]");
  const sections = document.querySelectorAll(".month-section");
  const visibleMonths = [];
  let visibleIssueCount = 0;

  for (const button of filterButtons) {
    button.setAttribute(
      "aria-pressed",
      button.dataset.category === category ? "true" : "false",
    );
  }

  for (const section of sections) {
    let visibleInMonth = 0;
    const items = section.querySelectorAll(".issue-item");

    for (const item of items) {
      const isVisible =
        category === ALL_CATEGORY || item.dataset.category === category;
      item.hidden = !isVisible;
      if (isVisible) {
        visibleInMonth += 1;
        visibleIssueCount += 1;
      }
    }

    section.querySelector(".month-issue-count").textContent =
      `${visibleInMonth}개 이슈`;
    section.hidden = visibleInMonth === 0;
    if (visibleInMonth > 0) {
      visibleMonths.push(section.dataset.month);
    }
  }

  const visibleMonthSet = new Set(visibleMonths);
  for (const item of document.querySelectorAll("#month-nav-list li[data-month]")) {
    item.hidden = !visibleMonthSet.has(item.dataset.month);
  }

  const timeline = document.querySelector("#timeline");
  const emptyState = document.querySelector("#empty-state");
  timeline.classList.toggle("is-empty", visibleIssueCount === 0);
  emptyState.hidden = visibleIssueCount !== 0;

  const resultCount = document.querySelector("#result-count");
  resultCount.textContent =
    category === ALL_CATEGORY
      ? `전체 ${visibleIssueCount}개 이슈`
      : `${category} · ${visibleIssueCount}개 이슈`;

  setActiveMonth(visibleMonths[0] || "");
  setupMonthObserver();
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
    const groups = groupIssuesByMonth(data.issues);

    const updatedDate = document.querySelector("#updated-date");
    updatedDate.textContent = formatIssueDate(data.updated, data.updated.slice(0, 7));
    updatedDate.setAttribute("datetime", data.updated);
    document.querySelector("#methodology-text").textContent = data.methodology_ko;

    renderFilters(filters);
    renderTimeline(timeline, groups);
    renderMonthNavigation(document.querySelector("#month-nav-list"), groups);
    applyCategoryFilter(ALL_CATEGORY);
    setupRevealObserver();

    status.textContent = "타임라인을 불러왔습니다.";
    status.classList.add("is-hidden");
  } catch {
    status.classList.add("is-error");
    status.textContent =
      "데이터를 불러오지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.";
    document.querySelector("#updated-date").textContent = "확인할 수 없음";
    timeline.setAttribute("aria-busy", "false");
    filters.setAttribute("aria-busy", "false");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CATEGORIES,
    formatIssueDate,
    getSafeSource,
    groupIssuesByMonth,
  };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadTimeline, { once: true });
  } else {
    loadTimeline();
  }
}
