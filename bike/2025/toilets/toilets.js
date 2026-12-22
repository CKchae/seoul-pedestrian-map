"use strict";

function createToiletPicker(map, data, { exampleStation } = {}) {
  const el = id => document.getElementById(id);
  const number = new Intl.NumberFormat("ko-KR");
  const km = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
  const walkingSpeed = 4;
  const distance = metres => metres < 1000
    ? number.format(Math.round(metres)) + " m"
    : km.format(metres / 1000) + " km";
  function duration(route, speed) {
    const walking = route.access[0] + route.access[1];
    const seconds = Math.round(3.6 * (route.cycle / speed + walking / walkingSpeed));
    if (seconds === 0) return "1초 미만";
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return minutes === 0 ? remainder + "초" : minutes + "분" + (remainder ? " " + remainder + "초" : "");
  }

  const district = el("district");
  const search = el("search");
  const station = el("station");
  const speed = el("speed");
  const background = L.layerGroup();
  const selectedRoute = L.layerGroup();
  const layers = L.layerGroup([background, selectedRoute]);
  const label = text => {
    const span = document.createElement("span");
    span.textContent = text;
    return span;
  };
  const searchable = data.stations.map(s => [s.number, s.name, s.district].join(" ").toLowerCase());
  let active = -1;

  function setTimes() {
    el("speed-value").textContent = speed.value + " km/h";
    const route = data.stations[active]?.route;
    if (route) el("speed-time").textContent = duration(route, Number(speed.value));
  }

  function showStation(id) {
    active = id;
    selectedRoute.clearLayers();
    el("route-info").hidden = true;
    el("result-empty").hidden = false;
    if (id < 0) {
      el("result-empty").textContent = station.disabled
        ? "조건에 맞는 대여소가 없습니다."
        : "지도에서 대여소를 누르거나 목록에서 선택하세요.";
      return;
    }

    const s = data.stations[id];
    L.circleMarker(s.ll, { radius: 7, weight: 2, color: "#ccffff", fillColor: "#60e1e2", fillOpacity: 1 })
      .bindTooltip(label("출발 · " + s.name), { direction: "bottom" }).addTo(selectedRoute);
    if (!s.route) {
      el("result-empty").textContent = "이 대여소를 자전거 도로망에 연결하지 못했습니다.";
      map.setView(s.ll, 15, { animate: false });
      return;
    }

    const route = s.route;
    const target = data.toilets[route.toilet];
    if (route.line.length > 1) {
      L.polyline(route.line, { color: "#60e1e2", weight: 4, opacity: .96, interactive: false }).addTo(selectedRoute);
    }
    const connectors = [[s.ll, route.line[0]], [route.line.at(-1), target.ll]];
    L.polyline(connectors, { color: "#f8bb78", weight: 3, opacity: .95, dashArray: "5 6", interactive: false }).addTo(selectedRoute);
    L.circleMarker(target.ll, { radius: 8, weight: 2, color: "#ffd4eb", fillColor: "#fa67b8", fillOpacity: 1 })
      .bindTooltip(label("도착 · " + target.name), { direction: "top" }).addTo(selectedRoute);
    map.fitBounds(L.latLngBounds([s.ll, ...route.line, target.ll]), { padding: [40, 40], maxZoom: 16, animate: false });

    const walking = route.access[0] + route.access[1];
    el("toilet-name").textContent = target.name;
    el("toilet-address").textContent = target.address;
    el("toilet-address").hidden = !target.address;
    el("toilet-hours").textContent = target.category + (target.hours ? " · " + target.hours : " · 개방시간 미기재");
    el("distance").textContent = distance(route.cycle + walking);
    el("distance-split").textContent = "자전거 " + distance(route.cycle) + " · 도보 연결 " + distance(walking);
    for (const preset of [10, 15, 20]) el("time-" + preset).textContent = duration(route, preset);
    setTimes();
    el("route-info").hidden = false;
    el("result-empty").hidden = true;
  }

  function refreshChoices(preferred = active) {
    const query = search.value.trim().toLowerCase();
    const ids = [];
    for (const [id, s] of data.stations.entries()) {
      if ((!district.value || s.district === district.value) && searchable[id].includes(query)) ids.push(id);
    }
    const options = ids.map(id => {
      const { number, name, district } = data.stations[id];
      return new Option(number + " · " + name + " (" + district + ")", String(id));
    });
    if (!exampleStation || !ids.length) {
      options.unshift(new Option(ids.length ? "대여소 선택" : "검색 결과 없음", ""));
    }
    station.replaceChildren(...options);
    station.disabled = !ids.length;
    const firstMatch = (exampleStation || query) ? (ids[0] ?? -1) : -1;
    const next = ids.includes(preferred) ? preferred : firstMatch;
    station.value = next >= 0 ? String(next) : "";
    if (next !== active || next < 0) showStation(next);
  }

  const districts = [...new Set(data.stations.map(s => s.district))].sort((a, b) => a.localeCompare(b, "ko"));
  for (const name of districts) district.add(new Option(name, name));

  for (const [id, s] of data.stations.entries()) {
    L.circleMarker(s.ll, { radius: 3, stroke: false, fillColor: "#b4cadd", fillOpacity: .40 })
      .on("click", () => {
        district.value = s.district;
        search.value = "";
        refreshChoices(id);
      }).addTo(background);
  }

  const defaultStation = data.stations.findIndex(s => s.route && s.number === exampleStation);
  district.onchange = () => refreshChoices();
  search.oninput = () => refreshChoices();
  station.onchange = () => showStation(station.value === "" ? -1 : Number(station.value));
  speed.oninput = setTimes;
  refreshChoices(defaultStation);
  el("data-coverage").textContent =
    "좌표가 확인된 개방 화장실 " + number.format(data.sourceLocations) + "곳 중 " +
    number.format(data.connectedLocations) + "곳을 도로망에 연결했습니다. 자전거 도로망 기준일 " + data.networkDate + ".";
  return { show: () => layers.addTo(map), hide: () => layers.remove() };
}

async function openToiletPage() {
  const el = id => document.getElementById(id);
  try {
    const response = await fetch("routes.json?v=1");
    if (!response.ok) throw new Error("Missing toilet routes");
    const data = await response.json();
    el("interface").hidden = false;
    el("load-status").hidden = true;
    const map = L.map("toilet-map", { minZoom: 9, maxZoom: 18, scrollWheelZoom: false, preferCanvas: true, zoomControl: false });
    L.control.zoom({ position: "topright" }).addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    L.imageOverlay("../../seoul-atlas.webp", data.bounds).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('서울특별시 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>');
    const fitCity = () => map.fitBounds(data.bounds, { padding: [12, 12], animate: false });
    fitCity();
    el("map-home").onclick = fitCity;
    new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(map.getContainer());
    createToiletPicker(map, data, { exampleStation: "4753" }).show();
  } catch {
    el("load-status").hidden = false;
    el("load-status").textContent = "경로 자료를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
  }
}

if (document.getElementById("toilet-map")) openToiletPage();
