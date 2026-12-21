"use strict";

const number = new Intl.NumberFormat("ko-KR");
const buttons = [...document.querySelectorAll("[data-day]")];
const detail = document.getElementById("detail");
const bars = document.getElementById("bars");
const scale = document.getElementById("scale");
const reportPeriod = document.getElementById("bike-period");
const timeLabel = (hour) => `${String(hour).padStart(2, "0")}시`;

function render(data, selection) {
  const month = reportPeriod.value;
  const days = data.days.filter(({ date, dayType }) =>
    (!month || date.startsWith(month)) && (selection === "all" || dayType === selection));
  const totals = Array.from({ length: 24 }, (_, hour) =>
    days.reduce((sum, day) => sum + day.hours[hour], 0));
  const highest = Math.max(...totals);
  const peak = totals.indexOf(highest);
  const maximum = Math.max(1000, Math.ceil(highest / days.length / 1000) * 1000);
  const total = totals.reduce((sum, value) => sum + value, 0);

  document.getElementById("total").textContent = number.format(total);
  document.getElementById("daily").textContent = number.format(Math.round(total / days.length));
  document.getElementById("peak").textContent = timeLabel(peak);
  document.getElementById("plot").hidden = false;
  for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.day === selection));

  scale.replaceChildren(...[1, .75, .5, .25, 0].map((ratio) => {
    const label = document.createElement("span");
    label.textContent = number.format(maximum * ratio);
    return label;
  }));

  const hourDetails = totals.map((count, hour) =>
    `${timeLabel(hour)} · 하루 평균 ${number.format(Math.round(count / days.length))}건`);
  bars.replaceChildren(...totals.map((count, hour) => {
    const button = document.createElement("button");
    const bar = document.createElement("span");
    button.type = "button";
    button.className = hour === peak ? "hour peak" : "hour";
    button.setAttribute("aria-label", hourDetails[hour]);
    bar.style.height = `${100 * count / days.length / maximum}%`;
    button.append(bar);
    for (const event of ["focus", "pointerenter", "click"]) {
      button.addEventListener(event, () => { detail.textContent = hourDetails[hour]; });
    }
    return button;
  }));
  detail.textContent = `${hourDetails[peak]} · ${days.length}일 집계`;
}

fetch("summary.json")
  .then((response) => {
    if (!response.ok) throw new Error("집계 파일을 불러올 수 없습니다.");
    return response.json();
  })
  .then((data) => {
    let selection = "all";
    const update = () => render(data, selection);
    update();
    reportPeriod.addEventListener("change", update);
    for (const button of buttons) {
      button.disabled = false;
      button.addEventListener("click", () => {
        selection = button.dataset.day;
        update();
      });
    }
  })
  .catch(() => { detail.textContent = "집계를 불러오지 못했습니다. 페이지를 새로고침해 주세요."; });
