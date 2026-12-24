// Tự nạp các danh mục mới vào tool bằng chính parser của tool
(() => {
  const KEY = 'marginImported';
  const done = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const mark = (id, v) => { const d = done(); d[id] = v; localStorage.setItem(KEY, JSON.stringify(d)); };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:3000;max-width:420px;max-height:60vh;overflow:auto;background:#fff;border:1px solid #2196F3;border-radius:6px;padding:10px;font-size:12px;box-shadow:0 2px 10px rgba(0,0,0,.2)';
  bar.innerHTML = '<button id="autoUpdate">🔄 Cập nhật ngay</button> <span id="autoWhen"></span><div id="autoMsg" style="font-weight:600;margin:6px 0"></div><div id="autoReport"></div><a href="#" id="autoForget" style="font-size:11px;color:#666">Xóa mã truy cập trên máy này</a>';
  document.body.appendChild(bar);
  let busy = false, items = [];

  async function importItem(item, force) {
    const msgs = [];
    const oc = window.confirm, oa = window.alert;
    if (!force) { // có cảnh báo thì KHÔNG tự lưu; khi người dùng bấm lưu thì để hộp thoại hiện ra
      window.confirm = m => { msgs.push(m.split('\n')[0]); return false; };
      window.alert = m => msgs.push(m);
    }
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
        if (force) {
          const codes = a => a.map(x => x['Mã CK']);
          const now = new Set(codes(stocks)), old = new Set(codes(prev.stocks));
          const gone = [...old].filter(c => !now.has(c)), added = [...now].filter(c => !old.has(c));
          const list = a => a.length ? a.slice(0, 60).join(', ') + (a.length > 60 ? '…' : '') : 'không có';
          if (!oc(`${item.broker}: bản mới ${stocks.length} mã, bản đang lưu ${prev.stocks.length} mã.\n\nBị bớt (${gone.length}): ${list(gone)}\n\nThêm mới (${added.length}): ${list(added)}\n\nLưu bản mới này?`)) return { cancelled: true };
        } else if (stocks.length < prev.stocks.length * 0.9) return { held: `Chỉ đọc được ${stocks.length} mã, bản trước ${prev.stocks.length}` };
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
      const s = await (await fetch('state.json?t=' + Date.now(), { cache: 'no-store' })).json();
      for (const item of s.items) {
        if (done()[item.id]) continue;
        let r;
        try { r = await importItem(item); } catch (e) { r = { held: e.message }; }
        mark(item.id, { ...r, broker: item.broker, name: item.name });
      }
      const d = done();
      const rows = Object.entries(s.last?.brokers || {}).map(([b, x]) => {
        if (!x.ok) return `<div style="color:#c62828">❌ ${esc(b)}: ${esc(x.error)}</div>`;
        const [id, held] = Object.entries(d).find(([, v]) => v.broker === b && v.name === x.name && v.held) || [];
        const notes = (x.notes || []).map(n => `<div style="color:#e65100">⚠️ ${esc(n)}</div>`).join('');
        return (held ? `<div style="color:#c62828">⛔ ${esc(b)} chưa lưu: ${esc(held.held)} (${esc(x.name)}) <button data-force="${esc(id)}">Xem và lưu bản này</button></div>` : `<div style="color:#2e7d32">✅ ${esc(b)}: ${esc(x.name)}${x.isNew ? ' (mới)' : ''}</div>`) + notes;
      }).join('');
      items = s.items;
      document.getElementById('autoWhen').textContent = s.last ? 'Quét lúc ' + new Date(s.last.at).toLocaleString('vi-VN') : 'Chưa quét lần nào';
      document.getElementById('autoReport').innerHTML = (s.last?.error ? `<div style="color:#c62828">❌ ${esc(s.last.error)}</div>` : '') + rows;
    } catch { document.getElementById('autoWhen').textContent = '❌ Không đọc được dữ liệu thu thập'; }
    finally { busy = false; }
  }
  // Một chạm: gọi GitHub chạy bộ thu thập bằng mã truy cập (token) chỉ lưu trên trình duyệt này
  const TOKEN = 'collectorToken';
  const API = 'https://api.github.com/repos/taquanghieu-oss/margin-collector/actions/workflows/collect.yml/dispatches';
  const button = document.getElementById('autoUpdate');
  const say = m => { document.getElementById('autoMsg').textContent = m; };
  const lastAt = async () => (await (await fetch('state.json?t=' + Date.now(), { cache: 'no-store' })).json()).last;

  async function update() {
    let token = localStorage.getItem(TOKEN);
    if (!token) {
      token = (window.prompt('Dán mã truy cập GitHub (chỉ cần một lần, lưu trên máy này).\nTạo tại github.com/settings/personal-access-tokens/new:\n- Repository access: chỉ margin-collector\n- Permissions > Actions: Read and write') || '').trim();
      if (!token) return;
    }
    button.disabled = true;
    try {
      const before = (await lastAt())?.at;
      const res = await fetch(API, { method: 'POST', headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ ref: 'main' }) });
      if (!res.ok) {
        if ([401, 403, 404].includes(res.status)) localStorage.removeItem(TOKEN);
        return say(`❌ GitHub từ chối (${res.status}). Kiểm tra lại mã truy cập rồi bấm lại.`);
      }
      localStorage.setItem(TOKEN, token);
      const start = Date.now();
      while (Date.now() - start < 15 * 60000) {
        say(`⏳ Đang quét… ${Math.round((Date.now() - start) / 1000)} giây (thường vài phút, cứ để trang mở)`);
        await new Promise(r => setTimeout(r, 15000));
        const last = await lastAt().catch(() => null);
        if (last && last.at !== before) {
          await refresh();
          const fresh = Object.entries(last.brokers || {}).filter(([, x]) => x.ok && x.isNew).map(([b]) => b);
          const failed = Object.entries(last.brokers || {}).filter(([, x]) => !x.ok).map(([b]) => b);
          return say((fresh.length ? '✅ Quét xong, danh mục mới: ' + fresh.join(', ') : '✅ Quét xong, không có danh mục mới') + (failed.length ? '. Lỗi: ' + failed.join(', ') : ''));
        }
      }
      say('⚠️ Quá 15 phút chưa thấy kết quả. Xem tại tab Actions trên GitHub.');
    } catch (e) { say('❌ ' + e.message); }
    finally { button.disabled = false; }
  }
  button.onclick = update;
  document.getElementById('autoForget').onclick = e => { e.preventDefault(); localStorage.removeItem(TOKEN); say('Đã xóa mã truy cập.'); };
  // Người dùng tự duyệt bản đang bị giữ lại
  document.getElementById('autoReport').onclick = async e => {
    const item = items.find(i => i.id === e.target.dataset?.force);
    if (!item || busy) return;
    busy = true;
    try {
      const r = await importItem(item, true);
      if (r.saved || r.same) { mark(item.id, { ...r, broker: item.broker, name: item.name }); say(`✅ Đã lưu ${item.broker}${r.saved ? ': ' + r.saved + ' mã' : ''}`); }
      else if (!r.cancelled) say('❌ Chưa lưu được: ' + (r.held || ''));
    } catch (err) { say('❌ ' + err.message); }
    finally { busy = false; }
    refresh();
  };
  refresh(); setInterval(refresh, 60000);
})();
