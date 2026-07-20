"use strict";

const DATA_URL = "data/daily/2026-07.json";
const CATEGORIES = Object.freeze([
  "모델 출시",
  "기업/산업",
  "논란/사건",
  "연구",
  "정책/규제",
  "오픈소스",
  "기타",
]);
const WEEKDAYS = Object.freeze([
  "SUN",
  "MON",
  "TUE",
  "WED",
  "THU",
  "FRI",
  "SAT",
]);
const WEEKDAY_NAMES = Object.freeze([
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]);
const OPERATION_ARROWS = Object.freeze(["↓", "↖", "→", "↘"]);

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function formatDailyDate(value) {
  if (!isValidDate(value)) {
    return "";
  }

  const weekday = WEEKDAYS[new Date(`${value}T00:00:00Z`).getUTCDay()];
  return `${value.replaceAll("-", ".")} / ${weekday}`;
}

function formatOperationDate(value) {
  if (!isValidDate(value)) {
    return "";
  }

  const weekday = WEEKDAY_NAMES[new Date(`${value}T00:00:00Z`).getUTCDay()];
  return `${value.slice(5).replace("-", ".")} ${weekday}`;
}

function formatOrdinal(value) {
  if (!Number.isInteger(value) || value < 1) {
    return "";
  }

  const lastTwoDigits = value % 100;
  if (lastTwoDigits >= 11 && lastTwoDigits <= 13) {
    return `${value}TH`;
  }

  const suffixes = { 1: "ST", 2: "ND", 3: "RD" };
  return `${value}${suffixes[value % 10] || "TH"}`;
}

function formatBriefingPeriod(days) {
  const dates = days
    .map((day) => day?.date)
    .filter(isValidDate)
    .sort();
  if (dates.length === 0) {
    return "";
  }

  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  return `${firstDate.slice(5).replace("-", ".")} → ${lastDate
    .slice(5)
    .replace("-", ".")} _${lastDate.slice(0, 4)}`;
}

function formatRecurringSince(value) {
  return isValidDate(value) ? `SINCE ${value.slice(5).replace("-", ".")}` : "";
}

function getSafeXLink(value) {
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
      label: `${url.hostname.replace(/^www\./, "")}${url.pathname}${url.search}`,
    };
  } catch {
    return null;
  }
}

function assertDailyData(data) {
  if (
    !data ||
    !isValidDate(data.updated) ||
    typeof data.methodology_ko !== "string" ||
    data.methodology_ko.length === 0 ||
    !Array.isArray(data.days) ||
    data.days.length === 0
  ) {
    throw new Error("일일 브리핑 데이터 형식이 올바르지 않습니다.");
  }

  for (const day of data.days) {
    if (!isValidDate(day?.date) || !Array.isArray(day.items) || day.items.length === 0) {
      throw new Error("일일 브리핑 날짜 데이터 형식이 올바르지 않습니다.");
    }

    const ranks = new Set();
    for (const item of day.items) {
      const hasRequiredText =
        typeof item?.title_ko === "string" &&
        item.title_ko.length > 0 &&
        typeof item.title_en === "string" &&
        typeof item.summary_ko === "string" &&
        item.summary_ko.length > 0 &&
        typeof item.x_buzz_ko === "string" &&
        item.x_buzz_ko.length > 0;
      const hasValidLinks =
        Array.isArray(item?.x_links) &&
        item.x_links.every((link) => getSafeXLink(link) !== null);
      const recurringOf = item?.recurring_of;
      const hasValidRecurrence =
        recurringOf === null ||
        (isValidDate(recurringOf) && recurringOf < day.date);

      if (
        !hasRequiredText ||
        !Number.isInteger(item.rank) ||
        item.rank < 1 ||
        item.rank > 5 ||
        ranks.has(item.rank) ||
        !CATEGORIES.includes(item.category) ||
        !hasValidLinks ||
        !hasValidRecurrence
      ) {
        throw new Error("일일 브리핑 이슈 데이터 형식이 올바르지 않습니다.");
      }

      ranks.add(item.rank);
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

function createXLinkList(links) {
  const safeLinks = links.map(getSafeXLink).filter(Boolean);
  if (safeLinks.length === 0) {
    return null;
  }

  const wrapper = createElement("div", { className: "daily-x-links" });
  const list = createElement("ul");
  for (const link of safeLinks) {
    const item = createElement("li");
    const anchor = createElement("a", {
      text: link.label,
      attributes: {
        href: link.href,
        target: "_blank",
        rel: "noopener",
      },
    });
    anchor.append(
      createElement("span", {
        className: "sr-only",
        text: " (새 창에서 열림)",
      }),
    );
    item.append(anchor);
    list.append(item);
  }

  wrapper.append(
    createElement("span", { className: "daily-detail-label", text: "X POSTS" }),
    list,
  );
  return wrapper;
}

function setIssueExpanded(article, expanded) {
  const button = article.querySelector("[data-daily-toggle]");
  const detail = article.querySelector(".daily-issue-detail");
  const title = article.querySelector(".daily-issue-title").textContent;

  article.classList.toggle("is-expanded", expanded);
  button.setAttribute("aria-expanded", String(expanded));
  button.setAttribute(
    "aria-label",
    `${title} 상세 ${expanded ? "접기" : "펼치기"}`,
  );
  detail.hidden = !expanded;
  button.querySelector(".daily-row-indicator").textContent = expanded ? "−" : "+";
}

function createDailyIssue(item, date) {
  const titleId = `daily-title-${date}-${item.rank}`;
  const detailId = `daily-detail-${date}-${item.rank}`;
  const rankLabel = String(item.rank).padStart(2, "0");
  const listItem = createElement("li", { className: "daily-issue" });
  const article = createElement("article", {
    attributes: { "aria-labelledby": titleId },
  });
  const toggle = createElement("button", {
    className: "daily-row-toggle",
    attributes: {
      type: "button",
      "aria-controls": detailId,
      "aria-expanded": "false",
      "aria-label": `${item.title_ko} 상세 펼치기`,
      "data-daily-toggle": "",
    },
  });

  const rank = createElement("span", {
    className: "daily-rank",
    text: `${date.slice(5).replace("-", ".")} / #${rankLabel}`,
    attributes: { "aria-hidden": "true" },
  });
  const body = createElement("span", { className: "daily-row-body" });
  const meta = createElement("span", { className: "daily-row-meta" });
  meta.append(
    createElement("span", {
      className: "daily-category-badge",
      text: item.category,
    }),
  );
  if (item.recurring_of) {
    meta.append(
      createElement("span", {
        className: "daily-recurring-badge",
        text: formatRecurringSince(item.recurring_of),
      }),
    );
  }

  body.append(
    meta,
    createElement("span", {
      className: "daily-issue-title",
      text: `/${rankLabel} ${item.title_ko}`,
      attributes: { id: titleId },
    }),
    createElement("span", {
      className: "daily-issue-summary",
      text: item.summary_ko,
    }),
  );
  toggle.append(
    createElement("span", {
      className: "daily-slash-marker",
      text: "»",
      attributes: { "aria-hidden": "true" },
    }),
    rank,
    createElement("span", { className: "sr-only", text: `${item.rank}위` }),
    body,
    createElement("span", {
      className: "daily-row-indicator",
      text: "+",
      attributes: { "aria-hidden": "true" },
    }),
  );

  const detail = createElement("div", {
    className: "daily-issue-detail",
    attributes: { id: detailId, hidden: "" },
  });
  if (item.title_en) {
    detail.append(
      createElement("p", {
        className: "daily-title-en",
        text: item.title_en,
        attributes: { lang: "en" },
      }),
    );
  }

  const quote = createElement("blockquote", { className: "daily-buzz-quote" });
  quote.append(
    createElement("span", {
      className: "daily-detail-label",
      text: "X BUZZ",
    }),
    createElement("p", { text: item.x_buzz_ko }),
  );
  detail.append(quote);

  const linkList = createXLinkList(item.x_links);
  if (linkList) {
    detail.append(linkList);
  }

  toggle.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") !== "true";
    setIssueExpanded(article, expanded);
    document.querySelector("#daily-status").textContent =
      `${item.title_ko} 상세를 ${expanded ? "열었습니다" : "닫았습니다"}.`;
  });

  article.append(toggle, detail);
  listItem.append(article);
  return listItem;
}

function createDaySection(day, index, totalDays) {
  const headingId = `daily-heading-${day.date}`;
  const section = createElement("section", {
    className: `daily-day-section daily-day-section--${
      index % 2 === 0 ? "left" : "right"
    }`,
    attributes: {
      id: `day-${day.date}`,
      "aria-labelledby": headingId,
    },
  });
  section.dataset.date = day.date;

  const heading = createElement("header", { className: "daily-day-heading" });
  const operationCopy = createElement("div", {
    className: "daily-operation-copy",
  });
  const title = createElement("h2", {
    className: "daily-operation-date",
    attributes: { id: headingId },
  });
  title.append(
    createElement("time", {
      text: formatOperationDate(day.date),
      attributes: { datetime: day.date },
    }),
  );
  const labels = createElement("div", { className: "daily-operation-labels" });
  labels.append(
    createElement("p", {
      className: "daily-briefing-chip",
      text: `${formatOrdinal(totalDays - index)} BRIEFING`,
    }),
    createElement("p", {
      className: "daily-record-count",
      text: `${String(day.items.length).padStart(2, "0")} SIGNALS`,
    }),
  );
  operationCopy.append(
    title,
    createElement("p", {
      className: "daily-operation-year",
      text: `${day.date.slice(0, 4)} ↓`,
    }),
    labels,
  );
  heading.append(
    operationCopy,
    createElement("span", {
      className: "daily-operation-arrow",
      text: OPERATION_ARROWS[index % OPERATION_ARROWS.length],
      attributes: { "aria-hidden": "true" },
    }),
  );

  const list = createElement("ol", { className: "daily-issue-list" });
  const sortedItems = [...day.items].sort((first, second) => first.rank - second.rank);
  for (const item of sortedItems) {
    list.append(createDailyIssue(item, day.date));
  }

  section.append(heading, list);
  return section;
}

function createPosterTitleBlock(days) {
  const headingId = "daily-poster-heading";
  const block = createElement("section", {
    className: "daily-poster-title",
    attributes: { "aria-labelledby": headingId },
  });
  const copy = createElement("div", { className: "daily-poster-title-copy" });
  copy.append(
    createElement("p", {
      className: "daily-poster-kicker",
      text: "TOP5/DAILY_",
    }),
    createElement("h2", {
      className: "daily-poster-heading",
      text: "AI 일일 브리핑",
      attributes: { id: headingId },
    }),
    createElement("p", {
      className: "daily-poster-period",
      text: formatBriefingPeriod(days),
    }),
    createElement("p", {
      className: "daily-poster-byline",
      text: "The Daily AI Briefing / Hermes Agent Archive",
    }),
  );
  block.append(
    createElement("div", {
      className: "daily-poster-orbit",
      attributes: { "aria-hidden": "true" },
    }),
    copy,
  );
  return block;
}

function createPosterFooter() {
  const footer = createElement("footer", { className: "daily-poster-footer" });
  footer.append(
    createElement("p", {
      text: "HERMES AGENT / X(TWITTER) SIGNALS / EDITORIAL PROTOTYPE / 2026",
    }),
  );
  return footer;
}

function renderFeed(container, days) {
  const fragment = document.createDocumentFragment();
  const insertionAfterCount =
    days.length <= 2 ? days.length : Math.floor(days.length / 2);
  days.forEach((day, index) => {
    fragment.append(createDaySection(day, index, days.length));
    if (index + 1 === insertionAfterCount) {
      fragment.append(createPosterTitleBlock(days));
    }
  });
  fragment.append(createPosterFooter());
  container.replaceChildren(fragment);
  container.setAttribute("aria-busy", "false");
}

function setActiveDate(date) {
  for (const link of document.querySelectorAll("#date-nav-list a[data-date]")) {
    if (link.dataset.date === date) {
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

function renderDateNavigation(container, days) {
  const fragment = document.createDocumentFragment();
  const viewport = document.querySelector("#main-content");

  days.forEach((day, index) => {
    const item = createElement("li");
    const link = createElement("a", {
      text: formatDailyDate(day.date).replace("2026.", ""),
      attributes: { href: `#day-${day.date}` },
    });
    link.dataset.date = day.date;
    if (index === 0) {
      link.setAttribute("aria-current", "location");
    }
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const section = document.querySelector(`#day-${day.date}`);
      viewport.scrollTo({ top: section.offsetTop, behavior: getScrollBehavior() });
      setActiveDate(day.date);
    });
    item.append(link);
    fragment.append(item);
  });

  container.replaceChildren(fragment);
  container.setAttribute("aria-busy", "false");
}

async function loadDailyBriefing() {
  const status = document.querySelector("#daily-status");
  const feed = document.querySelector("#daily-feed");
  const navigation = document.querySelector("#date-nav-list");

  try {
    const response = await fetch(DATA_URL);
    if (!response.ok) {
      throw new Error(`데이터 요청 실패: ${response.status}`);
    }

    const data = await response.json();
    assertDailyData(data);
    const days = [...data.days].sort((first, second) =>
      second.date.localeCompare(first.date),
    );

    const updatedDate = document.querySelector("#updated-date");
    updatedDate.textContent = data.updated.replaceAll("-", ".");
    updatedDate.setAttribute("datetime", data.updated);
    document.querySelector("#methodology-text").textContent = data.methodology_ko;
    renderFeed(feed, days);
    renderDateNavigation(navigation, days);

    status.textContent = "일일 브리핑을 불러왔습니다.";
    status.classList.add("is-hidden");
  } catch {
    status.classList.add("is-error");
    status.textContent =
      "일일 브리핑을 불러오지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.";
    document.querySelector("#updated-date").textContent = "확인할 수 없음";
    feed.setAttribute("aria-busy", "false");
    navigation.setAttribute("aria-busy", "false");
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CATEGORIES,
    assertDailyData,
    formatBriefingPeriod,
    formatDailyDate,
    formatOperationDate,
    formatOrdinal,
    formatRecurringSince,
    getSafeXLink,
  };
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadDailyBriefing, { once: true });
  } else {
    loadDailyBriefing();
  }
}
