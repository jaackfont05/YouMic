const OFFSCREEN_URL = 'offscreen.html';

let captureState = {
  running: false,
  tabId: null,
  tabTitle: null,
  sinkId: null,
  monitor: true
};

async function ensureOffscreen() {
  const has = await chrome.offscreen.hasDocument();
  if (has) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ['USER_MEDIA', 'AUDIO_PLAYBACK'],
    justification: 'Capture and route tab audio to a virtual output device.'
  });
}

async function closeOffscreen() {
  const has = await chrome.offscreen.hasDocument();
  if (has) await chrome.offscreen.closeDocument();
}

async function startCapture({ sinkId, monitor }) {
  // Always tear down any prior session before starting. Service worker
  // restarts can clear captureState while leaving an offscreen document
  // alive that's still holding a tabCapture stream — which causes
  // getMediaStreamId to fail with "Cannot capture a tab with an active
  // stream." Closing the offscreen doc unconditionally releases the stream.
  await stopCapture();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error('No active tab.');
  if (tab.url && /^chrome:\/\//.test(tab.url)) {
    throw new Error('Cannot capture chrome:// pages.');
  }

  await ensureOffscreen();

  const streamId = await new Promise((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (id) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(id);
      }
    });
  });

  const response = await chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'START',
    streamId,
    sinkId,
    monitor
  });

  if (!response || !response.ok) {
    await closeOffscreen();
    throw new Error(response?.error || 'Offscreen failed to start.');
  }

  captureState = {
    running: true,
    tabId: tab.id,
    tabTitle: tab.title || `tab ${tab.id}`,
    sinkId,
    monitor
  };
  return captureState;
}

async function stopCapture() {
  try {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'STOP' });
  } catch (_) {
    // offscreen may already be gone; fall through to close it
  }
  await closeOffscreen();
  captureState = { running: false, tabId: null, tabTitle: null, sinkId: null, monitor: true };
  return captureState;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'background') return;

  (async () => {
    try {
      if (msg.type === 'START') {
        const state = await startCapture({ sinkId: msg.sinkId, monitor: msg.monitor });
        sendResponse({ ok: true, state });
      } else if (msg.type === 'STOP') {
        const state = await stopCapture();
        sendResponse({ ok: true, state });
      } else if (msg.type === 'STATE') {
        sendResponse({ ok: true, state: captureState });
      } else {
        sendResponse({ ok: false, error: `Unknown type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message || String(err) });
    }
  })();

  return true;
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if (captureState.running && captureState.tabId === tabId) {
    await stopCapture();
  }
});

// Service worker startup: reconcile with reality. If an offscreen document
// is still alive from a previous worker lifetime, close it so we start clean.
async function reconcileOnStartup() {
  try {
    if (await chrome.offscreen.hasDocument()) {
      await chrome.offscreen.closeDocument();
    }
  } catch (_) {}
  captureState = { running: false, tabId: null, tabTitle: null, sinkId: null, monitor: true };
}
chrome.runtime.onStartup.addListener(reconcileOnStartup);
chrome.runtime.onInstalled.addListener(reconcileOnStartup);
reconcileOnStartup();
