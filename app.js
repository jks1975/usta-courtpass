"use strict";
const DATA = window.COURTPASS_DATA;
const KEY = "courtpass.chicago.v1";
const BOARD = [
  ["A. Okonkwo", "Hyde Park", 2210],
  ["M. Alvarez", "Pilsen", 1640],
  ["R. Feldman", "Lincoln Park", 1420],
  ["S. Patel", "Rogers Park", 980],
  ["D. Brooks", "Bronzeville", 860]
];

const app = document.getElementById("app");
const overlay = document.getElementById("overlay");
const toasts = document.getElementById("toasts");
const MQ = window.matchMedia("(max-width: 860px)");
let booted = false;
let lastRoute = "";
let state;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function money(n) { return "$" + (Math.round(n * 100) / 100).toFixed(2); }
function uid() { return Math.random().toString(36).slice(2, 8); }
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function iso(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function addDays(isoStr, n) {
  const d = new Date(isoStr + "T12:00:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}
function prettyDate(isoStr) {
  return new Date(isoStr + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}
function hourLabel(h) {
  const ap = h < 12 ? "AM" : "PM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return hr + " " + ap;
}
function rangeLabel(start, duration) {
  return hourLabel(start) + "–" + hourLabel(start + duration);
}
function toast(msg) {
  const n = document.createElement("div");
  n.className = "toast";
  n.textContent = msg;
  toasts.replaceChildren(n);
  setTimeout(() => { if (n.parentNode) n.remove(); }, 3200);
}
function pinFor(id) { return String(hash(id) % 10000).padStart(4, "0"); }
function tierOf(pts) {
  let t = DATA.tiers[0];
  DATA.tiers.forEach((x) => { if (pts >= x.min) t = x; });
  return t;
}
function nextTier(pts) {
  return DATA.tiers.find((t) => t.min > pts) || null;
}
function gameCode(pts) {
  const t = tierOf(pts);
  const n = nextTier(pts);
  if (!n) return "AD";
  const frac = (pts - t.min) / (n.min - t.min);
  if (frac > 0.85) return "AD";
  if (frac > 0.6) return "40";
  if (frac > 0.35) return "30";
  if (frac > 0.12) return "15";
  return "Love";
}
function daysAgo(n) { return Date.now() - n * 86400000; }

function fresh() {
  const today = iso(new Date());
  const hour = new Date().getHours();
  return {
    member: false,
    points: 640,
    streak: 2,
    introSeen: false,
    signedIn: false,
    phoneHint: false,
    date: hour >= 18 ? addDays(today, 1) : today,
    q: "",
    filter: "all",
    bookings: [],
    enrolled: [],
    history: [
      { id: "h0", label: "Earlier this season", pts: 440, at: daysAgo(40) },
      { id: "h1", label: "Booked 1 hour at Oz Park", pts: 50, at: daysAgo(6) },
      { id: "h2", label: "Scanned in at Oz Park", pts: 120, at: daysAgo(6) + 1000 },
      { id: "h3", label: "Extra-duty can at Waveland", pts: 30, at: daysAgo(2) }
    ],
    order: null,
    pick: null,
    hopper: false,
    redeemCourt: false,
    cart: {},
    redeemVend: false,
    draft: null,
    step: 1,
    pinEntry: "",
    scanResult: null,
    card: null,
    cardDraft: {},
    formError: ""
  };
}
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null");
    if (!raw || typeof raw.points !== "number") return fresh();
    return Object.assign(fresh(), raw, { pick: null, order: raw.order || null, cart: raw.cart || {}, cardDraft: {}, formError: "", pinEntry: "" });
  } catch (e) { return fresh(); }
}
function save() {
  const keep = { ...state, pick: null, cardDraft: {}, formError: "", pinEntry: "" };
  localStorage.setItem(KEY, JSON.stringify(keep));
}
function facilities() {
  return state.enrolled.concat(DATA.facilities).slice().sort((a, b) => {
    if (!!a.local !== !!b.local) return a.local ? -1 : 1;
    const feat = ["waveland", "maggie-daley", "grant-park", "mcfetridge"];
    const ia = feat.indexOf(a.id), ib = feat.indexOf(b.id);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.name.localeCompare(b.name);
  });
}
function byId(id) { return facilities().find((f) => f.id === id); }
function courtLit(f, court) {
  if (!f || f.lights === "none") return false;
  if (f.lights === "all") return true;
  return court <= (f.lightedCount || 0);
}
function hourRange(f, date) {
  const day = new Date(date + "T12:00:00").getDay();
  const span = (day === 0 || day === 6) && f.weekendHours ? f.weekendHours : f.hours;
  const out = [];
  for (let h = span[0]; h < span[1]; h++) out.push(h);
  return out;
}
function isPast(date, hour) {
  const now = new Date();
  if (date < iso(now)) return true;
  if (date > iso(now)) return false;
  return hour <= now.getHours();
}
function slotState(f, court, date, hour) {
  if (isPast(date, hour)) return "past";
  const mine = state.bookings.find((b) => b.status === "booked" && b.facilityId === f.id && b.court === court && b.date === date && hour >= b.start && hour < b.start + b.duration);
  if (mine) return "mine";
  if (hash(f.id + "|" + court + "|" + date + "|" + hour) % 100 < 30) return "taken";
  return "open";
}
function spanFree(f, court, date, start, duration) {
  const hours = hourRange(f, date);
  for (let i = 0; i < duration; i++) {
    if (!hours.includes(start + i)) return false;
    if (slotState(f, court, date, start + i) !== "open") return false;
  }
  return true;
}
function quote(f, order, member) {
  const hours = [];
  for (let i = 0; i < order.duration; i++) hours.push(order.start + i);
  let courtFee = 0;
  let lightFee = 0;
  if (f.rateKind === "flat") courtFee = (f.flatRate || 0) * order.duration;
  else if (!member) courtFee = 12 * order.duration;
  if (f.setting !== "Indoor" && courtLit(f, order.court)) {
    hours.forEach((h) => { if (h >= 17) lightFee += 6; });
  }
  const hopper = order.hopper && f.hopper ? 5 : 0;
  return { courtFee, lightFee, hopper, total: courtFee + lightFee + hopper, hours };
}
function vendMath() {
  let sub = 0, pts = 0, cans = 0;
  DATA.products.forEach((p) => {
    const q = state.cart[p.id] || 0;
    sub += q * p.price;
    pts += q * p.pts;
    if (p.id === "can") cans += q;
  });
  const off = lockerOff(sub, state.points);
  let after = Math.max(0, sub - off);
  let redeem$ = 0;
  if (state.redeemVend) redeem$ = Math.min(Math.floor(state.points / 100), Math.floor(after / 2));
  return { sub, off, redeem$, total: Math.max(0, after - redeem$), pts, cans };
}
function lockerOff(sub, pts) {
  const id = tierOf(pts).id;
  if (id === "champ") return Math.round(sub * 20) / 100;
  if (id === "match") return Math.round(sub * 15) / 100;
  if (id === "advantage") return Math.round(sub * 10) / 100;
  if (id === "deuce") return Math.min(1, sub);
  return 0;
}
function addPoints(n, label) {
  const before = tierOf(state.points).id;
  state.points = Math.max(0, state.points + n);
  state.history.unshift({ id: uid(), label, pts: n, at: Date.now() });
  save();
  const after = tierOf(state.points);
  const order = DATA.tiers.map((t) => t.id);
  return order.indexOf(after.id) > order.indexOf(before) ? after : null;
}
function priceLine(f) {
  if (f.rateKind === "flat") return "$" + f.flatRate + "/hour";
  return state.member ? "Member reservation · $0" : "Guest · $12/hour";
}
function openAtNine(f) {
  const hours = hourRange(f, state.date);
  let hour = hours.includes(9) ? 9 : hours[0];
  if (isPast(state.date, hour)) hour = hours.find((h) => !isPast(state.date, h));
  if (hour == null) return "Closed for the day";
  let n = 0;
  for (let c = 1; c <= f.courts; c++) if (slotState(f, c, state.date, hour) === "open") n++;
  return n + " of " + f.courts + " open at " + hourLabel(hour);
}
function matches(f) {
  const blob = (f.name + " " + f.neighborhood + " " + f.address + " " + (f.aka || "") + " " + f.operator).toLowerCase();
  if (state.q && !blob.includes(state.q.toLowerCase().trim())) return false;
  if (state.filter === "lights") return f.lights !== "none";
  if (state.filter === "indoor") return f.setting === "Indoor";
  if (state.filter === "locker") return !!f.vending;
  if (state.filter === "clay") return f.surface === "Clay";
  return true;
}
function lightPhrase(f) {
  if (f.setting === "Indoor") return "Indoor";
  if (f.lights === "all") return "Lighted";
  if (f.lights === "first") return f.lightedCount + " lighted";
  return "No light fee";
}

function route() {
  const parts = (location.hash || "#/courts").replace(/^#/, "").split("/").filter(Boolean);
  return { name: parts[0] || "courts", id: parts[1] ? decodeURIComponent(parts[1]) : "" };
}
function go(hash) {
  if (location.hash !== hash) location.hash = hash;
  render();
}
function blaze() {
  const el = document.getElementById("blaze");
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.classList.remove("run");
  void el.offsetWidth;
  el.classList.add("run");
}
function stashForm() {
  const pay = document.getElementById("payform");
  if (pay) state.cardDraft = Object.fromEntries(new FormData(pay));
  const enroll = document.getElementById("enrollform");
  if (enroll) state.draft = Object.assign({}, state.draft, Object.fromEntries(new FormData(enroll)));
  const askForm = document.getElementById("askform");
  if (askForm && state.ask && askForm.text) state.ask.text = askForm.text.value;
  const coachForm = document.getElementById("coachform");
  if (coachForm && state.coach && coachForm.custom) state.coach.custom = coachForm.custom.value;
}

function shell(body) {
  const r = route();
  const tabs = [["courts", "Courts"], ["match", "Match"], ["coach", "Coach"], ["passes", "Passes"], ["more", "More"]];
  const side = [["courts", "Courts"], ["match", "Player Match"], ["coach", "Find a coach"], ["passes", "Passes"], ["scan", "Scan in"], ["balls", "Ball locker"], ["rewards", "Break Point"], ["enroll", "Enroll courts"], ["about", "About"]];
  return `
    <div class="shell">
      <aside class="side">
        <a class="brand" href="#/courts"><span class="mark" aria-hidden="true">★</span><span><span class="word">COURTPASS</span><small>A USTA prototype</small></span></a>
        <div class="cityline"><i class="dot"></i><div><strong>Chicago</strong><span>USTA Midwest</span></div></div>
        <nav>${side.map(([id, label]) => `<a class="${(r.name === id || (id === "courts" && (r.name === "court" || r.name === "pay")) || (id === "passes" && r.name === "pass")) ? "on" : ""}" href="#/${id}">${esc(label)}</a>`).join("")}</nav>
        <div class="player">
          <strong>Casey Morgan</strong>
          <em>NTRP 4.0 · USTA Midwest</em>
          ${state.signedIn ? `<p class="fine">Signed in as Craig Tiley</p>` : ""}
          <button class="switch" type="button" data-act="toggle-member" aria-pressed="${state.member ? "true" : "false"}" data-member-label>${state.member ? "Booking as a USTA member" : "Booking as a guest"}</button>
          <p class="fine">Member outdoor park reservations are $0. Guests pay $12 an hour. Lights are $6 after 5 PM.</p>
        </div>
      </aside>
      <section class="main">
        <div class="top">
          <a class="topbrand" href="#/courts">COURTPASS</a>
          <a class="points" id="pointspill" href="#/rewards"><span>Break Point</span> <b>${state.points.toLocaleString("en-US")}</b></a>
        </div>
        ${body}
      </section>
    </div>
    <nav class="tabbar">${tabs.map(([id, label]) => {
      const moreOn = ["more", "scan", "balls", "rewards", "enroll", "about"].includes(r.name);
      const on = id === "more" ? moreOn : id === "courts" ? (r.name === "courts" || r.name === "court" || r.name === "pay") : id === "passes" ? (r.name === "passes" || r.name === "pass") : r.name === id;
      return `<a class="${on ? "on" : ""}" href="#/${id}"><b></b>${esc(label)}</a>`;
    }).join("")}</nav>`;
}

function cardHTML(f) {
  const cls = f.surface === "Clay" ? "clay" : f.setting === "Indoor" ? "indoor" : "";
  return `<a class="card" href="#/court/${esc(f.id)}">
    <div class="thumb ${cls}"></div>
    <div class="badges">
      ${f.local ? '<span class="badge new">Enrolled</span>' : ""}
      <span class="badge">${esc(f.neighborhood)}</span>
      <span class="badge">${esc(lightPhrase(f))}</span>
      ${f.vending ? '<span class="badge hot">Ball locker</span>' : ""}
    </div>
    <h3>${esc(f.name)}</h3>
    ${f.aka && f.name.indexOf(f.aka) === -1 ? `<p class="meta">${esc(f.aka)}</p>` : ""}
    <p class="meta">${esc(f.courts)} courts · ${esc(f.surface)} · ${esc(f.setting)}</p>
    <p class="meta">${esc(openAtNine(f))}</p>
    <p class="price">${esc(priceLine(f))}</p>
  </a>`;
}
function mapSVG(list) {
  const minLat = 41.68, maxLat = 42.03, minLon = -87.86, maxLon = -87.52;
  const W = 640, H = 780;
  const X = (lon) => (lon - minLon) / (maxLon - minLon) * W;
  const Y = (lat) => (maxLat - lat) / (maxLat - minLat) * H;
  const shore = [[42.03, -87.67], [41.98, -87.655], [41.95, -87.638], [41.92, -87.628], [41.89, -87.612], [41.86, -87.608], [41.82, -87.59], [41.78, -87.572], [41.75, -87.54], [41.71, -87.525], [41.68, -87.52]];
  const lake = shore.map(([lat, lon]) => X(lon).toFixed(1) + "," + Y(lat).toFixed(1)).join(" ") + ` ${W},${H} ${W},0`;
  const dots = list.map((f) => {
    const fill = f.local ? "#ffd400" : f.setting === "Indoor" ? "#0b1f8f" : "#1a3cb8";
    return `<a href="#/court/${esc(f.id)}"><circle cx="${X(f.lon).toFixed(1)}" cy="${Y(f.lat).toFixed(1)}" r="${f.id === "waveland" ? 9 : 6}" fill="${fill}" stroke="${f.local ? "#0b1f8f" : "#fff"}" stroke-width="2"><title>${esc(f.name)}</title></circle></a>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of CourtPass banks in Chicago">
    <rect width="${W}" height="${H}" fill="#e7eef6"/>
    <polygon points="${lake}" fill="#8ec8ef"/>
    <text x="20" y="36" fill="#5c6b82" font-size="22" font-family="Futura, Avenir Next, sans-serif">CHICAGO</text>
    <text x="${W - 18}" y="120" text-anchor="end" fill="#0b1f8f" font-size="18" opacity="0.75">Lake Michigan</text>
    ${dots}
  </svg>`;
}

function viewCourts() {
  const list = facilities().filter(matches);
  const winter = [10, 11, 0, 1, 2].includes(new Date().getMonth());
  const chips = [["all", "All courts"], ["lights", "Lights"], ["indoor", "Indoor"], ["locker", "Ball locker"], ["clay", "Clay"]];
  return `
    <section class="hero">
      <p class="kicker">Chicago · first city · USTA Midwest</p>
      <h1>Book a court. Pay. Walk on.</h1>
      <p>The American version of Book a Court. Real Chicago banks, a gate pass, a ball locker, and Break Point.</p>
      <div class="courtart" aria-hidden="true"></div>
      <div class="ball" aria-hidden="true"></div>
      <div class="hero-actions">
        <a class="btn" href="#/match">Find a hit</a>
        <a class="btn ghost" href="#/coach">Find a coach</a>
        <a class="btn white" href="#/court/waveland">Start at Waveland</a>
      </div>
    </section>
    ${winter ? `<div class="banner">December in Chicago. A lot of outdoor nets come down for winter, and Maggie Daley Park has posted November dates for taking nets down. Reserve, pay, and scan still run here so you can demo the season.</div>` : ""}
    <div class="filters">
      <input class="search" id="q" type="search" placeholder="Search parks, campuses, neighborhoods" value="${esc(state.q)}" aria-label="Search courts">
      ${chips.map(([id, label]) => `<button class="chip ${state.filter === id ? "on" : ""}" type="button" data-act="filter" data-filter="${id}">${label}</button>`).join("")}
    </div>
    <div class="discover">
      <div>
        <div class="grid" id="cards">${list.map(cardHTML).join("") || `<p class="muted">No courts match that search.</p>`}</div>
      </div>
      <aside class="mapcard">
        <header><h2>The city</h2><span class="meta">${list.length} banks</span></header>
        ${mapSVG(list)}
        <p class="meta" style="padding:0 14px 14px">Pins sit on OpenStreetMap coordinates. Enrolled courts use the neighborhood you pick.</p>
      </aside>
    </div>`;
}

function viewCourt() {
  const f = byId(route().id);
  if (!f) return `<h1>That court isn't on the Chicago list.</h1><p><a href="#/courts">Back to courts</a></p>`;
  const hours = hourRange(f, state.date);
  const maxDate = addDays(iso(new Date()), 6);
  const mobile = MQ.matches;
  const picked = state.pick && state.pick.facilityId === f.id && state.pick.date === state.date ? state.pick : null;
  const dur = (picked && picked.duration) || state.pendingDuration || 1;
  let sheet;
  if (mobile) {
    const court = picked ? picked.court : (state.mobileCourt || 1);
    state.mobileCourt = court;
    const pills = Array.from({ length: f.courts }, (_, i) => {
      const n = i + 1;
      return `<button type="button" class="pill ${n === court ? "on" : ""}" data-act="mobile-court" data-court="${n}">${n}${courtLit(f, n) && f.setting !== "Indoor" ? " · lights" : ""}</button>`;
    }).join("");
    const rows = hours.map((h) => {
      const st = slotState(f, court, state.date, h);
      const on = picked && picked.court === court && h >= picked.start && h < picked.start + picked.duration;
      return `<button type="button" class="timebtn ${on ? "on" : ""}" data-act="pick" data-court="${court}" data-hour="${h}" ${st === "open" ? "" : "disabled"}><span>${hourLabel(h)}</span><small>${st === "open" ? "Open" : st === "mine" ? "Your pass" : st === "past" ? "Past" : "Taken"}</small></button>`;
    }).join("");
    sheet = `<div class="court-pills">${pills}</div><div class="times">${rows}</div>`;
  } else {
    const head = `<tr><th></th>${Array.from({ length: f.courts }, (_, i) => `<th>Ct ${i + 1}${courtLit(f, i + 1) && f.setting !== "Indoor" ? " ✦" : ""}</th>`).join("")}</tr>`;
    const body = hours.map((h) => {
      const cells = Array.from({ length: f.courts }, (_, i) => {
        const court = i + 1;
        const st = slotState(f, court, state.date, h);
        const on = picked && picked.court === court && h >= picked.start && h < picked.start + picked.duration;
        return `<td><button type="button" class="slot ${st} ${on ? "on" : ""}" data-act="pick" data-court="${court}" data-hour="${h}" ${st === "open" || on ? "" : "disabled"} aria-label="Court ${court} ${hourLabel(h)} ${st}"></button></td>`;
      }).join("");
      return `<tr><td class="time">${hourLabel(h)}</td>${cells}</tr>`;
    }).join("");
    sheet = `<div class="sheetwrap"><table class="sheet">${head}${body}</table></div>
      <div class="legend"><span><i class="swatch" style="background:#e5f6ec"></i>Open</span><span><i class="swatch" style="background:#0b1f8f"></i>Your hold</span><span><i class="swatch" style="background:#d5deea"></i>Taken</span><span>✦ lighted court</span></div>
      <p class="meta">Swipe sideways for every court. Play starts on the hour.</p>`;
  }
  const q = picked ? quote(f, picked, state.member) : null;
  const dock = picked ? `<div class="dock"><p><strong>Court ${picked.court}</strong> · ${esc(prettyDate(picked.date))} · ${esc(rangeLabel(picked.start, picked.duration))}<small>${q.total === 0 ? "No charge. Confirm to hold the court." : money(q.total) + " due now"}</small></p><button class="btn" type="button" data-act="checkout">Continue</button></div>` : "";
  return `
    <div class="pagehead">
      <div>
        <p class="kicker">${esc(f.neighborhood)} · ${esc(f.operator)}</p>
        <h1>${esc(f.name)}</h1>
        <p class="meta">${esc(f.address)}</p>
        ${f.local ? `<p class="badges"><span class="badge new">Enrolled</span><span class="badge">On this device</span></p>` : ""}
      </div>
      <div class="actions">
        <a class="btn ghost" href="#/courts">All courts</a>
        ${f.vending ? `<a class="btn navy" href="#/balls/${esc(f.id)}">Ball locker</a>` : ""}
      </div>
    </div>
    <div class="layout">
      <div class="panel">
        <div class="filters">
          <label class="field">Date<input type="date" name="date" min="${iso(new Date())}" max="${maxDate}" value="${esc(state.date)}"></label>
          <button type="button" class="pill ${dur === 1 ? "on" : ""}" data-act="duration" data-value="1">1 hour</button>
          <button type="button" class="pill ${dur === 2 ? "on" : ""}" data-act="duration" data-value="2">2 hours</button>
        </div>
        ${sheet}
        ${dock}
      </div>
      <aside>
        <div class="panel sticky">
          <p class="kicker">${esc(f.setting)} · ${esc(f.surface)}</p>
          <h2>${esc(f.courts)} courts</h2>
          <p>${esc(f.about)}</p>
          <p class="meta">${esc(priceLine(f))}${f.lights !== "none" && f.setting !== "Indoor" ? " · Lights +$6 after 5 PM" : ""}</p>
          ${f.hopper ? `<p class="meta">Ball-machine hopper $5 with a court. Add it at payment.</p>` : ""}
          <hr class="fade">
          <details><summary>Where this listing comes from</summary><p class="meta">${esc(f.source)}</p></details>
          ${f.local ? `<button class="btn ghost" type="button" data-act="remove-ask" data-id="${esc(f.id)}">Remove this enrollment</button>` : ""}
        </div>
      </aside>
    </div>`;
}

function viewPay() {
  if (!state.order) return `<h1>Pick a court first.</h1><p><a class="btn" href="#/courts">Find a court</a></p>`;
  const f = byId(state.order.facilityId);
  if (!f) return `<h1>That court is gone.</h1>`;
  const q = quote(f, state.order, state.member);
  const d = state.cardDraft || {};
  return `
    <div class="pagehead"><div><p class="kicker">Payment</p><h1>Hold the court.</h1></div></div>
    <div class="layout">
      <form class="panel" id="payform" autocomplete="off">
        <div class="totals" id="totals">${totalsHTML(f, q)}</div>
        ${q.total > 0 ? `
          <div class="fields" style="margin-top:12px">
            <label class="field">Name on card<input name="cname" value="${esc(d.cname || "")}" autocomplete="off"></label>
            <label class="field">Card number<input name="cnum" inputmode="numeric" placeholder="4242 4242 4242 4242" value="${esc(d.cnum || "")}" autocomplete="off"></label>
            <div class="row2">
              <label class="field">Exp<input name="cexp" placeholder="MM/YY" value="${esc(d.cexp || "")}" autocomplete="off"></label>
              <label class="field">CVC<input name="ccvc" inputmode="numeric" value="${esc(d.ccvc || "")}" autocomplete="off"></label>
            </div>
            <label class="field">ZIP<input name="czip" inputmode="numeric" value="${esc(d.czip || "")}" autocomplete="off"></label>
          </div>
          <p class="err" id="payerr"></p>
          <div class="actions" style="margin-top:8px">
            <button class="btn" type="submit" id="paybtn">Pay ${money(q.total)}</button>
            <button class="btn navy" type="button" data-act="wallet">Wallet · demo</button>
            <button class="btn ghost" type="button" data-act="fill-card">Fill a test card</button>
          </div>` : `<button class="btn" style="margin-top:12px" type="submit" id="paybtn">Confirm reservation</button>`}
        <p class="meta">Demo checkout. The number stays in this browser as the last four digits. No bank is contacted. ${f.rateKind === "park" ? "Guest rate on outdoor Park District courts in this demo is $12 an hour. A USTA member reservation is $0, plus lights after 5 PM." : ""}</p>
      </form>
      <aside class="panel sticky">
        <p class="kicker">${esc(f.neighborhood)}</p>
        <h2>${esc(f.name)}</h2>
        <p>Court ${state.order.court} · ${esc(prettyDate(state.order.date))}<br>${esc(rangeLabel(state.order.start, state.order.duration))}</p>
        ${f.hopper ? `<label><input type="checkbox" data-act="hopper" ${state.order.hopper ? "checked" : ""}> Add the hopper · $5</label>` : ""}
        ${state.order.opponent ? `<p>With ${esc(state.order.opponent)} · ${state.order.minutes} min · ${esc(state.order.style)} ${esc(state.order.format)}</p>` : ""}
        <p class="meta">You'll earn ${50 * state.order.duration} Break Point for the booking, and 120 more when you scan in.</p>
        <label><input type="checkbox" data-act="toggle-member" ${state.member ? "checked" : ""}> I have a USTA membership</label>
      </aside>
    </div>`;
}
function totalsHTML(f, q) {
  const rows = [];
  if (f.rateKind === "flat") rows.push(["Court", q.courtFee]);
  else rows.push([state.member ? "Member reservation" : "Guest reservation", q.courtFee]);
  if (q.lightFee) rows.push(["Lights after 5 PM", q.lightFee]);
  if (q.hopper) rows.push(["Ball-machine hopper", q.hopper]);
  return rows.map(([k, v]) => `<div><span>${esc(k)}</span><span>${money(v)}</span></div>`).join("") + `<div class="grand"><span>Due now</span><span>${money(q.total)}</span></div>`;
}

function viewPass() {
  const b = state.bookings.find((x) => x.id === route().id);
  if (!b) return `<h1>No pass with that code.</h1><p><a href="#/passes">Your passes</a></p>`;
  const f = byId(b.facilityId);
  const pins = b.pin.split("").map((d) => `<b>${esc(d)}</b>`).join("");
  return `
    <div class="pagehead"><div><p class="kicker">${b.scanned ? "On court" : "Pass"}</p><h1>${b.scanned ? "You're in." : "Show this at the gate."}</h1></div></div>
    <div class="layout">
      <article class="ticket">
        <p class="kicker">CourtPass · Chicago</p>
        <h2>${esc(b.facilityName)}</h2>
        <p>Court ${b.court} · ${esc(prettyDate(b.date))} · ${esc(rangeLabel(b.start, b.duration))}</p>
        ${b.opponent ? `<p>With ${esc(b.opponent)} · NTRP ${Number(b.ntrp).toFixed(1)} · ${esc(b.style)} ${esc(b.format)} · ${b.minutes} min inside this hold</p>` : ""}
        <div class="pinboxes" aria-label="Gate PIN ${esc(b.pin)}">${pins}</div>
        <p class="meta">Enter the PIN and then #. In the real program the code wakes about 15 minutes before you play. Here it works as soon as you scan.</p>
        <canvas class="qr" width="336" height="336" data-seed="${esc(b.id)}" aria-label="Pass code"></canvas>
        <p class="meta">${esc(b.payLabel || "")} · ${b.total === 0 ? "No charge" : money(b.total)}</p>
      </article>
      <aside class="panel">
        <h2>${b.scanned ? "Gate opened" : "Next"}</h2>
        <div class="actions">
          ${b.scanned ? "" : `<a class="btn" href="#/scan/${esc(b.id)}">Scan in</a>`}
          ${f && f.vending ? `<a class="btn navy" href="#/balls/${esc(b.facilityId)}">Buy balls</a>` : ""}
          <a class="btn ghost" href="#/passes">All passes</a>
          ${b.scanned ? "" : `<button class="btn ghost" type="button" data-act="cancel" data-id="${esc(b.id)}">Cancel</button>`}
        </div>
        <p class="meta">${f && f.setting === "Indoor" ? "Indoor house. Scan at the desk. The lights are already on." : "One gate serves the whole bank. Lights follow the court you booked."}</p>
      </aside>
    </div>`;
}

function viewPasses() {
  const rows = state.bookings.filter((b) => b.status !== "cancelled");
  if (!rows.length) return `<div class="pagehead"><div><p class="kicker">Passes</p><h1>Nothing booked yet.</h1></div></div><p><a class="btn" href="#/court/waveland">Book Waveland</a></p>`;
  const cards = rows.slice().sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map((b) => `
    <a class="card" href="#/pass/${esc(b.id)}">
      <div class="badges"><span class="badge ${b.scanned ? "hot" : ""}">${b.scanned ? "Scanned in" : "Pass ready"}</span><span class="badge">Court ${b.court}</span></div>
      <h3>${esc(b.facilityName)}</h3>
      <p class="meta">${esc(prettyDate(b.date))} · ${esc(rangeLabel(b.start, b.duration))}</p>
      <p class="price">PIN ${esc(b.pin)}</p>
    </a>`).join("");
  return `<div class="pagehead"><div><p class="kicker">Passes</p><h1>Your courts.</h1></div></div><div class="grid">${cards}</div>`;
}

function viewScan() {
  const id = route().id;
  const upcoming = state.bookings.filter((b) => b.status === "booked" && !b.scanned);
  const chosen = state.bookings.find((b) => b.id === (id || upcoming[0]?.id));
  const done = state.scanResult ? state.bookings.find((b) => b.id === state.scanResult) : null;
  const boxes = (state.pinEntry + "    ").slice(0, 4).split("").map((ch) => `<b>${esc(ch.trim() ? ch : "")}</b>`).join("");
  const keys = ["1","2","3","4","5","6","7","8","9","←","0","#"];
  if (done) {
    const f = byId(done.facilityId);
    const lights = f && f.setting !== "Indoor" && courtLit(f, done.court) && done.start >= 17;
    return `
      <div class="pagehead"><div><p class="kicker">${f && f.setting === "Indoor" ? "Front desk" : "Gate"}</p><h1>${f && f.setting === "Indoor" ? "You're on the sheet." : "Gate's open."}</h1></div></div>
      <div class="gatebox arm ${lights ? "lit" : ""}"><div class="leaf l"></div><div class="leaf r"></div><div class="lamps">${"<i class='lamp'></i>".repeat(5)}</div><div class="gateword">${lights ? "LIGHTS ON" : "PLAY"}</div></div>
      <div class="panel" style="margin-top:12px">
        <h2>${esc(done.facilityName)} · Court ${done.court}</h2>
        <p>+120 Break Point for showing up. Streak is ${state.streak} weeks.</p>
        <div class="actions">
          ${f && f.vending ? `<a class="btn" href="#/balls/${esc(done.facilityId)}">Buy a can</a>` : ""}
          <a class="btn navy" href="#/rewards">See Break Point</a>
          <button class="btn ghost" type="button" data-act="scan-reset">Scan another</button>
        </div>
      </div>`;
  }
  return `
    <div class="pagehead"><div><p class="kicker">Scan in</p><h1>${chosen ? "Hold the pass to the reader." : "Book a court to get a gate code."}</h1></div></div>
    <div class="scanner">
      <div>
        <div class="finder" id="finder">
          ${chosen ? `<canvas class="qr" width="336" height="336" data-seed="${esc(chosen.id)}"></canvas><div class="laser"></div>` : `<p>No live pass.</p>`}
        </div>
        ${chosen ? `<button class="btn" style="margin-top:10px" type="button" data-act="scan-pass" data-id="${esc(chosen.id)}">Scan this pass</button>` : `<a class="btn" href="#/courts">Find a court</a>`}
        ${upcoming.length > 1 ? `<div class="filters">${upcoming.map((b) => `<a class="pill ${chosen && chosen.id === b.id ? "on" : ""}" href="#/scan/${esc(b.id)}">${esc(b.facilityName)} · Ct ${b.court}</a>`).join("")}</div>` : ""}
      </div>
      <div class="panel" id="keypad">
        <p class="kicker">Or the keypad</p>
        <div class="pinboxes">${boxes}</div>
        <div class="pad" style="margin-top:10px">
          ${keys.map((k) => `<button type="button" data-act="pin" data-key="${k === "#" ? "ok" : k === "←" ? "back" : k}">${k}</button>`).join("")}
        </div>
        <p class="meta">Same four digits as Book a Court, then #. The pass on the left is the scan.</p>
      </div>
    </div>`;
}

function viewBalls() {
  const id = route().id;
  const lockers = facilities().filter((f) => f.vending);
  const f = id ? byId(id) : null;
  if (!f) {
    return `<div class="pagehead"><div><p class="kicker">Ball locker</p><h1>Cans at the court.</h1><p class="meta">A CourtPass machine in this demo. The parks don't run it today.</p></div></div>
      <div class="grid">${lockers.map((x) => `<a class="card" href="#/balls/${esc(x.id)}"><div class="thumb ${x.setting === "Indoor" ? "indoor" : ""}"></div><h3>${esc(x.name)}</h3><p class="meta">${esc(x.neighborhood)}</p></a>`).join("")}</div>`;
  }
  if (!f.vending) return `<h1>No locker at ${esc(f.name)}.</h1><p><a href="#/balls">See lockers</a></p>`;
  const math = vendMath();
  const discount = tierOf(state.points);
  return `
    <div class="pagehead"><div><p class="kicker">${esc(f.neighborhood)}</p><h1>Locker at ${esc(f.name)}</h1></div><a class="btn ghost" href="#/balls">All lockers</a></div>
    <div class="layout">
      <div class="machine">
        <p class="kicker" style="color:#67b2e8">CourtPass locker</p>
        <div class="glass">
          ${DATA.products.map((p) => `<button type="button" class="sku" data-act="add-sku" data-sku="${p.id}"><div class="can ${p.id === "can" ? "" : "blue"}"></div><strong>${esc(p.name)}</strong><small style="display:block;opacity:.8">${money(p.price)}</small></button>`).join("")}
        </div>
        <div class="tray" id="tray">${Array.from({ length: Math.min(state.dispensed || 0, 6) }, (_, i) => `<div class="can sit" style="left:${18 + i * 12}%"></div>`).join("")}</div>
      </div>
      <aside class="panel sticky" id="vendreceipt">
        ${receiptHTML(math, discount)}
      </aside>
    </div>`;
}
function receiptHTML(math, tier) {
  const lines = DATA.products.filter((p) => state.cart[p.id]).map((p) => `<div><span>${state.cart[p.id]} × ${esc(p.name)}</span><span>${money(state.cart[p.id] * p.price)}</span></div>`).join("");
  return `<h2>Your tray</h2>
    <div class="totals">${lines || "<p class='meta'>Tap a can.</p>"}
      ${math.off ? `<div><span>${esc(tier.name)} savings</span><span>−${money(math.off)}</span></div>` : ""}
      ${math.redeem$ ? `<div><span>Points</span><span>−${money(math.redeem$)}</span></div>` : ""}
      <div class="grand"><span>Due</span><span>${money(math.total)}</span></div>
    </div>
    <label><input type="checkbox" data-act="redeem-vend" ${state.redeemVend ? "checked" : ""}> Use points · 100 = $1, up to half</label>
    <p class="meta">${esc(tier.name)} locker rate is on. A can is +30 Break Point.</p>
    <button class="btn full" type="button" data-act="buy" ${math.sub ? "" : "disabled"}>Drop the cans · ${money(math.total)}</button>`;
}

function viewRewards() {
  const tier = tierOf(state.points);
  const next = nextTier(state.points);
  const frac = next ? Math.min(1, (state.points - tier.min) / (next.min - tier.min)) : 1;
  const code = gameCode(state.points);
  const digits = String(state.points).padStart(4, "0").split("").map((d) => `<span class="digit">${d}</span>`).join("");
  const rungs = DATA.tiers.map((t) => {
    const done = state.points >= t.min;
    const on = t.id === tier.id;
    return `<div class="rung ${on ? "on" : ""} ${done ? "done" : ""}"><i></i><div><strong>${esc(t.name)}</strong><div class="meta">${esc(t.perk)}</div></div><span class="meta">${t.min.toLocaleString("en-US")}</span></div>`;
  }).join("");
  const rows = BOARD.map(([name, hood, pts]) => ({ name, hood, pts, you: false }));
  rows.push({ name: "Casey Morgan", hood: "Lake View", pts: state.points, you: true });
  rows.sort((a, b) => b.pts - a.pts);
  const board = rows.slice(0, 6).map((r, i) => `<tr class="${r.you ? "you" : ""}"><td>${i + 1}</td><td>${esc(r.name)}${r.you ? " · you" : ""}</td><td>${esc(r.hood)}</td><td>${r.pts.toLocaleString("en-US")}</td></tr>`).join("");
  const hist = state.history.slice(0, 8).map((h) => `<div><span>${esc(h.label)}</span><span>${h.pts > 0 ? "+" : ""}${h.pts}</span></div>`).join("");
  return `
    <div class="pagehead"><div><p class="kicker">Break Point · Chicago 2026</p><h1>${esc(tier.name)}.</h1><p class="meta">50 points an hour booked. 120 when you scan in. 30 for a can of balls.</p></div></div>
    <div class="layout">
      <div>
        <section class="scoreboard">
          <p class="kicker">Season points</p>
          <div class="digits" id="digits">${digits}</div>
          <p>Game inside this tier · <strong id="gamescore">${esc(code)}</strong></p>
          <div class="track" aria-hidden="true"><div class="roller" style="left: calc(${(frac * 86 + 4).toFixed(1)}% )"></div></div>
          <p class="meta" style="color:rgba(255,255,255,.75)">${next ? `${(next.min - state.points).toLocaleString("en-US")} points to ${esc(next.name)}` : "Top of the ladder."}</p>
        </section>
        <div class="panel" style="margin-top:12px"><h2>The ladder</h2><div class="ladder">${rungs}</div></div>
        <div class="panel" style="margin-top:12px"><h2>Recent points</h2><div class="totals">${hist}</div></div>
      </div>
      <aside>
        <div class="panel">
          <h2>Chicago board</h2>
          <table class="board">${board}</table>
          <p class="meta">Show-up streak · ${state.streak} weeks. Names beside you are a sample board.</p>
        </div>
        <div class="panel">
          <h2>Watch it move</h2>
          <p class="meta">Book one hour as a guest, then scan in. That is the move from 40 to Advantage.</p>
          <button class="btn full" type="button" data-act="preview-champ">Preview the Championship ceremony</button>
        </div>
      </aside>
    </div>`;
}

function viewEnroll() {
  if (!state.draft) state.draft = blankDraft();
  const d = state.draft;
  const step = state.step || 1;
  const hoods = Object.keys(DATA.hoods).map((h) => `<option ${d.neighborhood === h ? "selected" : ""}>${esc(h)}</option>`).join("");
  let body = "";
  if (step === 1) {
    body = `<div class="choices">
      <button type="button" class="choice ${d.mode === "one" ? "on" : ""}" data-act="enroll-mode" data-mode="one"><strong>One court</strong><p class="meta">A single court, its own gate code.</p></button>
      <button type="button" class="choice ${d.mode === "set" ? "on" : ""}" data-act="enroll-mode" data-mode="set"><strong>A set of courts</strong><p class="meta">A bank that shares one gate. Book each court on its own.</p></button>
    </div>`;
  } else if (step === 2) {
    body = `<div class="fields">
      <label class="field">Facility name<input name="name" required value="${esc(d.name || "")}" placeholder="Lakeshore Tennis"></label>
      <label class="field">Operator<input name="operator" value="${esc(d.operator || "")}" placeholder="Club, park, school, building"></label>
      <label class="field">Street address<input name="address" required value="${esc(d.address || "")}" placeholder="1200 N. Lake Shore Dr."></label>
      <label class="field">Neighborhood<select name="neighborhood">${hoods}</select></label>
    </div>`;
  } else if (step === 3) {
    body = `<div class="fields">
      ${d.mode === "set" ? `<label class="field">Number of courts<input name="courts" type="number" min="2" max="20" value="${esc(d.courts || "4")}"></label>` : `<input type="hidden" name="courts" value="1">`}
      <div class="row2">
        <label class="field">Surface<select name="surface">${["Hard court","Cushioned hard court","Clay","Grass","Har-Tru"].map((s) => `<option ${d.surface === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label class="field">Setting<select name="setting"><option ${d.setting === "Outdoor" ? "selected" : ""}>Outdoor</option><option ${d.setting === "Indoor" ? "selected" : ""}>Indoor</option></select></label>
      </div>
      <label class="field">Lights<select name="lights"><option value="all" ${d.lights === "all" ? "selected" : ""}>Lighted</option><option value="none" ${d.lights === "none" ? "selected" : ""}>No lights</option></select></label>
      <div class="row2">
        <label class="field">Opens<input name="open" type="number" min="5" max="22" value="${esc(d.open || "7")}"></label>
        <label class="field">Closes<input name="close" type="number" min="6" max="23" value="${esc(d.close || "21")}"></label>
      </div>
      <label class="field">Hourly rate, USD<input name="rate" type="number" min="0" step="1" value="${esc(d.rate || "20")}"></label>
      <label class="field">Ball locker<select name="vending"><option value="yes" ${d.vending !== "no" ? "selected" : ""}>Add a CourtPass locker</option><option value="no" ${d.vending === "no" ? "selected" : ""}>No locker</option></select></label>
    </div>`;
  } else {
    const courts = d.mode === "one" ? 1 : Number(d.courts || 1);
    body = `<div class="panel" style="box-shadow:none">
      <p class="kicker">Ready to publish on this device</p>
      <h2>${esc(d.name || "Untitled")}</h2>
      <p>${esc(d.address || "")}, Chicago, IL<br>${esc(d.neighborhood)} · ${esc(d.operator || "Independent")}</p>
      <p>${courts} ${courts === 1 ? "court" : "courts"} · ${esc(d.surface)} · ${esc(d.setting)} · ${d.lights === "all" ? "Lighted" : "No lights"}</p>
      <p>${money(Number(d.rate || 0))} an hour · opens ${esc(d.open)}:00 · closes ${esc(d.close)}:00</p>
      <p class="meta">${d.vending === "no" ? "No locker." : "A ball locker goes on the bank."} Players get a PIN and a pass. One gate covers the set. The map pin is the neighborhood, not a geocoded door.</p>
    </div>`;
  }
  return `
    <div class="pagehead"><div><p class="kicker">Enroll</p><h1>${step === 1 ? "One court, or a set." : step === 4 ? "Publish it." : "Tell us about the bank."}</h1></div></div>
    <form class="panel" id="enrollform">
      <div class="steps">${[1,2,3,4].map((n) => `<span class="${n <= step ? "on" : ""}"></span>`).join("")}</div>
      ${body}
      <p class="err">${esc(state.formError || "")}</p>
      <div class="actions">
        ${step > 1 ? `<button class="btn ghost" type="button" data-act="enroll-back">Back</button>` : ""}
        ${step < 4 ? `<button class="btn" type="button" data-act="enroll-next">Continue</button>` : `<button class="btn" type="submit">Publish on this device</button>`}
      </div>
    </form>`;
}
function blankDraft() {
  return { mode: "set", name: "", operator: "", address: "", neighborhood: "Lake View", surface: "Hard court", setting: "Outdoor", courts: "4", lights: "all", open: "7", close: "21", rate: "20", vending: "yes" };
}

function viewAbout() {
  return `<article class="prose panel">
    <p class="kicker">About this prototype</p>
    <h1>CourtPass, Chicago</h1>
    <p>This is a working demo in the spirit of Tennis Australia's Book a Court: pick a court and an hour, pay if a fee is due, and get a gate PIN. CourtPass adds a scan at the gate, a ball locker, Break Point, and a way for a facility to enroll one court or a set.</p>
    <h2>Design</h2>
    <p>The screen is blue, yellow, and white, the colors claimed for the US Open mark. Blue here is #0B1F8F and yellow is #FFD400, from published readings of that mark, not from a brand-standards PDF. The star on the ball is original. It is not the US Open flame and it is not the USTA emblem. Type is Futura and Avenir Next. An earlier build used USTA navy #06143F, the published PMS 282 figure. Chicago is USTA Midwest. The small chartreuse chip is that section color, named chartreuse without an official hex.</p>
    <h2>A hit, or a coach</h2>
    <p>Player Match and Find a Coach read a sentence on this phone. The words are not sent to a model. The reader looks for a day, a clock, a length, a park, singles or doubles, a style, a shot, or an event such as over 40. Every field can still be set by hand. The players and coaches are a sample list for the demo.</p>
    <h2>Money</h2>
    <p>Nothing is charged. Guest reservations on outdoor Park District courts are a demonstration $12 an hour. USTA member reservations on those courts are $0. Lights are $6 an hour after 5 PM where the court is lighted. McFetridge uses the published winter rate of $30 an hour, and the published $5 hopper. Most Chicago Park District outdoor courts are free if you walk up and a court is open. The fee here is the reservation that holds the court and opens the gate.</p>
    <h2>Courts</h2>
    <p>${DATA.facilities.length} banks. Counts and coordinates come from OpenStreetMap tennis pitches, © OpenStreetMap contributors, ODbL, clustered within 260 meters inside Chicago. Names and addresses were checked against park pages and tennis directories. Each court page has the source note, including where a guide and the map disagree. The Washington Park clay bank has no tagged operator.</p>
    <h2>On a phone</h2>
    <p>Open this link in Safari on an iPhone. Tap Share, then Add to Home Screen. CourtPass then opens full screen, and the tab bar sits above the home indicator. Each phone keeps its own bookings, points, and enrolled courts.</p>
    <h2>On this device</h2>
    <p>Bookings, points, cards' last four digits, and enrolled courts stay in this browser. Nothing is sent to a server.</p>
    <button class="btn ghost" type="button" data-act="reset-ask">Reset this demo</button>
    <p id="resetbox"></p>
  </article>`;
}

function viewSelf() {
  const lines = selftest();
  const bad = lines.filter((l) => l.startsWith("FAIL"));
  return `<div class="panel"><h1 id="selftest-result">${bad.length ? bad.length + " failed" : "PASS"}</h1><pre>${esc(lines.join("\n"))}</pre></div>`;
}

function render() {
  try { renderBody(); }
  catch (err) {
    app.innerHTML = `<pre id="js-error">${esc(err && err.stack || err)}</pre>`;
  }
}
function renderBody() {
  stashForm();
  const r = route();
  const params = new URLSearchParams(location.search);
  if (params.get("shot") === "1") {
    state.introSeen = true;
    state.signedIn = true;
  }
  if (r.name === "pay" && !state.order && params.get("demo") === "pay") {
    state.order = { facilityId: "waveland", court: 4, date: state.date, start: 9, duration: 1, hopper: false };
  }
  const views = { courts: viewCourts, court: viewCourt, pay: viewPay, pass: viewPass, passes: viewPasses, scan: viewScan, balls: viewBalls, rewards: viewRewards, enroll: viewEnroll, about: viewAbout, match: viewMatch, coach: viewCoach, more: viewMore, selftest: viewSelf };
  const view = views[r.name] || viewCourts;
  const routeKey = r.name + "/" + r.id;
  const routeChanged = routeKey !== lastRoute;
  lastRoute = routeKey;
  app.innerHTML = shell(view());
  if (routeChanged) blaze();
  requestAnimationFrame(() => {
    drawCodes();
    document.querySelectorAll(".gatebox.arm").forEach((el) => el.classList.add("open"));
  });
  if (!booted) {
    booted = true;
    if (r.name !== "selftest" && !state.signedIn) showSignIn();
    else if (r.name !== "selftest" && !state.introSeen) showIntro();
  }
}

function drawCodes() {
  document.querySelectorAll("canvas.qr").forEach((canvas) => {
    const n = 25;
    const cells = Array.from({ length: n }, () => Array(n).fill(false));
    const finder = (r, c) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        cells[r + y][c + x] = x === 0 || y === 0 || x === 6 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4);
      }
    };
    finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
    let h = hash(canvas.dataset.seed || "pass");
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if ((y < 8 && x < 8) || (y < 8 && x > n - 9) || (y > n - 9 && x < 8)) continue;
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      cells[y][x] = (h & 3) !== 0;
    }
    const ctx = canvas.getContext("2d");
    const size = canvas.width;
    const pad = 16;
    const cell = (size - pad * 2) / n;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#0b1f8f";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (cells[y][x]) ctx.fillRect(pad + x * cell, pad + y * cell, cell - 0.6, cell - 0.6);
  });
}

function showSignIn() {
  overlay.innerHTML = `<form class="signin" id="signinform" autocomplete="off">
    <span class="mark" aria-hidden="true">★</span>
    <p class="kicker">USTA · CourtPass</p>
    <h2>Sign in.</h2>
    <p>Chicago courts, a gate pass, and Break Point. This demo account is already filled in.</p>
    <div class="fields">
      <label class="field">Username<input name="user" value="Craig Tiley" autocomplete="username" spellcheck="false"></label>
      <label class="field">Password<input name="pass" type="text" value="USbeatsAussieTennis" autocomplete="off" spellcheck="false"></label>
    </div>
    <p class="err" id="signinerr"></p>
    <div class="actions">
      <button class="btn full" type="submit">Sign in</button>
    </div>
    <p class="fine">Demo sign-in. The password is shown on purpose. Nothing is sent off this browser.</p>
  </form>`;
}
function signIn(form) {
  const user = (form.user.value || "").trim();
  const pass = form.pass.value || "";
  const err = document.getElementById("signinerr");
  if (user !== "Craig Tiley" || pass !== "USbeatsAussieTennis") {
    if (err) err.textContent = "That sign-in doesn't match the demo account.";
    form.classList.remove("shake");
    void form.offsetWidth;
    form.classList.add("shake");
    return;
  }
  state.signedIn = true;
  save();
  render();
  if (!state.introSeen) showIntro();
  else land("Signed in as Craig Tiley.");
}
function onPhone() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function land(message) {
  overlay.innerHTML = "";
  const installed = navigator.standalone === true;
  if (onPhone() && !installed && !state.phoneHint) {
    state.phoneHint = true;
    save();
    toast("Share, then Add to Home Screen.");
    return;
  }
  if (message) toast(message);
}
function showIntro() {
  overlay.innerHTML = `<div class="introbox">
    <p class="stars">★★★</p>
    <p class="kicker">CourtPass · Chicago</p>
    <h2 style="font-family:var(--display);font-size:48px;line-height:.95;margin:8px 0">Book it. Pay it. Play it.</h2>
    <p>You're signed in as Craig Tiley. On the court you're Casey Morgan, a 4.0 in USTA Midwest, booking as a guest. Pick a real Chicago court, pay the reservation, then scan the gate. That scan moves Break Point.</p>
    <div class="actions" style="justify-content:center">
      <button class="btn" type="button" data-act="close-intro">Find a court</button>
      <a class="btn ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" href="#/about" data-act="close-intro">Where the data comes from</a>
    </div>
  </div>`;
}
function showCeremony(tier, preview) {
  const bits = Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 17) % 100}%; animation-delay:${(i * 0.05).toFixed(2)}s"></i>`).join("");
  overlay.innerHTML = `<div class="bits">${bits}</div><div class="ceremony">
    <div class="smash"></div>
    <p class="kicker">${preview ? "Ceremony preview" : "You moved up"}</p>
    <h2>${esc(tier.name)}</h2>
    <p>${esc(tier.perk)}</p>
    <p class="stars">★ ★ ★</p>
    <button class="btn" type="button" id="close-ceremony" data-act="close-overlay">${preview ? "Close" : "Back to the gate"}</button>
  </div>`;
}

function readEnroll() {
  const form = document.getElementById("enrollform");
  if (!form) return;
  state.draft = Object.assign({}, state.draft, Object.fromEntries(new FormData(form)));
}
function enrollNext() {
  readEnroll();
  const d = state.draft;
  state.formError = "";
  if (state.step === 2 && (!d.name || !d.name.trim() || !d.address || !d.address.trim())) {
    state.formError = "Add a name and a street address.";
    render(); return;
  }
  if (state.step === 3) {
    const courts = d.mode === "one" ? 1 : Number(d.courts);
    const open = Number(d.open), close = Number(d.close), rate = Number(d.rate);
    if (!(courts >= 1 && courts <= 20)) { state.formError = "Use 1 to 20 courts."; render(); return; }
    if (!(close > open)) { state.formError = "Closing time has to be after opening."; render(); return; }
    if (!(rate >= 0)) { state.formError = "Set an hourly rate. Zero is allowed."; render(); return; }
  }
  state.step = Math.min(4, (state.step || 1) + 1);
  render();
}
function publish() {
  readEnroll();
  const d = state.draft;
  const courts = d.mode === "one" ? 1 : Math.max(1, Math.min(20, parseInt(d.courts, 10) || 1));
  const base = DATA.hoods[d.neighborhood] || [41.884, -87.624];
  const jitter = (hash(d.name || "court") % 9) - 4;
  const f = {
    id: "local-" + uid(),
    name: d.name.trim(),
    aka: d.name.trim(),
    address: d.address.trim() + ", Chicago, IL",
    neighborhood: d.neighborhood,
    lat: +(base[0] + jitter * 0.0015).toFixed(5),
    lon: +(base[1] + jitter * 0.0015).toFixed(5),
    courts, lights: d.lights === "all" ? "all" : "none",
    lightedCount: d.lights === "all" ? courts : 0,
    surface: d.surface, setting: d.setting,
    operator: (d.operator || "").trim() || "Independent",
    kind: "enrolled", rateKind: "flat", flatRate: Math.max(0, Number(d.rate) || 0),
    hours: [parseInt(d.open, 10), parseInt(d.close, 10)],
    vending: d.vending !== "no", local: true,
    about: courts === 1 ? "One court, enrolled on this device, with its own gate." : "A set of " + courts + " courts enrolled on this device. One gate serves the bank.",
    source: "Enrolled in this prototype and saved in this browser. The pin is the neighborhood you chose. The street address is not geocoded."
  };
  state.enrolled.unshift(f);
  state.draft = null;
  state.step = 1;
  save();
  toast("This bank is live on your device.");
  go("#/court/" + f.id);
}

function paySubmit(wallet) {
  const order = state.order;
  const f = byId(order.facilityId);
  if (!f) return;
  if (!spanFree(f, order.court, order.date, order.start, order.duration)) {
    toast("That hour just got taken. Pick another.");
    go("#/court/" + f.id);
    return;
  }
  const q = quote(f, order, state.member);
  let payLabel = "No charge";
  if (q.total > 0 && !wallet) {
    const form = document.getElementById("payform");
    const data = Object.fromEntries(new FormData(form));
    const digits = (data.cnum || "").replace(/\D/g, "");
    const exp = /^(\d{2})\s*\/\s*(\d{2})$/.exec(data.cexp || "");
    const now = new Date();
    let expOk = false;
    if (exp) {
      const mm = Number(exp[1]), yy = 2000 + Number(exp[2]);
      expOk = mm >= 1 && mm <= 12 && (yy > now.getFullYear() || (yy === now.getFullYear() && mm >= now.getMonth() + 1));
    }
    const err = document.getElementById("payerr");
    if (digits.length < 15 || digits.length > 16 || !expOk || !/^\d{3,4}$/.test(data.ccvc || "") || !/^\d{5}$/.test(data.czip || "") || !(data.cname || "").trim()) {
      if (err) err.textContent = "Check the name, card, expiration, CVC, and ZIP. Any test number is fine.";
      return;
    }
    const brand = digits.startsWith("4") ? "Visa" : digits.startsWith("3") ? "Amex" : digits.startsWith("5") ? "Mastercard" : "Card";
    state.card = { brand, last4: digits.slice(-4), name: data.cname.trim() };
    payLabel = brand + " ···· " + state.card.last4;
  } else if (q.total > 0 && wallet) payLabel = "Wallet · demo";
  const btn = document.getElementById("paybtn");
  if (btn) { btn.disabled = true; btn.textContent = q.total ? "Authorizing…" : "Holding the court…"; }
  setTimeout(() => {
    const id = "CP-" + uid();
    const pts = 50 * order.duration;
    const crossed = addPoints(pts, "Booked " + order.duration + " hour" + (order.duration > 1 ? "s" : "") + " at " + f.name);
    state.bookings.unshift({
      id, facilityId: f.id, facilityName: f.name, address: f.address,
      court: order.court, date: order.date, start: order.start, duration: order.duration,
      opponent: order.opponent || "", minutes: order.minutes || order.duration * 60,
      style: order.style || "", format: order.format || "", ntrp: order.ntrp || "",
      total: q.total, lightFee: q.lightFee, pin: pinFor(id), scanned: false, status: "booked",
      created: Date.now(), pointsAwarded: pts, payLabel, setting: f.setting
    });
    state.order = null;
    state.pick = null;
    save();
    go("#/pass/" + id);
    toast(q.total ? "Paid " + money(q.total) + ". Pass is live." : "Court is held. Pass is live.");
    if (crossed) showCeremony(crossed, false);
  }, 700);
}

function completeScan(b) {
  if (!b) { toast("That PIN isn't a live pass."); shakePad(); return; }
  if (b.scanned) { toast("That pass is already on court."); return; }
  if (b.status !== "booked") { toast("That pass was cancelled."); return; }
  b.scanned = true;
  const crossed = addPoints(120, "Scanned in at " + b.facilityName);
  state.streak = Math.max(3, state.streak + 1);
  state.scanResult = b.id;
  state.pinEntry = "";
  save();
  render();
  if (crossed) showCeremony(crossed, false);
  else toast("You're in. +120 Break Point.");
}
function shakePad() {
  const el = document.getElementById("keypad");
  if (!el) return;
  el.classList.remove("shake");
  void el.offsetWidth;
  el.classList.add("shake");
}

function onClick(e) {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  if (typeof playClick === "function" && playClick(act, el)) return;
  if (act === "filter") { state.filter = el.dataset.filter; render(); }
  else if (act === "toggle-member") {
    if (el.type === "checkbox") state.member = el.checked;
    else state.member = !state.member;
    save();
    render();
  }
  else if (act === "duration") {
    const duration = Number(el.dataset.value);
    if (state.pick) {
      const f = byId(state.pick.facilityId);
      if (duration === 2 && !spanFree(f, state.pick.court, state.pick.date, state.pick.start, 2)) {
        toast("The next hour isn't open.");
        return;
      }
      state.pick.duration = duration;
    } else state.pendingDuration = duration;
    render();
  }
  else if (act === "mobile-court") { state.mobileCourt = Number(el.dataset.court); render(); }
  else if (act === "pick") {
    const f = byId(route().id);
    const court = Number(el.dataset.court);
    const hour = Number(el.dataset.hour);
    const duration = state.pick && state.pick.facilityId === f.id ? state.pick.duration : (state.pendingDuration || 1);
    if (slotState(f, court, state.date, hour) !== "open") return;
    if (duration === 2 && !spanFree(f, court, state.date, hour, 2)) { toast("Need two open hours. Switch to 1 hour, or start earlier."); return; }
    state.pick = { facilityId: f.id, court, date: state.date, start: hour, duration, hopper: false };
    render();
  }
  else if (act === "checkout") {
    if (!state.pick) return;
    state.order = { ...state.pick, hopper: false };
    go("#/pay");
  }
  else if (act === "hopper") {
    state.order.hopper = el.checked;
    const f = byId(state.order.facilityId);
    const box = document.getElementById("totals");
    if (box) box.innerHTML = totalsHTML(f, quote(f, state.order, state.member));
    const btn = document.getElementById("paybtn");
    const q = quote(f, state.order, state.member);
    if (btn) btn.textContent = q.total ? "Pay " + money(q.total) : "Confirm reservation";
  }
  else if (act === "fill-card") {
    const form = document.getElementById("payform");
    if (!form) return;
    form.cname.value = "Casey Morgan";
    form.cnum.value = "4242 4242 4242 4242";
    form.cexp.value = "12/28";
    form.ccvc.value = "123";
    form.czip.value = "60614";
  }
  else if (act === "wallet") paySubmit(true);
  else if (act === "cancel") {
    const b = state.bookings.find((x) => x.id === el.dataset.id);
    if (!b || b.scanned) return;
    b.status = "cancelled";
    addPoints(-b.pointsAwarded, "Cancelled " + b.facilityName);
    save();
    toast("Pass cancelled. Points from the booking came off.");
    go("#/passes");
  }
  else if (act === "pin") {
    const key = el.dataset.key;
    if (key === "back") state.pinEntry = state.pinEntry.slice(0, -1);
    else if (key === "ok") {
      const hit = state.bookings.find((b) => b.status === "booked" && pinFor(b.id) === state.pinEntry);
      completeScan(hit);
      return;
    } else if (state.pinEntry.length < 4) state.pinEntry += key;
    render();
  }
  else if (act === "scan-pass") {
    const b = state.bookings.find((x) => x.id === el.dataset.id);
    const finder = document.getElementById("finder");
    if (finder) finder.classList.add("shake");
    setTimeout(() => completeScan(b), 700);
  }
  else if (act === "scan-reset") { state.scanResult = null; render(); }
  else if (act === "add-sku") {
    const id = el.dataset.sku;
    state.cart[id] = (state.cart[id] || 0) + 1;
    const tray = document.getElementById("tray");
    if (tray) {
      const can = document.createElement("div");
      can.className = "can drop" + (id === "can" ? "" : " blue");
      can.style.left = (30 + Math.random() * 40) + "%";
      tray.appendChild(can);
    }
    const box = document.getElementById("vendreceipt");
    if (box) box.innerHTML = receiptHTML(vendMath(), tierOf(state.points));
  }
  else if (act === "redeem-vend") {
    state.redeemVend = el.checked;
    const box = document.getElementById("vendreceipt");
    if (box) box.innerHTML = receiptHTML(vendMath(), tierOf(state.points));
  }
  else if (act === "buy") {
    const math = vendMath();
    if (!math.sub) return;
    if (math.redeem$) addPoints(-math.redeem$ * 100, "Redeemed at the locker");
    const crossed = addPoints(math.pts, "Ball locker");
    const count = Object.values(state.cart).reduce((s, n) => s + n, 0);
    state.dispensed = (state.dispensed || 0) + count;
    state.cart = {};
    state.redeemVend = false;
    save();
    render();
    toast(math.total ? "Paid " + money(math.total) + ". Cans are in the tray." : "Cans are in the tray.");
    if (crossed) showCeremony(crossed, false);
  }
  else if (act === "enroll-mode") { readEnroll(); state.draft.mode = el.dataset.mode; if (el.dataset.mode === "one") state.draft.courts = "1"; render(); }
  else if (act === "enroll-next") enrollNext();
  else if (act === "enroll-back") { readEnroll(); state.step = Math.max(1, state.step - 1); state.formError = ""; render(); }
  else if (act === "remove-ask") {
    el.textContent = "Remove it now";
    el.dataset.act = "remove-go";
  }
  else if (act === "remove-go") {
    state.enrolled = state.enrolled.filter((f) => f.id !== el.dataset.id);
    save();
    toast("Enrollment removed from this device.");
    go("#/courts");
  }
  else if (act === "reset-ask") {
    document.getElementById("resetbox").innerHTML = `<button class="btn" type="button" data-act="reset-go">Yes, clear this browser</button>`;
  }
  else if (act === "reset-go") {
    localStorage.removeItem(KEY);
    state = fresh();
    save();
    go("#/courts");
    showSignIn();
    toast("Demo reset.");
  }
  else if (act === "close-intro") { state.introSeen = true; save(); land(""); }
  else if (act === "close-overlay") overlay.innerHTML = "";
  else if (act === "show-intro") showIntro();
  else if (act === "preview-champ") showCeremony(DATA.tiers[DATA.tiers.length - 1], true);
}

function onSubmit(e) {
  const form = e.target;
  if (form.id === "payform") { e.preventDefault(); paySubmit(false); }
  if (form.id === "enrollform") { e.preventDefault(); publish(); }
  if (form.id === "signinform") { e.preventDefault(); signIn(form); }
}
function onInput(e) {
  if (e.target.id === "q") {
    state.q = e.target.value;
    const list = facilities().filter(matches);
    const grid = document.getElementById("cards");
    if (grid) grid.innerHTML = list.map(cardHTML).join("") || `<p class="muted">No courts match that search.</p>`;
    const map = document.querySelector(".mapcard");
    if (map) {
      const header = map.querySelector("header");
      map.innerHTML = "";
      if (header) { header.querySelector("span").textContent = list.length + " banks"; map.appendChild(header); }
      map.insertAdjacentHTML("beforeend", mapSVG(list) + `<p class="meta" style="padding:0 14px 14px">Pins sit on OpenStreetMap coordinates. Enrolled courts use the neighborhood you pick.</p>`);
    }
  }
  if (e.target.form && (e.target.form.id === "askform" || e.target.form.id === "coachform") && e.target.tagName !== "TEXTAREA") {
    readPlayForms();
    render();
  }
  if (e.target.name === "date" && e.target.value && e.target.value !== state.date) {
    state.date = e.target.value;
    state.pick = null;
    render();
  }
}

function selftest() {
  const out = [];
  const ok = (cond, msg) => out.push((cond ? "PASS " : "FAIL ") + msg);
  const w = DATA.facilities.find((f) => f.id === "waveland");
  const m = DATA.facilities.find((f) => f.id === "mcfetridge");
  const g = DATA.facilities.find((f) => f.id === "grant-park");
  ok(DATA.facilities.length === 19, "19 seed banks");
  ok(w.courts === 20 && courtLit(w, 1) && courtLit(w, 10) && !courtLit(w, 11), "Waveland 20 courts, 1–10 lighted");
  ok(quote(w, { start: 9, duration: 1, court: 4, hopper: false }, false).total === 12, "guest daytime $12");
  ok(quote(w, { start: 9, duration: 1, court: 4, hopper: false }, true).total === 0, "member daytime $0");
  ok(quote(w, { start: 18, duration: 1, court: 4, hopper: false }, false).total === 18, "guest night $18");
  ok(quote(w, { start: 18, duration: 1, court: 11, hopper: false }, false).total === 12, "unlit half has no light fee");
  ok(quote(w, { start: 16, duration: 2, court: 1, hopper: false }, true).total === 6, "member two-hour straddling 5 PM is lights only");
  ok(quote(m, { start: 10, duration: 1, court: 1, hopper: false }, true).total === 30, "McFetridge member still $30");
  ok(quote(m, { start: 10, duration: 1, court: 1, hopper: true }, false).total === 35, "hopper adds $5");
  ok(quote(g, { start: 19, duration: 1, court: 2, hopper: false }, false).lightFee === 6, "Grant lights");
  ok(tierOf(640).id === "deuce" && tierOf(810).id === "advantage", "640 Deuce, 810 Advantage");
  ok(gameCode(640) === "40", "640 is 40 in the tier");
  ok(pinFor("CP-test").length === 4, "PIN is 4 digits");
  const a = slotState(w, 3, "2026-12-10", 10);
  const b = slotState(w, 3, "2026-12-10", 10);
  ok(a === b && (a === "open" || a === "taken"), "occupancy is stable");
  ok(esc(`<&>"'`) === "&lt;&amp;&gt;&quot;&#39;", "escape");
  ok(640 + 50 + 120 >= 800 && 640 + 50 < 800, "one hour plus a scan crosses Advantage");
  const ask = parseAsk("I want to hit for 90 min on Monday between 2pm and 5pm in central park, find me a competitive player for singles that also wants to hit from the baseline", 4);
  ok(ask.minutes === 90 && ask.dow === 1 && ask.start === 14 && ask.end === 17, "Central Park sentence: 90 min Monday 2–5");
  ok(ask.format === "singles" && ask.style === "baseline" && ask.facilityId === "grant-park" && /Central Park/.test(ask.placeNote), "singles baseline, Grant Park stand-in");
  const grant = parseAsk("Baseline singles at Grant Park Tuesday 6pm to 8pm", 4);
  ok(grant.facilityId === "grant-park" && grant.dow === 2 && grant.start === 18 && grant.end === 20, "Grant Park Tuesday evening");
  const hits = askHits(ask);
  ok(hits.length >= 1 && hits[0].player.ntrp === 4 && hits.every((h) => h.player.styles.includes("baseline") && h.player.formats.includes("singles")), "baseline singles near 4.0");
  const volley = parseCoachAsk("I want to learn to hit a backhand volley");
  ok(volley.goal === "shot" && volley.shot === "Backhand volley", "coach sentence: backhand volley");
  const over = parseCoachAsk("I want to win the over 40 event in my area");
  ok(over.goal === "event" && over.event === "Over 40", "coach sentence: over 40");
  const coachPick = rankCoaches(Object.assign(blankCoach(), over));
  ok(coachPick[0].coach.events.includes("Over 40"), "over 40 ranks an event coach first");
  return out;
}

window.onerror = (msg, src, line, col) => {
  const n = document.createElement("pre");
  n.id = "js-error";
  n.textContent = String(msg) + " " + line + ":" + col;
  document.body.appendChild(n);
};

state = load();
app.addEventListener("click", onClick);
app.addEventListener("submit", onSubmit);
app.addEventListener("input", onInput);
app.addEventListener("change", onInput);
overlay.addEventListener("click", onClick);
overlay.addEventListener("submit", onSubmit);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.signedIn) overlay.innerHTML = "";
});
MQ.addEventListener("change", () => { stashForm(); render(); });
window.addEventListener("hashchange", render);
if (!location.hash) location.hash = "#/courts";
else render();
