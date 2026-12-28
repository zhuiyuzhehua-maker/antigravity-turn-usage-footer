(function () {
  const toggleBtn = document.getElementById('toggleBtn');
  const rescanBtn = document.getElementById('rescanBtn');
  const pagesEl = document.getElementById('pages');
  const countEl = document.getElementById('count');
  const syncAtEl = document.getElementById('syncAt');
  let currentEnabled = true;

  function render(data) {
    currentEnabled = Boolean(data.enabled);
    toggleBtn.textContent = currentEnabled ? '已开启' : '已暂停';
    toggleBtn.classList.toggle('off', !currentEnabled);
    pagesEl.textContent = String(data.connectedPages ?? 0);
    countEl.textContent = String(data.renderedCount ?? 0);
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

  rescanBtn.addEventListener('click', async () => {
    const res = await fetch('/api/rescan', { method: 'POST' });
    if (res.ok) render(await res.json());
  });

  refresh().catch(() => {});
  setInterval(() => refresh().catch(() => {}), 3000);
})();
