"use strict";

(() => {
  const element = (id) => document.getElementById(id);
  const modeButtons = [...document.querySelectorAll("[data-mode]")];
  const fmt = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 0 });
  const decimal = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 1 });
  const zones = {
    주거: { fill: "#37cbce", chip: "#277d89" },
    상업: { fill: "#fb61b5", chip: "#c24792" },
    공업: { fill: "#a680fa", chip: "#8766d6" },
    녹지: { fill: "#60c89b", chip: "#387f60" },
    기타: { fill: "#a6acc8", chip: "#626a86" },
    미분류: { fill: "#c2c9d7", chip: "#a6b0c0" },
  };
  const flows = {
    am: { title: "오전 · 주거 → 상업", color: "#62efec", hours: "07:00–10:00" },
    pm: { title: "저녁 · 상업 → 주거", color: "#fa74bd", hours: "17:00–20:00" },
  };
  const overviewLabels = new Set(["강서구", "은평구", "마포구", "종로구", "용산구", "노원구", "광진구", "강동구",
    "송파구", "강남구", "서초구", "관악구", "영등포구", "구로구"]);
  const message = element("map-message");
  let currentMode = "zones";

  async function readJSON(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error("Map asset failed to load");
    return response.json();
  }

  function text(tag, value, className) {
    const node = document.createElement(tag);
    node.textContent = value;
    if (className) node.className = className;
    return node;
  }

  function legend(items) {
    element("atlas-legend").replaceChildren(...items.map(([label, color, value]) => {
      const item = document.createElement("li");
      const swatch = document.createElement("span");
      swatch.style.background = color;
      swatch.setAttribute("aria-hidden", "true");
      item.append(swatch, document.createTextNode(label));
      if (value) item.append(text("b", value));
      return item;
    }));
  }

  function showDepartureRanks({groups, departures}, stations, locateStation) {
    const ranking = element("departure-ranking");
    const expanded = ranking.querySelector(".departure-group[open]");
    const openGroup = expanded?.dataset.group;
    const openView = expanded?.dataset.view;
    const openEntry = expanded?.querySelector(".departure-type[open]")?.dataset.type;
    const byGroup = new Map();
    for (const station of stations) {
      if (!byGroup.has(station.group)) byGroup.set(station.group, []);
      byGroup.get(station.group).push(station);
    }

    const totals = new Map(groups.map((group, index) => [group, departures[index]]));
    const rows = Object.entries(zones).filter(([group]) => group !== "미분류").map(([group, style]) => ({
      group,
      label: group === "기타" ? "기타·미분류" : group + "지역",
      color: style.chip,
      count: totals.get(group) + (group === "기타" ? totals.get("미분류") : 0),
    })).sort((a, b) => b.count - a.count);
    let rank = 0;
    ranking.replaceChildren(...rows.map(({group, label, color, count}, index) => {
      if (index === 0 || count !== rows[index - 1].count) rank = index + 1;
      const row = document.createElement("li");
      const swatch = text("span", "", "departure-swatch");
      swatch.style.background = color;
      swatch.setAttribute("aria-hidden", "true");
      const groupStations = byGroup.get(group);
      const canExpand = group !== "기타" && groupStations?.length;
      const header = document.createElement(canExpand ? "summary" : "div");
      header.className = "departure-row";
      header.append(text("small", rank + "위"), swatch, text("span", label), text("strong", fmt.format(count) + "건"));
      if (canExpand) {
        const details = document.createElement("details");
        details.className = "departure-group";
        details.name = "departure-groups";
        details.dataset.group = group;
        details.open = group === openGroup;
        details.append(header);
        setupDepartureBreakdown(details, groupStations, locateStation, details.open ? openView : undefined,
          details.open ? openEntry : undefined);
        row.append(details);
      } else row.append(header);
      return row;
    }));
  }

  function setupDepartureBreakdown(details, stations, locateStation, initialView = "district", openEntry) {
    const controls = document.createElement("div");
    controls.className = "departure-views";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "순위 기준");
    const panel = document.createElement("div");
    panel.className = "departure-breakdown";
    const views = new Map([
      ["district", "자치구별"],
      ["station", "대여소별"],
      ["type", "세부 용도지역"],
    ]);
    const buttons = new Map();
    for (const [view, label] of views) {
      const button = text("button", label);
      button.type = "button";
      button.onclick = () => render(view);
      buttons.set(view, button);
      controls.append(button);
    }
    details.append(controls, panel);

    function render(view, expandedEntry) {
      details.dataset.view = view;
      for (const [key, button] of buttons) button.setAttribute("aria-pressed", String(key === view));
      if (view === "station") {
        panel.replaceChildren(departureStationList(stations, locateStation));
        return;
      }
      const grouped = new Map();
      for (const station of stations) {
        const label = view === "district"
          ? station.district || "자치구 미분류"
          : station.names.join(" · ") || "세부 용도지역 미분류";
        if (!grouped.has(label)) grouped.set(label, {label, count: 0, stations: []});
        const entry = grouped.get(label);
        entry.count += station.departures;
        entry.stations.push(station);
      }
      const sorted = [...grouped.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko"));
      let rank = 0;
      panel.replaceChildren(...sorted.map((entry, index) => {
        if (index === 0 || entry.count !== sorted[index - 1].count) rank = index + 1;
        return departurePlaces(entry, rank, locateStation, entry.label === expandedEntry);
      }));
    }
    render(initialView, openEntry);
  }

  function departurePlaces({label, count, stations}, rank, locateStation, open) {
    const details = document.createElement("details");
    details.className = "departure-type";
    details.dataset.type = label;
    details.open = open;
    const summary = document.createElement("summary");
    summary.append(text("small", rank + "위"), text("span", label), text("strong", fmt.format(count) + "건"));
    details.append(summary);
    function showStations() {
      if (details.open && details.childElementCount === 1) details.append(departureStationList(stations, locateStation));
    }
    details.addEventListener("toggle", showStations);
    showStations();
    return details;
  }

  function departureStationList(stations, locateStation) {
    const block = document.createElement("div");
    block.className = "departure-stations";
    const list = document.createElement("ol");
    const more = text("button", "대여소 더 보기", "departure-more");
    more.type = "button";
    block.append(list, more);
    const ordered = [...stations].sort((a, b) => b.departures - a.departures || a.name.localeCompare(b.name, "ko"));
    let shown = 0;
    let rank = 0;
    function addStations() {
      const items = ordered.slice(shown, shown + 20).map((station, index) => {
        const position = shown + index;
        if (position === 0 || station.departures !== ordered[position - 1].departures) rank = position + 1;
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.append(text("small", rank + "위"), text("span", station.name),
          text("small", `${station.district} · ${fmt.format(station.departures)}건`));
        button.onclick = () => locateStation(station);
        item.append(button);
        return item;
      });
      list.append(...items);
      shown += items.length;
      more.hidden = shown === ordered.length;
    }
    more.onclick = addStations;
    addStations();
    return block;
  }

  function stationPopup(s) {
    const content = document.createElement("div");
    content.append(text("strong", `${s.number} · ${s.name}`),
      text("p", `${s.district} · ${s.names.join(" / ") || "용도지역 미분류"}`),
      text("p", `대여 ${fmt.format(s.departures)}건 · 반납 ${fmt.format(s.returns)}건`));
    return content;
  }

  function routePopup(caption, route, season) {
    const content = document.createElement("div");
    content.className = "route-popup";
    content.append(text("p", caption, "route-popup-period"),
      text("strong", `${route.origin} → ${route.destination}`, "route-popup-stations"));
    const stats = document.createElement("dl");
    const distance = text("dd", "불러오는 중", "route-popup-distance");
    distance.setAttribute("aria-live", "polite");
    stats.append(text("dt", "추정 주행거리"), distance,
      text("dt", season ? "계절 이용 건수" : "이용 건수"), text("dd", `${fmt.format(route.count)}건`));
    if (season) {
      const { origin, destination, meanMinutes } = route.trip;
      content.append(
        text("p", `대여 · ${origin.number} · ${origin.district} · ${origin.zones.join(" / ")}`, "route-popup-note"),
        text("p", `반납 · ${destination.number} · ${destination.district} · ${destination.zones.join(" / ")}`, "route-popup-note"));
      stats.append(text("dt", "하루 평균"), text("dd", `${decimal.format(route.count / season.days)}건`),
        text("dt", "평균 이용시간"), text("dd", meanMinutes === null ? "자료 없음" : `${decimal.format(meanMinutes)}분`));
    }
    content.append(stats);
    if (season && route.trip.durationCount > 0 && route.trip.durationCount < route.count) {
      content.append(text("p", `평균 이용시간은 기록이 있는 ${fmt.format(route.trip.durationCount)}건 기준`, "route-popup-note"));
    }
    const status = text("p", "", "route-popup-note");
    content.append(status);
    return { content, distance, status };
  }

  function createMap(atlas, od, image) {
    const map = L.map("atlas-map", { zoomControl: false, preferCanvas: true, scrollWheelZoom: false,
      minZoom: 9, maxZoom: 15, zoomSnap: .25, zoomDelta: .5, attributionControl: true });
    const player = createCyclingPlayer(map);
    const mapNode = element("atlas-map");
    const bounds = L.latLngBounds(atlas.bounds);
    const cityPadding = [15, 18];
    const stationLayer = L.layerGroup().addTo(map);
    const labelLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const routeRenderer = L.canvas({ padding: .3, tolerance: 6 });
    const reset = element("atlas-reset");
    const modeHelp = element("map-mode-help");
    const title = element("map-details-title");
    const stationDetail = element("station-detail");
    const day = element("atlas-day");
    const period = element("bike-period");
    const seasonPanel = element("atlas-seasonal");
    const toiletPanel = element("atlas-toilets");
    const sidebar = seasonPanel.closest(".atlas-side");
    const routeSummary = element("route-summary");
    let cyclingRequest;
    let routeZoomed = false;
    let seasonalRequest;
    let showSeason;
    let toiletRequest;
    let toiletPicker;
    const selection = () => od.months[period.value] ?? od;
    const stationRecords = atlas.stations.map(([number,name,district,lat,lon,group,names,departures,returns,months]) =>
      ({number,name,district,lat,lon,group,names,departures,returns,months}));
    let maxDepartures = 1;
    const boundsFit = () => {
      routeZoomed = false;
      map.fitBounds(bounds, { padding: cityPadding, animate: false });
    };
    function clearRide() {
      player.clear();
      routeSummary.hidden = true;
      routeSummary.replaceChildren();
    }

    L.imageOverlay(image.src, bounds, { interactive: false, alt: "서울 용도지역과 도로·수면 지도" }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution('브이월드 · 서울특별시 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>');
    L.control.zoom({position:"bottomright"}).addTo(map);
    L.control.scale({position:"bottomleft",imperial:false,maxWidth:115}).addTo(map);
    boundsFit();
    reset.disabled = false;
    reset.addEventListener("click", () => {
      clearRide();
      boundsFit();
      map.closePopup();
    });

    function drawLabels() {
      labelLayer.clearLayers();
      for (const {name,lat,lon} of atlas.labels) {
        if (map.getZoom() < 11.75 && !overviewLabels.has(name)) continue;
        const icon = L.divIcon({html: text("span",name),className:"district-name",
          iconSize:[54,16],iconAnchor:[27,8]});
        L.marker([lat,lon],{icon,interactive:false,keyboard:false,opacity:.75}).addTo(labelLayer);
      }
    }
    drawLabels();
    map.on("zoomend",drawLabels);

    let stationMarkers = [];
    function styleStation(s) {
      const zoomScale = Math.min(1.8, Math.max(.8, 1 + (map.getZoom() - 11) * .25));
      const byCount = currentMode === "stations";
      const radius = (byCount ? 1.7 + 6.2 * Math.sqrt(s.departures / maxDepartures) : 1.2) * zoomScale;
      return {radius,fillColor:zones[s.group]?.fill ?? zones.기타.fill,
        fillOpacity:byCount ? .73 : .48,stroke:byCount,color:"#161323",weight:.75,opacity:.85};
    }
    map.on("zoomend",() => {
      for (const [marker,s] of stationMarkers) {
        const style = styleStation(s);
        marker.setRadius(style.radius).setStyle(style);
      }
    });
    map.on("popupclose", () => { stationDetail.hidden = true; });

    function displayStations() {
      const month = period.value;
      const stations = month ? stationRecords.filter((s) => Object.hasOwn(s.months,month)).map((s) => ({
        ...s, departures:s.months[month][0], returns:s.months[month][1],
      })) : stationRecords;
      maxDepartures = Math.max(1,...stations.map((s) => s.departures));
      for (const s of stations) {
        const marker = L.circleMarker([s.lat,s.lon],styleStation(s)).addTo(stationLayer);
        marker.on("click",() => {
          marker.bindPopup(stationPopup(s),{autoPan:true}).openPopup();
          stationDetail.textContent = `${s.name} · 대여 ${fmt.format(s.departures)}건 · 반납 ${fmt.format(s.returns)}건`;
          stationDetail.hidden = false;
        });
        stationMarkers.push([marker,s]);
      }
      return stations;
    }

    function locateStation(station) {
      const [marker] = stationMarkers.find(([, record]) => station === record) ?? [];
      if (!marker) return;
      map.setView(marker.getLatLng(), Math.max(map.getZoom(), 13.5), {animate: false});
      marker.fire("click");
      mapNode.scrollIntoView({block: "nearest"});
    }

    function drawRoutes(routes, { list, color, dailyMax, season, caption, initialRoute }) {
      clearRide();
      routeLayer.clearLayers();
      if (routeZoomed) boundsFit();
      list.replaceChildren();
      if (!routes.length) return;

      const days = season?.days;
      const latLng = ([lon, lat]) => L.latLng(lat, lon);
      const paths = routes.map(({ from, to }) => [latLng(from), latLng(to)]);
      const weight = (route) => dailyMax ? 1.6 + 3.6 * Math.sqrt(route.count / days / dailyMax) : 2;
      const lines = [];
      const highlight = L.layerGroup().addTo(routeLayer);
      const rows = [];

      function select(index, roadPath) {
        highlight.clearLayers();
        const [start, end] = paths[index];
        const points = roadPath ?? paths[index];
        lines.forEach((line, i) => {
          const selected = i === index;
          line.setLatLngs(selected ? points : paths[i]);
          line.setStyle({
            opacity: selected ? 1 : roadPath ? .26 : dailyMax ? .62 : .37,
            weight: selected && roadPath ? 5 : weight(routes[i]) + (selected ? 2 : 0),
            dashArray: null,
          });
          rows[i].setAttribute("aria-pressed", String(selected));
        });
        if (roadPath) {
          L.polyline(roadPath, { color: "#0a0d16", weight: 8, interactive: false, renderer: routeRenderer }).addTo(highlight);
          L.polyline([[start, points[0]], [points.at(-1), end]], {
            color, weight: 2, opacity: .9, dashArray: "3 4", interactive: false, renderer: routeRenderer,
          }).addTo(highlight);
        }
        lines[index].bringToFront();
        L.circleMarker(start, { radius: 5, color, weight: 2, fillColor: "#0d1019",
          fillOpacity: 1, interactive: false, renderer: routeRenderer }).addTo(highlight);
        if (roadPath) L.circleMarker(end, { radius: 4, color, weight: 1.5, fillColor: "#0d1019",
          fillOpacity: 1, interactive: false, renderer: routeRenderer }).addTo(highlight);
        const origin = map.project(points.at(-2), 0);
        const destination = map.project(points.at(-1), 0);
        const angle = Math.atan2(destination.y - origin.y, destination.x - origin.x) * 180 / Math.PI;
        const arrow = document.createElement("span");
        arrow.className = "flow-arrow";
        arrow.style.setProperty("--arrow-color", color);
        arrow.style.transform = `rotate(${angle}deg)`;
        const icon = L.divIcon({ html: arrow, className: "", iconSize: [11, 10], iconAnchor: [11, 5] });
        L.marker(points.at(-1), { icon, interactive: false, keyboard: false }).addTo(highlight);
      }

      async function inspect(index, location) {
        const route = routes[index];
        const routeBounds = L.latLngBounds(paths[index]);
        clearRide();
        select(index);
        lines[index].closeTooltip();
        const { content, distance, status } = routePopup(caption, route, season);
        if (!location && !map.getBounds().contains(routeBounds)) {
          map.fitBounds(routeBounds, { padding: [48, 48], maxZoom: 13.25, animate: false });
          routeZoomed = true;
        }
        let popup;
        if (window.matchMedia("(max-width: 740px)").matches) {
          map.closePopup();
          routeSummary.replaceChildren(content);
          routeSummary.hidden = false;
          if (!location) mapNode.scrollIntoView({ block: "start" });
        } else {
          popup = L.popup({
            maxWidth: Math.min(280, map.getSize().x - 62), offset: [0, -43],
            autoPanPaddingTopLeft: [14, 58], autoPanPaddingBottomRight: [14, 75],
          }).setLatLng(location ?? routeBounds.getCenter()).setContent(content).openOn(map);
        }
        const stillSelected = () => popup ? map.hasLayer(popup) : content.parentNode === routeSummary;

        try {
          cyclingRequest ??= readJSON("cycling-routes.json").catch((error) => {
            cyclingRequest = undefined;
            throw error;
          });
          const data = await cyclingRequest;
          if (!stillSelected()) return;
          const key = [...route.from, ...route.to].map((value) => value.toFixed(6)).join(",");
          const estimate = data.routes[key];
          if (estimate) {
            const roadPath = estimate.coordinates.map(latLng);
            select(index, roadPath);
            distance.textContent = `${fmt.format(estimate.metres)}m`;
            const [startSnap, endSnap] = estimate.snapMetres;
            status.textContent = `OSM ${data.snapshot.slice(0, 10)} 기준 추정. 출발 ${fmt.format(startSnap)}m와 도착 ${fmt.format(endSnap)}m의 점선 연결 구간은 거리에서 제외했습니다.`;
            routeBounds.extend(L.latLngBounds(roadPath));
            let topPadding = 95;
            if (popup) {
              const north = roadPath.reduce((a, b) => a.lat > b.lat ? a : b);
              popup.setLatLng(north).update();
              topPadding = Math.min(map.getSize().y - 190, popup.getElement().offsetHeight + 102);
            }
            map.fitBounds(routeBounds, { paddingTopLeft: [45, topPadding], paddingBottomRight: [45, 75], maxZoom: 15, animate: false });
            routeZoomed = true;
            player.load(roadPath, color);
          } else {
            highlight.clearLayers();
            lines[index].setStyle({ opacity: .42, dashArray: "4 5" });
            distance.textContent = "연결 미확인";
            status.textContent = "두 대여소를 잇는 자전거 경로가 확인되지 않았습니다.";
          }
          popup?.update();
        } catch {
          if (stillSelected()) {
            distance.textContent = "불러오기 실패";
            status.textContent = "이동선을 다시 누르면 경로를 불러옵니다.";
            popup?.update();
          }
        }
      }
      routes.forEach((route, index) => {
        const label = `${route.origin} → ${route.destination}`;
        const amount = days ? `${decimal.format(route.count / days)}건/일` : `${fmt.format(route.count)}건`;
        const line = L.polyline(paths[index], { color, weight: weight(route), renderer: routeRenderer }).addTo(routeLayer);
        line.bindTooltip(text("span", `${label} · ${amount}`));
        line.on("click", (event) => inspect(index, event.latlng));
        lines.push(line);
        const item = document.createElement("li");
        const button = text("button", "");
        button.type = "button";
        button.append(text("span", label), text("b", amount));
        button.addEventListener("click", () => inspect(index));
        item.append(button);
        list.append(item);
        rows.push(button);
      });
      if (initialRoute === undefined) select(0);
      else inspect(initialRoute);
    }

    function renderFlow() {
      const mode = flows[currentMode];
      const routes = selection().flows[day.value + currentMode] ?? [];
      modeHelp.textContent = routes.length
        ? `${mode.hours} · 이동선을 누르면 추정 경로를 재생하고 주행거리를 볼 수 있습니다.`
        : "이 조건에서 표시할 이동이 없습니다.";
      drawRoutes(routes, { color: mode.color, list: element("atlas-flow-list"), caption: `${mode.title} · ${mode.hours}` });
    }

    function seasonalControls({ groups, seasons, routeLimit }) {
      const picker = element("season-picker");
      const matrix = element("season-matrix");
      const list = element("season-flow-list");
      const compare = element("season-comparison");
      const n = groups.length;
      const dailyMax = Math.max(1, ...seasons.flatMap((s) => s.cells.map((c) => c.count / s.days)));
      const routeMax = Math.max(1, ...seasons.flatMap((s) =>
        s.cells.flatMap((c) => c.routes.map((r) => r.count / s.days))));
      const request = new URLSearchParams(location.search);
      const linkedSeason = seasons.find((s) => s.id === request.get("season"));
      function linkedTrip(trip) {
        if (trip.origin.number !== request.get("from") || trip.destination.number !== request.get("to")) return false;
        const routeKey = [trip.origin.lon, trip.origin.lat, trip.destination.lon, trip.destination.lat]
          .map((value) => value.toFixed(6)).join(",");
        return routeKey === request.get("route");
      }
      const linkedCell = linkedSeason?.cells.findIndex((cell) => cell.routes.some(linkedTrip)) ?? -1;
      let season = linkedCell >= 0 ? linkedSeason : seasons[0];
      let chosenCell = linkedCell >= 0 ? linkedCell : undefined;
      let initialRoute = linkedCell >= 0 ? season.cells[linkedCell].routes.findIndex(linkedTrip) : undefined;

      function showPair(index) {
        const start = groups[Math.floor(index / n)];
        const end = groups[index % n];
        const cell = season.cells[index];
        element("season-all-lines").href = "flows/?" + new URLSearchParams({period: season.id, origin: start, destination: end, minimum: "1"});
        map.closePopup();
        for (const button of matrix.querySelectorAll("button")) {
          button.setAttribute("aria-pressed", String(Number(button.dataset.cell) === index));
        }
        element("season-pair").replaceChildren(text("strong", `${start} → ${end}`),
          text("span", `하루 평균 ${decimal.format(cell.count / season.days)}건 · 계절 합계 ${fmt.format(cell.count)}건`));
        const averages = seasons.map((s) => s.cells[index].count / s.days);
        const peak = Math.max(1, ...averages);
        compare.replaceChildren(...seasons.map((s, i) => {
          const row = text("li", "");
          const bar = text("span", "", "season-bar");
          const fill = text("i", "");
          fill.style.width = `${100 * averages[i] / peak}%`;
          bar.setAttribute("aria-hidden", "true");
          bar.append(fill);
          if (s === season) row.setAttribute("aria-current", "true");
          row.append(text("span", s.label), bar, text("b", `${decimal.format(averages[i])}건/일`));
          return row;
        }));
        element("season-routes-title").textContent = cell.routes.length
          ? `주요 대여소 간 이동 ${cell.routes.length}개`
          : "표시할 대여소 간 이동이 없습니다";
        element("season-route-help").hidden = !cell.routes.length;
        drawRoutes(cell.routes.map((trip) => ({
          from: [trip.origin.lon, trip.origin.lat], to: [trip.destination.lon, trip.destination.lat],
          origin: trip.origin.name, destination: trip.destination.name, count: trip.count, trip,
        })), { list, color: zones[start].fill, season, dailyMax: routeMax,
          caption: `${season.label} · ${start} → ${end}`, initialRoute });
        initialRoute = undefined;
      }

      function updateSeason() {
        for (const button of picker.children) button.setAttribute("aria-pressed", String(button.dataset.season === season.id));
        const months = season.id === "winter" ? season.months.join("·") : `${season.months[0]}–${season.months.at(-1)}`;
        element("season-coverage").textContent = `${season.label} ${months}월 · ${season.days}일`;
        const header = text("thead", "");
        const columnRow = text("tr", "");
        columnRow.append(text("th", ""));
        for (const group of groups) {
          const column = text("th", group);
          column.scope = "col";
          columnRow.append(column);
        }
        header.append(columnRow);
        const body = text("tbody", "");
        let busiest = 1;
        for (const [i, start] of groups.entries()) {
          const row = text("tr", "");
          const rowHeader = text("th", start);
          rowHeader.scope = "row";
          row.append(rowHeader);
          for (const [j, end] of groups.entries()) {
            const index = i * n + j;
            const count = season.cells[index].count;
            if (i !== j && count > season.cells[busiest].count) busiest = index;
            const average = count / season.days;
            const td = text("td", "");
            const button = text("button", fmt.format(average));
            button.type = "button";
            button.dataset.cell = index;
            button.style.setProperty("--cell-tone", `${6 + 38 * Math.sqrt(average / dailyMax)}%`);
            button.setAttribute("aria-label", `출발 ${start} · 도착 ${end} · 하루 평균 ${decimal.format(average)}건`);
            button.addEventListener("click", () => { chosenCell = index; showPair(index); });
            td.append(button);
            row.append(td);
          }
          body.append(row);
        }
        matrix.replaceChildren(header, body);
        showPair(chosenCell ?? busiest);
      }

      picker.replaceChildren(...seasons.map((s) => {
        const button = text("button", s.label);
        button.type = "button";
        button.dataset.season = s.id;
        button.addEventListener("click", () => { season = s; updateSeason(); });
        return button;
      }));
      element("season-method-limit").textContent = `지도에는 조합별 상위 ${routeLimit}개까지 표시합니다.`;
      return updateSeason;
    }

    async function renderSeasonal() {
      if (!showSeason) modeHelp.textContent = "계절별 이동을 불러오는 중입니다.";
      try {
        seasonalRequest ??= readJSON("seasonal.json").catch((error) => {
          seasonalRequest = undefined;
          throw error;
        });
        const data = await seasonalRequest;
        if (currentMode !== "seasonal") return;
        showSeason ??= seasonalControls(data);
        modeHelp.textContent = "밝은 칸일수록 하루 평균 이동이 많습니다. 칸을 누르면 주요 이동선이 표시됩니다.";
        seasonPanel.hidden = false;
        showSeason();
      } catch {
        if (currentMode === "seasonal") {
          modeHelp.textContent = "계절별 이동을 불러오지 못했습니다. 계절별 이동 버튼을 다시 눌러 주세요.";
        }
      }
    }

    async function renderToilets() {
      modeHelp.textContent = "화장실 경로를 불러오는 중입니다.";
      try {
        toiletRequest ??= readJSON("toilets/routes.json?v=1").catch((error) => {
          toiletRequest = undefined;
          throw error;
        });
        const routes = await toiletRequest;
        if (currentMode !== "toilets") return;
        toiletPicker ??= createToiletPicker(map, routes);
        toiletPicker.show();
        toiletPanel.hidden = false;
        modeHelp.textContent = "대여소를 고르면 가까운 개방 화장실까지의 추정 경로를 보여줍니다.";
      } catch {
        if (currentMode === "toilets") {
          modeHelp.textContent = "경로를 불러오지 못했습니다. 화장실 모드 버튼을 다시 눌러 주세요.";
        }
      }
    }

    function setMode(mode) {
      const leavingToilets = currentMode === "toilets" && mode !== "toilets";
      currentMode = mode;
      clearRide();
      map.closePopup();
      if (routeZoomed || leavingToilets) boundsFit();
      stationLayer.clearLayers();
      routeLayer.clearLayers();
      routeRenderer.remove();
      stationMarkers = [];
      stationDetail.hidden = true;
      for (const button of modeButtons) button.setAttribute("aria-pressed",String(button.dataset.mode===mode));
      mapNode.classList.toggle("atlas-dim",mode!=="zones");
      element("atlas-legend").hidden = mode === "seasonal" || mode === "toilets" || mode === "stations";
      element("atlas-departures").hidden = mode !== "stations";
      seasonPanel.hidden = true;
      toiletPanel.hidden = true;
      if (leavingToilets) toiletPicker?.hide();
      sidebar.classList.toggle("is-seasonal", mode === "seasonal");
      sidebar.classList.toggle("is-toilets", mode === "toilets");
      if (leavingToilets || mode === "toilets") toiletPanel.parentElement.scrollTop = 0;
      element("atlas-flow").hidden = !flows[mode];
      if (mode === "seasonal") {
        title.textContent = "계절별 용도지역 이동";
        boundsFit();
        renderSeasonal();
      } else if (mode === "toilets") {
        title.textContent = "화장실까지 몇 분?";
        renderToilets();
      } else if (mode === "zones" || mode === "stations") {
        title.textContent = mode==="zones" ? "용도지역 범례" : "선택 기간 대여 건수";
        modeHelp.textContent = mode==="zones"
          ? "대여소를 선택하면 용도지역과 이용 건수를 볼 수 있습니다."
          : "대여 건수가 많을수록 원이 큽니다. 순위는 선택 기간의 서울 전체 출발 대여 건수 기준입니다.";
        const selected = selection();
        const stations = displayStations();
        if (mode === "stations") showDepartureRanks(selected, stations, locateStation);
        else {
          const counts = new Map(selected.groups.map((group,i)=>[group,selected.stations[i]]));
          legend(Object.entries(zones).filter(([key])=>key!=="미분류").map(([key,style]) => {
            const other = key === "기타";
            const count = counts.get(key) + (other ? counts.get("미분류") : 0);
            return [other ? "기타·미분류" : key + "지역", style.chip, fmt.format(count) + "곳"];
          }));
        }
      } else {
        title.textContent = flows[mode].title;
        legend([[day.value==="work"?"평일 이동":"주말·공휴일 이동", flows[mode].color]]);
        renderFlow();
      }
    }
    day.addEventListener("change",() => setMode(currentMode));
    period.addEventListener("change",() => {
      if (currentMode !== "seasonal" && currentMode !== "toilets") setMode(currentMode);
    });
    for (const button of modeButtons) {
      button.disabled = false;
      button.addEventListener("click",() => {
        const mode = button.dataset.mode;
        if (mode === "toilets" && location.hash !== "#toilets") history.replaceState(null, "", "#toilets");
        if (mode !== "toilets" && location.hash === "#toilets") {
          history.replaceState(null, "", mode === "seasonal" ? "#seasonal" : "#atlas");
        }
        setMode(mode);
      });
    }
    const linkedModes = new Map([["#seasonal", "seasonal"], ["#toilets", "toilets"]]);
    for (const [hash, mode] of linkedModes) {
      document.querySelector('a[href="' + hash + '"]').addEventListener("click", (event) => {
        event.preventDefault();
        if (location.hash !== hash) history.pushState(null, "", hash);
        setMode(mode);
        element("atlas").scrollIntoView({ block: "start" });
      });
    }
    window.addEventListener("hashchange", () => {
      const mode = linkedModes.get(location.hash);
      if (mode) setMode(mode);
      else if (currentMode === "toilets" && (!location.hash || location.hash === "#atlas")) setMode("zones");
    });
    setMode(linkedModes.get(location.hash) ?? "zones");
    message.hidden = true;
  }

  const image = new Image();
  image.src = "../seoul-atlas.webp";
  Promise.all([readJSON("atlas.json"), readJSON("zoning.json"),image.decode()])
    .then(([atlas,od])=>createMap(atlas,od,image))
    .catch(() => { message.textContent = "지도를 불러오지 못했습니다. 페이지를 새로고침해 주세요."; });
})();
