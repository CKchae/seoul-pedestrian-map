"use strict";

(() => {
  const el = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const decimal = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
  const share = new Intl.NumberFormat("ko-KR", { style: "percent", maximumFractionDigits: 2 });
  const labels = { am: "주거 → 상업", pm: "상업 → 주거" };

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
        data.stations[i] && group !== "미분류" ? decimal.format(data.departures[i] / 30 / data.stations[i]) : "—"])));
    el("zone-summary").hidden = false;
    el("od-analysis").hidden = false;
  }

  function districtRings(data) {
    return data.districts.flatMap(({ type, coordinates }) =>
      type === "MultiPolygon" ? coordinates.flat() : coordinates);
  }

  function mapDrawing(data) {
    const canvas = el("flow-map");
    const ctx = canvas.getContext("2d");
    const rings = districtRings(data);
    const coordinates = rings.flat();
    const west = Math.min(...coordinates.map((p) => p[0]));
    const east = Math.max(...coordinates.map((p) => p[0]));
    const south = Math.min(...coordinates.map((p) => p[1]));
    const north = Math.max(...coordinates.map((p) => p[1]));
    const longitudeScale = Math.cos(37.55 * Math.PI / 180);
    const scale = Math.min((canvas.width - 48) / ((east - west) * longitudeScale),
      (canvas.height - 48) / (north - south));
    const xOffset = (canvas.width - (east - west) * longitudeScale * scale) / 2;
    const yOffset = (canvas.height - (north - south) * scale) / 2;
    const project = ([lon, lat]) => [xOffset + (lon - west) * longitudeScale * scale, yOffset + (north - lat) * scale];

    return (routes, selected) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#f9fcf8";
      ctx.strokeStyle = "#9fbaaa";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const ring of rings) {
        ctx.moveTo(...project(ring[0]));
        ring.slice(1).forEach((coord) => ctx.lineTo(...project(coord)));
        ctx.closePath();
      }
      ctx.fill("evenodd");
      ctx.stroke();
      for (const [i, route] of routes.entries()) {
        const [x1, y1] = project(route.from);
        const [x2, y2] = project(route.to);
        const bearing = Math.atan2(y2 - y1, x2 - x1);
        const highlight = i === selected;
        ctx.strokeStyle = highlight ? "#074e36" : "#32957870";
        ctx.lineWidth = highlight ? 4 : 1.3 + 2 * route.count / routes[0].count;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        if (!highlight) continue;
        ctx.fillStyle = "#074e36";
        ctx.beginPath();
        ctx.arc(x1, y1, 4, 0, 2 * Math.PI);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 11 * Math.cos(bearing - 0.43), y2 - 11 * Math.sin(bearing - 0.43));
        ctx.lineTo(x2 - 11 * Math.cos(bearing + 0.43), y2 - 11 * Math.sin(bearing + 0.43));
        ctx.closePath();
        ctx.fill();
      }
    };
  }

  function renderFlows(data, key, period, draw) {
    const routes = data.flows[key] ?? [];
    el("flow-view").hidden = !routes.length;
    if (!routes.length) return;
    el("flow-title").textContent = `${labels[period]} · 상위 이동 ${routes.length}개`;
    el("flow-detail").textContent = "직선은 대여소와 반납소를 잇습니다. 목록에서 조합을 선택해 지도에서 강조할 수 있습니다.";
    const list = el("flow-list");
    list.replaceChildren(...routes.map((route, i) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      const names = document.createElement("span");
      const count = document.createElement("b");
      button.type = "button";
      button.setAttribute("aria-pressed", String(i === 0));
      names.textContent = `${route.origin} → ${route.destination}`;
      count.textContent = `${fmt.format(route.count)}건`;
      button.append(names, count);
      button.addEventListener("click", () => {
        Array.from(list.querySelectorAll("button")).forEach((item, index) =>
          item.setAttribute("aria-pressed", String(index === i)));
        draw(routes, i);
      });
      li.append(button);
      return li;
    }));
    draw(routes, 0);
  }

  function renderMatrix(data, draw) {
    const period = el("od-period").value;
    const key = el("od-day").value + period;
    const matrix = data.matrix[key];
    const largest = Math.max(1, ...matrix.flat());
    const head = document.createElement("thead");
    head.append(row(["대여 ↓ / 반납 →", ...data.groups], true));
    const body = document.createElement("tbody");
    matrix.forEach((values, i) => {
      const tr = row([data.groups[i], ...values.map((n) => fmt.format(n))]);
      values.forEach((n, j) => {
        tr.cells[j + 1].style.backgroundColor = `rgba(33, 132, 100, ${0.48 * n / largest})`;
      });
      body.append(tr);
    });
    el("od-matrix").replaceChildren(head, body);
    renderFlows(data, key, period, draw);
  }

  fetch("zoning.json")
    .then((response) => {
      if (!response.ok) throw new Error("Unable to load zoning results");
      return response.json();
    })
    .then((data) => {
      const draw = mapDrawing(data);
      renderSummary(data);
      const update = () => renderMatrix(data, draw);
      update();
      el("od-day").addEventListener("change", update);
      el("od-period").addEventListener("change", update);
    })
    .catch(() => { el("zoning-coverage").textContent = "용도지역 집계를 불러오지 못했습니다. 페이지를 새로고침해 주세요."; });
})();
