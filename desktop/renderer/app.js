const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const savedApiUrl = localStorage.getItem("hitrate_api_url");
const normalizedApiUrl =
  savedApiUrl && /^https?:\/\/162\.35\.229\.37\/?$/i.test(savedApiUrl)
    ? "https://162-35-229-37.sslip.io"
    : savedApiUrl;
if (normalizedApiUrl && normalizedApiUrl !== savedApiUrl) {
  localStorage.setItem("hitrate_api_url", normalizedApiUrl);
}

const state = {
  apiUrl: normalizedApiUrl || window.hitrateEnv?.defaultApiUrl || "https://162-35-229-37.sslip.io",
  ads: [],
  currentCard: null,
  lastDiffRequest: null,
  wizard: {
    step: 0,
    uploadedImagePath: null,
    localPreviewUrl: null,
    createdAdId: null,
    qrUrl: null,
    analysed: false,
  },
};

function apiBase() {
  return state.apiUrl.replace(/\/$/, "");
}

async function api(path, options = {}) {
  const res = await fetch(`${apiBase()}${path}`, options);
  const contentType = res.headers.get("content-type") || "";
  const body = contentType.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) {
    throw new Error(body?.error || `Ошибка сервера (${res.status})`);
  }
  return body;
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("on"), 2600);
}

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function checkRowHtml(textHtml, variant = false, id = "") {
  const isWarn = variant === true || variant === "warn";
  const isNotice = variant === "notice";
  const icon = isWarn || isNotice
    ? `<svg viewBox="0 0 24 24"><path d="M12 8v5"/><path d="M12 16.5v.5"/></svg>`
    : `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`;
  const cls = isWarn ? " warn" : isNotice ? " notice" : "";
  return `<div class="check-row${cls}"${id ? ` id="${id}"` : ""}><span class="check-badge">${icon}</span><span>${textHtml}</span></div>`;
}

function moodIcon(verdict, score, large = false) {
  let type = "none";
  let title = "Анализ не запускался";
  const numScore = score !== undefined && score !== null ? Number(score) : null;

  if (verdict) {
    if (numScore !== null && numScore >= 45 && numScore < 60) {
      type = "meh";
      title = `Спорная оценка (${numScore}/100)`;
    } else if (verdict === "green" || (numScore !== null && numScore >= 60)) {
      type = "smile";
      title = numScore !== null ? `Положительный прогноз (${numScore}/100)` : "Положительный прогноз";
    } else {
      type = "angry";
      title = numScore !== null ? `Есть риски (${numScore}/100)` : "Есть риски";
    }
  }

  let paths = "";
  if (type === "smile") {
    paths = `
      <circle cx="12" cy="12" r="10"/>
      <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
      <line class="m-eye" x1="9" x2="9.01" y1="9" y2="9"/>
      <line class="m-eye" x1="15" x2="15.01" y1="9" y2="9"/>`;
  } else if (type === "angry") {
    paths = `
      <circle cx="12" cy="12" r="10"/>
      <path d="M16 16s-1.5-2-4-2-4 2-4 2"/>
      <path class="m-brow-l" d="M7.5 8 10 9"/>
      <path class="m-brow-r" d="m14 9 2.5-1"/>
      <path class="m-eye" d="M9 10h.01"/>
      <path class="m-eye" d="M15 10h.01"/>`;
  } else {
    paths = `
      <circle cx="12" cy="12" r="10"/>
      <line class="m-mouth" x1="8" x2="16" y1="15" y2="15"/>
      <line class="m-eye" x1="9" x2="9.01" y1="9" y2="9"/>
      <line class="m-eye" x1="15" x2="15.01" y1="9" y2="9"/>`;
  }

  return `<span class="mood-ic ${type}${large ? " lg" : ""}" title="${title}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg></span>`;
}

function statusIcon(status) {
  const map = {
    active: {
      cls: "ok",
      label: "Активна",
      icon: `<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`,
    },
    paused: {
      cls: "ink",
      label: "На паузе",
      icon: `<svg viewBox="0 0 24 24"><line x1="9" y1="5" x2="9" y2="19"/><line x1="15" y1="5" x2="15" y2="19"/></svg>`,
    },
    archived: {
      cls: "",
      label: "В архиве",
      icon: `<svg viewBox="0 0 24 24"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/></svg>`,
    },
    draft: {
      cls: "",
      label: "Черновик",
      icon: `<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`,
    },
  };
  const s = map[status] || map.draft;
  return `<span class="status-ic ${s.cls}" title="${s.label}" aria-label="${s.label}">${s.icon}</span>`;
}

function openModal(id) {
  $("#o-" + id).classList.add("on");
}
function closeModals() {
  $$(".ov").forEach((m) => m.classList.remove("on"));
}

function go(viewId) {
  $$(".view").forEach((v) => v.classList.remove("on"));
  $("#v-" + viewId).classList.add("on");
  $$(".nav[data-go]").forEach((n) => n.classList.toggle("on", n.dataset.go === (viewId === "card" ? "ads" : viewId)));
  $(".main").scrollTop = 0;
}

/* ============ ПРОВЕРКА СЕРВЕРА ============ */
async function checkServer(targetUrl = apiBase()) {
  $("#srvStatus").className = "srv-state";
  $("#srvStatus").textContent = "Проверка...";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${targetUrl.replace(/\/$/, "")}/api/health`, {
      signal: controller.signal,
    });
    const h = await res.json();
    if (res.ok && h.ok && h.db === "connected") {
      $("#srvStatus").className = "srv-state ok";
      $("#srvStatus").textContent = "Подключено (БД OK)";
      $("#openSettings").classList.remove("err");
      return true;
    }
  } catch {
    // ignore
  } finally {
    clearTimeout(timer);
  }
  $("#srvStatus").className = "srv-state err";
  $("#srvStatus").textContent = "Нет связи";
  $("#openSettings").classList.add("err");
  return false;
}

function renderAdsSkeleton(count = 3) {
  $("#adGrid").innerHTML = Array.from({ length: count })
    .map(
      () => `
      <div class="card sk-anim">
        <div class="sk sk-card-poster"></div>
        <div class="row sp">
          <div class="sk" style="height:18px;width:58%"></div>
          <div class="sk circle" style="width:22px;height:22px"></div>
        </div>
        <div class="sk" style="height:13px;width:78%;margin:10px 0 18px"></div>
        <div class="row sp" style="align-items:flex-end">
          <div>
            <div class="sk" style="height:28px;width:54px"></div>
            <div class="sk" style="height:12px;width:70px;margin-top:8px"></div>
          </div>
          <div class="sk circle" style="width:20px;height:20px"></div>
        </div>
      </div>`
    )
    .join("");
}

function renderCardSkeleton() {
  $("#cardTitle").innerHTML = `<span class="sk sk-anim" style="height:32px;width:240px"></span>`;
  $("#cardSub").innerHTML = `<span class="sk sk-anim" style="height:14px;width:190px;margin-top:8px"></span>`;
  $("#cardChips").innerHTML = `
    <span class="sk circle sk-anim" style="width:20px;height:20px"></span>
    <span class="sk sk-anim" style="height:24px;width:110px;border-radius:999px"></span>
    <span class="sk sk-anim" style="height:24px;width:88px;border-radius:999px"></span>
  `;
  const thumb = $("#cardThumb");
  thumb.className = "poster sk sk-anim";
  thumb.style.backgroundImage = "";
  $("#cardThumbText").textContent = "";
  $("#cardThumbWrap").classList.remove("has-preview");
  $("#cardFullImg").removeAttribute("src");

  $("#chartSvg").innerHTML = `
    <g class="sk-anim">
      <rect x="0" y="20" width="600" height="165" rx="12" fill="var(--sk)"/>
    </g>
  `;
  $("#chartHint").innerHTML = `<span class="sk sk-anim" style="height:12px;width:230px"></span>`;

  $("#cardAiSummary").innerHTML = `
    <div class="sk-anim" style="margin-top:18px">
      <div class="row" style="gap:14px;margin-bottom:16px">
        <div class="sk circle" style="width:52px;height:52px;flex-shrink:0"></div>
        <div style="flex:1">
          <div class="sk" style="height:18px;width:72%;margin-bottom:8px"></div>
          <div class="sk" style="height:14px;width:90%"></div>
        </div>
      </div>
      <div class="sk" style="height:56px;width:100%;border-radius:14px"></div>
    </div>
  `;

  $("#kpiGrid").innerHTML = Array.from({ length: 4 })
    .map(
      () => `
      <div class="kpi-cell sk-anim">
        <div class="sk" style="height:12px;width:72px;margin-bottom:10px"></div>
        <div class="sk" style="height:28px;width:64px"></div>
        <div class="sk" style="height:11px;width:90px;margin-top:8px"></div>
      </div>`
    )
    .join("");

  $("#p-ai").innerHTML = `
    <div class="sk-anim" style="display:grid;gap:12px">
      <div class="sk" style="height:16px;width:45%"></div>
      <div class="sk" style="height:14px;width:85%"></div>
      <div class="sk" style="height:14px;width:72%"></div>
    </div>
  `;
  $("#p-hist").innerHTML = `
    <div class="sk-anim" style="display:grid;gap:10px">
      <div class="sk" style="height:14px;width:90%"></div>
      <div class="sk" style="height:14px;width:75%"></div>
    </div>
  `;
}

/* ============ ГЛАВНЫЙ ЭКРАН: ЛИСТОВКИ ============ */
async function loadAds() {
  renderAdsSkeleton();
  const days = $("#daysFilter").value;
  const status = $("#statusFilter").value;
  const params = new URLSearchParams();
  if (Number(days) > 0) params.set("days", days);
  if (status) params.set("status", status);

  try {
    state.ads = await api(`/api/ads?${params.toString()}`);
    renderAds();
  } catch (err) {
    $("#adGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Ошибка загрузки: ${esc(err.message)}</div>`;
  }
}

function renderAds() {
  if (!state.ads.length) {
    $("#adGrid").innerHTML = `<div class="empty" style="grid-column:1/-1">Листовок пока нет. Нажмите «+ Добавить листовку».</div>`;
    return;
  }

  $("#adGrid").innerHTML = state.ads
    .map((a, idx) => {
      const imgUrl = a.image_path ? `${apiBase()}${a.image_path}` : "";
      const posterStyle = imgUrl ? `background-image:url('${imgUrl}')` : "";
      const posterCls = imgUrl ? "poster has-img" : `poster ${idx % 2 ? "b" : ""}`;
      const qrUrl = `${apiBase()}/api/qr/${a.id}/image?format=png`;
      return `
      <div class="ad-stage" data-ad-id="${a.id}">
        <div class="ad-tilt">
          <article class="card ad-card">
            <div class="ad-face ad-front">
              <div class="${posterCls}" style="margin-bottom:16px;aspect-ratio:4/5;${posterStyle}">
                <p>${esc(a.print_size)}</p>
                <strong>${esc(a.title)}</strong>
              </div>
              <div class="row sp" style="align-items:flex-start">
                <h3>${esc(a.title)}</h3>
                ${moodIcon(a.ai_verdict, a.ai_score)}
              </div>
              <p class="mute ad-sub" style="margin:6px 0 14px">${esc(a.print_size)} · тираж ${Number(a.print_run).toLocaleString("ru")} шт.</p>
              <div class="row sp ad-foot">
                <div class="kpi"><div class="num">${Number(a.valid_clicks).toLocaleString("ru")}</div><div class="mute">переходов</div></div>
                ${statusIcon(a.status)}
              </div>
              <div class="ad-glare"></div>
            </div>
            <div class="ad-face ad-back">
              <div class="ad-back-qr"><img data-src="${qrUrl}" alt="QR"></div>
              <div class="ad-back-title">${esc(a.title)}</div>
              <div class="ad-back-code">${esc(a.short_code || "")}</div>
              <div class="ad-back-hint">Нажмите, чтобы перевернуть обратно</div>
              <div class="ad-glare"></div>
            </div>
          </article>
        </div>
      </div>`;
    })
    .join("");

  $$("#adGrid .ad-stage[data-ad-id]").forEach((stage) => {
    const adId = Number(stage.dataset.adId);
    stage.onpointermove = (e) => {
      const rect = stage.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      const maxTilt = 4.5;
      stage.style.setProperty("--rx", `${((0.5 - y) * 2 * maxTilt).toFixed(2)}deg`);
      stage.style.setProperty("--ry", `${((x - 0.5) * 2 * maxTilt).toFixed(2)}deg`);
      stage.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
      stage.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
      stage.style.setProperty("--g", "1");
    };
    stage.onpointerleave = () => {
      stage.style.setProperty("--rx", "0deg");
      stage.style.setProperty("--ry", "0deg");
      stage.style.setProperty("--g", "0");
    };
    stage.onclick = (e) => {
      if (stage.classList.contains("flipped")) {
        stage.classList.remove("flipped");
        return;
      }
      if (e.target.closest(".poster, h3, .ad-sub, .kpi, .mood-ic, .status-ic")) {
        openCard(adId);
        return;
      }
      const qrImg = stage.querySelector(".ad-back-qr img");
      if (qrImg && !qrImg.getAttribute("src")) qrImg.src = qrImg.dataset.src;
      stage.classList.add("flipped");
    };
    stage.oncontextmenu = (e) => {
      e.preventDefault();
      showCtxMenu(e.clientX, e.clientY, adId);
    };
  });
}

let ctxTargetAdId = null;
function showCtxMenu(x, y, adId) {
  ctxTargetAdId = adId;
  const menu = $("#ctxMenu");
  menu.hidden = false;
  menu.style.left = "0px";
  menu.style.top = "0px";
  const mw = menu.offsetWidth || 172;
  const mh = menu.offsetHeight || 90;
  const px = Math.min(x, window.innerWidth - mw - 12);
  const py = Math.min(y, window.innerHeight - mh - 12);
  menu.style.left = Math.max(8, px) + "px";
  menu.style.top = Math.max(8, py) + "px";
}

function hideCtxMenu() {
  const menu = $("#ctxMenu");
  if (menu) menu.hidden = true;
  ctxTargetAdId = null;
}

/* ============ ЭКРАН 3: КАРТОЧКА АНАЛИТИКИ ============ */
async function openCard(adId) {
  go("card");
  renderCardSkeleton();
  try {
    const data = await api(`/api/ads/${adId}`);
    state.currentCard = data;
    renderCard(data);
  } catch (err) {
    toast(err.message);
  }
}

function renderChart(daily) {
  const svg = $("#chartSvg");
  const tip = $("#chartTip");
  if (tip) tip.classList.remove("show");
  svg.onmousemove = null;
  svg.onmouseleave = null;

  if (!daily.length) {
    svg.innerHTML = `
      <g stroke="var(--line)" stroke-width="1">
        <path d="M16 36H584M16 84H584M16 132H584"/>
      </g>
      <path d="M16 172H584" stroke="var(--mute)" stroke-width="1.2" stroke-dasharray="4 4" opacity=".35"/>
      <rect x="176" y="68" width="248" height="34" rx="17" fill="var(--card-bg)" stroke="var(--line)"/>
      <text x="300" y="89" text-anchor="middle" fill="var(--mute)" font-size="12.5" font-weight="600">Пока нет переходов по QR</text>
    `;
    $("#chartHint").textContent = "График появится после первого сканирования.";
    return;
  }

  // Строим непрерывную шкалу минимум за 7 дней (чтобы график не схлопывался в 1 точку)
  const mapByDay = new Map(daily.map((d) => [d.day, Number(d.clicks) || 0]));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const earliestRaw = new Date(daily[0].day + "T00:00:00Z");
  const minStart = new Date(today);
  minStart.setUTCDate(minStart.getUTCDate() - 6);
  const startDate = earliestRaw < minStart ? earliestRaw : minStart;

  const series = [];
  const cur = new Date(startDate);
  while (cur <= today && series.length < 45) {
    const iso = cur.toISOString().slice(0, 10);
    const label = `${String(cur.getUTCDate()).padStart(2, "0")}.${String(cur.getUTCMonth() + 1).padStart(2, "0")}`;
    series.push({ day: iso, label, clicks: mapByDay.get(iso) || 0 });
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  const max = Math.max(...series.map((d) => d.clicks), 1);
  const totalClicks = series.reduce((s, d) => s + d.clicks, 0);
  const avg = totalClicks / series.length;
  const padL = 32;
  const padR = 14;
  const padT = 24;
  const baseY = 172;
  const plotW = 600 - padL - padR;
  const plotH = baseY - padT;
  const stepX = series.length > 1 ? plotW / (series.length - 1) : 0;

  const pts = series.map((d, i) => ({
    x: Math.round(padL + i * stepX),
    y: Math.round(baseY - (d.clicks / max) * plotH),
    ...d,
  }));

  // Плавная горизонтальная S-кривая + сегментная раскраска (активные vs нулевые участки)
  let lineD = `M${pts[0].x} ${pts[0].y}`;
  const segs = [];
  for (let i = 1; i < pts.length; i++) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const cx = Math.round((p0.x + p1.x) / 2);
    const segD = `M${p0.x} ${p0.y} C${cx} ${p0.y} ${cx} ${p1.y} ${p1.x} ${p1.y}`;
    lineD += ` C${cx} ${p0.y} ${cx} ${p1.y} ${p1.x} ${p1.y}`;
    const active = p0.clicks > 0 || p1.clicks > 0;
    segs.push(
      `<path d="${segD}" fill="none" stroke="${active ? "#e10600" : "var(--mute)"}" stroke-width="${active ? "2.6" : "1.8"}" stroke-opacity="${active ? "1" : "0.35"}" stroke-linecap="round"/>`
    );
  }
  const areaD = `${lineD} L${pts[pts.length - 1].x} ${baseY} L${pts[0].x} ${baseY} Z`;

  // Сетка Y (0, середина, максимум) + линия среднего уровня
  const midVal = Math.round(max / 2);
  const midY = Math.round(baseY - (midVal / max) * plotH);
  const avgY = Math.round(baseY - (avg / max) * plotH);
  const avgLine =
    avg > 0 && avg < max
      ? `<g>
          <line x1="${padL}" y1="${avgY}" x2="${600 - padR}" y2="${avgY}" stroke="var(--ink)" stroke-opacity=".22" stroke-width="1" stroke-dasharray="4 4"/>
          <text x="${600 - padR}" y="${avgY - 5}" text-anchor="end" fill="var(--mute)" font-size="10" font-weight="600">ср. ${avg >= 10 ? Math.round(avg) : avg.toFixed(1)}</text>
        </g>`
      : "";

  const grid = `
    <g stroke="var(--line)" stroke-width="1">
      <path d="M${padL} ${padT}H${600 - padR}"/>
      <path d="M${padL} ${midY}H${600 - padR}"/>
      <path d="M${padL} ${baseY}H${600 - padR}"/>
    </g>
    ${avgLine}
    <g fill="var(--mute)" font-size="11" text-anchor="end">
      <text x="${padL - 8}" y="${padT + 4}">${max}</text>
      ${midVal > 0 && midVal < max ? `<text x="${padL - 8}" y="${midY + 4}">${midVal}</text>` : ""}
      <text x="${padL - 8}" y="${baseY + 4}">0</text>
    </g>
  `;

  // Подписи дат по X
  const labelStep = series.length > 14 ? 3 : series.length > 9 ? 2 : 1;
  const xLabels = pts
    .map((p, i) =>
      i % labelStep === 0 || i === pts.length - 1
        ? `<text x="${p.x}" y="192" text-anchor="middle" fill="var(--mute)" font-size="11">${p.label}</text>`
        : ""
    )
    .join("");

  // Точки (пик подписываем явно, остальные детали видны в тултипе при наведении)
  let peakShown = false;
  const dots = pts
    .map((p) => {
      if (p.clicks <= 0) {
        return `<circle cx="${p.x}" cy="${p.y}" r="2.2" fill="var(--line)"/>`;
      }
      const isPeak = !peakShown && p.clicks === max;
      if (isPeak) peakShown = true;
      return `
        <circle cx="${p.x}" cy="${p.y}" r="${isPeak ? "4.5" : "3.5"}" fill="#e10600" stroke="var(--card-bg)" stroke-width="1.5"/>
        ${isPeak ? `<text x="${p.x}" y="${p.y - 9}" text-anchor="middle" fill="var(--ink)" font-size="11" font-weight="700">${p.clicks}</text>` : ""}
      `;
    })
    .join("");

  svg.innerHTML = `
    <defs>
      <linearGradient id="hitChartGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#e10600" stop-opacity=".24"/>
        <stop offset="100%" stop-color="#e10600" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${grid}
    <g class="chart-anim">
      <path d="${areaD}" fill="url(#hitChartGrad)"/>
      ${segs.join("")}
      ${dots}
    </g>
    ${xLabels}
    <g id="chartHover" opacity="0" style="pointer-events:none;transition:opacity .12s ease">
      <line id="chartGuide" x1="0" y1="${padT}" x2="0" y2="${baseY}" stroke="var(--ink)" stroke-opacity=".25" stroke-width="1" stroke-dasharray="3 3"/>
      <circle id="chartActiveHalo" cx="0" cy="0" r="9" fill="#e10600" fill-opacity=".16"/>
      <circle id="chartActiveDot" cx="0" cy="0" r="4.5" fill="#e10600" stroke="var(--card-bg)" stroke-width="2"/>
    </g>
  `;

  const hoverG = $("#chartHover");
  const guide = $("#chartGuide");
  const halo = $("#chartActiveHalo");
  const activeDot = $("#chartActiveDot");

  svg.onmousemove = (e) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * 600;
    let nearest = pts[0];
    let bestDist = Infinity;
    for (const p of pts) {
      const d = Math.abs(p.x - svgX);
      if (d < bestDist) {
        bestDist = d;
        nearest = p;
      }
    }
    const color = nearest.clicks > 0 ? "#e10600" : "var(--mute)";
    guide.setAttribute("x1", nearest.x);
    guide.setAttribute("x2", nearest.x);
    halo.setAttribute("cx", nearest.x);
    halo.setAttribute("cy", nearest.y);
    halo.setAttribute("fill", color);
    activeDot.setAttribute("cx", nearest.x);
    activeDot.setAttribute("cy", nearest.y);
    activeDot.setAttribute("fill", color);
    hoverG.setAttribute("opacity", "1");

    if (tip) {
      const leftPx = Math.max(46, Math.min(rect.width - 46, (nearest.x / 600) * rect.width));
      const topPx = (nearest.y / 200) * rect.height;
      tip.style.left = `${leftPx}px`;
      tip.style.top = `${topPx}px`;
      tip.innerHTML = `
        <div class="chart-tip-date">${nearest.label} (${nearest.day})</div>
        <div class="chart-tip-row">
          <span class="chart-tip-dot" style="background:${color}"></span>
          <span>${nearest.clicks} ${nearest.clicks === 1 ? "переход" : nearest.clicks >= 2 && nearest.clicks <= 4 ? "перехода" : "переходов"}</span>
        </div>
      `;
      tip.classList.add("show");
    }
  };

  svg.onmouseleave = () => {
    hoverG.setAttribute("opacity", "0");
    if (tip) tip.classList.remove("show");
  };

  $("#chartHint").textContent = `Период: ${series[0].label} – ${series[series.length - 1].label} · пик ${max} в день`;
}

function renderCard(data) {
  const { ad, qr_url, kpi, daily, ai, history } = data;
  $("#cardTitle").textContent = ad.title;
  $("#cardSub").textContent = ad.goal ? `Цель: ${ad.goal}` : "Цель не указана";

  const thumb = $("#cardThumb");
  const thumbWrap = $("#cardThumbWrap");
  if (ad.image_path) {
    const fullUrl = `${apiBase()}${ad.image_path}`;
    thumb.className = "poster has-img";
    thumb.style.backgroundImage = `url('${fullUrl}')`;
    $("#cardFullImg").src = fullUrl;
    thumbWrap.classList.add("has-preview");
  } else {
    thumb.className = "poster";
    thumb.style.backgroundImage = "";
    $("#cardThumbText").textContent = ad.title.slice(0, 12);
    $("#cardFullImg").removeAttribute("src");
    thumbWrap.classList.remove("has-preview");
  }

  $("#cardChips").innerHTML = `
    ${statusIcon(ad.status)}
    <span class="chip">${esc(ad.print_size)}</span>
    ${ad.short_code ? `<button type="button" class="chip chip-copy" id="copyQrChip" title="Нажмите, чтобы скопировать ссылку QR">${esc(ad.short_code)}</button>` : ""}
  `;
  const copyBtn = $("#copyQrChip");
  if (copyBtn && qr_url) {
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(qr_url);
      toast("Ссылка QR скопирована");
    };
  }

  $("#btnTogglePause").textContent = ad.status === "active" ? "Пауза" : "Активировать";

  renderChart(daily);

  // Прогноз ИИ
  if (ai) {
    const scoreVal = Math.round(Number(ai.score) || 0);
    let label = "Есть риски";
    if (scoreVal >= 45 && scoreVal < 60) label = "Спорный макет";
    else if (ai.verdict === "green" || scoreVal >= 60) label = "Сильный макет";
    const simText = ai.similar_count > 0 ? ` · похожих: ${ai.similar_count}` : "";

    $("#cardAiSummary").innerHTML = `
      <div class="row" style="margin:18px 0">
        ${moodIcon(ai.verdict, ai.score, true)}
        <div>
          <b style="font-size:16px">${label}</b>
          <p class="mute">Оценка ${scoreVal} из 100${simText}</p>
        </div>
      </div>
      <div class="note">${esc(ai.summary)}</div>
    `;
  } else {
    $("#cardAiSummary").innerHTML = `
      <p class="mute" style="margin:18px 0">Проверка для этой листовки ещё не запускалась.</p>
      <button class="btn blk sm" id="btnRunAiNow">Проверить макет</button>
    `;
    $("#btnRunAiNow").onclick = async () => {
      $("#cardAiSummary").innerHTML = `
        <div class="sk-anim" style="margin-top:18px">
          <div class="row" style="gap:14px;margin-bottom:16px">
            <div class="sk circle" style="width:52px;height:52px;flex-shrink:0"></div>
            <div style="flex:1">
              <div class="sk" style="height:18px;width:72%;margin-bottom:8px"></div>
              <div class="sk" style="height:14px;width:90%"></div>
            </div>
          </div>
          <div class="sk" style="height:56px;width:100%;border-radius:14px"></div>
        </div>
      `;
      try {
        await api(`/api/ads/${ad.id}/analyze`, { method: "POST" });
        openCard(ad.id);
      } catch (err) {
        toast(err.message);
        openCard(ad.id);
      }
    };
  }

  // Компактная 4-колоночная полоса метрик
  const cpc = kpi.cost_per_click !== null ? `${kpi.cost_per_click.toLocaleString("ru")} ₽` : "—";
  const clicksSub = kpi.valid_clicks > 0
    ? `~${kpi.unique_visitors.toLocaleString("ru")} уник.${kpi.excluded_clicks > 0 ? ` · ${kpi.excluded_clicks} отсеяно` : ""}`
    : (kpi.excluded_clicks > 0 ? `${kpi.excluded_clicks} тест/ботов` : "Сканирований ещё не было");
  const rateVal = ad.print_run > 0 ? kpi.rate_per_100 : "—";
  const rateSub = ad.print_run > 0 ? "на 100 шт. тиража" : "тираж не указан";

  $("#kpiGrid").innerHTML = `
    <div class="kpi-cell">
      <div class="kpi-label">Переходы</div>
      <div class="kpi-val">${kpi.valid_clicks.toLocaleString("ru")}</div>
      <div class="kpi-sub">${clicksSub}</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">Отклик</div>
      <div class="kpi-val">${rateVal}</div>
      <div class="kpi-sub">${rateSub}</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">Цена перехода</div>
      <div class="kpi-val">${cpc}</div>
      <div class="kpi-sub">${kpi.cost_per_click !== null ? "в среднем по бюджету" : "появится после переходов"}</div>
    </div>
    <div class="kpi-cell">
      <div class="kpi-label">Бюджет и тираж</div>
      <div class="kpi-val">${Number(kpi.total_cost).toLocaleString("ru")} ₽</div>
      <div class="kpi-sub">${Number(ad.print_run).toLocaleString("ru")} шт. напечатано</div>
    </div>
  `;

  // Вкладка: Анализ ИИ
  if (ai) {
    const pros = Array.isArray(ai.pros_json) ? ai.pros_json : [];
    const cons = Array.isArray(ai.cons_json) ? ai.cons_json : [];
    $("#p-ai").innerHTML = `
      <details open><summary>Главный элемент и цель</summary>
        <ul>
          <li><b>Главный элемент:</b> ${esc(ai.main_element)}</li>
          <li><b>Главная цель:</b> ${esc(ai.main_goal)}</li>
        </ul>
      </details>
      <details open><summary>Почему может сработать (${pros.length})</summary>
        <ul>${pros.map((p) => `<li>${esc(p)}</li>`).join("") || "<li>Нет данных</li>"}</ul>
      </details>
      <details open><summary>Почему может не сработать (${cons.length})</summary>
        <ul>${cons.map((c) => `<li>${esc(c)}</li>`).join("") || "<li>Замечаний нет</li>"}</ul>
      </details>
    `;
  } else {
    $("#p-ai").innerHTML = `<p class="mute">Разбор макета ещё не выполнен.</p>`;
  }

  // Вкладка: История ссылок
  const rows = history
    .map(
      (h) =>
        `<tr><td>${new Date(h.changed_at).toLocaleString("ru")}</td><td>${esc(h.old_url || "-")} → <b>${esc(h.new_url)}</b></td></tr>`
    )
    .join("");

  $("#p-hist").innerHTML = `
    <table>
      <tr><th>Дата</th><th>Событие</th></tr>
      ${rows || `<tr><td>${new Date(ad.created_at).toLocaleString("ru")}</td><td>Создан QR (${esc(qr_url || "-")}) → ${esc(ad.target_url || "-")}</td></tr>`}
    </table>
  `;
}

/* ============ МАСТЕР ДОБАВЛЕНИЯ ЛИСТОВКИ ============ */
const WIZ_TITLES = [
  ["Макет", "Выберите размер и загрузите изображение листовки"],
  ["Данные", "Название, цель, предложение и ссылка для QR"],
  ["Анализ", "Проверяем макет и считаем предварительный прогноз"],
  ["QR", "Разместите уникальный QR поверх макета или скачайте его"],
  ["Расходы и тираж", "Нужны для расчёта стоимости перехода и отклика"],
  ["Активация", "Последняя проверка перед запуском листовки"],
];

function resetWizard() {
  state.wizard = {
    step: 0,
    uploadedImagePath: null,
    localPreviewUrl: null,
    createdAdId: null,
    qrUrl: null,
    analysed: false,
  };

  $("#wAdTitle").value = "";
  $("#wAdGoal").value = "";
  $("#wAdOffer").value = "";
  $("#wAdAudience").value = "";
  $("#wTargetUrl").value = "";
  $("#c1").value = "6";
  $("#c2").value = "1000";
  $("#c3").value = "0";
  $("#cFree").checked = false;
  $("#scanRes").textContent = "";
  $("#wPrintSize").innerHTML = DEFAULT_SIZE_OPTIONS.map((o) => `<option>${esc(o)}</option>`).join("");
  $("#wSizeHint").textContent = "Определится после загрузки макета";
  updateCostPreview();

  $("#drop").innerHTML = `
    <svg class="drop-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="3"/>
      <circle cx="8.5" cy="8.5" r="1.5"/>
      <path d="m21 15-5-5L5 21"/>
    </svg>
    <p class="drop-title">Выбрать макет</p>
    <p class="mute" style="font-size:12.5px">PNG или JPG · нажмите или перетащите файл</p>
  `;
  wizShowStep(0);
}

function wizShowStep(step) {
  state.wizard.step = step;
  $$(".wp").forEach((p) => (p.hidden = Number(p.dataset.s) !== step));
  $$("#wSteps i").forEach((d, i) => (d.className = i < step ? "done" : i === step ? "on" : ""));
  $("#wTitle").textContent = WIZ_TITLES[step][0];
  $("#wSub").textContent = WIZ_TITLES[step][1];
  $("#wBack").style.visibility = step > 0 ? "visible" : "hidden";
  $("#wNext").textContent = step === 5 ? "Активировать" : step === 3 ? "Готово, QR на месте" : "Далее";
  $("#wNext").disabled = step === 2 && !state.wizard.analysed;
  if (step === 5) {
    $("#readyChecks").innerHTML = [
      checkRowHtml("Название, цель и ссылка заполнены"),
      checkRowHtml("Уникальный QR сгенерирован"),
      checkRowHtml("Расходы и тираж сохранены"),
    ].join("");
  }
}

function updateCostPreview() {
  const free = $("#cFree").checked;
  const total = free ? 0 : (Number($("#c1").value) || 0) * (Number($("#c2").value) || 0) + (Number($("#c3").value) || 0);
  $("#tot").textContent = `${Math.round(total).toLocaleString("ru")} ₽`;
}

async function wizardNext() {
  const s = state.wizard.step;

  // Шаг 0 -> 1
  if (s === 0) {
    wizShowStep(1);
    return;
  }

  // Шаг 1 -> 2: создаём черновик объявления в PostgreSQL и запускаем ИИ-анализ
  if (s === 1) {
    const title = $("#wAdTitle").value.trim();
    const targetUrl = $("#wTargetUrl").value.trim();
    if (!title) return toast("Введите название листовки");
    if (!/^https?:\/\//i.test(targetUrl)) return toast("Ссылка должна начинаться с http:// или https://");

    try {
      if (!state.wizard.createdAdId) {
        const created = await api("/api/ads", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            print_size: $("#wPrintSize").value,
            goal: $("#wAdGoal").value.trim(),
            offer: $("#wAdOffer").value.trim(),
            audience: $("#wAdAudience").value.trim(),
            target_url: targetUrl,
            image_path: state.wizard.uploadedImagePath,
            status: "draft",
          }),
        });
        state.wizard.createdAdId = created.ad.id;
        state.wizard.qrUrl = created.qr_url;
      } else {
        await api(`/api/ads/${state.wizard.createdAdId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            print_size: $("#wPrintSize").value,
            goal: $("#wAdGoal").value.trim(),
            offer: $("#wAdOffer").value.trim(),
            audience: $("#wAdAudience").value.trim(),
          }),
        });
        await api(`/api/qr/${state.wizard.createdAdId}/target`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ target_url: targetUrl }),
        });
      }

      wizShowStep(2);
      await runWizardAnalysis();
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  // Шаг 2 -> 3: подготовка редактора QR
  if (s === 2) {
    setupQrStage();
    wizShowStep(3);
    return;
  }

  // Шаг 3 -> 4
  if (s === 3) {
    wizShowStep(4);
    return;
  }

  // Шаг 4 -> 5: сохраняем расходы и тираж
  if (s === 4) {
    try {
      await api(`/api/ads/${state.wizard.createdAdId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unit_cost: Number($("#c1").value) || 0,
          print_run: Number($("#c2").value) || 0,
          extra_cost: Number($("#c3").value) || 0,
          is_free: $("#cFree").checked,
        }),
      });
      wizShowStep(5);
    } catch (err) {
      toast(err.message);
    }
    return;
  }

  // Шаг 5: Активация!
  if (s === 5) {
    try {
      await api(`/api/ads/${state.wizard.createdAdId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "active" }),
      });
      closeModals();
      toast("Листовка активна!");
      await openCard(state.wizard.createdAdId);
    } catch (err) {
      toast(err.message);
    }
  }
}

async function runWizardAnalysis() {
  const steps = [
    "Читаю данные и макет листовки",
    "Определяю главный элемент и цель",
    "Ищу похожие листовки в истории БД",
    "Взвешиваю аргументы «за» и «против»",
  ];
  const box = $("#chks");
  const resBox = $("#res");
  resBox.innerHTML = `
    <div class="sk-anim" style="margin-top:16px">
      <div class="row" style="gap:14px;margin-bottom:16px">
        <div class="sk circle" style="width:52px;height:52px;flex-shrink:0"></div>
        <div style="flex:1">
          <div class="sk" style="height:18px;width:50%;margin-bottom:8px"></div>
          <div class="sk" style="height:14px;width:75%"></div>
        </div>
      </div>
      <div class="grid g2">
        <div class="sk" style="height:76px;border-radius:14px"></div>
        <div class="sk" style="height:76px;border-radius:14px"></div>
      </div>
    </div>
  `;
  resBox.classList.add("on");
  box.innerHTML = steps
    .map((c) => `<div class="chk"><span class="ic"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>${c}</div>`)
    .join("");

  const items = box.querySelectorAll(".chk");
  items.forEach((c, i) => setTimeout(() => c.classList.add("on"), 300 * (i + 1)));

  try {
    const { analysis, fallback } = await api(`/api/ads/${state.wizard.createdAdId}/analyze`, {
      method: "POST",
    });

    items.forEach((c) => c.classList.add("on"));
    const pros = Array.isArray(analysis.pros_json) ? analysis.pros_json : [];
    const cons = Array.isArray(analysis.cons_json) ? analysis.cons_json : [];
    const title = analysis.verdict === "green" ? "Предварительный прогноз: сработает" : "Предварительный прогноз: есть риски";

    resBox.innerHTML = `
      <div class="row" style="margin:12px 0 18px">
        ${moodIcon(analysis.verdict, analysis.score, true)}
        <div>
          <b style="font-size:18px">${title}</b>
          <p class="mute">Оценка: ${analysis.score}/100 · Похожих листовок в БД: ${analysis.similar_count}${fallback ? " (базовый расчёт)" : ""}</p>
        </div>
      </div>
      <div class="grid g2">
        <div class="note"><b>Может сработать</b><br>${pros.map((p) => "• " + esc(p)).join("<br>") || "-"}</div>
        <div class="note"><b>Может не сработать</b><br>${cons.map((c) => "• " + esc(c)).join("<br>") || "-"}</div>
      </div>
    `;
    resBox.classList.add("on");
    state.wizard.analysed = true;
    $("#wNext").disabled = false;
  } catch (err) {
    resBox.innerHTML = `<div class="note">Не удалось выполнить анализ (${esc(err.message)}). Можно продолжить без него.</div>`;
    resBox.classList.add("on");
    state.wizard.analysed = true;
    $("#wNext").disabled = false;
  }
}

function setupQrStage() {
  const bg = $("#stageBg");
  if (state.wizard.localPreviewUrl) {
    bg.innerHTML = `<img class="stage-img" id="stagePosterImg" src="${state.wizard.localPreviewUrl}" alt="Макет">`;
  } else {
    bg.innerHTML = `<div class="poster" style="width:100%"><p>${esc($("#wPrintSize").value)}</p><strong>${esc($("#wAdTitle").value || "Листовка")}</strong><p>${esc($("#wAdOffer").value)}</p></div>`;
  }

  const qrImgUrl = `${apiBase()}/api/qr/${state.wizard.createdAdId}/image?format=png&t=${Date.now()}`;
  $("#qrImg").src = qrImgUrl;
  $("#qchecks").innerHTML = [
    checkRowHtml("Помещается на макете"),
    checkRowHtml("Размер достаточный для печати", false, "qSizeCheck"),
    checkRowHtml(`Ссылка HitRate: <span class="mute" style="font-weight:500;word-break:break-all">${esc(state.wizard.qrUrl)}</span>`, false, "qUrlCheck"),
  ].join("");
  if (typeof window._syncQrSize === "function") {
    requestAnimationFrame(() => window._syncQrSize(28));
    const pImg = $("#stagePosterImg");
    if (pImg) pImg.onload = () => window._syncQrSize(28);
  }
}

async function downloadBlob(url, filename) {
  const res = await fetch(url);
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

// Склейка макета + перетащенного QR в единый PNG-файл через Canvas
async function downloadMergedLeaflet() {
  const qrBox = $("#qrBox");
  const stage = $("#stage");
  const posterImg = $("#stagePosterImg");

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  const qrImage = new Image();
  qrImage.crossOrigin = "anonymous";
  await new Promise((resolve, reject) => {
    qrImage.onload = resolve;
    qrImage.onerror = reject;
    qrImage.src = $("#qrImg").src;
  });

  if (posterImg && posterImg.naturalWidth > 0) {
    canvas.width = posterImg.naturalWidth;
    canvas.height = posterImg.naturalHeight;
    ctx.drawImage(posterImg, 0, 0, canvas.width, canvas.height);
  } else {
    canvas.width = 900;
    canvas.height = 1200;
    ctx.fillStyle = "#0a0a0a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 64px Manrope, sans-serif";
    ctx.fillText($("#wAdTitle").value || "Листовка", 60, 960);
  }

  const leftRatio = qrBox.offsetLeft / stage.clientWidth;
  const topRatio = qrBox.offsetTop / stage.clientHeight;
  const widthRatio = qrBox.offsetWidth / stage.clientWidth;

  const qx = Math.round(leftRatio * canvas.width);
  const qy = Math.round(topRatio * canvas.height);
  const qw = Math.round(widthRatio * canvas.width);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qx - 8, qy - 8, qw + 16, qw + 16);
  ctx.drawImage(qrImage, qx, qy, qw, qw);

  canvas.toBlob((blob) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hitrate-leaflet-${state.wizard.createdAdId}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    toast("Итоговый макет с QR скачан");
  }, "image/png");
}

/* ============ РАЗНИЦА ============ */
function moveCritThumb(el, animate = true) {
  const thumb = $("#critThumb");
  if (!thumb || !el) return;
  if (!animate) thumb.style.transition = "none";
  thumb.style.width = `${el.offsetWidth}px`;
  thumb.style.transform = `translateX(${el.offsetLeft}px)`;
  thumb.style.opacity = "1";
  if (!animate) {
    thumb.offsetWidth;
    thumb.style.transition = "";
  }
}

async function openDiffModal() {
  $("#dEmpty").hidden = true;
  $("#dSetup").hidden = false;
  $("#dRes").hidden = true;
  $("#picks").innerHTML = Array.from({ length: 2 })
    .map(
      () => `
      <div class="sk-pick sk-anim">
        <div class="sk circle" style="width:42px;height:42px;flex-shrink:0"></div>
        <div style="flex:1">
          <div class="sk" style="height:16px;width:60%;margin-bottom:8px"></div>
          <div class="sk" style="height:13px;width:88%"></div>
        </div>
        <div class="sk circle" style="width:16px;height:16px;flex-shrink:0"></div>
      </div>`
    )
    .join("");
  openModal("diff");
  requestAnimationFrame(() => moveCritThumb($("#critList .crit-opt.on"), false));

  try {
    const activeAds = await api("/api/ads?status=active");
    if (activeAds.length < 2) {
      $("#dSetup").hidden = true;
      $("#dEmpty").hidden = false;
      $("#dEmptySub").textContent = `Для сравнения нужно минимум две активные листовки (сейчас активных: ${activeAds.length}).`;
      return;
    }
    $("#picks").innerHTML = activeAds
      .map((a, i) => {
        const imgUrl = a.image_path ? `${apiBase()}${a.image_path}` : "";
        const posterCls = imgUrl ? "poster has-img" : `poster ${i % 2 ? "b" : ""}`;
        const posterStyle = imgUrl ? `background-image:url('${esc(imgUrl)}')` : "";
        return `
        <label class="pick">
          <input type="checkbox" value="${a.id}" checked>
          <div class="${posterCls}" style="${posterStyle}"></div>
          <div style="min-width:0;flex:1">
            <b style="display:block;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.title)}</b>
            <div class="mute" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.print_size)} · ${a.valid_clicks} перех.</div>
          </div>
          <span class="pick-check"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></span>
        </label>`;
      })
      .join("");
    const updatePickCount = () => {
      const n = $$("#picks input:checked").length;
      if ($("#dPickCount")) $("#dPickCount").textContent = `Выбрано: ${n}`;
    };
    updatePickCount();
    $("#picks").onchange = updatePickCount;
  } catch (err) {
    $("#picks").innerHTML = `<div class="note">Ошибка загрузки: ${esc(err.message)}</div>`;
  }
}

async function runDiff() {
  const adIds = $$("#picks input:checked").map((el) => Number(el.value));
  if (adIds.length < 2) return toast("Выберите минимум 2 листовки");

  const payload = {
    ad_ids: adIds,
    criterion: $("#crit").value,
    min_diff_pct: 10,
  };
  state.lastDiffRequest = payload;

  $("#runDiff").disabled = true;
  $("#runDiff").textContent = "Считаем...";
  $("#dSetup").hidden = true;
  $("#dRes").hidden = false;
  $("#dResBody").innerHTML = `
    <div class="card sk-anim">
      <div class="sk" style="height:22px;width:170px;border-radius:999px"></div>
      <div class="sk" style="height:28px;width:240px;margin:16px 0 10px"></div>
      <div class="sk" style="height:14px;width:65%;margin-bottom:20px"></div>
      <div class="sk" style="height:12px;width:100%;margin-bottom:12px"></div>
      <div class="sk" style="height:12px;width:85%"></div>
    </div>
    <div class="grid g2" style="margin-top:18px">
      <div class="card sk-anim">
        <div class="sk" style="height:16px;width:60%;margin-bottom:14px"></div>
        <div class="sk" style="height:13px;width:85%;margin-bottom:8px"></div>
        <div class="sk" style="height:13px;width:72%"></div>
      </div>
      <div class="card sk-anim">
        <div class="sk" style="height:16px;width:60%;margin-bottom:14px"></div>
        <div class="sk" style="height:13px;width:90%;margin-bottom:8px"></div>
        <div class="sk" style="height:13px;width:78%"></div>
      </div>
    </div>
  `;

  try {
    const res = await api("/api/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const maxVal = Math.max(...res.items.map((i) => Number(i.metric_value) || 0), 1);
    const bars = res.items
      .map((item, idx) => {
        const val = item.metric_value ?? 0;
        const pct = val > 0 ? Math.max(6, Math.round((val / maxVal) * 100)) : 0;
        return `
          <div class="sw">
            <span class="sw-name" title="${esc(item.title)}">${esc(item.title)}</span>
            <div class="sw-bar"><b class="${idx === 0 ? "r" : ""}" style="width:${pct}%"></b></div>
            <span class="sw-val">${item.metric_value !== null ? item.metric_value : "-"}</span>
          </div>`;
      })
      .join("");

    const checksHtml = `<div class="check-list" style="margin-top:12px">${res.checks
      .map((c) => checkRowHtml(esc(c.text), c.ok ? false : "notice"))
      .join("")}</div>`;

    const diffText =
      res.diffPct === null
        ? `Отрыв: <b>${res.diffAbs} ${esc(res.criterion.unit)}</b> · у второго места пока 0`
        : `Отрыв от второго места: <b>${res.diffAbs} ${esc(res.criterion.unit)}</b> (<b>+${res.diffPct}%</b>)`;

    const winThumbStyle = res.winner.image_path
      ? `background-image:url('${esc(apiBase() + res.winner.image_path)}')`
      : "";

    const adv = res.advice;
    const advHtml = adv.is_ready
      ? `<p style="margin-top:10px">${esc(adv.message)}</p>`
      : `
        <p style="margin:10px 0 6px"><b>Что изменить:</b> ${esc(adv.element)}</p>
        <p class="mute" style="font-size:13px">
          <b style="color:var(--ink)">Основание:</b> ${esc(adv.reason)}<br>
          <b style="color:var(--ink)">Механизм:</b> ${esc(adv.mechanism)}<br>
          <b style="color:var(--ink)">Как проверить:</b> ${esc(adv.check_metric)}
        </p>`;

    $("#dResBody").innerHTML = `
      <div class="win">
        <div class="row sp wrap">
          <span class="chip blk"><svg viewBox="0 0 24 24"><polygon points="12 2 15 8.5 22 9.3 17 14 18.2 21 12 17.5 5.8 21 7 14 2 9.3 9 8.5"/></svg>Лидер</span>
          <span class="mute" style="font-size:12.5px">${esc(res.criterion.label)}</span>
        </div>
        <div class="win-head">
          ${res.winner.image_path ? `<div class="win-thumb" style="${winThumbStyle}"></div>` : ""}
          <div>
            <h2 style="font-size:24px;line-height:1.15;margin-bottom:4px">${esc(res.winner.title)}</h2>
            <p class="mute" style="font-size:13.5px">${diffText}</p>
          </div>
        </div>
        <div style="padding-top:6px;border-top:1px solid var(--line)">${bars}</div>
      </div>
      <div class="grid g2" style="margin-top:18px">
        <div class="card">
          <h3>Достаточность данных</h3>
          ${checksHtml}
        </div>
        <div class="card">
          <h3>Рекомендация</h3>
          ${advHtml}
        </div>
      </div>
    `;

    $("#dSetup").hidden = true;
    $("#dRes").hidden = false;
  } catch (err) {
    $("#dSetup").hidden = false;
    $("#dRes").hidden = true;
    toast(err.message);
  } finally {
    $("#runDiff").disabled = false;
    $("#runDiff").textContent = "Сравнить";
  }
}

/* ============ ПРИВЯЗКА СОБЫТИЙ ============ */
function applyTheme(theme) {
  const mode = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", mode);
  localStorage.setItem("hitrate_theme", mode);
  const toggle = $("#themeToggle");
  if (toggle) toggle.checked = mode === "light";
}

function initEvents() {
  // Тема (по умолчанию тёмная)
  applyTheme(localStorage.getItem("hitrate_theme") || "dark");
  $("#themeToggle").onchange = (e) => {
    applyTheme(e.target.checked ? "light" : "dark");
  };

  // Кастомные кнопки окна Electron
  if (window.hitrateWindow) {
    $("#winMin").onclick = () => window.hitrateWindow.minimize();
    $("#winMax").onclick = () => window.hitrateWindow.toggleMaximize();
    $("#winClose").onclick = () => window.hitrateWindow.close();
    window.hitrateWindow.onMaximized((isMax) => {
      $("#winMax").title = isMax ? "Восстановить" : "Развернуть";
      $("#winMaxIcon").innerHTML = isMax
        ? `<rect x="2" y="3.5" width="6.5" height="6.5" rx="0.8"/><path d="M4 3.5V2.5a.8.8 0 0 1 .8-.8h5a.8.8 0 0 1 .8.8v5a.8.8 0 0 1-.8.8H8.5"/>`
        : `<rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1"/>`;
    });
  } else {
    $(".titlebar").style.display = "none";
  }

  // Навигация
  $$("[data-go]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.go;
      go(target);
      if (target === "ads") loadAds();
    };
  });

  // Закрытие модалок и контекстного меню
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#ctxMenu")) hideCtxMenu();
    if (e.target.closest("[data-close]") || (e.target.classList.contains("ov") && e.target.id !== "o-wiz")) {
      closeModals();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideCtxMenu();
  });
  $(".main").addEventListener("scroll", hideCtxMenu);

  $("#ctxOpen").onclick = () => {
    const id = ctxTargetAdId;
    hideCtxMenu();
    if (id) openCard(id);
  };
  $("#ctxDelete").onclick = async () => {
    const id = ctxTargetAdId;
    hideCtxMenu();
    if (!id) return;
    try {
      await api(`/api/ads/${id}`, { method: "DELETE" });
      toast("Листовка удалена");
      loadAds();
    } catch (err) {
      toast(err.message);
    }
  };

  // Вкладки в карточке
  $("#cardTabs").onclick = (e) => {
    const b = e.target.closest(".tab");
    if (!b) return;
    $$("#cardTabs .tab").forEach((x) => x.classList.toggle("on", x === b));
    $$("#v-card .pane").forEach((p) => p.classList.toggle("on", p.id === b.dataset.p));
  };

  // Фильтры на главном экране
  $("#daysFilter").onchange = () => loadAds();
  $("#statusFilter").onchange = () => loadAds();

  // Кнопки мастера и «Разницы»
  $("#btnAddAd").onclick = () => {
    resetWizard();
    openModal("wiz");
  };
  $("#navDiff").onclick = $("#btnDiffAds").onclick = openDiffModal;

  // Загрузка файла макета (клик и drag-and-drop) + автоопределение размера по пикселям
  function readImageDimensions(url) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function handleLeafletFile(file) {
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    const dims = await readImageDimensions(previewUrl);

    const fd = new FormData();
    fd.append("image", file);
    try {
      const up = await api("/api/ads/upload", { method: "POST", body: fd });
      state.wizard.uploadedImagePath = up.image_path;
      state.wizard.localPreviewUrl = previewUrl;

      let sizeLine = `${Math.round(up.size / 1024)} КБ`;
      if (dims && typeof detectLeafletFormat === "function") {
        const detected = detectLeafletFormat(dims.width, dims.height);
        if (detected) {
          const sel = $("#wPrintSize");
          const exists = [...sel.options].some((o) => o.value === detected.label);
          if (!exists) {
            const opt = new Option(detected.label, detected.label);
            sel.add(opt, 0);
          }
          sel.value = detected.label;
          $("#wSizeHint").innerHTML = `${dims.width} × ${dims.height} px · определено как <b>${esc(detected.label)}</b>`;
          sizeLine = `${dims.width} × ${dims.height} px · ${sizeLine}`;
        }
      }

      $("#drop").innerHTML = `
        <span class="drop-replace">Заменить</span>
        <img src="${state.wizard.localPreviewUrl}" alt="Превью">
        <div class="drop-meta">${esc(sizeLine)}</div>
      `;
    } catch (err) {
      URL.revokeObjectURL(previewUrl);
      toast(err.message);
    }
  }

  $("#drop").onclick = () => $("#wFileInput").click();
  $("#drop").ondragover = (e) => {
    e.preventDefault();
    $("#drop").classList.add("dragover");
  };
  $("#drop").ondragleave = () => {
    $("#drop").classList.remove("dragover");
  };
  $("#drop").ondrop = (e) => {
    e.preventDefault();
    $("#drop").classList.remove("dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleLeafletFile(file);
  };
  $("#wFileInput").onchange = (e) => handleLeafletFile(e.target.files?.[0]);

  $("#wNext").onclick = wizardNext;
  $("#wBack").onclick = () => wizShowStep(state.wizard.step - 1);

  // Перетаскивание и изменение размера QR прямо на макете
  (function initQrDrag() {
    const q = $("#qrBox");
    const st = $("#stage");
    let action = null;
    let lastTooSmall = false;

    function updateSizeCheck(pctWidth) {
      const tooSmall = pctWidth < 20;
      if (tooSmall !== lastTooSmall) {
        lastTooSmall = tooSmall;
        const sizeCheckEl = $("#qSizeCheck");
        if (sizeCheckEl) {
          sizeCheckEl.outerHTML = checkRowHtml(
            tooSmall ? "QR слишком мелкий для уверенного сканирования при печати" : "Размер достаточный для печати",
            tooSmall,
            "qSizeCheck"
          );
        }
      }
    }

    q.onpointerdown = (e) => {
      const h = e.target.closest(".qr-h");
      if (h) {
        e.stopPropagation();
        action = {
          type: "resize",
          handle: h.dataset.h,
          startX: e.clientX,
          startY: e.clientY,
          startLeft: q.offsetLeft,
          startTop: q.offsetTop,
          startSize: q.offsetWidth,
        };
        q.classList.add("resizing");
      } else {
        action = {
          type: "drag",
          x: e.clientX - q.offsetLeft,
          y: e.clientY - q.offsetTop,
        };
      }
      q.setPointerCapture(e.pointerId);
    };

    q.onpointermove = (e) => {
      if (!action) return;
      const sw = st.clientWidth;
      const sh = st.clientHeight;
      if (!sw || !sh) return;

      if (action.type === "drag") {
        const mx = sw - q.offsetWidth;
        const my = sh - q.offsetHeight;
        q.style.left = (Math.max(0, Math.min(mx, e.clientX - action.x)) / sw) * 100 + "%";
        q.style.top = (Math.max(0, Math.min(my, e.clientY - action.y)) / sh) * 100 + "%";
        return;
      }

      const dx = e.clientX - action.startX;
      const dy = e.clientY - action.startY;
      const minW = sw * 0.14;
      const maxCap = sw * 0.6;
      const { handle, startLeft, startTop, startSize } = action;

      let newW = startSize;
      let newLeft = startLeft;
      let newTop = startTop;

      if (handle === "se") {
        const maxW = Math.min(maxCap, sw - startLeft, sh - startTop);
        newW = Math.max(minW, Math.min(maxW, startSize + (dx + dy) / 2));
      } else if (handle === "nw") {
        const right = startLeft + startSize;
        const bottom = startTop + startSize;
        const maxW = Math.min(maxCap, right, bottom);
        newW = Math.max(minW, Math.min(maxW, startSize - (dx + dy) / 2));
        newLeft = right - newW;
        newTop = bottom - newW;
      } else if (handle === "ne") {
        const bottom = startTop + startSize;
        const maxW = Math.min(maxCap, sw - startLeft, bottom);
        newW = Math.max(minW, Math.min(maxW, startSize + (dx - dy) / 2));
        newTop = bottom - newW;
      } else if (handle === "sw") {
        const right = startLeft + startSize;
        const maxW = Math.min(maxCap, right, sh - startTop);
        newW = Math.max(minW, Math.min(maxW, startSize + (-dx + dy) / 2));
        newLeft = right - newW;
      }

      const pctWidth = (newW / sw) * 100;
      q.style.width = pctWidth + "%";
      q.style.left = (newLeft / sw) * 100 + "%";
      q.style.top = (newTop / sh) * 100 + "%";
      updateSizeCheck(pctWidth);
    };

    const endAction = () => {
      action = null;
      q.classList.remove("resizing");
    };
    q.onpointerup = endAction;
    q.onpointercancel = endAction;

    // Дополнительно: изменение размера колёсиком мыши при наведении на QR
    q.onwheel = (e) => {
      e.preventDefault();
      const sw = st.clientWidth;
      const sh = st.clientHeight;
      if (!sw || !sh) return;
      const step = e.deltaY < 0 ? 8 : -8;
      const curW = q.offsetWidth;
      const minW = sw * 0.14;
      const maxW = Math.min(sw * 0.6, sw, sh);
      const newW = Math.max(minW, Math.min(maxW, curW + step));
      const diff = (newW - curW) / 2;
      const newLeft = Math.max(0, Math.min(sw - newW, q.offsetLeft - diff));
      const newTop = Math.max(0, Math.min(sh - newW, q.offsetTop - diff));
      const pctWidth = (newW / sw) * 100;
      q.style.width = pctWidth + "%";
      q.style.left = (newLeft / sw) * 100 + "%";
      q.style.top = (newTop / sh) * 100 + "%";
      updateSizeCheck(pctWidth);
    };

    window._syncQrSize = (v) => {
      lastTooSmall = false;
      const pctWidth = Math.max(14, Math.min(60, Number(v) || 28));
      q.style.width = pctWidth + "%";
      const sw = st.clientWidth;
      const sh = st.clientHeight;
      if (sw && sh) {
        const qw = q.offsetWidth;
        const leftPx = Math.max(0, sw - qw - 14);
        const topPx = Math.max(0, sh - qw - 14);
        q.style.left = (leftPx / sw) * 100 + "%";
        q.style.top = (topPx / sh) * 100 + "%";
      } else {
        q.style.left = "62%";
        q.style.top = "66%";
      }
      updateSizeCheck(pctWidth);
    };
  })();

  $("#btnDownloadQr").onclick = () => {
    downloadBlob(`${apiBase()}/api/qr/${state.wizard.createdAdId}/image?format=png`, `hitrate-qr-${state.wizard.createdAdId}.png`);
  };
  $("#btnDownloadMerged").onclick = downloadMergedLeaflet;

  ["c1", "c2", "c3"].forEach((id) => ($("#" + id).oninput = updateCostPreview));
  $("#cFree").onchange = updateCostPreview;

  $("#testScan").onclick = async () => {
    try {
      const r = await api(`/api/qr/${state.wizard.createdAdId}/test-scan`, { method: "POST" });
      $("#scanRes").innerHTML = `<div style="margin-top:10px">${checkRowHtml(esc(r.message))}</div>`;
    } catch (err) {
      toast(err.message);
    }
  };

  // Действия в карточке объявления
  $("#btnRefreshCard").onclick = () => {
    if (state.currentCard) openCard(state.currentCard.ad.id);
  };

  $("#btnTogglePause").onclick = async () => {
    if (!state.currentCard) return;
    const ad = state.currentCard.ad;
    const nextStatus = ad.status === "active" ? "paused" : "active";
    try {
      await api(`/api/ads/${ad.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(nextStatus === "paused" ? "Листовка поставлена на паузу" : "Листовка активирована");
      openCard(ad.id);
    } catch (err) {
      toast(err.message);
    }
  };

  $("#btnDeleteAd").onclick = async () => {
    if (!state.currentCard) return;
    const ad = state.currentCard.ad;
    try {
      await api(`/api/ads/${ad.id}`, { method: "DELETE" });
      toast("Листовка удалена");
      go("ads");
      loadAds();
    } catch (err) {
      toast(err.message);
    }
  };

  $("#btnArchive").onclick = async () => {
    if (!state.currentCard) return;
    const ad = state.currentCard.ad;
    try {
      await api(`/api/ads/${ad.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "archived" }),
      });
      toast("Листовка перенесена в архив");
      openCard(ad.id);
    } catch (err) {
      toast(err.message);
    }
  };

  // Редактор QR из карточки
  $("#btnOpenQrModal").onclick = () => {
    if (!state.currentCard) return;
    const { ad, qr_url } = state.currentCard;
    $("#qrModalTitle").textContent = `QR листовки «${ad.title}»`;
    $("#qrModalImg").src = `${apiBase()}/api/qr/${ad.id}/image?format=png&t=${Date.now()}`;
    $("#qrModalLink").textContent = qr_url || "-";
    $("#qrTargetInput").value = ad.target_url || "";
    openModal("qr");
  };

  $("#qrModalDownload").onclick = () => {
    if (!state.currentCard) return;
    const id = state.currentCard.ad.id;
    downloadBlob(`${apiBase()}/api/qr/${id}/image?format=png`, `hitrate-qr-${id}.png`);
  };

  $("#qrSaveTarget").onclick = async () => {
    if (!state.currentCard) return;
    const id = state.currentCard.ad.id;
    const target_url = $("#qrTargetInput").value.trim();
    try {
      await api(`/api/qr/${id}/target`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_url }),
      });
      closeModals();
      toast("Адрес назначения обновлён");
      openCard(id);
    } catch (err) {
      toast(err.message);
    }
  };

  // Разница: скользящий пружинный индикатор (AnimatedBackground)
  $("#critList").onmouseover = (e) => {
    const btn = e.target.closest(".crit-opt");
    if (btn) moveCritThumb(btn, true);
  };
  $("#critList").onmouseleave = () => {
    moveCritThumb($("#critList .crit-opt.on"), true);
  };
  $("#critList").onclick = (e) => {
    const btn = e.target.closest(".crit-opt");
    if (!btn) return;
    $("#crit").value = btn.dataset.val;
    if ($("#critDesc") && btn.dataset.desc) $("#critDesc").textContent = btn.dataset.desc;
    $$("#critList .crit-opt").forEach((b) => b.classList.toggle("on", b === btn));
    moveCritThumb(btn, true);
  };
  $("#dEmptyAdd").onclick = () => {
    closeModals();
    resetWizard();
    openModal("wiz");
  };
  $("#runDiff").onclick = runDiff;
  $("#dBack").onclick = () => {
    $("#dSetup").hidden = false;
    $("#dRes").hidden = true;
  };
  $("#dExport").onclick = async () => {
    if (!state.lastDiffRequest) return;
    try {
      const res = await fetch(`${apiBase()}/api/compare/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state.lastDiffRequest),
      });
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "hitrate-comparison.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast("Отчёт CSV выгружен");
    } catch (err) {
      toast(err.message);
    }
  };

  // Настройки адреса сервера
  $("#openSettings").onclick = () => {
    $("#cfgApiUrl").value = state.apiUrl;
    openModal("cfg");
    checkServer();
  };
  $("#cfgSave").onclick = async () => {
    const val = $("#cfgApiUrl").value.trim().replace(/\/$/, "");
    if (!/^https?:\/\//i.test(val)) return toast("Введите корректный адрес (http://...)");

    const btn = $("#cfgSave");
    btn.disabled = true;
    btn.textContent = "Проверка...";

    const ok = await checkServer(val);
    btn.disabled = false;
    btn.textContent = "Сохранить";

    if (ok) {
      state.apiUrl = val;
      localStorage.setItem("hitrate_api_url", val);
      closeModals();
      toast("Подключение установлено");
      loadAds();
    } else {
      toast("Сервер не отвечает по этому адресу");
    }
  };
}

async function boot() {
  initEvents();
  renderAdsSkeleton();
  const ok = await checkServer();
  if (ok) {
    await loadAds();
  } else {
    $("#adGrid").innerHTML = `
      <div class="empty" style="grid-column:1/-1">
        <b>Сервер HitRate не запущен</b><br><br>
        Проверьте адрес VPS в настройках (шестерёнка рядом с HitRate) или запустите локальный сервер.
      </div>`;
  }
}

boot();
