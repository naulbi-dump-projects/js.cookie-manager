// Incognito Cookie Manager — popup logic.
// Uses "incognito": "split" — runs separately in incognito context.
// cookies.getAll({}) returns only cookies from the current context (incognito).

const SAMESITE_MAP = {
  no_restriction: "None",
  unspecified: "Lax",
  lax: "Lax",
  strict: "Strict"
};

const SAMESITE_REVERSE = {
  none: "no_restriction",
  no_restriction: "no_restriction",
  lax: "lax",
  strict: "strict",
  "": "lax"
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
  scope: "all",
  format: "puppeteer",
  cookies: [],
  theme: "light",
  loading: true,
  mode: "export",
  importFile: null,
  importCookies: [],
  importFormat: null,
  importing: false
};

const $ = (sel) => document.querySelector(sel);

const els = {
  body: document.body,
  themeToggle: $("#themeToggle"),
  modeTabs: Array.from(document.querySelectorAll(".mode-tab")),
  panels: {
    export: $("#panelExport"),
    import: $("#panelImport")
  },
  // Export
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
  // Import
  dropzone: $("#dropzone"),
  fileInput: $("#fileInput"),
  importFileInfo: $("#importFileInfo"),
  fileBadge: $("#fileBadge"),
  fileName: $("#fileName"),
  fileDetail: $("#fileDetail"),
  fileClear: $("#fileClear"),
  importPreview: $("#importPreview"),
  importStatTotal: $("#importStatTotal"),
  importStatDomains: $("#importStatDomains"),
  importStatFormat: $("#importStatFormat"),
  importHint: $("#importHint"),
  importProgress: $("#importProgress"),
  progressFill: $("#progressFill"),
  progressText: $("#progressText"),
  importBtn: $("#importBtn"),
  toast: $("#toast")
};

// ---------------------------------------------------------------------------
// Initialization
// ---------------------------------------------------------------------------

async function init() {
  await loadPreferences();
  applyTheme(state.theme);
  applyFormat(state.format);

  state.tab = await getActiveTab();
  if (state.tab?.url) {
    try {
      const u = new URL(state.tab.url);
      state.domain = u.hostname;
    } catch {}
  }

  wireEvents();
  await refreshCookies();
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
  // Theme
  els.themeToggle.addEventListener("click", () => {
    const next = state.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    savePreference("theme", next);
  });

  // Mode tabs
  els.modeTabs.forEach((tab) => {
    tab.addEventListener("click", () => switchMode(tab.dataset.mode));
  });

  // Export: scope
  els.scopeRadios.forEach((radio) => {
    radio.addEventListener("change", () => {
      if (radio.checked) {
        state.scope = radio.value;
        savePreference("scope", state.scope);
        refreshCookies();
      }
    });
  });

  // Export: download
  els.downloadBtn.addEventListener("click", () => downloadFile());

  // Export: format dropdown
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

  // Import: dropzone
  els.dropzone.addEventListener("click", () => els.fileInput.click());
  els.dropzone.addEventListener("dragover", (e) => { e.preventDefault(); els.dropzone.classList.add("dropzone--over"); });
  els.dropzone.addEventListener("dragleave", () => els.dropzone.classList.remove("dropzone--over"));
  els.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.dropzone.classList.remove("dropzone--over");
    if (e.dataTransfer.files.length) handleImportFile(e.dataTransfer.files[0]);
  });
  els.fileInput.addEventListener("change", () => {
    if (els.fileInput.files.length) handleImportFile(els.fileInput.files[0]);
  });

  // Import: clear file
  els.fileClear.addEventListener("click", clearImportFile);

  // Import: import button
  els.importBtn.addEventListener("click", () => runImport());
}

function switchMode(mode) {
  state.mode = mode;
  els.modeTabs.forEach((t) => {
    t.classList.toggle("mode-tab--active", t.dataset.mode === mode);
  });
  els.panels.export.classList.toggle("panel--active", mode === "export");
  els.panels.import.classList.toggle("panel--active", mode === "import");
  if (mode === "export") refreshCookies();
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
// Export: Cookies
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
    return await chrome.cookies.getAll({});
  }
  if (!state.tab?.url) return [];
  const storeId = state.tab.cookieStoreId;
  const params = { url: state.tab.url };
  if (storeId) params.storeId = storeId;
  const fromUrl = await chrome.cookies.getAll(params);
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
// Export: Output formats
// ---------------------------------------------------------------------------

function toPuppeteerCookies(cookies) {
  return cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || "/",
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: SAMESITE_MAP[c.sameSite] || "Lax",
    expires: !c.session && c.expirationDate ? Math.floor(c.expirationDate) : -1
  }));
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
    "# Exported by Incognito Cookie Manager",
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
    ? "incognito-all-cookies"
    : (state.domain || "cookies").replace(/[^a-z0-9._-]/gi, "_");
  return `${host}_${state.format}_${stamp}.${ext}`;
}

async function downloadFile() {
  if (state.cookies.length === 0) return;
  const { data, mime, ext } = buildOutput();
  const filename = buildFilename(ext);
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  try {
    await chrome.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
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
// Import: File handling
// ---------------------------------------------------------------------------

function handleImportFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext !== "json" && ext !== "txt") {
    toast("Unsupported file type. Use .json or .txt", "error");
    return;
  }

  state.importFile = file;
  const reader = new FileReader();
  reader.onload = () => parseImportFile(reader.result, file.name, ext);
  reader.onerror = () => toast("Failed to read file", "error");
  reader.readAsText(file);
}

function parseImportFile(text, filename, ext) {
  try {
    if (ext === "txt") {
      parseNetscape(text);
    } else {
      const json = JSON.parse(text);
      detectAndParseJson(json);
    }
  } catch (err) {
    console.error(err);
    toast("Failed to parse file: " + err.message, "error");
    clearImportFile();
    return;
  }

  if (state.importCookies.length === 0) {
    toast("No cookies found in file", "error");
    clearImportFile();
    return;
  }

  showImportInfo(filename);
  showImportPreview();
  els.importBtn.disabled = false;
  els.importHint.textContent = `Ready to import ${state.importCookies.length} cookies`;
}

// ---------------------------------------------------------------------------
// Import: Format detection & parsing
// ---------------------------------------------------------------------------

function detectAndParseJson(data) {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Expected a JSON array of cookies");
  }

  const sample = data[0];

  // EditThisCookie: has "id", "hostOnly", "storeId" fields
  if ("id" in sample && "hostOnly" in sample) {
    state.importFormat = "EditThisCookie";
    parseEditThisCookie(data);
    return;
  }

  // Puppeteer: has "expires" as number (can be -1 for session)
  // Playwright: has "sameSite" as "Strict"/"Lax"/"None" (capitalized)
  // Both have: name, value, domain, path, secure, httpOnly, sameSite

  if ("expires" in sample && typeof sample.expires === "number") {
    // Could be Puppeteer or Playwright with expires
    // Puppeteer uses -1 for session, Playwright omits expires for session
    // Check sameSite casing: Playwright uses "Strict"/"Lax"/"None", Puppeteer also uses these
    // Actually both formats are very similar. Puppeteer always has expires (even -1).
    state.importFormat = "Puppeteer";
    parsePuppeteer(data);
    return;
  }

  if ("name" in sample && "domain" in sample && "sameSite" in sample) {
    // Playwright format (no expires for session cookies)
    state.importFormat = "Playwright";
    parsePlaywright(data);
    return;
  }

  throw new Error("Unrecognized JSON format");
}

function parsePuppeteer(data) {
  state.importCookies = data.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || "/",
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: SAMESITE_REVERSE[(c.sameSite || "").toLowerCase()] || "lax",
    expirationDate: c.expires > 0 ? c.expires : undefined
  }));
}

function parsePlaywright(data) {
  state.importCookies = data.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || "/",
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: SAMESITE_REVERSE[(c.sameSite || "").toLowerCase()] || "lax",
    expirationDate: c.expires ? c.expires : undefined
  }));
}

function parseEditThisCookie(data) {
  state.importCookies = data.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain,
    path: c.path || "/",
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: SAMESITE_REVERSE[(c.sameSite || "").toLowerCase()] || "lax",
    expirationDate: c.expirationDate || undefined
  }));
}

function parseNetscape(text) {
  const lines = text.split("\n");
  const cookies = [];
  for (const line of lines) {
    if (line.startsWith("#") || line.trim() === "") continue;
    const parts = line.split("\t");
    if (parts.length < 7) continue;
    const [domain, , path, secure, expires, name, value] = parts;
    const exp = parseInt(expires, 10);
    cookies.push({
      name,
      value,
      domain,
      path: path || "/",
      secure: secure === "TRUE",
      httpOnly: false,
      sameSite: "lax",
      expirationDate: exp > 0 ? exp : undefined
    });
  }
  state.importFormat = "Netscape";
  state.importCookies = cookies;
}

// ---------------------------------------------------------------------------
// Import: UI
// ---------------------------------------------------------------------------

function showImportInfo(filename) {
  els.importFileInfo.classList.remove("hidden");
  els.fileName.textContent = filename;
  const size = state.importFile.size;
  els.fileDetail.textContent = size > 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${size} B`;
  els.fileBadge.textContent = state.importFormat || "JSON";
}

function showImportPreview() {
  els.importPreview.classList.remove("hidden");
  const c = state.importCookies;
  els.importStatTotal.textContent = c.length;
  const domains = new Set(c.map((x) => x.domain.replace(/^\./, "")));
  els.importStatDomains.textContent = domains.size;
  els.importStatFormat.textContent = state.importFormat || "?";
}

function clearImportFile() {
  state.importFile = null;
  state.importCookies = [];
  state.importFormat = null;
  els.fileInput.value = "";
  els.importFileInfo.classList.add("hidden");
  els.importPreview.classList.add("hidden");
  els.importProgress.classList.add("hidden");
  els.importBtn.disabled = true;
  els.importHint.textContent = "Select a cookie file to import";
}

// ---------------------------------------------------------------------------
// Import: Run
// ---------------------------------------------------------------------------

async function runImport() {
  if (state.importing || state.importCookies.length === 0) return;
  state.importing = true;
  els.importBtn.disabled = true;
  els.importProgress.classList.remove("hidden");

  const total = state.importCookies.length;
  let done = 0;
  let errors = 0;

  for (const cookie of state.importCookies) {
    try {
      await setCookie(cookie);
      done++;
    } catch (err) {
      console.warn("Failed to import cookie:", cookie.name, err);
      errors++;
      done++;
    }
    updateProgress(done, total);
  }

  state.importing = false;
  els.importBtn.disabled = false;

  if (errors === 0) {
    toast(`Imported ${total} cookies`, "success");
    els.importHint.textContent = `Successfully imported ${total} cookies`;
  } else {
    toast(`Imported ${done - errors}/${total} (${errors} errors)`, errors === total ? "error" : "success");
    els.importHint.textContent = `${done - errors} imported, ${errors} failed`;
  }

  // Always refresh export stats after import
  refreshCookies();
}

function setCookie(cookie) {
  const params = {
    name: cookie.name,
    value: cookie.value,
    url: buildCookieUrl(cookie),
    path: cookie.path || "/",
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite || "lax"
  };

  if (cookie.expirationDate) {
    params.expirationDate = cookie.expirationDate;
  }

  return chrome.cookies.set(params);
}

function buildCookieUrl(cookie) {
  const domain = cookie.domain.replace(/^\./, "");
  const proto = cookie.secure ? "https" : "http";
  return `${proto}://${domain}${cookie.path || "/"}`;
}

function updateProgress(done, total) {
  const pct = Math.round((done / total) * 100);
  els.progressFill.style.width = pct + "%";
  els.progressText.textContent = `${done} / ${total}`;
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
  }, 2200);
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
