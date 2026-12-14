// 纯逻辑:金额、分摊、记录合并、结算。浏览器和 Node 共用。
(function (root) {
  const toCents = s => {
    const t = String(s).trim();
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
    return Math.round(Number(t) * 100);
  };
  const yuan = c => (c / 100).toFixed(2);
  const hash = s => [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

  // mode: equal(均分) | amount(按金额,单位:分) | ratio(按比例)
  // 返回 {memberId: 分};除不尽的零头按最大余数法分配,保证总和等于账单金额。
  function shares(e) {
    const ids = Object.keys(e.parts || {}).sort();
    if (!ids.length) throw new Error('请至少选择一位分摊成员');
    if (e.mode === 'amount') {
      const sum = ids.reduce((a, i) => a + e.parts[i], 0);
      if (ids.some(i => !(e.parts[i] >= 0)) || sum !== e.cents)
        throw new Error(`各人金额合计 ${yuan(sum || 0)},应等于 ${yuan(e.cents)}`);
      return { ...e.parts };
    }
    const w = i => (e.mode === 'equal' ? 1 : e.parts[i]);
    const total = ids.reduce((a, i) => a + w(i), 0);
    if (ids.some(i => !(w(i) >= 0)) || !(total > 0)) throw new Error('比例必须是大于 0 的数字');
    const rows = ids.map((id, n) => {
      const exact = e.cents * w(id) / total;
      return { id, base: Math.floor(exact), rem: exact - Math.floor(exact),
               // 余数相同时按账单轮换,避免总是同一个人多付 1 分
               turn: (n + hash(e.id)) % ids.length };
    });
    let left = e.cents - rows.reduce((a, r) => a + r.base, 0);
    rows.slice().sort((a, b) => (Math.abs(b.rem - a.rem) > 1e-9 ? b.rem - a.rem : a.turn - b.turn))
      .forEach(r => { if (left > 0 && w(r.id) > 0) { r.base++; left--; } });
    return Object.fromEntries(rows.map(r => [r.id, r.base]));
  }

  // 记录只追加不修改:同一对象取时间最新的一条;同一事件 id 重复写入无影响。
  function reduce(events) {
    const latest = new Map();
    for (const ev of events) {
      const k = ev.type + ':' + ev.entity;
      const old = latest.get(k);
      if (!old || ev.ts > old.ts || (ev.ts === old.ts && ev.id > old.id)) latest.set(k, ev);
    }
    const s = { name: '', members: [], expenses: [] };
    for (const ev of latest.values()) {
      if (ev.deleted) continue;
      if (ev.type === 'group') s.name = ev.data.name;
      if (ev.type === 'member') s.members.push({ ...ev.data, id: ev.entity });
      if (ev.type === 'expense') s.expenses.push({ ...ev.data, id: ev.entity });
    }
    const used = new Set(s.expenses.flatMap(e => [e.payer, ...Object.keys(e.parts)]));
    for (const id of used) {
      if (s.members.some(m => m.id === id)) continue;
      const prev = events.find(ev => ev.type === 'member' && ev.entity === id && !ev.deleted);
      if (prev) s.members.push({ ...prev.data, id });
    }
    s.members.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
    s.expenses.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id));
    return s;
  }

  function balances(state) {
    const m = {};
    const row = id => (m[id] ||= { paid: 0, owed: 0, net: 0 });
    state.members.forEach(x => row(x.id));
    for (const e of state.expenses) {
      const sh = shares(e);
      row(e.payer).net += e.cents;
      if (!e.transfer) row(e.payer).paid += e.cents;
      for (const [id, c] of Object.entries(sh)) {
        row(id).net -= c;
        if (!e.transfer) row(id).owed += c;
      }
    }
    return m;
  }

  // 每次让欠得最多的人付给应收最多的人,转账笔数不超过 人数-1。
  function settle(bal) {
    const pos = [], neg = [];
    for (const [id, b] of Object.entries(bal)) {
      if (b.net > 0) pos.push({ id, v: b.net });
      if (b.net < 0) neg.push({ id, v: -b.net });
    }
    const out = [];
    while (pos.length && neg.length) {
      pos.sort((a, b) => b.v - a.v); neg.sort((a, b) => b.v - a.v);
      const v = Math.min(pos[0].v, neg[0].v);
      out.push({ from: neg[0].id, to: pos[0].id, cents: v });
      pos[0].v -= v; neg[0].v -= v;
      if (!pos[0].v) pos.shift();
      if (!neg[0].v) neg.shift();
    }
    return out;
  }

  const lastUpdate = events => events.reduce((m, e) => Math.max(m, e.ts), 0);
  // 记过账、已结清、且超过 30 天没有任何改动
  function dormant(events, now) {
    const s = reduce(events);
    return s.expenses.length > 0 && now - lastUpdate(events) > 30 * 864e5 && !settle(balances(s)).length;
  }

  const api = { lastUpdate, dormant, toCents, yuan, shares, reduce, balances, settle };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Core = api;
})(this);
