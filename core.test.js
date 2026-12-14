const test = require('node:test'), assert = require('node:assert');
const C = require('./core.js');
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
test('金额解析', () => { assert.equal(C.toCents('10.5'), 1050); assert.equal(C.toCents('0.29'), 29);
  for (const b of ['', '-1', '1.234', 'abc', '1e3']) assert.equal(C.toCents(b), null); });
test('均分与比例总和守恒', () => {
  for (let i = 0; i < 3000; i++) {
    const n = 1 + i % 9, parts = {};
    for (let k = 0; k < n; k++) parts['m' + k] = i % 2 ? 1 : Math.random() * 9 + .1;
    const cents = 1 + Math.floor(Math.random() * 1e7);
    assert.equal(sum(C.shares({ id: 'e' + i, mode: i % 2 ? 'equal' : 'ratio', cents, parts })), cents);
  }
});
test('零比例不分摊', () => assert.equal(C.shares({ id: 'x', mode: 'ratio', cents: 100, parts: { a: 0, b: 1, c: 2 } }).a, 0));
test('按金额必须相等', () => assert.throws(() => C.shares({ mode: 'amount', cents: 100, parts: { a: 50, b: 49 } })));
test('结算清零', () => {
  for (let i = 0; i < 500; i++) {
    const ids = ['a','b','c','d','e'];
    const state = { members: ids.map(id => ({ id })), expenses: ids.map((p, k) => ({ id: p + i, payer: p, mode: 'equal',
      cents: 1 + Math.floor(Math.random() * 1e5), parts: Object.fromEntries(ids.slice(0, 1 + (i + k) % 5).map(x => [x, 1])) })) };
    const bal = C.balances(state), plan = C.settle(bal);
    assert.ok(plan.length <= 4);
    for (const t of plan) { bal[t.from].net += t.cents; bal[t.to].net -= t.cents; }
    assert.ok(Object.values(bal).every(b => b.net === 0));
  }
});
test('合并:新版本覆盖,重复无影响,删除生效', () => {
  const ev = (id, ts, deleted) => ({ id, ts, type: 'member', entity: 'm', deleted, data: { name: id, at: 1 } });
  assert.equal(C.reduce([ev('b', 2), ev('a', 1), ev('b', 2)]).members[0].name, 'b');
  assert.equal(C.reduce([ev('a', 1), ev('c', 3, true)]).members.length, 0);
});
test('已删成员仍被账目引用时保留', () => {
  const m = (id, ts, deleted) => ({ id, ts, type: 'member', entity: 'm', deleted, data: deleted ? {} : { name: 'A', at: 1 } });
  const e = { id: 'x', ts: 3, type: 'expense', entity: 'e', data: { payer: 'm', parts: { m: 1 }, mode: 'equal', cents: 1, at: 1 } };
  assert.equal(C.reduce([m('1', 1), m('2', 2, true), e]).members[0].name, 'A');
});
test('自动归档:结清且 30 天无改动', () => {
  const day = 864e5, ev = (id, type, data, ts = 0) => ({ id, ts, type, entity: id, data });
  const m = ['a', 'b'].map(i => ev(i, 'member', { name: i, at: 1 }));
  const bill = ev('e', 'expense', { payer: 'a', mode: 'equal', cents: 100, parts: { a: 1, b: 1 }, at: 1 });
  const paid = ev('p', 'expense', { payer: 'b', mode: 'amount', cents: 50, parts: { a: 50 }, at: 2, transfer: true });
  assert.equal(C.dormant([...m, bill, paid], 31 * day), true);
  assert.equal(C.dormant([...m, bill, paid], 29 * day), false);
  assert.equal(C.dormant([...m, bill], 31 * day), false);   // 未结清
  assert.equal(C.dormant(m, 31 * day), false);              // 没记过账
});
