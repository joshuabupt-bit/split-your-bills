(function () {
  const C = window.Core, S = window.Sync;
  const $ = s => document.querySelector(s);
  const app = $('#app'), dlg = $('#dlg');
  const KEY = 'fenzhang.v1';
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

  let db = { groups: [] };
  try { db = JSON.parse(localStorage.getItem(KEY)) || db; } catch {}
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch { toast('本机存储失败,请勿使用无痕模式'); }
  };
  let pieMode = 'owed', current = null, busy = false, failed = false, timer, soon;

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    // 弹窗打开时提示也要显示在最上层
    (dlg.open ? dlg : document.body).appendChild(t);
    clearTimeout(timer); timer = setTimeout(() => (t.hidden = true), 3500);
  }

  function record(g, type, entity, data, deleted = false) {
    const prev = g.events.filter(e => e.type === type && e.entity === entity).map(e => e.ts);
    // 时间戳至少比上一版大,避免手机时钟不准导致修改不生效
    g.events.push({ id: uid(), ts: Math.max(Date.now(), ...prev.map(t => t + 1)), type, entity, data, deleted });
    g.dirty = true; save();
    autoSoon();
  }

  function addSignOut() {
    if (!S.configured() || !S.signedIn()) return;
    // 首页放在登录按钮旁边,账本页放在底部
    const row = $('.account');
    if (row) row.insertAdjacentHTML('beforeend', '<button id="signOut">退出 / 切换</button>');
    else app.insertAdjacentHTML('beforeend', '<button class="link" id="signOut">退出 Google 账户 / 切换账户</button>');
    $('#signOut').onclick = () => {
      if (!confirm('退出当前 Google 账户?本机账目会保留,下次同步时可以选择另一个账户。')) return;
      S.signOut(); failed = false; render(); toast('已退出,下次登录时选择账户');
    };
  }

  const PALETTE = ['#0f766e', '#d97706', '#2563eb', '#c026d3', '#65a30d', '#dc2626', '#0891b2', '#7c3aed'];

  // 环形图:每人应摊(消费)或已付;还款记录不计入
  function pieHtml(s, bal) {
    const key = pieMode;
    const rows = s.members.map((m, i) => ({ name: m.name, v: bal[m.id][key], color: PALETTE[i % PALETTE.length] }));
    const total = rows.reduce((a, r) => a + r.v, 0);
    if (!total) return '';
    const R = 40, L = 2 * Math.PI * R;
    let off = 0;
    const arcs = rows.filter(r => r.v > 0).map(r => {
      const len = L * r.v / total, d = `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${r.color}" stroke-width="16"
        stroke-dasharray="${len} ${L - len}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"><title>${esc(r.name)} ${C.yuan(r.v)}</title></circle>`;
      off += len; return d;
    }).join('');
    return `<h2>消费统计</h2>
      <div class="card pie">
        <div class="seg" role="group"><button data-pie="owed" class="${key === 'owed' ? 'on' : ''}">每人消费</button><button data-pie="paid" class="${key === 'paid' ? 'on' : ''}">每人已付</button></div>
        <svg viewBox="0 0 100 100" role="img" aria-label="总消费 ${C.yuan(total)}">${arcs}
          <text x="50" y="46" text-anchor="middle" class="pt">总消费</text>
          <text x="50" y="58" text-anchor="middle" class="pv">${C.yuan(total)}</text></svg>
        <div class="legend">${rows.map(r => `<div class="lg"><i style="background:${r.color}"></i><span class="grow">${esc(r.name)}</span>
          <span class="num">${C.yuan(r.v)}</span><span class="num pct">${Math.round(r.v * 100 / total)}%</span></div>`).join('')}</div>
      </div>`;
  }

  function render() {
    const g = db.groups.find(x => x.id === current);
    $('#back').hidden = !g;
    $('#syncBtn').hidden = !g || !S.configured() || !!g.gone;
    if (!g) { renderHome(); return addSignOut(); }
    const s = C.reduce(g.events);
    const name = i => esc(s.members.find(m => m.id === i)?.name || '?');
    const bal = C.balances(s), plan = C.settle(bal);
    $('#title').textContent = s.name;
    const me = s.members.some(m => m.id === g.me) ? g.me : '';
    // 重新渲染时保留正在输入的成员名字
    const typing = $('#addM input');
    const keepName = typing && { v: typing.value, f: document.activeElement === typing };
    app.innerHTML = `
      <div class="card" id="relogin" hidden><button class="row">登录 Google,开启自动同步</button></div>
      ${s.members.length ? `<label class="me">我是<select id="me"><option value="">请选择</option>${s.members.map(m => `<option value="${m.id}" ${m.id === me ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
      <h2>成员</h2>
      <div class="card">${s.members.map(m => `<div class="row"><span class="grow">${esc(m.name)}${m.id === me ? '(我)' : ''}
          <small>已付 ${C.yuan(bal[m.id].paid)} · 应摊 ${C.yuan(bal[m.id].owed)}</small></span>
          <span class="num ${bal[m.id].net < 0 ? 'neg' : 'pos'}">${bal[m.id].net < 0 ? '应付 ' : '应收 '}${C.yuan(Math.abs(bal[m.id].net))}</span>
          <button class="link" data-delm="${m.id}" aria-label="删除成员">✕</button></div>`).join('')
        || '<p class="empty">先添加成员。朋友没有 Google 账号也没关系,填名字即可。</p>'}</div>
      <form class="line" id="addM" style="margin-top:8px"><input name="n" placeholder="成员名字" maxlength="20" required><button>添加</button></form>
      ${pieHtml(s, bal)}
      <h2>账目</h2>
      <div class="card">${s.expenses.map(e => `<button class="row" data-exp="${e.id}"><span class="grow">${esc(e.name)}
          <small>${name(e.payer)} 付 · ${e.transfer ? '还款' : Object.keys(e.parts).length + ' 人分摊'}</small></span>
          <span class="num">${C.yuan(e.cents)}</span></button>`).join('') || '<p class="empty">还没有账目</p>'}</div>
      <button class="primary" id="addE">记一笔</button>
      <h2>结算</h2>
      <div class="card">${plan.map((t, i) => `<div class="row"><span class="grow">${name(t.from)} → ${name(t.to)}</span>
          <span class="num">${C.yuan(t.cents)}</span><button class="link" data-pay="${i}">已还清</button></div>`).join('')
        || '<p class="empty">目前没有需要结算的款项</p>'}</div>
      ${S.configured() ? `<h2>共享</h2><div class="card">
        <button class="row" id="invite">邀请朋友一起记账</button>
        ${g.sheetId ? `<a class="row" target="_blank" rel="noopener" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(g.sheetId)}">打开 Google 表格</a>` : ''}</div>`
        : '<p class="hint">当前为本机模式。按 README 配置 Google 后即可同步和邀请。</p>'}
      <h2>管理</h2>
      ${g.gone ? '<p class="hint">Google 表格已删除,这里只剩本机记录。</p>' : g.lost ? '<p class="hint">当前账户打不开这个表格:可能已被删除,或需要换账户。</p>' : ''}
      <div class="card">
        <button class="row" id="archive">${g.archived ? '取消归档' : '归档(收进首页的“已归档”)'}</button>
        ${g.gone || g.lost ? '<button class="row danger" id="remove">从本机移除</button>' : ''}
        ${g.gone ? '' : `<button class="row danger" id="delete">删除账本</button>`}</div>`;

    if (keepName) {
      const i = $('#addM input'); i.value = keepName.v;
      if (keepName.f) i.focus();
    }
    $('#relogin button').onclick = () => doSync(g);
    updateStatus(g);
    const meSel = $('#me');
    if (meSel) meSel.onchange = () => { g.me = meSel.value; save(); render(); };
    $('#addM').onsubmit = ev => {
      ev.preventDefault();
      const n = ev.target.n.value.trim();
      if (!n) return;
      if (s.members.some(m => m.name === n)) return toast('已有同名成员');
      record(g, 'member', uid(), { name: n, at: Date.now() }); render();
    };
    app.querySelectorAll('[data-delm]').forEach(b => b.onclick = () => {
      const id = b.dataset.delm;
      if (s.expenses.some(e => e.payer === id || id in e.parts)) return toast('该成员有账目记录,不能删除');
      if (confirm('删除这位成员?')) { record(g, 'member', id, {}, true); render(); }
    });
    app.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => editExpense(g, s, s.expenses.find(e => e.id === b.dataset.exp)));
    app.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => {
      const t = plan[b.dataset.pay];
      if (!confirm(`记录一笔还款 ${C.yuan(t.cents)}?`)) return;
      record(g, 'expense', uid(), { name: '还款', cents: t.cents, payer: t.from, mode: 'amount',
        parts: { [t.to]: t.cents }, transfer: true, at: Date.now() });
      render();
    });
    app.querySelectorAll('[data-pie]').forEach(b => b.onclick = () => { pieMode = b.dataset.pie; render(); });
    $('#addE').onclick = () => s.members.length ? editExpense(g, s) : toast('请先添加成员');
    $('#archive').onclick = () => {
      g.archived = !g.archived; delete g.autoArchived;
      if (!g.archived) g.keepTs = C.lastUpdate(g.events);
      save();
      if (g.archived) current = null;
      render(); toast(g.archived ? '已归档' : '已取消归档');
    };
    const leave = () => { drop(g); current = null; render(); };
    if ($('#remove')) $('#remove').onclick = () => {
      if (confirm('从本机移除这个账本?未上传的记录会丢失。')) leave();
    };
    if ($('#delete')) $('#delete').onclick = () => deleteGroup(g, s.name, leave);
    const inv = $('#invite');
    if (inv) inv.onclick = () => inviteDialog(g);
    addSignOut();
  }

  function tripRow(g) {
    const s = C.reduce(g.events);
    const note = g.autoArchived ? ' · 已结清超过 30 天' : g.gone ? ' · 表格已删除' : g.lost ? ' · 无法访问' : S.configured() && !g.sheetId ? ' · 仅本机' : '';
    // 待结算总额 = 结清整个账本需要转账的金额合计
    const due = C.settle(C.balances(s)).reduce((a, t) => a + t.cents, 0);
    const amount = due ? `<span class="num due"><small>待结算</small>${C.yuan(due)}</span>`
      : '<span class="num due"><small>无需结算</small></span>';
    return `<button class="row" data-g="${g.id}"><span class="grow">${esc(s.name)}<small>${s.members.length} 人 · ${s.expenses.length} 笔${note}</small></span>${amount}›</button>`;
  }

  function renderHome() {
    $('#title').textContent = 'split-your-bills';
    autoArchive();
    const active = db.groups.filter(g => !g.archived);
    const section = (title, list) => list.length
      ? `<h2>${title}</h2><div class="card">${list.map(tripRow).join('')}</div>` : '';
    app.innerHTML = `
      ${S.configured() ? '<div class="line account"><button class="primary" id="syncAll"></button></div>' : ''}
      <h2>新建旅程 / 分组</h2>
      <form class="line" id="addG"><input name="n" placeholder="例如:京都五日" maxlength="30" required><button>创建</button></form>
      ${S.configured() ? `<h2>加入朋友的账本</h2>
        <form class="line" id="joinF"><input name="l" placeholder="粘贴邀请链接" required><button>加入</button></form>` : ''}
      ${section('我创建的', active.filter(isMine))}
      ${section('我参与的', active.filter(g => !isMine(g)))}
      ${active.length ? '' : '<p class="hint">暂无进行中的旅程</p>'}
      ${db.groups.some(g => g.archived) ? `<details><summary>已归档(${db.groups.filter(g => g.archived).length})</summary>
        <div class="card">${db.groups.filter(g => g.archived).map(tripRow).join('')}</div></details>` : ''}
      <p class="hint"><a href="about.html">关于</a> · <a href="privacy.html">隐私政策</a></p>`;
    renderSyncAll();
    const all = $('#syncAll');
    if (all) all.onclick = syncAll;
    app.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { current = b.dataset.g; failed = false; render(); autoSync(); });
    $('#addG').onsubmit = ev => {
      ev.preventDefault();
      const n = ev.target.n.value.trim();
      if (!n) return;
      const g = { id: uid(), sheetId: null, events: [] };
      db.groups.unshift(g); record(g, 'group', 'group', { name: n });
      current = g.id; render();
    };
    const jf = $('#joinF');
    if (jf) jf.onsubmit = ev => {
      ev.preventDefault();
      const m = ev.target.l.value.match(/join=([\w-]+)/);
      if (!m) return toast('链接不完整');
      joinSheet(m[1]);
    };
  }

  async function joinSheet(sheetId) {
    let g = db.groups.find(x => x.sheetId === sheetId);
    if (!g) {
      try {
        const events = await S.join(sheetId);
        if (!C.reduce(events).name) throw new Error('这不是分账账本');
        g = { id: uid(), sheetId, events, owned: await checkOwner(sheetId) };
        db.groups.unshift(g); save();
      } catch (e) { toast(e.message); return false; }
    }
    history.replaceState(null, '', location.pathname);
    if (g.archived) { delete g.archived; delete g.autoArchived; g.keepTs = C.lastUpdate(g.events); save(); }
    dlg.close(); current = g.id; render();
    toast('已加入账本');
    return true;
  }

  function updateStatus(g) {
    $('#syncBtn').textContent = busy ? '同步中…' : failed ? '同步失败' : g.dirty ? '同步 •' : '同步';
    const r = $('#relogin');
    if (r) r.hidden = !(S.configured() && g.sheetId && !S.ready());
  }

  // 同步一个账本,返回是否拉到了新记录
  async function syncGroup(g, force) {
    // 建表成功后立刻记住 ID,后续步骤失败时重试不会重复建表
    const job = { sheetId: g.sheetId, viewsStale: g.viewsStale, events: g.events.slice(),
      onCreated: () => { g.sheetId = job.sheetId; save(); },
      onViews: stale => { g.viewsStale = stale; save(); }, ownerId: g.ownerId, owned: g.owned };
    const sent = new Set(job.events.map(e => e.id));
    let merged;
    try { merged = await S.sync(job, force); }
    catch (e) {
      if (e.lost) { g.lost = true; save(); }
      if (!e.gone) throw e;
      // 有还没上传的记录时先保留,让用户自己决定
      if (g.dirty) { g.gone = true; save(); } else drop(g);
      return 'gone';
    }
    g.ownerId = job.ownerId; g.owned = job.owned ?? g.owned; delete g.lost; delete g.gone;
    // 同步期间新记的账要保留
    const have = new Set(merged.map(e => e.id));
    const added = g.events.filter(e => !have.has(e.id));
    g.events = [...merged, ...added]; g.dirty = added.length > 0; save();
    return merged.some(e => !sent.has(e.id));
  }

  const checkOwner = async id => { try { return await S.isOwner(id); } catch { return false; } };
  // 尚未向 Google 查过的旧数据:本机创建的算自己的
  const isMine = g => g.owned ?? g.ownerId !== null;

  function autoArchive() {
    let changed = false;
    for (const g of db.groups) {
      const due = C.dormant(g.events, Date.now());
      // 用户手动取消归档后,在有新记录之前不再自动归档
      if (due && !g.archived && g.keepTs !== C.lastUpdate(g.events)) { g.archived = g.autoArchived = true; changed = true; }
      // 自动归档的账本有了新账,移回列表
      else if (!due && g.autoArchived) { delete g.archived; delete g.autoArchived; changed = true; }
    }
    if (changed) save();
  }

  function drop(g) { db.groups = db.groups.filter(x => x !== g); save(); }
  const goneText = g => `“${C.reduce(g.events).name}”的 Google 表格已删除` +
    (db.groups.includes(g) ? ',本机还有未上传的记录' : ',已从列表移除');

  // 首页:同步本机已建表的账本,并找回账户里本机没有的账本
  async function syncAll() {
    if (busy) return;
    busy = true; renderSyncAll();
    try {
      const ids = await S.list(); // 放在最前面:登录弹窗必须紧跟点击
      let found = 0, failures = 0, removed = 0;
      for (const g of db.groups.filter(x => x.sheetId)) {
        try { if (await syncGroup(g, false) === 'gone') removed++; } catch { failures++; }
      }
      for (const sheetId of ids) {
        if (db.groups.some(x => x.sheetId === sheetId)) continue;
        try {
          const events = await S.load(sheetId);
          if (!C.reduce(events).name) continue;
          db.groups.push({ id: uid(), sheetId, events, owned: await checkOwner(sheetId) }); found++; save();
        } catch (e) {
          if (e.status !== 400 && e.status !== 404) failures++; // 400/404:不是账本,跳过
        }
      }
      toast('同步完成:' + ([found && `找回 ${found} 个`, removed && `${removed} 个表格已删除`,
        failures && `${failures} 个未能同步`].filter(Boolean).join(',') || '没有需要找回的账本'));
    } catch (e) { toast(e.message); }
    busy = false; render();
  }
  function renderSyncAll() {
    const b = $('#syncAll');
    if (!b) return;
    b.disabled = busy;
    b.textContent = busy ? '同步中…' : S.ready() ? '同步我的账本' : '登录 Google 并同步我的账本';
  }

  // auto=true 时静默运行:不弹登录窗、不打扰用户
  async function doSync(g, auto = false) {
    if (busy) return;
    busy = true; failed = false; updateStatus(g);
    let changed = false, ok = false;
    try {
      const result = await syncGroup(g, !auto);
      if (result === 'gone') {
        busy = false;
        if (current === g.id && !db.groups.includes(g)) { current = null; dlg.close(); }
        render(); return toast(goneText(g));
      }
      changed = result;
      ok = true;
      if (!auto) toast('同步完成');
    } catch (e) {
      failed = true;
      if (!auto) toast(e.message);
    }
    busy = false;
    const open = db.groups.find(x => x.id === current);
    if (!open) { if (changed) render(); return; }
    // 没有新数据时不重画页面,避免打断操作
    if (open === g && (changed || !auto)) render(); else updateStatus(open);
    if (ok && g.dirty) autoSoon();
  }

  // 只同步已经建过表格的账本;首次建表仍由用户点“同步”
  function autoSync() {
    const g = db.groups.find(x => x.id === current);
    if (!g) return;
    updateStatus(g);
    if (g.sheetId && !g.gone && !g.lost && S.ready() && !document.hidden && navigator.onLine) doSync(g, true);
  }
  const autoSoon = () => { clearTimeout(soon); soon = setTimeout(autoSync, 1500); };

  async function deleteGroup(g, name, leave) {
    if (!g.sheetId) {
      if (confirm(`删除“${name}”?它只存在本机,删除后无法找回。`)) leave();
      return;
    }
    if (busy) return toast('正在同步,请稍后再试');
    try {
      if (!await S.isOwner(g.sheetId)) return toast('只有建表人可以删除,你可以归档它');
      if (!confirm(`删除“${name}”?Google 表格会移到回收站,所有成员都会受影响。`)) return;
      await S.trash(g.sheetId);
      leave(); toast('已删除,30 天内可在 Google Drive 回收站恢复');
    } catch (e) {
      if (e.status === 404 || e.status === 403) { g.lost = true; save(); render(); return toast('打不开这个表格,可从本机移除'); }
      toast(e.message);
    }
  }

  function inviteDialog(g) {
    const link = () => location.origin + location.pathname + '#join=' + g.sheetId;
    dlg.innerHTML = !g.sheetId
      ? `<p>请先点右上角“同步”生成 Google 表格,再邀请朋友。</p><button id="close" class="primary">好</button>`
      : `<form id="invF"><label>朋友的 Google 邮箱<input type="email" name="e" required></label>
         <button class="primary">授权并生成链接</button></form>
         <p class="hint" id="linkBox"></p><button class="link" id="close">关闭</button>`;
    dlg.showModal();
    $('#close').onclick = () => dlg.close();
    const f = $('#invF');
    if (f) f.onsubmit = async ev => {
      ev.preventDefault();
      try {
        await S.invite(g.sheetId, f.e.value.trim());
        $('#linkBox').innerHTML = `已授权。把这个链接发给朋友:<br><input readonly id="lk" style="width:100%" value="${esc(link())}">`;
        $('#lk').onclick = e => e.target.select();
        navigator.clipboard?.writeText(link()).then(() => toast('链接已复制'), () => {});
      } catch (e) { toast(e.message); }
    };
  }

  function editExpense(g, s, old) {
    if (old?.transfer) {
      if (confirm('删除这笔还款记录?')) { record(g, 'expense', old.id, {}, true); render(); }
      return;
    }
    const id = old?.id || uid();
    const mode0 = old?.mode || 'equal';
    const val = m => old && m in old.parts ? (mode0 === 'amount' ? C.yuan(old.parts[m]) : mode0 === 'ratio' ? old.parts[m] : '') : (mode0 === 'ratio' ? 1 : '');
    dlg.innerHTML = `<form id="ef" novalidate>
      <label>名称<input type="text" name="n" maxlength="40" value="${esc(old?.name || '')}" placeholder="例如:晚餐"></label>
      <label>金额<input type="text" name="a" inputmode="decimal" value="${old ? C.yuan(old.cents) : ''}" placeholder="0.00"></label>
      <label>付款人<select name="p">${s.members.map(m => `<option value="${m.id}" ${(old ? old.payer : g.me) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <label>分摊方式<select name="mode">${[['equal', '均分'], ['amount', '按金额'], ['ratio', '按比例']].map(([v, t]) => `<option value="${v}" ${v === mode0 ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <div class="card" style="margin-top:12px">${s.members.map(m => `<div class="part" data-m="${m.id}">
        <label class="who"><input type="checkbox" ${!old || m.id in old.parts ? 'checked' : ''}>${esc(m.name)}</label>
        <input type="text" inputmode="decimal" value="${val(m.id)}" aria-label="${esc(m.name)}的份额"><output class="num"></output></div>`).join('')}</div>
      <p class="hint" id="err"></p>
      <button class="primary">保存</button></form>
      <button class="link" id="close">取消</button>${old ? '<button class="link danger" id="del">删除这笔账</button>' : ''}`;
    const f = $('#ef'), rows = [...dlg.querySelectorAll('.part')];

    function draft() {
      const cents = C.toCents(f.a.value), mode = f.mode.value, parts = {};
      for (const r of rows) {
        if (!r.querySelector('[type=checkbox]').checked) continue;
        const raw = r.querySelector('[type=text]').value.trim();
        parts[r.dataset.m] = mode === 'equal' ? 1 : mode === 'amount' ? C.toCents(raw || '0') : Number(raw || 0);
        if (parts[r.dataset.m] === null) throw new Error('金额格式不对,最多两位小数');
      }
      if (!cents) throw new Error('请输入大于 0 的金额,最多两位小数');
      return { name: f.n.value.trim(), cents, payer: f.p.value, mode, parts, at: old?.at || Date.now() };
    }
    // 只剩一个空格时填入剩余金额;自动填的格子会随其他输入重算。
    // editing 是用户正在输入的格子,不去覆盖它。
    function fillRest(editing) {
      if (f.mode.value !== 'amount') return;
      const on = rows.filter(r => r.querySelector('[type=checkbox]').checked).map(r => r.querySelector('[type=text]'));
      const blank = on.filter(i => i.dataset.auto || !i.value.trim());
      const total = C.toCents(f.a.value);
      if (blank.length !== 1 || blank[0] === editing || !total) {
        on.forEach(i => { if (i.dataset.auto) { i.value = ''; delete i.dataset.auto; } });
        return;
      }
      const others = on.filter(i => i !== blank[0]).map(i => C.toCents(i.value.trim()));
      const rest = others.includes(null) ? -1 : total - others.reduce((a, c) => a + c, 0);
      blank[0].value = rest >= 0 ? C.yuan(rest) : '';
      blank[0].dataset.auto = '1';
    }
    function preview(editing) {
      fillRest(editing);
      let sh = {}, msg = '';
      try { sh = C.shares({ ...draft(), id }); } catch (e) { msg = e.message; }
      for (const r of rows) {
        const on = r.querySelector('[type=checkbox]').checked;
        r.querySelector('[type=text]').hidden = f.mode.value === 'equal' || !on;
        r.querySelector('output').textContent = r.dataset.m in sh ? C.yuan(sh[r.dataset.m]) : '';
      }
      $('#err').textContent = f.a.value ? msg : '';
    }
    f.oninput = f.onchange = e => {
      if (e.target === f.mode) rows.forEach(r => {
        const i = r.querySelector('[type=text]');
        i.value = f.mode.value === 'ratio' ? '1' : ''; delete i.dataset.auto;
      });
      delete e.target.dataset.auto; // 用户改过的格子不再算自动填写
      preview(e.target);
    };
    f.onsubmit = ev => {
      ev.preventDefault();
      try {
        const d = draft();
        if (!d.name) throw new Error('请输入账目名称');
        C.shares({ ...d, id });
        record(g, 'expense', id, d); dlg.close(); render();
      } catch (e) { $('#err').textContent = e.message; }
    };
    $('#close').onclick = () => dlg.close();
    if (old) $('#del').onclick = () => {
      if (confirm('删除这笔账?')) { record(g, 'expense', old.id, {}, true); dlg.close(); render(); }
    };
    preview(); dlg.showModal();
  }

  $('#back').onclick = () => { current = null; render(); };
  $('#syncBtn').onclick = () => doSync(db.groups.find(x => x.id === current));

  function handleLink() {
    const m = location.hash.match(/join=([\w-]+)/);
    if (!m) return;
    if (!S.configured()) return toast('尚未配置 Google,无法加入');
    // 登录弹窗要由点击触发,所以这里先放一个按钮
    dlg.innerHTML = `<p>朋友邀请你加入账本。请用被邀请的 Google 账号登录。</p>${/MicroMessenger/i.test(navigator.userAgent) ? '<p class="neg">微信内无法登录 Google,请点右上角“在浏览器打开”。</p>' : ''}<button class="primary" id="go">登录并加入</button><button class="link" id="close">暂不</button>`;
    dlg.showModal();
    // 先关掉弹窗再登录:模态弹窗会盖住 Google 的文件选择框。失败时重新打开以便重试。
    $('#go').onclick = async () => {
      dlg.close();
      toast('正在加入…');
      if (!await joinSheet(m[1])) { dlg.showModal(); dlg.appendChild($('#toast')); }
    };
    $('#close').onclick = () => dlg.close();
  }

  // 打开账本、记账之后、回到前台、恢复网络时自动同步;停留在账本页时每 30 秒拉取一次
  document.addEventListener('visibilitychange', autoSync);
  window.addEventListener('online', autoSync);
  setInterval(autoSync, 30000);

  S.preload();
  render();
  handleLink();
  window.addEventListener('hashchange', handleLink);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
