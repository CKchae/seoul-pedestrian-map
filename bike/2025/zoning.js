"use strict";

(() => {
  const el = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const decimal = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
  const share = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 2 });

  function row(values, header = false) {
    const tr = document.createElement("tr");
    values.forEach((value, index) => {
      const cell = document.createElement(header || index === 0 ? "th" : "td");
      if (cell.tagName === "TH") cell.scope = header ? "col" : "row";
      cell.textContent = value;
      tr.append(cell);
    });
    return tr;
  }

  function renderSummary(data) {
    el("zoning-coverage").textContent =
      `대여·반납 양쪽 용도지역 확인 ${fmt.format(data.bothZoned)}건 · 전체의 ${share.format(data.bothZoned / data.total)}`;
    el("zone-rows").replaceChildren(...data.groups.map((group, i) =>
      row([group, fmt.format(data.stations[i]), fmt.format(data.departures[i]), fmt.format(data.arrivals[i]),
        data.stationDays[i] && group !== "미분류" ? decimal.format(data.departures[i] / data.stationDays[i]) : "—"])));
    el("zone-summary").hidden = false;
    el("od-analysis").hidden = false;
  }

  function renderMatrix(data) {
    const matrix = data.matrix[el("od-day").value + el("od-period").value];
    const largest = Math.max(1, ...matrix.flat());
    const head = document.createElement("thead");
    head.append(row(["대여 ↓ / 반납 →", ...data.groups], true));
    const body = document.createElement("tbody");
    matrix.forEach((values, i) => {
      const tr = row([data.groups[i], ...values.map((n) => fmt.format(n))]);
      values.forEach((n, j) => {
        tr.cells[j + 1].style.backgroundColor = `rgba(48, 168, 188, ${0.45 * n / largest})`;
      });
      body.append(tr);
    });
    el("od-matrix").replaceChildren(head, body);
  }

  fetch("zoning.json")
    .then((response) => {
      if (!response.ok) throw new Error("Unable to load zoning results");
      return response.json();
    })
    .then((data) => {
      const period = el("bike-period");
      const selection = () => data.months[period.value] ?? data;
      const update = () => renderMatrix(selection());
      const updatePeriod = () => {
        renderSummary(selection());
        update();
      };
      updatePeriod();
      period.addEventListener("change", updatePeriod);
      update();
      el("od-day").addEventListener("change", update);
      el("od-period").addEventListener("change", update);
    })
    .catch(() => { el("zoning-coverage").textContent = "용도지역 집계를 불러오지 못했습니다. 페이지를 새로고침해 주세요."; });
})();
