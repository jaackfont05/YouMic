const $ = (id) => document.getElementById(id);
const deviceSelect = $('device');
const toggleBtn = $('toggle');
const refreshBtn = $('refresh');
const monitorChk = $('monitor');
const statusEl = $('status');
const errorEl = $('error');
const gate = $('permission-gate');
const grantBtn = $('grant');

const STORAGE_KEY = 'youmic.prefs';

let running = false;

function setStatus(kind, text) {
  statusEl.className = `status ${kind}`;
  statusEl.textContent = text;
}

function setError(msg) {
  if (!msg) {
    errorEl.hidden = true;
    errorEl.textContent = '';
    return;
  }
  errorEl.hidden = false;
  errorEl.textContent = msg;
}

async function hasDeviceLabels() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.some((d) => d.kind === 'audiooutput' && d.label);
}

function openPermissionPage() {
  // Must be done from a normal tab — calling getUserMedia from the popup
  // closes the popup, which Chrome treats as the user dismissing the prompt.
  chrome.tabs.create({ url: chrome.runtime.getURL('permission.html') });
  window.close();
}

async function loadDevices() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const outputs = devices.filter((d) => d.kind === 'audiooutput');

  deviceSelect.innerHTML = '';
  if (outputs.length === 0) {
    const opt = document.createElement('option');
    opt.textContent = 'No output devices found';
    opt.disabled = true;
    deviceSelect.appendChild(opt);
    return;
  }

  for (const d of outputs) {
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `Output (${d.deviceId.slice(0, 6)}…)`;
    deviceSelect.appendChild(opt);
  }

  const stored = await chrome.storage.local.get(STORAGE_KEY);
  const prefs = stored[STORAGE_KEY] || {};
  if (prefs.sinkId && outputs.some((d) => d.deviceId === prefs.sinkId)) {
    deviceSelect.value = prefs.sinkId;
  } else {
    const cable = outputs.find((d) => /CABLE Input/i.test(d.label));
    if (cable) deviceSelect.value = cable.deviceId;
  }

  if (typeof prefs.monitor === 'boolean') monitorChk.checked = prefs.monitor;
}

async function savePrefs() {
  const prefs = {
    sinkId: deviceSelect.value,
    monitor: monitorChk.checked
  };
  await chrome.storage.local.set({ [STORAGE_KEY]: prefs });
}

function setRunningUI(isRunning) {
  running = isRunning;
  if (isRunning) {
    toggleBtn.textContent = 'Stop';
    toggleBtn.classList.add('stop');
    setStatus('running', 'capturing');
  } else {
    toggleBtn.textContent = 'Start';
    toggleBtn.classList.remove('stop');
    setStatus('idle', 'idle');
  }
}

async function refreshState() {
  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'STATE' });
  if (res?.ok) setRunningUI(res.state.running);
}

toggleBtn.addEventListener('click', async () => {
  setError('');
  toggleBtn.disabled = true;
  try {
    if (running) {
      const res = await chrome.runtime.sendMessage({ target: 'background', type: 'STOP' });
      if (!res?.ok) throw new Error(res?.error || 'Failed to stop.');
      setRunningUI(false);
    } else {
      await savePrefs();
      const res = await chrome.runtime.sendMessage({
        target: 'background',
        type: 'START',
        sinkId: deviceSelect.value,
        monitor: monitorChk.checked
      });
      if (!res?.ok) throw new Error(res?.error || 'Failed to start.');
      setRunningUI(true);
    }
  } catch (err) {
    setError(err.message || String(err));
    setStatus('error', 'error');
  } finally {
    toggleBtn.disabled = false;
  }
});

refreshBtn.addEventListener('click', () => loadDevices().catch((e) => setError(e.message)));

deviceSelect.addEventListener('change', savePrefs);
monitorChk.addEventListener('change', savePrefs);

grantBtn.addEventListener('click', () => {
  setError('');
  openPermissionPage();
});

(async function init() {
  try {
    await refreshState();
    if (await hasDeviceLabels()) {
      gate.hidden = true;
      await loadDevices();
    } else {
      gate.hidden = false;
    }
  } catch (err) {
    setError(err.message || String(err));
  }
})();
