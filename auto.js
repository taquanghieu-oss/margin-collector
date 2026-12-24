// Tự nạp các danh mục mới vào tool bằng chính parser của tool
(() => {
  const KEY = 'marginImported';
  const done = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const mark = (id, v) => { const d = done(); d[id] = v; localStorage.setItem(KEY, JSON.stringify(d)); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:3000;max-width:420px;max-height:60vh;overflow:auto;background:#fff;border:1px solid #2196F3;border-radius:6px;padding:10px;font-size:12px;box-shadow:0 2px 10px rgba(0,0,0,.2)';
  bar.innerHTML = '<button id="autoUpdate">🔄 Cập nhật ngay</button> <span id="autoWhen"></span><div id="autoReport"></div>';
  document.body.appendChild(bar);
  let busy = false;

  async function importItem(item) {
    const msgs = [];
    const oc = window.confirm, oa = window.alert;
    window.confirm = m => { msgs.push(m.split('\n')[0]); return false; }; // có cảnh báo thì KHÔNG tự lưu
    window.alert = m => msgs.push(m);
    try {
      const res = await fetch('files/' + item.id);
      document.getElementById('brokerSelect').value = item.broker;
      lastPdfFilenameDate = null;
      const box = document.getElementById('markdownInput');
      box.value = '';
      if (item.kind === 'pdf') await handlePdfSelect({ target: { files: [new File([await res.blob()], item.name, { type: 'application/pdf' })], value: '' } });
      else box.value = await res.text();
      const stocks = box.value ? extractSmartColumns(box.value, item.broker) : [];
      if (msgs.length) return { held: msgs.join(' ') };
      if (!stocks.length) return { held: 'Không đọc được mã nào' };
      const versions = sortedVersions(getData()[item.broker] || []);
      const prev = versions[versions.length - 1];
      if (prev) {
        if (JSON.stringify(prev.stocks) === JSON.stringify(stocks)) return { same: true };
        if (stocks.length < prev.stocks.length * 0.9) return { held: `Chỉ đọc được ${stocks.length} mã, bản trước ${prev.stocks.length}` };
      }
      parseMarkdown();
      if (msgs.length) return { held: msgs.join(' ') };
      return { saved: stocks.length };
    } finally { window.confirm = oc; window.alert = oa; box_clear(); }
  }
  function box_clear() { document.getElementById('markdownInput').value = ''; document.getElementById('brokerSelect').value = ''; }

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const s = await (await fetch('state.json', { cache: 'no-store' })).json();
      for (const item of s.items) {
        if (done()[item.id]) continue;
        let r;
        try { r = await importItem(item); } catch (e) { r = { held: e.message }; }
        mark(item.id, { ...r, broker: item.broker, name: item.name });
      }
      const d = done();
      const rows = Object.entries(s.last?.brokers || {}).map(([b, x]) => {
        if (!x.ok) return `<div style="color:#c62828">❌ ${esc(b)}: ${esc(x.error)}</div>`;
        const held = Object.values(d).filter(v => v.broker === b && v.name === x.name && v.held)[0];
        const notes = (x.notes || []).map(n => `<div style="color:#e65100">⚠️ ${esc(n)}</div>`).join('');
        return (held ? `<div style="color:#c62828">⛔ ${esc(b)} chưa lưu: ${esc(held.held)} (${esc(x.name)})</div>` : `<div style="color:#2e7d32">✅ ${esc(b)}: ${esc(x.name)}${x.isNew ? ' (mới)' : ''}</div>`) + notes;
      }).join('');
      document.getElementById('autoWhen').textContent = s.last ? 'Quét lúc ' + new Date(s.last.at).toLocaleString('vi-VN') : 'Chưa quét lần nào';
      document.getElementById('autoReport').innerHTML = (s.last?.error ? `<div style="color:#c62828">❌ ${esc(s.last.error)}</div>` : '') + rows;
    } catch { document.getElementById('autoWhen').textContent = '❌ Không đọc được dữ liệu thu thập'; }
    finally { busy = false; }
  }
  document.getElementById('autoUpdate').onclick = () => window.open('https://github.com/taquanghieu-oss/margin-collector/actions/workflows/collect.yml', '_blank'); // bấm Run workflow ở trang đó
  refresh(); setInterval(refresh, 60000);
})();
