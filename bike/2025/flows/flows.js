"use strict";
(async () => {
  const el = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const percent = new Intl.NumberFormat("ko-KR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const read = async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path);
    return response;
  };
  const params = new URLSearchParams(window.location.search);
  const requestedTime = params.get("time");
  const comparison = requestedTime === "am" || requestedTime === "pm";
  const timeLabels = { am: "오전 07–10시", pm: "저녁 17–20시" };
  const timeBands = comparison ? Object.keys(timeLabels) : ["all"];
  let timeBand = comparison ? requestedTime : "all";
  const pairsByName = {
    commerce: { group: "상업", asset: "residential-commercial" },
    industry: { group: "공업", asset: "residential-industrial" },
  };
  const [data, morningData, eveningData] = await Promise.all([
    read("flows.json?v=2").then((r) => r.json()),
    comparison ? read("am-flows.json").then((r) => r.json()) : null,
    comparison ? read("pm-flows.json").then((r) => r.json()) : null,
  ]);
  const comparisonData = { am: morningData, pm: eveningData };
  const periodFilter = el("period");
  const originFilter = el("origin-zone");
  const destinationFilter = el("destination-zone");
  const pairFilter = el("am-pair");
  const dayFilter = el("am-day");
  const minimumFilter = el("minimum");
  const directionFilter = el("direction");

  for (const [id, period] of Object.entries(data.periods)) {
    const label = id === "annual" ? period.label : period.label + " · " + period.months.join("·") + "월";
    periodFilter.add(new Option(label, id));
  }
  for (const select of [originFilter, destinationFilter]) {
    select.add(new Option("전체", "all"));
    for (const group of data.groups) select.add(new Option(group, group));
  }
  function setInitial(select, name, fallback) {
    const requested = params.get(name);
    select.value = Array.from(select.options).some((option) => option.value === requested) ? requested : fallback;
  }
  setInitial(periodFilter, "period", comparison ? "annual" : "winter");
  setInitial(originFilter, "origin", "주거");
  setInitial(destinationFilter, "destination", "주거");
  setInitial(pairFilter, "pair", "commerce");
  setInitial(dayFilter, "day", "all");
  setInitial(minimumFilter, "minimum", "1");

  if (comparison) {
    for (const id of ["origin-control", "destination-control", "time-comparison-link"]) el(id).hidden = true;
    for (const id of ["pair-control", "day-control", "flow-legend", "all-hours-link"]) el(id).hidden = false;
    el("flow-title").textContent = "서울 전역 오전·저녁 양방향 이동선";
    el("flow-intro").textContent = "표의 시간대를 누르면 지도에 해당 시간대의 직선 이동선이 표시됩니다. 대여 시작 시각 기준으로 오전 7시부터 10시 미만, 저녁 17시부터 20시 미만을 비교합니다.";
    document.title = "서울 따릉이 | 오전·저녁 양방향 이동선";
  }

  const map = L.map("flow-map", { minZoom: 9, maxZoom: 16, scrollWheelZoom: false });
  L.imageOverlay("../../seoul-atlas.webp", data.bounds, { className: "flow-basemap" }).addTo(map);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('서울시 · 브이월드 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>');
  const fit = () => map.fitBounds(data.bounds, { padding: [12, 12], animate: false });
  fit();

  const canvas = el("flow-layer");
  const ctx = canvas.getContext("2d");
  const stations = data.stations.map((s) => L.latLng(s.lat, s.lon));
  const groups = data.stations.map((s) => s.group);
  const size = stations.length;
  const buffers = new Map();
  let recordsByTime;
  let selected = -1;
  let activeStations = new Set();
  const emptyBands = () => Array.from({ length: comparison ? 8 : 4 }, () => []);
  let bands = emptyBands();
  let frame;
  let request = 0;
  const colors = ["#51d7dc", "#63dddf", "#8df4f1", "#dcfffa"];
  const widths = [.5, .7, 1.05, 1.65];
  const drawOrder = comparison ? [0, 4, 1, 5, 2, 6, 3, 7] : [0, 1, 2, 3];
  const opacities = comparison ? [.11, .20, .38, .70] : [.08, .14, .24, .52];

  function draw() {
    const { x: w, y: h } = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    const points = stations.map((position) => map.latLngToContainerPoint(position));

    for (const index of drawOrder) {
      const band = bands[index];
      const intensity = index % 4;
      ctx.globalAlpha = selected >= 0 ? .66 : opacities[intensity];
      ctx.strokeStyle = comparison ? (index >= 4 ? "#fa67b8" : "#60e1e2") : colors[intensity];
      ctx.lineWidth = widths[intensity];
      for (let i = 0; i < band.length; i += 8000) {
        ctx.beginPath();
        for (let j = i; j < Math.min(i + 8000, band.length); j += 2) {
          const p = points[band[j]], q = points[band[j + 1]];
          if ((p.x < 0 && q.x < 0) || (p.x > w && q.x > w) ||
              (p.y < 0 && q.y < 0) || (p.y > h && q.y > h)) continue;
          // Reversing the segment also reverses the perpendicular offset.
          let offsetX = 0, offsetY = 0;
          if (comparison) {
            const dx = q.x - p.x, dy = q.y - p.y;
            const length = Math.hypot(dx, dy);
            if (length) {
              offsetX = -1.5 * dy / length;
              offsetY = 1.5 * dx / length;
            }
          }
          ctx.moveTo(p.x + offsetX, p.y + offsetY);
          ctx.lineTo(q.x + offsetX, q.y + offsetY);
        }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = .5;
    ctx.fillStyle = "#d5f8ff";
    ctx.beginPath();
    for (const id of activeStations) {
      const p = points[id];
      ctx.rect(p.x - 1, p.y - 1, 2, 2);
    }
    ctx.fill();
    if (selected >= 0) {
      const p = points[selected];
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fa67b8";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  function schedule() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }

  function syncURL() {
    const url = new URL(window.location.href);
    url.searchParams.set("period", periodFilter.value);
    if (comparison) {
      url.searchParams.set("time", timeBand);
      url.searchParams.set("pair", pairFilter.value);
      url.searchParams.set("day", dayFilter.value);
      url.searchParams.delete("origin");
      url.searchParams.delete("destination");
      for (const band of timeBands) el("time-" + band).setAttribute("aria-pressed", String(band === timeBand));
    } else {
      url.searchParams.set("origin", originFilter.value);
      url.searchParams.set("destination", destinationFilter.value);
      const zones = [originFilter.value, destinationFilter.value];
      el("time-comparison-link").href = "./?" + new URLSearchParams({
        time: "am", day: "all", pair: zones.includes("주거") && zones.includes("공업") ? "industry" : "commerce",
        period: periodFilter.value, minimum: minimumFilter.value,
      });
    }
    url.searchParams.set("minimum", minimumFilter.value);
    history.replaceState(null, "", url);
  }

  function countFlows(flows, { origin, destination, minimum, direction, paint }) {
    let forwardRides = 0, reverseRides = 0;
    let pairs = 0;
    for (let i = 0; i < flows.length; i += 2) {
      const n = flows[i + 1];
      if (n < minimum) break;
      const a = Math.floor(flows[i] / size), b = flows[i] % size;
      const reverse = comparison && groups[a] === destination && groups[b] === origin;
      if (!reverse && ((origin !== "all" && groups[a] !== origin) ||
          (destination !== "all" && groups[b] !== destination))) continue;
      if (paint) {
        activeStations.add(a);
        activeStations.add(b);
      }
      if (selected >= 0 && !((direction !== "in" && a === selected) || (direction !== "out" && b === selected))) continue;
      pairs++;
      if (reverse) reverseRides += n;
      else forwardRides += n;
      if (paint) {
        const intensity = n >= 1000 ? 3 : n >= 100 ? 2 : n >= 10 ? 1 : 0;
        bands[intensity + (reverse ? 4 : 0)].push(a, b);
      }
    }
    return { pairs, forwardRides, reverseRides };
  }

  function renderComparison(band, counts) {
    const total = counts ? counts.forwardRides + counts.reverseRides : 0;
    for (const [label, property] of [["forward", "forwardRides"], ["reverse", "reverseRides"]]) {
      const count = counts?.[property];
      el(band + "-" + label + "-count").textContent = count === undefined ? "–" : fmt.format(count) + "건";
      el(band + "-" + label + "-share").textContent = total ? percent.format(count / total) : "–";
    }
  }

  function applyFilters() {
    syncURL();
    if (!recordsByTime) return;
    const period = data.periods[periodFilter.value];
    const origin = comparison ? "주거" : originFilter.value;
    const destination = comparison ? pairsByName[pairFilter.value].group : destinationFilter.value;
    const minimum = Number(minimumFilter.value);
    const direction = directionFilter.value;
    activeStations = new Set();
    bands = emptyBands();
    let mapCounts;
    for (const band of timeBands) {
      const paint = band === timeBand;
      const counts = countFlows(recordsByTime[band], { origin, destination, minimum, direction, paint });
      if (paint) mapCounts = counts;
      if (comparison) renderComparison(band, counts);
    }
    const place = selected < 0 ? "서울 전체" : data.stations[selected].name;
    const zones = originFilter.selectedOptions[0].text + " → " + destinationFilter.selectedOptions[0].text;
    const context = comparison ? [dayFilter.selectedOptions[0].text, timeLabels[timeBand], "주거 ↔ " + destination] : [zones];
    const { pairs, forwardRides, reverseRides } = mapCounts;
    el("status").textContent = [place, period.label, ...context, "방향별 " + fmt.format(pairs) + "개", fmt.format(forwardRides + reverseRides) + "건"].join(" · ");
    el("direction").disabled = el("clear").disabled = selected < 0;
    schedule();
  }

  async function loadPeriod() {
    const current = ++request;
    const id = periodFilter.value;
    const period = data.periods[id];
    const pair = pairsByName[pairFilter.value];
    recordsByTime = undefined;
    selected = -1;
    activeStations = new Set();
    bands = emptyBands();
    if (comparison) {
      el("forward-label").textContent = "주거 → " + pair.group;
      el("reverse-label").textContent = pair.group + " → 주거";
      for (const band of timeBands) renderComparison(band);
    }
    el("direction").disabled = el("clear").disabled = true;
    el("status").textContent = period.label + " 이동선을 불러오는 중입니다.";
    schedule();
    syncURL();
    try {
      const entries = await Promise.all(timeBands.map(async (band) => {
        const dataset = comparison
          ? comparisonData[band][id === "annual" ? "all" : id]?.[dayFilter.value]?.[pair.asset]
          : period;
        if (!dataset) throw new Error("Missing flows dataset");
        if (!buffers.has(dataset.file)) {
          const pending = read(dataset.file).then((r) => r.arrayBuffer()).then((buffer) => {
            const records = new Uint32Array(buffer);
            if (records.length !== 2 * dataset.pairs) throw new Error("Incomplete flows");
            return records;
          }).catch((error) => {
            buffers.delete(dataset.file);
            throw error;
          });
          buffers.set(dataset.file, pending);
        }
        return [band, await buffers.get(dataset.file)];
      }));
      if (current !== request) return;
      recordsByTime = Object.fromEntries(entries);
      el("coverage").textContent = comparison
        ? "지도는 선택한 시간대의 대여·반납 대여소를 직선으로 잇습니다. 양방향 선은 조금 띄워 표시하며, 굵고 밝은 선일수록 대여가 많습니다."
        : period.label + "의 위치가 확인된 서로 다른 대여소 간 이동 " + fmt.format(period.included) +
          "건을 집계했습니다. 반대 방향은 따로 집계하지만 지도에서 직선이 서로 겹칩니다. 굵고 밝은 선일수록 대여가 많습니다.";
      applyFilters();
    } catch {
      if (current === request) el("status").textContent = period.label + " 이동선을 불러오지 못했습니다. 기간을 다시 고르거나 새로고침해 주세요.";
    }
  }

  map.on("move resize", schedule);
  map.on("click", (e) => {
    let closest = 10;
    for (const i of activeStations) {
      const distance = e.containerPoint.distanceTo(map.latLngToContainerPoint(stations[i]));
      if (distance < closest) {
        closest = distance;
        selected = i;
      }
    }
    if (closest < 10) applyFilters();
  });

  periodFilter.onchange = pairFilter.onchange = dayFilter.onchange = loadPeriod;
  if (comparison) {
    for (const band of timeBands) {
      el("time-" + band).onclick = () => {
        timeBand = band;
        applyFilters();
      };
    }
  }
  for (const filter of [originFilter, destinationFilter, minimumFilter]) {
    filter.onchange = () => {
      selected = -1;
      applyFilters();
    };
  }
  directionFilter.onchange = applyFilters;
  el("clear").onclick = () => { selected = -1; applyFilters(); };
  el("reset").onclick = fit;
  periodFilter.disabled = originFilter.disabled = destinationFilter.disabled = minimumFilter.disabled = el("reset").disabled = false;
  pairFilter.disabled = dayFilter.disabled = !comparison;
  await loadPeriod();
})().catch(() => {
  document.getElementById("status").textContent = "이동선을 불러오지 못했습니다. 새로고침해 주세요.";
});
