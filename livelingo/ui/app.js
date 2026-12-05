// LiveLingo 的介面。所有工作都在背景的程式做，這裡只負責顯示和把按鈕的動作送過去。
(function () {
  "use strict";

  const TOKEN = new URLSearchParams(location.search).get("t") || "";
  const $ = (id) => document.getElementById(id);
  const app = $("app");

  const S = {
    cfg: null, phase: "starting", detail: {}, gpu: {}, mode: {}, fallback: false, version: "",
    sources: {}, messages: [], glossary: [], lessons: [], memory: { mine: 0, fixed: 0, packs: [] }, canWindow: false, view: "main", overlay: { editing: false, running: false }, vu: {},
    record: { on: false, since: 0, count: 0, file: "", name: "", folder: "", saved: 0 },
    hotkeys: { available: false, states: {}, defaults: {} },
    history: { count: 0, bytes: 0 },
    tips: [], profiles: [], saver: { on: false, battery: null }, safeMode: false, secure: false, words: {}, wordbook: { count: 0, due: 0 }, recaps: { count: 0, state: "off" }, filesubs: { busy: false, job: null, result: null },
    ui: { langOpen: false, fixing: null, tab: "audio", wz: 1, devices: null, levels: null, ocr: null }
  };

  // ---------------------------------------------------------------- 小工具

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function t(key, params) {
    const lang = (S.cfg && S.cfg.ui_lang) || "zh-TW";
    let text = (window.I18N[lang] && window.I18N[lang][key]) || window.I18N["en"][key] || key;
    if (params) for (const k in params) text = text.split("{" + k + "}").join(params[k]);
    return text;
  }
  const lk = (code) => (code === "zh-TW" ? "zh" : (code === "zh-CN" ? "zhcn" : code));
  const PAIR_LANGS = ["zh-TW", "zh-CN", "ko", "en", "ja", "vi", "th", "id", "es", "pt", "ru", "de", "fr"];      // 可以選的翻譯語言
  const AUTO_FAMILIES = ["ko", "zh", "en", "ja", "vi", "th", "id", "es", "pt", "ru", "de", "fr"];      // 自動偵測認得的語言（和 service.VOICE_FAMILIES 一樣；中文不分繁簡）
  const langName = (code) => t("lang_" + lk(code));
  const isChinese = (code) => code.startsWith("zh");
  const familyOf = (code) => (isChinese(code) ? "zh" : code);
  // 卡片和輸入框上用的短名字：繁體和簡體都只寫「中文」，免得字太多擠成好幾行；兩邊都是中文時才寫清楚是哪一種
  function shortNames() {
    const mine = S.cfg.my_lang, theirs = S.cfg.their_lang, both = isChinese(mine) && isChinese(theirs);
    const name = (code) => (isChinese(code) ? (both ? langName(code) : t("short_zh")) : t("short_" + code));
    return { mine: name(mine), theirs: name(theirs) };
  }

  async function post(path, body) {
    try {
      const r = await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json", "X-LiveLingo-Token": TOKEN },
        body: JSON.stringify(body || {})
      });
      return await r.json();
    } catch (e) { return { ok: false, error: String(e) }; }
  }
  async function get(path) {
    try {
      const r = await fetch(path, { headers: { "X-LiveLingo-Token": TOKEN } });
      return await r.json();
    } catch (e) { return null; }
  }

  // ---------------------------------------------------------------- 設定：改了就存，存好有回饋

  const SAVE_TARGET = {      // 「已儲存」出現在哪個控制項旁邊（沒列的：用 data-key 或 data-change 找）
    theme: '[data-act="theme"][aria-pressed="true"]', accent: '[data-act="accent"][aria-pressed="true"]',
    ui_lang: '[data-act="ui-lang"][aria-pressed="true"]', tone: '[data-act="tone"][aria-pressed="true"]', tone_keep: '[data-act="tone-keep"][aria-pressed="true"]',
    quality: '[data-act="quality"][aria-pressed="true"]', my_lang: "#sel-my", their_lang: "#sel-their", their_auto: "#sel-their", auto_langs: ".auto-langs .pills",
    speaker_device: '[data-act="device"][data-key="speaker"]', mic_device: '[data-act="device"][data-key="mic"]',
    transcript_dir: '[data-act="rec-choose"]', region: '[data-act="region"]', overlay_rect: '[data-act="overlay-edit"]', overlay_map: "#screen-map",
    overlay_look: '[data-act="overlay-look-reset"]', hotkeys: '[data-act="hotkey-reset"]'
  };
  let savedTimer = null;
  function placeSaved() {      // 設定頁重畫之後也會再叫一次，回饋不會因為重畫就不見
    const chip = $("saved-chip"), mark = S.ui.saved;
    document.querySelectorAll(".just-saved").forEach((el) => el.classList.remove("just-saved"));
    if (!mark || Date.now() > mark.until) { chip.hidden = true; return; }
    const page = $("settings-page");
    const el = S.view === "settings" && (page.querySelector(mark.key[0] === "#" ? mark.key : mark.key.startsWith("preset-") ? `[data-act="overlay-preset"][data-code="${mark.key.slice(7)}"]` : SAVE_TARGET[mark.key] || `[data-key="${mark.key}"][aria-pressed="true"]`)
      || page.querySelector(`[data-key="${mark.key}"], [data-change="${mark.key}"]`));
    const row = el && (el.closest(".setting-row, .range-row, .field") || el.closest(".btn-row, .pills, .swatches, .packs, .device.app, .region-card, .presets, .screen-map, .layout-item"));
    if (row) row.classList.add("just-saved");
    chip.hidden = false;
    if (el) {
      const r = el.getBoundingClientRect(), w = chip.offsetWidth, h = chip.offsetHeight;
      chip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
      chip.style.top = (r.top - h - 6 > 8 ? r.top - h - 6 : r.bottom + 6) + "px";
      chip.style.right = "auto";
    } else { chip.style.left = "auto"; chip.style.right = "20px"; chip.style.top = "64px"; }
  }
  function flashSaved(key) {
    const chip = $("saved-chip");
    S.ui.saved = { key, until: Date.now() + 1700 };
    chip.innerHTML = `${ICON.check}<span>${esc(t("saved"))}</span>`;
    chip.hidden = false;
    chip.classList.remove("show"); void chip.offsetWidth; chip.classList.add("show");      // 連續改幾項時動畫重新開始
    placeSaved();
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { S.ui.saved = null; placeSaved(); }, 1750);
  }
  async function saveCfg(patch, key) {      // 使用者改設定都走這裡：存好顯示「已儲存」，存不進去說清楚
    const r = await post("/api/config", patch);
    if (r && r.ok && r.saved) flashSaved(key || Object.keys(patch)[0]);
    else toast(t("n_save_failed", { error: why(r && r.error) }), 8000, "error", r && r.error);
    return r;
  }

  let toastTimer = null;
  function toast(text, ms, level, raw) {      // level：info（預設）/ warn / error；raw：電腦回報的原文，有的話後面多一顆「詳細」，按了才看得到
    const el = $("toast");
    el.dataset.toast = level || "info";      // 不能叫 data-level：那是音量條用的，會被 paintLevels 當成音量條改寬度
    el.hidden = false;
    S.ui.toastRaw = raw ? String(raw) : "";
    if (S.ui.toastRaw) el.innerHTML = `<span>${esc(text)}</span> <button class="link" data-act="toast-detail">${esc(t("raw_detail"))}</button>`;
    else el.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || 4200);
  }
  // 提示上有按鈕（「詳細」），滑鼠停在上面或鍵盤選到的時候不要自己消失
  $("toast").addEventListener("mouseenter", () => clearTimeout(toastTimer));
  $("toast").addEventListener("focusin", () => clearTimeout(toastTimer));
  $("toast").addEventListener("mouseleave", () => { clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4000); });

  // ---------------------------------------------------------------- 出錯訊息：一句白話，電腦回報的原文收進「詳細」

  // 電腦回報的原文 → 原因代碼（i18n 的 why_代碼）。由上往下比，先比到的先用。
  // pattern 只用 JS 和 Python 都看得懂的寫法：tests 會拿真實的錯誤訊息用 Python 的 re 跑一遍。
  const WHY_RULES = [
    ["full", "no space left|not enough space|disk (is )?full|errno 28|winerror 112"],
    ["denied", "permission|access is denied|access denied|winerror 5([^0-9]|$)|errno 13|0x80070005|e_accessdenied|not permitted"],
    ["busy", "busy|in use|being used by another|winerror 32([^0-9]|$)|winerror 10048|address already in use|only one usage|0x8889000a|0x8889000e|errno 16([^0-9]|$)|device unavailable|exclusive"],
    ["gone", "no microphone|device not found|no such device|invalid device|querying device|0x88890004|0x80070490|errno 19([^0-9]|$)|unplugged|disconnected"],
    ["missing", "no such file|filenotfound|winerror [23]([^0-9]|$)|errno 2([^0-9]|$)|cannot find the|not a directory"],
    ["network", "connection|timed out|timeout|getaddrinfo|urlopen|http error|ssl:|sslerror|certificate|winerror 100[0-9][0-9]|winerror 11001|name resolution|remote end closed"],
    ["audio", "audio component|soundcard|mediafoundation|paerrorcode|portaudio|0x8889|coinitialize|wasapi|invalid sample rate|host error"]
  ];
  function whyCode(raw, audio) {      // audio：收音出的錯：認不出原因的，多半是收音元件打不開這個裝置
    const text = String(raw || "");
    for (const [code, pattern] of WHY_RULES) if (new RegExp(pattern, "i").test(text)) return code;
    return audio && text ? "audio" : "";
  }
  const why = (raw, audio) => { const code = whyCode(raw, audio); return t(code ? "why_" + code : "why_unknown"); };
  // 原文收在「詳細」裡，點開才看得到。開著還是闔著記在 S.ui.rawOpen，畫面重畫不會自己闔起來
  function rawFold(id, raw) {
    if (!raw) return "";
    return `<details class="raw-fold" data-raw="${esc(id)}"${(S.ui.rawOpen || {})[id] ? " open" : ""}><summary id="raw-${esc(id)}">${esc(t("raw_detail"))}</summary><pre class="raw" tabindex="0">${esc(raw)}</pre></details>`;
  }
  document.addEventListener("toggle", (e) => {      // toggle 不會往上傳，要在最外層用 capture 接
    const d = e.target;
    if (d && d.dataset && d.dataset.raw) (S.ui.rawOpen = S.ui.rawOpen || {})[d.dataset.raw] = d.open;
  }, true);

  const ICON = {
    film: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/></svg>',
    screen: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
    listen: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/></svg>',
    mic: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
    quality: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 6h9M8 4v2M6 6c0 4 3 7 6 8M12 6c0 3-3 7-7 8"/><path d="M13 20l4-9 4 9M14.5 17h5"/></svg>',
    globe: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
    vocab: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/><path d="M9 8h6M9 12h4"/></svg>',
    check: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" style="stroke-width:3"><path d="M5 12l5 5 9-10"/></svg>',
    back: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"><path d="M20 5v7a4 4 0 0 1-4 4H5m4-4l-4 4 4 4"/></svg>',
    info: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>',
    help: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.8M12 16.6h.01"/></svg>',
    back: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
    x: '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    lock: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    up: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16V8M8.5 11.5L12 8l3.5 3.5"/></svg>',
    book: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M9 8h7M9 12h5"/></svg>',
    clock: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    frame: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" style="stroke-width:2.2"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>',
    chat: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 7h3M10 7h10M4 12h3M10 12h7M4 17h3M10 17h9"/></svg>',
    swap: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path d="M7 7h13l-3-3M17 17H4l3 3"/></svg>',
    bubble: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>',
    disk: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
    shield: '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  };
  const MARK = window.BRAND.mark;      // 品牌標誌和名字都在 brand.js
  const WORDMARK = `${window.BRAND.name[0]}<b>${window.BRAND.name[1]}</b>`;

  // ---------------------------------------------------------------- 固定文字

  function applyI18n() {
    const htmlLang = { "zh-TW": "zh-Hant", "zh-CN": "zh-Hans", en: "en", ko: "ko", ja: "ja", vi: "vi", th: "th", id: "id", es: "es", pt: "pt", ru: "ru", de: "de", fr: "fr" }[S.cfg.ui_lang] || "en";
    document.documentElement.lang = htmlLang;
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-label]").forEach((el) => {
      el.setAttribute("aria-label", t(el.dataset.i18nLabel));
      el.title = t(el.dataset.i18nLabel);
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  }

  // ---------------------------------------------------------------- 主題

  const ACCENTS = { mint: ["#4ADE9A", "#076F49"], blue: ["#6CB6FF", "#175DB3"], violet: ["#B7A1FF", "#6044CF"], rose: ["#FF8FA8", "#B0264B"], cyan: ["#4DD8E6", "#096A75"] };
  const systemDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const isDark = () => (S.cfg.theme === "system" ? !systemDark || systemDark.matches : S.cfg.theme !== "light");

  function applyTheme() {
    const root = document.documentElement, dark = isDark();
    root.dataset.theme = dark ? "dark" : "light";
    if (S.cfg.accent && S.cfg.accent !== "mint") root.dataset.accent = S.cfg.accent; else delete root.dataset.accent;
    // 外觀選項（2.20.0）：色盲友善配色、減少動畫、字體縮放
    if (S.cfg.colorblind) root.dataset.cb = "1"; else delete root.dataset.cb;
    if (S.cfg.reduce_motion) root.dataset.motion = "reduce"; else delete root.dataset.motion;
    const scale = Number(S.cfg.ui_scale) || 100;
    root.style.zoom = scale === 100 ? "" : String(scale / 100);
    // Windows 的標題列也換成同一個顏色
    const css = getComputedStyle(root), hex = (name) => css.getPropertyValue(name).trim();
    const chrome = { caption: hex("--surface"), text: hex("--text"), dark };
    if (JSON.stringify(chrome) !== S.ui.chrome && /^#[0-9a-f]{6}$/i.test(chrome.caption)) { S.ui.chrome = JSON.stringify(chrome); post("/api/chrome", chrome); }
  }
  if (systemDark && systemDark.addEventListener) systemDark.addEventListener("change", () => { if (S.cfg && S.cfg.theme === "system") applyTheme(); });

  function themeHTML() {
    const pill = (id) => `<button class="pill tall" data-act="theme" data-code="${id}" aria-pressed="${(S.cfg.theme || "dark") === id}">${esc(t("theme_" + id))}</button>`;
    const dark = isDark();
    const swatch = (id, n) => `<button class="swatch" data-act="accent" data-code="${id}" style="--sw:${ACCENTS[id][dark ? 0 : 1]}" aria-pressed="${(S.cfg.accent || "mint") === id}" aria-label="${esc(t("accent_title"))} ${n + 1}" title="${esc(t("accent_title"))} ${n + 1}"></button>`;
    return `<div class="pills">${["dark", "light", "system"].map(pill).join("")}</div>
      <div class="sub">${esc(t("accent_title"))}</div>
      <div class="swatches">${Object.keys(ACCENTS).map(swatch).join("")}</div>
      ${choiceRow("ui_scale", t("lk_scale"), [["90", "90%"], ["100", "100%"], ["115", "115%"], ["130", "130%"], ["150", "150%"]])}
      ${switchRow("colorblind", t("lk_cb"), t("lk_cb_desc"))}
      ${switchRow("reduce_motion", t("lk_motion"), t("lk_motion_desc"))}
      ${S.canWindow ? switchRow("tray_lang", t("lk_tray"), t("lk_tray_desc")) : ""}`;
  }

  // 依這台電腦推薦設定（2.20.0）
  async function loadRecommend() {
    const r = await get("/api/recommend");
    if (!r || r.error) return;
    S.ui.recommend = r;
    paintRecommend();
  }
  function paintRecommend() {
    const box = $("recommend-section");
    if (box && S.view === "settings" && S.ui.tab === "general") box.innerHTML = recommendHTML();
  }
  function recommendHTML() {
    const r = S.ui.recommend;
    const head = `<div><h2>${esc(t("rc_title"))}</h2><div class="sub">${esc(t("rc_hint"))}</div></div>`;
    if (!r) return head;
    const val = (k, v) => k === "live_captions" ? t(v ? "rc_on" : "rc_off") : t((k === "quality" ? "rc_q_" : "rc_s_") + v);
    const names = { quality: "rc_quality", speech_mode: "rc_speech", live_captions: "rc_live" };
    const pc = r.pc.gpu ? t("rc_pc", { gpu: r.pc.gpu, gb: r.pc.vram_gb, ram: r.pc.ram_gb, cores: r.pc.cores }) : t("rc_pc_nogpu", { ram: r.pc.ram_gb, cores: r.pc.cores });
    return head + `<div class="dnote">${esc(pc)}</div>
      <ul class="rc-list">${Object.keys(names).map((k) => `<li><span>${esc(t(names[k]))}</span><b>${esc(val(k, r.changes[k]))}</b>${r.differ.includes(k) ? `<span class="dim small">← ${esc(val(k, r.current[k]))}</span>` : ""}</li>`).join("")}</ul>
      <div class="dnote">${r.why.map((w) => esc(t("rc_why_" + w))).join(" ")}</div>
      <div class="btn-row">${r.differ.length ? `<button class="primary" data-act="rc-apply">${esc(t("rc_apply"))}</button>` : `<span class="dim">${ICON.check} ${esc(t("rc_same"))}</span>`}</div>`;
  }

  // 多份設定檔（2.20.0）
  // 歷史時間軸（2.20.0）：一段一段的對話，點一段展開
  async function loadTimeline() {
    const r = await get("/api/timeline");
    if (!r) return;
    S.ui.timeline = { items: r.items || [], error: r.error || "", open: (S.ui.timeline && S.ui.timeline.open) || null };
    paintTimeline();
  }
  function paintTimeline() {
    const box = $("timeline-list");
    if (box && S.view === "settings" && S.ui.tab === "history") box.innerHTML = timelineHTML();
  }
  function timelineHTML() {
    const tl = S.ui.timeline;
    if (!tl) return "";
    if (tl.error === "history_off") return `<div class="note">${ICON.info}<span>${esc(t("tl_history_off"))}</span></div>`;
    if (!tl.items.length) return `<div class="hist-none">${esc(t("tl_empty"))}</div>`;
    const clock = (at) => new Date(at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const day = (at) => new Date(at * 1000).toLocaleDateString();
    return tl.items.map((x) => {
      const open = tl.open === x.id;
      return `<div class="tl-item"><button class="tl-head" data-act="tl-open" data-id="${esc(x.id)}" aria-expanded="${open}">
          <span class="tl-time">${esc(day(x.start))} ${esc(clock(x.start))}–${esc(clock(x.end))}</span>
          <span class="dim">${esc(t("tl_count", { n: x.count, them: x.them, me: x.me }))}</span>
          <span class="tl-preview">${esc(x.preview)}</span></button>
        <div class="tl-export"><span class="dim small">${esc(t("tl_export"))}</span>${["txt", "srt", "docx", "md"].map((k) =>
          `<button class="ghost small" data-act="tl-export" data-id="${esc(x.id)}" data-kind="${k}">${esc(t("ex_" + k))}</button>`).join("")}</div>
        ${open ? `<div class="tl-lines">${x.lines.map((l) => `<div class="tl-line" data-who="${esc(l.who)}"><span class="dim small">${esc(clock(l.at))} ${esc(t("who_" + l.who))}</span> ${esc(l.translated || l.original)}${l.translated && l.original && l.original !== l.translated ? `<div class="dim small">${esc(l.original)}</div>` : ""}</div>`).join("")}</div>` : ""}</div>`;
    }).join("");
  }

  // ---------------------------------------------------------------- 主畫面

  function percent() {
    const d = S.detail || {};
    return d.total_mb ? Math.min(100, Math.round((d.done_mb || 0) * 100 / d.total_mb)) : 0;
  }

  function renderStatus() {
    const el = $("status");
    el.dataset.phase = S.phase;
    $("status-text").textContent = t("st_" + S.phase, { percent: percent() });
    el.title = $("status-text").textContent;      // 視窗很窄的時候文字會收起來，只剩圓點：滑鼠停上去還看得到
    renderQualityChip();
  }

  // 主畫面上標出現在用哪一種翻譯品質；滑鼠停上去說明原因，按下去到「翻譯品質」頁
  function qualityReason() {
    const tier = S.gpu.tier || "cpu";
    if (S.mode.quality === "high") return t("chip_why_high", { name: S.gpu.name || "" });
    if (S.fallback) return t("gpu_fallback");
    if (tier === "high") return t("chip_why_chosen");
    if (S.gpu.name) return t("gpu_small", { name: S.gpu.name, gb: gb(S.gpu.vram_mb) });
    return t("gpu_none");
  }

  function renderQualityChip() {
    const chip = $("quality-chip");
    const known = S.phase === "ready" && S.mode && S.mode.quality;
    chip.hidden = !known;
    if (!known) return;
    const high = S.mode.quality === "high";
    chip.dataset.q = high ? "high" : (S.fallback ? "fallback" : "standard");
    chip.textContent = t(high ? "chip_high" : "chip_standard");
    chip.title = qualityReason();
    chip.setAttribute("aria-label", chip.textContent + " " + chip.title);
  }

  function sourceHint(key) {
    const s = S.sources[key] || {};
    const names = shortNames();
    if (s.lost) return t("src_lost");
    if (s.busy) return t("src_busy");
    if (s.error && !s.on) return t("src_error");
    if (key === "screen") return s.on ? t("screen_on") : t("screen_off");
    const device = s.device || (key === "listen" ? S.cfg.speaker_name : S.cfg.mic_name) || t("default_device");
    if (key === "listen" && s.on && s.apps && !s.speaking) {      // 只聽指定的程式：說現在聽到哪幾個，都還沒開就說在等
      return s.device ? t("listen_apps_on", { apps: s.device }) : t("listen_apps_wait", { apps: (S.cfg.listen_apps || []).map(appName).join("、") });
    }
    if (key === "listen") return s.on ? (s.speaking ? t("listen_speaking") : t("listen_on", { device })) : t("listen_off");
    if (s.on && S.cfg.ptt && !s.speaking) return t("mic_ptt", { key: keyName(S.cfg.ptt_key) });
    return s.on ? (s.speaking ? t("mic_speaking") : t("mic_on", { device })) : t("mic_off", names);
  }

  function renderSources() {
    const html = ["screen", "listen", "mic"].map((key) => {
      const s = S.sources[key] || {};
      const state = s.busy ? t("busy") : (s.on ? t("on") : t("off"));
      return `<button class="card" data-act="source" data-key="${key}" aria-pressed="${s.on ? "true" : "false"}"
        data-busy="${s.busy ? "true" : "false"}" data-error="${s.error && !s.on ? "true" : "false"}"
        data-speaking="${s.on && s.speaking ? "true" : "false"}">
        ${ICON[key]}<div class="name">${esc(t("src_" + key))}</div><span class="state">${esc(state)}</span>
        <div class="hint">${esc(sourceHint(key))}</div>
        ${key !== "screen" && s.on ? `<div class="vu" aria-hidden="true"><i data-vu="${key}"></i></div>` : ""}
      </button>`;
    }).join("");
    $("source-cards").innerHTML = html;
    paintVu();
    renderRun();
    renderMode();
    renderHint();
    renderMicRow();
    renderNameRow();
    renderAbbrRow();
    renderVoiceNameRow();
    renderSlowRow();
    renderSafeRow();
    renderPrivate();
    const row = $("region-row");
    const live = regions().filter((x) => x.on);
    const r = live[0];
    const showRegion = !!(r && (S.sources.screen || {}).on);
    row.hidden = !(showRegion || S.messages.length);
    // 只讀一個區域：可以直接重框；讀好幾個：到設定頁管理
    row.innerHTML = (showRegion
      ? (live.length > 1
        ? `<span>${esc(t("regions_now", { n: live.length }))} · <button data-act="nav" data-to="screen">${esc(t("nav_screen"))}</button></span>`
        : `<span>${esc(t("region_now", { w: r.width, h: r.height }))} · <button data-act="region" data-id="${esc(r.id)}">${esc(t("region_change"))}</button></span>`)
      : "<span></span>")
      + (S.messages.length ? `<button data-act="clear">${esc(t("clear"))}</button>` : "");
  }

  // ---------------------------------------------------------------- 2.23.0：開始翻譯、模式、提示

  // 主畫面的大按鈕：沒在翻的時候是「開始翻譯」（打開第一次設定選好的來源），翻的時候變小、變成「停止」。
  // 三張來源卡片（看裝置、音量、個別開關）收在「詳細」裡，平常不出現。
  const RUN_KEYS = ["screen", "listen", "mic"];
  function running() { return RUN_KEYS.some((k) => (S.sources[k] || {}).on); }
  function runWhat(keys) { return keys.map((k) => t("run_" + k)).join(t("run_and")); }
  function renderRun() {
    const row = $("run-row"), cards = $("source-cards");
    if (!row || !S.cfg) return;
    const on = running(), busy = RUN_KEYS.some((k) => (S.sources[k] || {}).busy);
    const want = RUN_KEYS.filter((k) => (S.cfg.start_sources || {})[k]);
    const live = RUN_KEYS.filter((k) => (S.sources[k] || {}).on);
    const small = on || S.messages.length > 0;
    row.dataset.on = on ? "true" : "false";
    row.dataset.small = small ? "true" : "false";
    const pick = S.ui.runPick ? `<div class="run-pick" role="group" aria-label="${esc(t("run_pick_title"))}">${RUN_KEYS.map((k) =>
      `<button class="pill" data-act="run-pick" data-key="${k}" aria-pressed="${!!(S.cfg.start_sources || {})[k]}">${ICON[k] || ""}<span>${esc(t("run_" + k))}</span></button>`).join("")}</div>` : "";
    row.innerHTML = `<button class="run-btn" data-act="run" ${busy || (!on && !want.length) ? "disabled" : ""} aria-pressed="${on}">
        <span class="run-main">${esc(t(on ? "run_stop" : "run_start"))}</span>${on || small ? "" : `<span class="run-sub">${esc(want.length ? runWhat(want) : t("run_pick_none"))}</span>`}</button>
      <div class="run-info">
        <div class="run-line" ${on || small ? "" : "hidden"}>${on ? `<i class="run-dot" aria-hidden="true"></i>${esc(t("run_on_line", { what: runWhat(live) }))}` : esc(want.length ? t("run_off_line", { what: runWhat(want) }) : t("run_pick_none"))}</div>
        <div class="run-links"><button class="link" data-act="run-pick-open" aria-expanded="${!!S.ui.runPick}">${esc(t("run_change"))}</button>
          <button class="link" data-act="run-cards" aria-expanded="${!!S.ui.runCards}">${esc(t("run_details"))}</button></div>
        ${pick}
      </div>`;
    if (cards) cards.hidden = !S.ui.runCards;
  }

  // 模式選單：內建的四個（以前的情境卡）＋自己存的（以前的「多份設定檔」）
  const MODES = ["game", "video", "call", "stream"];
  function modeLabel() {
    const name = (S.cfg && S.cfg.mode_name) || "";
    if (MODES.indexOf(name) >= 0) return t("scen_" + name);
    return name || t("mode_custom");
  }
  function renderMode() {
    const btn = $("mode-btn"), menu = $("mode-menu");
    if (!btn || !S.cfg) return;
    btn.innerHTML = `<span class="dim">${esc(t("mode_label"))}</span><b>${esc(modeLabel())}</b><svg aria-hidden="true" class="dim-stroke" width="14" height="14" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>`;
    btn.setAttribute("aria-expanded", S.ui.modeOpen ? "true" : "false");
    menu.hidden = !S.ui.modeOpen;
    if (!S.ui.modeOpen) { menu.innerHTML = ""; return; }
    const now = S.cfg.mode_name || "";
    const mine = S.profiles || [];
    menu.innerHTML = `<div class="mode-group">${MODES.map((n) => `<button class="mode-item" data-act="mode-apply" data-name="${n}" aria-pressed="${now === n}">
        <span>${esc(t("scen_" + n))}</span><span class="dim small">${esc(t("scen_" + n + "_desc"))}</span></button>`).join("")}</div>
      ${mine.length ? `<div class="mode-group"><div class="dim small">${esc(t("mode_mine"))}</div>${mine.map((n) => `<div class="mode-row">
        <button class="mode-item" data-act="mode-apply" data-name="${esc(n)}" aria-pressed="${now === n}"><span>${esc(n)}</span></button>
        <button class="icon-btn" data-act="mode-remove" data-name="${esc(n)}" aria-label="${esc(t("mode_remove", { name: n }))}" title="${esc(t("mode_remove", { name: n }))}">${ICON.x}</button></div>`).join("")}</div>` : ""}
      <div class="mode-save"><input type="text" id="mode-name" maxlength="30" placeholder="${esc(t("mode_name_ph"))}" aria-label="${esc(t("mode_name_ph"))}">
        <button class="ghost" data-act="mode-save">${esc(t("mode_save"))}</button></div>`;
  }

  // 用到才出現的提示：一次只出一句，按「知道了」就不再出現。第一次用只會碰到「開關字幕」和「快速輸入框」兩句，
  // 其他的等用到相關的功能才出現（開麥克風、我的翻譯複製好了、讀畫面）。
  const HINTS = [
    { name: "overlay", key: "overlay", when: () => running() && S.cfg.overlay },
    { name: "quick", key: "quick", when: () => S.messages.some((m) => m.who !== "me" && m.translated) },
    { name: "mic", key: "mic", when: () => (S.sources.mic || {}).on },
    { name: "copy", key: "copy", when: () => S.messages.some((m) => m.who === "me" && m.copied) },
    { name: "snap", key: "snap", when: () => (S.sources.screen || {}).on && (S.cfg.hints_seen || []).indexOf("overlay") >= 0 },
  ];
  function renderHint() {
    const bar = $("hint-bar");
    if (!bar || !S.cfg) return;
    const seen = S.cfg.hints_seen || [], keys = S.cfg.hotkeys || {};
    const h = S.view === "main" && S.phase === "ready" && HINTS.find((x) => seen.indexOf(x.name) < 0 && keys[x.key] && x.when());
    if (!h) { bar.hidden = true; bar.innerHTML = ""; S.ui.hint = null; return; }
    if (S.ui.hint === h.name && !bar.hidden) return;
    S.ui.hint = h.name;
    const combo = String(keys[h.key]).split("+").map((k) => `<kbd>${esc(k)}</kbd>`).join("+");
    bar.innerHTML = `<span>${esc(t("hint_" + h.name)).replace("{key}", combo)}</span><button class="link" data-act="hint-ok" data-name="${h.name}">${esc(t("hint_ok"))}</button>`;
    bar.hidden = false;
  }

  function paintVu() {
    document.querySelectorAll("[data-vu]").forEach((el) => {
      el.style.width = Math.round((S.vu[el.dataset.vu] || 0) * 100) + "%";
    });
  }

  // 麥克風有狀況時（完全沒聲音、被 Windows 擋住、打不開、正在自動找）在卡片下面說清楚，並給按鈕
  function micNotice() {
    const mic = S.sources.mic || {};
    const find = S.ui.find;
    const findBtn = `<button class="primary" data-act="find-mic">${esc(t("find_btn"))}</button>`;
    const winBtn = `<button class="ghost" data-act="mic-settings">${esc(t("win_mic_settings"))}</button>`;
    if (find && find.state === "listening") {
      return { text: t("find_listening"), busy: true,
               buttons: `<button class="ghost" data-act="find-cancel">${esc(t("cancel"))}</button>` };
    }
    if (find && find.state === "found") {
      return { text: t("find_found", { name: find.name }), busy: true,
               buttons: `<button class="primary" data-act="find-dismiss">${esc(t("dismiss"))}</button>
                 <button class="ghost" data-act="find-undo">${esc(t("find_undo", { name: find.previous.name || t("default_device") }))}</button>` };
    }
    if (find && find.state === "none") {
      return { text: find.blocked ? t("find_none_blocked") : t("find_none"),
               buttons: `<button class="primary" data-act="find-mic">${esc(t("find_again"))}</button>${winBtn}
                 <button class="ghost" data-act="find-dismiss">${esc(t("dismiss"))}</button>` };
    }
    if (mic.on && mic.quiet === "blocked") return { text: t("mic_blocked"), buttons: winBtn + findBtn };
    if (mic.on && mic.quiet) return { text: t("mic_silent"), buttons: findBtn };
    if (mic.error && !mic.on && !mic.busy) return { text: t("mic_failed", { why: why(mic.error, true) }), raw: mic.error, rawId: "mic", buttons: findBtn, level: "error" };
    return null;
  }

  function noticeHTML(n, icon) {
    return `<div class="mic-note ${n.busy ? "info" : (n.level || "warn")}">${icon}<div><div class="text">${esc(n.text)}</div>
      ${n.detail ? `<div class="detail">${esc(n.detail)}</div>` : ""}
      ${n.raw ? rawFold(n.rawId || "note", n.raw) : ""}
      ${n.buttons ? `<div class="btns">${n.buttons}</div>` : ""}</div></div>`;
  }

  function micNoticeHTML() {
    const n = micNotice();
    return n ? noticeHTML(n, ICON.mic) : "";
  }

  function renderMicRow() {
    const row = $("mic-row");
    const listen = S.sources.listen || {}, mic = S.sources.mic || {};
    const micFailed = !!(mic.error && !mic.on && !mic.busy && !S.ui.find), listenFailed = !!(listen.error && !listen.on && !listen.busy);
    const code = whyCode(mic.error, true);
    let html;
    if (micFailed && listenFailed && code === whyCode(listen.error, true)) {      // 兩個都打不開、原因又一樣：只說一次（兩張一樣的提醒疊在一起很吵）
      html = noticeHTML({ text: t("audio_failed_both", { why: why(mic.error, true) }), level: "error", rawId: "audio",
        raw: `${t("src_mic")}: ${mic.error}\n${t("src_listen")}: ${listen.error}`,
        buttons: code === "audio" ? "" : `<button class="primary" data-act="find-mic">${esc(t("find_btn"))}</button>` }, ICON.mic);
    } else {
      html = micNoticeHTML()
        + (listenFailed ? noticeHTML({ text: t("listen_failed", { why: why(listen.error, true) }), raw: listen.error, rawId: "listen", level: "error" }, ICON.listen) : "");
    }
    const held = row.contains(document.activeElement) && document.activeElement.id;      // 「詳細」上有焦點：重畫之後還在那裡
    row.hidden = !html;
    row.innerHTML = html;
    if (held && $(held)) $(held).focus();
  }

  // 字幕記錄：右上角的按鈕（開始 / 結束並儲存），存好之後在來源卡片下面說存到哪了
  function recClock() {
    const s = Math.max(0, Math.floor(Date.now() / 1000 - S.record.since));
    const two = (n) => String(n).padStart(2, "0");
    return (s >= 3600 ? Math.floor(s / 3600) + ":" : "") + two(Math.floor(s / 60) % 60) + ":" + two(s % 60);
  }

  function renderRecord() {
    const r = S.record, btn = $("btn-record");
    if (!btn) return;      // 2.23.0：主畫面不再有「記錄字幕」按鈕，存檔改在歷史頁「匯出這一段」
    btn.setAttribute("aria-pressed", r.on ? "true" : "false");
    btn.title = t(r.on ? "rec_stop" : "rec_start");
    btn.disabled = !!r.saving;
    btn.innerHTML = r.saving ? `<i class="rec-dot live"></i><span>${esc(t("rec_saving"))}</span>` : r.on
      ? `<i class="rec-dot live"></i><span class="label">${esc(t("rec_stop"))}</span><span class="rec-time" id="rec-time">${recClock()}</span>`
      : `<i class="rec-dot"></i><span class="label">${esc(t("rec_start"))}</span>`;
    const row = $("rec-row");
    const show = !r.on && r.file && !S.ui.recHidden;
    row.hidden = !show;
    row.innerHTML = show ? noticeHTML({
      level: "info", text: t("rec_saved", { name: r.name, count: r.saved }), detail: r.folder,
      buttons: `<button class="primary" data-act="rec-open" data-what="file">${esc(t("rec_open_file"))}</button>
        <button class="ghost" data-act="rec-open" data-what="folder">${esc(t("rec_open_folder"))}</button>
        <button class="ghost" data-act="rec-dismiss">${esc(t("dismiss"))}</button>` }, ICON.check) : "";
  }
  setInterval(() => { const el = S.record.on && $("rec-time"); if (el) el.textContent = recClock(); }, 1000);

  function recordHTML() {
    return `<div class="setting-row"><div><div>${esc(t("rec_folder"))}</div><div class="desc path">${esc(S.record.folder)}</div></div></div>
      <div class="btn-row">${S.canWindow ? `<button class="ghost" data-act="rec-choose">${esc(t("rec_choose"))}</button>` : ""}
        <button class="ghost" data-act="rec-open" data-what="folder">${esc(t("rec_open_folder"))}</button></div>`;
  }

  function renderLangs() {
    const auto = !!S.cfg.their_auto;
    $("pair-label").textContent = (auto ? t("auto_pair", { lang: langName(S.cfg.their_lang) }) : langName(S.cfg.their_lang)) + " ⇄ " + langName(S.cfg.my_lang);
    $("lang-chip").setAttribute("aria-expanded", S.ui.langOpen ? "true" : "false");
    const picker = $("lang-picker");
    picker.hidden = !S.ui.langOpen;
    if (S.ui.langOpen) {
      const opts = (side, current) => PAIR_LANGS.map((code) =>
        `<button class="pill" data-act="set-lang" data-side="${side}" data-code="${code}" aria-pressed="${current === code}">${esc(langName(code))}</button>`).join("");
      picker.innerHTML = `
        <div class="group"><div class="dim small">${esc(t("their_lang"))}</div><div class="opts">
          <button class="pill" data-act="set-auto" aria-pressed="${auto}">${esc(t("auto_detect"))}</button>${opts("their_lang", auto ? "" : S.cfg.their_lang)}</div>
          ${auto ? `<div class="dim small auto-now">${esc(t("auto_hint", { lang: langName(S.cfg.their_lang) }))}</div>` : ""}</div>
        <div class="group"><div class="dim small">${esc(t("my_lang"))}</div><div class="opts">${opts("my_lang", S.cfg.my_lang)}</div></div>
        <div class="foot"><button class="primary" data-act="toggle-langs">${esc(t("done"))}</button></div>`;
    }
    const names = shortNames();
    $("say-label").textContent = t("say_label", names);
    $("say").placeholder = t("say_placeholder");
  }

  function bubbleHTML(m) {
    // 對方還在說、先顯示出來的那一則（即時字幕）：原文後面有「…」，說完會換成整句
    let body = `<div class="orig${m.live ? " hearing" : ""}">${esc(m.original)}</div>`;
    if (m.mention && !m.pending && !m.error) body = `<div class="mention-tag">${esc(t("mention_tag", { w: m.mention }))}</div>` + body;      // 對方提到我設的名字或關鍵字
    // 辨識的時候沒什麼把握：標出來，按下去可以把原文改對再重翻
    const unsure = m.unsure && !m.pending
      ? `<button class="unsure" data-act="fix" data-id="${m.id}">${ICON.info}<span>${esc(t(m.via === "screen" ? "unsure_seen" : "unsure_heard"))}</span></button>` : "";
    if (m.error) {
      // 先用看得懂的話說原因；電腦回報的原文放在提示裡（滑鼠移上去看得到），不知道原因的才直接顯示
      body += `<div class="text failed" title="${esc(m.error)}">${esc(m.why && m.why !== "other" ? t("err_" + m.why) : t("failed", { error: why(m.error) }))}</div>` +
        `<div class="actions"><button data-act="again" data-id="${m.id}">${esc(t("retry"))}</button></div>`;
    } else if (m.pending) {
      // 翻到一半的譯文先顯示（一個字一個字出來）；還沒有字的時候才寫「翻譯中」
      body += m.partial ? `<div class="text streaming" id="part-${m.id}">${esc(m.partial)}</div>` : `<div class="text pending" id="part-${m.id}">${esc(t("translating"))}</div>`;
    } else {
      if (m.translated === m.original) body = "";      // 兩邊同一種語言時原文和譯文一樣，顯示一次就好
      // 沉浸字幕（2.19.0）：學習模式下對方的話先只看原文和生字註解，翻譯收起來，按了才看
      const immerse = S.cfg.learn_mode && S.cfg.immerse && m.who === "them" && body && !(S.ui.revealed || {})[m.id];
      body += unsure + (immerse ? `<button class="ghost small reveal" data-act="reveal" data-id="${m.id}">${esc(t("im_show"))}</button>`
        : `<div class="text">${toneHTML(m)}${esc(m.translated)}</div>`);
      if (m.notes && m.notes.length && S.cfg.slang_notes) body += `<div class="notes">${m.notes.map(([w, meaning]) => `<span class="note-item"><b>${esc(w)}</b> ${esc(meaning)}</span>`).join("")}</div>`;
      if (m.players && m.players.length) body += `<div class="players">${m.players.map(([pid, note]) => `<span class="player-item"><b>${esc(pid)}</b> ${esc(note)}</span>`).join("")}</div>`;      // 玩家備註（2.16.0）
      if (m.lost && m.lost.length) body += `<div class="lost">${ICON.info}<span>${esc(t("numbers_lost", { numbers: m.lost.join(" · ") }))}</span></div>`;
      if (m.back && S.cfg.back_translate) body += `<div class="back">${ICON.back}<span>${esc(t("back", { text: m.back }))}</span></div>`;
      if (m.pron && S.cfg.show_pronunciation) body += `<div class="pron">${esc(t("pron", { text: m.pron }))}</div>`;
      if (m.copied) body += `<div class="copied">${ICON.check}<span>${esc(t("copied_hint"))}</span></div>`;
      body += `<div class="actions"><button data-act="fix" data-id="${m.id}">${esc(t("wrong"))}</button>` +
        `<button data-act="copy" data-id="${m.id}">${esc(t("copy"))}</button>` +
        (m.who === "them" ? `<button data-act="replies" data-id="${m.id}">${esc(t("reply_ideas"))}</button>` : "") +
        (m.who === "them" && S.cfg.learn_mode ? `<button data-act="explain" data-id="${m.id}">${esc(t("ex_why"))}</button><button data-act="sentence-save" data-id="${m.id}" ${(S.ui.sentSaved || {})[m.id] ? "disabled" : ""}>${esc(t((S.ui.sentSaved || {})[m.id] ? "se_saved" : "se_save"))}</button>` : "") +
        `<button data-act="pin" data-id="${m.id}" aria-pressed="${m.pinned ? "true" : "false"}">${esc(t(m.pinned ? "pin_off" : "pin_on"))}</button></div>`;
      body += repliesHTML(m.id) + explainHTML(m) + wordsHTML(m);
    }
    return body;
  }

  // 語氣小圖示（2.18.0）：對方在笑、生氣、開玩笑、難過
  const TONE_ICON = { laugh: "😄", joke: "😜", angry: "😠", sad: "😢" };
  function toneHTML(m) {
    if (!m.tone || !TONE_ICON[m.tone] || !S.cfg.tone_icons) return "";
    const label = t("tf_" + m.tone);
    return `<span class="tone" role="img" title="${esc(label)}" aria-label="${esc(label)}">${TONE_ICON[m.tone]}</span>`;
  }

  // 語言學習：對方的句子下面標一兩個生字和意思，按「收進單字本」或「我會了」（以後不再標）
  const wordKey = (w) => w.lang + "|" + w.w.toLowerCase();
  function wordsHTML(m) {
    const items = S.words[m.id];
    if (!S.cfg.learn_mode || m.who === "me" || !items || !items.length) return "";
    const saved = S.ui.wordSaved || {};
    return `<div class="words"><div class="words-head">${esc(t("learn_new"))}</div>${items.map((w, i) => `<div class="word">
      <span class="word-w">${esc(w.w)}</span>${w.hanja ? `<span class="word-hanja">${esc(w.hanja)}</span>` : ""}<span class="word-m">${esc(w.meaning)}</span>
      <button class="icon-btn" data-act="word-say" data-w="${esc(w.w)}" data-lang="${esc(w.lang)}" aria-label="${esc(t("wd_say", { w: w.w }))}" title="${esc(t("wd_say", { w: w.w }))}">${ICON.speaker || "🔊"}</button>
      <button class="ghost" data-act="word-add" data-id="${m.id}" data-n="${i}" ${saved[wordKey(w)] ? "disabled" : ""}>${esc(t(saved[wordKey(w)] ? "learn_saved" : "learn_save"))}</button>
      <button class="ghost" data-act="word-know" data-id="${m.id}" data-n="${i}" title="${esc(t("learn_know_desc"))}">${esc(t("learn_know"))}</button></div>`).join("")}</div>`;
  }

  // 問「為什麼這樣說」（2.19.0）：翻譯模型用我的語言說明文法、語尾、客不客氣
  function explainHTML(m) {
    const ex = (S.explain || {})[m.id];
    if (ex === undefined) return "";
    if (ex === null) return `<div class="explain pending">${esc(t("ex_thinking"))}</div>`;
    return `<div class="explain">${ex ? ex.split("\n").map((l) => `<div>${esc(l)}</div>`).join("") : esc(t("ex_none"))}</div>`;
  }

  // 回話建議：對方那句下面列 3 句（對方的語言 + 我的語言的意思），按一下複製
  function repliesHTML(id) {
    const r = S.replies || {};
    if (r.id !== id || r.state === "off" || r.closed) return "";
    if (r.state === "thinking") return `<div class="replies" id="replies-${id}"><div class="pending">${esc(t("reply_thinking"))}</div></div>`;
    if (!r.items || !r.items.length) return `<div class="replies" id="replies-${id}"><div class="pending">${esc(t("reply_none"))}</div></div>`;
    return `<div class="replies" id="replies-${id}"><div class="replies-head">${esc(t("reply_head"))}<button class="icon-btn" data-act="replies-close" aria-label="${esc(t("close"))}">${ICON.x}</button></div>
      ${r.items.map((it, i) => `<button class="reply" data-act="reply-copy" data-n="${i}"><span class="reply-text">${esc(it.text)}</span><span class="reply-meaning">${esc(it.meaning)}</span>
        <span class="reply-copy">${esc(S.ui.replyCopied === i ? t("copied") : t("copy"))}</span></button>`).join("")}</div>`;
  }

  function metaHTML(m) {
    const icon = m.via === "screen" ? ICON.screen : (m.via === "heard" ? ICON.listen : (m.via === "spoken" ? ICON.mic : ""));
    // 語音的句子：後面標從說完到翻好花了幾秒
    const took = m.took > 0 && !m.pending ? ` · <span class="took" title="${esc(t("took_hint"))}">${esc(t("took", { s: Number(m.took).toFixed(1) }))}</span>` : "";
    const place = m.place ? ` · ${esc(m.place)}` : "";      // 同時讀好幾個聊天區時，標是哪一個讀到的
    // 用的是記住的翻法（不是剛剛翻的）：標「翻過的」或「朋友的」
    const kept = m.kept && !m.pending && !m.error && !m.taught ? ` · <span class="kept" title="${esc(t("kept_hint"))}">${esc(t("kept_" + m.kept))}</span>` : "";
    // 有分出是誰說的：「對方」換成那個人（顏色的點加名字），點下去可以去改名字
    const sp = S.speakers || {};
    const tagged = m.speaker && S.cfg.tell_speakers && m.speaker_run === sp.run;
    const who = tagged ? `<button class="spk" data-act="spk-open" title="${esc(t("spk_open"))}"><span class="spk-dot spk-c${(m.speaker - 1) % 6}"></span>${esc(speakerLabel(m.speaker))}</button>` : esc(t("who_" + m.who));
    return `${icon}<span>${who} · ${esc(t("via_" + m.via))}${place}${took}${kept}</span>`;
  }

  // ---- 分辨說話者
  function speakerLabel(n) {
    const p = ((S.speakers || {}).people || []).find((x) => x.id === n);
    return (p && p.name) || t("spk_n", { n });
  }
  function speakerLangsHTML(p) {      // 這個人說的語言：主語言（沒選 = 照「對方的語言」）、副語言（要先有主語言）
    const pick = (which, current, none, off) => `<label class="spk-lang"><span>${esc(t(which === "lang" ? "spk_lang" : "spk_lang2"))}</span>
      <select id="spk-${which}-${p.id}" data-spk-lang="${p.id}" data-which="${which}" ${off ? "disabled" : ""}><option value="">${esc(t(none))}</option>${PAIR_LANGS.map((c) =>
        `<option value="${c}" ${c === current ? "selected" : ""}>${esc(langName(c))}</option>`).join("")}</select></label>`;
    return `<div class="spk-langs">${pick("lang", p.lang || "", "spk_lang_auto", false)}${pick("lang2", p.lang2 || "", "spk_lang2_none", !p.lang)}</div>`;
  }
  function speakersHTML() {
    const sp = S.speakers || {};
    let more = "";
    if (S.cfg.tell_speakers) {
      if (sp.state === "downloading") more = `<div class="note">${ICON.info}<span id="spk-percent">${esc(t("spk_downloading", { mb: sp.mb, percent: sp.percent || 0 }))}</span></div>`;
      else if (sp.state === "loading") more = `<div class="note">${ICON.info}<span>${esc(t("spk_loading"))}</span></div>`;
      else if (sp.state === "failed") more = `<div class="note warn">${ICON.info}<span>${esc(t("spk_failed", { error: "" }).trim())}${rawFold("spk", sp.error)}</span>
        <button class="primary small" data-act="spk-retry">${esc(t("retry"))}</button></div>`;
      else if (sp.state === "ready" && !(sp.people || []).length) more = `<div class="note">${ICON.info}<span>${esc(t("spk_none"))}</span></div>`;
      else if (sp.state === "ready") more = `<div class="sub">${esc(t(sp.remember ? "spk_list_kept" : "spk_list"))}</div>` + sp.people.map((p) => `
        <div class="setting-row spk-row"><label for="spk-name-${p.id}"><span class="spk-dot spk-c${(p.id - 1) % 6}"></span><span>${esc(t("spk_n", { n: p.id }))}</span><span class="desc">${esc(p.known && !p.count ? t("spk_known") : t("spk_count", { n: p.count }) + (p.known ? " · " + t("spk_kept") : ""))}</span></label>
          <input type="text" id="spk-name-${p.id}" data-speaker="${p.id}" value="${esc(p.name || "")}" maxlength="24" placeholder="${esc(t("spk_name"))}">${speakerLangsHTML(p)}</div>`).join("") +
        `<div class="sub">${esc(t("spk_lang_hint"))}</div><div class="btn-row"><button class="ghost small" data-act="spk-forget">${esc(t("spk_forget"))}</button></div>`;
      more = switchRow("remember_speakers", t("remember_speakers"), t("remember_speakers_desc")) + more;      // 要不要把取過名字的人記到下次
    }
    return `<section data-adv><div><h2>${esc(t("spk_title"))}</h2><div class="sub">${esc(t("spk_hint"))}</div></div>
        ${switchRow("tell_speakers", t("tell_speakers"), t("tell_speakers_desc"))}${more}</section>`;
  }

  function fixHTML(m) {
    const words = [];
    m.original.split(/[\s,.!?~…·、，。！？「」『』()（）\[\]<>"']+/).forEach((w) => {
      if (w && words.indexOf(w) < 0 && words.length < 16) words.push(w);
    });
    // 語音和螢幕上讀來的句子：可能是原文就辨識錯了，先讓他改原文
    const edit = m.via === "typed" ? "" : `
      <label class="dim small" for="edit-${m.id}">${esc(t(m.via === "screen" ? "edit_label_seen" : "edit_label_heard"))}</label>
      <textarea id="edit-${m.id}" class="edit-src" rows="2" maxlength="2000">${esc(m.original)}</textarea>
      <button class="primary" data-act="edit-save" data-id="${m.id}">${esc(t("edit_save"))}</button>`;
    return `<div class="fix" data-id="${m.id}">${edit}
      <label class="dim small ${edit ? "teach-label" : ""}" for="fix-src-${m.id}">${esc(t("fix_label"))}</label>
      <div class="words">${words.map((w) => `<button type="button" data-act="fix-word" data-word="${esc(w)}">${esc(w)}</button>`).join("")}</div>
      <div class="pair">
        <input id="fix-src-${m.id}" class="fix-src" aria-label="${esc(t("fix_word"))}" placeholder="${esc(t("fix_word"))}" maxlength="80">
        <span class="dim small">${esc(t("fix_to"))}</span>
        <input class="fix-dst" aria-label="${esc(t("fix_right"))}" placeholder="${esc(t("fix_right"))}" maxlength="80">
      </div>
      <button class="primary" data-act="fix-save" data-id="${m.id}">${esc(t("fix_save"))}</button>
      <label class="dim small teach-label" for="teach-${m.id}">${esc(t("teach_label"))}</label>
      <textarea id="teach-${m.id}" class="teach-dst" rows="2" maxlength="500">${esc(m.translated || "")}</textarea>
      <button class="primary" data-act="teach-save" data-id="${m.id}">${esc(t("teach_save"))}</button>
    </div>`;
  }

  function nearBottom(box) { return box.scrollHeight - box.scrollTop - box.clientHeight < 90; }

  function upsertMessage(m) {
    const box = $("messages");
    const stick = nearBottom(box);
    const empty = box.querySelector(".empty");
    if (empty) empty.remove();
    let el = $("m-" + m.id);
    if (!el) {
      el = document.createElement("div");
      el.id = "m-" + m.id;
      el.innerHTML = '<div class="meta"></div><div class="bubble"><div class="bm"></div><div class="fixslot"></div></div>';
      box.appendChild(el);
    }
    // 沒把握的句子（2.15.0）：照設定灰掉，或收成一行「按一下看」
    const shy = m.unsure && !m.pending && m.who === "them" && !(S.ui.unsureShown || {})[m.id] ? (S.cfg.unsure_view || "mark") : "mark";
    const tint = m.tint && S.cfg.channel_colors && /^#[0-9A-F]{6}$/.test(m.tint) ? m.tint : "";      // 聊天頻道分色（2.16.0）
    el.className = "msg " + (m.who === "me" ? "me" : "them") + (shy === "dim" ? " unsure-dim" : shy === "hide" ? " unsure-hidden" : "") + (tint ? " tinted" : "");
    if (tint) el.style.setProperty("--tint", tint); else el.style.removeProperty("--tint");
    el.querySelector(".meta").innerHTML = metaHTML(m);
    el.querySelector(".bm").innerHTML = shy === "hide"
      ? `<button class="ghost small unsure-show" data-act="unsure-show" data-id="${m.id}">${ICON.info}<span>${esc(t("uv_hidden_line"))}</span></button>` : bubbleHTML(m);
    if (stick) box.scrollTop = box.scrollHeight;
  }

  function renderMessages() {
    const box = $("messages");
    box.innerHTML = "";
    if (!S.messages.length) {
      box.innerHTML = `<div class="empty">${MARK}<b>${esc(t("empty_title"))}</b>
        <p class="dim">${esc(t("empty_line"))}</p>
        <button class="ghost" data-act="try-one">${esc(t("try_one"))}</button></div>`;
      return;
    }
    S.messages.forEach(upsertMessage);
    box.scrollTop = box.scrollHeight;
  }

  // ---------------------------------------------------------------- 聲音裝置（設定頁和第一次設定共用）

  function deviceNote(group, d) {
    const levels = (S.ui.levels || {})[group] || {};
    const level = levels[d.id];
    let note = level === null ? t("cannot_open") : (level > 0.12 ? t("has_sound") : t("no_sound"));
    if (d.default) note = t("win_default") + " · " + note;
    return note;
  }

  function devicesHTML(only) {      // only：只顯示這幾組（第一次設定第 3 頁只放選了的：speakers / microphones）
    const dv = S.ui.devices;
    if (!dv) return `<div class="note">${ICON.info}<span>${esc(t("dev_loading"))}</span></div>`;
    if (!dv.ok) return `<div class="note warn">${ICON.info}<span>${esc(t("dev_error", { error: why(dv.error, true) }))}${rawFold("devices", dv.error)}</span></div>`;
    const list = (group, items, chosen, cfgKey) => {
      if (!items.length) return `<div class="note warn">${ICON.info}<span>${esc(t("dev_none"))}</span></div>`;
      const hasChosen = chosen && items.some((d) => d.id === chosen);
      return items.map((d) => {
        const on = hasChosen ? d.id === chosen : d.default;
        return `<button class="device" data-act="device" data-key="${cfgKey}" data-id="${esc(d.id)}" data-name="${esc(d.name)}" aria-pressed="${on}">
          <span class="radio"><span></span></span>
          <span class="info"><span class="name">${esc(d.name)}</span><span class="dnote" data-note="${group}|${esc(d.id)}">${esc(deviceNote(group, d))}</span></span>
          <span class="bar" aria-hidden="true"><span data-level="${group}|${esc(d.id)}" style="width:0%"></span></span>
        </button>`;
      }).join("");
    };
    const show = (g) => !only || only.indexOf(g) >= 0;
    if (only) return `${show("speakers") ? `<section><div><h2>${esc(t("wz_src_listen"))}</h2><div class="sub">${esc(t("wz_listen_tip"))}</div></div>
        ${list("speakers", dv.speakers, S.cfg.speaker_device, "speaker")}</section>` : ""}
      ${show("microphones") ? `<section><div><h2>${esc(t("wz_src_mic"))}</h2><div class="sub">${esc(t("wz_mic_tip"))}</div></div>
        ${list("microphones", dv.microphones, S.cfg.mic_device, "mic")}${micNoticeHTML()}</section>` : ""}`;
    return `
      <section><div><h2>${esc(t("out_title"))}</h2><div class="sub">${esc(t("out_hint"))}</div></div>
        ${list("speakers", dv.speakers, S.cfg.speaker_device, "speaker")}</section>
      <section><div><h2>${esc(t("in_title"))}</h2><div class="sub">${esc(t("in_hint"))}</div></div>
        ${list("microphones", dv.microphones, S.cfg.mic_device, "mic")}
        ${micNoticeHTML() || `<div class="btn-row"><button class="ghost" data-act="find-mic">${esc(t("find_btn"))}</button>
          <span class="dim small">${esc(t("find_hint"))}</span></div>`}</section>
      <div class="note">${ICON.info}<span>${esc(t("dev_note"))}</span></div>`;
  }

  // 念出我的譯文：我說的、打的翻成對方的語言後，用 Windows 內建語音念到選的播放裝置（例如 VB-CABLE，Discord 就聽得到）
  function speakHTML() {
    const sp = S.speak || {};
    const dv = S.ui.devices || {};
    const chosen = S.cfg.speak_device || "";
    const opts = [["", t("speak_default")]].concat(((dv.ok && dv.speakers) || []).map((d) => [d.id, d.name]));
    if (chosen && !opts.some((o) => o[0] === chosen)) opts.push([chosen, S.cfg.speak_name || chosen]);
    const cable = ((dv.ok && dv.speakers) || []).some((d) => /cable input/i.test(d.name));
    let status = "";
    if (sp.available === false) status = `<div class="note warn">${ICON.info}<span>${esc(t("speak_unavailable"))}</span></div>`;
    else if (sp.error === "no_voice") status = `<div class="note warn">${ICON.info}<span>${esc(t("speak_no_voice", { lang: langName(sp.lang || S.cfg.their_lang) }))}</span></div>`;
    else if (sp.error) status = `<div class="note warn">${ICON.info}<span>${esc(t("n_speak_failed", { error: why(sp.error) }))}${rawFold("speak", sp.error)}</span></div>`;
    else if (sp.voice) status = `<div class="note">${ICON.check}<span>${esc(t("speak_voice", { voice: sp.voice }))}</span></div>`;
    return `<section id="speak-section" data-adv><div><h2>${esc(t("speak_title"))}</h2><div class="sub">${esc(t("speak_hint"))}</div></div>
        ${switchRow("speak_out", t("speak_on"), t("speak_on_desc"))}
        ${S.cfg.speak_out ? `<div class="setting-row choice"><div>${esc(t("speak_device"))}</div>
          <select id="speak-device" data-change="speak-device" aria-label="${esc(t("speak_device"))}">${opts.map(([v, n]) => `<option value="${esc(v)}" ${v === chosen ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
        <div class="dnote">${esc(t(cable ? "speak_cable_found" : "speak_cable_how"))}</div>
        <div class="btn-row"><button class="ghost" data-act="speak-test">${esc(t("speak_test"))}</button></div>${status}` : ""}
      </section>` + heardHTML(opts);
  }

  // 念對方的話給我聽（2.14.0）：對方說的翻成我的語言後，念到我的耳機（跟上面「念給對方聽」分開選裝置）
  function heardHTML(opts) {
    const sp = S.speak || {}, chosen = S.cfg.speak_heard_device || "";
    const list = opts.slice();
    if (chosen && !list.some((o) => o[0] === chosen)) list.push([chosen, S.cfg.speak_heard_name || chosen]);
    const status = sp.available === false ? `<div class="note warn">${ICON.info}<span>${esc(t("speak_unavailable"))}</span></div>`
      : sp.heard_error === "no_voice" ? `<div class="note warn">${ICON.info}<span>${esc(t("speak_no_voice", { lang: langName(S.cfg.my_lang) }))}</span></div>`
      : sp.heard_error ? `<div class="note warn">${ICON.info}<span>${esc(t("n_speak_failed", { error: why(sp.heard_error) }))}${rawFold("heard", sp.heard_error)}</span></div>` : "";
    return `<section id="heard-section" data-adv><div><h2>${esc(t("heard_title"))}</h2><div class="sub">${esc(t("heard_hint"))}</div></div>
        ${switchRow("speak_heard", t("heard_on"), t("heard_on_desc"))}
        ${S.cfg.speak_heard ? `${switchRow("speak_heard_screen", t("heard_screen"))}
        <div class="setting-row choice"><div>${esc(t("heard_device"))}</div>
          <select id="heard-device" aria-label="${esc(t("heard_device"))}">${list.map(([v, n]) => `<option value="${esc(v)}" ${v === chosen ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
        ${choiceRow("ear_split", t("ear_title"), [["off", t("ear_off")], ["left", t("ear_left")], ["right", t("ear_right")]])}
        <div class="dnote">${esc(t("ear_desc"))}</div>
        <div class="dnote">${esc(t("heard_echo"))}</div>${status}` : ""}
      </section>`;
  }

  // 不翻的字（2.14.0）：照原樣留著的字；對方一直提到的遊戲 ID 也會問要不要加進來
  function keepWordsHTML() {
    return `<section id="keep-section"><div><h2>${esc(t("keep_title"))}</h2><div class="sub">${esc(t("keep_hint"))}</div></div>
        <div class="setting-row choice"><input type="text" id="keep-words" class="hist-q" maxlength="600" data-change="keep_words" value="${esc((S.cfg.keep_words || []).join(", "))}"
          placeholder="${esc(t("keep_placeholder"))}" aria-label="${esc(t("keep_title"))}"></div>
        ${switchRow("name_suggest", t("name_suggest"), t("name_suggest_desc"))}
        ${(S.cfg.name_skip || []).length ? `<div class="dnote">${esc(t("name_skipped", { words: S.cfg.name_skip.join(", ") }))} <button class="ghost small" data-act="name-skip-clear">${esc(t("name_skip_clear"))}</button></div>` : ""}
        ${switchRow("abbr_suggest", t("abbr_title"), t("abbr_desc"))}
        ${(S.cfg.abbr_skip || []).length ? `<div class="dnote">${esc(t("abbr_skipped", { words: S.cfg.abbr_skip.join(", ") }))} <button class="ghost small" data-act="abbr-skip-clear">${esc(t("name_skip_clear"))}</button></div>` : ""}
      </section>`;
  }

  // 翻譯自我檢查（2.14.0）：用一組以前翻錯過的句子重翻、打分，跟上一次比
  function qualityCheckHTML() {
    const q = S.quality || {}, last = q.last;
    let body = "";
    if (q.running) body = `<div class="note">${ICON.info}<span>${esc(t("qc_running", { done: q.done || 0, total: q.total || 0 }))}</span></div>
        <div class="btn-row"><button class="ghost" data-act="quality-check" data-value="stop">${esc(t("qc_stop"))}</button></div>`;
    else {
      if (last) {
        const when = new Date(last.at * 1000).toLocaleString();
        const prev = q.previous ? " " + t("qc_previous", { passed: q.previous.passed, total: q.previous.total, version: q.previous.version }) : "";
        const bad = (last.results || []).filter((r) => !r.ok);
        body += `<div class="note ${bad.length ? "warn" : ""}">${bad.length ? ICON.info : ICON.check}<span>${esc(t("qc_result", { passed: last.passed, total: last.total, version: last.version, when }) + prev)}</span></div>`;
        if ((q.worse || []).length) body += `<div class="note warn">${ICON.info}<span>${esc(t("qc_worse", { n: q.worse.length }))}</span></div>`;
        if (bad.length) body += `<div class="qc-list">${bad.map((r) => `<div class="grow-row"><span>${esc(r.src)}</span><span>${esc(r.out || "—")}<span class="dnote"> ${esc(r.failed.map((f) => t("qc_f_" + f)).join("、"))}</span></span></div>`).join("")}</div>`;
      }
      body += `<div class="btn-row"><button class="${last ? "ghost" : "primary"}" data-act="quality-check" data-value="start" ${S.phase === "ready" ? "" : "disabled"}>${esc(t(last ? "qc_again" : "qc_start"))}</button></div>`;
    }
    return `<section id="qc-section" data-adv><div><h2>${esc(t("qc_title"))}</h2><div class="sub">${esc(t("qc_hint"))}</div></div>${body}</section>`;
  }

  function keyName(key) { return ["Mouse4", "Mouse5", "RightCtrl", "RightAlt"].indexOf(key) >= 0 ? t("key_" + key.toLowerCase()) : key; }

  function delayText() {
    const d = S.delay || {};
    return d.count ? t("delay_now", { n: d.count, hear: Number(d.hear).toFixed(1), translate: Number(d.translate).toFixed(1), total: (Number(d.hear) + Number(d.translate)).toFixed(1) })
      : t("delay_none");
  }

  function appName(exe) { return /\.exe$/i.test(exe) ? exe.slice(0, -4) : exe; }

  // 只聽指定程式的聲音：列出現在開著的程式，可以勾好幾個；一個都不勾就是聽整台電腦
  function appsHTML() {
    const a = S.ui.apps;
    if (!a) return "";
    const chosen = S.cfg.listen_apps || [];
    let body;
    if (!a.available) body = `<div class="note">${ICON.info}<span>${esc(t("apps_unavailable"))}</span></div>`;
    else {
      const rows = a.apps.map((p, i) => `<button class="device app" id="app-${i}" data-act="app" data-exe="${esc(p.exe)}" aria-pressed="${chosen.some((c) => c.toLowerCase() === p.exe.toLowerCase())}">
          <span class="box">${ICON.check}</span>
          <span class="info"><span class="name">${esc(p.name)}</span><span class="dnote">${esc(p.running ? p.title : t("apps_closed"))}</span></span>
        </button>`).join("");
      body = `${rows || `<div class="none">${esc(t("apps_none"))}</div>`}
        <div class="btn-row"><button class="ghost" data-act="apps-refresh">${esc(t("apps_refresh"))}</button>
          ${chosen.length ? `<button class="ghost" data-act="apps-clear">${esc(t("apps_clear"))}</button>` : ""}
          ${a.off && chosen.length ? "" : `<span class="dim small">${esc(chosen.length ? t("apps_now", { apps: chosen.map(appName).join("、") }) : t("apps_all"))}</span>`}</div>
        ${a.off && chosen.length ? `<div class="note warn">${ICON.info}<span>${esc(t("n_apps_audio_failed"))}</span></div>` : ""}`;
    }
    return `<section id="apps-section"><div><h2>${esc(t("apps_title"))}</h2><div class="sub">${esc(t("apps_hint"))}</div></div>${body}</section>`;
  }

  // 語音辨識用顯示卡（有 NVIDIA 顯示卡才出現）：選了之後照狀態顯示「要下載／下載中／已啟用／不行，已改回處理器」
  function speechGpuHTML() {
    const g = S.speechGpu || {};
    if (!g.can) return "";
    let note = "";
    if (S.cfg.speech_device === "gpu") {
      if (g.state === "need") note = `<div class="note warn">${ICON.info}<span>${esc(t("sgpu_need", { mb: g.mb }))}${g.error ? " " + esc(t("sgpu_error", { error: why(g.error) })) + rawFold("sgpu", g.error) : ""}</span>
        <button class="primary small" data-act="sgpu-download">${esc(t("sgpu_download"))}</button></div>`;
      else if (g.state === "downloading") note = `<div class="note">${ICON.info}<span id="sgpu-percent">${esc(t("sgpu_downloading", { percent: g.percent || 0 }))}</span>
        <button class="ghost small" data-act="sgpu-cancel">${esc(t("cancel"))}</button></div>`;
      else if (g.state === "failed") note = `<div class="note warn">${ICON.info}<span>${esc(t("sgpu_failed"))}${g.error ? " " + esc(t("sgpu_error", { error: why(g.error) })) + rawFold("sgpu", g.error) : ""}</span></div>`;
      else if (g.state === "ready") note = `<div class="note">${ICON.info}<span>${esc(t("sgpu_ready"))}</span></div>`;
    }
    return choiceRow("speech_device", t("speech_device"), [["cpu", t("speech_cpu")], ["gpu", t("speech_gpu")]]) + note;
  }

  // 聲音設定頁下半：辨識要快還是準、多小聲算說話、停多久算說完、回音、按住才說話（第一次設定的精靈不放這些）
  // 聽到的句子先整理（2.15.0）：切成兩半的接回去、只有語助詞的不出、粵語
  // 說話直接貼進遊戲聊天（2.17.0，預設關；2.23.0 起只貼上不送出，Enter 自己按）
  function chatSendHTML() {
    const on = !!S.cfg.chat_send;
    return `<section id="chat-send-section" data-adv><div><h2>${esc(t("cs2_title"))}</h2><div class="sub">${esc(t("cs2_hint"))}</div></div>
        ${switchRow("chat_send", t("cs2_on"), t("cs2_on_desc"))}
        ${on ? `<div class="note warn">${ICON.info}<span>${esc(t("cs2_warn"))}</span></div>
          ${choiceRow("chat_send_open", t("cs2_open"), [["enter", "Enter"], ["slash", "/"], ["t", "T"], ["none", t("cs2_open_none")]])}` : ""}</section>`;
  }
  // 語音小幫手（2.18.0）：降噪、自動選設定、語氣圖示、自我介紹、講太快提醒
  function voiceHelpHTML() {
    const picked = Number(S.cfg.speech_picked || 0);
    return `<section id="voice-help-section" data-adv><div><h2>${esc(t("vh_title"))}</h2><div class="sub">${esc(t("vh_hint"))}</div></div>
      ${switchRow("denoise", t("dn_title"), t("dn_desc"))}
      ${switchRow("speech_autopick", t("sp_title"), t("sp_desc"))}
      ${S.cfg.speech_autopick ? `<div class="setting-row"><div><div class="desc">${esc(picked ? t("sp_result", { s: picked.toFixed(2) }) : t("sp_none"))}</div></div>
        <button class="ghost" data-act="speed-pick">${esc(t("sp_again"))}</button></div>` : ""}
      ${switchRow("tone_icons", t("tn_title"), t("tn_desc"))}
      ${switchRow("intro_suggest", t("vn_title"), t("vn_desc"))}
      ${switchRow("slow_tip", t("sl_title"), t("sl_desc"))}</section>`;
  }
  function voiceFixHTML() {
    const zh = [S.cfg.their_lang, S.cfg.my_lang].some((l) => String(l || "").startsWith("zh"));
    return `<section id="voice-fix-section" data-adv><div><h2>${esc(t("vf_title"))}</h2><div class="sub">${esc(t("vf_hint"))}</div></div>
      ${switchRow("join_split", t("js_title"), t("js_desc"))}
      ${switchRow("drop_fillers", t("fil_title"), t("fil_desc"))}
      ${zh || S.cfg.cantonese ? switchRow("cantonese", t("yue_title"), t("yue_desc")) : ""}</section>`;
  }

  function voiceTuningHTML() {
    if (!S.ui.devices || !S.ui.devices.ok) return "";
    return `${appsHTML()}
      <section data-adv><div><h2>${esc(t("tune_title"))}</h2><div class="sub">${esc(t("tune_hint"))}</div></div>
        ${choiceRow("speech_mode", t("speech_mode"), [["fast", t("speech_fast")], ["accurate", t("speech_accurate")]])}
        ${speechGpuHTML()}
        <div class="note" id="delay-note">${ICON.info}<span>${esc(delayText())}</span></div>
        ${rangeRow("voice_sensitivity", t("sensitivity"), 1, 5, 1, RANGE_TEXT.voice_sensitivity)}
        ${rangeRow("end_silence", t("end_silence"), 0.3, 1.5, 0.1, RANGE_TEXT.end_silence)}
      </section>
      <section data-adv>
        ${switchRow("live_captions", t("live_captions"), t("live_captions_desc"))}
        ${switchRow("drop_echo", t("drop_echo"), t("drop_echo_desc"))}
        ${switchRow("ptt", t("ptt"), t("ptt_desc"))}
        ${S.cfg.ptt ? choiceRow("ptt_key", t("ptt_key"), (S.pttKeys || []).map((k) => [k, keyName(k)])) : ""}
      </section>
      ${speakersHTML()}`;
  }

  function paintLevels() {
    const levels = S.ui.levels;
    if (!levels || !S.ui.devices || !S.ui.devices.ok) return;
    document.querySelectorAll("[data-level]").forEach((el) => {
      const [group, id] = el.dataset.level.split("|");
      const v = (levels[group] || {})[id];
      el.style.width = (v ? Math.round(v * 100) : 0) + "%";
    });
    document.querySelectorAll("[data-note]").forEach((el) => {
      const [group, id] = el.dataset.note.split("|");
      const d = (S.ui.devices[group] || []).find((x) => x.id === id);
      if (d) el.textContent = deviceNote(group, d);
    });
  }

  async function openDevices() {
    S.ui.devices = null;
    S.ui.levels = null;
    refreshDevicePanels();
    S.ui.devices = await get("/api/devices") || { ok: false, error: "no response", speakers: [], microphones: [] };
    refreshDevicePanels();
    loadApps();
    post("/api/meters", { on: true });
  }

  // 打開某個設定分頁時要另外去拿的資料：聲音頁要裝置和音量，聲音頁和螢幕頁都要開著的程式清單
  function tabOpened() {
    if ((S.tips || []).includes(S.ui.tab)) {      // 看過了：這一頁的「新」標記消失
      const tab = S.ui.tab;
      S.tips = S.tips.filter((x) => x !== tab);
      renderRail();
      post("/api/tips", { tab });
    }
    if (S.ui.tab === "general") { loadRecommend(); }
    if (S.ui.tab === "audio") openDevices();
    if (S.ui.tab === "screen" || S.ui.tab === "vocab") loadApps();      // 詞彙表的「用在」要列出現在開著的程式
    if (S.ui.tab === "overlay") loadScreens();
    if (S.ui.tab === "history") { S.ui.hist = null; S.ui.recapList = null; S.ui.timeline = null; loadTimeline(); loadHistory(); loadRecaps(); loadStory((S.ui.story || {}).game || "", 0); }
    if (S.ui.tab === "learn") { S.ui.review = null; loadWords(); loadStudy(); }
    if (S.ui.tab === "health") { S.ui.useAsk = false; loadHealth(); loadUsage(); }
    if (S.ui.tab === "storage") { S.ui.storeAsk = ""; loadStorage(); }
    if (S.ui.tab === "help") { S.ui.friendSaved = null; loadHelp(); }
  }

  async function loadApps() {
    S.ui.apps = await get("/api/apps") || null;
    if (S.view === "settings" && (S.ui.tab === "audio" || S.ui.tab === "screen" || S.ui.tab === "vocab")) renderSettingsPage();
  }

  function refreshDevicePanels() {
    if (S.view === "settings" && S.ui.tab === "audio") renderSettingsPage();
    if (S.view === "wizard" && S.ui.wz === 3) renderWizard();
  }

  // ---------------------------------------------------------------- 設定

  const TABS = [["history", "nav_history", "clock"], ["learn", "nav_learn", "book"], ["overlay", "nav_overlay", "chat"], ["audio", "nav_audio", "listen"], ["quality", "nav_quality", "quality"], ["vocab", "nav_vocab", "vocab"], ["screen", "nav_screen", "screen"], ["general", "nav_general", "globe"], ["filesubs", "nav_filesubs", "film"], ["storage", "nav_storage", "disk"], ["health", "nav_health", "shield"], ["help", "nav_help", "help"], ["about", "nav_about", "info"]];

  // 固定在左邊的導覽：對話和每一頁設定都在同一層，視窗不用為了設定變大變小
  function renderRail() {
    const item = (to, key, icon) => {
      const here = to === "main" ? S.view === "main" : (S.view === "settings" && S.ui.tab === to);
      const fresh = (S.tips || []).includes(to) ? `<em class="new-tag">${esc(t("nw_tag"))}</em>` : "";      // 有新功能、還沒點進去看過（2.20.0）
      return `<button class="rail-item" data-act="nav" data-to="${to}" ${here ? 'aria-current="page"' : ""} title="${esc(t(key))}">${ICON[icon]}<span>${esc(t(key))}</span>${fresh}</button>`;
    };
    $("rail").innerHTML = `
      <div class="rail-brand">${MARK}<div class="wordmark">${WORDMARK}</div></div>
      ${item("main", "nav_chat", "bubble")}
      ${item("history", "nav_history", "clock")}
      ${item("learn", "nav_learn", "book")}
      <div class="rail-title">${esc(t("settings"))}</div>
      ${TABS.filter(([id]) => id !== "about" && id !== "help" && id !== "history" && id !== "learn").map(([id, key, icon]) => item(id, key, icon)).join("")}
      <div class="grow"></div>
      ${item("help", "nav_help", "help")}
      ${item("about", "nav_about", "info")}`;
  }

  // 名字建議：對方一直提到的遊戲 ID，問一次要不要固定不翻
  function renderNameRow() {
    const row = $("name-row");
    if (!row) return;
    const name = S.ui.nameAsk;
    row.hidden = !name;
    row.innerHTML = name ? noticeHTML({ level: "info", text: t("name_ask", { name }), detail: t("name_ask_desc"),
      buttons: `<button class="primary" data-act="name-keep" data-value="${esc(name)}">${esc(t("name_keep"))}</button>
        <button class="ghost" data-act="name-no" data-value="${esc(name)}">${esc(t("name_no"))}</button>
        <button class="ghost" data-act="name-later">${esc(t("name_later"))}</button>` }, ICON.vocab) : "";
  }

  // 縮寫提醒（2.15.0）：對方一直用、又不在詞彙表裡的縮寫，問要不要補意思（補了就加進詞彙表）
  function renderAbbrRow() {
    const row = $("abbr-row");
    if (!row) return;
    const word = S.ui.abbrAsk;
    row.hidden = !word;
    row.innerHTML = word ? noticeHTML({ level: "info", text: t("abbr_ask", { w: word }), detail: t("abbr_ask_desc"),
      buttons: `<input type="text" id="abbr-meaning" class="hist-q" maxlength="80" placeholder="${esc(t("abbr_placeholder"))}" aria-label="${esc(t("abbr_placeholder"))}">
        <button class="primary" data-act="abbr-save" data-value="${esc(word)}">${esc(t("abbr_save"))}</button>
        <button class="ghost" data-act="abbr-no" data-value="${esc(word)}">${esc(t("abbr_no"))}</button>
        <button class="ghost" data-act="abbr-later">${esc(t("name_later"))}</button>` }, ICON.vocab) : "";
  }

  // 隱私暫停：右上角的按鈕，開著的時候來源下面一直顯示一行說明
  function renderPrivate() {
    const btn = $("btn-private"), row = $("priv-row");
    if (btn) { btn.setAttribute("aria-pressed", S.private ? "true" : "false"); btn.title = t(S.private ? "priv_off_btn" : "priv_on_btn"); btn.setAttribute("aria-label", btn.title); }
    if (!row) return;
    row.hidden = !S.private;
    row.innerHTML = S.private ? noticeHTML({ level: "info", text: t("priv_now"), detail: t("priv_now_desc"),
      buttons: `<button class="primary" data-act="private">${esc(t("priv_off_btn"))}</button>` }, ICON.lock) : "";
  }

  function switchRow(key, label, desc) {
    return `<div class="setting-row"><div><div>${esc(label)}</div>${desc ? `<div class="desc">${esc(desc)}</div>` : ""}</div>
      <button class="switch" role="switch" data-act="toggle" data-key="${key}" aria-checked="${S.cfg[key] ? "true" : "false"}" aria-label="${esc(label)}"><span></span></button></div>`;
  }

  function gb(mb) { return (Math.round((mb || 0) / 102.4) / 10).toFixed(1).replace(/\.0$/, ""); }

  function qualityPage() {
    const tier = S.gpu.tier || "cpu";
    const high = S.mode.quality === "high";
    const gpuLine = S.gpu.name
      ? (tier === "high" ? t("gpu_found", { name: S.gpu.name, gb: gb(S.gpu.vram_mb) }) : t("gpu_small", { name: S.gpu.name, gb: gb(S.gpu.vram_mb) }))
      : t("gpu_none");
    // 語氣的說明照「會翻成哪個語言」寫：韓文、日文有明確的說法（半語／タメ口、해요體／です・ます）
    const toneOf = ["ko", "ja"].find((l) => S.cfg.their_lang === l) || ["ko", "ja"].find((l) => S.cfg.my_lang === l) || "";
    const tk = (key) => t(toneOf ? `${key}_${toneOf}` : key);
    return `
      <section>
        <div><h2>${esc(t("engine_title"))}</h2><div class="sub">${esc(t("engine_hint"))}</div></div>
        <div class="quality">
          <button class="qcard" data-act="quality" data-q="standard" aria-pressed="${!high}">
            <span class="head"><span class="name">${esc(t("q_standard"))}</span>${!high ? `<span class="tag plain">${esc(t("in_use"))}</span>` : ""}</span>
            <span class="desc">${esc(t("q_standard_desc"))}</span>
          </button>
          <button class="qcard" data-act="quality" data-q="auto" aria-pressed="${high}" ${tier === "high" ? "" : "disabled"}>
            <span class="head"><span class="name">${esc(t("q_high"))}</span><span class="tag">${esc(high ? t("in_use") : t("uses_gpu"))}</span></span>
            <span class="desc">${esc(t("q_high_desc"))}</span>
          </button>
        </div>
        <div class="note ${S.fallback ? "warn" : ""}">${ICON.info}<span>${esc(S.fallback ? t("gpu_fallback") : gpuLine)}</span></div>
        ${choiceRow("engine_rest", t("engine_rest"), ["0", "10", "30", "60"].map((m) => [m, t("engine_rest_" + m)]))}
        <div class="dnote">${esc(t("engine_rest_desc"))}</div>
      </section>
      <section>
        <h2>${esc(tk("tone_title"))}</h2>
        <div class="pills">
          <button class="pill tall" data-act="tone" data-tone="casual" aria-pressed="${S.cfg.tone === "casual"}">${esc(tk("tone_casual"))}</button>
          <button class="pill tall" data-act="tone" data-tone="polite" aria-pressed="${S.cfg.tone === "polite"}">${esc(tk("tone_polite"))}</button>
        </div>
        <div class="setting-row choice"><div>${esc(t("tone_keep_title"))}</div><div class="pills">
          <button class="pill" data-act="tone-keep" data-value="" aria-pressed="${!S.cfg.tone_keep}">${esc(t("tone_keep_off"))}</button>
          <button class="pill" data-act="tone-keep" data-value="1" aria-pressed="${!!S.cfg.tone_keep}">${esc(t("tone_keep_on"))}</button></div></div>
        <div class="dnote">${esc(t(S.cfg.tone_keep ? "tone_keep_on_desc" : "tone_keep_off_desc"))}</div>
      </section>
      <section>${switchRow("use_context", t("use_context"), t("use_context_desc"))}
        ${switchRow("back_translate", t("back_translate"), t("back_translate_desc"))}</section>
      <section id="unsure-section" data-adv><div><h2>${esc(t("uv_title"))}</h2><div class="sub">${esc(t("uv_hint"))}</div></div>
        ${switchRow("unsure_recheck", t("ur_title"), t("ur_desc"))}
        ${choiceRow("unsure_view", t("uv_choice"), [["mark", t("uv_mark")], ["dim", t("uv_dim")], ["hide", t("uv_hide")]])}
        ${switchRow("slang_notes", t("sn_title"), t("sn_desc"))}</section>` + qualityCheckHTML() + correctionsHTML();
  }

  // 每週錯誤報告（2.15.0）：最近 7 天最常改正的十個，知道哪裡最值得教
  function correctionsHTML() {
    const r = S.corrections || {}, top = r.top || [];
    const kinds = r.kinds || {};
    const counts = ["heard", "seen", "sentence", "word"].filter((k) => kinds[k]).map((k) => t("wr_kind_" + k) + " " + kinds[k]).join(" · ");
    return `<section id="wr-section" data-adv><div><h2>${esc(t("wr_title"))}</h2><div class="sub">${esc(t("wr_hint"))}</div></div>
      ${top.length ? `${counts ? `<div class="dnote">${esc(counts)}</div>` : ""}<div class="qc-list">${top.map((i) => `<div class="qc-row"><span class="tag plain">${esc(t("wr_kind_" + i.kind))}</span>
        <span>${esc(i.wrong)} → ${esc(i.right)}</span><span class="dim small">${esc(t("wr_times", { n: i.n }))}</span></div>`).join("")}</div>
        <div class="btn-row"><button class="ghost" data-act="wr-clear">${esc(t("wr_clear"))}</button></div>`
        : `<div class="none">${esc(t("wr_empty"))}</div>`}</section>`;
  }

  // 詞彙與記憶（2.12.0 從「翻譯品質」拆出來）：遊戲和聊天用語、我的詞彙表、教過的句子、翻過的句子、備份和分享。
  // 「翻譯品質」只留引擎、語氣、前後文；要找詞彙表不用再捲過整個引擎設定。
  // 玩家備註（2.16.0）：對方的句子提到這個 ID，譯文下面標出我寫的備註
  function playersHTML() {
    const notes = S.cfg.player_notes || {}, ids = Object.keys(notes);
    const rows = ids.length
      ? ids.map((pid) => `<div class="grow-row"><span>${esc(pid)}</span><span>${esc(notes[pid])}</span>
          <button data-act="player-remove" data-id="${esc(pid)}" aria-label="${esc(t("remove", { word: pid }))}">${ICON.x}</button></div>`).join("")
      : `<div class="none">${esc(t("pn_empty"))}</div>`;
    return `<section id="players-section" data-adv><div><h2>${esc(t("pn_title"))}</h2><div class="sub">${esc(t("pn_hint"))}</div></div>
        <div class="phrase-add"><input type="text" id="pn-id" maxlength="30" placeholder="${esc(t("pn_id"))}" aria-label="${esc(t("pn_id"))}">
          <input type="text" id="pn-note" maxlength="60" placeholder="${esc(t("pn_note"))}" aria-label="${esc(t("pn_note"))}">
          <button class="ghost" data-act="player-add">${esc(t("pn_add"))}</button></div>
        <div class="gloss">${rows}</div></section>`;
  }
  function vocabPage() {
    const game = S.game || {};
    const gameNames = {};
    (game.own || []).forEach((g) => { gameNames[g.exe] = g.name; });
    if (game.exe) gameNames[game.exe] = game.name;
    const useGames = S.cfg.game_terms && S.cfg.game_auto;      // 遊戲專用詞只有開著自動切換時才有用
    const rows = S.glossary.length
      ? S.glossary.map((g) => `<div class="grow-row"><span>${esc(g.src)}</span><span>${esc(g.dst)}${g.game ? ` <span class="tag plain game-tag">${esc(gameNames[g.game] || g.game)}</span>` : ""}</span>
          <button data-act="gloss-remove" data-src="${esc(g.src)}" data-game="${esc(g.game || "")}" aria-label="${esc(t("remove", { word: g.src }))}">${ICON.x}</button></div>`).join("")
      : `<div class="none">${esc(t("gloss_empty"))}</div>`;
    // 「用在」的選項：所有遊戲、現在認出來的遊戲、已經有專用詞的遊戲、現在開著的程式（不在清單上的遊戲也能自己挑）
    const gameOpts = [["", t("gloss_game_all")]];
    const seenOpt = new Set([""]);
    const addOpt = (exe, name) => { const k = (exe || "").toLowerCase(); if (!seenOpt.has(k)) { seenOpt.add(k); gameOpts.push([k, name]); } };
    if (game.exe) addOpt(game.exe, game.name);
    (game.own || []).forEach((g) => addOpt(g.exe, g.name));
    ((S.ui.apps && S.ui.apps.apps) || []).filter((a) => a.running).forEach((a) => addOpt(a.exe, a.name));
    const pick = S.ui.glossGame !== undefined && seenOpt.has(S.ui.glossGame) ? S.ui.glossGame : (game.exe || "");
    const taught = S.lessons.length
      ? S.lessons.slice().reverse().map((l) => `<div class="grow-row"><span>${esc(l.src)}</span><span>${esc(l.dst)}</span>
          ${(l.old || []).length ? `<button class="ghost small lv-undo" data-act="lesson-undo" data-src="${esc(l.src)}" data-target="${esc(l.target)}" title="${esc(t("lv_undo_desc", { text: l.old[l.old.length - 1] }))}">${esc(t("lv_undo", { n: l.old.length }))}</button>` : ""}
          <button data-act="lesson-remove" data-src="${esc(l.src)}" data-target="${esc(l.target)}" aria-label="${esc(t("remove", { word: l.src }))}">${ICON.x}</button></div>`).join("")
      : `<div class="none">${esc(t("lessons_empty"))}</div>`;
    return keepWordsHTML() + playersHTML() + `
      <section>${switchRow("game_terms", t("terms_title"), t("terms_desc"))}
        ${S.cfg.game_terms ? `<div class="packs">${["lol", "chat"].map((p) => `<button class="pack" id="pack-${p}" data-act="pack" data-pack="${p}" aria-pressed="${(S.cfg.term_packs || []).indexOf(p) >= 0}">
          <span class="name">${ICON.check}${esc(t("pack_" + p))}</span><span class="desc">${esc(t("pack_" + p + "_desc"))}</span></button>`).join("")}</div>
          ${switchRow("game_auto", t("game_auto"), t("game_auto_desc"))}
          ${S.cfg.game_auto ? `<div class="note" id="game-now">${ICON.info}<span>${esc(game.exe ? t("game_now", { game: game.name }) : t("game_none"))}</span></div>` : ""}` : ""}</section>
      <section>
        <div><h2>${esc(t("gloss_title"))}</h2><div class="sub">${esc(t("gloss_hint"))}</div></div>
        <form class="gloss-form" id="gloss-form">
          <input name="src" aria-label="${esc(t("gloss_src"))}" placeholder="${esc(t("gloss_src"))}" maxlength="80">
          <input name="dst" aria-label="${esc(t("gloss_dst"))}" placeholder="${esc(t("gloss_dst"))}" maxlength="80">
          <button class="primary" type="submit">${esc(t("gloss_add"))}</button>
        </form>
        ${useGames ? `<div class="setting-row choice gloss-game"><div><div>${esc(t("gloss_game"))}</div><div class="desc">${esc(t("gloss_game_desc"))}</div></div>
          <select id="gloss-game" aria-label="${esc(t("gloss_game"))}">${gameOpts.map(([v, n]) => `<option value="${esc(v)}" ${v === pick ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>` : ""}
        <div class="gloss"><div class="grow-head"><span>${esc(t("gloss_src"))}</span><span>${esc(t("gloss_dst"))}</span><span></span></div>${rows}</div>
      </section>
      <section data-adv>
        <div><h2>${esc(t("lessons_title"))}</h2><div class="sub">${esc(t("lessons_hint"))}</div></div>
        <div class="gloss"><div class="grow-head"><span>${esc(t("lessons_src"))}</span><span>${esc(t("lessons_dst"))}</span><span></span></div>${taught}</div>
      </section>
      ${memorySection()}
      <section data-adv>
        <div><h2>${esc(t("lib_title"))}</h2><div class="sub">${esc(t("lib_hint"))}</div></div>
        <div class="btn-row">
          <button class="ghost" data-act="lib-export">${esc(t("lib_export"))}</button>
          <button class="ghost" data-act="lib-import">${esc(t("lib_import"))}</button>
          <input type="file" id="lib-file" accept=".json,application/json" hidden>
        </div>
      </section>`;
  }

  // 翻過的句子：同一句不用重翻；匯出分享檔給朋友、匯入朋友的（一包一包，可以整包刪）
  function memorySection() {
    const m = S.memory || { mine: 0, fixed: 0, packs: [] };
    const range = S.ui.memRange || "2h";
    const packs = (m.packs || []).length
      ? m.packs.map((p) => `<div class="grow-row"><span>${esc(p.name)}</span><span>${esc(t("mem_pack_count", { n: p.count }))}</span>
          <button data-act="mem-pack-remove" data-pack="${esc(p.id)}" aria-label="${esc(t("remove", { word: p.name }))}">${ICON.x}</button></div>`).join("")
      : `<div class="none">${esc(t("mem_packs_empty"))}</div>`;
    const forget = S.ui.memAsk
      ? `<div class="note warn" id="mem-confirm">${ICON.info}<span>${esc(t("mem_forget_ask", { n: m.mine - m.fixed }))}</span>
          <button class="danger" data-act="mem-forget-yes">${esc(t("mem_forget_yes"))}</button><button class="ghost" data-act="mem-forget-no">${esc(t("cancel"))}</button></div>`
      : "";
    return `<section id="mem-section" data-adv>
        <div><h2>${esc(t("mem_title"))}</h2><div class="sub">${esc(t("mem_hint"))}</div></div>
        ${switchRow("remember_translations", t("mem_remember"), t("mem_count", { n: m.mine, fixed: m.fixed }))}
        ${switchRow("use_shared", t("mem_shared"), t("mem_shared_desc"))}
        <div class="setting-row choice"><div>${esc(t("mem_range"))}</div><div class="pills">${[["2h", "mem_r2h"], ["today", "mem_rtoday"], ["all", "mem_rall"]].map(([v, k]) =>
          `<button class="pill" data-act="mem-range" data-value="${v}" aria-pressed="${range === v}">${esc(t(k))}</button>`).join("")}</div></div>
        <div class="setting-row choice"><div><div>${esc(t("mem_with_mine"))}</div><div class="desc">${esc(t("mem_with_mine_desc"))}</div></div>
          <button class="switch" role="switch" data-act="mem-with-mine" aria-checked="${S.ui.memWithMine ? "true" : "false"}" aria-label="${esc(t("mem_with_mine"))}"><span></span></button></div>
        <div class="btn-row">
          <button class="ghost" data-act="mem-export" ${m.mine ? "" : "disabled"}>${esc(t("mem_export"))}</button>
          <button class="ghost" data-act="mem-import">${esc(t("mem_import"))}</button>
          <button class="ghost" data-act="sub-import">${esc(t("sub_import"))}</button>
          <button class="ghost" data-act="mem-forget" ${m.mine - m.fixed > 0 ? "" : "disabled"}>${esc(t("mem_forget"))}</button>
          <input type="file" id="mem-file" accept=".json,application/json" hidden>
          <input type="file" id="sub-file" accept=".srt,.vtt,text/vtt" multiple hidden>
        </div>${forget}${subtitlePreview()}
        <div class="gloss"><div class="grow-head"><span>${esc(t("mem_packs"))}</span><span></span><span></span></div>${packs}</div>
        ${worksBlock(m)}
      </section>`;
  }

  // 匯入字幕檔：先看配出來的樣子（哪種語言翻成哪種、前 5 句），選記在哪一部，再匯入
  function subtitlePreview() {
    const p = S.ui.subPreview;
    if (!p) return "";
    const now = p.now;
    const pick = S.ui.subWork != null ? S.ui.subWork : (now ? now.key : "");
    const sample = p.sample.map(([a, b]) => `<div class="sub-pair"><div>${esc(a)}</div><div class="dim">${esc(b)}</div></div>`).join("");
    return `<div class="sub-preview" id="sub-preview">
        <div><b>${esc(t("sub_found", { count: p.count, from: langName(p.lang), to: langName(p.target) }))}</b></div>
        <div class="sub-sample">${sample}</div>
        <div class="btn-row"><button class="ghost" data-act="sub-swap">${esc(t("sub_swap"))}</button></div>
        <div class="setting-row choice"><div>${esc(t("sub_where"))}</div><div class="pills">
          ${now ? `<button class="pill" data-act="sub-work" data-work="${esc(now.key)}" aria-pressed="${pick === now.key}">${esc(t("sub_now", { title: now.title }))}</button>` : ""}
          <button class="pill" data-act="sub-work" data-work="" aria-pressed="${pick === ""}">${esc(t("sub_new"))}</button></div></div>
        ${pick === "" ? `<input id="sub-title" maxlength="120" value="${esc(S.ui.subName || "")}" aria-label="${esc(t("sub_title"))}" placeholder="${esc(t("sub_title"))}">` : ""}
        <div class="note">${ICON.info}<span>${esc(t("sub_rights"))}</span></div>
        <div class="btn-row"><button class="primary" data-act="sub-yes">${esc(t("sub_yes"))}</button><button class="ghost" data-act="sub-no">${esc(t("cancel"))}</button></div>
      </div>`;
  }

  async function subtitleLoad(swap) {
    const r = await post("/api/memory", { action: "subtitles_preview", files: S.ui.subFiles, swap });
    if (!r || !r.ok) {
      S.ui.subPreview = null;
      toast(t("n_" + ((r && r.error) || "sub_unreadable")), 9000, "warn");
    } else {
      S.ui.subPreview = r;
      S.ui.subSwap = swap;
    }
    renderSettingsPage();
    const b = document.querySelector(S.ui.subPreview ? '[data-act="sub-swap"]' : '[data-act="sub-import"]'); if (b) b.focus();
  }

  // 記過的作品（哪一部影片、哪一個網頁）：收合起來，打開才看得到；每一部可以單獨匯出、不用別人的、忘掉
  function worksBlock(m) {
    const list = m.works || [];
    const rows = list.length ? list.map((w) => {
      const naming = S.ui.workExport === w.key
        ? `<div class="work-export"><input id="work-title" maxlength="120" value="${esc(w.title)}" aria-label="${esc(t("works_name"))}">
            <button class="primary" data-act="work-export-yes" data-work="${esc(w.key)}">${esc(t("works_export_yes"))}</button>
            <button class="ghost" data-act="work-export-no">${esc(t("cancel"))}</button>
            <div class="desc">${esc(t("works_export_desc", { n: w.mine }))}</div></div>` : "";
      return `<div class="work-row"><div class="work-name"><div>${esc(w.title)}</div>
          <div class="desc">${esc(t("works_count", { mine: w.mine, shared: w.shared }))}</div></div>
          <div class="work-acts">
            <button class="ghost" data-act="work-export" data-work="${esc(w.key)}" ${w.mine ? "" : "disabled"}>${esc(t("works_export"))}</button>
            <button class="pill" data-act="work-own" data-work="${esc(w.key)}" aria-pressed="${w.own_only}" title="${esc(t("works_own_desc"))}">${esc(t("works_own"))}</button>
            <button data-act="work-forget" data-work="${esc(w.key)}" aria-label="${esc(t("remove", { word: w.title }))}">${ICON.x}</button>
          </div>${naming}</div>`;
    }).join("") : `<div class="none">${esc(t("works_empty"))}</div>`;
    return `${switchRow("remember_works", t("works_remember"), t("works_remember_desc"))}
      ${switchRow("use_shown_translation", t("shown_title"), t("shown_desc"))}
      <div class="works"><button class="works-toggle" data-act="works-open" aria-expanded="${S.ui.worksOpen ? "true" : "false"}"><span aria-hidden="true">${S.ui.worksOpen ? "▾" : "▸"}</span><span>${esc(t("works_title", { n: list.length }))}</span></button>
        ${S.ui.worksOpen ? `<div class="works-list">${rows}</div>` : ""}</div>`;
  }

  // ---------------------------------------------------------------- 螢幕上的聊天區（可以好幾個）

  function regions() { return (S.cfg && S.cfg.regions) || []; }

  function regionStats(id) {
    const n = (S.screenStats || {})[id];
    if (!n || !n.lines) return t("rstat_none");
    return t("rstat", { lines: n.lines, sent: n.sent, skipped: n.lines - n.sent, repeat: n.repeat + n.old, other: n.other });
  }

  function ocrResultHTML() {
    const o = S.ui.ocr;
    if (o === "reading") return `<div class="note">${ICON.info}<span>${esc(t("ocr_reading"))}</span></div>`;
    if (o && !o.ok) return `<div class="note warn">${ICON.info}<span>${esc(o.error === "app_closed" ? t("n_region_app_closed", { app: o.app }) : t("ocr_failed", { error: why(o.error) }))}${o.error === "app_closed" ? "" : rawFold("ocr", o.error)}</span></div>`;
    if (o && !o.lines.length) return `<div class="note">${ICON.info}<span>${esc(t("ocr_nothing"))}</span></div>`;
    if (o) return `<div class="ocr-lines">${o.lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
    return "";
  }

  function regionCard(r, i) {
    const open = ((S.ui.apps && S.ui.apps.apps) || []).filter((a) => a.running);
    const options = [["", t("region_fixed")]].concat(open.map((a) => [a.exe, a.name]));
    // 選過的程式現在沒開：還是要列出來，不然下拉選單會顯示成別的
    if (r.app && !options.some((o) => o[0].toLowerCase() === r.app.toLowerCase())) options.push([r.app, `${appName(r.app)}（${t("apps_closed")}）`]);
    const label = r.name || t("region_n", { n: i + 1 });
    return `<div class="region-card" id="region-${esc(r.id)}" data-on="${r.on ? "true" : "false"}">
        <div class="rhead">
          <input class="rname" type="text" data-change="region-name" data-id="${esc(r.id)}" value="${esc(r.name || "")}" placeholder="${esc(t("region_n", { n: i + 1 }))}" maxlength="30" aria-label="${esc(t("region_name"))}">
          <button class="switch" role="switch" data-act="region-on" data-id="${esc(r.id)}" aria-checked="${r.on ? "true" : "false"}" aria-label="${esc(t("region_on"))}：${esc(label)}"><span></span></button>
        </div>
        <div class="dnote">${esc(t("region_size", { w: r.width, h: r.height, x: r.left, y: r.top }))}</div>
        <div class="rfollow"><label for="rapp-${esc(r.id)}">${esc(t("region_follow"))}</label>
          <select id="rapp-${esc(r.id)}" data-change="region-app" data-id="${esc(r.id)}">${options.map((o) => `<option value="${esc(o[0])}" ${o[0].toLowerCase() === (r.app || "").toLowerCase() ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select></div>
        <div class="rstory"><span>${esc(t("story_title"))}<span class="dnote">${esc(t("story_desc"))}</span></span>
          <button class="switch" role="switch" data-act="region-story" data-id="${esc(r.id)}" aria-checked="${r.story ? "true" : "false"}" aria-label="${esc(t("story_title"))}：${esc(label)}"><span></span></button></div>
        <div class="rstory"><span>${esc(t("comic_title"))}<span class="dnote">${esc(t("comic_desc"))}</span></span>
          <button class="switch" role="switch" data-act="region-comic" data-id="${esc(r.id)}" aria-checked="${r.comic ? "true" : "false"}" aria-label="${esc(t("comic_title"))}：${esc(label)}"><span></span></button></div>
        <div class="dnote" id="rstat-${esc(r.id)}">${esc(regionStats(r.id))}</div>
        <div class="btn-row">
          <button class="ghost small" data-act="region" data-id="${esc(r.id)}" data-keep="1">${esc(t("region_change"))}</button>
          <button class="ghost small" data-act="ocr-test" data-id="${esc(r.id)}">${esc(t("ocr_test"))}</button>
          <button class="ghost small" data-act="region-remove" data-id="${esc(r.id)}">${esc(t("region_remove"))}</button>
        </div>
        ${S.ui.ocrId === r.id ? ocrResultHTML() : ""}
      </div>`;
  }

  // 影片、音訊檔做雙語字幕：選檔、選語言、看進度、看結果
  const FS_LANGS = ["ko", "zh", "en", "ja", "vi", "th", "id", "es", "pt", "ru", "de", "fr"];
  function fsForm() { return (S.ui.fs = S.ui.fs || { path: "", lang: "", target: "", mode: "both" }); }
  const fsError = (code, detail) => t("fs_err_" + String(code || "failed").replace(/^fs_/, ""), { detail: why(detail), hours: (S.filesubs && S.filesubs.max_hours) || 3 });      // 原文不放進句子裡：句子只說一句白話的原因，原文收進「詳細」
  function fsLiveHTML() {
    const v = S.filesubs || {}, job = v.job, res = v.result;
    if (v.busy && job) {
      const pct = job.total ? Math.round(job.done * 100 / job.total) : 0;
      const stage = job.stage === "working" ? t("fs_stage_working", { done: job.done, total: job.total }) : t("fs_stage_" + job.stage);
      return `<div class="fs-live"><div class="fs-name">${esc(job.name || "")}</div><div class="bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>
        <div class="dim small">${esc(stage)}${job.eta != null ? " · " + esc(t("fs_eta", { min: Math.max(1, Math.round(job.eta / 60)) })) : ""}</div>
        ${job.last ? `<div class="dim small fs-last">${esc(t("fs_last", { text: job.last }))}</div>` : ""}
        <div class="btn-row"><button class="ghost" data-act="fs-cancel">${esc(t("fs_cancel"))}</button></div></div>`;
    }
    if (!res) return "";
    if (!res.ok) return `<div class="note warn">${ICON.info}<span>${esc(fsError(res.error, res.detail))}${rawFold("fs", res.detail)}</span></div>`;
    return `<div class="note">${ICON.check}<span>${esc(t(res.partial ? "fs_partial" : "fs_done", { n: res.cues }))}${res.unsure ? " " + esc(t("fs_unsure", { n: res.unsure })) : ""}
        <span class="fs-path dim small">${esc(res.path)}</span></span></div>
      <div class="btn-row"><button class="ghost" data-act="fs-open">${esc(t("fs_show"))}</button></div>`;
  }
  function filesubsPage() {
    const f = fsForm(), v = S.filesubs || {}, busy = !!v.busy;
    const opt = (value, name, current) => `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(name)}</option>`;
    const langs = [["", t("fs_lang_default", { lang: langName(S.cfg.their_lang) })], ["auto", t("auto_detect")], ...FS_LANGS.map((c) => [c, c === "zh" ? t("short_zh") : langName(c)])];
    const target = f.target || S.cfg.my_lang;
    return `<section id="filesubs-section">
        <div><h2>${esc(t("fs_title"))}</h2><div class="sub">${esc(t("fs_hint"))}</div></div>
        <div class="phrase-add"><input type="text" id="fs-path" data-fs="path" value="${esc(f.path)}" placeholder="${esc(t("fs_path_placeholder"))}" aria-label="${esc(t("fs_path_placeholder"))}" ${busy ? "disabled" : ""}>
          ${v.can_pick ? `<button class="ghost" data-act="fs-pick" ${busy ? "disabled" : ""}>${esc(t("fs_choose"))}</button>` : ""}</div>
        <div class="pair-select">
          <div class="field"><label for="fs-lang">${esc(t("fs_lang"))}</label><select id="fs-lang" data-fs="lang" ${busy ? "disabled" : ""}>${langs.map(([c, n]) => opt(c, n, f.lang)).join("")}</select></div>
          <div class="field"><label for="fs-target">${esc(t("fs_target"))}</label><select id="fs-target" data-fs="target" ${busy ? "disabled" : ""}>${PAIR_LANGS.map((c) => opt(c, langName(c), target)).join("")}</select></div>
        </div>
        <div class="setting-row choice"><div>${esc(t("fs_mode"))}</div><div class="pills">${["both", "tr", "src"].map((m) =>
          `<button class="pill" data-act="fs-mode" data-value="${m}" aria-pressed="${f.mode === m}" ${busy ? "disabled" : ""}>${esc(t("fs_mode_" + m))}</button>`).join("")}</div></div>
        <div class="btn-row"><button class="primary big" data-act="fs-start" ${busy ? "disabled" : ""}>${ICON.film}${esc(t("fs_start"))}</button></div>
        <div id="fs-live">${fsLiveHTML()}</div>
        <div class="dnote">${esc(t("fs_note", { hours: v.max_hours || 3 }))}</div>
      </section>`;
  }
  async function fsRun(body) {
    const r = await post("/api/filesubs", body);
    if (r && r.ok === false && r.error) toast(fsError(r.error, r.detail), 7000, "warn", r.detail);
    return r;
  }

  function screenPage() {
    const list = regions();
    const full = list.length >= 6;
    return `
      <section id="regions-section">
        <div><h2>${esc(t("screen_title"))}</h2><div class="sub">${esc(t("screen_hint"))}</div></div>
        ${list.length ? `<div class="sub">${esc(t("regions_hint"))}</div>${list.map(regionCard).join("")}
          <div class="btn-row"><button class="ghost" data-act="region-add" ${full ? "disabled" : ""}>${ICON.frame}${esc(t("region_add"))}</button>
            <span class="dim small">${esc(t("regions_max", { max: 6 }))}</span></div>
          <div class="sub">${esc(t("ocr_test_hint"))}</div>
          <div class="note">${ICON.info}<span>${esc(t("region_follow_hint"))}</span></div>`
        : `<div class="note">${ICON.info}<span>${esc(t("region_none"))}</span></div>
          <div class="btn-row"><button class="primary big" data-act="region">${ICON.frame}${esc(t("region_pick"))}</button></div>`}
      </section>
      <section id="inplace-section">${switchRow("inplace", t("inplace_title"), t("inplace_desc"))}
        <div class="dnote">${esc(t("inplace_note"))}</div></section>
      <section>${switchRow("also_english", t("also_english"))}</section>
      <section id="game-start-section">${switchRow("game_start", t("gs_title"), t("gs_desc"))}</section>
      <section id="ocr-fix-section">${switchRow("ocr_fix", t("ocrfix_title"), t("ocrfix_desc"))}</section>` + imageHTML() + gameToolsHTML() + profileHTML() + albumHTML();
  }

  // 2.17.0：圖片翻譯（拖進來、選檔案）
  function imageHTML() {
    return `<section id="image-section" data-adv><div><h2>${esc(t("img_title"))}</h2><div class="sub">${esc(t("img_hint"))}</div></div>
        <div class="btn-row"><label class="ghost file-btn">${esc(t("img_choose"))}<input type="file" id="img-file" accept="image/*" hidden></label></div>
        <div class="dnote">${esc(t("img_note"))}</div></section>`;
  }
  // 圖片送去翻之前先縮小（最寬 2400、JPEG），伺服器一次只收 8 MB
  function imageToData(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 2400 / img.naturalWidth);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.92));
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve(""); };
      img.src = url;
    });
  }
  function imageResult(r) {
    if (r && r.ok) toast(t("img_sent", { n: r.n }), 5000);
    else toast(t("img_err_" + ((r && ["not_ready", "bad_image", "no_text"].indexOf(r.error) >= 0) ? r.error : "bad_image")), 8000, "warn");
  }
  async function sendImageFile(file) {
    if (!file || !/^image\//.test(file.type || "")) { toast(t("img_err_bad_image"), 6000, "warn"); return; }
    const data = await imageToData(file);
    if (!data) { toast(t("img_err_bad_image"), 6000, "warn"); return; }
    toast(t("img_reading"), 3000);
    imageResult(await post("/api/image", { data }));
  }

  // 2.16.0：自動找聊天框、常見遊戲範本、頻道分色、打架時讀慢一點、全螢幕提醒
  function gameToolsHTML() {
    const names = (S.templates || []).length;
    return `<section id="game-tools-section" data-adv><div><h2>${esc(t("gt_title"))}</h2><div class="sub">${esc(t("gt_hint"))}</div></div>
        <div class="btn-row"><button class="ghost" data-act="find-chat">${ICON.frame}${esc(t("gt_find"))}</button>
          <button class="ghost" data-act="template-apply" ${names ? "" : "disabled"}>${esc(t("gt_template"))}</button></div>
        <div class="dnote">${esc(t("gt_template_note", { n: names }))}</div>
        ${switchRow("channel_colors", t("cc_title"), t("cc_desc"))}
        ${switchRow("combat_slow", t("cs_title"), t("cs_desc"))}
        ${switchRow("fullscreen_warn", t("fw_title"), t("fw_desc"))}</section>`;
  }
  // 遊戲專屬版面：每個遊戲記住自己的浮動字幕版面、對方的語言、開著的讀取區域
  function profileHTML() {
    const game = S.game || {}, saved = S.cfg.game_profiles || {}, keys = Object.keys(saved).sort();
    const mine = game.exe && saved[game.exe];
    const rows = keys.length
      ? keys.map((exe) => `<div class="grow-row"><span>${esc(exe)}</span><span class="dim small">${esc(langName(saved[exe].their_lang || ""))}</span>
          <button data-act="profile-remove" data-exe="${esc(exe)}" aria-label="${esc(t("remove", { word: exe }))}">${ICON.x}</button></div>`).join("")
      : `<div class="none">${esc(t("gp_empty"))}</div>`;
    return `<section id="profile-section" data-adv><div><h2>${esc(t("gp_title"))}</h2><div class="sub">${esc(t("gp_hint"))}</div></div>
        ${switchRow("game_profile_auto", t("gp_auto"), t("gp_auto_desc"))}
        <div class="note">${ICON.info}<span>${esc(game.exe ? t("gp_now", { name: game.name || game.exe }) : t("gp_no_game"))}</span></div>
        <div class="btn-row"><button class="ghost" data-act="profile-save" ${game.exe ? "" : "disabled"}>${esc(t(mine ? "gp_update" : "gp_save"))}</button>
          ${mine ? `<button class="ghost" data-act="profile-apply" data-exe="${esc(game.exe)}">${esc(t("gp_apply"))}</button>` : ""}</div>
        <div class="gloss">${rows}</div></section>`;
  }
  // 框選翻譯相簿：截圖和翻好的句子一起留著
  function albumHTML() {
    const items = S.album || [];
    const list = items.length
      ? `<div class="album">${items.map((a) => `<figure class="album-item">
          <img src="/api/album_image?id=${encodeURIComponent(a.id)}&t=${encodeURIComponent(TOKEN)}" alt="${esc(t("ab_shot"))}" loading="lazy">
          <figcaption>${(a.items || []).slice(0, 4).map((p) => `<div><span class="dim">${esc(p.src)}</span><br>${esc(p.dst)}</div>`).join("")}
            <button class="icon-btn" data-act="album-remove" data-id="${esc(a.id)}" aria-label="${esc(t("ab_remove"))}" title="${esc(t("ab_remove"))}">${ICON.x}</button></figcaption></figure>`).join("")}</div>`
      : `<div class="none">${esc(t("ab_empty"))}</div>`;
    return `<section id="album-section" data-adv><div><h2>${esc(t("ab_title"))}</h2><div class="sub">${esc(t("ab_hint"))}</div></div>
        ${switchRow("snap_album", t("ab_keep"), t("ab_keep_desc"))}${list}</section>`;
  }

  // 區域的名字、開關、跟著哪個程式、刪除：都是把整份清單送回去存（位置和大小只有框選畫面能改）
  async function saveRegions(list, mark) {
    const r = await post("/api/config", { regions: list });
    if (!(r && r.ok && r.saved)) toast(t("n_save_failed", { error: why(r && r.error) }), 8000, "error", r && r.error);
    else if (r.changed.indexOf("regions") >= 0) flashSaved(mark);
    if (r && r.config) S.cfg = r.config;
    if (S.view === "settings") renderSettingsPage();      // 沒存成（例如要跟的程式沒開）也要畫回原本的樣子
    renderSources();
  }

  function rangeRow(key, label, min, max, step, text) {
    const v = Number(S.cfg[key]);
    return `<div class="range-row"><label for="rng-${key}">${esc(label)}</label>
      <input type="range" id="rng-${key}" data-change="${key}" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${v}">
      <output id="out-${key}">${esc(text(v))}</output></div>`;
  }

  const RANGE_TEXT = {
    overlay_font: (v) => String(v),
    overlay_seconds: (v) => (v > 0 ? t("ov_seconds_value", { n: v }) : t("ov_forever")),
    overlay_backdrop: (v) => (v > 0 ? v + "%" : t("ov_backdrop_none")),
    overlay_outline: (v) => (v > 0 ? String(v) : t("ov_outline_none")),
    overlay_opacity: (v) => v + "%",
    overlay_lines: (v) => (v > 0 ? t("ov_lines_value", { n: v }) : t("ov_lines_all")),
    voice_sensitivity: (v) => (v <= 1 ? t("sens_low") : v >= 5 ? t("sens_high") : v === 3 ? t("sens_mid") : String(v)),
    end_silence: (v) => t("pause_value", { s: Number(v).toFixed(1) })
  };

  const OV_COLORS = ["#FFFFFF", "#FFE98A", "#9FF5C9", "#9AD8FF", "#FFB3C7"];
  function choiceRow(key, label, options) {      // 一列選項，一次只能選一個
    return `<div class="setting-row choice"><div>${esc(label)}</div><div class="pills">${options.map(([value, text]) =>
      `<button class="pill" data-act="set" data-key="${key}" data-value="${value}" aria-pressed="${String(S.cfg[key]) === value}">${esc(text)}</button>`).join("")}</div></div>`;
  }
  function colorRow() {
    const now = String(S.cfg.overlay_color || "#FFFFFF").toUpperCase();
    return `<div class="setting-row choice"><div>${esc(t("ov_color"))}</div><div class="swatches small">
      ${OV_COLORS.map((c) => `<button class="swatch" data-act="set" data-key="overlay_color" data-value="${c}" style="--sw:${c}" aria-pressed="${now === c}" aria-label="${esc(t("ov_color"))} ${c}"></button>`).join("")}
      <label class="color-pick" title="${esc(t("ov_color_custom"))}"><input type="color" id="col-overlay_color" data-change="overlay_color" data-live="overlay_color" value="${esc(now)}" aria-label="${esc(t("ov_color_custom"))}"></label></div></div>`;
  }
  function nameColorsRow() {
    const colors = S.cfg.overlay_name_colors || {};
    return `<div class="setting-row choice"><div>${esc(t("ov_name_colors"))}</div><div class="name-colors">
      ${["heard", "screen", "me"].map((who) => `<label class="color-pick"><input type="color" id="col-name-${who}" data-change="overlay_name_colors" data-sub="${who}" data-live="overlay_name_colors" value="${esc(colors[who] || "#FFFFFF")}"><span>${esc(t("ov_name_" + who))}</span></label>`).join("")}</div></div>`;
  }

  // 顯示方式：浮在畫面上 / 底部字幕條 / 只在視窗裡（三種共用下面同一組外觀設定）
  function displayMode() { return !S.cfg.overlay ? "window" : (S.cfg.overlay_form === "bar" ? "bar" : "float"); }

  // 縮小的螢幕圖：每個螢幕一塊，留言是上面的方框。位置都用百分比，所以不用量畫面大小。
  function mapBounds() {
    const ms = S.ui.screens.monitors;
    const x0 = Math.min(...ms.map((m) => m.left)), y0 = Math.min(...ms.map((m) => m.top));
    const x1 = Math.max(...ms.map((m) => m.left + m.width)), y1 = Math.max(...ms.map((m) => m.top + m.height));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function mapStyle(r, b) {
    return `left:${((r[0] - b.x) * 100 / b.w).toFixed(3)}%;top:${((r[1] - b.y) * 100 / b.h).toFixed(3)}%;width:${(r[2] * 100 / b.w).toFixed(3)}%;height:${(r[3] * 100 / b.h).toFixed(3)}%`;
  }
  function mapWhere(r) { return t("map_where", { x: r[0], y: r[1], w: r[2], h: r[3] }); }
  function mapHTML() {
    const sc = S.ui.screens, mode = displayMode();
    if (!sc || !sc.monitors || mode === "window") return "";
    const b = mapBounds(), bar = mode === "bar";
    return `<section><div><h2>${esc(t("map_title"))}</h2><div class="sub">${esc(t(bar ? "map_hint_bar" : "map_hint_float"))}</div></div>
        <div class="screen-map" id="screen-map" style="aspect-ratio:${b.w} / ${b.h}">
          ${sc.monitors.map((m, i) => `<button class="mon" data-act="map-monitor" data-code="${i}" style="${mapStyle([m.left, m.top, m.width, m.height], b)}" aria-pressed="${sc.monitor === i}"
            aria-label="${esc(t("map_screen_pick", { n: i + 1, w: m.width, h: m.height }))}" title="${esc(t("map_screen_pick", { n: i + 1, w: m.width, h: m.height }))}"><span>${esc(t("map_screen", { n: i + 1 }))}</span><small>${m.width}×${m.height}</small></button>`).join("")}
          <div class="map-box${bar ? " bar" : ""}" id="map-box" style="${mapStyle(sc.rect, b)}" ${bar ? "" : `tabindex="0" role="group" aria-label="${esc(t("map_box"))}"`}>${bar ? "" : '<i class="grip"></i>'}</div>
        </div>
        <div class="dim small" id="map-where">${esc(mapWhere(sc.rect))}</div>
        ${bar ? "" : `<div class="btn-row">
          <button class="ghost" data-act="overlay-edit">${ICON.frame}${esc(S.overlay.editing ? t("ov_done") : t("ov_move"))}</button>
          <button class="ghost" data-act="overlay-reset">${esc(t("ov_reset"))}</button></div>`}
      </section>`;
  }
  function paintMapBox() {      // 只換方框的位置（真的留言被拖動時一秒會來很多次，不重畫整頁）
    const sc = S.ui.screens, box = $("map-box"), where = $("map-where");
    if (!sc || !box) return;
    box.style.cssText = mapStyle(sc.rect, mapBounds());
    if (where) where.textContent = mapWhere(sc.rect);
  }
  async function loadScreens() {
    S.ui.screens = await get("/api/screens") || null;
    if (S.view === "settings" && S.ui.tab === "overlay" && !S.ui.mapDrag) renderSettingsPage();
  }
  let mapTimer = null, mapSent = 0;
  function mapPlace(rect, final) {      // 拖的時候一秒最多送十幾次；放開那一次才存，存好顯示「已儲存」
    S.ui.screens.rect = rect;
    paintMapBox();
    clearTimeout(mapTimer);
    const send = async () => {
      mapSent = Date.now();
      const r = await post("/api/overlay", { rect, final });
      if (final && r && r.ok) {
        if (r.rect) { S.ui.screens.rect = r.rect; paintMapBox(); }
        if (r.saved) flashSaved("overlay_map"); else toast(t("n_save_failed", { error: why("") }), 8000, "error");
      }
    };
    if (final || Date.now() - mapSent > 70) send(); else mapTimer = setTimeout(send, 70);
  }

  function layoutsHTML() {
    const list = S.cfg.overlay_layouts || [];
    return `<section id="layouts-section" data-adv><div><h2>${esc(t("lay_mine"))}</h2><div class="sub">${esc(t("lay_hint", { max: 5 }))}</div></div>
        ${list.length ? `<div class="layouts">${list.map((l, i) => `<div class="layout-item" id="layout-${i}">
          <button class="qcard" data-act="layout-apply" data-code="${i}"><span class="head"><span class="name">${esc(l.name)}</span></span>
            <span class="desc">${esc(t("mode_" + (l.form === "bar" ? "bar" : "float")))} · ${esc(t("lay_apply"))}</span></button>
          <button class="icon-btn" data-act="layout-remove" data-code="${i}" aria-label="${esc(t("lay_remove", { name: l.name }))}" title="${esc(t("lay_remove", { name: l.name }))}">${ICON.x}</button></div>`).join("")}</div>` : ""}
        <form class="btn-row" id="layout-form"><input type="text" id="layout-name" name="name" maxlength="24" placeholder="${esc(t("lay_name"))}" aria-label="${esc(t("lay_name"))}">
          <button class="ghost" type="submit">${esc(t("lay_save"))}</button></form>
      </section>`;
  }

  // 副螢幕字幕牆（2.16.0）：在另一個螢幕開一個全螢幕的大字幕
  function wallHTML() {
    const count = ((S.ui.screens || {}).monitors || []).length;
    const now = Number(S.cfg.wall_monitor) || 1;
    const pills = count > 1 ? `<div class="setting-row choice"><div>${esc(t("wall_screen"))}</div><div class="pills">${Array.from({ length: count - 1 }, (_, i) => i + 1).map((n) =>
      `<button class="pill" data-act="wall-monitor" data-value="${n}" aria-pressed="${now === n}">${esc(t("wall_screen_n", { n: n + 1 }))}</button>`).join("")}</div></div>` : "";
    return `<section id="wall-section" data-adv><div><h2>${esc(t("wall_title"))}</h2><div class="sub">${esc(t("wall_hint"))}</div></div>
        ${count === 1 ? `<div class="note">${ICON.info}<span>${esc(t("wall_one"))}</span></div>` : pills}
        <div class="btn-row"><button class="ghost" data-act="wall" data-value="open" ${count === 1 ? "disabled" : ""}>${esc(t("wall_open"))}</button>
          <button class="ghost" data-act="wall" data-value="close">${esc(t("wall_close"))}</button></div></section>`;
  }
  function overlayPage() {
    const mode = displayMode(), on = mode !== "window", bar = mode === "bar";
    return `
      <section>
        <div><h2>${esc(t("mode_title"))}</h2><div class="sub">${esc(t("mode_hint"))}</div></div>
        <div class="quality presets" id="display-mode">${["float", "bar", "window"].map((id) => `<button class="qcard" data-act="display-mode" data-code="${id}" aria-pressed="${mode === id}">
          <span class="head"><span class="name">${esc(t("mode_" + id))}</span></span><span class="desc">${esc(t("mode_" + id + "_desc"))}</span></button>`).join("")}</div>
        <div class="btn-row"><button class="ghost" data-act="overlay-test" ${on ? "" : "disabled"}>${esc(t("ov_test"))}</button></div>
        ${on ? `<div class="note">${ICON.info}<span>${esc(t("ov_game_note"))}</span></div>` : ""}
        ${switchRow("share_visible", t("share_visible"), t("share_visible_desc"))}
        ${switchRow("overlay_hover_fade", t("hover_title"), t("hover_desc"))}
      </section>
      ${streamHTML()}
      ${wallHTML()}
      ${mapHTML()}
      <section><div><h2>${esc(t("ov_presets"))}</h2><div class="sub">${esc(t("ov_presets_hint"))}</div></div>
        <div class="quality presets">${["chat", "subtitle", "quiet"].map((id) => `<button class="qcard" data-act="overlay-preset" data-code="${id}">
          <span class="head"><span class="name">${esc(t("ov_preset_" + id))}</span></span><span class="desc">${esc(t("ov_preset_" + id + "_desc"))}</span></button>`).join("")}</div>
      </section>
      ${layoutsHTML()}
      <figure class="ov-preview"><img id="ov-preview" alt="${esc(t("ov_preview"))}" ${S.ui.preview ? `src="${S.ui.preview}"` : ""}>
        <figcaption>${esc(t("ov_preview"))}</figcaption></figure>
      <section><h2>${esc(t("ov_text_title"))}</h2>
        ${rangeRow("overlay_font", t("ov_font"), 14, 60, 1, RANGE_TEXT.overlay_font)}
        ${choiceRow("overlay_family", t("ov_family"), [["sans", t("ov_family_sans")], ["serif", t("ov_family_serif")], ["kai", t("ov_family_kai")]])}
        ${switchRow("overlay_bold", t("ov_bold"))}
        ${colorRow()}
        ${rangeRow("overlay_outline", t("ov_outline"), 0, 4, 1, RANGE_TEXT.overlay_outline)}
        ${rangeRow("overlay_backdrop", t("ov_backdrop"), 0, 80, 5, RANGE_TEXT.overlay_backdrop)}
        ${rangeRow("overlay_opacity", t("ov_opacity"), 30, 100, 5, RANGE_TEXT.overlay_opacity)}
      </section>
      <section data-adv><h2>${esc(t("ov_names_title"))}</h2>
        ${switchRow("overlay_names", t("ov_names"))}
        ${nameColorsRow()}
      </section>
      <section><h2>${esc(t("ov_layout_title"))}</h2>
        ${bar ? "" : choiceRow("overlay_align", t("ov_align"), [["left", t("ov_align_left")], ["center", t("ov_align_center")], ["right", t("ov_align_right")]])}
        ${bar ? "" : choiceRow("overlay_grow", t("ov_grow"), [["up", t("ov_grow_up")], ["down", t("ov_grow_down")]])}
        ${bar ? "" : rangeRow("overlay_lines", t("ov_lines"), 0, 12, 1, RANGE_TEXT.overlay_lines)}
        ${rangeRow("overlay_seconds", t("ov_seconds"), 0, 60, 1, RANGE_TEXT.overlay_seconds)}
        <div class="sub">${esc(t("ov_seconds_hint"))}</div>
        ${switchRow("overlay_original", t("ov_original"))}
        ${switchRow("overlay_mine", t("ov_mine"))}
      </section>
      <section data-adv><div class="btn-row"><button class="ghost" data-act="overlay-look-reset">${esc(t("ov_look_reset"))}</button></div></section>`;
  }

  // 直播模式：OBS 的「瀏覽器來源」貼這個網址，就有乾淨的雙語字幕（網址固定，重開也不變）
  function streamHTML() {
    const st = S.stream || {};
    const on = !!S.cfg.stream;
    let body = "";
    if (on && st.url) {
      body = `<div class="stream-url"><code id="stream-url">${esc(st.url)}</code>
          <button class="ghost" data-act="stream-copy" id="stream-copy">${esc(S.ui.streamCopied ? t("stream_copied") : t("stream_copy"))}</button></div>
        <div class="dnote">${esc(t("stream_how"))}</div>
        ${st.port && st.wanted && st.port !== st.wanted ? `<div class="note warn">${ICON.info}<span>${esc(t("stream_port_moved", { port: st.wanted, used: st.port }))}</span></div>` : ""}
        <div class="note">${ICON.info}<span>${esc(st.viewers ? t("stream_viewers", { n: st.viewers }) : t("stream_waiting"))}</span></div>
        ${switchRow("stream_original", t("stream_original"))}
        ${switchRow("stream_mine", t("stream_mine"))}`;
    } else if (on && st.error) {
      body = `<div class="note warn">${ICON.info}<span>${esc(t("stream_port_busy", { port: st.wanted }))}</span></div>`;
    }
    return `<section id="stream-section" data-adv><div><h2>${esc(t("stream_title"))}</h2><div class="sub">${esc(t("stream_hint"))}</div></div>
        ${switchRow("stream", t("stream_on"))}${body}</section>`;
  }

  let previewTurn = 0;
  async function refreshPreview() {      // 浮動留言的預覽圖：照現在的設定重畫一張，載好了才換上去，不會閃
    const turn = ++previewTurn;
    try {
      const r = await fetch("/api/overlay_preview", { headers: { "X-LiveLingo-Token": TOKEN } });
      if (!r.ok || turn !== previewTurn) return;
      const url = URL.createObjectURL(await r.blob());
      if (S.ui.preview) URL.revokeObjectURL(S.ui.preview);
      S.ui.preview = url;
      const img = $("ov-preview");
      if (img) img.src = url;
    } catch (e) { /* 預覽只是輔助，載不到就維持上一張 */ }
  }

  function renderOverlayState() {
    const btn = $("btn-overlay");
    if (btn && S.cfg) btn.setAttribute("aria-pressed", S.cfg.overlay ? "true" : "false");
    const banner = $("ov-banner");
    if (!banner) return;
    banner.hidden = !S.overlay.editing;
    if (S.overlay.editing) banner.innerHTML = `<span>${esc(t("ov_editing"))}</span><button class="primary" data-act="overlay-edit">${esc(t("ov_done"))}</button>`;
  }

  function pairSelectHTML() {
    const options = (current) => PAIR_LANGS.map((c) =>
      `<option value="${c}" ${c === current ? "selected" : ""}>${esc(langName(c))}</option>`).join("");
    return `<div class="pair-select">
      <div class="field"><label for="sel-their">${esc(t("their_lang"))}</label><select id="sel-their" data-change="their_lang">
        <option value="auto" ${S.cfg.their_auto ? "selected" : ""}>${esc(S.cfg.their_auto ? t("auto_pair", { lang: langName(S.cfg.their_lang) }) : t("auto_detect"))}</option>${options(S.cfg.their_auto ? "" : S.cfg.their_lang)}</select></div>
      <button class="swap" data-act="swap" aria-label="${esc(t("swap"))}" title="${esc(t("swap"))}">${ICON.swap}</button>
      <div class="field"><label for="sel-my">${esc(t("my_lang"))}</label><select id="sel-my" data-change="my_lang">${options(S.cfg.my_lang)}</select></div>
    </div>`;
  }

  // 自動偵測的候選語言（開著自動偵測才顯示）：預設全部都選；對方不會說的語言取消選取，誤判會少很多。
  // 我自己的語言不列（對方說我的語言時本來就不換）；現在判斷到的語言一定在裡面，不能取消。
  function autoLangsHTML() {
    const mine = familyOf(S.cfg.my_lang), theirs = familyOf(S.cfg.their_lang);
    const picked = (S.cfg.auto_langs || []).length ? S.cfg.auto_langs : AUTO_FAMILIES;
    const pills = AUTO_FAMILIES.filter((f) => f !== mine).map((f) => {
      const here = f === theirs;
      return `<button class="pill" data-act="auto-lang" data-family="${f}" aria-pressed="${here || picked.includes(f)}" ${here ? "disabled" : ""}>${esc(t("short_" + f))}</button>`;
    }).join("");
    return `<div class="auto-langs"><div><div class="auto-title">${esc(t("auto_langs_title"))}</div><div class="sub">${esc(t("auto_langs_desc"))}</div></div>
      <div class="pills">${pills}</div></div>`;
  }

  function uiLangsHTML() {
    const natives = [["zh-TW", "繁體中文"], ["zh-CN", "简体中文"], ["en", "English"], ["ko", "한국어"], ["ja", "日本語"], ["vi", "Tiếng Việt"], ["th", "ไทย"], ["id", "Bahasa Indonesia"], ["es", "Español"], ["pt", "Português"], ["ru", "Русский"], ["de", "Deutsch"], ["fr", "Français"]];
    return `<div class="pills ui-langs">${natives.map(([id, native]) => {      // 一排小按鈕：語言再多也只是多一顆，不會把版面擠開
      const on = S.cfg.ui_lang === id;
      return `<button class="pill tall" data-act="ui-lang" data-code="${id}" aria-pressed="${on}" title="${esc(on ? t("using") : t("click_switch"))}">${native}</button>`;
    }).join("")}</div>`;
  }

  // 健康檢查：每一項一個燈，旁邊可以直接去那一頁處理
  function healthText(it) {
    const p = Object.assign({}, it);
    if (it.quality) p.quality = t("h_q_" + it.quality);
    if (it.engine) p.engine = t("h_e_" + it.engine);
    if (it.error) p.error = why(it.error, /^(audio|mic|listen)/.test(it.code));      // 電腦回報的原文收在「詳細」裡
    return t("h_" + it.code, p);
  }
  function healthPage() {
    const h = S.ui.health;
    if (!h) return `<section><div><h2>${esc(t("h_title"))}</h2><div class="sub">${esc(t("h_hint"))}</div></div><div class="hist-none">…</div></section>`;
    const bad = h.items.filter((i) => i.state === "bad").length, warn = h.items.filter((i) => i.state === "warn").length;
    const summary = bad ? t("h_some_bad", { n: bad }) : warn ? t("h_some_warn", { n: warn }) : t("h_all_ok");
    const rows = h.items.map((it) => `<div class="setting-row health-row" data-state="${it.state}" id="health-${it.id}">
        <span class="lamp" role="img" aria-label="${esc(t("h_s_" + it.state))}"></span>
        <div class="health-text"><div>${esc(t("h_n_" + it.id))} <span class="health-state">${esc(t("h_s_" + it.state))}</span></div><div class="desc">${esc(healthText(it))}</div>${rawFold("health-" + it.id, it.error)}</div>
        ${it.state === "ok" ? "" : `<button class="ghost" data-act="nav" data-to="${it.tab}">${esc(t("h_go"))}</button>`}</div>`).join("");
    return `
      <section><div><h2>${esc(t("h_title"))}</h2><div class="sub">${esc(t("h_hint"))}</div></div>
        <div class="note ${bad ? "error" : warn ? "warn" : ""}" id="health-summary" aria-live="polite">${ICON.shield}<span>${esc(summary)}<br><small>${esc(t("h_checked", { time: new Date(h.at * 1000).toLocaleTimeString(S.cfg.ui_lang) }))}</small></span>
          <button class="ghost" data-act="health-again">${esc(t("h_again"))}</button></div>
        ${rows}
      </section>
      ${usageHTML()}
      ${reportHTML()}`;
  }
  // 說明：內容從後端拿（data/help.json，五種語言同一個結構），[[鍵]] 畫成按鍵的樣子；最下面可以存一頁給朋友的快速上手
  const KEY_MARK = /\[\[(.+?)\]\]/g;      // 先跳脫，再把 [[鍵]] 換成按鍵的樣子
  function helpPage() {
    const h = S.ui.help;
    if (!h) return `<section><div><h2>${esc(t("nav_help"))}</h2></div><div class="hist-none">…</div></section>`;
    const lang = S.ui.friendLang || h.friend_lang;
    const sections = h.sections.map((sec) => `<section class="help-sec" id="help-${sec.id}"><div><h2>${esc(sec.title)}</h2></div>
      <${sec.id === "start" ? "ol" : "ul"} class="help-list">${sec.items.map((i) => `<li>${esc(i).replace(KEY_MARK, "<kbd>$1</kbd>")}</li>`).join("")}</${sec.id === "start" ? "ol" : "ul"}></section>`).join("");
    const saved = S.ui.friendSaved;
    return `<section><div><h2>${esc(h.title)}</h2><div class="sub">${esc(h.intro)}</div></div></section>
      ${sections}
      <section id="help-friend"><div><h2>${esc(t("help_friend_title"))}</h2><div class="sub">${esc(t("help_friend_hint"))}</div></div>
        <div class="setting-row choice"><div>${esc(t("help_friend_lang"))}</div>
          <div class="pills" role="group" aria-label="${esc(t("help_friend_lang"))}">${h.langs.map((code) => `<button class="pill" data-act="friend-lang" data-code="${code}" aria-pressed="${code === lang}">${esc(langName(code))}</button>`).join("")}</div></div>
        <div class="btn-row"><button class="primary" data-act="friend-save">${esc(t("help_friend_save"))}</button></div>
        ${saved ? `<div class="note" id="help-saved" role="status">${ICON.info}<span>${esc(t("help_friend_saved", { name: saved.name }))}<br><small class="path">${esc(saved.folder)}</small></span></div>` : ""}</section>`;
  }
  async function loadHelp() {
    const r = await get("/api/help");
    if (!r || r.error) return;
    S.ui.help = r;
    if (S.view === "settings" && S.ui.tab === "help") renderSettingsPage();
  }
  // 使用數字：今天、最近 7 天、30 天各幾句、失敗幾次、平均等多久；下面是最近 14 天每天幾句的小圖
  function usageHTML() {
    const u = S.ui.usage;
    const head = `<div><h2>${esc(t("use_title"))}</h2><div class="sub">${esc(t("use_hint"))}</div></div>`;
    if (!u) return `<section id="usage">${head}<div class="hist-none">…</div></section>`;
    const num = (n) => Number(n).toLocaleString(S.cfg.ui_lang);
    const tile = (key, label) => {
      const d = u[key];
      return `<div class="stat" id="use-${key}"><div class="stat-label">${esc(label)}</div>
        <div class="stat-value">${esc(num(d.count))} <small>${esc(t("use_unit"))}</small></div>
        <div class="stat-line" data-bad="${d.failed > 0}">${esc(d.failed ? t("use_failed", { n: num(d.failed) }) : t("use_no_failed"))}</div>
        <div class="stat-line">${esc(d.wait == null ? t("use_no_wait") : t("use_wait", { s: d.wait.toFixed(1) }))}</div></div>`;
    };
    const max = Math.max(1, ...u.days.map((d) => d.count)), any = u.days.some((d) => d.count), short = (day) => day.slice(5).replace("-", "/");
    const bars = u.days.map((d, i) => {
      const tip = t("use_day", { day: short(d.day), n: num(d.count), failed: num(d.failed) });
      return `<li class="use-day" ${i === u.days.length - 1 ? 'data-today="true"' : ""} title="${esc(tip)}" aria-label="${esc(tip)}">
        ${i === u.days.length - 1 && d.count ? `<span class="use-top">${esc(num(d.count))}</span>` : ""}<span class="use-bar" style="height:${d.count ? Math.max(4, Math.round(100 * d.count / max)) : 0}%"></span></li>`;
    }).join("");
    const m = u.month;
    const chart = any ? `<figure class="use-chart"><ol class="use-bars">${bars}</ol>
        <div class="use-axis" aria-hidden="true"><span>${esc(short(u.days[0].day))}</span><span>${esc(t("use_today"))}</span></div>
        <figcaption>${esc(t("use_chart", { max: num(max) }))}</figcaption></figure>
      <div class="sub" id="use-split">${esc(t("use_month"))}：${esc(t("use_split", { heard: num(m.heard), screen: num(m.screen), spoken: num(m.spoken), typed: num(m.typed) }))}</div>` : "";
    const ask = S.ui.useAsk ? `<div class="note warn" id="use-ask">${ICON.info}<span>${esc(t("use_clear_ask"))}</span>
        <button class="danger" data-act="use-clear-yes">${esc(t("use_clear_yes"))}</button><button class="ghost" data-act="use-clear-no">${esc(t("cancel"))}</button></div>`
      : `<div class="btn-row"><button class="ghost" data-act="use-clear" ${u.since ? "" : "disabled"}>${esc(t("use_clear"))}</button>
        ${u.since ? `<span class="sub">${esc(t("use_since", { day: u.since }))}</span>` : ""}</div>`;
    return `<section id="usage">${head}
      ${u.since ? `<div class="stat-row">${tile("today", t("use_today"))}${tile("week", t("use_week"))}${tile("month", t("use_month"))}</div>${chart}`
        : `<div class="hist-none" id="use-empty">${esc(t("use_empty"))}</div>`}
      ${switchRow("usage_keep", t("use_keep"), t("use_keep_desc"))}
      ${ask}</section>`;
  }
  async function loadUsage() {
    const r = await get("/api/usage");
    if (!r || r.error) return;
    S.ui.usage = r;
    if (S.view === "settings" && S.ui.tab === "health") renderSettingsPage();
  }
  // 問題報告：先做出來整份給使用者看，他按了才存成檔案或複製；程式不會自己送出任何東西
  function reportHTML() {
    const r = S.ui.report, parts = S.ui.reportParts || (S.ui.reportParts = { settings: true, log: true });
    const head = `<div><h2>${esc(t("rep_title"))}</h2><div class="sub">${esc(t("rep_hint"))}</div></div>`;
    const part = (key) => `<div class="setting-row"><div><div>${esc(t("rep_part_" + key))}</div><div class="desc">${esc(t("rep_part_" + key + "_desc"))}</div></div>
      <button class="switch" role="switch" data-act="report-part" data-key="${key}" aria-checked="${parts[key] ? "true" : "false"}" aria-label="${esc(t("rep_part_" + key))}"><span></span></button></div>`;
    if (!r) {
      return `<section id="report">${head}
        <label class="rep-label" for="rep-note">${esc(t("rep_note"))}</label>
        <textarea id="rep-note" rows="3" maxlength="2000" placeholder="${esc(t("rep_note_hint"))}"></textarea>
        ${part("settings")}${part("log")}
        <div class="btn-row"><button class="primary" data-act="report-make">${esc(t("rep_make"))}</button></div></section>`;
    }
    return `<section id="report">${head}
      <div class="note" id="rep-unsent">${ICON.shield}<span>${esc(t("rep_unsent", { lines: r.lines, size: sizeText(r.bytes) }))}</span></div>
      <pre id="rep-text" tabindex="0" aria-label="${esc(t("rep_title"))}">${esc(r.text)}</pre>
      <div class="btn-row" id="rep-buttons"><button class="primary" data-act="report-save">${esc(t("rep_save"))}</button>
        <button class="ghost" data-act="report-copy">${esc(t("rep_copy"))}</button>
        <button class="ghost" data-act="report-back">${esc(t("rep_back"))}</button></div>
      ${r.saved ? `<div class="note" id="rep-saved" role="status">${ICON.info}<span>${esc(t("rep_saved", { name: r.saved }))}<br><small class="path">${esc(r.folder)}</small></span></div>` : ""}</section>`;
  }
  // 儲存空間：大檔案放在哪、各佔多少、搬到別的磁碟、刪掉沒在用的
  function storagePage() {
    const st = S.ui.storage;
    const head = `<div><h2>${esc(t("sto_title"))}</h2><div class="sub">${esc(t("sto_hint"))}</div></div>`;
    if (!st) return `<section>${head}<div class="hist-none">…</div></section>`;
    const m = st.moving;
    const moving = m ? `<div class="note" id="store-moving">${ICON.disk}<span class="store-progress"><span id="store-moving-text">${esc(t("sto_moving", { folder: m.to, done: sizeText(m.done), total: m.total ? sizeText(m.total) : "…" }))}</span>
        <div class="bar"><span id="store-moving-bar" style="width:${m.total ? Math.round(100 * m.done / m.total) : 0}%"></span></div></span>
        <button class="ghost" data-act="store-cancel">${esc(t("cancel"))}</button></div>` : "";
    const lost = st.lost ? `<div class="note warn" id="store-lost">${ICON.info}<span>${esc(t("sto_lost", { folder: st.lost }))}</span></div>` : "";
    const pick = st.can_pick ? `<button class="ghost" data-act="store-choose" ${m ? "disabled" : ""}>${esc(t("sto_move"))}</button>` : "";
    const typed = st.can_pick ? "" : `<form class="btn-row" id="store-form"><input type="text" id="store-path" name="path" maxlength="240" placeholder="${esc(t("sto_path"))}" aria-label="${esc(t("sto_path"))}" ${m ? "disabled" : ""}>
        <button class="ghost" type="submit" ${m ? "disabled" : ""}>${esc(t("sto_path_go"))}</button></form>`;
    const rows = st.items.map((it) => {
      const name = t("sto_i_" + it.id);
      if (S.ui.storeAsk === it.id && it.removable) {
        return `<div class="note warn" id="store-ask">${ICON.info}<span>${esc(t("sto_remove_ask", { name, size: sizeText(it.bytes) }))}</span>
          <button class="danger" data-act="store-remove-yes" data-id="${it.id}">${esc(t("sto_remove"))}</button><button class="ghost" data-act="store-remove-no" data-id="${it.id}">${esc(t("cancel"))}</button></div>`;
      }
      return `<div class="setting-row store-row" id="store-${it.id}">
        <div class="health-text"><div>${esc(name)}${it.id === "records" ? "" : ` <span class="store-state" data-used="${it.used}">${esc(t(it.used ? "sto_used" : "sto_unused"))}</span>`}</div>
          <div class="desc">${esc(t("sto_d_" + it.id, { folder: st.default }))}</div></div>
        <span class="store-size">${esc(sizeText(it.bytes))}</span>
        ${it.removable ? `<button class="ghost" data-act="store-remove" data-id="${it.id}" ${m ? "disabled" : ""}>${esc(t("sto_remove"))}</button>` : ""}</div>`;
    }).join("");
    return `
      <section>${head}${lost}
        <div class="setting-row"><div class="health-text"><div>${esc(t("sto_where"))}</div><div class="desc path" id="store-folder">${esc(st.folder)}</div>
          <div class="desc" id="store-total">${esc(t("sto_total", { size: sizeText(st.total) }))} · ${esc(t("sto_free", { size: sizeText(st.free) }))}</div></div></div>
        ${moving}
        <div class="btn-row" id="store-buttons"><button class="ghost" data-act="store-open">${esc(t("sto_open"))}</button>${pick}
          ${st.moved ? `<button class="ghost" data-act="store-back" ${m ? "disabled" : ""}>${esc(t("sto_back"))}</button>` : ""}</div>
        ${typed}
        <div class="sub">${esc(t("sto_move_hint"))}</div>
      </section>
      <section><div><h2>${esc(t("sto_items"))}</h2></div>${rows}</section>`;
  }
  async function loadStorage() {
    const r = await get("/api/storage");
    if (!r || r.error) return;
    S.ui.storage = r;
    if (S.view === "settings" && S.ui.tab === "storage") renderSettingsPage();
  }
  function storeAnswer(r) {      // 搬、刪的要求被擋下來：說原因
    if (r && !r.ok && r.error) toast(t("n_" + r.error, r), 8000, "warn");
  }

  function settingsApplied(r, key) {      // 匯入、恢復預設、復原之後：說結果、記下還能不能復原、把畫面換成新的設定
    if (!r || !r.ok) { toast(t(r && r.error === "not_settings" ? "set_bad" : "n_save_failed", { error: why("") }), 8000, "warn"); return; }
    S.settingsBackup = r.backup || null;
    if (!r.saved) toast(t("n_save_failed", { error: why("") }), 8000, "error");
    else { toast(t(key, { n: r.count }), 7000); flashSaved("#set-buttons"); }
    renderSettingsPage();
  }
  let healthTimer = null;
  async function loadHealth() {
    const goReport = S.ui.goReport;      // 從出錯畫面按「回報問題」來的：頁面畫好之後直接捲到回報那一塊
    S.ui.goReport = false;
    const r = await get("/api/health");
    if (!r || r.error) return;
    S.ui.health = r;
    if (S.view === "settings" && S.ui.tab === "health") {
      renderSettingsPage();
      if (goReport && $("report")) $("report").scrollIntoView({ block: "start" });
    }
  }
  function healthSoon() {      // 狀態變了（引擎好了、來源開關了）：正在看這一頁就等一下重查
    if (S.view !== "settings" || S.ui.tab !== "health") return;
    clearTimeout(healthTimer);
    healthTimer = setTimeout(loadHealth, 700);
  }

  // 對話歷史：存在這台電腦上的句子。搜尋和「載入更多」只換清單那一塊，不重畫整頁（正在打的字不會被打斷）
  function sizeText(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1073741824) return (b / 1073741824).toFixed(1) + " GB";
    return b >= 1048576 ? (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + " MB" : Math.max(b ? 1 : 0, Math.round(b / 1024)) + " KB";
  }
  function histListHTML() {
    const h = S.ui.hist;
    if (!h) return "";
    if (!h.items.length) return `<div class="hist-none">${esc(t(h.q ? "hist_none" : S.cfg.history_keep ? "hist_empty" : "hist_off_empty"))}</div>`;
    let day = "";
    const rows = h.items.map((m) => {
      const at = new Date(m.at * 1000), d = at.toLocaleDateString(S.cfg.ui_lang, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
      const head = d !== day ? `<div class="hist-day">${esc(d)}</div>` : "";
      day = d;
      const same = !m.translated || m.translated === m.original;
      return `${head}<div class="hist-row ${m.who === "me" ? "me" : "them"}">
        <div class="hist-meta">${esc(at.toLocaleTimeString(S.cfg.ui_lang, { hour: "2-digit", minute: "2-digit" }))} · ${esc(t("who_" + m.who))} · ${esc(t("via_" + m.via))}${m.place ? " · " + esc(m.place) : ""}</div>
        <div class="hist-original">${esc(m.original)}</div>${same ? "" : `<div class="hist-translated">${esc(m.translated)}</div>`}</div>`;
    }).join("");
    return rows + (h.more ? `<div class="btn-row"><button class="ghost" data-act="hist-more">${esc(t("hist_more"))}</button></div>` : "");
  }
  function histToolsHTML() {
    const h = S.ui.hist || { q: "", total: S.history.count, all: S.history.count };
    const count = h.q ? t("hist_found", { n: h.total, all: h.all }) : t("hist_count", { n: S.history.count, size: sizeText(S.history.bytes) });
    if (S.ui.histConfirm) {
      return `<div class="note warn" id="hist-confirm">${ICON.info}<span>${esc(t("hist_clear_ask", { n: S.history.count }))}</span>
        <button class="danger" data-act="hist-clear-yes">${esc(t("hist_clear_yes"))}</button><button class="ghost" data-act="hist-clear-no">${esc(t("cancel"))}</button></div>`;
    }
    return `<div class="hist-tools"><span class="hist-count" id="hist-count">${esc(count)}</span>
      <button class="ghost" data-act="hist-clear" ${S.history.count ? "" : "disabled"}>${esc(t("hist_clear"))}</button></div>`;
  }
  function historyPage() {
    return `
      <section id="timeline-section"><div><h2>${esc(t("tl_title"))}</h2><div class="sub">${esc(t("tl_hint"))}</div></div><div id="timeline-list">${timelineHTML()}</div></section>
      <section data-adv><div><h2>${esc(t("hist_title"))}</h2><div class="sub">${esc(t("hist_hint"))}</div></div>
        ${switchRow("history_keep", t("hist_keep"), t("hist_keep_desc"))}
        ${S.cfg.history_keep ? choiceRow("history_days", t("hist_days"), [["7", t("hist_d7")], ["30", t("hist_d30")], ["90", t("hist_d90")], ["0", t("hist_d0")]]) : ""}
      </section>
      ${privacyHTML()}
      <section data-kw="kw_record" data-adv><div><h2>${esc(t("ex_folder_title"))}</h2><div class="sub">${esc(t("ex_folder_hint"))}</div></div>${recordHTML()}</section>
      ${sessionHTML()}
      ${storyHTML()}
      <section id="recap-section" data-adv><div><h2>${esc(t("recap_title"))}</h2><div class="sub">${esc(t("recap_hint"))}</div></div>
        ${switchRow("recap_auto", t("recap_auto"), t("recap_auto_desc"))}
        <div id="recap-list">${recapListHTML()}</div>
      </section>
      <section>
        <input type="text" id="hist-q" class="hist-q" maxlength="80" placeholder="${esc(t("hist_search"))}" aria-label="${esc(t("hist_search"))}" value="${esc((S.ui.hist && S.ui.hist.q) || "")}">
        <div id="hist-tools">${histToolsHTML()}</div>
        <div class="hist-list" id="hist-list" aria-live="polite">${histListHTML()}</div>
      </section>`;
  }
  function paintHistory() {      // 只換工具列和清單
    const tools = $("hist-tools"), list = $("hist-list"), recaps = $("recap-list");
    if (tools) tools.innerHTML = histToolsHTML();
    if (list) list.innerHTML = histListHTML();
    if (recaps) recaps.innerHTML = recapListHTML();
  }

  // 對話摘要：一段對話一張卡（什麼時候、幾句、幾個重點）；跟著上面的搜尋一起找
  function recapListHTML() {
    const thinking = S.recaps.state === "thinking";
    const tools = `<div class="btn-row"><button class="ghost" data-act="recap-now" ${thinking ? "disabled" : ""}>${esc(t(thinking ? "recap_thinking" : "recap_now"))}</button></div>`;
    const list = S.ui.recapList;
    if (!list) return tools;
    const q = S.ui.hist && S.ui.hist.q;
    if (!list.length) return tools + `<div class="hist-none">${esc(t(q ? "recap_none_found" : "recap_empty"))}</div>`;
    const when = (r) => {
      const a = new Date(r.start * 1000), b = new Date(r.end * 1000);
      const time = (d) => d.toLocaleTimeString(S.cfg.ui_lang, { hour: "2-digit", minute: "2-digit" });
      return a.toLocaleDateString(S.cfg.ui_lang, { month: "long", day: "numeric", weekday: "short" }) + " " + time(a) + "–" + time(b);
    };
    return tools + list.map((r) => `<div class="recap"><div class="recap-head"><span>${esc(when(r))} · ${esc(t("recap_lines", { n: r.lines }))}</span>
      <button class="icon-btn" data-act="recap-remove" data-id="${esc(r.id)}" aria-label="${esc(t("recap_remove"))}" title="${esc(t("recap_remove"))}">${ICON.x}</button></div>
      <ul>${r.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul></div>`).join("");
  }
  // 劇情書（2.16.0）：劇情對話框讀到的句子，照遊戲分本、照時間排
  function storyHTML() {
    return `<section id="story-section" data-adv><div><h2>${esc(t("sb_title"))}</h2><div class="sub">${esc(t("sb_hint"))}</div></div>
        ${switchRow("story_book", t("sb_keep"), t("sb_keep_desc"))}<div id="story-body">${storyBodyHTML()}</div></section>`;
  }
  function storyBodyHTML() {
    const st = S.ui.story;
    if (!st) return "";
    if (!st.games.length) return `<div class="hist-none">${esc(t("sb_empty"))}</div>`;
    const pick = `<select id="story-game" aria-label="${esc(t("sb_game"))}">${st.games.map((g) =>
      `<option value="${esc(g.game)}" ${g.game === st.game ? "selected" : ""}>${esc(g.name || g.game || t("sb_unknown"))} (${g.count})</option>`).join("")}</select>`;
    const more = st.total > st.offset + st.items.length;
    return `<div class="btn-row">${pick}<button class="ghost" data-act="story-export">${esc(t("sb_export"))}</button>
        <button class="ghost" data-act="story-clear">${esc(t("sb_clear"))}</button></div>
      <div class="story-list">${st.items.map((i) => `<div class="story-line"><div class="dim small">${esc(i.src)}</div><div>${esc(i.dst)}</div></div>`).join("")}</div>
      <div class="btn-row">${st.offset > 0 ? `<button class="ghost" data-act="story-page" data-value="-1">${esc(t("sb_prev"))}</button>` : ""}
        ${more ? `<button class="ghost" data-act="story-page" data-value="1">${esc(t("sb_next"))}</button>` : ""}
        <span class="dim small">${esc(t("sb_count", { n: st.total }))}</span></div>`;
  }
  async function loadStory(game, offset) {
    const r = await get(`/api/story?game=${encodeURIComponent(game || "")}&offset=${offset || 0}`);
    if (!r || r.error) return;
    S.ui.story = { games: r.games || [], game: r.game || "", total: r.total || 0, offset: offset || 0, items: r.items || [] };
    const box = $("story-body");
    if (box && S.view === "settings" && S.ui.tab === "history") box.innerHTML = storyBodyHTML();
  }
  let recapSeq = 0;
  async function loadRecaps() {
    const seq = ++recapSeq, q = S.ui.hist ? S.ui.hist.q : "";
    const r = await get(`/api/recaps?q=${encodeURIComponent(q || "")}`);
    if (!r || r.error || seq !== recapSeq) return;
    S.ui.recapList = r.items;
    const box = $("recap-list");
    if (box && S.view === "settings" && S.ui.tab === "history") box.innerHTML = recapListHTML();
  }

  // 學習頁：學習模式的開關、今天要複習的、單字本（可以搜尋、刪掉）。搜尋只換清單那一塊
  function learnPage() {
    const wb = S.wordbook || { count: 0, due: 0 };
    return `
      <section><div><h2>${esc(t("learn_title"))}</h2><div class="sub">${esc(t("learn_hint"))}</div></div>
        ${switchRow("learn_mode", t("learn_mode"), t("learn_mode_desc"))}
        ${choiceRow("learn_level", t("lv_title"), [["beginner", t("lv_beginner")], ["middle", t("lv_middle")], ["advanced", t("lv_advanced")]])}
        ${switchRow("immerse", t("im_title"), t("im_desc"))}
        ${switchRow("hanja", t("hj_title"), t("hj_desc"))}
        ${switchRow("review_remind", t("rm_title"), t("rm_desc"))}
      </section>
      <section id="review-section"><div><h2>${esc(t("learn_review"))}</h2></div>${reviewHTML(wb)}</section>
      <section id="stats-section" data-adv><div><h2>${esc(t("lst_title"))}</h2></div>${statsHTML()}</section>
      <section id="practice-section" data-adv><div><h2>${esc(t("lp_title"))}</h2><div class="sub">${esc(t(S.ui.practiceTab === "replay" ? "pr_hint" : "qz_hint"))}</div></div>
        <div class="pills" role="tablist">${[["quiz", "qz_title"], ["replay", "pr_title"]].map(([id, key]) =>
          `<button class="pill" role="tab" data-act="practice-tab" data-value="${id}" aria-selected="${(S.ui.practiceTab || "quiz") === id}" aria-pressed="${(S.ui.practiceTab || "quiz") === id}">${esc(t(key))}</button>`).join("")}</div>
        <div id="practice-body">${S.ui.practiceTab === "replay" ? practiceHTML() : quizHTML()}</div></section>
      <section id="sent-section" data-adv><div><h2>${esc(t("se_title"))}</h2><div class="sub">${esc(t("se_hint"))}</div></div>${sentencesHTML()}</section>
      <section><div><h2>${esc(t("learn_book"))}</h2><div class="sub">${esc(t("learn_book_hint"))}</div></div>
        <input type="text" id="word-q" class="hist-q" maxlength="40" placeholder="${esc(t("learn_search"))}" aria-label="${esc(t("learn_search"))}" value="${esc((S.ui.words && S.ui.words.q) || "")}">
        <div class="hist-list" id="word-list" aria-live="polite">${wordListHTML()}</div>
        <div class="btn-row"><button class="ghost" data-act="anki-export">${esc(t("ak_export"))}</button></div><div class="dim small">${esc(t("ak_hint"))}</div>
      </section>`;
  }
  // 學習統計（2.19.0）：最近 7 天
  function statsHTML() {
    const st = (S.ui.study || {}).stats;
    if (!st) return "";
    const max = Math.max(1, ...st.daily.map((d) => d[1]));
    const bars = `<div class="lst-bars" role="img" aria-label="${esc(t("lst_bars"))}">${st.daily.map((d) =>
      `<div class="lst-bar" title="${esc(d[0])} · ${d[1]}"><span style="height:${Math.round(100 * d[1] / max)}%"></span><em>${esc(d[0].slice(5))}</em></div>`).join("")}</div>`;
    return `<div class="lst-nums"><div><b>${st.new}</b><span>${esc(t("lst_new"))}</span></div><div><b>${st.reviewed}</b><span>${esc(t("lst_reviewed"))}</span></div>
      <div><b>${st.reviewed ? Math.round(100 * st.remembered / st.reviewed) : 0}%</b><span>${esc(t("lst_rate"))}</span></div><div><b>${st.sentences}</b><span>${esc(t("lst_sentences"))}</span></div></div>${bars}
      ${st.top.length ? `<div class="dim small">${esc(t("lst_top"))} ${st.top.map((x) => `<b>${esc(x.w)}</b> ×${x.seen}`).join(" · ")}</div>` : ""}`;
  }
  // 用自己的對話出題（2.19.0）
  function quizHTML() {
    const qz = S.ui.quiz;
    if (!qz) return `<div class="btn-row"><button class="primary" data-act="quiz-start">${esc(t("qz_start"))}</button></div>`;
    if (qz.few) return `<div class="note">${ICON.info}<span>${esc(t("qz_few"))}</span></div>`;
    const it = qz.items[qz.i];
    if (!it) return `<div class="note">${ICON.check}<span>${esc(t("qz_done", { n: qz.right, total: qz.items.length }))}</span></div>
      <div class="btn-row"><button class="primary" data-act="quiz-start">${esc(t("qz_again"))}</button></div>`;
    return `<div class="card-word"><div class="card-count">${qz.i + 1} / ${qz.items.length}</div>
      <div class="card-w quiz-q">${esc(it.prompt)}</div>${it.hint ? `<div class="card-ex">${esc(it.hint)}</div>` : ""}
      <div class="dim small">${esc(t(it.kind === "fill" ? "qz_fill" : "qz_meaning"))}</div>
      <div class="quiz-choices">${it.choices.map((c, i) => {
        const state = qz.picked == null ? "" : (c === it.answer ? " right" : (i === qz.picked ? " wrong" : ""));
        return `<button class="pill${state}" data-act="quiz-pick" data-n="${i}" ${qz.picked != null ? "disabled" : ""}>${esc(c)}</button>`;
      }).join("")}</div>
      ${qz.picked != null ? `<div class="btn-row"><button class="primary" data-act="quiz-next">${esc(t("qz_next"))}</button></div>` : ""}</div>`;
  }
  // 對話回放練習 + 跟讀打分（2.19.0）：挑一段以前的真實對話，一句一句聽、看、跟著念
  function practiceHTML() {
    const pr = S.ui.practice;
    if (!pr) return `<div class="btn-row"><button class="primary" data-act="practice-load">${esc(t("pr_load"))}</button></div>`;
    if (pr.error === "history_off") return `<div class="note">${ICON.info}<span>${esc(t("pr_history_off"))}</span></div>`;
    if (!pr.items.length) return `<div class="note">${ICON.info}<span>${esc(t("pr_empty"))}</span></div>`;
    const ses = pr.items[pr.s];
    if (!ses) return `<div class="hist-list">${pr.items.map((x, i) => `<button class="hist-row practice-pick" data-act="practice-open" data-n="${i}">
      <span>${esc(new Date(x.at * 1000).toLocaleString())}</span><span class="dim">${esc(t("pr_lines", { n: x.count }))}</span></button>`).join("")}</div>`;
    const line = ses.lines[pr.i];
    if (!line) return `<div class="note">${ICON.check}<span>${esc(t("pr_done"))}</span></div><div class="btn-row"><button class="ghost" data-act="practice-back">${esc(t("pr_back"))}</button></div>`;
    const sc = pr.score;
    return `<div class="card-word"><div class="card-count">${pr.i + 1} / ${ses.lines.length}</div>
      ${pr.show ? `<div class="card-w practice-line">${esc(line.original)}</div><div class="card-ex">${esc(line.translated)}</div>` : `<div class="dim">${esc(t("pr_listen"))}</div>`}
      <div class="btn-row"><button class="ghost" data-act="practice-say">${esc(t("pr_play"))}</button>
        ${pr.show ? "" : `<button class="ghost" data-act="practice-show">${esc(t("pr_show"))}</button>`}
        <button class="ghost${pr.rec ? " rec" : ""}" data-act="shadow-rec">${esc(t(pr.rec ? "sh_stop" : "sh_rec"))}</button>
        <button class="primary" data-act="practice-next">${esc(t("pr_next"))}</button></div>
      ${pr.rec ? `<div class="dim small">${esc(t("sh_recording"))}</div>` : ""}
      ${sc === null ? `<div class="dim small">${esc(t("sh_scoring"))}</div>` : ""}
      ${sc && sc.ok ? `<div class="shadow-score"><b>${sc.score}</b><span>${esc(t("sh_heard", { text: sc.heard || "—" }))}</span>${sc.missed.length ? `<span>${esc(t("sh_missed", { words: sc.missed.join(" · ") }))}</span>` : ""}</div>` : ""}
      ${sc && !sc.ok ? `<div class="note warn">${ICON.info}<span>${esc(t("sh_failed"))}</span></div>` : ""}
      <div class="btn-row"><button class="ghost small" data-act="practice-back">${esc(t("pr_back"))}</button></div></div>`;
  }
  // 收藏的整句（2.19.0）
  function sentencesHTML() {
    const items = (S.ui.study || {}).sentences || [];
    if (!items.length) return `<div class="hist-none">${esc(t("se_empty"))}</div>`;
    return `<div class="hist-list">${items.map((x) => `<div class="hist-row word-row"><div><span class="word-w">${esc(x.text)}</span>
      <div class="hist-meta">${esc(x.tr)}</div>${x.note ? `<div class="hist-meta sn-note">${esc(x.note)}</div>` : ""}</div>
      <button class="icon-btn" data-act="sentence-remove" data-sid="${esc(x.id)}" aria-label="${esc(t("se_remove"))}" title="${esc(t("se_remove"))}">${ICON.x}</button></div>`).join("")}</div>`;
  }
  async function loadStudy() {
    const r = await get("/api/study");
    if (!r || r.error) return;
    S.ui.study = r;
    paintStudy();
  }
  function paintStudy() {
    if (S.view !== "settings" || S.ui.tab !== "learn") return;
    const put = (id, title, html, hint) => { const el = $(id); if (el) el.innerHTML = `<div><h2>${esc(t(title))}</h2>${hint ? `<div class="sub">${esc(t(hint))}</div>` : ""}</div>${html}`; };
    put("stats-section", "lst_title", statsHTML());
    const body = $("practice-body");      // 「練習」（2.23.0）：出題、對話回放與跟讀合成一區，兩個分頁
    if (body) body.innerHTML = S.ui.practiceTab === "replay" ? practiceHTML() : quizHTML();
    put("sent-section", "se_title", sentencesHTML(), "se_hint");
  }
  function reviewHTML(wb) {
    const rv = S.ui.review;
    if (!rv) {
      return `<div class="setting-row"><div>${esc(wb.due ? t("learn_due", { n: wb.due }) : t(wb.count ? "learn_due_none" : "learn_empty"))}</div>
        <button class="primary" data-act="review-start" ${wb.due ? "" : "disabled"}>${esc(t("learn_review_start"))}</button></div>`;
    }
    const w = rv.items[rv.i];
    if (!w) return `<div class="note">${ICON.check}<span>${esc(t("learn_review_done", { n: rv.items.length }))}</span></div>`;
    return `<div class="card-word"><div class="card-count">${esc(t("learn_left", { n: rv.items.length - rv.i }))} · ${esc(langName(w.lang === "zh" ? "zh-TW" : w.lang))}</div>
      <div class="card-w">${esc(w.w)}</div>
      ${rv.show ? `<div class="card-m">${esc(w.meaning || t("learn_no_meaning"))}</div>${w.example ? `<div class="card-ex">${esc(w.example)}${w.example_tr ? `<br><span>${esc(w.example_tr)}</span>` : ""}</div>` : ""}
        <div class="btn-row"><button class="primary" data-act="review-answer" data-value="1">${esc(t("learn_remember"))}</button><button class="ghost" data-act="review-answer" data-value="">${esc(t("learn_forgot"))}</button></div>`
        : `<div class="btn-row"><button class="primary" data-act="review-show">${esc(t("learn_show"))}</button></div>`}</div>`;
  }
  function wordListHTML() {
    const ws = S.ui.words;
    if (!ws) return "";
    if (!ws.items.length) return `<div class="hist-none">${esc(t(ws.q ? "learn_none_found" : "learn_empty"))}</div>`;
    return ws.items.map((w) => `<div class="hist-row word-row"><div><span class="word-w">${esc(w.w)}</span>${w.hanja ? ` <span class="word-hanja">${esc(w.hanja)}</span>` : ""} <span class="word-m">${esc(w.meaning || t("learn_looking"))}</span>
      ${w.example ? `<div class="hist-meta">${esc(w.example)}</div>` : ""}</div>
      <button class="icon-btn" data-act="word-say" data-w="${esc(w.w)}" data-lang="${esc(w.lang)}" aria-label="${esc(t("wd_say", { w: w.w }))}" title="${esc(t("wd_say", { w: w.w }))}">${ICON.speaker || "🔊"}</button>
      <button class="icon-btn" data-act="word-remove" data-w="${esc(w.w)}" data-lang="${esc(w.lang)}" aria-label="${esc(t("learn_remove", { w: w.w }))}" title="${esc(t("learn_remove", { w: w.w }))}">${ICON.x}</button></div>`).join("");
  }
  let wordSeq = 0;
  async function loadWords() {
    const seq = ++wordSeq, q = S.ui.words ? S.ui.words.q : "";
    const r = await get(`/api/words?q=${encodeURIComponent(q)}`);
    if (!r || r.error || seq !== wordSeq) return;
    S.wordbook = { count: r.count, due: r.due };
    S.ui.words = { q, items: r.items.slice(0, 300) };
    if (S.view !== "settings" || S.ui.tab !== "learn") return;
    const list = $("word-list"), rv = $("review-section");
    if (list) list.innerHTML = wordListHTML();
    if (rv && !S.ui.review) rv.innerHTML = `<div><h2>${esc(t("learn_review"))}</h2></div>${reviewHTML(S.wordbook)}`;
  }
  function paintReview() {
    const rv = $("review-section");
    if (rv) rv.innerHTML = `<div><h2>${esc(t("learn_review"))}</h2></div>${reviewHTML(S.wordbook)}`;
  }
  let wordTimer = null;
  function practiceLine() {
    const pr = S.ui.practice, ses = pr && pr.items[pr.s];
    return ses ? ses.lines[pr.i] : null;
  }
  function practiceSay() {
    const line = practiceLine();
    if (line) post("/api/study", { action: "say", text: line.original, lang: line.lang }).then((r) => { if (!r || !r.ok) toast(t("wd_say_failed"), 5000, "warn"); });
  }
  // 跟讀：用瀏覽器的麥克風錄下來（最多 15 秒），送給後台辨識打分
  let shadowRec = null;
  function stopShadow() { if (shadowRec && shadowRec.state === "recording") shadowRec.stop(); }
  async function toggleShadow() {
    const pr = S.ui.practice, line = practiceLine();
    if (!pr || !line) return;
    if (pr.rec) { stopShadow(); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { toast(t("sh_no_mic"), 6000, "warn"); return; }
    const chunks = [], rec = new MediaRecorder(stream);
    shadowRec = rec;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((x) => x.stop());
      pr.rec = false; pr.score = null; paintStudy();
      const reader = new FileReader();
      reader.onload = async () => {
        const r = await post("/api/study", { action: "shadow", audio: reader.result, text: line.original, lang: line.lang });
        if (S.ui.practice === pr) { pr.score = r || { ok: false }; paintStudy(); }
      };
      reader.readAsDataURL(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
    };
    rec.start();
    pr.rec = true; pr.score = undefined; paintStudy();
    setTimeout(() => { if (shadowRec === rec) stopShadow(); }, 15000);
  }

  let histSeq = 0;
  async function loadHistory(more) {
    const q = S.ui.hist ? S.ui.hist.q : "", seq = ++histSeq;
    const offset = more && S.ui.hist ? S.ui.hist.items.length : 0;
    const r = await get(`/api/history?q=${encodeURIComponent(q)}&offset=${offset}&limit=50`);
    if (!r || r.error || seq !== histSeq) return;      // 打字打得快：只留最後一次查的結果
    S.history = { count: r.count, bytes: r.bytes };
    S.ui.hist = { q, items: more ? S.ui.hist.items.concat(r.items) : r.items, total: r.total, all: r.all, more: r.more };
    if (S.view === "settings" && S.ui.tab === "history") paintHistory();
  }
  let histTimer = null;

  // 全域快速鍵：按一下那顆鍵帽就開始等新的組合；等的時候先請背景把登記的放掉，免得按到現在那一組直接觸發
  const HOTKEYS = ["overlay", "mic", "copy", "quick", "snap", "reply", "pick", "phrase", "inplace", "private", "keys", "mark"];
  const HOTKEYS_MAIN = 5;      // 2.23.0：有預設的五組（字幕、麥克風、複製、快速輸入框、框起來翻）放在「快速鍵」；其他的預設空著，放進「更多設定」裡的「其他快速鍵」
  const comboHTML = (combo) => combo.split("+").map((k) => `<kbd>${esc(k)}</kbd>`).join("");
  function hotkeyRow(name) {
    const hk = S.hotkeys || { available: false, states: {} };
    const combo = (S.cfg.hotkeys || {})[name] || "", rec = S.ui.hotkeyRec === name, state = (hk.states || {})[name] || "off";
    const status = rec ? `<div class="hk-state">${esc(t("hk_rec_hint"))}</div>`
      : !hk.available || !combo ? ""
      : state === "taken" ? `<div class="hk-state taken">${esc(t("hk_taken"))}</div>`
      : state === "ok" ? `<div class="hk-state ok">${ICON.check}<span>${esc(t("hk_ok"))}</span></div>` : "";
    return `<div class="setting-row hotkey-row"><div><div>${esc(t("hk_" + name))}</div><div class="desc">${esc(t("hk_" + name + "_desc"))}</div>${status}</div>
      <div class="hk-keys">
        <button class="keycap${rec ? " rec" : ""}${combo ? "" : " empty"}" id="hk-${name}" data-act="hotkey-set" data-name="${name}"
          aria-label="${esc(t("hk_change", { name: t("hk_" + name), combo: combo || t("hk_none") }))}">${rec ? esc(t("hk_press")) : combo ? comboHTML(combo) : esc(t("hk_none"))}</button>
        ${combo && !rec ? `<button class="icon-btn" data-act="hotkey-clear" data-name="${name}" aria-label="${esc(t("hk_clear", { name: t("hk_" + name) }))}">${ICON.x}</button>` : `<span class="icon-btn" aria-hidden="true"></span>`}
      </div></div>`;
  }
  function hotkeysHTML() {
    const hk = S.hotkeys || { available: false, states: {} };
    return (hk.available ? "" : `<div class="note">${ICON.info}<span>${esc(t("hk_unavailable"))}</span></div>`)
      + HOTKEYS.slice(0, HOTKEYS_MAIN).map(hotkeyRow).join("")
      + `<div class="btn-row"><button class="ghost" data-act="quick-try">${esc(t("hk_try"))}</button>
          <button class="ghost" data-act="hotkey-reset">${esc(t("hk_reset"))}</button></div>`;
  }
  function moreHotkeysHTML() {
    return `<section data-kw="kw_hotkeys" data-adv><div><h2>${esc(t("hk_more_title"))}</h2></div>
      ${HOTKEYS.slice(HOTKEYS_MAIN).map(hotkeyRow).join("")}
      ${switchRow("pick_copy", t("pick_copy"), t("pick_copy_desc"))}
      <div class="btn-row"><button class="ghost" data-act="keys-card">${esc(t("keys_show"))}</button></div></section>`;
  }

  function renderKeysCard() {
    let box = $("keys-card");
    if (!box) { box = document.createElement("div"); box.id = "keys-card"; box.className = "keys-card"; box.setAttribute("role", "status"); document.body.appendChild(box); }
    const lines = S.ui.keysCard || [];
    box.innerHTML = lines.length ? `<b>${esc(t("keys_title"))}</b><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "";
    box.hidden = !lines.length;
    clearTimeout(keysTimer);
    keysTimer = setTimeout(() => { S.ui.keysCard = []; box.hidden = true; }, 10000);
  }

  // 常用句庫：事先存好常說的話，每一句已經翻成對方的語言（改了對方的語言會在背景補翻）
  function phrasebookHTML() {
    const ph = S.phrases || { items: [], max: 36 };
    const rows = ph.items.map((it) => `<div class="setting-row phrase-row"><div class="phrase-text"><div>${esc(it.text)}</div>
        <input type="text" class="phrase-tr" data-phrase-edit="${esc(it.id)}" maxlength="120" value="${esc(it.tr)}" placeholder="${esc(t("ph_translating"))}" aria-label="${esc(t("ph_edit"))}"></div>
        <button class="icon-btn" data-act="phrase-remove" data-id="${esc(it.id)}" aria-label="${esc(t("ph_remove", { text: it.text }))}" title="${esc(t("ph_remove", { text: it.text }))}">${ICON.x}</button></div>`).join("");
    return `<div class="phrase-add"><input type="text" id="phrase-new" maxlength="120" placeholder="${esc(t("ph_placeholder"))}" aria-label="${esc(t("ph_placeholder"))}">
        <button class="primary" data-act="phrase-add">${esc(t("ph_add"))}</button></div>
      ${rows || `<div class="hist-none">${esc(t("ph_empty"))}</div>`}
      ${ph.items.length ? "" : `<div class="btn-row"><button class="ghost" data-act="phrase-starters">${esc(t("ph_starters"))}</button></div>`}`;
  }
  function alertHTML() {
    return `<div class="setting-row choice"><input type="text" id="alert-words" class="hist-q" maxlength="200" data-change="alert_words" value="${esc((S.cfg.alert_words || []).join(", "))}"
        placeholder="${esc(t("al_placeholder"))}" aria-label="${esc(t("al_placeholder"))}"></div>${switchRow("alert_sound", t("al_sound"))}`;
  }
  async function phraseDo(body) {
    const r = await post("/api/phrases", body);
    if (r && r.items) S.phrases = r;
    if (r && !r.ok && body.action === "add") toast(t("ph_not_added"), 6000, "warn");
    if (S.view === "settings" && S.ui.tab === "general") { const keep = document.activeElement && document.activeElement.id; renderSettingsPage(); if (keep) { const el = $(keep); if (el) el.focus(); } }
    return r;
  }
  function hotkeyRecord(name) {      // name：開始等哪個動作的新組合；null：不等了
    if ((S.ui.hotkeyRec || null) === (name || null)) return;
    S.ui.hotkeyRec = name || null;
    post("/api/hotkeys", { pause: !!name });
    if (S.view === "settings" && S.ui.tab === "general") renderSettingsPage();
  }
  async function saveHotkey(name, combo) {
    S.ui.hotkeyRec = null;
    await post("/api/hotkeys", { pause: false });
    const r = await post("/api/config", { hotkeys: { [name]: combo } });
    if (!(r && r.ok && r.saved)) toast(t("n_save_failed", { error: why(r && r.error) }), 8000, "error", r && r.error);
    else if ((r.changed || []).includes("hotkeys")) { $("toast").hidden = true; flashSaved("#hk-" + name); }      // 沒被收下（跟別的動作撞到）就不說已儲存
    if (S.view === "settings" && S.ui.tab === "general") renderSettingsPage();
  }

  function settingsFileHTML() {      // 設定的匯出、匯入、恢復預設；做完留一份可以復原
    const b = S.settingsBackup;
    const undo = b ? `<div class="note" id="set-undo">${ICON.info}<span>${esc(t(b.reason === "import" ? "set_undo_import" : (b.reason === "reset" ? "set_undo_reset" : "set_undo_other")))}</span>
        <button data-act="set-undo">${esc(t("set_undo"))}</button><button class="ghost" data-act="set-forget">${esc(t("set_keep"))}</button></div>` : "";
    const ask = S.ui.resetAsk ? `<div class="note warn" id="set-ask">${ICON.info}<span>${esc(t("set_reset_ask"))}</span>
        <button class="danger" data-act="set-reset-yes">${esc(t("set_reset_yes"))}</button><button class="ghost" data-act="set-reset-no">${esc(t("cancel"))}</button></div>` : "";
    return `${undo}${ask}<div class="dnote">${esc(t("sf_hint"))}</div><div class="btn-row" id="set-buttons">
        <button class="ghost" data-act="set-export">${esc(t("set_export"))}</button>
        <button class="ghost" data-act="set-import">${esc(t("set_import"))}</button>
        <input type="file" id="set-file" accept=".json,application/json" hidden>
        ${S.ui.resetAsk ? "" : `<button class="ghost" data-act="set-reset">${esc(t("set_reset"))}</button>`}</div>`;
  }

  // 這一場的紀錄（2.18.0）：精華標記、通話紀錄匯出（Markdown／Word）、存成字幕檔
  function sessionHTML() {
    const marks = S.marks || [];
    const key = (S.cfg.hotkeys || {}).mark;
    const list = marks.length ? `<ul class="mark-list">${marks.map((k) => `<li><span class="mark-at">${esc(markClock(k.offset))}</span>
        <span class="mark-text">${esc(k.translated || k.original || t("mk_empty_line"))}</span>
        <button class="icon-btn" data-act="mark-remove" data-id="${k.id}" aria-label="${esc(t("mk_remove"))}">${ICON.x}</button></li>`).join("")}</ul>`
      : `<div class="dnote">${esc(key ? t("mk_none_key", { key }) : t("mk_none"))}</div>`;
    return `<section id="session-section" data-adv><div><h2>${esc(t("mk_title"))}</h2><div class="sub">${esc(t("mk_hint"))}</div></div>
      <div class="setting-row"><div><div class="desc">${esc(t("mk_desc"))}</div></div>
        <button class="ghost" data-act="mark-add">${esc(t("mk_add"))}</button></div>
      ${list}
      ${marks.length ? `<div class="btn-row"><button class="ghost" data-act="mark-clear">${esc(t("mk_clear"))}</button></div>` : ""}</section>`;
  }
  function markClock(sec) {
    const n = Math.max(0, Math.floor(Number(sec) || 0)), h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s2 = n % 60;
    const pad = (x) => String(x).padStart(2, "0");
    return h ? `${h}:${pad(m)}:${pad(s2)}` : `${pad(m)}:${pad(s2)}`;
  }
  function renderSession() {
    const el = $("session-section");
    if (el) el.outerHTML = sessionHTML();
  }
  // 對方自我介紹（2.18.0）：問要不要把這個聲音記成那個名字
  function renderVoiceNameRow() {
    const row = $("voice-name-row");
    if (!row) return;
    const ask = S.ui.voiceNameAsk;
    row.hidden = !ask;
    row.innerHTML = ask ? noticeHTML({ level: "info", text: t("vn_ask", { name: ask.name }), detail: t(ask.remember ? "vn_ask_desc" : "vn_ask_desc_once", { name: ask.name }),
      buttons: `<button class="primary" data-act="voice-name-keep">${esc(t("vn_keep", { name: ask.name }))}</button>
        <button class="ghost" data-act="voice-name-no">${esc(t("vn_no"))}</button>` }, ICON.check) : "";
  }
  // 對方講太快（2.18.0）：附一句請對方慢一點的現成句子，按一下複製
  function renderSlowRow() {
    const row = $("slow-row");
    if (!row) return;
    const tip = S.ui.slowTip;
    row.hidden = !tip;
    row.innerHTML = tip ? noticeHTML({ level: "info", text: t(tip.why === "fast" ? "sl_fast" : "sl_unclear"), detail: tip.phrase,
      buttons: `<button class="primary" data-act="slow-copy">${esc(t("copy"))}</button>
        <button class="ghost" data-act="slow-dismiss">${esc(t("dismiss"))}</button>` }, ICON.info) : "";
  }

  // 安全模式啟動（2.21.0）：這次用預設設定開的，問要不要換回原本的設定
  function renderSafeRow() {
    const row = $("safe-row");
    if (!row) return;
    row.hidden = !S.safeMode;
    row.innerHTML = S.safeMode ? noticeHTML({ level: "warn", text: t("sf_text"), detail: t("sf_desc"),
      buttons: `<button class="primary" data-act="safe-undo">${esc(t("sf_undo"))}</button>
        <button class="ghost" data-act="safe-keep">${esc(t("sf_keep"))}</button>` }, ICON.info) : "";
  }
  // 筆電省電模式（2.21.0）
  function saverHTML() {
    const sv = S.saver || {};
    const state = sv.on ? "bs_state_on" : (sv.battery === true ? "bs_state_battery" : (sv.battery === false ? "bs_state_ac" : "bs_state_none"));
    return `<section id="saver-section" data-adv><div><h2>${esc(t("bs_title"))}</h2><div class="sub">${esc(t("bs_hint"))}</div></div>
      ${switchRow("battery_saver", t("bs_switch"), t("bs_desc"))}
      <div class="dnote" id="saver-state">${esc(t(state))}</div></section>`;
  }
  // 敏感資料：遮蔽、加密（2.21.0）
  function privacyHTML() {
    const locked = ((S.history || {}).locked || 0) > 0 || !!S.wordLocked;
    return `<section id="privacy-section" data-adv><div><h2>${esc(t("rx_title"))}</h2><div class="sub">${esc(t("rx_hint"))}</div></div>
      ${switchRow("redact", t("rx_switch"), t("rx_desc"))}
      ${S.secure ? switchRow("encrypt_data", t("ec_switch"), t("ec_desc")) : `<div class="dnote">${esc(t("ec_unavailable"))}</div>`}
      ${locked ? `<div class="note warn">${ICON.info}<span>${esc(t("ec_locked"))}</span></div>` : ""}</section>`;
  }
  // 更新頻道、免安裝版（2.21.0）
  function channelHTML() {
    if (S.portable) return `<div class="fact">${ICON.info}<div><b>${esc(t("pt_title"))}</b><span>${esc(t("pt_about"))}</span></div></div>`;
    return `${choiceRow("update_channel", t("ch_title"), [["stable", t("ch_stable")], ["beta", t("ch_beta")]])}
      <div class="dnote">${esc(t(S.cfg.update_channel === "beta" ? "ch_beta_note" : "ch_desc"))}</div>`;
  }

  function generalPage() {
    return `
      <section><div><h2>${esc(t("ui_title"))}</h2><div class="sub">${esc(t("ui_hint"))}</div></div>${uiLangsHTML()}</section>
      <section><div><h2>${esc(t("trans_title"))}</h2><div class="sub">${esc(t("trans_hint"))}</div></div>${pairSelectHTML()}${S.cfg.their_auto ? autoLangsHTML() : ""}</section>
      <section><div><h2>${esc(t("theme_title"))}</h2><div class="sub">${esc(t("theme_hint"))}</div></div>${themeHTML()}</section>
      <section id="recommend-section" data-adv>${recommendHTML()}</section>
      ${saverHTML()}
      <section data-kw="kw_window"><h2>${esc(t("window_title"))}</h2>
        ${S.canWindow ? switchRow("on_top", t("on_top")) : ""}
        ${S.canWindow ? switchRow("close_to_tray", t("close_to_tray"), t("close_to_tray_desc")) : ""}
        ${switchRow("show_pronunciation", t("show_pron"))}
        ${switchRow("copy_spoken", t("copy_spoken"))}
      </section>
      <section data-kw="kw_hotkeys"><div><h2>${esc(t("hk_title"))}</h2><div class="sub">${esc(t("hk_hint"))}</div></div>${hotkeysHTML()}</section>
      ${moreHotkeysHTML()}
      <section id="phrase-section" data-adv><div><h2>${esc(t("ph_title"))}</h2><div class="sub">${esc(t("ph_hint"))}</div></div>${phrasebookHTML()}</section>
      <section data-adv><div><h2>${esc(t("al_title"))}</h2><div class="sub">${esc(t("al_hint"))}</div></div>${alertHTML()}</section>
      <section data-kw="kw_backup" data-adv><div><h2>${esc(t("set_title"))}</h2><div class="sub">${esc(t("set_hint"))}</div></div>${settingsFileHTML()}</section>
      <section data-adv><div class="btn-row"><button class="ghost" data-act="rerun-setup">${esc(t("rerun_setup"))}</button></div></section>`;
  }

  // 每一版改了什麼：用現在的介面語言，沒有那個語言就用英文
  function changesHTML(list, withVersion) {
    return list.map((v) => {
      const items = v.items[S.cfg.ui_lang] || v.items.en || v.items["zh-TW"] || [];
      return `${withVersion ? `<div class="changes-version">${esc(t("about_changes_version", { version: v.version }))}</div>` : ""}<ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
    }).join("");
  }
  function aboutChangesHTML() {
    const all = Object.keys(S.changes || {}).map((version) => ({ version, items: S.changes[version] }));
    const now = all.filter((v) => v.version === S.version), older = all.filter((v) => v.version !== S.version);
    if (!now.length && !older.length) return "";
    return `<section id="about-changes" data-titleonly><div><h2>${esc(t("about_changes_title"))}</h2><div class="sub">${esc(t("about_version", { version: S.version }))}</div></div>
        ${now.length ? `<div class="changes">${changesHTML(now, false)}</div>` : ""}
        ${older.length ? `<details class="changes-older"><summary>${esc(t("about_changes_older"))}</summary><div class="changes">${changesHTML(older, true)}</div></details>` : ""}</section>`;
  }

  // 回上一版：更新之後覺得新版有問題，可以退回去；退回之後不再問要不要更新到那一版
  function rollbackHTML() {
    const u = S.update || {}, p = u.previous;
    let html = "";
    if (u.skipped) {
      html += `<div class="note" id="up-skipped">${ICON.info}<span>${esc(t("up_skipped", { version: u.skipped }))}</span>
        <button class="ghost" data-act="update-unskip">${esc(t("up_unskip"))}</button></div>`;
    }
    if (p && S.ui.backAsk) {
      html += `<div class="note warn" id="up-back-ask">${ICON.info}<span>${esc(t("up_back_ask", { version: p.version, current: S.version }))}</span>
        <button data-act="rollback-yes">${esc(t("up_back_yes"))}</button><button class="ghost" data-act="rollback-no">${esc(t("cancel"))}</button></div>`;
    } else if (p) {
      html += `<div class="setting-row store-row" id="up-back"><div class="health-text"><div>${esc(t("up_back_row", { version: p.version }))}</div>
        <div class="desc">${esc(t("up_back_fetch"))}</div></div>
        <button class="ghost" data-act="rollback">${esc(t("up_back", { version: p.version }))}</button></div>`;
    }
    return html ? `<section id="about-update">${html}</section>` : "";
  }

  function aboutPage() {
    const fact = (icon, title, text) => `<div class="fact">${ICON[icon]}<div><b>${esc(title)}</b><span>${esc(text)}</span></div></div>`;
    return `
      <section class="about-hero">${MARK}
        <div><div class="wordmark big">${WORDMARK}</div><div class="tagline">${esc(t("tagline"))}</div>
        <div class="version">${esc(t("about_version", { version: S.version }))}</div></div>
      </section>
      <section>
        ${fact("shield", t("about_local_title"), t("about_local"))}
        ${fact("quality", t("about_engine_title"), t("about_engine"))}
        ${fact("info", t("about_update_title"), t(S.cfg.update_check ? "about_update" : "about_update_off"))}
        ${switchRow("update_check", t("update_check"), t("update_check_desc"))}
        ${channelHTML()}
      </section>
      ${rollbackHTML()}
      ${aboutChangesHTML()}`;
  }

  // 每一頁設定的內容：只是把 HTML 組出來，不會去讀資料、也不會改任何東西（搜尋會把每一頁都組一遍來找）
  function pageHTML(tab) {
    if (tab === "history") return historyPage();
    if (tab === "learn") return learnPage();
    if (tab === "health") return healthPage();
    if (tab === "storage") return storagePage();
    if (tab === "audio") return devicesHTML() + speakHTML() + voiceTuningHTML() + voiceFixHTML() + voiceHelpHTML() + chatSendHTML();
    if (tab === "quality") return qualityPage();
    if (tab === "vocab") return vocabPage();
    if (tab === "screen") return screenPage();
    if (tab === "filesubs") return filesubsPage();
    if (tab === "overlay") return overlayPage();
    if (tab === "about") return aboutPage();
    if (tab === "help") return helpPage();
    return generalPage();
  }

  function renderSettingsPage() {
    const page = $("settings-page");
    const scroll = page.scrollTop;
    const active = page.contains(document.activeElement) ? document.activeElement : null;
    const focus = !active ? "" : active.id ? "#" + active.id : active.dataset.act
      ? `[data-act="${active.dataset.act}"]` + ["key", "value", "code", "q", "tone", "id", "pack", "exe", "work"].filter((k) => active.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(active.dataset[k])}"]`).join("") : "";
    const typed = [...page.querySelectorAll("input[id]:not([type=range]):not([type=file]), textarea[id]")].map((el) => [el.id, el.value]);
    page.innerHTML = pageHTML(S.ui.tab);
    foldAdvanced(page, S.ui.tab);
    S.ui.sIndex = null;      // 畫面的內容變了：搜尋用的索引下次要找的時候再重做
    $("settings-bar").hidden = !searchable(S.ui.tab);
    if (S.ui.tab !== "about" && S.ui.tab !== "help" && S.ui.tab !== "health" && S.ui.tab !== "storage") page.insertAdjacentHTML("beforeend", `<div class="autosave">${ICON.check}<span>${esc(t("autosave"))}</span></div>`);
    typed.forEach(([id, value]) => { const el = $(id); if (el && value && !el.value) el.value = value; });
    page.scrollTop = scroll;
    const again = focus && page.querySelector(focus);
    if (again && !again.disabled) again.focus({ preventScroll: true });
    sqMark();      // 搜尋跳過來的那一區：重畫完框回去
    paintLevels();
    placeSaved();
    if (S.ui.tab === "overlay" && !S.ui.preview) refreshPreview();
  }

  // 2.22.0：每一頁先只放平常會動到的設定；標了 data-adv 的區（直播、字幕牆、統計、備份…）收進最下面的「更多設定」，
  // 按一下才展開。這一頁開著的期間記得展開過（重畫不會又收起來）。搜尋照樣找得到，跳過去的時候會自己展開（sqMark）。
  function foldAdvanced(page, tab) {
    const adv = [...page.querySelectorAll("section[data-adv]")];
    if (!adv.length) return;
    const box = document.createElement("details");
    box.className = "adv-fold";
    box.id = "adv-fold";
    box.open = !!(S.ui.advOpen || {})[tab];
    const names = adv.map(sectionTitle).filter(Boolean);
    box.innerHTML = `<summary><span class="adv-title">${esc(t("adv_more", { n: adv.length }))}</span>
      <span class="adv-names">${esc(names.join(" · "))}</span></summary><div class="adv-body"></div>`;
    const body = box.querySelector(".adv-body");
    adv.forEach((sec) => body.appendChild(sec));
    page.appendChild(box);
    box.addEventListener("toggle", () => { S.ui.advOpen = { ...(S.ui.advOpen || {}), [tab]: box.open }; });
  }

  function renderSettings() { renderRail(); renderSettingsPage(); }

  // ---------------------------------------------------------------- 設定頁最上面的搜尋框
  // 搜尋的對象是「現在畫得出來的每一頁設定」：每一頁照現在的語言組一遍，把每一區（section）的標題和字都收進來，
  // 所以以後多一頁、多一區、多一個開關，都會自己被搜得到，不用另外登記。
  // 想讓某一區多幾個同義字（例如「備份」也要找得到匯出、匯入），在那個 <section> 上加 data-kw="某個 i18n 鍵"。
  const SEARCH_SKIP = ["history", "learn", "help"];      // 對話記錄、學習、說明不是設定：不放搜尋框，也不收進搜尋
  const SEARCH_MAX = 12;
  const searchable = (tab) => !SEARCH_SKIP.includes(tab);
  const fold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();      // 大小寫、全形半形、重音符號都不計較
  function squash(el) {      // 一個元素裡的字，每一段中間補一個空格（標題和說明不會黏在一起）
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), words = [];
    while (walker.nextNode()) words.push(walker.currentNode.nodeValue.replace(/\s+/g, " ").trim());
    return words.filter(Boolean).join(" ");
  }

  function sectionTitle(sec) {      // 一區的名字：標題；沒有標題的區，用裡面第一個開關的字或第一顆按鈕的字
    const label = sec.querySelector("h2") || sec.querySelector(".setting-row > div > div") || sec.querySelector("button");
    return label ? squash(label) : "";
  }

  function pageForIndex(tab) {      // 還沒載入的資料（聲音裝置、螢幕）先用空的頂著，每一區的標題才畫得出來、搜尋得到；畫完就還回去
    const keep = { devices: S.ui.devices, screens: S.ui.screens };
    if (!S.ui.devices) S.ui.devices = { ok: true, speakers: [], microphones: [] };
    if (!S.ui.screens) S.ui.screens = { monitors: [{ left: 0, top: 0, width: 1920, height: 1080 }], monitor: 0, rect: [0, 0, 480, 160], min: [240, 110] };
    try { return pageHTML(tab); } finally { S.ui.devices = keep.devices; S.ui.screens = keep.screens; }
  }

  function settingsIndex() {
    const lang = S.cfg.ui_lang;
    if (S.ui.sIndex && S.ui.sIndex.lang === lang) return S.ui.sIndex.items;
    const tpl = document.createElement("template"), items = [];
    for (const [tab, navKey] of TABS) {
      if (!searchable(tab)) continue;
      const where = t(navKey);
      items.push({ tab, n: -1, title: where, where, fold: fold(where), titleFold: fold(where), rows: [] });      // 整頁也收進去：打「儲存空間」直接開那一頁
      tpl.innerHTML = pageForIndex(tab);
      tpl.content.querySelectorAll("option, script, style").forEach((el) => el.remove());      // 下拉選單裡一長串語言名稱不算
      tpl.content.querySelectorAll("section").forEach((sec, n) => {
        const title = sectionTitle(sec);
        if (!title) return;
        const kw = sec.dataset.kw ? t(sec.dataset.kw) : "";
        const sub = sec.querySelector(".sub");
        const rows = [...sec.querySelectorAll(".setting-row, .note, .dnote, .sub, .field, .btn-row button")].map(squash).filter(Boolean);
        const body = sec.hasAttribute("data-titleonly") ? `${title} ${sub ? squash(sub) : ""}` : squash(sec);      // 每一版改了什麼：只找標題，內文是更新紀錄，不是設定
        items.push({ tab, n, title, where, sub: sub ? squash(sub) : "", fold: fold(`${body} ${kw}`), titleFold: fold(`${title} ${kw}`), rows: rows.map((text) => ({ text, fold: fold(text) })) });
      });
    }
    S.ui.sIndex = { lang, items };
    return items;
  }

  function settingsSearch(q) {      // 每個字都要找得到（不分順序）；整頁的名字排最前面，其次是標題對得上的，最後是內文有提到的
    const tokens = fold(q).split(" ").filter(Boolean);
    if (!tokens.length) return { tokens, hits: [] };
    const hits = [];
    settingsIndex().forEach((it, at) => {
      if (!tokens.every((k) => it.fold.includes(k))) return;
      const score = (it.n < 0 ? 7 : 0) + (tokens.every((k) => it.titleFold.includes(k)) ? 6 : 0) + (it.titleFold.startsWith(tokens[0]) ? 1 : 0);
      hits.push({ it, at, score });
    });
    hits.sort((a, b) => b.score - a.score || a.at - b.at);
    return { tokens, hits: hits.map((h) => h.it) };
  }

  function sqRender() {
    const input = $("settings-q"), box = $("sq-results"), page = $("settings-page"), q = input.value.trim();
    document.querySelector(".sq-clear").hidden = !input.value;
    if (!q) { box.hidden = true; box.innerHTML = ""; page.inert = false; return; }
    const { tokens, hits } = settingsSearch(q), shown = hits.slice(0, SEARCH_MAX);
    const clip = (s) => (s.length > 90 ? s.slice(0, 88) + "…" : s);
    const snippet = (it) => {      // 標題以外對上了的那一句；標題就對上了就放這一區的說明
      if (it.n < 0) return "";
      const hit = it.rows.find((r) => tokens.every((k) => r.fold.includes(k)));
      return clip(hit ? hit.text : tokens.every((k) => it.titleFold.includes(k)) ? it.sub : "");
    };
    const item = (it) => { const sn = snippet(it); return `<li><button class="sq-item" data-act="sq-go" data-tab="${it.tab}" data-n="${it.n}">
        <span class="sq-title">${esc(it.title)}</span>
        <span class="sq-meta"><b>${esc(it.n < 0 ? t("sq_page") : it.where)}</b>${sn ? " · " + esc(sn) : ""}</span></button></li>`; };
    box.innerHTML = `<div class="sq-count" role="status">${esc(hits.length ? t("sq_count", { n: hits.length }) : "")}</div>` + (hits.length
      ? `<ul class="sq-list">${shown.map(item).join("")}</ul>${hits.length > shown.length ? `<div class="dnote">${esc(t("sq_more", { n: hits.length - shown.length }))}</div>` : ""}`
      : `<div class="hist-none">${esc(t("sq_none", { q }))}</div>`);
    box.hidden = false;
    box.scrollTop = 0;
    page.inert = true;      // 結果開著的時候，底下那一頁不能按、Tab 也不會跑進去
  }

  function sqReset() {      // 換頁、離開設定、按清除：搜尋框清掉，結果收起來
    const input = $("settings-q");
    if (!input.value && $("sq-results").hidden) return;
    input.value = "";
    sqRender();
  }

  // 搜尋跳過去：用「這一區的名字」在現在這一頁找（不用第幾區：資料還在載入的時候，畫面上的區比索引裡少）。
  // 資料載入完整頁會重畫，所以記在 S.ui.found 裡，每次重畫完再框回去；找到的第一次才捲過去、把焦點放進去。
  function sqJump(it, q) {
    const tokens = fold(q).split(" ").filter(Boolean);
    S.ui.found = { tab: it.tab, title: it.title, tokens: tokens.every((k) => it.titleFold.includes(k)) ? [] : tokens, until: Date.now() + 8000, shownAt: 0, timer: 0 };      // 標題就對上了：框整區；是內文對上的：框那一列
    sqMark();
  }

  function sqMark() {
    const f = S.ui.found;
    if (!f || f.tab !== S.ui.tab || Date.now() > f.until) return;
    const page = $("settings-page"), sec = [...page.querySelectorAll("section")].find((el) => sectionTitle(el) === f.title);
    if (!sec) return;      // 這一區還沒畫出來（資料還在載入）：等下一次重畫
    const folded = sec.closest("details.adv-fold");      // 收在「更多設定」裡：先展開，才捲得過去
    if (folded && !folded.open) { folded.open = true; S.ui.advOpen = { ...(S.ui.advOpen || {}), [f.tab]: true }; }
    const first = !f.shownAt;
    if (first) f.shownAt = Date.now();
    const age = Date.now() - f.shownAt;
    if (age > 2600) return;      // 框夠久了
    const row = f.tokens.length ? [...sec.querySelectorAll(".setting-row, .field")].find((el) => f.tokens.every((k) => fold(squash(el)).includes(k))) : null;
    const target = row || sec;
    target.classList.add("found");
    clearTimeout(f.timer);
    f.timer = setTimeout(() => page.querySelectorAll(".found").forEach((el) => el.classList.remove("found")), 2600 - age);
    if (age < 1200) {      // 剛跳過來的一秒內（包括資料載入完重畫的那一下）：把這一區的上緣對到最上面；那一列會掉出畫面就改成讓它剛好看得到
      const box = page.getBoundingClientRect(), sticky = page.querySelector(".ov-preview");      // 浮動留言那一頁有一張預覽圖：捲過它之後會黏在最上面，目標在它後面就要多讓開
      const cover = sticky && (sticky.compareDocumentPosition(sec) & Node.DOCUMENT_POSITION_FOLLOWING) ? (parseFloat(getComputedStyle(page).paddingTop) || 0) + sticky.offsetHeight + 18 : 16;      // 黏住的時候它離上緣還有一個內距
      let delta = sec.getBoundingClientRect().top - (box.top + cover);
      if (row && row.getBoundingClientRect().bottom - delta > box.bottom - 24) delta = row.getBoundingClientRect().bottom - (box.bottom - 24);
      page.scrollTop += delta;
    }
    if (first) {
      const control = [...target.querySelectorAll(FOCUSABLE)].find(canFocus)
        || [...page.querySelectorAll(FOCUSABLE)].find((el) => canFocus(el) && (target.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));      // 這一區只有字：停在後面第一個可以按的東西，免得焦點掉回最上面
      if (control) control.focus({ preventScroll: true });
    }
  }

  function openTab(tab) {
    const wasAudio = S.ui.tab === "audio";
    sqReset();
    S.ui.found = null;
    S.ui.tab = tab;
    renderSettings();
    renderOverlay();      // 出錯畫面的蓋板在「回報問題」那一頁會收起來，離開那一頁要再蓋回去
    const page = $("settings-page");
    page.scrollTop = 0;
    page.classList.remove("in"); void page.offsetWidth; page.classList.add("in");      // 換頁的淡入
    tabOpened();
    if (tab === "overlay") refreshPreview();
    else if (wasAudio) post("/api/meters", { on: false });
  }

  // ---------------------------------------------------------------- 第一次設定

  function downloadLine() {
    const d = S.detail || {};
    return t("dl_progress", { name: t("dl_" + (d.key || "model")), done: d.done_mb || 0, total: d.total_mb || 0 });
  }

  function renderWizardStrip() {
    const el = $("wizard-dl");
    if (S.view !== "wizard") { el.hidden = true; return; }
    if (S.phase === "downloading") {
      el.hidden = false;
      el.innerHTML = `<div class="line"><b>${esc(t("dl_title"))}</b><span>${esc(downloadLine())}</span></div>
        <div class="bar"><span style="width:${percent()}%"></span></div>`;
    } else if (S.phase === "need_download") {
      el.hidden = false;
      el.innerHTML = `<div class="line"><b${S.detail.error ? ` title="${esc(S.detail.error)}"` : ""}>${esc(S.detail.error ? t("dl_error", { error: why(S.detail.error) }) : t("dl_need", { gb: gb(S.detail.total_mb) }))}</b>
        <button class="link" data-act="download">${esc(S.detail.error ? t("retry") : t("dl_start"))}</button></div>`;
    } else if (S.phase === "loading" || S.phase === "starting") {
      el.hidden = false;
      el.innerHTML = `<div class="line"><b>${esc(t("st_" + S.phase))}</b></div>`;
    } else {
      el.hidden = true;
    }
  }

  // 第一次開啟（2.23.0）：一頁只問一件事，總共三頁。1 跟誰聊（對方的語言）、2 要翻什麼（按「開始翻譯」要開哪幾個）、
  // 3 試一下（只出現第 2 頁選了的：聲音裝置、麥克風、框聊天區）。介面語言照 Windows，其他全用預設；翻譯模型在背景下載。
  const WZ_TOP = ["ko", "en", "ja", "zh-TW"];
  function wzPage1() {
    const mine = S.cfg.my_lang;
    const all = PAIR_LANGS.filter((c) => c !== mine);
    const top = WZ_TOP.filter((c) => c !== mine && !(isChinese(c) && isChinese(mine))).slice(0, 3);
    const shown = S.ui.wzMore ? all : top.concat(!S.cfg.their_auto && all.indexOf(S.cfg.their_lang) >= 0 && top.indexOf(S.cfg.their_lang) < 0 ? [S.cfg.their_lang] : []);
    const opt = (c) => `<button class="wz-opt" data-act="wz-their" data-code="${c}" aria-pressed="${!S.cfg.their_auto && S.cfg.their_lang === c}"><span>${esc(langName(c))}</span></button>`;
    return `<div class="wz-step">${esc(t("wz_of", { n: 1 }))}</div>
      <h1 class="wz-q">${esc(t("wz_q_lang"))}</h1><div class="lead">${esc(t("wz_q_lang_sub"))}</div>
      <div class="wz-opts">${shown.map(opt).join("")}
        <button class="wz-opt" data-act="wz-their" data-code="auto" aria-pressed="${!!S.cfg.their_auto}"><span>${esc(t("auto_detect"))}</span></button></div>
      ${S.ui.wzMore ? "" : `<button class="link" data-act="wz-more">${esc(t("wz_more_langs", { n: PAIR_LANGS.length }))}</button>`}
      <div class="wz-mine"><label for="sel-my" class="dim small">${esc(t("wz_my_lang"))}</label>
        <select id="sel-my" data-change="my_lang">${PAIR_LANGS.map((c) => `<option value="${c}" ${c === mine ? "selected" : ""}>${esc(langName(c))}</option>`).join("")}</select></div>`;
  }
  function wzPage2() {
    const want = S.cfg.start_sources || {};
    return `<div class="wz-step">${esc(t("wz_of", { n: 2 }))}</div>
      <h1 class="wz-q">${esc(t("wz_q_what"))}</h1><div class="lead">${esc(t("wz_q_what_sub"))}</div>
      <div class="wz-opts">${RUN_KEYS.map((k) => `<button class="wz-opt" data-act="wz-src" data-key="${k}" aria-pressed="${!!want[k]}">
        ${ICON[k] || ""}<span><b>${esc(t("wz_src_" + k))}</b><small>${esc(t("wz_src_" + k + "_d"))}</small></span><i class="wz-check" aria-hidden="true">${ICON.check}</i></button>`).join("")}</div>`;
  }
  function wzPage3() {
    const want = S.cfg.start_sources || {};
    const groups = [];
    if (want.listen) groups.push("speakers");
    if (want.mic) groups.push("microphones");
    const r = regions()[0];
    return `<div class="wz-step">${esc(t("wz_of", { n: 3 }))}</div>
      <h1 class="wz-q">${esc(t("wz_q_ready"))}</h1><div class="lead">${esc(t("wz_ready_sub"))}</div>
      ${groups.length ? devicesHTML(groups) : ""}
      ${want.screen ? `<section><div><h2>${esc(t("wz_src_screen"))}</h2><div class="sub">${esc(t("wz_screen_tip"))}</div></div>
        ${r ? `<div class="note">${ICON.check}<span>${esc(t("wz_region_ok", { w: r.width, h: r.height }))}</span></div>` : ""}
        <div class="btn-row"><button class="${r ? "ghost" : "primary"}" data-act="wz-region">${ICON.frame}${esc(r ? t("wz_region_again") : t("wz_region_go"))}</button></div></section>` : ""}`;
  }

  function renderWizard() {
    const el = $("wizard");
    const n = S.ui.wz = Math.max(1, Math.min(3, S.ui.wz || 1));
    const body = n === 1 ? wzPage1() : (n === 2 ? wzPage2() : wzPage3());
    const none = n === 2 && !RUN_KEYS.some((k) => (S.cfg.start_sources || {})[k]);
    el.innerHTML = `<div class="wz-body wz-page">${body}</div>
      <div class="wz-foot">
        <div class="wz-dots" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>
        <div class="wz-btns">${n > 1 ? `<button class="ghost" data-act="wz-prev">${esc(t("wz_prev"))}</button>` : ""}
          ${n < 3 ? `<button class="primary big" data-act="wz-next" ${none ? "disabled" : ""}>${esc(t("wz_next"))}</button>`
            : `<button class="primary big" data-act="wz-finish">${esc(t("wz_finish"))}</button>`}</div>
      </div>`;
    renderWizardStrip();
    paintLevels();
  }

  function wizardGo(step) {
    const was = S.ui.wz;
    S.ui.wz = Math.max(1, Math.min(3, step));
    if (was === 1 && S.ui.wz > 1 && S.phase === "need_download") post("/api/download");      // 翻譯模型在背景下載，不用等
    const held = $("wizard").contains(document.activeElement) && (document.activeElement.dataset.act || "wz-next");
    renderWizard();
    $("wizard").scrollTop = 0;
    const same = held && $("wizard").querySelector(`.wz-foot [data-act="${held}"]`);      // 用鍵盤一路按「下一步」或「上一步」：焦點留在同一顆上，沒有了就停在主要的按鈕
    const main = same && !same.disabled ? same : $("wizard").querySelector(".wz-foot .primary");
    if (held && main && !main.disabled) main.focus({ preventScroll: true });
    const want = S.cfg.start_sources || {};
    if (S.ui.wz === 3 && (want.listen || want.mic)) openDevices();
    else if (was === 3) post("/api/meters", { on: false });
  }

  // ---------------------------------------------------------------- 蓋板

  // 「有新版本」的詢問：開啟時的詢問，和程式開著的時候畫面上小小的提醒按了「看看改了什麼」之後，都是這一張
  function updateAskHTML(d) {
    const notes = d.notes || [];
    return `<h2>${esc(t("up_ask_title", { version: d.version }))}</h2><p>${esc(t("up_ask_text"))}${d.size ? " " + esc(t("up_size", { size: sizeText(d.size) })) : ""}</p>
      ${notes.length ? `<div class="changes" id="up-notes" tabindex="0" role="group" aria-label="${esc(t("up_notes_title"))}"><b>${esc(t("up_notes_title"))}</b>${changesHTML(notes, notes.length > 1)}</div>` : `<div class="note" id="up-notes-missing">${ICON.info}<span>${esc(t("up_notes_missing"))}</span></div>`}
      <div class="btn-row center"><button class="primary" data-act="update-now">${esc(t("up_now"))}</button>
      <button class="ghost" data-act="update-later">${esc(t("up_later"))}</button></div>`;
  }

  // 程式一直開著的時候查到新版本：主畫面上方一條小小的提醒（不擋住任何東西），按了才看這一版改了什麼、才決定要不要更新
  function renderUpdateBanner() {
    const el = $("up-banner"), o = S.updateOffer;
    const show = !!(o && o.version) && S.phase === "ready" && S.view === "main";
    el.hidden = !show;
    el.innerHTML = show ? `${ICON.up}<span>${esc(t("up_ask_title", { version: o.version }))}</span>
      <button class="ghost" data-act="up-review">${esc(t("up_review"))}</button>
      <button class="icon-btn" data-act="update-later" aria-label="${esc(t("close"))}" title="${esc(t("close"))}">${ICON.x}</button>` : "";
  }

  function renderOverlay() {
    const el = $("overlay");
    const d = S.detail || {};
    let html = "", wide = false;      // wide：有一長串「這一版改了什麼」要放的時候，蓋板寬一點
    if (S.phase === "updating") {
      const text = d.step === "downloading" ? t("up_downloading", { version: d.version, percent: d.percent || 0 })
        : (d.step === "installing" ? t("up_installing", { version: d.version }) : t("up_checking"));
      if (d.step === "ask") {
        wide = (d.notes || []).length > 0;
        html = updateAskHTML(d);
      } else {
        const title = d.back ? t("up_back_title") : t("st_updating");
        const line = !d.back ? text : d.step === "downloading" ? t("up_back_downloading", { version: d.version, percent: d.percent || 0 }) : t("up_back_installing", { version: d.version });
        html = `<div class="spinner"></div><h2>${esc(title)}</h2><p>${esc(line)}</p>` +
          (d.step === "downloading" ? `<div class="bar"><span style="width:${d.percent || 0}%"></span></div>
            <div class="btn-row center"><button class="ghost" data-act="update-cancel">${esc(t("cancel"))}</button></div>` : "");
      }
    } else if (S.phase === "error" && !(S.view === "settings" && S.ui.tab === "health")) {      // 在「回報問題」那一頁時蓋板先收起來，才按得到那一頁
      html = `<h2>${esc(t("err_title"))}</h2><p>${esc(d.code ? t("err_" + d.code) : t("err_unknown"))}</p>${rawFold("engine", d.message)}` +
        (d.log ? `<p>${esc(t("err_log", { path: d.log }))}</p>` : "") +
        `<div class="btn-row center"><button class="primary" data-act="retry">${esc(t("retry"))}</button>
          <button class="ghost" data-act="err-report">${esc(t("rep_title"))}</button>
          ${d.log ? `<button class="ghost" data-act="err-logs">${esc(t("sto_open"))}</button>` : ""}</div>`;
    } else if (S.view !== "wizard" && S.phase === "need_download") {
      html = `<h2>${esc(t("st_need_download"))}</h2><p>${esc(d.error ? t("dl_error", { error: why(d.error) }) : t("dl_need", { gb: gb(d.total_mb) }))}</p>${rawFold("download", d.error)}
        <button class="primary" data-act="download">${esc(d.error ? t("retry") : t("dl_start"))}</button>` +
        (S.cfg.quality !== "standard" && S.mode.quality === "high" ? `<button class="link" data-act="quality" data-q="standard">${esc(t("q_standard"))}</button>` : "");
    } else if (S.view !== "wizard" && S.phase === "downloading") {
      html = `<h2>${esc(t("dl_title"))}</h2><p>${esc(downloadLine())}</p><div class="bar"><span style="width:${percent()}%"></span></div>`;
    } else if (S.view !== "wizard" && S.phase === "ready" && S.ui.upReview && S.updateOffer) {      // 提醒上按了「看看改了什麼」
      wide = (S.updateOffer.notes || []).length > 0;
      html = updateAskHTML(S.updateOffer);
    } else if (S.view !== "wizard" && S.phase === "ready" && (S.whatsNew || []).length) {      // 更新（或重新安裝）完第一次開：這一版和跳過的每一版改了什麼，按「知道了」才關
      wide = true;
      html = `<h2>${esc(t("wn_title", { version: S.version }))}</h2><p>${esc(t("wn_text"))}</p>
        <div class="changes" id="wn-notes" tabindex="0" role="group" aria-label="${esc(t("up_notes_title"))}">${changesHTML(S.whatsNew, S.whatsNew.length > 1)}</div>
        <div class="btn-row center"><button class="primary" id="wn-done" data-act="wn-done">${esc(t("wn_done"))}</button></div>`;
    }
    el.hidden = !html;
    el.innerHTML = html ? `<div class="panel${wide ? " wide" : ""}" role="alertdialog" aria-modal="true">${html}</div>` : "";
    ["rail", "view-main", "view-settings", "view-wizard"].forEach((id) => { $(id).inert = !!html; });      // 蓋板開著：底下的不能按，Tab 也不會跑到底下
  }

  // ---------------------------------------------------------------- 畫面切換

  function showView(view) {
    S.view = view;
    app.dataset.view = view;
    if (view !== "settings") sqReset();
    renderRail();
    if (view === "settings") { renderSettingsPage(); tabOpened(); }
    if (view === "wizard") renderWizard();
    renderOverlay();
    renderUpdateBanner();
  }

  function setView(view) {
    showView(view);
    post("/api/view", { view });
  }

  function renderMicViews() {
    renderMicRow();
    if (S.view === "settings" && S.ui.tab === "audio") renderSettingsPage();
  }

  function renderAll() {
    applyTheme();
    applyI18n();
    renderStatus();
    renderLangs();
    renderRecord();
    renderSources();
    renderMessages();
    renderRail();
    if (S.view === "settings") renderSettingsPage();
    if (S.view === "wizard") renderWizard();
    renderOverlay();
    renderUpdateBanner();
    renderOverlayState();
  }

  // ---------------------------------------------------------------- 按鈕

  const actions = {
    view: (el) => setView(el.dataset.view),
    "toggle-langs": () => { S.ui.langOpen = !S.ui.langOpen; renderLangs(); },
    "set-lang": (el) => saveCfg(el.dataset.side === "their_lang"
      ? { their_lang: el.dataset.code, their_auto: false } : { [el.dataset.side]: el.dataset.code }),
    "set-auto": () => saveCfg({ their_auto: true }),
    // 2.23.0：主畫面的大按鈕、模式選單、提示
    run: async () => {
      const r = await post("/api/run", { on: !running() });
      if (r && r.ok && r.need_region) toast(t("scen_need_region", { name: modeLabel() }), 6000);
      else if (r && !r.ok && r.error === "nothing") { S.ui.runPick = true; renderRun(); }
    },
    "run-pick-open": () => { S.ui.runPick = !S.ui.runPick; renderRun(); },
    "run-pick": (el) => saveCfg({ start_sources: Object.assign({}, S.cfg.start_sources || {}, { [el.dataset.key]: !(S.cfg.start_sources || {})[el.dataset.key] }) }, "start_sources"),
    "run-cards": () => { S.ui.runCards = !S.ui.runCards; renderRun(); },
    "mode-menu": () => { S.ui.modeOpen = !S.ui.modeOpen; renderMode(); if (S.ui.modeOpen) { const first = document.querySelector('#mode-menu [aria-pressed="true"]') || document.querySelector("#mode-menu .mode-item"); if (first) first.focus(); } },
    "mode-apply": async (el) => {
      const name = el.dataset.name;
      S.ui.modeOpen = false; renderMode();
      const r = await post("/api/mode", { action: "apply", name });
      if (r && r.ok) toast(t(r.need_region ? "scen_need_region" : "scen_done", { name: MODES.indexOf(name) >= 0 ? t("scen_" + name) : name }), 5000);
    },
    "mode-save": async () => {
      const input = $("mode-name"), name = input ? input.value.trim() : "";
      const r = await post("/api/mode", { action: "save", name });
      if (r && r.ok) { S.profiles = r.names; S.ui.modeOpen = false; renderMode(); toast(t("pf_saved", { name }), 4000); }
      else toast(t(r && r.error === "full" ? "pf_full" : "pf_name_needed"), 5000, "warn");
    },
    "mode-remove": async (el) => { const r = await post("/api/mode", { action: "remove", name: el.dataset.name }); if (r && r.ok) { S.profiles = r.names; renderMode(); } },
    "open-settings": () => { S.ui.modeOpen = false; setView("settings"); },
    "hint-ok": (el) => { S.cfg.hints_seen = (S.cfg.hints_seen || []).concat([el.dataset.name]); S.ui.hint = null; renderHint(); post("/api/hint", { name: el.dataset.name }); },
    "auto-lang": (el) => {      // 候選語言：沒選過 = 全部；全部選回來就存成「沒選過」；至少留一種別的語言，不然就沒有東西可以偵測了
      const mine = familyOf(S.cfg.my_lang), theirs = familyOf(S.cfg.their_lang), f = el.dataset.family;
      const now = (S.cfg.auto_langs || []).length ? S.cfg.auto_langs : AUTO_FAMILIES;
      const next = now.includes(f) ? now.filter((x) => x !== f) : now.concat(f);
      if (!next.some((x) => x !== mine && x !== theirs)) return;
      saveCfg({ auto_langs: AUTO_FAMILIES.every((x) => next.includes(x) || x === mine || x === theirs) ? [] : next });
    },
    source: (el) => {
      const key = el.dataset.key;
      post("/api/source", { key, on: !(S.sources[key] || {}).on });
    },
    // 主畫面和「還沒框過」的按鈕：框好就開始讀；設定頁裡各區域的「重新框選」：只換位置，開關不動
    region: (el) => post("/api/region", { enable: !el.dataset.keep, id: el.dataset.id || undefined }),
    "region-add": () => post("/api/region", { enable: false, new: true }),
    "region-story": (el) => saveRegions(regions().map((r) => (r.id === el.dataset.id ? Object.assign({}, r, { story: !r.story }) : r)), "#region-" + el.dataset.id),
    "region-comic": (el) => saveRegions(regions().map((r) => (r.id === el.dataset.id ? Object.assign({}, r, { comic: !r.comic }) : r)), "#region-" + el.dataset.id),
    "region-on": (el) => saveRegions(regions().map((r) => (r.id === el.dataset.id ? Object.assign({}, r, { on: !r.on }) : r)), "#region-" + el.dataset.id),
    "region-remove": (el) => saveRegions(regions().filter((r) => r.id !== el.dataset.id), "#regions-section"),
    clear: () => post("/api/clear"),
    fix: (el) => {
      const id = Number(el.dataset.id);
      const m = S.messages.find((x) => x.id === id);
      const slot = $("m-" + id) && $("m-" + id).querySelector(".fixslot");
      if (!m || !slot) return;
      if (slot.innerHTML) { slot.innerHTML = ""; return; }
      document.querySelectorAll(".fixslot").forEach((s) => { s.innerHTML = ""; });
      slot.innerHTML = fixHTML(m);
      slot.scrollIntoView({ block: "nearest" });
      const first = slot.querySelector("input, textarea");
      if (first) first.focus({ preventScroll: true });
    },
    "fix-word": (el) => {
      const input = el.closest(".fix").querySelector(".fix-src");
      input.value = el.dataset.word;
      el.closest(".fix").querySelector(".fix-dst").focus();
    },
    "fix-save": async (el) => {
      const box = el.closest(".fix");
      const src = box.querySelector(".fix-src").value.trim();
      const dst = box.querySelector(".fix-dst").value.trim();
      if (!src || !dst) { (src ? box.querySelector(".fix-dst") : box.querySelector(".fix-src")).focus(); return; }
      const r = await post("/api/fix", { id: Number(el.dataset.id), src, dst });
      if (r.ok) { box.parentElement.innerHTML = ""; toast(t("n_saved")); }
    },
    "edit-save": async (el) => {
      const box = el.closest(".fix");
      const input = box.querySelector(".edit-src");
      const text = input.value.trim();
      const m = S.messages.find((x) => x.id === Number(el.dataset.id));
      if (!text || (m && text === m.original)) { input.focus(); return; }
      const r = await post("/api/edit", { id: Number(el.dataset.id), text });
      if (r.ok) box.parentElement.innerHTML = "";
    },
    "teach-save": async (el) => {
      const box = el.closest(".fix");
      const input = box.querySelector(".teach-dst");
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      const r = await post("/api/teach", { id: Number(el.dataset.id), text });
      if (r.ok) { box.parentElement.innerHTML = ""; toast(t("n_taught")); }
    },
    again: (el) => post("/api/again", { id: Number(el.dataset.id) }),
    copy: async (el) => { const r = await post("/api/copy", { id: Number(el.dataset.id) }); if (r.ok) toast(t("copied"), 1600); },
    tab: (el) => openTab(el.dataset.tab),
    "try-one": () => { const say = $("say"); say.value = t("say_placeholder").replace(/^[^：:]*[：:]\s*/, ""); say.focus(); },
    nav: (el) => {
      const to = el.dataset.to;
      if (to === "main") {
        if (S.view === "settings" && S.ui.tab === "audio") post("/api/meters", { on: false });
        if (S.view !== "main") setView("main");
      } else if (S.view === "settings") openTab(to);
      else { S.ui.tab = to; setView("settings"); }
    },
    device: (el) => {
      const key = el.dataset.key;
      saveCfg(key === "speaker"
        ? { speaker_device: el.dataset.id, speaker_name: el.dataset.name }
        : { mic_device: el.dataset.id, mic_name: el.dataset.name });
    },
    quality: (el) => saveCfg({ quality: el.dataset.q }),
    tone: (el) => saveCfg({ tone: el.dataset.tone }),
    "tone-keep": (el) => saveCfg({ tone_keep: !!el.dataset.value }),
    "speak-test": () => post("/api/speak", { action: "test" }),
    replies: async (el) => {
      const r = await post("/api/replies", { id: Number(el.dataset.id) });
      if (!r || !r.ok) toast(t(r && r.error === "not_ready" ? "n_not_ready" : (r && r.error === "busy" ? "reply_busy" : "reply_none")), 6000, "info");
    },
    "replies-close": () => { S.replies = Object.assign({}, S.replies, { closed: true }); renderMessages(); },
    "reply-copy": async (el) => {
      const it = ((S.replies || {}).items || [])[Number(el.dataset.n)];
      if (!it) return;
      const r = await post("/api/replies", { action: "copy", text: it.text });
      if (r && r.ok) { S.ui.replyCopied = Number(el.dataset.n); renderMessages(); setTimeout(() => { S.ui.replyCopied = null; renderMessages(); }, 2500); }
    },
    "word-add": async (el) => {
      const w = (S.words[Number(el.dataset.id)] || [])[Number(el.dataset.n)];
      if (!w) return;
      const r = await post("/api/words", { action: "add", w: w.w, lang: w.lang, meaning: w.meaning, id: Number(el.dataset.id) });
      if (r && r.ok) { S.ui.wordSaved = Object.assign(S.ui.wordSaved || {}, { [wordKey(w)]: true }); upsertMessage(S.messages.find((m) => m.id === Number(el.dataset.id)) || { id: 0 }); }
    },
    "word-know": async (el) => {
      const w = (S.words[Number(el.dataset.id)] || [])[Number(el.dataset.n)];
      if (w) await post("/api/words", { action: "know", w: w.w, lang: w.lang });
    },
    "word-pick": async () => {      // 在字幕上選取一段字，按浮出來的「收進單字本」
      const pick = S.ui.pick;
      hidePick();
      if (!pick) return;
      const r = await post("/api/words", { action: "add", w: pick.w, lang: pick.lang, id: pick.id });
      toast(r && r.ok ? t("learn_added", { w: pick.w }) : t(r && r.error === "not_ready" ? "n_not_ready" : "learn_add_failed"), 4200, r && r.ok ? "info" : "warn");
    },
    "rc-apply": async () => {
      const r = await post("/api/recommend");
      if (r && r.ok) { S.ui.recommend = r; S.settingsBackup = r.backup || S.settingsBackup; paintRecommend(); toast(t("rc_applied"), 6000); }
    },
    "tl-open": (el) => { const tl = S.ui.timeline; if (tl) { tl.open = tl.open === el.dataset.id ? null : el.dataset.id; paintTimeline(); } },
    "word-say": async (el) => { const r = await post("/api/words", { action: "say", w: el.dataset.w, lang: el.dataset.lang }); if (!r || !r.ok) toast(t("wd_say_failed"), 5000, "warn"); },
    "reveal": (el) => { S.ui.revealed = Object.assign(S.ui.revealed || {}, { [el.dataset.id]: true }); upsertMessage(S.messages.find((m) => m.id === Number(el.dataset.id)) || { id: 0 }); },
    "explain": async (el) => {
      const id = Number(el.dataset.id);
      S.explain = Object.assign(S.explain || {}, { [id]: null });
      upsertMessage(S.messages.find((m) => m.id === id) || { id: 0 });
      const r = await post("/api/study", { action: "explain", id });
      if (!r || !r.ok) { delete S.explain[id]; upsertMessage(S.messages.find((m) => m.id === id) || { id: 0 }); toast(t(r && r.error === "not_ready" ? "n_not_ready" : "ex_none"), 5000, "warn"); }
    },
    "sentence-save": async (el) => {
      const id = Number(el.dataset.id);
      const r = await post("/api/study", { action: "save", id });
      if (r && r.ok) { S.ui.sentSaved = Object.assign(S.ui.sentSaved || {}, { [id]: true }); S.ui.study = r; upsertMessage(S.messages.find((m) => m.id === id) || { id: 0 }); toast(t("se_saved"), 3000); }
    },
    "sentence-remove": async (el) => { const r = await post("/api/study", { action: "remove", sid: el.dataset.sid }); if (r && r.ok) { S.ui.study = r; paintStudy(); } },
    "anki-export": async () => {
      const r = await post("/api/study", { action: "anki" });
      toast(r && r.ok ? t("ak_saved", { name: r.name, count: r.count }) : t(r && r.error === "empty" ? "ak_empty" : "ak_failed"), 8000, r && r.ok ? "info" : "warn");
    },
    "practice-tab": (el) => {
      S.ui.practiceTab = el.dataset.value === "replay" ? "replay" : "quiz";
      const sec = $("practice-section");
      if (sec) { sec.querySelectorAll('[data-act="practice-tab"]').forEach((b) => { const on = b.dataset.value === S.ui.practiceTab; b.setAttribute("aria-selected", on); b.setAttribute("aria-pressed", on); });
        sec.querySelector(".sub").textContent = t(S.ui.practiceTab === "replay" ? "pr_hint" : "qz_hint"); }
      paintStudy();
    },
    "quiz-start": async () => {
      const r = await post("/api/study", { action: "quiz", n: 10 });
      S.ui.quiz = r && r.ok ? { items: r.items, i: 0, picked: null, right: 0 } : { few: true, items: [] };
      paintStudy();
    },
    "quiz-pick": (el) => {
      const qz = S.ui.quiz, it = qz && qz.items[qz.i];
      if (!it || qz.picked != null) return;
      qz.picked = Number(el.dataset.n);
      if (it.choices[qz.picked] === it.answer) qz.right += 1;
      paintStudy();
    },
    "quiz-next": () => { const qz = S.ui.quiz; if (qz) { qz.i += 1; qz.picked = null; paintStudy(); if (qz.i >= qz.items.length) loadStudy(); } },
    "practice-load": async () => {
      const r = await get("/api/practice");
      S.ui.practice = { items: (r && r.items) || [], error: (r && r.error) || "", s: -1, i: 0, show: false, score: undefined, rec: false };
      paintStudy();
    },
    "practice-open": (el) => { const pr = S.ui.practice; if (pr) { Object.assign(pr, { s: Number(el.dataset.n), i: 0, show: false, score: undefined }); paintStudy(); practiceSay(); } },
    "practice-back": () => { const pr = S.ui.practice; if (pr) { stopShadow(); Object.assign(pr, { s: -1, i: 0, show: false, score: undefined }); paintStudy(); } },
    "practice-show": () => { const pr = S.ui.practice; if (pr) { pr.show = true; paintStudy(); } },
    "practice-next": () => { const pr = S.ui.practice; if (pr) { stopShadow(); Object.assign(pr, { i: pr.i + 1, show: false, score: undefined }); paintStudy(); practiceSay(); } },
    "practice-say": () => practiceSay(),
    "shadow-rec": () => toggleShadow(),
    "word-remove": async (el) => { const r = await post("/api/words", { action: "remove", w: el.dataset.w, lang: el.dataset.lang }); if (r && r.ok) loadWords(); },
    "review-start": async () => {
      const r = await get("/api/words?review=1");
      if (!r || !r.items || !r.items.length) return;
      S.ui.review = { items: r.items.slice(0, 30), i: 0, show: false };
      paintReview();
    },
    "review-show": () => { if (S.ui.review) { S.ui.review.show = true; paintReview(); } },
    "review-answer": async (el) => {
      const rv = S.ui.review, w = rv && rv.items[rv.i];
      if (!w) return;
      rv.i += 1; rv.show = false;
      paintReview();
      await post("/api/words", { action: "review", w: w.w, lang: w.lang, remembered: !!el.dataset.value });
      if (rv.i >= rv.items.length) setTimeout(() => { if (S.ui.review === rv) { S.ui.review = null; loadWords(); } }, 2500);
    },
    "recap-now": async () => {
      const r = await post("/api/recaps", { action: "now" });
      if (r && !r.ok) toast(t(r.error === "not_ready" ? "n_not_ready" : (r.error === "busy" ? "recap_thinking" : "recap_nothing")), 6000, "info");
    },
    "recap-remove": async (el) => { const r = await post("/api/recaps", { action: "remove", id: el.dataset.id }); if (r && r.ok) loadRecaps(); },
    "stream-copy": async () => {
      const r = await post("/api/stream", { action: "copy" });
      if (r && r.ok) { S.ui.streamCopied = true; if (S.view === "settings" && S.ui.tab === "overlay") renderSettingsPage(); setTimeout(() => { S.ui.streamCopied = false; }, 3000); }
    },
    app: (el) => {      // 勾或取消一個程式
      const exe = el.dataset.exe, now = (S.cfg.listen_apps || []).slice();
      const has = now.some((c) => c.toLowerCase() === exe.toLowerCase());
      saveCfg({ listen_apps: has ? now.filter((c) => c.toLowerCase() !== exe.toLowerCase()) : now.concat(exe) }, "#" + el.id).then(loadApps);
    },
    "apps-clear": () => saveCfg({ listen_apps: [] }, "#apps-section").then(loadApps),
    "apps-refresh": () => loadApps(),
    "sgpu-download": () => post("/api/speech_gpu", { download: true }),
    "sgpu-cancel": () => post("/api/speech_gpu", { cancel: true }),
    "spk-retry": () => post("/api/speakers", { action: "retry" }),
    "spk-forget": async () => { const r = await post("/api/speakers", { action: "forget" }); if (r && r.ok) toast(t((S.speakers || {}).remember ? "spk_forgot_kept" : "spk_forgot"), 4200); },
    "spk-open": () => { S.ui.tab = "audio"; setView("settings"); setTimeout(() => { const el = document.querySelector('[data-key="tell_speakers"]'); if (el) el.scrollIntoView({ block: "center" }); }, 60); },
    "lib-export": async () => {
      const r = await post("/api/library", { export: true });
      toast(r.ok ? t("lib_exported", r) : t("lib_export_failed", { error: why(r.error) }), 9000, r.ok ? "info" : "warn", r.ok ? "" : r.error);
    },
    "lib-import": () => { const f = $("lib-file"); f.value = ""; f.click(); },
    "mem-range": (el) => { S.ui.memRange = el.dataset.value; renderSettingsPage(); const b = document.querySelector(`[data-act="mem-range"][data-value="${el.dataset.value}"]`); if (b) b.focus(); },
    "mem-with-mine": () => { S.ui.memWithMine = !S.ui.memWithMine; renderSettingsPage(); const b = document.querySelector('[data-act="mem-with-mine"]'); if (b) b.focus(); },
    "mem-export": async () => {
      const r = await post("/api/memory", { action: "export", range: S.ui.memRange || "2h", with_mine: !!S.ui.memWithMine });
      toast(r.ok ? t("mem_exported", r) : (r.error === "empty" ? t("mem_export_empty") : t("lib_export_failed", { error: why(r.error) })), 9000, r.ok ? "info" : "warn", r.ok || r.error === "empty" ? "" : r.error);
    },
    "mem-import": () => { const f = $("mem-file"); f.value = ""; f.click(); },
    "sub-import": () => { const f = $("sub-file"); f.value = ""; f.click(); },
    "sub-swap": () => subtitleLoad(!S.ui.subSwap),
    "sub-work": (el) => { S.ui.subWork = el.dataset.work; renderSettingsPage(); const b = document.querySelector(`[data-act="sub-work"][data-work="${el.dataset.work}"]`); if (b) b.focus(); },
    "sub-no": () => { S.ui.subPreview = null; S.ui.subFiles = null; renderSettingsPage(); const b = document.querySelector('[data-act="sub-import"]'); if (b) b.focus(); },
    "sub-yes": async () => {
      const p = S.ui.subPreview, now = p && p.now;
      const work = S.ui.subWork != null ? S.ui.subWork : (now ? now.key : "");
      const title = work ? "" : (($("sub-title") || {}).value || "");
      const r = await post("/api/memory", { action: "subtitles_import", files: S.ui.subFiles, swap: !!S.ui.subSwap, work, title, name: S.ui.subName || "" });
      if (r && r.ok) { S.ui.subPreview = null; S.ui.subFiles = null; }
      toast(r && r.ok ? t("sub_done", r) : t("n_" + ((r && r.error) || "sub_unreadable")), 9000, r && r.ok ? "info" : "warn");
      renderSettingsPage();
      const b = document.querySelector('[data-act="sub-import"]'); if (b) b.focus();
    },
    "works-open": () => { S.ui.worksOpen = !S.ui.worksOpen; renderSettingsPage(); const b = document.querySelector('[data-act="works-open"]'); if (b) b.focus(); },
    "work-export": (el) => { S.ui.workExport = el.dataset.work; renderSettingsPage(); const i = $("work-title"); if (i) { i.focus(); i.select(); } },
    "work-export-no": () => { const k = S.ui.workExport; S.ui.workExport = ""; renderSettingsPage(); const b = document.querySelector(`[data-act="work-export"][data-work="${k}"]`); if (b) b.focus(); },
    "work-export-yes": async (el) => {
      const title = ($("work-title") || {}).value || "";
      const r = await post("/api/memory", { action: "export", work: el.dataset.work, title, with_mine: !!S.ui.memWithMine });
      S.ui.workExport = "";
      renderSettingsPage();
      toast(r.ok ? t("mem_exported", r) : (r.error === "empty" ? t("mem_export_empty") : t("lib_export_failed", { error: why(r.error) })), 9000, r.ok ? "info" : "warn", r.ok || r.error === "empty" ? "" : r.error);
    },
    "work-own": (el) => post("/api/memory", { action: "own_only", work: el.dataset.work, on: el.getAttribute("aria-pressed") !== "true" }),
    "work-forget": (el) => post("/api/memory", { action: "forget_work", work: el.dataset.work }),
    "mem-pack-remove": (el) => post("/api/memory", { action: "remove_pack", pack: el.dataset.pack }),
    "mem-forget": () => { S.ui.memAsk = true; renderSettingsPage(); const b = document.querySelector('[data-act="mem-forget-no"]'); if (b) b.focus(); },
    "mem-forget-no": () => { S.ui.memAsk = false; renderSettingsPage(); const b = document.querySelector('[data-act="mem-forget"]'); if (b) b.focus(); },
    "mem-forget-yes": async () => {
      const r = await post("/api/memory", { action: "forget" });
      S.ui.memAsk = false;
      if (r && r.ok) toast(t("mem_forgot", r), 4200);
      renderSettingsPage();
      const b = document.querySelector('[data-act="mem-import"]'); if (b) b.focus();
    },
    pack: (el) => {      // 用語包可以多選
      const now = (S.cfg.term_packs || []).slice(), p = el.dataset.pack;
      saveCfg({ term_packs: now.indexOf(p) >= 0 ? now.filter((x) => x !== p) : now.concat(p) }, "#pack-" + p);
    },
    toggle: (el) => saveCfg({ [el.dataset.key]: !S.cfg[el.dataset.key] }),
    set: (el) => saveCfg({ [el.dataset.key]: el.dataset.value }),
    "overlay-preset": async (el) => { const r = await post("/api/overlay", { preset: el.dataset.code }); if (r.ok && r.saved) flashSaved("preset-" + el.dataset.code); loadScreens(); },
    "overlay-look-reset": async () => { const r = await post("/api/overlay", { reset_look: true }); if (r.ok && r.saved) flashSaved("overlay_look"); },
    "find-mic": () => { S.ui.find = { state: "listening" }; renderMicViews(); post("/api/find_mic"); },
    "find-dismiss": () => { S.ui.find = null; renderMicViews(); },
    "rec-open": async (el) => {
      const r = await post("/api/record", { open: el.dataset.what });
      if (!r.ok) toast(t("rec_open_failed", { path: el.dataset.what === "file" ? S.record.file : S.record.folder }), 9000, "warn");
    },
    "rec-dismiss": () => { S.ui.recHidden = true; renderRecord(); },
    "rec-choose": () => post("/api/record", { choose: true }),
    "update-now": () => { S.ui.upReview = false; post("/api/update", { choice: "now" }); },
    "update-later": () => { S.ui.upReview = false; post("/api/update", { choice: "later" }); renderOverlay(); },
    "up-review": () => { S.ui.upReview = true; renderOverlay(); },
    "wn-done": () => { S.whatsNew = []; renderOverlay(); post("/api/seen", { whats_new: true }); },
    "update-cancel": () => post("/api/update", { choice: "cancel" }),
    "find-cancel": () => post("/api/find_mic", { cancel: true }),
    "find-undo": () => {
      const prev = S.ui.find && S.ui.find.previous;
      S.ui.find = null;
      renderMicViews();
      if (prev) post("/api/config", { mic_device: prev.id, mic_name: prev.name });
    },
    "mic-settings": () => post("/api/mic_settings"),
    "gloss-remove": (el) => post("/api/glossary/remove", { src: el.dataset.src, game: el.dataset.game || "" }),
    "lesson-remove": (el) => post("/api/lessons/remove", { src: el.dataset.src, target: el.dataset.target }),
    "ocr-test": async (el) => {
      S.ui.ocrId = el.dataset.id || "";
      S.ui.ocr = "reading"; renderSettingsPage();
      S.ui.ocr = await post("/api/ocr_test", { id: S.ui.ocrId || undefined }) || { ok: false, error: "no response" }; renderSettingsPage();
    },
    "ui-lang": (el) => saveCfg({ ui_lang: el.dataset.code }),
    theme: (el) => saveCfg({ theme: el.dataset.code }),
    accent: (el) => saveCfg({ accent: el.dataset.code }),
    swap: () => saveCfg({ my_lang: S.cfg.their_lang, their_lang: S.cfg.my_lang, their_auto: false }),
    "rerun-setup": () => { S.ui.wz = 1; setView("wizard"); },
    "set-export": async () => {
      const r = await post("/api/settings", { export: true });
      toast(r && r.ok ? t("set_exported", r) : t("set_export_failed", { error: why(r && r.error) }), 9000, r && r.ok ? "info" : "warn", r && r.ok ? "" : r && r.error);
    },
    "set-import": () => { const f = $("set-file"); f.value = ""; f.click(); },
    "set-reset": () => { S.ui.resetAsk = true; renderSettingsPage(); const b = document.querySelector('[data-act="set-reset-no"]'); if (b) b.focus(); },
    "set-reset-no": () => { S.ui.resetAsk = false; renderSettingsPage(); const b = document.querySelector('[data-act="set-reset"]'); if (b) b.focus(); },
    "set-reset-yes": async () => {
      const r = await post("/api/settings", { reset: true });
      S.ui.resetAsk = false;
      settingsApplied(r, "set_reset_done");
    },
    "set-undo": async () => settingsApplied(await post("/api/settings", { undo: true }), "set_undone"),
    "safe-undo": async () => { const r = await post("/api/safe", { keep: false }); S.safeMode = false; renderSafeRow(); settingsApplied(r, "set_undone"); },
    "safe-keep": async () => { const r = await post("/api/safe", { keep: true }); S.safeMode = false; S.settingsBackup = null; renderSafeRow(); if (r && r.ok) toast(t("sf_kept"), 6000); },
    "set-forget": async () => { const r = await post("/api/settings", { forget: true }); if (r && r.ok) S.settingsBackup = null; renderSettingsPage(); },
    "store-open": () => post("/api/storage", { open: true }),
    "store-choose": async () => storeAnswer(await post("/api/storage", { choose: true })),
    "store-back": async () => storeAnswer(await post("/api/storage", { back: true })),
    "store-cancel": () => post("/api/storage", { cancel: true }),
    "store-remove": (el) => { S.ui.storeAsk = el.dataset.id; renderSettingsPage(); const b = document.querySelector('[data-act="store-remove-no"]'); if (b) b.focus(); },
    "store-remove-no": (el) => { S.ui.storeAsk = ""; renderSettingsPage(); const b = document.querySelector(`[data-act="store-remove"][data-id="${el.dataset.id}"]`); if (b) b.focus(); },
    "store-remove-yes": async (el) => {
      const r = await post("/api/storage", { remove: el.dataset.id });
      S.ui.storeAsk = "";
      if (r && r.ok) toast(t("sto_removed", { size: sizeText(r.freed) }), 6000);
      else storeAnswer(r);
      await loadStorage();
    },
    rollback: () => { S.ui.backAsk = true; renderSettingsPage(); const b = document.querySelector('[data-act="rollback-no"]'); if (b) b.focus(); },
    "rollback-no": () => { S.ui.backAsk = false; renderSettingsPage(); const b = document.querySelector('[data-act="rollback"]'); if (b) b.focus(); },
    "rollback-yes": async () => {
      S.ui.backAsk = false;
      const r = await post("/api/update", { rollback: true });
      if (r && !r.ok) { toast(t("n_" + r.error, r), 9000, "warn"); renderSettingsPage(); }
    },
    "update-unskip": async () => {
      const r = await post("/api/update", { unskip: true });
      if (r && r.ok) { S.update = r; toast(t("up_unskipped"), 5000); renderSettingsPage(); }
    },
    "report-part": (el) => { S.ui.reportParts[el.dataset.key] = !S.ui.reportParts[el.dataset.key]; renderSettingsPage(); },
    "report-make": async () => {
      const note = $("rep-note") ? $("rep-note").value : "";
      S.ui.reportNote = note;
      const r = await post("/api/report", { note, settings: S.ui.reportParts.settings, log: S.ui.reportParts.log });
      if (!r || !r.ok) return;
      S.ui.report = r;
      renderSettingsPage();
      const box = $("rep-text");
      if (box) { box.focus(); box.scrollIntoView({ block: "nearest" }); }
    },
    "report-back": () => {
      S.ui.report = null;
      renderSettingsPage();
      const box = $("rep-note");
      if (box) { box.value = S.ui.reportNote || ""; box.focus(); }
    },
    "report-save": async () => {
      const r = await post("/api/report", { save: true });
      if (!r || !r.ok) { toast(t(r && r.error === "report_none" ? "n_report_none" : "n_report_failed", { error: why(r && r.detail) }), 8000, "warn", r && r.detail); return; }
      if (S.ui.report) Object.assign(S.ui.report, { saved: r.name, folder: r.folder });
      renderSettingsPage();
      const note = $("rep-saved");
      if (note) note.scrollIntoView({ block: "nearest" });
    },
    "report-copy": async () => {
      const r = await post("/api/report", { copy: true });
      toast(t(r && r.ok ? "rep_copied" : "n_report_none"), 5000, r && r.ok ? "info" : "warn");
    },
    "friend-lang": (el) => { S.ui.friendLang = el.dataset.code; S.ui.friendSaved = null; renderSettingsPage(); },
    "friend-save": async () => {
      const r = await post("/api/help", { friend: S.ui.friendLang || (S.ui.help || {}).friend_lang || S.cfg.ui_lang });
      if (!r || !r.ok) { toast(t("n_help_failed", { error: why(r && r.detail) }), 8000, "warn", r && r.detail); return; }
      S.ui.friendSaved = r;
      renderSettingsPage();
      const note = $("help-saved");
      if (note) note.scrollIntoView({ block: "nearest" });
    },
    "use-clear": () => { S.ui.useAsk = true; renderSettingsPage(); const b = document.querySelector('[data-act="use-clear-no"]'); if (b) b.focus(); },
    "use-clear-no": () => { S.ui.useAsk = false; renderSettingsPage(); const b = document.querySelector('[data-act="use-clear"]'); if (b) b.focus(); },
    "use-clear-yes": async () => {
      const r = await post("/api/usage", { clear: true });
      S.ui.useAsk = false;
      if (r && r.ok) { S.ui.usage = r; toast(t("use_cleared"), 4200); }
      renderSettingsPage();
      const b = document.querySelector('[data-act="toggle"][data-key="usage_keep"]'); if (b) b.focus();
    },
    "health-again": async () => { loadUsage(); await loadHealth(); const b = document.querySelector('[data-act="health-again"]'); if (b) b.focus(); },
    "hist-more": () => loadHistory(true),
    "hist-clear": () => { S.ui.histConfirm = true; paintHistory(); const b = document.querySelector('[data-act="hist-clear-no"]'); if (b) b.focus(); },
    "hist-clear-no": () => { S.ui.histConfirm = false; paintHistory(); const b = document.querySelector('[data-act="hist-clear"]'); if (b) b.focus(); },
    "hist-clear-yes": async () => {
      const r = await post("/api/history", { clear: true });
      S.ui.histConfirm = false;
      if (r && r.ok) toast(t("hist_cleared", { n: r.removed }), 5000);
      else toast(t("hist_clear_failed", { error: why(r && r.error) }), 8000, "error", r && r.error);
      if (S.ui.hist) S.ui.hist.q = "";
      const input = $("hist-q"); if (input) input.value = "";
      loadHistory();
    },
    "sq-go": (el) => {      // 搜尋結果：開那一頁、跳到那一區
      const q = $("settings-q").value, n = Number(el.dataset.n);
      const it = settingsIndex().find((x) => x.tab === el.dataset.tab && x.n === n);
      sqReset();
      openTab(el.dataset.tab);
      if (it && n >= 0) sqJump(it, q);
    },
    "sq-clear": () => { sqReset(); $("settings-q").focus(); },
    "toast-detail": () => {      // 提示上的「詳細」：把電腦回報的原文攤開（看久一點）
      const el = $("toast");
      el.innerHTML = `<div>${esc((el.querySelector("span") || {}).textContent)}</div><pre class="raw" tabindex="0">${esc(S.ui.toastRaw)}</pre>`;
      el.querySelector("pre").focus();      // 按鈕被換掉了，焦點接到原文上，鍵盤才不會掉回最上面
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.hidden = true; }, 30000);
    },
    "hotkey-set": (el) => hotkeyRecord(S.ui.hotkeyRec === el.dataset.name ? null : el.dataset.name),
    "hotkey-clear": (el) => saveHotkey(el.dataset.name, ""),
    "hotkey-reset": () => saveCfg({ hotkeys: S.hotkeys.defaults || {} }),
    "fs-pick": async () => { const r = await fsRun({ action: "pick" }); if (r && r.path) { fsForm().path = r.path; const el = $("fs-path"); if (el) el.value = r.path; } },
    "fs-mode": (el) => { fsForm().mode = el.dataset.value; renderSettingsPage(); },
    "fs-start": async () => { const f = fsForm(), el = $("fs-path"); if (el) f.path = el.value.trim(); await fsRun({ action: "start", path: f.path, lang: f.lang, target: f.target || S.cfg.my_lang, mode: f.mode }); },
    "fs-cancel": () => fsRun({ action: "cancel" }),
    "fs-open": () => fsRun({ action: "open" }),
    "phrase-add": async () => { const el = $("phrase-new"); const text = el ? el.value.trim() : ""; if (text) await phraseDo({ action: "add", text }); },
    "phrase-starters": () => phraseDo({ action: "starters" }),
    "phrase-remove": (el) => phraseDo({ action: "remove", id: el.dataset.id }),
    "quick-try": async () => { const r = await post("/api/quick_input"); if (r && !r.ok && S.phase === "ready") toast(t("n_save_failed", { error: why("") }), 5000, "warn"); },
    "wz-next": () => wizardGo(S.ui.wz + 1),
    "wz-their": (el) => saveCfg(el.dataset.code === "auto" ? { their_auto: true } : { their_lang: el.dataset.code, their_auto: false }, "their_lang"),
    "wz-more": () => { S.ui.wzMore = true; renderWizard(); },
    "wz-src": (el) => saveCfg({ start_sources: Object.assign({}, S.cfg.start_sources || {}, { [el.dataset.key]: !(S.cfg.start_sources || {})[el.dataset.key] }) }, "start_sources"),
    "wz-prev": () => wizardGo(S.ui.wz - 1),
    "wz-region": () => post("/api/region", { enable: false }),
    "wz-finish": async () => {
      await post("/api/config", { setup_done: true });
      post("/api/meters", { on: false });
      setView("main");
    },
    "name-keep": async (el) => { await post("/api/names", { name: el.dataset.value, keep: true }); S.ui.nameAsk = null; renderNameRow(); toast(t("name_kept", { name: el.dataset.value }), 5000); },
    "name-no": async (el) => { await post("/api/names", { name: el.dataset.value, keep: false }); S.ui.nameAsk = null; renderNameRow(); },
    "name-later": () => { S.ui.nameAsk = null; renderNameRow(); },
    "abbr-save": async (el) => {
      const meaning = (($("abbr-meaning") || {}).value || "").trim();
      if (!meaning) { const box = $("abbr-meaning"); if (box) box.focus(); return; }
      await post("/api/abbr", { word: el.dataset.value, meaning }); S.ui.abbrAsk = null; renderAbbrRow(); toast(t("abbr_saved", { w: el.dataset.value }), 5000);
    },
    "abbr-no": async (el) => { await post("/api/abbr", { word: el.dataset.value }); S.ui.abbrAsk = null; renderAbbrRow(); },
    "abbr-later": () => { S.ui.abbrAsk = null; renderAbbrRow(); },
    "abbr-skip-clear": () => saveCfg({ abbr_skip: [] }, "#keep-section"),
    "lesson-undo": async (el) => { const r = await post("/api/lessons/undo", { src: el.dataset.src, target: el.dataset.target }); if (r && r.ok) toast(t("lv_undone", { text: r.dst }), 5000); },
    "wr-clear": () => post("/api/corrections", { action: "clear" }),
    "pin": async (el) => {
      const m = S.messages.find((x) => String(x.id) === el.dataset.id);
      const r = await post("/api/pin", { id: Number(el.dataset.id), on: !(m && m.pinned) });
      if (r && r.ok && m && !m.pinned) toast(t("pin_done"), 4000);
    },
    "mark-add": () => post("/api/marks", { action: "add" }),
    "mark-remove": (el) => post("/api/marks", { action: "remove", id: Number(el.dataset.id) }),
    "mark-clear": () => post("/api/marks", { action: "clear" }),
    "tl-export": async (el) => {      // 歷史頁：匯出這一段（2.23.0）
      const r = await post("/api/histexport", { id: el.dataset.id, kind: el.dataset.kind });
      if (r && r.ok) {
        toast(t("ss_saved", { name: r.name, count: r.count }), 8000);
        post("/api/histexport", { open: true });
      } else toast(t(r && r.error === "empty" ? "ss_empty" : (r && r.error === "history_off" ? "tl_history_off" : "ss_failed")), 6000, "warn");
    },
    "speed-pick": async () => { const r = await post("/api/speedpick"); if (r && r.ok) toast(t("sp_running"), 5000); },
    "voice-name-keep": async () => {
      const ask = S.ui.voiceNameAsk;
      S.ui.voiceNameAsk = null; renderVoiceNameRow();
      if (!ask) return;
      const r = await post("/api/speakers", { action: "rename", id: Number(ask.speaker), name: ask.name });
      toast(t(r && r.ok ? "vn_kept" : "vn_failed", { name: ask.name }), 5000, r && r.ok ? "info" : "warn");
    },
    "voice-name-no": () => { S.ui.voiceNameAsk = null; renderVoiceNameRow(); },
    "slow-copy": async () => {
      const tip = S.ui.slowTip;
      if (tip && navigator.clipboard) { try { await navigator.clipboard.writeText(tip.phrase); toast(t("sl_copied"), 3000); } catch (e) { /* 複製不了就算了 */ } }
      S.ui.slowTip = null; renderSlowRow();
    },
    "slow-dismiss": () => { S.ui.slowTip = null; renderSlowRow(); },
    "keys-card": async () => { const r = await post("/api/keys"); if (r && r.lines && !r.lines.length) toast(t("keys_none"), 5000); },
    "find-chat": async () => {
      toast(t("gt_finding"), 4000);
      const r = await post("/api/find_chat");
      if (r && r.ok) { toast(t("gt_found"), 8000); if (S.view === "settings") renderSettingsPage(); }
      else toast(t("gt_err_" + ((r && r.error) || "failed")), 8000, "warn");
    },
    "template-apply": async () => {
      const r = await post("/api/template");
      if (r && r.ok) { toast(t("gt_template_done", { name: r.game }), 7000); if (S.view === "settings") renderSettingsPage(); }
      else toast(r && r.error === "no_game" ? t("gt_template_none", { games: (r.games || []).join(", ") }) : t("gt_err_" + ((r && r.error) || "failed")), 9000, "warn");
    },
    "profile-save": async () => { const r = await post("/api/profile", { action: "save" }); if (r && r.ok) toast(t("gp_saved", { name: r.name }), 5000); else toast(t(r && (r.error === "no_game" || r.error === "full") ? "gp_err_" + r.error : "gp_failed"), 6000, "warn"); },
    "profile-apply": async (el) => { const r = await post("/api/profile", { action: "apply", exe: el.dataset.exe }); if (r && r.ok) toast(t("gp_applied"), 4000); },
    "profile-remove": (el) => post("/api/profile", { action: "remove", exe: el.dataset.exe }),
    "album-remove": (el) => post("/api/album", { action: "remove", id: el.dataset.id }),
    "story-page": (el) => { const st = S.ui.story; if (st) loadStory(st.game, Math.max(0, st.offset + Number(el.dataset.value) * 100)); },
    "story-export": async () => {
      const st = S.ui.story; if (!st) return;
      const r = await post("/api/story", { action: "export", game: st.game });
      toast(r && r.ok ? t("sb_exported", { name: r.name }) : t("sb_export_empty"), 6000, r && r.ok ? "info" : "warn");
    },
    "story-clear": async () => { const st = S.ui.story; if (!st) return; await post("/api/story", { action: "clear", game: st.game }); loadStory("", 0); },
    "wall": async (el) => {
      const r = await post("/api/wall", { action: el.dataset.value });
      if (r && r.ok === false) toast(t(r.error === "one_screen" || r.error === "no_port" ? "wall_err_" + r.error : "wall_failed"), 7000, "warn");
    },
    "wall-monitor": (el) => saveCfg({ wall_monitor: Number(el.dataset.value) }, "wall_monitor"),
    "player-add": () => {
      const id = (($("pn-id") || {}).value || "").trim(), note = (($("pn-note") || {}).value || "").trim();
      if (!id || !note) { const box = $(id ? "pn-note" : "pn-id"); if (box) box.focus(); return; }
      saveCfg({ player_notes: { ...(S.cfg.player_notes || {}), [id]: note } }, "players-section");
    },
    "player-remove": (el) => { const notes = { ...(S.cfg.player_notes || {}) }; delete notes[el.dataset.id]; saveCfg({ player_notes: notes }, "players-section"); },
    "unsure-show": (el) => { S.ui.unsureShown = Object.assign(S.ui.unsureShown || {}, { [el.dataset.id]: true }); const m = S.messages.find((x) => String(x.id) === el.dataset.id); if (m) upsertMessage(m); },
    "name-skip-clear": () => saveCfg({ name_skip: [] }, "#keep-section"),
    "private": () => post("/api/private", { on: !S.private }),
    "quality-check": async (el) => {
      const r = await post("/api/quality", { action: el.dataset.value });
      if (r && !r.ok && r.error === "not_ready") toast(t("n_not_ready"), 5000, "warn");
    },
    "overlay-toggle": async () => {
      const on = !S.cfg.overlay;
      await post("/api/config", { overlay: on });
      if (on) { toast(t("n_overlay_on"), 5000); post("/api/overlay", { test: true }); }
    },
    "display-mode": (el) => saveCfg(el.dataset.code === "window" ? { overlay: false } : { overlay: true, overlay_form: el.dataset.code }, "#display-mode").then(loadScreens),
    "map-monitor": async (el) => { const r = await post("/api/overlay", { monitor: Number(el.dataset.code) }); if (r && r.ok && r.saved) flashSaved("overlay_map"); loadScreens(); },
    "layout-apply": async (el) => { const r = await post("/api/overlay", { layout: Number(el.dataset.code) }); if (r && r.ok && r.saved) flashSaved("#layout-" + el.dataset.code); loadScreens(); },
    "layout-remove": async (el) => { const r = await post("/api/overlay", { layout_remove: Number(el.dataset.code) }); if (r && r.ok && r.saved) flashSaved("#layouts-section"); },
    "overlay-edit": () => post("/api/overlay", { edit: !S.overlay.editing }),
    "overlay-test": () => post("/api/overlay", { test: true }),
    "overlay-reset": () => post("/api/overlay", { reset: true }).then(loadScreens),
    download: () => post("/api/download"),
    retry: () => post("/api/retry"),
    // 出錯畫面：到「回報問題」（蓋板在那一頁會先收起來）、打開放紀錄檔的資料夾
    "err-report": () => { S.ui.goReport = true; S.ui.tab = "health"; setView("settings"); },
    "err-logs": () => post("/api/storage", { open_logs: true })
  };

  // 在字幕上選取一段對方語言的字：旁邊浮出「收進單字本」（中文、泰文這些不會自動標生字的語言也能收）
  function hidePick() { S.ui.pick = null; const b = $("word-pick"); if (b) b.hidden = true; }
  document.addEventListener("mouseup", (e) => {
    if (e.target.closest("#word-pick")) return;
    setTimeout(() => {
      const sel = window.getSelection(), text = sel ? sel.toString().replace(/\s+/g, " ").trim() : "";
      const node = sel && sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
      const part = node && node.closest("#messages .orig, #messages .text");
      const box = part && part.closest(".msg");
      const m = box && S.messages.find((x) => "m-" + x.id === box.id);
      const lang = m && (part.classList.contains("orig") ? m.lang : (S.langs || {})[m.target] || m.target);
      const mine = (S.langs || {})[S.cfg.my_lang] || S.cfg.my_lang;
      if (!m || !text || text.length > 40 || !lang || lang === mine) { hidePick(); return; }
      S.ui.pick = { w: text, lang, id: m.id };
      let b = $("word-pick");
      if (!b) {
        b = document.createElement("button");
        b.id = "word-pick"; b.className = "word-pick"; b.dataset.act = "word-pick";
        document.body.appendChild(b);
      }
      b.textContent = t("learn_pick");
      const r = sel.getRangeAt(0).getBoundingClientRect();
      b.style.left = Math.max(8, Math.min(window.innerWidth - 180, r.left)) + "px";
      b.style.top = Math.max(8, r.top - 38) + "px";
      b.hidden = false;
    }, 0);
  });
  document.addEventListener("scroll", hidePick, true);

  document.addEventListener("click", (e) => {
    if (S.ui.modeOpen && !e.target.closest(".mode-wrap")) { S.ui.modeOpen = false; renderMode(); }      // 模式選單：按旁邊就收起來
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el); }
  });

  // ---------------------------------------------------------------- 鍵盤：畫面重畫之後，焦點不能掉
  // 這裡的畫面大多是整塊換掉重畫的。換掉的那一塊裡如果正好有焦點，焦點就會掉回最上面，只用鍵盤的人得從頭再 Tab 一次。
  // 所以記住最後停在哪個東西上；它被換掉了，就在新的畫面裡找回同一個；找不到（例如那一列被刪了）就停在最近的地方。

  const FOCUS_DATA = ["key", "value", "code", "q", "tone", "id", "pack", "exe", "work", "side", "to", "src", "target", "view", "name"];
  const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';
  let focusLast = null;      // 最後停的地方 { el, home, exact, loose, index }
  let focusLost = null;      // 原來的地方暫時不見了，先停在替代的地方 { mark, stand, at, wait }
  let focusMine = false;     // 這一次移動焦點是這段程式做的，不是使用者

  const canFocus = (el) => !!el && el.isConnected && !el.disabled && el.getClientRects().length > 0 && !el.closest("[inert]");
  function focusMark(el) {
    const loose = el.dataset.act ? `[data-act="${el.dataset.act}"]` : el.name ? `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]` : el.tagName.toLowerCase();
    const exact = el.id ? "#" + CSS.escape(el.id) : loose + FOCUS_DATA.filter((k) => el.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join("");
    const homes = [];      // 外面一層一層有 id 的區塊，由近到遠；在每一層裡它是同一種按鈕的第幾個
    for (let box = el.parentElement && el.parentElement.closest("[id]"); box && box !== app && homes.length < 4; box = box.parentElement && box.parentElement.closest("[id]")) {
      homes.push({ sel: "#" + CSS.escape(box.id), index: Math.max(0, [...box.querySelectorAll(loose)].indexOf(el)) });
    }
    return { el, homes, exact, loose };
  }
  function focusFind(f, same) {
    const first = (box) => [...box.querySelectorAll(FOCUSABLE)].find(canFocus) || null;
    const shown = (h) => { const box = document.querySelector(h.sel); return box && box.getClientRects().length && !box.closest("[inert]") ? box : null; };
    if (same) {      // 同一個東西（重畫之後是新的元素，但是同一顆按鈕）
      const h = f.homes[0], home = h ? document.querySelector(h.sel) : app;
      if (!home) return null;
      const hits = [...home.querySelectorAll(f.exact)].filter(canFocus);
      if (hits.length < 2) return hits[0] || null;
      const nth = [...home.querySelectorAll(f.loose)][h ? h.index : 0];
      return hits.indexOf(nth) >= 0 ? nth : hits[0];
    }
    if (!$("overlay").hidden) return first($("overlay"));      // 蓋板開著：只能停在蓋板裡
    for (const h of f.homes) {      // 最近一層還在的區塊：同一種按鈕裡最近的那個（刪掉一列，就停在下一列的同一顆），沒有就這一區的第一個
      const home = shown(h);
      if (!home) continue;
      const kin = [...home.querySelectorAll(f.loose)].filter(canFocus);
      const hit = kin[Math.min(h.index, kin.length - 1)] || first(home);
      if (hit) return hit;
    }
    const page = S.view === "settings" ? $("settings-page") : S.view === "wizard" ? $("wizard") : $("view-main");      // 整頁換掉了：新的那一頁的第一個
    return first(page) || document.querySelector('.rail-item[aria-current="page"]');
  }
  function focusPut(el, same) {
    focusMine = true;
    el.focus({ preventScroll: same });      // 找回同一個的時候畫面不要跳；換地方停的時候要捲到看得見
    focusMine = false;
  }
  function focusRepair() {
    const active = document.activeElement;
    const adrift = !active || active === document.body || !canFocus(active);
    if (focusLost && (adrift || active === focusLost.stand)) {      // 原來的那個回來了（例如按鈕忙完又可以按了）就回去
      const back = focusFind(focusLost.mark, true);
      if (back) { focusLost = null; focusPut(back, true); return; }
      if (!focusLost.wait && Date.now() - focusLost.at > 8000) focusLost = null;
    }
    if (!adrift || !focusLast) return;
    const f = focusLast;
    if (f.el === active ? false : canFocus(f.el)) return;      // 東西還在，是使用者自己把焦點移開的
    const again = focusFind(f, true);
    if (again) { focusPut(again, true); return; }
    const stand = focusFind(f, false);
    if (!focusLost) focusLost = { mark: f, at: Date.now(), wait: !$("overlay").hidden };
    focusLost.stand = stand;
    if (stand) focusPut(stand, false);
  }
  document.addEventListener("focusin", (e) => {
    if (!focusMine) focusLost = null;
    if (e.target && e.target !== document.body && e.target.closest("#app")) focusLast = focusMark(e.target);
  });
  document.addEventListener("pointerdown", () => { focusLast = null; focusLost = null; }, true);      // 用滑鼠點別的地方：照滑鼠的
  new MutationObserver(focusRepair).observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "hidden", "inert", "data-view"] });

  // Ctrl+1 到 Ctrl+9 換頁；在左邊導覽上可以用上下鍵
  document.addEventListener("keydown", (e) => {
    if (S.ui.hotkeyRec) return;
    const items = [...document.querySelectorAll("#rail .rail-item")].filter(canFocus);
    if (e.key === "F1" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {      // F1：說明
      const help = items.find((el) => el.dataset.to === "help");
      if (help) { e.preventDefault(); help.focus(); help.click(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && /^[1-9]$/.test(e.key) && items[Number(e.key) - 1]) {
      e.preventDefault();
      items[Number(e.key) - 1].focus();
      items[Number(e.key) - 1].click();
      return;
    }
    const at = items.indexOf(document.activeElement);
    if (at >= 0 && e.key === "ArrowRight") {      // 從導覽直接跳進右邊那一頁的第一個東西
      const page = S.view === "settings" ? $("settings-page") : $("view-main");
      const first = [...page.querySelectorAll(FOCUSABLE)].find(canFocus);
      if (first) { e.preventDefault(); first.focus(); }
      return;
    }
    const to = at < 0 ? -1 : { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to == null || to < 0 || !items[to]) return;
    e.preventDefault();
    items[to].focus();
  });

  let liveTimer = null, livePatch = null;
  function patchOf(el) {      // 一個控制項現在的值，寫成要送去存的樣子
    const value = el.type === "range" ? Number(el.value) : el.value;
    return { [el.dataset.change]: el.dataset.sub ? { [el.dataset.sub]: value } : value };
  }
  document.addEventListener("input", (e) => {
    if (e.target.id === "settings-q") { sqRender(); return; }      // 設定的搜尋：索引放在記憶體裡，打一個字就找一次
    if (e.target.id === "hist-q") {      // 歷史的搜尋：邊打邊找，停一下才查（摘要也一起找）
      const q = e.target.value.trim();
      clearTimeout(histTimer);
      histTimer = setTimeout(() => { S.ui.hist = Object.assign(S.ui.hist || { items: [], total: 0, all: 0, more: false }, { q }); S.ui.histConfirm = false; loadHistory(); loadRecaps(); }, 220);
      return;
    }
    if (e.target.id === "word-q") {
      const q = e.target.value.trim();
      clearTimeout(wordTimer);
      wordTimer = setTimeout(() => { S.ui.words = Object.assign(S.ui.words || { items: [] }, { q }); loadWords(); }, 220);
      return;
    }
    const key = e.target.dataset && e.target.dataset.range;
    const out = key && $("out-" + key);
    if (out) out.textContent = RANGE_TEXT[key](Number(e.target.value));
    const live = key || (e.target.dataset && e.target.dataset.live);
    if (!live) return;
    S.ui.live = live;      // 拖滑桿、挑顏色的時候就即時套用（浮動留言和預覽跟著變），這段期間設定頁不重畫，不然控制項會被換掉
    livePatch = patchOf(e.target);
    if (!liveTimer) liveTimer = setTimeout(() => { liveTimer = null; if (livePatch) post("/api/config", livePatch); livePatch = null; }, 90);
  });

  // 拖圖片進主視窗就翻（2.17.0）
  document.addEventListener("dragover", (e) => {
    if (e.dataTransfer && [...(e.dataTransfer.items || [])].some((i) => i.kind === "file")) { e.preventDefault(); document.body.classList.add("drop-on"); }
  });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("drop-on"); });
  document.addEventListener("drop", (e) => {
    document.body.classList.remove("drop-on");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    e.preventDefault();
    sendImageFile(file);
  });
  document.addEventListener("change", (e) => {
    if (e.target.dataset && e.target.dataset.speaker) {      // 幫說話者取名字：改完（離開輸入框或按 Enter）就存
      const input = e.target;
      post("/api/speakers", { action: "rename", id: Number(input.dataset.speaker), name: input.value }).then((r) => {
        if (r && r.ok) { input.value = r.name; flashSaved("#" + input.id); } else toast(t("n_save_failed", { error: why("") }), 6000, "error");
      });
      return;
    }
    if (e.target.dataset && e.target.dataset.spkLang) {      // 這個人說的語言：主語言、副語言一起送，程式整理過再照回來的顯示
      const id = Number(e.target.dataset.spkLang), main = $("spk-lang-" + id), second = $("spk-lang2-" + id), changed = e.target;
      post("/api/speakers", { action: "language", id, lang: main ? main.value : "", lang2: second ? second.value : "" }).then((r) => {
        if (!r || !r.ok) { toast(t("n_save_failed", { error: why("") }), 6000, "error"); return; }
        if (main) main.value = r.lang;
        if (second) { second.value = r.lang2; second.disabled = !r.lang; }
        flashSaved("#" + changed.id);
      });
      return;
    }
    if (e.target.id === "story-game") { loadStory(e.target.value, 0); return; }      // 劇情書：換一本
    if (e.target.id === "img-file") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) sendImageFile(f); return; }
    if (e.target.dataset && e.target.dataset.fs) { fsForm()[e.target.dataset.fs] = e.target.value; return; }      // 影片字幕的欄位：記在畫面上，換頁回來還在
    if (e.target.id === "set-file") {      // 匯入設定檔：在這裡讀檔，內容交給程式檢查
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      file.text().then((text) => { let data = null; try { data = JSON.parse(text); } catch (ex) { data = null; } return post("/api/settings", { data }); })
        .then((r) => settingsApplied(r, "set_imported"))
        .catch(() => toast(t("set_bad"), 9000, "warn"));
      return;
    }
    if (e.target.id === "mem-file") {      // 匯入朋友的翻譯分享檔：在這裡讀檔，內容交給程式檢查
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      file.text().then((text) => { let data = null; try { data = JSON.parse(text); } catch (ex) { data = null; } return post("/api/memory", { action: "import", data, name: file.name }); })
        .then((r) => toast(r.ok ? t("mem_imported", r) + (r.works ? " " + t("mem_imported_works", r) : "") : t(r.error === "is_library" ? "mem_is_library" : "mem_bad"), 9000, r.ok ? "info" : "warn"))
        .catch(() => toast(t("mem_bad"), 9000, "warn"));
      return;
    }
    if (e.target.id === "gloss-game") { S.ui.glossGame = e.target.value; return; }      // 只記下來，加詞的時候才用
    if (e.target.id === "heard-device") {
      const sel = e.target, name = sel.value ? sel.options[sel.selectedIndex].text : "";
      saveCfg({ speak_heard_device: sel.value || null, speak_heard_name: name }, "#heard-device");
      return;
    }
    if (e.target.id === "speak-device") {
      const sel = e.target, name = sel.value ? sel.options[sel.selectedIndex].text : "";
      saveCfg({ speak_device: sel.value || null, speak_name: name }, "#speak-device");
      return;
    }
    if (e.target.id === "sub-file") {      // 字幕檔：一個雙語的，或原文、翻譯各一個；在這裡讀檔，配對交給程式
      const all = [...(e.target.files || [])];
      if (!all.length) return;
      if (all.length > 2) toast(t("n_sub_two_max"), 7000, "warn");
      Promise.all(all.slice(0, 2).map((f) => f.text().then((text) => ({ name: f.name, text }))))
        .then((files) => { S.ui.subFiles = files; S.ui.subName = files[0].name.replace(/\.(srt|vtt)$/i, "").replace(/[._-](zh|ja|ko|en|vi|th|id|es|pt|ru|de|fr)([-_][a-z]{2,4})?$/i, ""); S.ui.subWork = null; return subtitleLoad(false); })
        .catch(() => toast(t("n_sub_unreadable"), 9000, "warn"));
      return;
    }
    if (e.target.id === "lib-file") {      // 匯入詞彙檔：在這裡讀檔，內容交給程式檢查和合併
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      file.text().then((text) => { let data = null; try { data = JSON.parse(text); } catch (ex) { data = null; } return post("/api/library", { data }); })
        .then((r) => toast(r.ok ? t("lib_imported", r) : t(r.error === "is_pack" ? "lib_is_pack" : "lib_bad"), 9000, r.ok ? "info" : "warn"))
        .catch(() => toast(t("lib_bad"), 9000, "warn"));
      return;
    }
    if (e.target.dataset && e.target.dataset.phraseEdit) {      // 自己改這一句的譯文
      post("/api/phrases", { action: "edit", id: e.target.dataset.phraseEdit, text: e.target.value }).then((r) => { if (r && r.items) S.phrases = r; });
      return;
    }
    const key = e.target.dataset && e.target.dataset.change;
    if (!key) return;
    if (key === "region-name" || key === "region-app") {
      const id = e.target.dataset.id, field = key === "region-name" ? "name" : "app";
      saveRegions(regions().map((r) => (r.id === id ? Object.assign({}, r, { [field]: e.target.value }) : r)), "#region-" + id);
      return;
    }
    if (e.target.dataset.range || e.target.dataset.live) {      // 放開滑桿、選好顏色：這才算存好
      clearTimeout(liveTimer); liveTimer = null; livePatch = null; S.ui.live = null;
      saveCfg(patchOf(e.target), e.target.id ? "#" + e.target.id : key);
    } else if (key === "their_lang") saveCfg(e.target.value === "auto" ? { their_auto: true } : { their_lang: e.target.value, their_auto: false }, key);
    else saveCfg({ [key]: e.target.value }, key);
  });
  document.addEventListener("pointerup", () => { if (S.ui.live) setTimeout(() => { S.ui.live = null; }, 300); });

  // 螢幕圖上的方框：拖著移動，拖右下角改大小；方向鍵移動，Shift + 方向鍵改大小
  function mapClamp(r) {
    const sc = S.ui.screens, b = mapBounds(), min = sc.min || [240, 110];
    const w = Math.max(min[0], Math.min(Math.round(r[2]), b.w)), h = Math.max(min[1], Math.min(Math.round(r[3]), b.h));
    return [Math.max(b.x, Math.min(Math.round(r[0]), b.x + b.w - w)), Math.max(b.y, Math.min(Math.round(r[1]), b.y + b.h - h)), w, h];
  }
  document.addEventListener("pointerdown", (e) => {
    const box = e.target.closest && e.target.closest("#map-box");
    if (!box || box.classList.contains("bar") || !S.ui.screens) return;
    e.preventDefault();
    box.focus();
    const map = $("screen-map"), b = mapBounds(), k = b.w / map.clientWidth;      // 圖上一個像素等於螢幕上幾個像素
    const start = S.ui.screens.rect.slice(), sx = e.clientX, sy = e.clientY, resize = !!e.target.closest(".grip");
    S.ui.mapDrag = true;
    box.setPointerCapture(e.pointerId);
    const at = (ev) => {
      const dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k;
      return mapClamp(resize ? [start[0], start[1], start[2] + dx, start[3] + dy] : [start[0] + dx, start[1] + dy, start[2], start[3]]);
    };
    const move = (ev) => mapPlace(at(ev), false);
    const up = (ev) => {
      box.removeEventListener("pointermove", move); box.removeEventListener("pointerup", up); box.removeEventListener("pointercancel", up);
      S.ui.mapDrag = false;
      mapPlace(at(ev), true);
    };
    box.addEventListener("pointermove", move); box.addEventListener("pointerup", up); box.addEventListener("pointercancel", up);
  });
  let mapKeyTimer = null;
  document.addEventListener("keydown", (e) => {
    if (!e.target || e.target.id !== "map-box" || !S.ui.screens) return;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const r = S.ui.screens.rect, d = 20;
    const next = mapClamp(e.shiftKey ? [r[0], r[1], r[2] + step[0] * d, r[3] + step[1] * d] : [r[0] + step[0] * d, r[1] + step[1] * d, r[2], r[3]]);
    S.ui.mapDrag = true;      // 連按的時候先不要重畫整頁，不然焦點會跑掉
    mapPlace(next, false);
    clearTimeout(mapKeyTimer);
    mapKeyTimer = setTimeout(() => { S.ui.mapDrag = false; mapPlace(S.ui.screens.rect, true); }, 500);
  });

  $("settings-q").addEventListener("keydown", (e) => {      // 搜尋框：Esc 清掉；往下鍵跳進結果；Enter 開第一個
    const first = $("sq-results").hidden ? null : $("sq-results").querySelector(".sq-item");
    if (e.key === "Escape" && e.target.value) { e.preventDefault(); e.stopPropagation(); sqReset(); }
    else if (e.key === "ArrowDown" && first) { e.preventDefault(); first.focus(); }
    else if (e.key === "Enter" && first) { e.preventDefault(); first.click(); }
  });
  $("sq-results").addEventListener("keydown", (e) => {      // 結果之間用上下鍵走；Esc 回到搜尋框
    const items = [...$("sq-results").querySelectorAll(".sq-item")], at = items.indexOf(document.activeElement);
    if (at < 0) return;
    if (e.key === "ArrowDown" && items[at + 1]) { e.preventDefault(); items[at + 1].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (items[at - 1] || $("settings-q")).focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); $("settings-q").focus(); }
  });
  document.addEventListener("keydown", (e) => {      // 模式選單：Esc 收起來；名字框按 Enter 就存
    if (!S.ui.modeOpen) return;
    if (e.key === "Escape") { S.ui.modeOpen = false; renderMode(); $("mode-btn").focus(); e.preventDefault(); }
    else if (e.key === "Enter" && e.target.id === "mode-name") { actions["mode-save"](); e.preventDefault(); }
  });
  document.addEventListener("keydown", (e) => {      // 句庫的輸入框：Enter 就加進去
    if (e.key === "Enter" && e.target && e.target.id === "phrase-new") { e.preventDefault(); const text = e.target.value.trim(); if (text) phraseDo({ action: "add", text }); }
  });
  document.addEventListener("keydown", (e) => {      // 正在等新的快速鍵：這一下按鍵就是答案，不要讓它做別的事
    const name = S.ui.hotkeyRec;
    if (!name) return;
    if (e.key === "Tab") { hotkeyRecord(null); return; }
    e.preventDefault(); e.stopPropagation();
    if (["Control", "Alt", "Shift", "Meta", "OS"].includes(e.key)) return;
    const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter(Boolean);
    if (e.key === "Escape" && !mods.length) { hotkeyRecord(null); return; }
    if ((e.key === "Backspace" || e.key === "Delete") && !mods.length) { saveHotkey(name, ""); return; }
    const code = e.code || "";
    const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit\d$/.test(code) ? code.slice(5) : /^F([1-9]|1[0-2])$/.test(code) ? code : "";
    if (!key) { toast(t("hk_bad_key"), 5000, "warn"); return; }
    if (!mods.length) { toast(t("hk_need_mod"), 5000, "warn"); return; }
    saveHotkey(name, [...mods, key].join("+"));
  }, true);
  document.addEventListener("focusout", (e) => {      // 點到別的地方：不等了
    const name = S.ui.hotkeyRec;
    if (!name || !e.target || e.target.id !== "hk-" + name) return;
    setTimeout(() => { if (S.ui.hotkeyRec === name && (document.activeElement || {}).id !== "hk-" + name) hotkeyRecord(null); }, 60);
  });

  document.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === "say-form") {
      const input = $("say");
      const text = input.value.trim();
      if (!text) return;
      if (S.phase !== "ready") { toast(t("n_not_ready"), 4200, "warn"); return; }
      input.value = "";
      post("/api/send", { text });
    } else if (form.id === "store-form") {      // 沒有視窗可以選資料夾的時候（用瀏覽器開）：直接打路徑
      const path = form.elements.path.value.trim();
      if (!path) { form.elements.path.focus(); return; }
      storeAnswer(await post("/api/storage", { move: path }));
    } else if (form.id === "layout-form") {
      const name = form.elements.name.value.trim();
      if (!name) { toast(t("lay_need_name"), 4200, "warn"); form.elements.name.focus(); return; }
      const r = await post("/api/overlay", { layout_save: name });
      if (r && r.ok && r.saved) {      // 存好時頁面已經重畫過，要清的是現在畫面上的那個輸入框
        const input = $("layout-name"); if (input) input.value = "";
        flashSaved("#layout-" + r.index);
      }
      else if (r && r.error === "full") toast(t("lay_full", { max: 5 }), 7000, "warn");
      else toast(t("n_save_failed", { error: why("") }), 8000, "error");
    } else if (form.id === "gloss-form") {
      const src = form.elements.src.value.trim(), dst = form.elements.dst.value.trim();
      if (!src || !dst) { (src ? form.elements.dst : form.elements.src).focus(); return; }
      const sel = $("gloss-game");
      const r = await post("/api/glossary/add", { src, dst, game: sel ? sel.value : "" });
      if (r.ok) { form.reset(); form.elements.src.focus(); }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (S.ui.langOpen) { S.ui.langOpen = false; renderLangs(); if ($("lang-picker").contains(document.activeElement) || document.activeElement === document.body) $("lang-chip").focus(); }
    document.querySelectorAll(".fixslot").forEach((s) => {
      const back = s.contains(document.activeElement) && s.closest(".msg").querySelector('[data-act="fix"]');
      s.innerHTML = "";
      if (back) back.focus();
    });
    if (S.ui.resetAsk && S.view === "settings") actions["set-reset-no"]();      // 還在問「確定嗎」：Esc 就是不要
    if (S.ui.histConfirm && S.view === "settings") actions["hist-clear-no"]();
    if (S.ui.report && S.view === "settings" && S.ui.tab === "health") actions["report-back"]();
    if (S.ui.useAsk && S.view === "settings" && S.ui.tab === "health") actions["use-clear-no"]();
    if (S.ui.storeAsk && S.view === "settings") actions["store-remove-no"]({ dataset: { id: S.ui.storeAsk } });
    if (S.ui.backAsk && S.view === "settings") actions["rollback-no"]();
  });

  // ---------------------------------------------------------------- 背景送來的事件

  const handlers = {
    phase: (d) => {
      const before = S.phase;
      S.phase = d.phase; S.detail = d.detail || {};
      if (d.mode) S.mode = d.mode;
      if (d.gpu) S.gpu = d.gpu;
      if (typeof d.fallback === "boolean") S.fallback = d.fallback;
      renderStatus(); renderOverlay(); renderUpdateBanner();
      if (S.view === "wizard") { if (before !== S.phase) renderWizard(); else renderWizardStrip(); }
      if (S.view === "settings" && S.ui.tab === "quality" && before !== S.phase) renderSettingsPage();
      if (before !== S.phase) healthSoon();
    },
    source: (d) => {
      const before = S.sources[d.key] || {};
      S.sources[d.key] = d;
      renderSources();
      if (before.on !== d.on || before.error !== d.error || before.quiet !== d.quiet || before.lost !== d.lost) healthSoon();
      if (d.key === "mic" && (d.quiet || "") !== (before.quiet || "") && S.view === "settings" && S.ui.tab === "audio") renderSettingsPage();
      if (d.error && d.error !== before.error && !d.on) {
        const audioKey = d.key === "mic" || d.key === "listen";
        if (!(audioKey && S.view === "main")) toast(t("n_source_error", { name: t("src_" + d.key), error: why(d.error, audioKey) }), 7000, "error", d.error);      // 主畫面上已經有提醒了，不再疊一則
      }
    },
    message: (m) => {
      const i = S.messages.findIndex((x) => x.id === m.id);
      if (i >= 0) S.messages[i] = m; else S.messages.push(m);
      upsertMessage(m);
      if (S.messages.length === 1) renderSources();
      else renderHint();
    },
    partial: (d) => {      // 譯文邊翻邊來：只換那一行字，不重畫整則
      const m = S.messages.find((x) => x.id === d.id);
      if (!m || !m.pending) return;
      m.partial = d.text;
      const el = $("part-" + d.id);
      if (el) { el.textContent = d.text; el.className = "text streaming"; }
    },
    message_removed: (d) => {
      S.messages = S.messages.filter((x) => x.id !== d.id);
      const el = $("m-" + d.id); if (el) el.remove();
      if (!S.messages.length) renderMessages();
    },
    record: (d) => {
      const was = S.record.on;
      S.record = d;
      if (was !== d.on) S.ui.recHidden = false;
      renderRecord();
      if (was !== d.on && S.view === "settings" && S.ui.tab === "general") renderSettingsPage();
    },
    cleared: () => { S.messages = []; renderMessages(); renderSources(); },
    config: (cfg) => {
      const before = S.cfg;
      S.cfg = cfg;
      if (["theme", "accent", "colorblind", "reduce_motion", "ui_scale"].some((k) => before[k] !== cfg[k])) applyTheme();
      if (S.ui.help && (before.ui_lang !== cfg.ui_lang || before.ptt_key !== cfg.ptt_key || JSON.stringify(before.hotkeys) !== JSON.stringify(cfg.hotkeys))) {
        S.ui.help = null;      // 說明裡寫著快速鍵，而且是照介面語言給的：改了就要重拿
        if (S.view === "settings" && S.ui.tab === "help") loadHelp();
      }
      if (before.ui_lang !== cfg.ui_lang) { renderAll(); return; }
      renderLangs(); renderSources(); renderOverlayState();
      if (before.show_pronunciation !== cfg.show_pronunciation || before.back_translate !== cfg.back_translate) renderMessages();
      if (S.view === "settings" && S.ui.tab === "overlay"
          && Object.keys(cfg).some((k) => (k.startsWith("overlay") || k.endsWith("_lang")) && JSON.stringify(before[k]) !== JSON.stringify(cfg[k]))) refreshPreview();
      if (S.view === "settings" && !S.ui.live && !S.ui.mapDrag) renderSettingsPage();
      if (S.view === "settings" && S.ui.tab === "overlay" && ["overlay", "overlay_form", "overlay_monitor", "overlay_font"].some((k) => before[k] !== cfg[k])) loadScreens();
      if (S.view === "wizard") renderWizard();
    },
    glossary: (items) => { S.glossary = items; if (S.view === "settings" && S.ui.tab === "vocab") renderSettingsPage(); },
    speak: (sp) => { S.speak = sp; if (S.view === "settings" && S.ui.tab === "audio") renderSettingsPage(); },
    name_suggest: (d) => { S.ui.nameAsk = d.name; renderNameRow(); },
    abbr_suggest: (d) => { S.ui.abbrAsk = d.word; renderAbbrRow(); },
    keys_card: (d) => { S.ui.keysCard = d.lines || []; renderKeysCard(); },
    marks: (d) => { S.marks = Array.isArray(d) ? d : []; renderSession(); },
    slow_tip: (d) => { S.ui.slowTip = d; renderSlowRow(); },
    voice_name: (d) => { S.ui.voiceNameAsk = d; renderVoiceNameRow(); },
    saver: (d) => {      // 筆電省電模式換了（2.21.0）：現在是省電中還是換回來了
      S.saver = Object.assign({}, S.saver || {}, d);
      if (S.view === "settings" && S.ui.tab === "general") { const el = $("saver-section"); if (el) el.outerHTML = saverHTML(); }
    },
    album: (d) => { S.album = d.items || []; if (S.view === "settings" && S.ui.tab === "screen") { const el = $("album-section"); if (el) el.outerHTML = albumHTML(); } },
    corrections: (d) => { S.corrections = d; if (S.view === "settings" && S.ui.tab === "quality") { const el = $("wr-section"); if (el) el.outerHTML = correctionsHTML(); } },
    private: (d) => { S.private = !!d.on; renderPrivate(); },
    quality: (d) => { S.quality = d; if (S.view === "settings" && S.ui.tab === "quality") { const el = $("qc-section"); if (el) el.outerHTML = qualityCheckHTML(); } },
    replies: (r) => { S.replies = r; S.ui.replyCopied = null; renderMessages(); },
    explain: (d) => { S.explain = Object.assign(S.explain || {}, { [d.id]: d.text || "" }); const m = S.messages.find((x) => x.id === d.id); if (m) upsertMessage(m); },
    words: (d) => { S.words[d.id] = d.items; const m = S.messages.find((x) => x.id === d.id); if (m) upsertMessage(m); },
    filesubs: (st) => {
      const was = S.filesubs || {};
      S.filesubs = st;
      if (S.view !== "settings" || S.ui.tab !== "filesubs") return;
      const live = $("fs-live");
      if (!live || was.busy !== st.busy || JSON.stringify(was.result) !== JSON.stringify(st.result)) renderSettingsPage();      // 開始、做完：整頁換（按鈕、欄位開關）
      else live.innerHTML = fsLiveHTML();                                                       // 只是進度：只換進度那一塊
    },
    phrases: (st) => { S.phrases = st; if (S.view === "settings" && S.ui.tab === "general" && !(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.phraseEdit)) { const sec = $("phrase-section"); if (sec) sec.innerHTML = `<div><h2>${esc(t("ph_title"))}</h2><div class="sub">${esc(t("ph_hint"))}</div></div>${phrasebookHTML()}`; } },
    profiles: (names) => { S.profiles = Array.isArray(names) ? names : []; renderMode(); },
    wordbook: (st) => { S.wordbook = st; if (st && "locked" in st) S.wordLocked = !!st.locked; if (S.view === "settings" && S.ui.tab === "learn") { loadWords(); loadStudy(); } },
    recaps: (st) => { S.recaps = st; if (S.view === "settings" && S.ui.tab === "history") { paintHistory(); if (st.state !== "thinking") loadRecaps(); } },
    stream: (st) => { S.stream = st; if (S.view === "settings" && S.ui.tab === "overlay") renderSettingsPage(); },
    game: (g) => { S.game = g; if (S.view === "settings" && (S.ui.tab === "vocab" || S.ui.tab === "screen")) renderSettingsPage(); },
    lessons: (items) => { S.lessons = items; if (S.view === "settings" && S.ui.tab === "vocab") renderSettingsPage(); },
    memory: (m) => { S.memory = m; if (S.view === "settings" && S.ui.tab === "vocab" && !document.activeElement.closest("form")) renderSettingsPage(); },
    levels: (levels) => { S.ui.levels = levels; paintLevels(); },
    speakers: (d) => {      // 分辨說話者：模型的狀態、多了一個人、有人改了名字
      const before = S.speakers || {};
      S.speakers = d;
      const percent = $("spk-percent");
      if (percent && d.state === "downloading" && before.state === "downloading") { percent.textContent = t("spk_downloading", { mb: d.mb, percent: d.percent || 0 }); return; }
      const at = (document.activeElement && document.activeElement.dataset) || {};
      const typing = at.speaker || at.spkLang;      // 正在打名字、正在選語言：不要重畫把字洗掉、把選單關掉
      if (S.view === "settings" && S.ui.tab === "audio" && !S.ui.live && !typing) renderSettingsPage();
      const sign = (x) => JSON.stringify([x.on, x.run, (x.people || []).map((p) => [p.id, p.name])]);
      if (sign(before) !== sign(d)) renderMessages();
    },
    speech_gpu: (d) => {
      const before = S.speechGpu || {};
      S.speechGpu = d;
      const percent = $("sgpu-percent");
      if (percent && d.state === "downloading" && before.state === "downloading") percent.textContent = t("sgpu_downloading", { percent: d.percent || 0 });
      else if (S.view === "settings" && S.ui.tab === "audio" && !S.ui.live) renderSettingsPage();
    },
    delay: (d) => { S.delay = d; const note = $("delay-note"); if (note) note.querySelector("span").textContent = delayText(); },
    vu: (d) => { S.vu = d; paintVu(); },
    find_mic: (d) => {
      if (d.state === "cancelled") S.ui.find = null;
      else if (d.state === "found" && !d.previous) {
        S.ui.find = null;
        toast(t(d.changed ? "find_found" : "find_same", { name: d.name }), 6000);
      } else S.ui.find = d;      // 換了麥克風：留在畫面上，可以按「換回去」
      renderMicViews();
    },
    notice: (d) => {
      const params = d.lang ? { ...d, lang: langName(d.lang) } : { ...d };
      if (d.error) params.error = why(d.error);      // 電腦回報的原文不直接顯示：一句白話，原文在「詳細」裡
      toast(t("n_" + d.code, params), 7000, /failed|small/.test(d.code) ? "warn" : "info", d.error);
    },
    overlay: (d) => {
      const before = S.overlay || {};
      S.overlay = d;
      renderOverlayState();
      if (d.rect && S.ui.screens && !S.ui.mapDrag) { S.ui.screens.rect = d.rect; paintMapBox(); }      // 在真的螢幕上拖：螢幕圖跟著動
      if (S.view === "settings" && S.ui.tab === "overlay" && (before.editing !== d.editing || before.running !== d.running)) {
        renderSettingsPage();
        if (before.running !== d.running) loadScreens();
      }
    },
    history: (d) => {      // 有新的句子記下來了（或清掉了）：正在看歷史頁就更新，等一下再查，免得連續幾句一直閃
      S.history = d;
      if (S.view !== "settings" || S.ui.tab !== "history") return;
      clearTimeout(histTimer);
      histTimer = setTimeout(() => loadHistory(), 600);
    },
    update_offer: (d) => {      // 程式開著的時候查到新版本（空的 = 提醒收起來了）
      S.updateOffer = d && d.version ? d : null;
      if (!S.updateOffer) S.ui.upReview = false;
      renderUpdateBanner(); renderOverlay();
    },
    storage: (d) => { S.ui.storage = d; if (S.view === "settings" && S.ui.tab === "storage") renderSettingsPage(); },
    storage_move: (d) => {      // 搬的進度：只改數字和進度條，不重畫整頁
      if (S.ui.storage) S.ui.storage.moving = d;
      const text = $("store-moving-text"), bar = $("store-moving-bar");
      if (text) text.textContent = t("sto_moving", { folder: d.to, done: sizeText(d.done), total: d.total ? sizeText(d.total) : "…" });
      if (bar) bar.style.width = (d.total ? Math.round(100 * d.done / d.total) : 0) + "%";
    },
    hotkeys: (d) => { healthSoon(); S.hotkeys = d; if (S.view === "settings" && S.ui.tab === "general") renderSettingsPage(); },
    saved: (d) => flashSaved(d.what === "region" && d.id ? "#region-" + d.id : d.what),
    screen_stats: (d) => {      // 讀螢幕的統計：直接換那一行字，不重畫整頁（免得正在打的名字被打斷）
      S.screenStats = d;
      Object.keys(d).forEach((id) => { const el = $("rstat-" + id); if (el) el.textContent = regionStats(id); });
    },
    view: (d) => { if (d.view !== S.view) showView(d.view); },
    region_done: () => {
      if (S.view === "wizard") renderWizard();
      if (S.view === "settings") renderSettingsPage();
    }
  };

  function connect() {
    const es = new EventSource("/api/events?t=" + encodeURIComponent(TOKEN));
    let opened = false;
    es.onopen = () => { if (opened) load(); opened = true; };
    Object.keys(handlers).forEach((name) => {
      es.addEventListener(name, (e) => { try { handlers[name](JSON.parse(e.data)); } catch (err) { console.error(name, err); } });
    });
  }

  async function load() {
    const st = await get("/api/state");
    if (!st || st.error) { setTimeout(load, 1000); return false; }
    S.cfg = st.config; S.phase = st.phase; S.detail = st.detail || {}; S.gpu = st.gpu; S.mode = st.mode;
    S.fallback = st.fallback; S.sources = st.sources; S.messages = st.messages; S.glossary = st.glossary; S.game = st.game || {}; S.stream = st.stream || {}; S.speak = st.speak || {}; S.replies = st.replies || {}; S.words = st.words || {}; S.langs = st.langs || {}; S.wordbook = st.wordbook || S.wordbook; S.phrases = st.phrases || S.phrases; S.filesubs = st.filesubs || S.filesubs; S.recaps = st.recaps || S.recaps; S.lessons = st.lessons || []; S.memory = st.memory || S.memory;
    S.private = !!st.private; S.quality = st.quality || {}; S.corrections = st.corrections || {}; S.album = st.album || []; S.templates = st.templates || []; S.marks = st.marks || []; S.scenarios = st.scenarios || {};
    S.speakers = st.speakers || {}; S.speechGpu = st.speech_gpu || {}; S.delay = st.delay || null; S.pttKeys = st.ptt_keys || []; S.screenStats = st.screen_stats || {};
    S.changes = st.changes || {};
    S.whatsNew = st.whats_new || [];
    S.update = st.update || {};
    S.updateOffer = st.update_offer && st.update_offer.version ? st.update_offer : null;
    if (st.updated_from && !S.whatsNew.length) {      // 剛自動更新（或退回）完第一次開：說一次
      toast(t(S.update.skipped === st.updated_from ? "up_back_done" : "up_done", { version: st.version }), 12000);
      post("/api/seen", { update: true });
    }
    S.version = st.version; S.canWindow = st.can_window; S.overlay = st.overlay || S.overlay; S.record = st.record || S.record;
    S.hotkeys = st.hotkeys || S.hotkeys; S.history = st.history || S.history; S.settingsBackup = st.settings_backup || null; S.tips = st.tips || []; S.profiles = st.profiles || []; S.saver = st.saver || S.saver; S.safeMode = !!st.safe_mode; S.secure = !!st.secure; S.portable = !!st.portable; S.wordLocked = !!(st.wordbook || {}).locked;
    const view = S.cfg.setup_done ? (st.view === "wizard" ? "main" : st.view) : "wizard";
    app.dataset.view = S.view = view;
    renderAll();
    const splash = $("splash");
    if (splash) { splash.classList.add("gone"); setTimeout(() => splash.remove(), 400); }
    if (view !== st.view) post("/api/view", { view });
    if (view === "settings") { renderSettings(); tabOpened(); }
    return true;
  }

  load().then(connect);
})();
