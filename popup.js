// Export Cookie JSON for Puppeteer — popup logic (safety-first model).
// Cookie values are never rendered in the DOM. They live in memory only long
// enough to serialize into the downloaded file.

const SAMESITE_MAP = {
  no_restriction: "None",
  unspecified: "Lax",
  lax: "Lax",
  strict: "Strict"
};

const FORMATS = {
  puppeteer:      { label: "Puppeteer",      hint: "page.setCookie()" },
  playwright:     { label: "Playwright",     hint: "context.addCookies()" },
  editthiscookie: { label: "EditThisCookie", hint: "JSON" },
  netscape:       { label: "Netscape",       hint: "cookies.txt" }
};

const state = {
  tab: null,
  domain: "",
  scope: "current",
  format: "puppeteer",
  cookies: [],
  theme: "light",
  loading: true
};

const $ = (sel) => document.querySelector(sel);

const els = {
  body: document.body,
  themeToggle: $("#themeToggle"),
  favicon: $("#favicon"),
  currentDomain: $("#currentDomain"),
  currentUrl: $("#currentUrl"),
  scopeRadios: Array.from(document.querySelectorAll('input[name="scope"]')),
  statTotal: $("#statTotal"),
  statSecure: $("#statSecure"),
  statHttpOnly: $("#statHttpOnly"),
  statSession: $("#statSession"),
  formatBtn: $("#formatBtn"),
  formatBtnLabel: $("#formatBtnLabel"),
  formatBtnHint: $("#formatBtnHint"),
  formatDropdown: $("#formatDropdown"),
  formatMenu: $("#formatMenu"),
  downloadBtn: $("#downloadBtn"),
  actionHint: $("#actionHint"),
  toast: $("#toast")
};

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

async function init() {
  await loadPreferences();
  applyTheme(state.theme);
  applyFormat(state.format);

  els.favicon.addEventListener("error", () => {
    els.favicon.removeAttribute("src");
  });

  state.tab = await getActiveTab();
  if (state.tab?.url) {
    try {
      const u = new URL(state.tab.url);
      state.domain = u.hostname;
      els.currentDomain.textContent = u.hostname || "(no domain)";
      els.currentUrl.textContent = u.href;
      const faviconUrl = buildFaviconUrl(u.href);
      if (faviconUrl) els.favicon.src = faviconUrl;
    } catch {
      els.currentDomain.textContent = "Not a web page";
      els.currentUrl.textContent = state.tab.url;
    }
  } else {
    els.currentDomain.textContent = "No active tab";
    els.currentUrl.textContent = "";
  }

  wireEvents();
  await refreshCookies();
}

function buildFaviconUrl(pageUrl) {
  try {
    const u = new URL(chrome.runtime.getURL("/_favicon/"));
    u.searchParams.set("pageUrl", pageUrl);
    u.searchParams.set("size", "32");
    return u.toString();
  } catch {
    return "";
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab || null;
}

async function loadPreferences() {
  const prefs = await chrome.storage.local.get(["theme", "format", "scope"]);
  if (prefs.theme === "dark" || prefs.theme === "light") state.theme = prefs.theme;
  else state.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  if (prefs.format && FORMATS[prefs.format]) state.format = prefs.format;
  if (prefs.scope === "all" || prefs.scope === "current") state.scope = prefs.scope;
  els.scopeRadios.forEach((r) => { r.checked = r.value === state.scope; });
}

function savePreference(key, value) {
  chrome.storage.local.set({ [key]: value }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function wireEvents() {
  els.themeToggle.addEventListener("click", () => {
    const next = state.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    savePreference("theme", next);
  });

  els.scopeRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) {
        state.scope = radio.value;
        savePreference("scope", state.scope);
        refreshCookies();
      }
    });
  });

  els.downloadBtn.addEventListener("click", () => downloadFile());

  els.formatBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = els.formatDropdown.classList.toggle("dropdown--open");
    els.formatBtn.setAttribute("aria-expanded", String(open));
  });

  els.formatMenu.addEventListener("click", (e) => {
    const li = e.target.closest("li[data-format]");
    if (!li) return;
    applyFormat(li.dataset.format);
    savePreference("format", li.dataset.format);
    closeFormatDropdown();
  });

  document.addEventListener("click", (e) => {
    if (!els.formatDropdown.contains(e.target)) closeFormatDropdown();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeFormatDropdown();
  });
}

function closeFormatDropdown() {
  els.formatDropdown.classList.remove("dropdown--open");
  els.formatBtn.setAttribute("aria-expanded", "false");
}

function applyTheme(theme) {
  state.theme = theme;
  els.body.dataset.theme = theme;
}

function applyFormat(format) {
  state.format = format;
  const meta = FORMATS[format] || FORMATS.puppeteer;
  els.formatBtnLabel.textContent = meta.label;
  els.formatBtnHint.textContent = meta.hint;
  Array.from(els.formatMenu.querySelectorAll("li")).forEach((li) => {
    li.setAttribute("aria-selected", String(li.dataset.format === format));
  });
}

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

async function refreshCookies() {
  setLoading(true);
  try {
    state.cookies = await fetchCookies();
  } catch (err) {
    console.error(err);
    state.cookies = [];
    toast("Could not read cookies", "error");
  }
  setLoading(false);
  updateStats();
  updateActionState();
}

async function fetchCookies() {
  if (state.scope === "all") {
    // In split incognito context, getAll({}) returns only incognito cookies
    return await chrome.cookies.getAll({});
  }
  if (!state.tab?.url) return [];

  // Use storeId from the tab to get cookies from the correct cookie store
  const storeId = state.tab.cookieStoreId;
  const params = { url: state.tab.url };
  if (storeId) params.storeId = storeId;

  const fromUrl = await chrome.cookies.getAll(params);

  // Also get cookies by domain if we have one
  let fromDomain = [];
  if (state.domain) {
    const domainParams = { domain: state.domain };
    if (storeId) domainParams.storeId = storeId;
    fromDomain = await chrome.cookies.getAll(domainParams);
  }

  const seen = new Set();
  const merged = [];
  for (const c of [...fromUrl, ...fromDomain]) {
    const key = cookieKey(c);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(c);
  }
  return merged;
}

function cookieKey(c) {
  return `${c.domain}|${c.path}|${c.name}|${c.storeId || ""}`;
}

function setLoading(loading) {
  state.loading = loading;
  if (loading) {
    els.actionHint.classList.remove("hidden");
    els.actionHint.innerHTML =
      '<div class="spinner spinner--sm"></div><span>Reading cookies...</span>';
  }
}

function updateStats() {
  const c = state.cookies;
  els.statTotal.textContent = c.length;
  els.statSecure.textContent = c.filter((x) => x.secure).length;
  els.statHttpOnly.textContent = c.filter((x) => x.httpOnly).length;
  els.statSession.textContent = c.filter((x) => x.session).length;
}

function updateActionState() {
  const n = state.cookies.length;
  els.downloadBtn.disabled = n === 0;
  if (n === 0) {
    els.actionHint.classList.remove("hidden");
    els.actionHint.textContent = state.scope === "current"
      ? "No cookies found for this site."
      : "No cookies found in this browser.";
    return;
  }
  els.actionHint.classList.remove("hidden");
  const noun = n === 1 ? "cookie" : "cookies";
  els.actionHint.textContent = state.scope === "current"
    ? `${n} ${noun} will be exported for ${state.domain || "this site"}.`
    : `${n} ${noun} will be exported (all browser cookies).`;
}

// ---------------------------------------------------------------------------
// Output formats
// ---------------------------------------------------------------------------

function toPuppeteerCookies(cookies) {
  return cookies.map((c) => {
    const out = {
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || "/",
      secure: !!c.secure,
      httpOnly: !!c.httpOnly,
      sameSite: SAMESITE_MAP[c.sameSite] || "Lax",
      expires: !c.session && c.expirationDate ? Math.floor(c.expirationDate) : -1
    };
    return out;
  });
}

function toPlaywrightCookies(cookies) {
  return cookies.map((c) => {
    const out = {
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || "/",
      secure: !!c.secure,
      httpOnly: !!c.httpOnly,
      sameSite: SAMESITE_MAP[c.sameSite] || "Lax"
    };
    if (!c.session && c.expirationDate) out.expires = Math.floor(c.expirationDate);
    return out;
  });
}

function toEditThisCookie(cookies) {
  return cookies.map((c, i) => ({
    domain: c.domain,
    expirationDate: c.expirationDate,
    hostOnly: !!c.hostOnly,
    httpOnly: !!c.httpOnly,
    name: c.name,
    path: c.path,
    sameSite: SAMESITE_MAP[c.sameSite] || "no_restriction",
    secure: !!c.secure,
    session: !!c.session,
    storeId: c.storeId || "0",
    value: c.value,
    id: i + 1
  }));
}

function toNetscape(cookies) {
  const lines = [
    "# Netscape HTTP Cookie File",
    "# https://curl.se/docs/http-cookies.html",
    "# Exported by Cookie JSON Export",
    ""
  ];
  for (const c of cookies) {
    const includeSub = c.domain.startsWith(".") ? "TRUE" : "FALSE";
    const expires = c.session ? 0 : Math.floor(c.expirationDate || 0);
    lines.push([
      c.domain,
      includeSub,
      c.path || "/",
      c.secure ? "TRUE" : "FALSE",
      expires,
      c.name,
      c.value
    ].join("\t"));
  }
  return lines.join("\n");
}

function buildOutput() {
  const cookies = state.cookies;
  if (state.format === "netscape") {
    return { data: toNetscape(cookies), mime: "text/plain", ext: "txt" };
  }
  let payload;
  if (state.format === "playwright") payload = toPlaywrightCookies(cookies);
  else if (state.format === "editthiscookie") payload = toEditThisCookie(cookies);
  else payload = toPuppeteerCookies(cookies);
  return {
    data: JSON.stringify(payload, null, 2),
    mime: "application/json",
    ext: "json"
  };
}

function buildFilename(ext) {
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  const host = state.scope === "all"
    ? "all-cookies"
    : (state.domain || "cookies").replace(/[^a-z0-9._-]/gi, "_");
  return `${host}_${state.format}_${stamp}.${ext}`;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function downloadFile() {
  if (state.cookies.length === 0) return;
  const { data, mime, ext } = buildOutput();
  const filename = buildFilename(ext);
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
      conflictAction: "uniquify"
    });
    toast(`Saved ${filename}`, "success");
  } catch (err) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(`Saved ${filename}`, "success");
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------

let toastTimer = null;
function toast(message, kind = "default") {
  els.toast.textContent = message;
  els.toast.className = "toast toast--show";
  if (kind === "success") els.toast.classList.add("toast--success");
  if (kind === "error") els.toast.classList.add("toast--error");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove("toast--show");
  }, 1800);
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
  init().catch((err) => {
    console.error(err);
    toast("Failed to initialize", "error");
  });
});
