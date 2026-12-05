/* Player Match and Find a Coach.
   The sentence reader runs in the browser. It does not call a model. */
const ASK_EXAMPLE = "I want to hit for 90 min on Monday between 2pm and 5pm in central park, find me a competitive player for singles that also wants to hit from the baseline";
const NTRP_LEVELS = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0, 5.5, 6.0, 7.0];
const SHOTS = ["Backhand volley", "Forehand volley", "Kick serve", "Return of serve", "Overhead", "Topspin backhand", "Approach shot"];
const EVENTS = ["Over 40", "Over 50", "Over 60", "Club championship", "NTRP league flight"];
const OBJECTIONS = [
  ["price", "Keep the rate down"],
  ["yelling", "No yelling"],
  ["short", "I only have 45 minutes"],
  ["novideo", "No video"],
  ["clinics", "Not a group clinic"],
  ["matchplay", "Points, not baskets"],
  ["weekends", "Weekends only"],
  ["travel", "Close to the park I pick"]
];

function dayName(dow) {
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dow];
}
function clockLabel(h) {
  const ap = h < 12 ? "AM" : "PM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return hr + " " + ap;
}
function upcomingDow(dow, startHour) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let add = (dow - today.getDay() + 7) % 7;
  if (add === 0 && startHour <= now.getHours()) add = 7;
  const d = new Date(today);
  d.setDate(d.getDate() + add);
  const z = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate());
}

function parseAsk(text, fallbackNtrp) {
  const raw = String(text || "");
  const lower = raw.toLowerCase();
  let minutes = 60;
  const minHit = lower.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes)\b/);
  const hourHit = lower.match(/(\d+(?:\.\d+)?)\s*(?:hour|hours|hr|hrs)\b/);
  if (/hour and a half|an hour and a half/.test(lower)) minutes = 90;
  else if (minHit) minutes = Math.round(Number(minHit[1]));
  else if (hourHit) minutes = Math.round(Number(hourHit[1]) * 60);
  minutes = Math.max(45, Math.min(180, minutes || 60));

  let dow = null;
  ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"].forEach((name, i) => {
    if (lower.includes(name)) dow = i;
  });

  let cleaned = lower
    .replace(/\d+(?:\.\d+)?\s*(?:min|mins|minutes|hour|hours|hr|hrs)\b/g, " ")
    .replace(/\b[1-7]\.[05]\b/g, " ");
  const clocks = [];
  const re = /(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/gi;
  let m;
  while ((m = re.exec(cleaned))) {
    let h = Number(m[1]);
    const mins = m[2] ? Number(m[2]) : 0;
    if (mins > 59 || h > 23) continue;
    if (h > 12 && !m[3]) continue;
    const ap = (m[3] || "").toLowerCase();
    if (ap.startsWith("p") && h < 12) h += 12;
    else if (ap.startsWith("a") && h === 12) h = 0;
    else if (!ap && h >= 1 && h <= 7) h += 12;
    if (h >= 6 && h <= 22) clocks.push(h);
  }
  let start = 14;
  let end = 16;
  if (clocks.length >= 2) {
    start = Math.min(clocks[0], clocks[1]);
    end = Math.max(clocks[0], clocks[1]);
  } else if (clocks.length === 1) {
    start = clocks[0];
    end = Math.min(22, start + Math.ceil(minutes / 60));
  } else if (/morning/.test(lower)) { start = 8; end = 11; }
  else if (/evening|after work|night/.test(lower)) { start = 17; end = 20; }
  else if (/afternoon/.test(lower)) { start = 13; end = 17; }
  if (end <= start) end = Math.min(22, start + 2);

  let format = /doubles/.test(lower) ? "doubles" : /mixed/.test(lower) ? "mixed" : "singles";
  let style = "baseline";
  if (/serve\s*-?\s*and\s*-?\s*volley|s&v/.test(lower)) style = "serve-volley";
  else if (/all[- ]court/.test(lower)) style = "all-court";
  else if (/baseline|from the baseline/.test(lower)) style = "baseline";

  const rating = lower.match(/\b([2-7]\.[05])\b/);
  const ntrp = rating ? Number(rating[1]) : Number(fallbackNtrp || 4);
  const gap = /for fun|easy hit|casual/.test(lower) ? 1 : 0.5;

  let facilityId = "";
  let score = 0;
  DATA.facilities.forEach((f) => {
    [f.name, f.aka, f.neighborhood].filter(Boolean).forEach((label) => {
      const key = label.toLowerCase();
      if (key.length > 3 && lower.includes(key) && key.length > score) {
        score = key.length;
        facilityId = f.id;
      }
    });
  });
  const aliases = [
    [/waveland|marovitz/, "waveland"],
    [/maggie/, "maggie-daley"],
    [/grant\s+park/, "grant-park"],
    [/mcfetridge/, "mcfetridge"],
    [/oz\s+park/, "oz-park"],
    [/rainbow/, "rainbow"],
    [/humboldt/, "humboldt"],
    [/horner/, "horner"],
    [/washington/, "washington"],
    [/portage/, "portage"],
    [/river park/, "river"],
    [/mckinley/, "mckinley"],
    [/columbus/, "columbus"],
    [/katrina|adams/, "katrina"]
  ];
  aliases.forEach(([reAlias, id]) => { if (reAlias.test(lower)) facilityId = id; });

  const place = (raw.match(/\b(?:at|in|near)\s+([a-z0-9.'’ -]{3,42}?)(?=,|\.| for | singles| doubles| mixed| from | between| on | that |$)/i) || [])[1];
  let placeNote = "";
  let suggestId = facilityId;
  if (!facilityId && place && /central park/i.test(place)) {
    placeNote = "Central Park is not in this Chicago set. Grant Park is the bookable bank.";
    suggestId = "grant-park";
  } else if (!facilityId && place) {
    placeNote = place.trim() + " is not one of the Chicago banks on this sheet.";
    suggestId = "grant-park";
  }

  const dowKnown = dow != null;
  if (dow == null) dow = (new Date().getDay() + 1) % 7;
  const date = upcomingDow(dow, start);
  return {
    text: raw,
    minutes, dow, date, start, end, format, style, ntrp, gap,
    facilityId: facilityId || suggestId || "",
    place: place ? place.trim() : "",
    placeNote,
    heardDow: dowKnown
  };
}

function askHits(ask) {
  if (!ask) return [];
  const need = Math.max(1, Math.ceil(ask.minutes / 60));
  return DATA.players.map((p) => {
    const gap = Math.abs(p.ntrp - Number(ask.ntrp));
    if (gap > ask.gap + 0.01) return null;
    if (ask.format === "mixed") {
      if (!p.formats.includes("doubles") && !p.formats.includes("mixed")) return null;
    } else if (!p.formats.includes(ask.format)) return null;
    if (ask.style && !p.styles.includes(ask.style)) return null;
    const window = (p.windows || []).find((w) => w.dow === ask.dow && w.start < ask.end && w.end > ask.start);
    if (!window) return null;
    const open = Math.max(ask.start, window.start);
    const close = Math.min(ask.end, window.end);
    if (close - open < need) return null;
    let score = (ask.gap - gap) * 20;
    if (p.styles.includes(ask.style)) score += 8;
    if (p.facilityId === ask.facilityId) score += 6;
    return { player: p, score, start: open };
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 4);
}

function whyHit(p, ask) {
  const gap = Math.abs(p.ntrp - Number(ask.ntrp));
  const level = gap < 0.01 ? "Same NTRP" : (p.ntrp > ask.ntrp ? "Half a level up" : "Half a level down");
  const where = p.facilityId === ask.facilityId ? "Plays this bank" : "Will travel";
  return level + " · " + ask.style + " · " + where;
}

function blankCoach() {
  return { goal: "shot", shot: "Backhand volley", event: "Over 40", custom: "", ntrp: "4.0", age: "40", objections: [], step: 1 };
}
function parseCoachAsk(text) {
  const t = String(text || "").toLowerCase();
  const patch = { custom: text };
  if (/over\s*-?\s*40|40\s*(and over|\+|plus)/.test(t)) { patch.goal = "event"; patch.event = "Over 40"; }
  else if (/over\s*-?\s*50/.test(t)) { patch.goal = "event"; patch.event = "Over 50"; }
  else if (/over\s*-?\s*60/.test(t)) { patch.goal = "event"; patch.event = "Over 60"; }
  else if (/league/.test(t)) patch.goal = "league";
  else if (/championship|tournament|win the/.test(t)) patch.goal = "event";
  if (/backhand volley/.test(t)) { patch.goal = patch.goal === "event" ? patch.goal : "shot"; patch.shot = "Backhand volley"; }
  else if (/forehand volley|\bvolley\b/.test(t)) { patch.shot = "Forehand volley"; patch.goal = patch.goal || "shot"; }
  else if (/kick serve|\bserve\b/.test(t)) { patch.shot = "Kick serve"; patch.goal = patch.goal || "shot"; }
  else if (/return/.test(t)) { patch.shot = "Return of serve"; patch.goal = patch.goal || "shot"; }
  else if (/overhead|smash/.test(t)) { patch.shot = "Overhead"; patch.goal = patch.goal || "shot"; }
  const objections = [];
  if (/no yelling|don't yell|do not yell|quiet/.test(t)) objections.push("yelling");
  if (/cheap|afford|budget|not expensive/.test(t)) objections.push("price");
  if (/no video|don't want video|do not want video/.test(t)) objections.push("novideo");
  if (/not a clinic|no clinic|no group/.test(t)) objections.push("clinics");
  if (/45|short lesson|only have/.test(t)) objections.push("short");
  if (/weekend/.test(t)) objections.push("weekends");
  if (/match play|not baskets|points/.test(t)) objections.push("matchplay");
  if (objections.length) patch.objections = objections;
  const rating = t.match(/\b([2-7]\.[05])\b/);
  if (rating) patch.ntrp = rating[1];
  return patch;
}
function coachDetail(c) {
  if (c.goal === "event") return c.event;
  if (c.goal === "league") return "NTRP league flight";
  if (c.goal === "game") return c.shot;
  return c.shot;
}
function rankCoaches(c) {
  const detail = coachDetail(c);
  const objections = c.objections || [];
  return DATA.coaches.map((coach) => {
    let score = 0;
    const why = [];
    if (coach.goals.includes(c.goal)) { score += 6; why.push("Takes this kind of work"); }
    if (coach.shots.includes(c.shot) && (c.goal === "shot" || c.goal === "game")) { score += 8; why.push(c.shot); }
    if (c.goal === "event" && coach.events.includes(c.event)) { score += 10; why.push(c.event); }
    if (c.goal === "league" && coach.events.includes("NTRP league flight")) { score += 8; why.push("League"); }
    objections.forEach((id) => {
      if (id === "travel") {
        if (c.facilityId && coach.facilityId === c.facilityId) { score += 4; why.push("At the park you picked"); }
        else score -= 2;
        return;
      }
      if (id === "clinics") {
        if (coach.handles.includes("clinics")) score += 3;
        else if (coach.id === "ben") { score -= 6; why.push("Also runs clinics"); }
        else score += 2;
        return;
      }
      if (coach.handles.includes(id)) { score += 3; }
      else score -= 4;
    });
    if (objections.includes("price") && coach.rate <= 80) why.push("$" + coach.rate);
    if (objections.includes("yelling") && coach.handles.includes("yelling")) why.push("Quiet");
    if (objections.includes("matchplay") && coach.handles.includes("matchplay")) why.push("Match play");
    if (!why.length) why.push(coach.hood);
    return { coach, score, why: why.slice(0, 3).join(" · "), detail };
  }).sort((a, b) => b.score - a.score);
}

function readPlayForms() {
  const askForm = document.getElementById("askform");
  if (askForm) {
    const data = Object.fromEntries(new FormData(askForm));
    state.ask = Object.assign(state.ask || parseAsk(ASK_EXAMPLE, 4), {
      text: data.text,
      ntrp: Number(data.ntrp || 4),
      format: data.format,
      style: data.style,
      dow: Number(data.dow),
      start: Number(data.start),
      end: Number(data.end),
      minutes: Number(data.minutes),
      facilityId: data.facilityId
    });
    state.ask.date = upcomingDow(state.ask.dow, state.ask.start);
    if (state.ask.end <= state.ask.start) state.ask.end = Math.min(22, state.ask.start + 1);
  }
  const coachForm = document.getElementById("coachform");
  if (coachForm) {
    const data = new FormData(coachForm);
    state.coach = Object.assign(blankCoach(), state.coach, Object.fromEntries(data));
    state.coach.objections = data.getAll("objection");
    state.coach.step = state.coachStep || state.coach.step || 1;
  }
}

function viewMatch() {
  if (!state.ask) state.ask = parseAsk(ASK_EXAMPLE, 4);
  const ask = state.ask;
  const hits = askHits(ask);
  const hold = Math.max(1, Math.ceil(ask.minutes / 60));
  const levels = NTRP_LEVELS.map((n) => `<option value="${n}" ${Number(ask.ntrp) === n ? "selected" : ""}>${n.toFixed(1)}</option>`).join("");
  const days = [1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${ask.dow === d ? "selected" : ""}>${dayName(d)}</option>`).join("");
  const hours = (selected) => Array.from({ length: 15 }, (_, i) => i + 7).map((h) => `<option value="${h}" ${Number(selected) === h ? "selected" : ""}>${clockLabel(h)}</option>`).join("");
  const banks = facilities().map((f) => `<option value="${f.id}" ${ask.facilityId === f.id ? "selected" : ""}>${esc(f.name)}</option>`).join("");
  const heard = [
    ask.minutes + " min",
    (ask.heardDow ? "" : "Next ") + dayName(ask.dow),
    clockLabel(ask.start) + "–" + clockLabel(ask.end),
    ask.format,
    ask.style,
    "NTRP " + Number(ask.ntrp).toFixed(1)
  ];
  const cards = hits.length ? hits.map(({ player, start }) => `
    <article class="panel hit">
      <div class="who"><h2>${esc(player.name)}</h2><span class="dial">${player.ntrp.toFixed(1)}</span></div>
      <p class="meta">${esc(player.line)}</p>
      <p>${esc(whyHit(player, ask))}</p>
      <p class="meta">${ask.minutes} minutes from ${clockLabel(start)}. The court is held ${hold === 1 ? "one hour" : hold + " hours"}, ${clockLabel(start)}–${clockLabel(start + hold)}.</p>
      <button class="btn" type="button" data-act="schedule-hit" data-player="${esc(player.id)}" data-start="${start}">Hold it with ${esc(player.name.split(" ")[0])}</button>
    </article>`).join("") : `<p class="muted">Nobody in the sample list fits that sheet. Widen the window, or move half a level.</p>`;
  return `
    <div class="pagehead"><div><p class="kicker">Player Match · NTRP</p><h1>Find a hit.</h1><p class="meta">Same rating, or half a level. Sample players, not a live USTA draw.</p></div></div>
    <div class="layout">
      <form class="panel" id="askform">
        <label class="field">Say it<textarea class="ask" name="text">${esc(ask.text || "")}</textarea></label>
        <div class="actions">
          <button class="btn" type="button" data-act="ask-read">Read it</button>
          <button class="btn ghost" type="button" data-act="ask-example" data-example="${esc(ASK_EXAMPLE)}">Central Park example</button>
        </div>
        <div class="heard">${heard.map((h) => `<span class="badge">${esc(h)}</span>`).join("")}</div>
        ${ask.placeNote ? `<p class="note">${esc(ask.placeNote)}</p>` : ""}
        <div class="fields" style="margin-top:12px">
          <div class="row2">
            <label class="field">Your NTRP<select name="ntrp">${levels}</select></label>
            <label class="field">Length<select name="minutes">
              ${[60, 90, 120].map((n) => `<option value="${n}" ${Number(ask.minutes) === n ? "selected" : ""}>${n} min</option>`).join("")}
            </select></label>
          </div>
          <div class="row2">
            <label class="field">Format<select name="format">
              ${["singles", "doubles", "mixed"].map((f) => `<option ${ask.format === f ? "selected" : ""}>${f}</option>`).join("")}
            </select></label>
            <label class="field">Style<select name="style">
              ${["baseline", "all-court", "serve-volley"].map((s) => `<option value="${s}" ${ask.style === s ? "selected" : ""}>${s}</option>`).join("")}
            </select></label>
          </div>
          <div class="row2">
            <label class="field">Day<select name="dow">${days}</select></label>
            <label class="field">Court<select name="facilityId">${banks}</select></label>
          </div>
          <div class="row2">
            <label class="field">Window opens<select name="start">${hours(ask.start)}</select></label>
            <label class="field">Window closes<select name="end">${hours(ask.end)}</select></label>
          </div>
        </div>
        <p class="meta">The sentence is read on this phone. A day, a clock window, a length, a park, singles or doubles, and a style fill the sheet. The fields stay editable.</p>
      </form>
      <div class="stepin">${cards}</div>
    </div>`;
}

function viewCoach() {
  if (!state.coach) state.coach = blankCoach();
  const c = state.coach;
  const step = state.coachStep || 1;
  const pct = Math.min(96, 8 + (step - 1) * 22);
  const goals = [
    ["shot", "Learn a shot", "A backhand volley, a kick serve, one swing."],
    ["game", "Build a weapon", "Make that shot show up in a match."],
    ["league", "Play league", "A weekly NTRP flight."],
    ["event", "Win an event", "Over 40, over 50, a club championship."]
  ];
  let body = "";
  if (step === 1) {
    body = `<div class="choices">${goals.map(([id, title, copy]) => `<button type="button" class="choice ${c.goal === id ? "on" : ""}" data-act="coach-goal" data-goal="${id}"><strong>${title}</strong><p class="meta">${copy}</p></button>`).join("")}</div>
      <label class="field" style="margin-top:12px">Or say the whole thing<textarea class="ask" name="custom" placeholder="I want to learn to hit a backhand volley">${esc(c.custom || "")}</textarea></label>
      <div class="actions" style="margin-top:8px">
        <button class="btn" type="button" data-act="coach-read">Read that</button>
        <button class="btn ghost" type="button" data-act="coach-example" data-example="I want to learn to hit a backhand volley">Backhand volley</button>
        <button class="btn ghost" type="button" data-act="coach-example" data-example="I want to win the over 40 event in my area">Over 40</button>
      </div>`;
  } else if (step === 2) {
    const list = c.goal === "event" ? EVENTS : SHOTS;
    const key = c.goal === "event" ? "event" : "shot";
    const current = c[key];
    body = `<div class="filters">${list.map((item) => `<button type="button" class="chip ${current === item ? "on" : ""}" data-act="coach-detail" data-key="${key}" data-value="${esc(item)}">${esc(item)}</button>`).join("")}</div>
      <label class="field">Add a line<input name="custom" value="${esc(c.custom || "")}" placeholder="In my area, this season"></label>`;
  } else if (step === 3) {
    body = `<div class="filters">${NTRP_LEVELS.map((n) => `<button type="button" class="chip ${Number(c.ntrp) === n ? "on" : ""}" data-act="coach-ntrp" data-value="${n}">${n.toFixed(1)}</button>`).join("")}</div>
      <p class="meta">2.5 is learning to rally. 3.5 holds a rally and keeps score. 4.0 plays a competitive league. 4.5 directs points. 5.0 and up is section-level.</p>
      <label class="field">Age, if it matters<input name="age" inputmode="numeric" value="${esc(c.age || "")}" placeholder="40"></label>`;
  } else if (step === 4) {
    const picked = c.objections || [];
    body = `<div class="choices">${OBJECTIONS.map(([id, label]) => `<label class="choice ${picked.includes(id) ? "on" : ""}"><strong>${label}</strong><input type="checkbox" name="objection" value="${id}" ${picked.includes(id) ? "checked" : ""}></label>`).join("")}</div>
      <p class="meta">These are the things a coach has to work around. Pick any of them.</p>`;
  } else if (step === 5) {
    const ranked = rankCoaches(c).slice(0, 3);
    body = `<p class="meta">Sample coaches for “${esc(coachDetail(c))}”. Not a USTA directory.</p>
      ${ranked.map(({ coach, why }, i) => `<article class="panel hit">
        <div class="who"><h2>${i === 0 ? "Best fit · " : ""}${esc(coach.name)}</h2><span class="dial">$${coach.rate}</span></div>
        <p>${esc(coach.line)}</p>
        <p class="meta">${esc(coach.hood)} · teaches to ${esc(coach.ntrp)} · ${esc(why)}</p>
        <button class="btn" type="button" data-act="coach-pick" data-coach="${esc(coach.id)}">Ask ${esc(coach.name.split(" ")[0])}</button>
      </article>`).join("")}`;
  } else {
    const lesson = (state.lessons || [])[0];
    const coach = lesson && DATA.coaches.find((x) => x.id === lesson.coachId);
    body = lesson ? `<article class="panel">
      <p class="kicker">Request saved on this phone</p>
      <h2>${esc(lesson.coachName)}</h2>
      <p>${esc(lesson.detail)}. $${lesson.rate} for the lesson in this demo.</p>
      <p class="meta">${esc(lesson.why || "")}</p>
      ${coach ? `<a class="btn" href="#/court/${esc(coach.facilityId)}">Book a court for the lesson</a>` : ""}
    </article>` : `<p>Pick a coach first.</p>`;
  }
  const last = step === 6;
  return `
    <div class="pagehead"><div><p class="kicker">Find a coach</p><h1>${step === 1 ? "What do you want?" : step === 5 ? "Three coaches." : step === 6 ? "You're set." : "A little more."}</h1></div></div>
    <div class="track slim" aria-hidden="true"><div class="roller" style="left:${pct}%"></div></div>
    <form class="panel stepin" id="coachform">
      ${body}
      ${last ? "" : `<div class="actions" style="margin-top:12px">
        ${step > 1 ? `<button class="btn ghost" type="button" data-act="coach-back">Back</button>` : ""}
        ${step < 5 ? `<button class="btn" type="button" data-act="coach-next">${step === 4 ? "See coaches" : "Continue"}</button>` : ""}
      </div>`}
    </form>`;
}

function viewMore() {
  const links = [["scan", "Scan in", "Open a gate with a pass."], ["balls", "Ball locker", "A can, a grip, a water."], ["rewards", "Break Point", "The ladder and the ceremony."], ["enroll", "Enroll courts", "One court, or a set."], ["about", "About", "What is real, and what is a demo."]];
  return `
    <div class="pagehead"><div><p class="kicker">More</p><h1>The rest of the bag.</h1></div></div>
    <div class="grid">${links.map(([id, title, copy]) => `<a class="card" href="#/${id}"><h3>${title}</h3><p class="meta">${copy}</p></a>`).join("")}</div>`;
}

function playClick(act, el) {
  if (act === "ask-read" || act === "ask-example") {
    readPlayForms();
    const text = act === "ask-example" ? el.dataset.example : (state.ask && state.ask.text);
    const ntrp = state.ask && state.ask.ntrp;
    state.ask = parseAsk(text, ntrp);
    render();
    return true;
  }
  if (act === "schedule-hit") {
    readPlayForms();
    const ask = state.ask;
    const player = DATA.players.find((p) => p.id === el.dataset.player);
    const f = byId(ask.facilityId);
    if (!player || !f) { toast("Pick a Chicago bank first."); return true; }
    const duration = Math.max(1, Math.ceil(Number(ask.minutes) / 60));
    const startAt = Number(el.dataset.start || ask.start);
    let start = null;
    let court = 0;
    for (let h = startAt; h <= ask.end - duration; h++) {
      for (let c = 1; c <= f.courts; c++) {
        if (spanFree(f, c, ask.date, h, duration)) { start = h; court = c; break; }
      }
      if (start != null) break;
    }
    if (start == null) { toast("That window is full. Try the next name, or another bank."); return true; }
    state.order = {
      facilityId: f.id, court, date: ask.date, start, duration, hopper: false,
      opponent: player.name, minutes: Number(ask.minutes), style: ask.style, format: ask.format, ntrp: Number(ask.ntrp)
    };
    state.pick = null;
    go("#/pay");
    return true;
  }
  if (act === "coach-goal") {
    readPlayForms();
    state.coach.goal = el.dataset.goal;
    state.coachStep = 2;
    blaze();
    render();
    return true;
  }
  if (act === "coach-example") {
    readPlayForms();
    state.coach.custom = el.dataset.example;
    const patch = parseCoachAsk(el.dataset.example);
    state.coach = Object.assign(state.coach, patch);
    if (patch.objections) state.coach.objections = patch.objections;
    state.coachStep = 5;
    blaze();
    render();
    return true;
  }
  if (act === "coach-read") {
    readPlayForms();
    const patch = parseCoachAsk(state.coach.custom || "");
    state.coach = Object.assign(state.coach, patch);
    if (patch.objections) state.coach.objections = patch.objections;
    state.coachStep = 5;
    blaze();
    render();
    return true;
  }
  if (act === "coach-detail") {
    readPlayForms();
    state.coach[el.dataset.key] = el.dataset.value;
    render();
    return true;
  }
  if (act === "coach-ntrp") {
    readPlayForms();
    state.coach.ntrp = el.dataset.value;
    render();
    return true;
  }
  if (act === "coach-next") {
    readPlayForms();
    state.coachStep = Math.min(5, (state.coachStep || 1) + 1);
    blaze();
    render();
    return true;
  }
  if (act === "coach-back") {
    readPlayForms();
    state.coachStep = Math.max(1, (state.coachStep || 1) - 1);
    render();
    return true;
  }
  if (act === "coach-pick") {
    readPlayForms();
    const coach = DATA.coaches.find((x) => x.id === el.dataset.coach);
    if (!coach) return true;
    const ranked = rankCoaches(state.coach).find((row) => row.coach.id === coach.id);
    state.lessons = state.lessons || [];
    state.lessons.unshift({
      id: uid(), coachId: coach.id, coachName: coach.name, rate: coach.rate,
      detail: coachDetail(state.coach), why: ranked ? ranked.why : "", at: Date.now()
    });
    state.coachStep = 6;
    save();
    blaze();
    render();
    toast("Request saved on this phone.");
    return true;
  }
  return false;
}
