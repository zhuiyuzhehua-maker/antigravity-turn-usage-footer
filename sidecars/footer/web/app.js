(function () {
  const toggleBtn = document.getElementById('toggleBtn');
  const compactToggleBtn = document.getElementById('compactToggleBtn');
  const rescanBtn = document.getElementById('rescanBtn');
  const pagesEl = document.getElementById('pages');
  const countEl = document.getElementById('count');
  const compactCountEl = document.getElementById('compactCount');
  const syncAtEl = document.getElementById('syncAt');
  let currentEnabled = true;
  let currentCompactEnabled = true;

  function render(data) {
    currentEnabled = Boolean(data.enabled);
    currentCompactEnabled = data.compactEnabled !== false;
    toggleBtn.textContent = currentEnabled ? '已开启' : '已暂停';
    toggleBtn.classList.toggle('off', !currentEnabled);
    if (compactToggleBtn) {
      compactToggleBtn.textContent = currentCompactEnabled ? '已开启' : '已隐藏';
      compactToggleBtn.classList.toggle('off', !currentCompactEnabled);
    }
    pagesEl.textContent = String(data.connectedPages ?? 0);
    countEl.textContent = String(data.renderedCount ?? 0);
    if (compactCountEl) {
      compactCountEl.textContent = String(data.compactCount ?? 0);
    }
    if (data.lastSyncAt) {
      const d = new Date(data.lastSyncAt);
      syncAtEl.textContent = Number.isNaN(d.getTime()) ? '-' : d.toLocaleTimeString('zh-CN', { hour12: false });
    } else {
      syncAtEl.textContent = '-';
    }
  }

  async function refresh() {
    const res = await fetch('/api/status', { cache: 'no-store' });
    if (res.ok) render(await res.json());
  }

  toggleBtn.addEventListener('click', async () => {
    const res = await fetch('/api/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !currentEnabled }),
    });
    if (res.ok) render(await res.json());
  });

  if (compactToggleBtn) {
    compactToggleBtn.addEventListener('click', async () => {
      const res = await fetch('/api/toggle-compact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ compactEnabled: !currentCompactEnabled }),
      });
      if (res.ok) render(await res.json());
    });
  }

  rescanBtn.addEventListener('click', async () => {
    const res = await fetch('/api/rescan', { method: 'POST' });
    if (res.ok) render(await res.json());
  });

  refresh().catch(() => {});
  setInterval(() => refresh().catch(() => {}), 3000);
})();
