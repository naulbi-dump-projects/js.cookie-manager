// Background service worker — sets a contextual badge for the active tab.

const BADGE_COLOR = "#6366f1";

async function updateBadgeForTab(tabId, url) {
  if (!tabId || !url) {
    safeSetText("", tabId);
    return;
  }
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) {
      safeSetText("", tabId);
      return;
    }
    const cookies = await chrome.cookies.getAll({ url });
    const text = cookies.length === 0
      ? ""
      : cookies.length > 99 ? "99+" : String(cookies.length);
    safeSetText(text, tabId);
    chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR, tabId }).catch(() => {});
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ color: "#ffffff", tabId }).catch(() => {});
    }
  } catch {
    safeSetText("", tabId);
  }
}

function safeSetText(text, tabId) {
  chrome.action.setBadgeText({ text, tabId }).catch(() => {});
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    updateBadgeForTab(tabId, tab.url);
  } catch {}
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete" || info.url) {
    updateBadgeForTab(tabId, tab.url);
  }
});

chrome.cookies.onChanged.addListener(async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab) updateBadgeForTab(tab.id, tab.url);
  } catch {}
});

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({ active: true });
    for (const tab of tabs) updateBadgeForTab(tab.id, tab.url);
  } catch {}
});
