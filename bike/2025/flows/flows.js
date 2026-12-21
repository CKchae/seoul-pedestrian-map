"use strict";
(async () => {
  const el = (id) => document.getElementById(id);
  const fmt = new Intl.NumberFormat("ko-KR");
  const read = async (path) => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path);
    return response;
  };
  const [data, buf] = await Promise.all([
    read("flows.json").then((r) => r.json()), read("flows.bin").then((r) => r.arrayBuffer()),
  ]);
  const flows = new Uint32Array(buf);
  if (flows.length !== 2 * data.pairs) throw new Error("Incomplete flows");
  const map = L.map("flow-map", { minZoom: 9, maxZoom: 16, scrollWheelZoom: false });
  L.imageOverlay("../../seoul-atlas.webp", data.bounds, {className:"flow-basemap"}).addTo(map);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('서울시 · 브이월드 · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>');
  const fit = () => map.fitBounds(data.bounds, {padding:[12,12], animate:false});
  fit();
  const canvas = el("flow-layer");
  const ctx = canvas.getContext("2d");
  const stations = data.stations.map((s) => L.latLng(s.lat,s.lon));
  const size = stations.length;
  let selected = -1;
  let points = [];
  let frame;
  const colors = ["#51d7dc", "#63dddf", "#8df4f1", "#dcfffa"];
  const widths = [.5,.7,1.05,1.65];
  function draw() {
    const {x:w,y:h} = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w*dpr;
    canvas.height = h*dpr;
    ctx.scale(dpr,dpr);
    points = stations.map((position) => map.latLngToContainerPoint(position));
    const minimum = Number(el("minimum").value);
    const direction = el("direction").value;
    const bands = [[],[],[],[]];
    let pairs = 0, rides = 0;
    for (let i = 0; i < flows.length; i += 2) {
      const n = flows[i+1];
      if (n < minimum) break;
      const a = Math.floor(flows[i]/size), b = flows[i]%size;
      if (selected >= 0 && !((direction !== "in" && a === selected) || (direction !== "out" && b === selected))) continue;
      pairs++;
      rides += n;
      const p = points[a], q = points[b];
      if ((p.x<0 && q.x<0)||(p.x>w && q.x>w)||(p.y<0 && q.y<0)||(p.y>h && q.y>h)) continue;
      bands[n>=1000?3:n>=100?2:n>=10?1:0].push(a,b);
    }
    bands.forEach((band,index) => {
      ctx.globalAlpha = selected >= 0 ? .66 : [.08,.14,.24,.52][index];
      ctx.strokeStyle = colors[index];
      ctx.lineWidth = widths[index];
      for (let i = 0; i < band.length; i += 8000) {
        ctx.beginPath();
        for (let j = i; j < Math.min(i+8000,band.length); j += 2) {
          const p = points[band[j]], q = points[band[j+1]];
          ctx.moveTo(p.x,p.y);
          ctx.lineTo(q.x,q.y);
        }
        ctx.stroke();
      }
    });
    ctx.globalAlpha = .5;
    ctx.fillStyle = "#d5f8ff";
    ctx.beginPath();
    for (const p of points) ctx.rect(p.x-1,p.y-1,2,2);
    ctx.fill();
    if (selected >= 0) {
      const p = points[selected];
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#fa67b8";
      ctx.beginPath();
      ctx.arc(p.x,p.y,5,0,2*Math.PI);
      ctx.fill();
    }
    el("status").textContent = `${selected<0?"서울 전체":data.stations[selected].name} · 방향별 ${fmt.format(pairs)}개 · ${fmt.format(rides)}건`;
    el("direction").disabled = el("clear").disabled = selected < 0;
  }
  function schedule() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  map.on("move resize", schedule);
  map.on("click", (e) => {
    let closest = 10;
    points.forEach((p,i) => {
      const distance = e.containerPoint.distanceTo(p);
      if (distance < closest) { closest = distance; selected = i; }
    });
    if (closest < 10) schedule();
  });
  el("minimum").onchange = el("direction").onchange = schedule;
  el("clear").onclick = () => { selected = -1; schedule(); };
  el("reset").onclick = fit;
  el("minimum").disabled = el("reset").disabled = false;
  el("coverage").textContent = `2025년 대여 ${fmt.format(data.total)}건 중 위치가 확인된 서로 다른 대여소 간 ${fmt.format(data.included)}건을 집계했습니다. 반대 방향 이동은 별도로 집계하며 지도에서는 같은 직선 위에 겹칩니다. 굵고 밝은 선일수록 이용이 많습니다.`;
  draw();
})().catch(() => { document.getElementById("status").textContent = "이동선을 불러오지 못했습니다. 새로고침해 주세요."; });
