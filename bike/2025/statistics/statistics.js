"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const integer = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const ratio = new Intl.NumberFormat("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const colors = { main: "#60e1e2", reverse: "#fa67b8", rest: "#fa67b8" };
  const subjects = [
    ["ranking", "≡", "대여소 방향 전환 순위", "평일 전환 폭이 큰 조합"],
    ["direction", "↕", "용도지역 방향 전환", "평일과 주말·공휴일"],
    ["distance", "▦", "거리대와 이용량", "관측과 기대 비교"],
    ["season", "◒", "계절별 이동", "하루 평균 비교"],
    ["roundtrip", "⇆", "왕복 경로", "오가는 거리와 시간"],
  ];
  const state = { subject: "ranking", pair: [0, 2], rankPair: "all", period: "all", selected: null, search: "" };

  async function json(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Unable to load ${path}`);
    return response.json();
  }

  function node(tag, value, className) {
    const element = document.createElement(tag);
    if (value !== undefined) element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  const total = (values) => values.reduce((sum, value) => sum + value, 0);
  const pairKey = (a, b) => `${a}-${b}`;
  const key = (a, b) => [a.lon, a.lat, b.lon, b.lat].map((v) => v.toFixed(6)).join(",");
  const formatCount = (value) => `${integer.format(value)}건`;
  const formatShare = (value) => `${decimal.format(value)}%`;
  const formatPoints = (value) => `${decimal.format(value)}%p`;
  const formatRatio = (value) => value === null ? "—" : `${ratio.format(value)}배`;
  const directionShares = (counts) => counts.map(([forward, backward]) => 100 * forward / (forward + backward));

  function addLegend(container, items, list = false) {
    for (const [label, color] of items) {
      const item = node(list ? "li" : "span");
      const swatch = node("i");
      swatch.style.setProperty("--swatch", color);
      swatch.setAttribute("aria-hidden", "true");
      item.append(swatch, document.createTextNode(label));
      container.append(item);
    }
  }

  function heading(title, caption) {
    $("analysis-title").textContent = title;
    $("analysis-caption").textContent = caption;
  }

  function metric(title, value, note, tone = "") {
    const card = node("article", undefined, `metric-card ${tone}`.trim());
    card.append(node("h3", title), node("strong", value), node("p", note));
    return card;
  }

  function chartCard(title, note) {
    const card = node("article", undefined, "chart-card wide");
    card.append(node("h3", title));
    if (note) card.append(node("p", note));
    return card;
  }

  function bars(rows, scale, format) {
    const container = node("div", undefined, "season-bars");
    for (const { label, values, active } of rows) {
      const row = node("div", undefined, active ? "bar-row active" : "bar-row");
      const comparison = node("div", undefined, "bar-compare");
      for (const [i, value] of values.entries()) {
        const line = node("div", undefined, "bar-value");
        const track = node("span", undefined, "bar-track");
        const fill = node("span");
        track.setAttribute("aria-hidden", "true");
        fill.style.setProperty("--swatch", i ? colors.reverse : colors.main);
        fill.style.setProperty("--width", `${100 * value / scale}%`);
        track.append(fill);
        line.append(track, node("b", format(value)));
        comparison.append(line);
      }
      row.append(node("strong", label), comparison);
      container.append(row);
    }
    return container;
  }

  function slopes(values) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 420 154");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `평일 오전 ${formatShare(values[0])}, 저녁 ${formatShare(values[1])}. 주말·공휴일 오전 ${formatShare(values[2])}, 저녁 ${formatShare(values[3])}`);
    const y = (value) => 124 - 1.04 * value;
    const grid = [0, 25, 50, 75, 100].map((tick) => `
      <line x1="43" x2="378" y1="${y(tick)}" y2="${y(tick)}" stroke="${tick === 50 ? "#4d5c74" : "#303b50"}" />
      <text x="37" y="${y(tick) + 4}" text-anchor="end">${tick}%</text>`).join("");
    const lines = [colors.main, colors.rest].map((color, i) => {
      const first = values[i * 2];
      const last = values[i * 2 + 1];
      const y1 = y(first), y2 = y(last);
      const captionY = (v, other) => y(v) + (Math.abs(v - other) < 12 ? (v >= other ? -8 : 13) : 4);
      return `<path d="M126 ${y1} L306 ${y2}" stroke="${color}" stroke-width="2.8" fill="none" ${i ? 'stroke-dasharray="5 4"' : ""}/>
        <circle cx="126" cy="${y1}" r="4.5" fill="${color}" stroke="#171e2b" stroke-width="1.3" />
        <circle cx="306" cy="${y2}" r="4.5" fill="${color}" stroke="#171e2b" stroke-width="1.3" />
        <text class="point-value" x="116" y="${captionY(first, values[(1 - i) * 2])}" text-anchor="end" style="fill:${color}">${formatShare(first)}</text>
        <text class="point-value" x="316" y="${captionY(last, values[(1 - i) * 2 + 1])}" style="fill:${color}">${formatShare(last)}</text>`;
    }).join("");
    svg.innerHTML = `${grid}${lines}<text x="126" y="146" text-anchor="middle">오전 07–10시</text>
      <text x="306" y="146" text-anchor="middle">저녁 17–20시</text>`;
    return svg;
  }

  function directionPanel(period, a, b) {
    const result = period.directions[pairKey(...state.pair)];
    const shares = directionShares(result.counts);
    const work = shares[0] - shares[1];
    const rest = shares[2] - shares[3];
    const card = chartCard(`${a} → ${b} 이동 비중`, "각 시간대의 양방향 대여 중 이 방향이 차지하는 비율");
    const legend = node("ul", undefined, "chart-key");
    addLegend(legend, [["평일", colors.main], ["주말·공휴일", colors.rest]], true);
    card.append(slopes(shares), legend);
    heading("시간대에 따른 방향 전환", `${period.label} · ${a} ↔ ${b}`);
    $("analysis-cards").replaceChildren(card,
      metric("평일 오전·저녁 차이", formatPoints(work), `양방향 ${formatCount(total(result.counts.slice(0, 2).map(total)))}`),
      metric("주말·공휴일 오전·저녁 차이", formatPoints(rest), `양방향 ${formatCount(total(result.counts.slice(2).map(total)))}`, "rest"),
      metric("평일과 주말·공휴일의 전환 폭 차이", formatPoints(work - rest),
        `95% 신뢰구간 ${decimal.format(result.ci[0])}–${formatPoints(result.ci[1])} · ${result.weeks}주`, "wide diff"));
  }

  function rankingPanel(row, period) {
    heading("평일 방향 전환 순위", row ? `${row.rank}위 · ${row.a.name} ↔ ${row.b.name}` : `${period.label} · 대여소 조합`);
    if (!row) {
      $("analysis-cards").replaceChildren(node("p", "선택한 조건에 맞는 대여소 조합이 없습니다.", "empty-state wide"));
      return;
    }

    const card = chartCard(`${row.a.name} → ${row.b.name}`, "각 시간대 양방향 대여에 대한 이 방향의 비중");
    const legend = node("ul", undefined, "chart-key");
    addLegend(legend, [["평일", colors.main], ["주말·공휴일", colors.rest]], true);
    card.append(slopes(row.shares), legend);
    $("analysis-cards").replaceChildren(
      metric("주말·공휴일 대비 평일 전환 폭", `+${formatPoints(row.score)}`,
        `${period.label} · 이 조합의 오전·저녁 대여 ${formatCount(row.count)}`, "wide rank-feature"),
      card,
      metric("평일 오전·저녁 전환 폭", formatPoints(row.weekday),
        `오전 ${formatCount(total(row.counts[0]))} · 저녁 ${formatCount(total(row.counts[1]))}`),
      metric("주말·공휴일 오전·저녁 전환 폭", formatPoints(row.weekend),
        `오전 ${formatCount(total(row.counts[2]))} · 저녁 ${formatCount(total(row.counts[3]))}`, "rest"));
  }

  function associationPanel(period, groups) {
    const [a, b] = state.pair;
    const compare = (i, j) => period.expected[i][j] > 0 ? period.observed[i][j] / period.expected[i][j] : null;
    heading("예상 이용량과 실제 이용량", `${period.label} · 대여소 간 거리대가 같은 이동끼리 비교`);
    const card = chartCard("용도지역별 관측 ÷ 기대", "행은 출발, 열은 도착입니다. 1배가 기대 이용량입니다.");
    const table = node("table", undefined, "affinity-table");
    table.setAttribute("aria-label", "용도지역 간 실제 대여를 기대 대여로 나눈 값");
    const head = node("thead"), header = node("tr");
    header.append(node("th", ""));
    for (const group of groups) { const th = node("th", group); th.scope = "col"; header.append(th); }
    head.append(header);
    const body = node("tbody");
    groups.forEach((group, i) => {
      const row = node("tr"), th = node("th", group);
      th.scope = "row";
      row.append(th);
      groups.forEach((_, j) => {
        const value = compare(i, j);
        const cell = node("td", formatRatio(value));
        if (value !== null) {
          const alpha = Math.min(.33, Math.abs(Math.log(Math.max(.05, value))) * .18 + .085);
          cell.style.setProperty("--heat", value >= 1 ? `rgba(96,225,226,${alpha})` : `rgba(250,103,184,${alpha})`);
        }
        cell.classList.toggle("paired", (i === a && j === b) || (i === b && j === a));
        row.append(cell);
      });
      body.append(row);
    });
    table.append(head, body);
    card.append(table);
    const compareCard = (i, j) => metric(`${groups[i]} → ${groups[j]}`, formatRatio(compare(i, j)),
      `실제 ${formatCount(period.observed[i][j])} · 기대 ${formatCount(period.expected[i][j])}`);
    $("analysis-cards").replaceChildren(card, compareCard(a, b), compareCard(b, a));
  }

  function seasonPanel(periods, a, b) {
    const [i, j] = state.pair;
    const seasons = periods.filter((p) => p.id !== "all");
    const values = seasons.map((p) => ({
      label: p.label, active: p.id === state.period,
      values: [p.observed[i][j] / p.days, p.observed[j][i] / p.days],
    }));
    const highest = (index) => values.reduce((best, v) => v.values[index] > best.values[index] ? v : best);
    const max = Math.max(1, ...values.flatMap((v) => v.values));
    const card = chartCard("계절별 하루 평균", "네 계절의 막대 길이를 같은 기준으로 비교합니다.");
    const legend = node("ul", undefined, "chart-key");
    addLegend(legend, [[`${a} → ${b}`, colors.main], [`${b} → ${a}`, colors.reverse]], true);
    card.append(bars(values, max, (v) => `${formatCount(v)}/일`), legend);
    heading("계절에 따라 달라지는 이동", `${a} ↔ ${b} · 2025년 대여일 기준`);
    const peakCard = (index, label) => {
      const best = highest(index);
      return metric(`${label} 이동이 많은 계절`, best.label, `하루 평균 ${formatCount(best.values[index])}`, index ? "reverse" : "");
    };
    $("analysis-cards").replaceChildren(card, peakCard(0, `${a} → ${b}`), peakCard(1, `${b} → ${a}`));
  }

  function roundtripPanel(row, period) {
    heading("같은 대여소, 양방향 경로", row ? `${row.a.name} ↔ ${row.b.name}` : `${period.label} · 양방향 경로를 선택하세요`);
    if (!row) {
      $("analysis-cards").replaceChildren(node("p", "이 조건에서 양방향 경로를 확인할 수 있는 대여소가 없습니다.", "empty-state wide"));
      return;
    }
    const [out, back] = row.geometry;
    const lengths = [out.metres, back.metres];
    const card = chartCard("추정 주행거리 비교", "OpenStreetMap 도로를 따라 합산한 거리입니다.");
    card.append(bars([{ label: "왕복", values: lengths }], Math.max(...lengths), (v) => `${integer.format(v)}m`));
    const legend = node("ul", undefined, "chart-key");
    addLegend(legend, [[`${row.a.name} 출발`, colors.main], [`${row.b.name} 출발`, colors.reverse]], true);
    card.append(legend);
    const note = row.times?.season.label;
    const timeCard = (index, start) => {
      const mean = row.times?.legs[index]?.meanMinutes;
      return metric(`${start} 출발`, mean == null ? "—" : `${decimal.format(mean)}분`,
        mean == null ? "공개된 대여시간 집계 없음" : `${note} 대여이력의 평균 이용시간`, index ? "reverse" : "");
    };
    $("analysis-cards").replaceChildren(card,
      metric("양방향 주행거리 차이", `${integer.format(Math.abs(out.metres - back.metres))}m`,
        `선택 기간 양방향 ${formatCount(row.count)}`, "wide diff"),
      timeCard(0, row.a.name), timeCard(1, row.b.name));
  }

  function buildLinks(seasonal, cycling) {
    const links = new Map();
    for (const season of seasonal.seasons) {
      for (const cell of season.cells) {
        for (const trip of cell.routes) {
          const id = key(trip.origin, trip.destination);
          const estimate = cycling.routes[id];
          if (!estimate) continue;
          if (!links.has(id)) links.set(id, []);
          links.get(id).push({ trip, season, estimate });
        }
      }
    }
    return links;
  }

  function choosePlay(options, periodId) {
    return options.find((link) => link.season.id === periodId) ??
      [...options].sort((a, b) => b.trip.count - a.trip.count)[0];
  }

  function catalog(period, seasonal, cycling, links) {
    const [i, j] = state.pair;
    const size = seasonal.groups.length;
    const selectedSeasons = seasonal.seasons.filter((s) => period.id === "all" || s.id === period.id);
    const candidates = new Map();
    for (const season of selectedSeasons) {
      for (const trip of [...season.cells[i * size + j].routes, ...season.cells[j * size + i].routes]) {
        const forward = trip.origin.group === seasonal.groups[i];
        const [a, b] = forward ? [trip.origin, trip.destination] : [trip.destination, trip.origin];
        const id = key(a, b);
        if (!candidates.has(id)) candidates.set(id, { id, a, b });
      }
    }
    const rows = [];
    for (const row of candidates.values()) {
      const keys = [row.id, key(row.b, row.a)];
      row.geometry = keys.map((id) => cycling.routes[id]);
      if (state.subject === "roundtrip" ? !row.geometry.every(Boolean) : !row.geometry.some(Boolean)) continue;
      const [outbound, inbound] = keys.map((id) => period.paths[id] ?? [0, 0, 0, 0, 0, 0]);
      row.count = total(outbound) + total(inbound);
      row.departures = total(outbound);
      row.returns = total(inbound);
      const matches = keys.map((id) => links.get(id) ?? []);
      row.plays = matches.map((options) => choosePlay(options, period.id));
      const timeSeasons = selectedSeasons.map((season) => ({ season,
        legs: matches.map((options) => options.find((link) => link.season === season)?.trip),
      }));
      row.times = timeSeasons.find((item) => item.legs.every(Boolean)) ?? timeSeasons.find((item) => item.legs.some(Boolean));
      rows.push(row);
    }
    return rows.sort((a, b) => b.count - a.count);
  }

  function rankedCatalog(entries, stations, roads, links, periodId) {
    return entries.map((entry, index) => {
      const a = stations[entry.a];
      const b = stations[entry.b];
      const shares = directionShares(entry.counts);
      const weekday = Math.abs(shares[0] - shares[1]);
      const weekend = Math.abs(shares[2] - shares[3]);
      const directions = [key(a, b), key(b, a)];
      const departures = total(entry.counts.map(([forward]) => forward));
      const returns = total(entry.counts.map(([, backward]) => backward));
      return { a, b, id: directions[0], rank: index + 1, count: departures + returns, departures, returns,
        shares, weekday, weekend, score: weekday - weekend, counts: entry.counts,
        geometry: directions.map((id) => roads[id]),
        plays: directions.map((id) => choosePlay(links.get(id) ?? [], periodId)) };
    });
  }

  function mapPreview(geography) {
    const map = L.map("statistics-map", { attributionControl: true, scrollWheelZoom: false, minZoom: 8, maxZoom: 15, zoomSnap: .25 });
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('서울시 · 브이월드 · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>');
    L.imageOverlay("../../seoul-atlas.webp", geography.atlasBounds, {
      className: "stats-basemap", interactive: false, alt: "서울 따릉이 지도의 도로와 용도지역",
    }).addTo(map);
    const districts = L.geoJSON(geography.districts, {
      interactive: false, style: { color: "#68768d", weight: 1, opacity: .4, fill: false },
    }).addTo(map);
    const labels = L.layerGroup().addTo(map);
    const samples = L.layerGroup().addTo(map);
    const route = L.layerGroup().addTo(map);
    const focusNames = new Set(["강서구", "마포구", "은평구", "종로구", "노원구", "강동구", "송파구", "강남구", "관악구", "구로구"]);
    function drawLabels() {
      labels.clearLayers();
      for (const [name, lat, lon] of geography.labels) {
        if (!focusNames.has(name) && map.getZoom() < 11.5) continue;
        const icon = L.divIcon({ html: node("span", name), className: "district-label", iconSize: [44, 14], iconAnchor: [22, 7] });
        L.marker([lat, lon], { icon, interactive: false, keyboard: false }).addTo(labels);
      }
    }
    const overall = () => map.fitBounds(districts.getBounds(), { padding: [26, 33], animate: false });
    $("reset-geography").addEventListener("click", overall);
    map.on("zoomend", drawLabels);
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(map.getContainer());
    overall();
    drawLabels();

    function draw(rows, selected, onPick, zoom) {
      samples.clearLayers();
      route.clearLayers();
      const legend = $("map-key");
      legend.replaceChildren();
      for (const row of rows.slice(0, 16)) {
        if (row === selected) continue;
        L.circleMarker([row.a.lat, row.a.lon], { radius: 3, weight: 1, color: "#bcc8df", fillColor: "#758aa9", opacity: .7, fillOpacity: .6 })
          .bindTooltip(node("span", row.a.name)).on("click", () => onPick(row)).addTo(samples);
      }
      if (!selected) return;
      const endpoints = [selected.a, selected.b];
      const trackBounds = L.latLngBounds(endpoints.map((item) => [item.lat, item.lon]));
      const paths = selected.geometry.map((estimate) => estimate?.coordinates.map(([lon, lat]) => [lat, lon]));
      for (const path of paths) {
        if (path) L.polyline(path, { color: "#0a0b10", weight: 9, interactive: false }).addTo(route);
      }
      for (const [i, path] of paths.entries()) {
        if (!path) continue;
        const color = i ? colors.reverse : colors.main;
        const start = endpoints[i];
        const end = endpoints[1 - i];
        const line = L.polyline(path, { color, weight: i ? 4 : 5, opacity: .97,
          dashArray: i ? "5 5" : null, interactive: false, className: "selected-route" }).addTo(route);
        trackBounds.extend(line.getBounds());
        L.polyline([[[start.lat, start.lon], path[0]], [path.at(-1), [end.lat, end.lon]]], {
          color, weight: 2, opacity: .7, dashArray: "3 3", interactive: false,
        }).addTo(route);
      }
      if (!paths.some(Boolean)) {
        L.polyline(endpoints.map((item) => [item.lat, item.lon]), {
          color: "#aebbd1", weight: 2, opacity: .9, dashArray: "5 5", interactive: false, className: "unconfirmed-route",
        }).addTo(route);
      }
      for (const [i, point] of endpoints.entries()) {
        const color = i ? colors.reverse : colors.main;
        const pin = L.circleMarker([point.lat, point.lon], { radius: 5, weight: 2, color, fillColor: "#0c131e", fillOpacity: 1 }).addTo(route);
        pin.bindTooltip(node("span", point.name), { className: "station-tooltip", permanent: i === 0 || zoom,
          direction: i ? "bottom" : "top", offset: [0, i ? 4 : -5] });
      }
      const tracks = paths.flatMap((path, i) => path ? [[`${endpoints[i].name} 출발`, i ? colors.reverse : colors.main]] : []);
      addLegend(legend, tracks.length ? tracks : [["직선 연결 · 도로 경로 미확인", "#aebbd1"]]);
      if (zoom) map.fitBounds(trackBounds, { padding: [30, 45], maxZoom: 14.25, animate: false });
    }

    return { draw, overall };
  }

  function atlasUrl({ trip, season }) {
    const params = new URLSearchParams({ v: "statistics", season: season.id, from: trip.origin.number,
      to: trip.destination.number, route: key(trip.origin, trip.destination) });
    return `../?${params}#seasonal`;
  }

  function routePreview(row) {
    const preview = $("route-preview");
    preview.replaceChildren();
    if (!row) {
      preview.append(node("p", "목록에서 대여소 조합을 선택하면 지도에 경로가 나타납니다."));
      return;
    }
    preview.append(node("h3", `${row.a.name} ↔ ${row.b.name}`),
      node("p", `정방향 ${formatCount(row.departures)} · 역방향 ${formatCount(row.returns)}`));
    if (row.rank !== undefined) {
      const distances = row.geometry.map((estimate, i) => estimate
        ? `${i ? "역방향" : "정방향"} ${integer.format(estimate.metres)}m` : `${i ? "역방향" : "정방향"} 연결 미확인`);
      preview.append(node("p", `추정 주행거리 · ${distances.join(" · ")}`));
    }
    const actions = node("div", undefined, "route-links");
    row.plays.forEach((play, index) => {
      if (!play) return;
      const link = node("a", `${play.season.label} ${index ? "역방향" : "정방향"} 재생 ↗`);
      link.href = atlasUrl(play);
      link.target = "_blank";
      link.rel = "noopener";
      link.setAttribute("aria-label", `${play.season.label} ${play.trip.origin.name}에서 ${play.trip.destination.name} 이동선 재생, 새 창`);
      actions.append(link);
    });
    preview.append(actions);
  }

  function start(stats, seasonal, cycling, geography, rankings, rankingRoutes) {
    $("work-panes").hidden = false;
    $("stat-status").hidden = true;
    const map = mapPreview(geography);
    const links = buildLinks(seasonal, cycling);
    const roads = { ...cycling.routes, ...rankingRoutes.routes };
    const groups = stats.groups;
    const pairOptions = $("stat-pair");
    const periodOptions = $("stat-period");
    const topics = $("stat-topics");
    const choiceList = $("route-choices");
    let rows = [];
    let visible = [];
    let eligible = 0;

    function setPairOptions(ranking) {
      pairOptions.replaceChildren();
      if (ranking) {
        const option = node("option", "전체 용도지역");
        option.value = "all";
        pairOptions.append(option);
      }
      for (let a = 0; a < groups.length; a++) {
        for (let b = ranking ? a : a + 1; b < groups.length; b++) {
          const option = node("option", `${groups[a]} ↔ ${groups[b]}`);
          option.value = pairKey(a, b);
          pairOptions.append(option);
        }
      }
      pairOptions.value = ranking ? state.rankPair : pairKey(...state.pair);
    }
    for (const period of stats.periods) {
      const option = node("option", period.id === "all" ? "2025년 전체" : period.label);
      option.value = period.id;
      periodOptions.append(option);
    }
    for (const [id, symbol, label, note] of subjects) {
      const button = node("button", undefined, "topic");
      button.type = "button";
      button.dataset.subject = id;
      const icon = node("span", symbol, "topic-symbol");
      icon.setAttribute("aria-hidden", "true");
      const caption = node("span");
      caption.append(node("strong", label), node("small", note));
      button.append(icon, caption);
      button.addEventListener("click", () => {
        state.subject = id;
        refresh();
        if (window.matchMedia("(max-width: 570px)").matches) $("analysis-title").scrollIntoView({ block: "start" });
      });
      topics.append(button);
    }

    const chosenPeriod = () => stats.periods.find((period) => period.id === state.period);
    const directionMethod = "대여 시간은 오전 07–10시, 저녁 17–20시입니다. 오전 비중에서 저녁 비중을 빼고, 평일과 주말·공휴일의 변화값을 비교합니다. 월요일 시작 주를 단위로 재표본 추출을 4,000회 반복해 95% 구간을 구했습니다.";
    const methods = {
      ranking: `오전 07–10시, 저녁 17–20시의 양방향 대여를 집계했습니다. 평일과 주말·공휴일의 오전·저녁 네 조건마다 ${rankings.minimum}건 이상이고, 평일 우세 방향이 뒤집힌 조합을 비교했습니다. 각 요일의 전환 폭은 오전과 저녁의 정방향 비중 차이의 절댓값입니다. 평일 폭에서 주말·공휴일 폭을 뺀 값이 큰 순으로 상위 ${rankings.limit}개를 표시합니다. 동점은 해당 시간대 대여 건수 순입니다. 도로망 기준일은 ${rankingRoutes.snapshot.slice(0, 10)}입니다.`,
      direction: directionMethod,
      distance: "월·요일 유형·시간대·직선 거리대별로 출발 용도지역 비중과 도착 용도지역 비중을 곱해 기대 건수를 계산한 뒤 합산합니다. 거리 구간의 경계는 0.5, 1, 2, 4, 8km입니다.",
      season: "주거·상업·공업·녹지로 분류된 서로 다른 대여소의 이동을 계절 전체 일수로 나눴습니다. 겨울은 2025년 1·2·12월입니다.",
      roundtrip: `도로망 기준일은 ${cycling.snapshot.slice(0, 10)}입니다. 추정 주행거리는 도로 구간을 합산합니다. 평균 이용시간은 표시된 계절의 대여기록에서 계산했습니다.`,
    };

    function renderResults() {
      const period = chosenPeriod();
      const [a, b] = state.pair.map((i) => groups[i]);
      if (state.subject === "ranking") rankingPanel(state.selected, period);
      else if (state.subject === "direction") directionPanel(period, a, b);
      else if (state.subject === "distance") associationPanel(period, groups);
      else if (state.subject === "season") seasonPanel(stats.periods, a, b);
      else roundtripPanel(state.selected, period);
      $("method-copy").replaceChildren(node("p", methods[state.subject]),
        node("p", state.subject === "ranking"
          ? `2025년 대여기록 ${formatCount(stats.trips)}를 기준으로 대여소 번호·좌표·용도지역이 같은 기록을 연결했습니다. 상위 목록 안에서 대여소 이름과 자치구를 검색할 수 있습니다.`
          : `2025년 대여기록 ${formatCount(stats.trips)}를 바탕으로 대여소 위치의 법정 용도지역을 연결했습니다. 대여소 목록에는 지도에서 재생할 수 있는 조합을 표시합니다.`));
    }

    function select(row, zoom = false) {
      state.selected = row;
      for (const button of choiceList.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", String(button.dataset.route === row?.id));
      }
      if (zoom && window.matchMedia("(max-width: 570px)").matches && state.subject !== "roundtrip") {
        $("map-title").scrollIntoView({ block: "start" });
      }
      map.draw(visible, row, (next) => select(next, true), zoom);
      routePreview(row);
      if (state.subject === "roundtrip" || state.subject === "ranking") renderResults();
    }

    function renderList() {
      const term = state.search.trim().toLowerCase();
      visible = rows.filter(({ a, b }) => `${a.name} ${a.district} ${b.name} ${b.district}`.toLowerCase().includes(term));
      const current = visible.find((row) => row.id === state.selected?.id) ?? visible[0] ?? null;
      $("route-count").textContent = `${integer.format(visible.length)}쌍`;
      const coverage = $("ranking-coverage");
      coverage.hidden = state.subject !== "ranking";
      coverage.textContent = `조건 충족 ${integer.format(eligible)}쌍 · 상위 ${integer.format(rows.length)}쌍`;
      choiceList.replaceChildren(...visible.map((row) => {
        const ranked = row.rank !== undefined;
        const button = node("button", undefined, ranked ? "route-choice ranked" : "route-choice");
        button.type = "button";
        button.dataset.route = row.id;
        const name = node("strong", `${row.a.name} ↔ ${row.b.name}`);
        const area = row.a.district === row.b.district ? row.a.district : `${row.a.district}·${row.b.district}`;
        const sample = node("span", `${area} · ${formatCount(row.count)}`);
        if (ranked) {
          const names = node("span", undefined, "rank-stations");
          names.append(name, sample);
          button.append(node("span", `${row.rank}위`, "rank-index"), names, node("strong", `+${formatPoints(row.score)}`, "rank-score"));
        } else {
          button.append(name, sample);
        }
        button.addEventListener("click", () => select(row, true));
        return button;
      }));
      if (!visible.length) choiceList.append(node("p", "이 조건에 맞는 대여소 조합이 없습니다.", "empty-state"));
      select(current);
    }

    function refresh() {
      const [i, j] = state.pair;
      const period = chosenPeriod();
      const ranking = state.subject === "ranking";
      $("work-panes").classList.toggle("ranking-view", ranking);
      setPairOptions(ranking);
      periodOptions.value = state.period;
      for (const button of topics.children) button.setAttribute("aria-pressed", String(button.dataset.subject === state.subject));
      $("browse-route-title").textContent = ranking ? "대여소 순위" : "대여소 조합";
      $("map-context").textContent = `${pairOptions.selectedOptions[0].textContent} · ${period.label}`;
      if (ranking) {
        const list = rankings.periods[state.period][state.rankPair];
        eligible = list.eligible;
        rows = rankedCatalog(list.rows, rankings.stations, roads, links, state.period);
      } else {
        rows = catalog(period, seasonal, cycling, links);
      }
      map.overall();
      renderList();
      if (state.subject !== "roundtrip" && !ranking) renderResults();
    }

    pairOptions.addEventListener("change", () => {
      if (state.subject === "ranking") state.rankPair = pairOptions.value;
      else state.pair = pairOptions.value.split("-").map(Number);
      refresh();
    });
    periodOptions.addEventListener("change", () => { state.period = periodOptions.value; refresh(); });
    $("route-search").addEventListener("input", (event) => { state.search = event.target.value; renderList(); });
    refresh();
  }

  Promise.all([json("statistics.json"), json("../seasonal.json"), json("../cycling-routes.json"), json("geography.json?v=ranking-1"),
    json("direction-rankings.json"), json("ranking-routes.json")])
    .then(([stats, seasonal, cycling, geography, rankings, rankingRoutes]) => start(stats, seasonal, cycling, geography, rankings, rankingRoutes))
    .catch((error) => {
      console.error(error);
      $("work-panes").hidden = true;
      $("stat-status").hidden = false;
      $("stat-status").textContent = "통계를 불러오지 못했습니다. 새로고침해 주세요.";
    });
})();
