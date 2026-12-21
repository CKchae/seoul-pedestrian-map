"use strict";

(() => {
  const element = (id) => document.getElementById(id);
  const modeButtons = [...document.querySelectorAll("[data-mode]")];
  const fmt = new Intl.NumberFormat("ko-KR");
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

  function stationPopup(s) {
    const content = document.createElement("div");
    content.append(text("strong", `${s.number} · ${s.name}`),
      text("p", `${s.district} · ${s.names.join(" / ") || "용도지역 미분류"}`),
      text("p", `대여 ${fmt.format(s.departures)}건 · 반납 ${fmt.format(s.returns)}건`));
    return content;
  }

  function createMap(atlas, od, image) {
    const map = L.map("atlas-map", { zoomControl: false, preferCanvas: true, scrollWheelZoom: false,
      minZoom: 9, maxZoom: 15, zoomSnap: .25, zoomDelta: .5, attributionControl: true });
    const mapNode = element("atlas-map");
    const bounds = L.latLngBounds(atlas.bounds);
    const cityPadding = [15, 18];
    const stationLayer = L.layerGroup().addTo(map);
    const labelLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const reset = element("atlas-reset");
    const modeHelp = element("map-mode-help");
    const title = element("map-details-title");
    const stationDetail = element("station-detail");
    const day = element("atlas-day");
    const period = element("bike-period");
    const selection = () => od.months[period.value] ?? od;
    const stationRecords = atlas.stations.map(([number,name,district,lat,lon,group,names,departures,returns,months]) =>
      ({number,name,district,lat,lon,group,names,departures,returns,months}));
    let maxDepartures = 1;
    const boundsFit = () => map.fitBounds(bounds, { padding: cityPadding, animate: false });

    L.imageOverlay(image.src, bounds, { interactive: false, alt: "서울 용도지역과 도로·수면 지도" }).addTo(map);
    map.attributionControl.setPrefix(false);
    map.attributionControl.addAttribution("브이월드 · 서울특별시 · © OpenStreetMap contributors");
    L.control.zoom({position:"bottomright"}).addTo(map);
    L.control.scale({position:"bottomleft",imperial:false,maxWidth:115}).addTo(map);
    boundsFit();
    reset.disabled = false;
    reset.addEventListener("click", () => {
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
    }

    function renderFlow() {
      routeLayer.clearLayers();
      const mode = flows[currentMode];
      const routes = selection().flows[day.value+currentMode] ?? [];
      const list = element("atlas-flow-list");
      list.replaceChildren();
      if (!routes.length) {
        modeHelp.textContent = "이 조건에서 표시할 이동이 없습니다.";
        return;
      }
      modeHelp.textContent = `${mode.hours} · 상위 ${routes.length}개 대여·반납 대여소 조합. 선은 두 대여소를 연결한 직선입니다.`;
      const lines = [];
      const highlight = L.layerGroup().addTo(routeLayer);
      const rows = [];
      function select(index, reveal) {
        highlight.clearLayers();
        const focused = routes[index];
        const points = [focused.from,focused.to].map(([lon,lat])=>L.latLng(lat,lon));
        lines.forEach((line,i) => {
          line.setStyle({opacity:i===index ? .95 : .37,weight:i===index?4:2});
          rows[i].setAttribute("aria-pressed",String(i===index));
        });
        lines[index].bringToFront();
        L.circleMarker(points[0],{radius:5,color:mode.color,weight:2,fillColor:"#0d1019",
          fillOpacity:1,interactive:false}).addTo(highlight);
        const origin = map.project(points[0],0);
        const destination = map.project(points[1],0);
        const angle = Math.atan2(destination.y-origin.y,destination.x-origin.x)*180/Math.PI;
        const arrow = document.createElement("span");
        arrow.style.cssText = `display:block;width:0;height:0;border:7px solid transparent;border-left:12px solid ${mode.color};transform:rotate(${angle}deg)`;
        const icon = L.divIcon({html:arrow,className:"",iconSize:[19,14],iconAnchor:[18,7]});
        L.marker(points[1],{icon,interactive:false,keyboard:false}).addTo(highlight);
        if (reveal && !map.getBounds().contains(L.latLngBounds(points))) {
          map.fitBounds(points,{padding:[56,56],maxZoom:13.25,animate:false});
        }
      }
      routes.forEach((route,index) => {
        const points = [route.from,route.to].map(([lon,lat])=>[lat,lon]);
        const line = L.polyline(points,{color:mode.color,opacity:.37,weight:2}).addTo(routeLayer);
        line.bindTooltip(text("span",`${route.origin} → ${route.destination} · ${fmt.format(route.count)}건`));
        line.on("click",()=>select(index,false));
        lines.push(line);
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type="button";
        button.append(text("span",`${route.origin} → ${route.destination}`),text("b",`${fmt.format(route.count)}건`));
        button.addEventListener("click",()=>select(index,true));
        item.append(button);
        list.append(item);
        rows.push(button);
      });
      select(0,false);
    }

    function setMode(mode) {
      currentMode = mode;
      map.closePopup();
      stationLayer.clearLayers();
      routeLayer.clearLayers();
      stationMarkers = [];
      stationDetail.hidden = true;
      for (const button of modeButtons) button.setAttribute("aria-pressed",String(button.dataset.mode===mode));
      mapNode.classList.toggle("atlas-dim",mode!=="zones");
      element("atlas-flow").hidden = !flows[mode];
      if (mode === "zones" || mode === "stations") {
        title.textContent = mode==="zones" ? "용도지역 범례" : "선택 기간 대여 건수";
        modeHelp.textContent = mode==="zones"
          ? "대여소를 선택하면 용도지역과 이용 건수를 볼 수 있습니다."
          : "대여 건수가 많을수록 원이 커집니다.";
        const selected = selection();
        const counts = new Map(selected.groups.map((group,i)=>[group,selected.stations[i]]));
        legend(Object.entries(zones).filter(([key])=>key!=="미분류").map(([key,style]) => {
          const other = key === "기타";
          const count = counts.get(key) + (other ? counts.get("미분류") : 0);
          return [other ? "기타·미분류" : key + "지역", style.chip, fmt.format(count) + "곳"];
        }));
        displayStations();
      } else {
        title.textContent = flows[mode].title;
        legend([[day.value==="work"?"평일 이동":"주말·공휴일 이동", flows[mode].color]]);
        renderFlow();
      }
    }
    day.addEventListener("change",() => setMode(currentMode));
    period.addEventListener("change",() => setMode(currentMode));
    for (const button of modeButtons) {
      button.disabled = false;
      button.addEventListener("click",() => setMode(button.dataset.mode));
    }
    setMode("zones");
    message.hidden = true;
  }

  const image = new Image();
  image.src = "../seoul-atlas.webp";
  Promise.all([readJSON("atlas.json"), readJSON("zoning.json"),image.decode()])
    .then(([atlas,od])=>createMap(atlas,od,image))
    .catch(() => { message.textContent = "지도를 불러오지 못했습니다. 페이지를 새로고침해 주세요."; });
})();
