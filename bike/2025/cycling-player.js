"use strict";

function createRider(color) {
  const art = document.createElement("span");
  art.style.setProperty("--bike-frame", color);
  art.innerHTML = `
    <svg viewBox="0 0 64 52" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <ellipse cx="32" cy="47" rx="29" ry="3" fill="#080b13" opacity=".66"/>
      <g stroke="#ecf8ff" stroke-width="2.2" fill="#151b29">
        <circle cx="14" cy="36" r="10"/>
        <circle cx="50" cy="36" r="10"/>
      </g>
      <g stroke="#a8bccd" stroke-width="1.15">
        <path class="rider-wheel" d="M14 27v18M5 36h18m-15.4-6.4 12.8 12.8"/>
        <path class="rider-wheel" d="M50 27v18M41 36h18m-15.4-6.4 12.8 12.8"/>
      </g>
      <path class="rider-far-leg" stroke="#637aa6" stroke-width="3.9"/>
      <path d="M14 36l11-14 6 12-17 2m11-14 18 1-12 11m19 2-8-17 4-2 3 1" stroke="var(--bike-frame)" stroke-width="2.6"/>
      <path d="M21 20h8" stroke="#ecf8ff" stroke-width="2.6"/>
      <circle cx="31" cy="34" r="3.3" fill="#15202c" stroke="var(--bike-frame)" stroke-width="1.6"/>
      <path class="rider-crank" stroke="#c4d6e3" stroke-width="1.35"/>
      <path class="rider-near-leg" stroke="#b0c5f0" stroke-width="4.2"/>
      <path class="rider-shoes" stroke="#f8fcff" stroke-width="2.3"/>
      <path d="M24 19l4.5-8 5-2 3.3 3-6.2 7.2-4.2 2.5Z" fill="#ffd28d" stroke="#1a2234" stroke-width="1.25"/>
      <path d="M33 12l4 5 9 1" stroke="#ffd28d" stroke-width="3.2"/>
      <circle cx="36.7" cy="7" r="4.1" fill="#ffcfb0" stroke="#22293b" stroke-width="1.05"/>
      <path d="M32.3 6.5c.1-2.8 2.1-4.6 5-4.3 2.4.1 4.3 1.8 4.4 4.3Z" fill="#ecf8ff" stroke="#22293b" stroke-width=".9"/>
    </svg>`;
  const svg = art.querySelector("svg");
  const [rearWheel, frontWheel] = art.querySelectorAll(".rider-wheel");
  const farLeg = art.querySelector(".rider-far-leg");
  const nearLeg = art.querySelector(".rider-near-leg");
  const crank = art.querySelector(".rider-crank");
  const shoes = art.querySelector(".rider-shoes");

  function legPath(x, y) {
    const hipX = 26;
    const hipY = 19;
    const dx = x - hipX;
    const dy = y - hipY;
    const span = Math.hypot(dx, dy);
    const bend = Math.sqrt(Math.max(0, 11 ** 2 - (span / 2) ** 2));
    const kneeX = (hipX + x) / 2 + dy * bend / span;
    const kneeY = (hipY + y) / 2 - dx * bend / span;
    return `M${hipX} ${hipY} ${kneeX} ${kneeY} ${x} ${y}`;
  }

  function pose(elapsed, facing) {
    const wheelAngle = (elapsed * .47) % 360;
    rearWheel.setAttribute("transform", `rotate(${wheelAngle} 14 36)`);
    frontWheel.setAttribute("transform", `rotate(${wheelAngle} 50 36)`);
    const phase = elapsed * .0062;
    const dx = 4 * Math.cos(phase);
    const dy = 4 * Math.sin(phase);
    const left = [31 - dx, 34 - dy];
    const right = [31 + dx, 34 + dy];
    farLeg.setAttribute("d", legPath(...left));
    nearLeg.setAttribute("d", legPath(...right));
    crank.setAttribute("d", `M${left.join(" ")} ${right.join(" ")}`);
    shoes.setAttribute("d", `M${left[0] - 1} ${left[1]}h4 M${right[0] - 1} ${right[1]}h4`);
    svg.style.transform = facing < 0 ? "scaleX(-1)" : "";
  }

  return { art, pose };
}

function createCyclingPlayer(map) {
  const controls = document.getElementById("ride-controls");
  const toggle = document.getElementById("ride-toggle");
  const label = document.getElementById("ride-toggle-label");
  const replay = document.getElementById("ride-replay");
  const progress = document.getElementById("ride-progress");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let ride;
  let frame = null;

  function updateButton(playing) {
    toggle.dataset.playing = String(playing);
    label.textContent = playing ? "일시정지" : "재생";
  }

  function pause() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    updateButton(false);
  }

  function clear() {
    pause();
    ride?.marker.remove();
    ride = undefined;
    controls.hidden = true;
  }

  function render() {
    const fraction = ride.elapsed / ride.duration;
    const travelled = ride.length * fraction;
    while (ride.segment < ride.segments.length - 1 && travelled > ride.segments[ride.segment].end) {
      ride.segment++;
    }
    const { from, to, start, end } = ride.segments[ride.segment];
    const part = (travelled - start) / (end - start);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    if (Math.abs(dx) > .18 * Math.abs(dy)) ride.facing = Math.sign(dx);
    ride.marker.setLatLng(map.unproject([from.x + part * dx, from.y + part * dy], 0));
    ride.pose(ride.elapsed, ride.facing);
    progress.value = fraction;
  }

  function tick(now) {
    const delta = Math.min(100, now - (ride.lastFrame ?? now));
    ride.lastFrame = now;
    ride.elapsed = Math.min(ride.duration, ride.elapsed + delta);
    render();
    if (ride.elapsed === ride.duration) pause();
    else frame = requestAnimationFrame(tick);
  }

  function play(restart = false) {
    if (!ride) return;
    if (frame !== null) cancelAnimationFrame(frame);
    if (restart || ride.elapsed === ride.duration) {
      ride.elapsed = 0;
      ride.segment = 0;
      ride.facing = ride.startFacing;
      render();
    }
    ride.lastFrame = undefined;
    frame = requestAnimationFrame(tick);
    updateButton(true);
  }

  function load(path, color) {
    clear();
    const segments = [];
    let length = 0;
    for (let i = 1; i < path.length; i++) {
      const start = path[i - 1];
      const end = path[i];
      const metres = map.distance(start, end);
      if (!metres) continue;
      segments.push({ from: map.project(start, 0), to: map.project(end, 0), start: length, end: length + metres });
      length += metres;
    }
    if (!length) return;

    const { art, pose } = createRider(color);
    const icon = L.divIcon({ html: art, className: "cycling-rider", iconSize: [64, 52], iconAnchor: [32, 46] });
    const marker = L.marker(path[0], { icon, keyboard: false, interactive: false, zIndexOffset: 1000 }).addTo(map);
    const startFacing = path[0].lng > path.at(-1).lng ? -1 : 1;
    const duration = Math.min(18000, Math.max(6000, 4000 + length * 4));
    ride = { marker, pose, segments, length, duration, elapsed: 0, segment: 0, startFacing, facing: startFacing };
    controls.hidden = false;
    render();
    if (!reducedMotion.matches) play();
  }

  toggle.addEventListener("click", () => { if (frame === null) play(); else pause(); });
  replay.addEventListener("click", () => play(true));
  return { load, clear };
}
