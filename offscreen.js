let session = null;

async function start({ streamId, sinkId, monitor }) {
  if (session) await stop();

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });

  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(stream);

  const cableDest = audioCtx.createMediaStreamDestination();
  source.connect(cableDest);

  const sinkAudio = document.getElementById('sink');
  sinkAudio.srcObject = cableDest.stream;

  if (sinkId && typeof sinkAudio.setSinkId === 'function') {
    try {
      await sinkAudio.setSinkId(sinkId);
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      audioCtx.close();
      throw new Error(`setSinkId failed: ${err.message}`);
    }
  }
  await sinkAudio.play();

  let monitorNode = null;
  if (monitor) {
    monitorNode = audioCtx.destination;
    source.connect(monitorNode);
  }

  session = { stream, audioCtx, source, cableDest, sinkAudio, monitorNode };
}

async function stop() {
  if (!session) return;
  try { session.source.disconnect(); } catch (_) {}
  try { session.stream.getTracks().forEach((t) => t.stop()); } catch (_) {}
  try { session.sinkAudio.pause(); session.sinkAudio.srcObject = null; } catch (_) {}
  try { await session.audioCtx.close(); } catch (_) {}
  session = null;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return;

  (async () => {
    try {
      if (msg.type === 'START') {
        await start({ streamId: msg.streamId, sinkId: msg.sinkId, monitor: msg.monitor });
        sendResponse({ ok: true });
      } else if (msg.type === 'STOP') {
        await stop();
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: `Unknown type: ${msg.type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err.message || String(err) });
    }
  })();

  return true;
});
