// Tự nạp các danh mục mới vào tool bằng chính parser của tool
(() => {
  const KEY = 'marginImported';
  const done = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const mark = (id, v) => { const d = done(); d[id] = v; localStorage.setItem(KEY, JSON.stringify(d)); };
  const bar = document.getElementById('autoBar');
  bar.innerHTML = '<span id="autoMsg" role="status"></span><span id="autoWhen"></span><button id="autoUpdate">Cập nhật</button>';
  document.getElementById('dataStatus').insertAdjacentHTML('afterend', '<p class="hint" style="margin:10px 0 0"><a href="#" id="autoForget">Xóa mã truy cập GitHub trên máy này</a></p>');
  let busy = false, items = [];

  // cùng công ty, cùng tên file nhưng có bản tải sau -> bản này đã bị công ty thay thế
  const later = i => items.some(x => x !== i && x.broker === i.broker && x.name === i.name && x.at > i.at);
  const reissue = i => items.some(x => x !== i && x.broker === i.broker && x.name === i.name && x.at < i.at);
  const working = () => document.activeElement?.matches?.('input,textarea,select') || document.getElementById('markdownInput').value.trim();

  // Đưa nội dung một danh mục vào ô đọc. Kho chỉ giữ markdown + vị trí chữ, không giữ PDF.
  async function loadItem(item) {
    const get = async ext => { const r = await fetch('files/' + encodeURIComponent(item.id + ext)); if (!r.ok) throw new Error('Không tải được dữ liệu (' + r.status + ')'); return r; };
    const box = document.getElementById('markdownInput');
    if (item.kind === 'md') {
      const layer = await get('.vitri.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json()).catch(() => null);
      if (layer) { usePdfText(unpackPdf(layer), item.name); return; }
      box.value = await (await get('.md')).text(); lastPdfFilenameDate = extractDateFromFilename(item.name); // vẫn đọc được, chỉ thiếu lớp đối chiếu
    } else if (item.kind === 'pdf') await handlePdfSelect({ target: { files: [new File([await (await get('')).blob()], item.name, { type: 'application/pdf' })], value: '' } });
    else box.value = await (await get('')).text();
  }

  async function importItem(item, force) {
    const msgs = [];
    const oc = window.confirm, oa = window.alert;
    if (!force) { // có cảnh báo thì KHÔNG tự lưu; khi người dùng bấm lưu thì để hộp thoại hiện ra
      window.confirm = m => { msgs.push(m.split('\n')[0]); return false; };
      window.alert = m => msgs.push(m);
    }
    try {
      document.getElementById('brokerSelect').value = item.broker;
      lastPdfFilenameDate = null;
      const box = document.getElementById('markdownInput');
      box.value = '';
      await loadItem(item);
      const stocks = box.value ? extractSmartColumns(box.value, item.broker) : [];
      if (msgs.length) return { held: msgs.join(' ') };
      if (!stocks.length) return { held: 'Không đọc được mã nào' };
      const versions = sortedVersions(getData()[item.broker] || []);
      const prev = versions[versions.length - 1];
      if (prev) {
        if (JSON.stringify(prev.stocks) === JSON.stringify(stocks)) { confirmDate(item.broker, stocks, extractDocDate(box.value) || lastPdfFilenameDate); return { same: true }; }
        if (force) {
          const codes = a => a.map(x => x['Mã CK']);
          const now = new Set(codes(stocks)), old = new Set(codes(prev.stocks));
          const gone = [...old].filter(c => !now.has(c)), added = [...now].filter(c => !old.has(c));
          const list = a => a.length ? a.slice(0, 60).join(', ') + (a.length > 60 ? '…' : '') : 'không có';
          if (!oc(`${item.broker}: bản mới ${stocks.length} mã, bản đang lưu ${prev.stocks.length} mã.\n\nBị bớt (${gone.length}): ${list(gone)}\n\nThêm mới (${added.length}): ${list(added)}\n\nLưu bản mới này?`)) return { cancelled: true };
        } else if (stocks.length < prev.stocks.length * 0.9) return { held: `Chỉ đọc được ${stocks.length} mã, bản trước ${prev.stocks.length}` };
      }
      const date = extractDocDate(box.value) || lastPdfFilenameDate;
      if (reissue(item) && versions.some(v => v.date === date) && replaceVersion(item.broker, date, stocks, buildCheck(box.value.trim(), stocks))) return { saved: stocks.length };
      parseMarkdown();
      if (msgs.length) return { held: msgs.join(' ') };
      return { saved: stocks.length };
    } finally { window.confirm = oc; window.alert = oa; box_clear(); }
  }
  // File mới nhưng nội dung không đổi: giữ bản cũ, ghi nhận vẫn còn hiệu lực tới ngày mới
  function confirmDate(broker, stocks, date) {
    const data = getData(), v = latestOf(data[broker])[0];
    if (!v || !date || date <= (v.confirmed || v.date) || JSON.stringify(v.stocks) !== JSON.stringify(stocks)) return;
    v.confirmed = date; saveData(data);
  }
  // Bản đang bị giữ nhưng người dùng đã tự nạp tay rồi thì không nhắc nữa
  function alreadySaved(item) {
    const v = latestOf(getData()[item.broker])[0], d = item.name.match(/(20\d\d)[.\-_]?(\d\d)[.\-_]?(\d\d)(?!\d)/)?.slice(1).join('-') || extractDateFromFilename(item.name);
    return !!(v && d && (v.confirmed || v.date) >= d);
  }
  // Parser vừa được sửa: đọc lại file đã nạp, chỉ thay bản cùng ngày nếu kết quả khác
  async function reread(item) {
    const box = document.getElementById('markdownInput');
    try {
      lastPdfFilenameDate = null;
      await loadItem(item);
      const text = box.value, stocks = extractSmartColumns(text, item.broker), date = extractDocDate(text) || lastPdfFilenameDate;
      const data = getData(), v = (data[item.broker] || []).find(x => x.date === date);
      if (v && stocks.length && reissue(item)) { if (!v.reissued || JSON.stringify(v.stocks) !== JSON.stringify(stocks)) replaceVersion(item.broker, date, stocks, buildCheck(text.trim(), stocks)); return true; }
      if (!v) confirmDate(item.broker, stocks, date);
      if (!v || stocks.length < v.stocks.length) return true;
      const changed = JSON.stringify(v.stocks) !== JSON.stringify(stocks);
      v.stocks = stocks; v.check = buildCheck(text, stocks);
      saveData(data);
      if (changed && latestOf(data[item.broker])[0] === v) recordHistory(item.broker, v);
      else if (changed) { // bản cũ hơn: sửa số trong lịch sử, giữ nguyên thứ tự
        const h = getHistory(), m = new Map(stocks.map(s => [s['Mã CK'], s]));
        Object.entries(h).forEach(([c, a]) => a.forEach(e => { const s = m.get(c); if (s && e.b === item.broker && e.d === v.date && !e.rm) { e.l = s['Tỷ lệ cho vay'] || ''; e.p = s['Giá chặn'] || ''; } }));
        saveHistory(h);
      }
      return true;
    } finally { lastPdfFilenameDate = null; box_clear(); }
  }
  function box_clear() { document.getElementById('markdownInput').value = ''; document.getElementById('brokerSelect').value = ''; document.getElementById('pdfConvertStatus').textContent = ''; document.getElementById('uploadStatus').textContent = ''; }

  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const s = await (await fetch('state.json?t=' + Date.now(), { cache: 'no-store' })).json();
      // Tab mở từ trước còn chạy bản cũ: không nạp gì (tránh đọc sai), tự tải lại trang khi người dùng không gõ dở
      if (s.toolVersion > PARSER_VERSION) {
        say('Tool có bản mới. Bấm Ctrl+F5 để tải lại trang.');
        let tried; try { tried = sessionStorage.getItem('toolReload'); sessionStorage.setItem('toolReload', s.toolVersion); } catch { tried = 'x'; }
        if (!working() && tried !== String(s.toolVersion)) location.replace(location.pathname + '?v=' + Date.now());
        return;
      }
      items = s.items;
      for (const item of s.items) {
        let old = done()[item.id];
        if (later(item)) { mark(item.id, { ...old, broker: item.broker, name: item.name, replaced: true, held: undefined, pv: PARSER_VERSION }); continue; }
        if (old?.held && old.pv !== PARSER_VERSION && !alreadySaved(item)) old = null; // parser mới: thử nạp lại bản từng bị giữ
        if (old && (!old.held || alreadySaved(item)) && old.pv !== PARSER_VERSION && await reread(item).catch(() => false)) mark(item.id, { ...old, pv: PARSER_VERSION });
        if (old) continue;
        let r;
        try { r = await importItem(item); } catch (e) { r = { held: e.message }; }
        mark(item.id, { ...r, broker: item.broker, name: item.name, pv: PARSER_VERSION });
      }
      const d = done();
      // Bản mới nhất của mỗi công ty đang bị giữ lại, kể cả khi lần quét gần nhất bị lỗi
      const newest = Object.fromEntries(items.map(i => [i.broker, i]));
      window.autoState = { ref: s.ref, links: Object.fromEntries(s.items.map(i => [i.broker, i.url])), scan: s.last?.brokers || {}, held: Object.values(newest).filter(i => d[i.id]?.held && !alreadySaved(i)).map(i => ({ id: i.id, broker: i.broker, name: i.name, reason: d[i.id].held })) };
      document.getElementById('autoWhen').textContent = s.last ? 'Quét lúc ' + new Date(s.last.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : 'Chưa quét lần nào';
      loadCatalog();
    } catch { document.getElementById('autoWhen').textContent = '❌ Không đọc được dữ liệu thu thập'; }
    finally { busy = false; }
  }
  // Một chạm: gọi GitHub chạy bộ thu thập bằng mã truy cập (token) chỉ lưu trên trình duyệt này
  const TOKEN = 'collectorToken';
  const API = 'https://api.github.com/repos/taquanghieu-oss/margin-collector/actions/workflows/collect.yml/dispatches';
  const button = document.getElementById('autoUpdate');
  // Đang quét: thanh chạy. Xong và không lỗi: thông báo tự ẩn sau 12 giây. Có lỗi thì giữ lại đến lần quét sau.
  let hide;
  const say = m => {
    const el = document.getElementById('autoMsg'); el.textContent = m; clearTimeout(hide);
    document.getElementById('autoBar').classList.toggle('busy', m.startsWith('⏳'));
    if (m.startsWith('✅') && !/Chưa lấy được|danh mục mới:/.test(m)) hide = setTimeout(() => { el.textContent = ''; }, 12000);
  };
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
        say(`⏳ Đang quét… ${Math.round((Date.now() - start) / 1000)} giây (thường 2-3 phút, cứ để trang mở)`);
        await new Promise(r => setTimeout(r, 15000));
        const last = await lastAt().catch(() => null);
        if (last && last.at !== before) {
          await refresh();
          const fresh = Object.entries(last.brokers || {}).filter(([, x]) => x.ok && x.isNew).map(([b]) => b);
          const failed = Object.entries(last.brokers || {}).filter(([, x]) => !x.ok).map(([b]) => b);
          return say((fresh.length ? '✅ Quét xong, danh mục mới: ' + fresh.join(', ') : '✅ Quét xong, không có danh mục mới') + (failed.length ? `. Chưa lấy được ${failed.join(', ')}, vẫn giữ bản đã lưu` : ''));
        }
      }
      say('⚠️ Quá 15 phút chưa thấy kết quả. Xem tại tab Actions trên GitHub.');
    } catch (e) { say('❌ ' + e.message); }
    finally { button.disabled = false; }
  }
  button.onclick = update;
  document.getElementById('autoForget').onclick = e => { e.preventDefault(); localStorage.removeItem(TOKEN); say('Đã xóa mã truy cập.'); };
  // Người dùng tự duyệt bản đang bị giữ lại
  document.getElementById('notices').onclick = async e => {
    const item = items.find(i => i.id === e.target.dataset.force);
    if (!item || busy) return;
    busy = true;
    try {
      const r = await importItem(item, true);
      if (r.saved || r.same) { mark(item.id, { ...r, broker: item.broker, name: item.name, pv: PARSER_VERSION }); say(`✅ Đã lưu ${item.broker}${r.saved ? ': ' + r.saved + ' mã' : ''}`); }
      else if (!r.cancelled) say('❌ Chưa lưu được: ' + (r.held || ''));
    } catch (err) { say('❌ ' + err.message); }
    finally { busy = false; }
    refresh();
  };
  refresh(); setInterval(refresh, 60000);
})();
