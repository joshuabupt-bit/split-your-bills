// Google 登录、建表、读写、邀请、加入。没有自建服务器,浏览器直接调用 Google 接口。
(function () {
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
  const HEAD = ['事件ID', '时间戳', '类型', '对象ID', '已删除', '数据(JSON)'];
  const cfg = () => window.CONFIG || {};
  let token = null, expires = 0;
  // 令牌只保存在本次会话,刷新页面后仍可自动同步
  const TK = 'fenzhang.token';
  try { [token, expires] = JSON.parse(sessionStorage.getItem(TK)) || [null, 0]; } catch {}
  const keep = () => { try { sessionStorage.setItem(TK, JSON.stringify([token, expires])); } catch {} };
  // 为 true 时调用接口不会弹出登录窗口
  const ready = () => !!token && Date.now() < expires;

  const loaded = {};
  const script = src => (loaded[src] ||= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok;
    s.onerror = () => { delete loaded[src]; no(new Error('无法连接 Google,请检查网络')); };
    document.head.appendChild(s);
  }));
  const preload = () => cfg().CLIENT_ID
    ? script('https://accounts.google.com/gsi/client').catch(() => {}) : null;

  // 必须在点击事件里调用,否则浏览器会拦截登录弹窗
  async function auth() {
    if (!cfg().CLIENT_ID) throw new Error('尚未配置 Google,请看 README');
    if (token && Date.now() < expires) return token;
    if (!window.google?.accounts) await script('https://accounts.google.com/gsi/client');
    return new Promise((ok, no) => {
      google.accounts.oauth2.initTokenClient({
        client_id: cfg().CLIENT_ID, scope: SCOPE,
        callback: r => {
          if (r.error) return no(new Error('登录失败:' + r.error));
          if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE))
            return no(new Error('登录时请勾选文件访问权限'));
          token = r.access_token; expires = Date.now() + (r.expires_in - 60) * 1000; keep(); ok(token);
        },
        error_callback: () => no(new Error('登录窗口被关闭或拦截,请用 Safari / Chrome 打开后重试'))
      }).requestAccessToken();
    });
  }

  async function call(url, method = 'GET', body) {
    const r = await fetch(url, {
      method, body: body && JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
    });
    if (!r.ok) {
      if (r.status === 401) { token = null; keep(); }
      const e = new Error(r.status === 401 ? '登录已过期,请再点一次同步' : `Google 接口错误 ${r.status}`);
      e.status = r.status; throw e;
    }
    return r.json();
  }

  async function create(title) {
    const res = await call(SHEETS, 'POST', {
      properties: { title: 'split-your-bills - ' + title },
      sheets: ['账目', '结算', '_data'].map(t => ({ properties: { title: t } }))
    });
    await call(`${SHEETS}/${res.spreadsheetId}/values/_data!A1?valueInputOption=RAW`, 'PUT', { values: [HEAD] });
    return res.spreadsheetId;
  }

  async function read(id) {
    const r = await call(`${SHEETS}/${id}/values/_data!A2:F?valueRenderOption=UNFORMATTED_VALUE`);
    return (r.values || []).flatMap(v => {
      try {
        return [{ id: String(v[0]), ts: Number(v[1]), type: v[2], entity: String(v[3]),
                  deleted: v[4] === 1, data: JSON.parse(v[5]) }];
      } catch { return []; } // 忽略被手工改坏的行
    });
  }

  const append = (id, events) => call(
    `${SHEETS}/${id}/values/_data!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, 'POST',
    { values: events.map(e => [e.id, e.ts, e.type, e.entity, e.deleted ? 1 : 0, JSON.stringify(e.data)]) });

  // 给人看的两张表,每次同步由 _data 重新生成
  function views(state) {
    const C = window.Core;
    const name = i => state.members.find(m => m.id === i)?.name || '?';
    const items = [['日期', '名称', '金额', '付款人', '分摊方式', ...state.members.map(m => m.name)]];
    for (const e of [...state.expenses].reverse()) {
      const sh = C.shares(e);
      items.push([new Date(e.at).toLocaleDateString('zh-CN'), e.name, e.cents / 100, name(e.payer),
        e.transfer ? '还款' : { equal: '均分', amount: '按金额', ratio: '按比例' }[e.mode],
        ...state.members.map(m => (sh[m.id] ?? 0) / 100)]);
    }
    const bal = C.balances(state);
    const sum = [['成员', '已付', '应摊', '结余(正数为应收)'],
      ...state.members.map(m => [m.name, bal[m.id].paid / 100, bal[m.id].owed / 100, bal[m.id].net / 100]),
      [], ['付款方', '收款方', '金额'],
      ...C.settle(bal).map(t => [name(t.from), name(t.to), t.cents / 100])];
    return { items, sum };
  }

  async function writeViews(id, state) {
    const v = views(state);
    await call(`${SHEETS}/${id}/values:batchClear`, 'POST', { ranges: ['账目', '结算'] });
    await call(`${SHEETS}/${id}/values:batchUpdate`, 'POST', {
      valueInputOption: 'RAW',
      data: [{ range: '账目!A1', values: v.items }, { range: '结算!A1', values: v.sum }]
    });
  }

  // 拉取 → 只追加本机独有的记录 → 重新生成报表
  async function sync(group, force) {
    await auth();
    group.sheetId ||= await create(window.Core.reduce(group.events).name);
    group.onCreated?.();
    const remote = await read(group.sheetId);
    const have = new Set(remote.map(e => e.id));
    const mine = group.events.filter(e => !have.has(e.id));
    if (mine.length) await append(group.sheetId, mine);
    const all = new Map([...remote, ...group.events].map(e => [e.id, e]));
    const events = [...all.values()];
    // 自动同步很频繁:只有数据有变化(或上次没写成功、手动同步)时才重写报表
    const local = new Set(group.events.map(e => e.id));
    if (force || group.viewsStale || mine.length || remote.some(e => !local.has(e.id))) {
      group.viewsStale = true; group.onViews?.(true);
      await writeViews(group.sheetId, window.Core.reduce(events));
      group.viewsStale = false; group.onViews?.(false);
    }
    return events;
  }

  async function invite(sheetId, email) {
    await auth();
    await call(`https://www.googleapis.com/drive/v3/files/${sheetId}/permissions?sendNotificationEmail=true`,
      'POST', { type: 'user', role: 'writer', emailAddress: email });
  }

  async function pick(sheetId) {
    await script('https://apis.google.com/js/api.js');
    await new Promise(ok => gapi.load('picker', ok));
    return new Promise((ok, no) => {
      const P = google.picker;
      new P.PickerBuilder()
        .addView(new P.DocsView(P.ViewId.SPREADSHEETS).setFileIds(sheetId))
        .setOAuthToken(token).setDeveloperKey(cfg().API_KEY).setAppId(cfg().APP_ID)
        .setTitle('请选中这个账本,然后点“选择”')
        .setCallback(d => {
          if (d.action === P.Action.PICKED) ok();
          if (d.action === P.Action.CANCEL) no(new Error('已取消加入'));
        }).build().setVisible(true);
    });
  }

  async function join(sheetId) {
    await auth();
    try { return await read(sheetId); }
    catch (e) { if (e.status !== 403 && e.status !== 404) throw e; }
    await pick(sheetId);
    try { return await read(sheetId); }
    catch (e) {
      if (e.status === 403 || e.status === 404)
        throw new Error('仍无法访问:请确认账本主人邀请的是你当前登录的邮箱');
      throw e;
    }
  }

  window.Sync = { preload, ready, sync, invite, join, configured: () => !!cfg().CLIENT_ID };
})();
