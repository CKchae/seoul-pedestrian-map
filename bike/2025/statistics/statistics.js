"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const decimal = new Intl.NumberFormat("ko-KR", {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const indexFormat = new Intl.NumberFormat("ko-KR", {minimumFractionDigits: 3, maximumFractionDigits: 3, signDisplay: "exceptZero"});
  const signed = new Intl.NumberFormat("ko-KR", {minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero"});
  const cyan = "#60e1e2", pink = "#fa67b8";
  const zoneColors = {"주거": cyan, "상업": pink, "공업": "#f9be72", "녹지": "#8ee6a2"};
  const clusterColors = {morning: cyan, evening: pink, leisure: "#f9be72"};
  const topics = [
    ["morning", "↔", "아침 이동 방향", "주거 ↔ 상업·공업"],
    ["clusters", "∿", "대여소 이용 유형", "24시간 비율 · k-means"],
    ["winter", "↓", "겨울 이용 감소", "대여소별 겨울과 가을 비교"],
  ];
  const state = {topic: "morning", period: "all", filter: "all", selected: null, search: ""};
  const count = (n) => fmt.format(n) + "건";
  const pct = (n) => decimal.format(n) + "%";
  const change = (ratio) => signed.format(100 * (ratio - 1)) + "%";
  const timeLabel = (n) => String(n).padStart(2,"0") + "시";

  function node(tag, value, className) {
    const el = document.createElement(tag);
    if (value !== undefined) el.textContent = value;
    if (className) el.className = className;
    return el;
  }

  function card(title, note, className = "chart-card wide") {
    const box = node("article", undefined, className);
    box.append(node("h3", title));
    if (note) box.append(node("p", note));
    return box;
  }

  function metric(title, value, note, className = "metric-card") {
    const box = card(title, undefined, className);
    box.append(node("strong", value), node("p", note));
    return box;
  }

  function legend(target, entries) {
    target.replaceChildren(...entries.map(([name, color]) => {
      const el = node("span");
      const key = node("i");
      key.setAttribute("aria-hidden", "true");
      key.style.setProperty("--swatch", color);
      el.append(key, document.createTextNode(name));
      return el;
    }));
  }

  function stationMap(geography, stations, pick) {
    const map = L.map("statistics-map", {scrollWheelZoom: false, preferCanvas: true, minZoom: 8, maxZoom: 15, zoomSnap: .25});
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('서울시 · 브이월드 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>');
    L.imageOverlay("../../seoul-atlas.webp", geography.atlasBounds, {className: "stats-basemap", interactive: false}).addTo(map);
    const districts = L.geoJSON(geography.districts, {interactive: false, style: {color: "#68768d", weight: 1, opacity: .4, fill: false}}).addTo(map);
    const dots = L.layerGroup().addTo(map);
    const highlighted = L.layerGroup().addTo(map);
    const overview = () => map.fitBounds(districts.getBounds(), {padding: [24, 36], animate: false});
    $("reset-geography").onclick = overview;
    new ResizeObserver(() => map.invalidateSize({pan: false})).observe(map.getContainer());
    overview();
    return {
      overview,
      draw(rows, color) {
        dots.clearLayers();
        for (const row of rows) {
          const s = stations[row.stationId];
          L.circleMarker([s.lat,s.lon], {radius: 3, weight: 1, color: "#111722", fillColor: color(row), fillOpacity: .9})
            .bindTooltip(node("span", s.name), {className: "station-tooltip"})
            .on("click", () => pick(row.stationId))
            .addTo(dots);
        }
      },
      select(s, color, zoom) {
        highlighted.clearLayers();
        if (!s) return;
        L.circleMarker([s.lat,s.lon], {radius: 7, weight: 3, color, fillColor: "#111722", fillOpacity: 1, interactive: false})
          .bindTooltip(node("span", s.name), {className: "station-tooltip", permanent: true, direction: "top", offset: [0,-5]})
          .addTo(highlighted);
        if (zoom) map.setView([s.lat,s.lon], Math.max(map.getZoom(), 12.5), {animate: false});
      },
    };
  }

  function divergence(value) {
    const plot = node("div", undefined, "direction-scale");
    plot.setAttribute("aria-hidden", "true");
    const bar = node("span");
    bar.style.width = Math.abs(value) * 50 + "%";
    bar.style.left = (value < 0 ? (1 + value) * 50 : 50) + "%";
    bar.style.background = value >= 0 ? cyan : pink;
    plot.append(bar);
    return plot;
  }

  function hourlyChart(series) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 420 175");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "24시간대별 대여 비율");
    const yMax = Math.max(5, Math.ceil(Math.max(...series.flatMap((s) => s.profile)) / 5) * 5);
    const x = (h) => 38 + h * 15.7;
    const y = (v) => 142 - v * 118 / yMax;
    // SVG contains only numeric coordinates and the fixed chart palette.
    svg.innerHTML = [0, yMax/2, yMax].map((v) =>
      `<path d="M38 ${y(v)}H400" stroke="#354054"/><text x="32" y="${y(v)+4}" text-anchor="end">${v}%</text>`).join("") +
      [0,6,12,18,23].map((h) => `<text text-anchor="middle" x="${x(h)}" y="160">${h}시</text>`).join("") +
      series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2.4" points="${s.profile.map((v,i) => x(i)+","+y(v)).join(" ")}"/>`).join("");
    return svg;
  }

  function setup(data, geography) {
    const {stations, groups, clusters, winter} = data;
    const cards = $("analysis-cards"), preview = $("route-preview"), choices = $("route-choices");
    const groupSelect = $("stat-pair"), periodSelect = $("stat-period"), search = $("route-search");
    const stationPanel = $("station-panel");
    let rows = [];

    $("work-panes").hidden = false;
    $("stat-status").hidden = true;
    const map = stationMap(geography, stations, (id) => {
      if (state.topic !== "morning") choose(id, true);
    });

    const selected = () => rows.find((r) => r.stationId === state.selected);
    const stationColor = (r) => state.topic === "clusters" ? clusterColors[r.clusterId] :
      state.topic === "winter" ? (r.ratio < 1 ? pink : cyan) : (zoneColors[stations[r.stationId].group] ?? "#758aa9");

    function showMorning() {
      const period = data.periods.find((p) => p.id === state.period);
      const rows = period.morning[state.filter];
      $("analysis-title").textContent = "아침 흐름은 어느 방향으로 치우치나?";
      $("analysis-caption").textContent = `${period.label} · ${groupSelect.selectedOptions[0].textContent} · 07:00–10:00 대여`;
      const items = rows.map(({from, to, forward, reverse, index}) => {
        const box = card(`${from} ↔ ${to}`, "−1은 역방향, 0은 균형, +1은 정방향에 해당합니다.");
        box.append(node("strong", index == null ? "—" : indexFormat.format(index), "direction-index"));
        if (index != null) box.append(divergence(index));
        const directions = node("div", undefined, "research-legend");
        legend(directions, [[`${from} → ${to} ${count(forward)}`, cyan], [`${to} → ${from} ${count(reverse)}`, pink]]);
        box.append(directions);
        if (index) box.append(node("p", index > 0 ? `${from}에서 ${to}로 가는 대여가 더 많았습니다.` : `${to}에서 ${from}로 가는 대여가 더 많았습니다.`));
        const link = node("a", `${from} ↔ ${to} 오전·저녁 비교 지도 ↗`);
        link.href = "../flows/?" + new URLSearchParams({
          time: "am", pair: to === "상업" ? "commerce" : "industry",
          period: state.period === "all" ? "annual" : state.period, day: state.filter, minimum: "1",
        });
        link.target = "_blank";
        link.rel = "noopener";
        const links = node("div", undefined, "route-links");
        links.append(link);
        box.append(links);
        return box;
      });
      cards.replaceChildren(...items);
      preview.replaceChildren(node("h3", "아침 출발·도착 용도지역"),
        node("p", "지도 점은 용도지역별 대여소 위치입니다. 각 카드의 비교 지도에서 선택한 기간과 요일을 유지하며 오전 07–10시와 저녁 17–20시의 이동 방향, 건수, 비중을 비교할 수 있습니다."));
      $("method-copy").replaceChildren(node("p", "대여시간 기준 오전 7시 이상 10시 미만입니다. 방향 비대칭 지수는 (A→B 건수 − B→A 건수) ÷ 두 방향 합계입니다. 용도지역은 대여·반납 대여소 위치 기준입니다."));
    }

    function showClusters() {
      const active = selected();
      const types = clusters.groups;
      const display = state.filter === "all" ? types : types.filter((g) => g.id === state.filter);
      $("analysis-title").textContent = "대여소마다 이용이 몰리는 시간이 다를까?";
      $("analysis-caption").textContent = `2025년 · 분석 대여소 ${fmt.format(clusters.stations.length)}곳`;
      const chart = card("시간대별 대여 비율", "각 유형의 평균 24시간 패턴입니다. 대여소를 선택하면 실선을 함께 비교합니다.");
      const series = display.map((g) => ({name: g.label, color: clusterColors[g.id], profile: g.profile}));
      if (active) series.push({name: stations[active.stationId].name, color: "#f1f1f6", profile: active.profile});
      const key = node("div", undefined, "research-legend");
      legend(key, series.map(({name,color}) => [name,color]));
      chart.append(hourlyChart(series), key);
      cards.replaceChildren(chart, ...types.map((g) => metric(g.label, fmt.format(g.count) + "곳",
        `가장 높은 시간 ${timeLabel(g.peakHour)} · 오전 07–10시 ${pct(g.morningShare)} · 저녁 17–20시 ${pct(g.eveningShare)}`)));
      $("method-copy").replaceChildren(node("p", `연간 대여 ${count(clusters.minimumRentals)} 이상인 대여소의 24시간별 대여 건수를 각 대여소의 연간 출발 대여 합계로 나누고, k-means로 ${clusters.k}개 유형을 구했습니다. 출근형·퇴근형·여가형은 각 군집의 상대적으로 집중된 시간대를 요약한 이름입니다. 이용 목적은 대여자료에서 확인되지 않습니다.`));
      if (active) {
        const s = stations[active.stationId];
        preview.replaceChildren(node("h3", s.name), node("p", `${s.district} · ${s.group} · ${types.find((g) => g.id === active.clusterId).label}`),
          node("p", `2025년 출발 대여 ${count(active.rentals)}`));
      } else preview.replaceChildren(node("p", "대여소를 선택하면 해당 대여소의 24시간 대여 비율을 볼 수 있습니다."));
    }

    function showWinter() {
      const active = selected();
      const values = state.filter === "all" ? winter.groups : winter.groups.filter((g) => g.group === state.filter);
      $("analysis-title").textContent = "용도지역마다 겨울철 이용 감소 폭이 다를까?";
      $("analysis-caption").textContent = `가을 ${winter.autumnDays}일 · 겨울 ${winter.winterDays}일 · 대여소별 하루 평균 비교`;
      const box = card("용도지역별 겨울 이용 변화", "각 대여소의 겨울/가을 일평균 비율을 구한 뒤 용도지역별 중앙값을 비교합니다.");
      const table = node("table", undefined, "affinity-table winter-table");
      const header = table.createTHead().insertRow();
      for (const text of ["용도지역", "대여소", "겨울/가을 비율", "변화율"]) {
        const th = node("th", text);
        th.scope = "col";
        header.append(th);
      }
      const body = table.createTBody();
      for (const g of [...values].sort((a,b) => a.medianRatio-b.medianRatio)) {
        const row = body.insertRow();
        for (const text of [g.group, fmt.format(g.count)+"곳", pct(g.medianRatio*100), change(g.medianRatio)]) {
          row.append(node("td", text));
        }
      }
      box.append(table);
      const ordered = [...values].sort((a,b) => a.medianRatio-b.medianRatio);
      if (ordered.length > 1) {
        const first = ordered[0], last = ordered.at(-1);
        box.append(node("p", `대여소별 변화율의 중앙값 기준으로 감소 폭이 가장 큰 용도지역은 ${first.group}(${change(first.medianRatio)})이고, 감소 폭이 가장 작은 곳은 ${last.group}(${change(last.medianRatio)})입니다.`));
      }
      cards.replaceChildren(box);
      if (active) {
        const s = stations[active.stationId];
        cards.append(node("h3", s.name, "wide"), metric("가을 출발 대여", decimal.format(active.fallDaily)+"건/일", `가을 합계 ${count(active.fallTrips)}`),
          metric("겨울 출발 대여", decimal.format(active.winterDaily)+"건/일", `겨울 합계 ${count(active.winterTrips)}`, "metric-card reverse"));
        preview.replaceChildren(node("h3", s.name), node("p", `${s.district} · ${s.group}`),
          node("p", `가을 ${decimal.format(active.fallDaily)} → 겨울 ${decimal.format(active.winterDaily)}건/일 · ${change(active.ratio)}`));
      } else preview.replaceChildren(node("p", "대여소를 선택하면 가을과 겨울의 일평균 출발 건수를 볼 수 있습니다."));
      $("method-copy").replaceChildren(node("p", winter.method ??
        `가을은 9–11월(${winter.autumnDays}일), 겨울은 1·2·12월(${winter.winterDays}일)입니다. 상·하반기 대여소 자료에서 번호·위치·용도지역이 같고 두 계절에 모두 출발 기록이 있는 대여소를 비교했습니다. 일평균은 각 계절 출발 대여 건수를 해당 계절 일수로 나눕니다. 변화율은 (겨울 일평균 ÷ 가을 일평균 − 1) × 100입니다.`));
    }

    function choose(id, zoom = false) {
      state.selected = id;
      const active = selected();
      for (const btn of choices.children) btn.setAttribute("aria-pressed", String(Number(btn.dataset.station) === id));
      map.select(active && stations[id], active ? stationColor(active) : cyan, zoom);
      if (state.topic === "clusters") showClusters();
      if (state.topic === "winter") showWinter();
    }

    function renderList() {
      const query = state.search.trim().toLowerCase();
      const visible = rows.filter((r) => {
        const s = stations[r.stationId];
        return `${s.name} ${s.district} ${s.number}`.toLowerCase().includes(query);
      });
      $("route-count").textContent = fmt.format(visible.length) + "곳";
      $("ranking-coverage").hidden = visible.length <= 80;
      $("ranking-coverage").textContent = "목록에 80곳을 표시합니다. 전체 대여소에서 검색할 수 있습니다.";
      choices.replaceChildren(...visible.slice(0,80).map((r) => {
        const s = stations[r.stationId];
        const b = node("button", undefined, "route-choice");
        b.type = "button";
        b.dataset.station = r.stationId;
        const detail = state.topic === "clusters" ? clusters.groups.find((g) => g.id === r.clusterId).label : change(r.ratio);
        b.append(node("strong", s.name), node("span", `${s.district} · ${s.group} · ${detail}`));
        b.onclick = () => choose(r.stationId, true);
        return b;
      }));
      if (!visible.length) choices.append(node("p", "조건에 해당하는 대여소가 없습니다.", "empty-state"));
      choose(visible.find((r) => r.stationId === state.selected)?.stationId ?? visible[0]?.stationId ?? null);
    }

    function options(select, values, current) {
      select.replaceChildren(...values.map(([value,label]) => new Option(label,value)));
      select.value = current;
    }

    function render() {
      const morning = state.topic === "morning";
      const clustering = state.topic === "clusters";
      $("stat-filter-label").textContent = morning ? "요일 구분" : clustering ? "이용 유형" : "대여소 용도지역";
      options(groupSelect, morning ? [["all","전체 요일"],["work","평일"],["rest","주말·공휴일"]]
        : clustering ? [["all","전체 유형"],...clusters.groups.map((g) => [g.id,g.label])]
        : [["all","전체 용도지역"],...groups.map((g) => [g,g])], state.filter);
      options(periodSelect, data.periods.map((p) => [p.id,p.label]), state.period);
      periodSelect.parentElement.hidden = !morning;
      stationPanel.hidden = morning;
      for (const b of $("stat-topics").children) b.setAttribute("aria-pressed", String(b.dataset.topic === state.topic));
      $("map-title").textContent = morning ? "용도지역별 대여소" : clustering ? "대여소 이용 유형" : "겨울철 이용 변화";
      $("map-context").textContent = morning ? "출발·도착 용도지역을 비교하는 대여소 위치"
        : clustering ? "점의 색은 대여 시간 분포에 따른 유형입니다." : "가을과 겨울의 일평균을 비교할 수 있는 대여소";
      if (morning) {
        rows = stations.flatMap((s, stationId) => ["주거","상업","공업"].includes(s.group) ? [{stationId}] : []);
        legend($("map-key"), ["주거","상업","공업"].map((g) => [g,zoneColors[g]]));
        map.select();
        showMorning();
      } else {
        rows = clustering ? clusters.stations.filter((r) => state.filter === "all" || r.clusterId === state.filter)
          .sort((a,b) => b.rentals-a.rentals)
          : winter.stations.filter((r) => state.filter === "all" || stations[r.stationId].group === state.filter)
            .sort((a,b) => b.fallTrips-a.fallTrips);
        legend($("map-key"), clustering ? clusters.groups.map((g) => [g.label,clusterColors[g.id]])
          : [["겨울 이용 감소",pink],["유지·증가",cyan]]);
        renderList();
      }
      map.draw(rows, stationColor);
    }

    for (const [id,symbol,label,note] of topics) {
      const b = node("button", undefined, "topic");
      b.type = "button";
      b.dataset.topic = id;
      const icon = node("span", symbol, "topic-symbol");
      icon.setAttribute("aria-hidden", "true");
      const title = node("span");
      title.append(node("strong", label), node("small", note));
      b.append(icon,title);
      b.onclick = () => {
        Object.assign(state, {topic: id, filter: "all", selected: null, search: ""});
        search.value = "";
        map.overview();
        render();
      };
      $("stat-topics").append(b);
    }
    search.oninput = () => { state.search = search.value; renderList(); };
    groupSelect.onchange = () => { state.filter = groupSelect.value; render(); };
    periodSelect.onchange = () => { state.period = periodSelect.value; showMorning(); };
    render();
  }

  Promise.all(["research.json", "geography.json"].map(async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path);
    return response.json();
  })).then(([data, geography]) => setup(data, geography)).catch((error) => {
    console.error(error);
    $("work-panes").hidden = true;
    $("stat-status").hidden = false;
    $("stat-status").textContent = "분석 자료를 불러오지 못했습니다. 새로고침해 주세요.";
  });
})();
