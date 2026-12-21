"use strict";
(async () => {
  const el = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const read = async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path);
    return response;
  };
  const data = await read("flows.json?v=2").then((r) => r.json());
  const periodFilter = el("period");
  const originFilter = el("origin-zone");
  const destinationFilter = el("destination-zone");
  const minimumFilter = el("minimum");
  const directionFilter = el("direction");
  const params = new URLSearchParams(window.location.search);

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
  setInitial(periodFilter, "period", "winter");
  setInitial(originFilter, "origin", "주거");
  setInitial(destinationFilter, "destination", "주거");
  setInitial(minimumFilter, "minimum", "1");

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
  let flows;
  let selected = -1;
  let activeStations = new Set();
  let bands = [[], [], [], []];
  let frame;
  let request = 0;
  const colors = ["#51d7dc", "#63dddf", "#8df4f1", "#dcfffa"];
  const widths = [.5, .7, 1.05, 1.65];

  function draw() {
    const { x: w, y: h } = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    const points = stations.map((position) => map.latLngToContainerPoint(position));

    bands.forEach((band, index) => {
      ctx.globalAlpha = selected >= 0 ? .66 : [.08, .14, .24, .52][index];
      ctx.strokeStyle = colors[index];
      ctx.lineWidth = widths[index];
      for (let i = 0; i < band.length; i += 8000) {
        ctx.beginPath();
        for (let j = i; j < Math.min(i + 8000, band.length); j += 2) {
          const p = points[band[j]], q = points[band[j + 1]];
          if ((p.x < 0 && q.x < 0) || (p.x > w && q.x > w) ||
              (p.y < 0 && q.y < 0) || (p.y > h && q.y > h)) continue;
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
        }
        ctx.stroke();
      }
    });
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
    url.searchParams.set("origin", originFilter.value);
    url.searchParams.set("destination", destinationFilter.value);
    url.searchParams.set("minimum", minimumFilter.value);
    history.replaceState(null, "", url);
  }

  function applyFilters() {
    syncURL();
    if (!flows) return;
    const period = data.periods[periodFilter.value];
    const origin = originFilter.value, destination = destinationFilter.value;
    const minimum = Number(minimumFilter.value);
    const direction = directionFilter.value;
    if (selected < 0) activeStations = new Set();
    bands = [[], [], [], []];
    let pairs = 0, rides = 0;
    for (let i = 0; i < flows.length; i += 2) {
      const n = flows[i + 1];
      if (n < minimum) break;
      const a = Math.floor(flows[i] / size), b = flows[i] % size;
      if ((origin !== "all" && groups[a] !== origin) || (destination !== "all" && groups[b] !== destination)) continue;
      if (selected < 0) {
        activeStations.add(a);
        activeStations.add(b);
      } else if (!((direction !== "in" && a === selected) || (direction !== "out" && b === selected))) {
        continue;
      }
      pairs++;
      rides += n;
      bands[n >= 1000 ? 3 : n >= 100 ? 2 : n >= 10 ? 1 : 0].push(a, b);
    }
    const place = selected < 0 ? "서울 전체" : data.stations[selected].name;
    const zones = (origin === "all" ? "전체" : origin) + " → " + (destination === "all" ? "전체" : destination);
    el("status").textContent = [place, period.label, zones, "방향별 " + fmt.format(pairs) + "개", fmt.format(rides) + "건"].join(" · ");
    el("direction").disabled = el("clear").disabled = selected < 0;
    schedule();
  }

  async function loadPeriod() {
    const current = ++request;
    const id = periodFilter.value;
    const period = data.periods[id];
    flows = undefined;
    selected = -1;
    activeStations = new Set();
    bands = [[], [], [], []];
    el("direction").disabled = el("clear").disabled = true;
    el("status").textContent = period.label + " 이동선을 불러오는 중입니다.";
    schedule();
    syncURL();
    try {
      if (!buffers.has(id)) {
        const pending = read(period.file).then((r) => r.arrayBuffer()).then((buffer) => {
          const records = new Uint32Array(buffer);
          if (records.length !== 2 * period.pairs) throw new Error("Incomplete flows");
          return records;
        }).catch((error) => {
          buffers.delete(id);
          throw error;
        });
        buffers.set(id, pending);
      }
      const records = await buffers.get(id);
      if (current !== request) return;
      flows = records;
      el("coverage").textContent = period.label + "의 위치가 확인된 서로 다른 대여소 간 이동 " +
        fmt.format(period.included) + "건을 집계했습니다. 반대 방향은 따로 집계하지만 지도에서 직선이 서로 겹칩니다. 굵고 밝은 선일수록 대여가 많습니다.";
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

  periodFilter.onchange = loadPeriod;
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
  await loadPeriod();
})().catch(() => {
  document.getElementById("status").textContent = "이동선을 불러오지 못했습니다. 새로고침해 주세요.";
});
