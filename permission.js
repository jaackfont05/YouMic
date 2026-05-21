const grantBtn = document.getElementById('grant');
const status = document.getElementById('status');

grantBtn.addEventListener('click', async () => {
  status.textContent = '';
  status.className = '';
  grantBtn.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    status.textContent = 'Granted. Closing…';
    status.className = 'ok';
    setTimeout(() => window.close(), 800);
  } catch (err) {
    grantBtn.disabled = false;
    status.textContent = `Failed: ${err.message}. Click again, or check chrome://settings/content/microphone.`;
    status.className = 'error';
  }
});
