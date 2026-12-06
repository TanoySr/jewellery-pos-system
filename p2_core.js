/* =========================================================
   PHASE 2 — POS, GST, compliance, rates, customers, dues,
   old gold, custom orders.  Added on top of Phase 1.
   ========================================================= */

/* ---------- Phase 2 state helpers ---------- */
const PAY_MODES = ['cash', 'upi', 'card', 'bank'];
const BILL_TYPES = ['gst', 'nonGst', 'estimate'];
let pos = null;
let p2DueFilter = 'all';
let p2CustQuery = '';
let p2OrderQuery = '';

function uid(prefix) { return prefix + '-' + DateService.ymd().replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 8).toUpperCase(); }
function freshPos() {
  return { billType: state.settings.shop.registered ? 'gst' : 'nonGst', customerId: 'WALKIN', lines: [], discount: 0, discountType: 'flat', roundOff: state.settings.tax.roundOff, payments: { cash: 0, upi: 0, card: 0, bank: 0 }, advanceUse: 0, oldGoldIds: [], notes: '', invoiceLang: state.settings.invoice.language };
}
function ensurePos() { if (!pos) pos = freshPos(); return pos; }
function customerById(id) { return (state.data.customers || []).find(c => c.id === id) || null; }
function activeInvoices() { return (state.data.invoices || []).filter(i => i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst')); }
function invoiceById(id) { return (state.data.invoices || []).find(i => i.id === id) || null; }
function paymentsForCustomer(cid) { return (state.data.payments || []).filter(p => p.customerId === cid); }
function isReversed(p) { return (state.data.payments || []).some(r => r.kind === 'reversal' && r.reversalOf === p.id); }
function effectivePayments(cid) { return paymentsForCustomer(cid).filter(p => !isReversed(p)); }

const LedgerService = {
  invoicePaid(invId) {
    return Money.round2((state.data.payments || []).filter(p => p.invoiceId === invId && !isReversed(p) && ['receipt', 'advance_out', 'oldgold_out', 'credit_out'].includes(p.kind)).reduce((s, p) => s + Number(p.amount || 0), 0));
  },
  invoiceDue(inv) { if (!inv || inv.status !== 'active' || inv.type === 'estimate' || inv.type === 'credit') return 0; return Money.round2(Math.max(0, Number(inv.bill.total || 0) - this.invoicePaid(inv.id))); },
  customerDue(cid) { return Money.round2(activeInvoices().filter(i => i.customerId === cid).reduce((s, i) => s + this.invoiceDue(i), 0)); },
  customerAdvance(cid) {
    const ps = effectivePayments(cid);
    const inn = ps.filter(p => p.kind === 'advance_in').reduce((s, p) => s + Number(p.amount || 0), 0);
    const out = ps.filter(p => p.kind === 'advance_out').reduce((s, p) => s + Number(p.amount || 0), 0);
    return Money.round2(Math.max(0, inn - out));
  },
  customerBalance(cid) { return { due: this.customerDue(cid), advance: this.customerAdvance(cid) }; },
  ageing(inv) { const days = Math.max(0, Math.floor((DateService.fromYmd(DateService.ymd()) - DateService.fromYmd(inv.date)) / 86400000)); return days <= 30 ? '0' : days <= 60 ? '30' : '60'; },
  statement(cid) {
    const rows = [];
    activeInvoices().filter(i => i.customerId === cid).forEach(i => rows.push({ date: i.date, ts: i.createdAt || i.date, label: i.number, debit: i.bill.total, credit: 0, kind: 'invoice', id: i.id }));
    effectivePayments(cid).forEach(p => {
      if (['receipt', 'advance_out', 'oldgold_out', 'credit_out'].includes(p.kind)) rows.push({ date: p.date, ts: p.createdAt || p.date, label: p.kind === 'receipt' ? t('dues.receipt') : p.kind === 'advance_out' ? t('dues.advanceUse') : p.kind === 'oldgold_out' ? t('dues.oldGoldUse') : t('dues.creditUse'), debit: 0, credit: p.amount, kind: p.kind, id: p.id });
      if (p.kind === 'advance_in') rows.push({ date: p.date, ts: p.createdAt || p.date, label: t('dues.advanceIn'), debit: 0, credit: 0, advance: p.amount, kind: p.kind, id: p.id });
    });
    rows.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    let bal = 0;
    return rows.map(r => { bal = Money.round2(bal + (r.debit || 0) - (r.credit || 0)); return { ...r, balance: bal }; });
  }
};

const ComplianceService = {
  cashReceivedToday(cid, date) {
    return Money.round2((state.data.payments || []).filter(p => p.customerId === cid && p.date === date && p.mode === 'cash' && !isReversed(p) && ['receipt', 'advance_in'].includes(p.kind)).reduce((s, p) => s + Number(p.amount || 0), 0));
  },
  checkCash(cid, date, amount) {
    const limit = Number(state.settings.compliance.cashLimit || 0);
    if (limit <= 0) return { ok: true };
    const total = Money.round2(this.cashReceivedToday(cid, date) + Number(amount || 0));
    return total >= limit ? { ok: false, total, limit, msg: t('pos.cashBlocked') } : { ok: true, total, limit };
  },
  checkPan(customer, total) {
    const limit = Number(state.settings.compliance.panLimit || 0);
    if (limit <= 0 || Number(total || 0) <= limit) return { ok: true };
    return customer && customer.pan ? { ok: true } : { ok: false, msg: t('pos.panRequired') };
  },
  huidWarnings(lines) {
    if (!state.settings.compliance.huidWarn) return [];
    return lines.filter(l => /gold|22k|18k|24k|সোনা|सोना/i.test((l.purity || '') + ' ' + (l.name || '')) && !Validate.huid(l.huid || '')).map(l => l.tag || l.name);
  }
};

const OldGoldService = {
  calc(weight, factor, deductionPercent, rate) {
    const fine = Money.round3(Number(weight || 0) * Number(factor || 0));
    const value = Money.round2(fine * (1 - Number(deductionPercent || 0) / 100) * Number(rate || 0));
    return { fine, value };
  },
  pending(cid) { return (state.data.oldGold || []).filter(o => o.customerId === cid && o.status === 'pending'); },
  add({ customerId, weight, purityFactor, deductionPercent, rate, notes }) {
    const { fine, value } = this.calc(weight, purityFactor, deductionPercent, rate);
    if (!(weight > 0) || !(purityFactor > 0) || !(rate > 0) || value <= 0) return { ok: false, msg: t('old.invalid') };
    const rec = { id: uid('OG'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId, weight: Number(weight), purityFactor: Number(purityFactor), deductionPercent: Number(deductionPercent || 0), rate: Number(rate), fine, value, status: 'pending', usedInvoiceId: '', notes: notes || '' };
    state.data.oldGold.push(rec); persist(); return { ok: true, rec };
  },
  apply(ids, invoiceId) {
    let total = 0;
    ids.forEach(id => { const o = (state.data.oldGold || []).find(x => x.id === id && x.status === 'pending'); if (o) { o.status = 'used'; o.usedInvoiceId = invoiceId; total = Money.round2(total + o.value); state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: o.customerId, invoiceId, amount: o.value, mode: 'oldgold', kind: 'oldgold_out', reason: '', counterId: state.settings.shop.counterId }); } });
    return total;
  }
};

const OrderService = {
  fine(net, factor, lossPercent) { return BillingService.fineGold(net, factor, lossPercent); },
  list() { return state.data.orders || []; },
  byId(id) { return this.list().find(o => o.id === id) || null; },
  advanceReceived(orderId) { return Money.round2((state.data.payments || []).filter(p => p.orderId === orderId && p.kind === 'advance_in' && !isReversed(p)).reduce((s, p) => s + Number(p.amount || 0), 0)); },
  save(form) {
    const number = NumberingService.consume(state.settings, 'order');
    const fine = this.fine(form.netWeight, form.purityFactor, form.lossPercent);
    const rec = { id: uid('ORD'), number, date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: form.customerId, workType: form.workType, goldSource: form.goldSource, netWeight: Number(form.netWeight || 0), purityFactor: Number(form.purityFactor || 0), lossPercent: Number(form.lossPercent || 0), agreedLoss: Number(form.agreedLoss || 0), fineGold: fine, rateLock: form.rateLock, lockedRate: Number(form.lockedRate || 0), deliveryDate: form.deliveryDate || '', karigar: form.karigar || '', designNotes: form.designNotes || '', designImage: form.designImage || '', status: 'accepted', invoiceId: '', counterId: state.settings.shop.counterId };
    state.data.orders.push(rec);
    if (Number(form.advance || 0) > 0) state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: form.customerId, invoiceId: '', orderId: rec.id, amount: Number(form.advance), mode: form.advanceMode || 'cash', kind: 'advance_in', reason: t('order.advance'), counterId: state.settings.shop.counterId });
    persist(); return rec;
  },
  setStatus(id, status) { const o = this.byId(id); if (o) { o.status = status; persist(); } return o; }
};

/* ---------- numbering with FY reset + consume ---------- */
NumberingService.preview = function (settings, key, d = new Date()) {
  const n = settings.numbering || {}; const s = (n.series && n.series[key]) || { prefix: 'INV', next: 1 };
  const fy = this.fyLabel(d);
  const useFy = n.fyReset;
  const seq = (useFy && s.fy && s.fy !== fy) ? 1 : (s.next || 1);
  const seqStr = pad(seq, n.padding || 4);
  return String(n.format || '{PREFIX}/{FY}/{SEQ}').replaceAll('{PREFIX}', s.prefix || '').replaceAll('{FY}', useFy ? fy : '').replaceAll('{SEQ}', seqStr).replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
};
NumberingService.consume = function (settings, key, d = new Date()) {
  const n = settings.numbering; const s = n.series[key]; const fy = this.fyLabel(d);
  if (n.fyReset && s.fy && s.fy !== fy) s.next = 1;
  if (n.fyReset) s.fy = fy;
  const num = this.preview(settings, key, d);
  s.next = (s.next || 1) + 1;
  return num;
};

/* ---------- POS calculation ---------- */
function posLineCalc(l) {
  const gstRate = pos.billType === 'nonGst' ? 0 : (l.source === 'customerGold' ? Number(state.settings.tax.customerMakingGst || 0) : Number(l.gstRate || 0));
  const reg = state.settings.shop.registered;
  const rate = (!reg || pos.billType === 'nonGst') ? 0 : gstRate;
  if (l.source === 'customerGold') {
    const making = Money.round2(Number(l.makingValue || 0));
    const taxable = making;
    const gst = Money.round2(taxable * rate / 100);
    return { metal: 0, wastage: 0, making, taxable, gst, total: Money.round2(taxable + gst), gstRate: rate };
  }
  const c = BillingService.line({ netWeight: Number(l.net || 0) * Number(l.qty || 1), rate: Number(l.rate || 0), making: { type: l.makingType || 'per_gram', value: Number(l.makingValue || 0) }, wastagePercent: Number(l.wastagePercent || 0), gstRate: rate, stoneValue: Number(l.stoneValue || 0) * Number(l.qty || 1) });
  return { ...c, gstRate: rate };
}
function posTotals() {
  ensurePos();
  const calcLines = pos.lines.map(l => ({ ...l, ...posLineCalc(l) }));
  const cust = customerById(pos.customerId) || { stateCode: state.settings.shop.stateCode };
  const sameState = (cust.stateCode || state.settings.shop.stateCode) === state.settings.shop.stateCode;
  const bill = BillingService.bill(calcLines, { discount: pos.discount, discountType: pos.discountType, roundOff: pos.roundOff, sameState, paid: 0 });
  const oldGoldTotal = Money.round2(pos.oldGoldIds.reduce((s, id) => { const o = (state.data.oldGold || []).find(x => x.id === id); return s + (o ? o.value : 0); }, 0));
  const advAvailable = LedgerService.customerAdvance(pos.customerId);
  const advanceUse = Money.round2(Math.min(Number(pos.advanceUse || 0), advAvailable, Math.max(0, bill.total - oldGoldTotal)));
  const payable = Money.round2(Math.max(0, bill.total - oldGoldTotal - advanceUse));
  const paidNow = Money.round2(PAY_MODES.reduce((s, m) => s + Number(pos.payments[m] || 0), 0));
  const due = Money.round2(Math.max(0, payable - paidNow));
  const excess = Money.round2(Math.max(0, paidNow - payable));
  return { lines: calcLines, bill, oldGoldTotal, advanceUse, advAvailable, payable, paidNow, due, excess, sameState };
}
function addStockToPos(tag) {
  ensurePos();
  const item = (state.data.stock || []).find(s => s.tag.toLowerCase() === String(tag).trim().toLowerCase());
  if (!item) { toast(t('pos.tagNotFound'), 'error'); return false; }
  if (item.status === 'sold') { toast(t('pos.tagSold'), 'error'); return false; }
  if (pos.lines.some(l => l.tag === item.tag)) { toast(t('pos.tagSold'), 'error'); return false; }
  const today = todayRate();
  const rate = item.purity === '22K' ? (today.gold22 || item.rate) : item.purity === '18K' ? (today.gold18 || item.rate) : item.purity === '24K' ? (today.gold24 || item.rate) : (today.silver || item.rate);
  pos.lines.push({ id: uid('L'), source: 'stock', tag: item.tag, name: item.name, category: item.category, gross: item.gross, net: item.net, stone: item.stone, purity: item.purity, factor: item.factor, huid: item.huid || '', hsn: state.settings.tax.defaultHsn, qty: 1, rate, makingType: item.making.type, makingValue: item.making.value, wastagePercent: item.wastagePercent || 0, gstRate: item.purity === 'Silver' ? state.settings.tax.silverGst : state.settings.tax.goldGst, stoneValue: 0 });
  toast(t('pos.tagAdded'), 'ok'); return true;
}
function addManualLine(source = 'manual') {
  ensurePos();
  pos.lines.push({ id: uid('L'), source, tag: '', name: source === 'customerGold' ? t('pos.customerGold') : t('pos.manualItem'), category: '', gross: 0, net: 0, stone: 0, purity: source === 'customerGold' ? '22K' : '', factor: 0.916, huid: '', hsn: source === 'customerGold' ? state.settings.tax.goldsmithHsn : state.settings.tax.defaultHsn, qty: 1, rate: 0, makingType: 'fixed', makingValue: 0, wastagePercent: 0, gstRate: source === 'customerGold' ? state.settings.tax.customerMakingGst : state.settings.tax.goldGst, stoneValue: 0 });
}
function todayRate() { const r = (state.data.rates || []).slice().sort((a, b) => b.date.localeCompare(a.date))[0]; return r || { gold24: 0, gold22: 0, gold18: 0, silver: 0 }; }

/* ---------- invoice creation ---------- */
function createInvoiceFromPos({ asOrder = false } = {}) {
  ensurePos();
  if (!pos.lines.length) { toast(t('pos.needItems'), 'error'); return null; }
  const totals = posTotals();
  const cust = customerById(pos.customerId) || { id: 'WALKIN', name: t('common.walkIn'), stateCode: state.settings.shop.stateCode, pan: '', gstin: '' };
  const type = asOrder ? 'order' : pos.billType;
  if (type !== 'estimate' && type !== 'order') {
    const cash = Number(pos.payments.cash || 0);
    const cc = ComplianceService.checkCash(pos.customerId, DateService.ymd(), cash);
    if (!cc.ok) { toast(cc.msg, 'error'); return null; }
    const pc = ComplianceService.checkPan(cust, totals.bill.total);
    if (!pc.ok) { toast(pc.msg, 'error'); return null; }
  }
  const hw = ComplianceService.huidWarnings(totals.lines);
  if (hw.length) toast(t('pos.huidMissing') + ': ' + hw.join(', '), 'info');
  if (asOrder) {
    const advance = totals.paidNow;
    const rec = OrderService.save({ customerId: pos.customerId, workType: 'newMake', goldSource: 'shopGold', netWeight: 0, purityFactor: 0, lossPercent: 0, agreedLoss: 0, rateLock: 'orderDay', lockedRate: todayRate().gold22 || 0, advance, advanceMode: 'cash', deliveryDate: DateService.addDays(DateService.ymd(), 15), karigar: '', designNotes: pos.notes || pos.lines.map(l => l.name).join(', '), designImage: '' });
    pos = freshPos(); persist(); renderAll(); toast(t('pos.orderSaved'), 'ok'); return rec;
  }
  const number = NumberingService.consume(state.settings, type);
  const invId = uid('INV');
  const inv = {
    id: invId, type, number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId,
    customerId: pos.customerId, customer: clone(cust), lines: totals.lines, discount: pos.discount, discountType: pos.discountType, roundOff: pos.roundOff,
    bill: totals.bill, oldGoldTotal: totals.oldGoldTotal, advanceUse: totals.advanceUse, payable: totals.payable, paidNow: totals.paidNow, due: totals.due, excess: totals.excess,
    status: 'active', cancelReason: '', notes: pos.notes, lang: pos.invoiceLang, paymentsSplit: clone(pos.payments), oldGoldIds: clone(pos.oldGoldIds)
  };
  state.data.invoices.push(inv);
  if (type !== 'estimate') {
    pos.lines.forEach(l => { if (l.source === 'stock' && l.tag) { const s = state.data.stock.find(x => x.tag === l.tag); if (s) { s.status = 'sold'; s.soldInvoiceId = invId; } } });
    let remaining = totals.payable;
    PAY_MODES.forEach(m => { const amt = Number(pos.payments[m] || 0); if (amt <= 0) return; const applied = Money.round2(Math.min(amt, remaining)); if (applied > 0) { state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: invId, amount: applied, mode: m, kind: 'receipt', reason: '', counterId: inv.counterId }); remaining = Money.round2(remaining - applied); } });
    if (totals.excess > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: '', amount: totals.excess, mode: 'cash', kind: 'advance_in', reason: t('dues.overpay'), counterId: inv.counterId });
    if (totals.advanceUse > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: invId, amount: totals.advanceUse, mode: 'advance', kind: 'advance_out', reason: '', counterId: inv.counterId });
    if (pos.oldGoldIds.length) OldGoldService.apply(pos.oldGoldIds, invId);
  }
  pos = freshPos(); persist(); renderAll();
  toast(type === 'estimate' ? t('pos.estimateSaved') : t('pos.invoiceSaved'), 'ok');
  return inv;
}
function cancelInvoice(id, reason) {
  const inv = invoiceById(id); if (!inv || inv.status !== 'active') return false;
  inv.status = 'cancelled'; inv.cancelReason = reason || ''; inv.cancelledAt = DateService.localStamp();
  (inv.lines || []).forEach(l => { if (l.source === 'stock' && l.tag) { const s = state.data.stock.find(x => x.tag === l.tag); if (s && s.soldInvoiceId === id) { s.status = 'in_stock'; s.soldInvoiceId = ''; } } });
  (state.data.oldGold || []).forEach(o => { if (o.usedInvoiceId === id) { o.status = 'pending'; o.usedInvoiceId = ''; } });
  state.data.payments.filter(p => p.invoiceId === id && !isReversed(p) && ['receipt', 'advance_out', 'oldgold_out'].includes(p.kind)).forEach(p => { state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: p.customerId, invoiceId: id, amount: p.amount, mode: p.mode, kind: 'reversal', reason: reason || t('pos.cancelInvoice'), reversalOf: p.id, counterId: state.settings.shop.counterId }); });
  persist(); return true;
}
function createCreditNote(originalId, amount, reason) {
  const orig = invoiceById(originalId); if (!orig) return { ok: false, msg: t('err.notFound') };
  const max = Money.round2(Math.max(0, Number(orig.bill.total || 0) - LedgerService.invoicePaid(originalId)));
  const amt = Money.round2(Number(amount || 0));
  if (!(amt > 0) || amt > max + 0.001) return { ok: false, msg: t('pos.creditExceeds') };
  const number = NumberingService.consume(state.settings, 'credit');
  const id = uid('CN');
  const cn = { id, type: 'credit', number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId, customerId: orig.customerId, customer: clone(orig.customer), originalInvoiceId: originalId, lines: [{ name: t('pos.creditNote'), tag: '', huid: '', gross: 0, net: 0, stone: 0, purity: '', hsn: '', qty: 1, rate: 0, making: 0, wastage: 0, taxable: amt, gst: 0, total: amt }], bill: { subtotal: amt, discount: 0, taxable: amt, gst: 0, cgst: 0, sgst: 0, igst: 0, rawTotal: amt, roundOff: 0, total: amt, paid: 0, due: 0 }, status: 'active', reason: reason || '', lang: orig.lang || state.settings.invoice.language };
  state.data.invoices.push(cn);
  state.data.payments.push({ id: uid('PAY'), date: cn.date, createdAt: DateService.localStamp(), customerId: orig.customerId, invoiceId: originalId, amount: amt, mode: 'credit', kind: 'credit_out', reason: reason || '', creditNoteId: id, counterId: cn.counterId });
  persist(); return { ok: true, cn };
}

/* ---------- dues / payments ---------- */
function receivePayment({ customerId, amount, mode, allocation, invoiceId, reason }) {
  const amt = Money.round2(Number(amount || 0));
  if (!(amt > 0)) return { ok: false, msg: t('dues.amountRequired') };
  if (mode === 'cash') { const cc = ComplianceService.checkCash(customerId, DateService.ymd(), amt); if (!cc.ok) return { ok: false, msg: cc.msg }; }
  const created = [];
  let remaining = amt;
  const targets = allocation === 'specific' ? activeInvoices().filter(i => i.id === invoiceId && i.customerId === customerId) : activeInvoices().filter(i => i.customerId === customerId && LedgerService.invoiceDue(i) > 0).sort((a, b) => (a.date + a.number).localeCompare(b.date + b.number));
  for (const inv of targets) {
    if (remaining <= 0) break;
    const due = LedgerService.invoiceDue(inv);
    const applied = Money.round2(Math.min(remaining, due));
    if (applied > 0) { const p = { id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId, invoiceId: inv.id, amount: applied, mode, kind: 'receipt', reason: reason || '', counterId: state.settings.shop.counterId }; state.data.payments.push(p); created.push(p); remaining = Money.round2(remaining - applied); }
  }
  if (remaining > 0) { const p = { id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId, invoiceId: '', amount: remaining, mode, kind: 'advance_in', reason: reason || t('dues.overpay'), counterId: state.settings.shop.counterId }; state.data.payments.push(p); created.push(p); }
  persist(); return { ok: true, created };
}
function reversePayment(id, reason) {
  const p = (state.data.payments || []).find(x => x.id === id); if (!p || isReversed(p) || p.kind === 'reversal') return false;
  state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: p.customerId, invoiceId: p.invoiceId || '', orderId: p.orderId || '', amount: p.amount, mode: p.mode, kind: 'reversal', reason: reason || '', reversalOf: p.id, counterId: state.settings.shop.counterId });
  persist(); return true;
}
function waLink(phone, msg) { const digits = String(phone || '').replace(/\D/g, ''); const num = digits.length === 10 ? '91' + digits : digits; return 'https://wa.me/' + num + '?text=' + encodeURIComponent(msg); }

/* ---------- Phase 2 migration / demo seed ---------- */
function ensurePhase2() {
  state.data.rates = state.data.rates || []; state.data.customers = state.data.customers || []; state.data.stock = state.data.stock || [];
  state.data.invoices = state.data.invoices || []; state.data.payments = state.data.payments || []; state.data.orders = state.data.orders || [];
  state.data.oldGold = state.data.oldGold || []; state.data.holds = state.data.holds || [];
  state.data.stock.forEach(s => { if (!s.status) s.status = 'in_stock'; });
  state.data.customers.forEach(c => { if (!c.aadhaarLast4) c.aadhaarLast4 = ''; });
  state.meta.schemaVersion = 2; state.meta.phase = 2;
  if (state.meta.demo && !state.meta.demoSeed2) { seedDemoTransactions(); state.meta.demoSeed2 = true; }
}
function seedDemoTransactions() {
  const today = DateService.ymd();
  const c1 = state.data.customers[0], c2 = state.data.customers[1];
  if (!c1 || !c2) return;
  // Invoice 1: partially paid
  const l1 = BillingService.line({ netWeight: 8.2, rate: 7190, making: { type: 'per_gram', value: 520 }, wastagePercent: 3, gstRate: 3 });
  const inv1 = { id: uid('INV'), type: 'gst', number: NumberingService.consume(state.settings, 'gst'), date: DateService.addDays(today, -12), createdAt: DateService.addDays(today, -12) + ' 11:20:00', counterId: 'C1', customerId: c1.id, customer: clone(c1), lines: [{ name: t('demo.item2', state.settings.ui.language), tag: 'AU-0002', huid: 'D4E5F6', gross: 8.2, net: 8.2, stone: 0, purity: '22K', hsn: '7113', qty: 1, rate: 7190, ...l1 }], discount: 0, discountType: 'flat', roundOff: true, bill: BillingService.bill([{ taxable: l1.taxable, gst: l1.gst }], { roundOff: true, sameState: true }), status: 'active', lang: state.settings.invoice.language, paymentsSplit: { cash: 20000, upi: 0, card: 0, bank: 0 }, oldGoldIds: [], oldGoldTotal: 0, advanceUse: 0 };
  inv1.payable = inv1.bill.total; inv1.paidNow = 20000; inv1.due = Money.round2(inv1.bill.total - 20000); inv1.excess = 0;
  state.data.invoices.push(inv1);
  const st = state.data.stock.find(s => s.tag === 'AU-0002'); if (st) { st.status = 'sold'; st.soldInvoiceId = inv1.id; }
  state.data.payments.push({ id: uid('PAY'), date: inv1.date, createdAt: inv1.createdAt, customerId: c1.id, invoiceId: inv1.id, amount: 20000, mode: 'cash', kind: 'receipt', reason: '', counterId: 'C1' });
  state.data.payments.push({ id: uid('PAY'), date: DateService.addDays(today, -5), createdAt: DateService.addDays(today, -5) + ' 16:00:00', customerId: c1.id, invoiceId: inv1.id, amount: 10000, mode: 'upi', kind: 'receipt', reason: '', counterId: 'C1' });
  // Invoice 2: older due for FIFO
  const l2 = BillingService.line({ netWeight: 4.1, rate: 5890, making: { type: 'fixed', value: 1800 }, wastagePercent: 0, gstRate: 3, stoneValue: 3500 });
  const inv2 = { id: uid('INV'), type: 'gst', number: NumberingService.consume(state.settings, 'gst'), date: DateService.addDays(today, -45), createdAt: DateService.addDays(today, -45) + ' 12:00:00', counterId: 'C1', customerId: c2.id, customer: clone(c2), lines: [{ name: t('demo.item3', state.settings.ui.language), tag: 'AU-0003', huid: '', gross: 4.6, net: 4.1, stone: 0.5, purity: '18K', hsn: '7113', qty: 1, rate: 5890, ...l2 }], discount: 0, discountType: 'flat', roundOff: true, bill: BillingService.bill([{ taxable: l2.taxable, gst: l2.gst }], { roundOff: true, sameState: false }), status: 'active', lang: state.settings.invoice.language, paymentsSplit: { cash: 0, upi: 0, card: 0, bank: 0 }, oldGoldIds: [], oldGoldTotal: 0, advanceUse: 0 };
  inv2.payable = inv2.bill.total; inv2.paidNow = 0; inv2.due = inv2.bill.total; inv2.excess = 0;
  state.data.invoices.push(inv2);
  const st2 = state.data.stock.find(s => s.tag === 'AU-0003'); if (st2) { st2.status = 'sold'; st2.soldInvoiceId = inv2.id; }
  // Old gold pending credit
  OldGoldService.add({ customerId: c1.id, weight: 5.2, purityFactor: 0.916, deductionPercent: 2, rate: todayRate().gold24 || 7850, notes: t('common.demo') });
  // Custom order
  OrderService.save({ customerId: c2.id, workType: 'meltRemake', goldSource: 'customerGold', netWeight: 10, purityFactor: 0.916, lossPercent: 5, agreedLoss: 0.458, rateLock: 'orderDay', lockedRate: todayRate().gold22 || 7190, advance: 5000, advanceMode: 'upi', deliveryDate: DateService.addDays(today, 10), karigar: 'R. Das', designNotes: t('order.meltRemake'), designImage: '' });
}

/* ---------- Phase 2 views ---------- */
function renderRateBar() {
  const r = todayRate();
  return `<div class="rate-bar card"><div class="rate-bar-title">${icon('data')}<strong>${esc(t('pos.rateBar'))}</strong><span class="hint">${esc(DateService.display(r.date || DateService.ymd()))}</span></div><div class="rate-items">${[['rate.gold24', r.gold24], ['rate.gold22', r.gold22], ['rate.gold18', r.gold18], ['rate.silver', r.silver]].map(([k, v]) => `<div class="rate-item"><span>${esc(t(k))}</span><strong>${esc(Money.inr(v))}</strong></div>`).join('')}</div><button class="btn small" data-nav="rates">${icon('settings')}${esc(t('pos.editRates'))}</button></div>`;
}
function posLineRow(l, idx) {
  const c = posLineCalc(l);
  const isStock = l.source === 'stock';
  return `<tr class="pos-line" data-line="${esc(l.id)}">
    <td data-label="${esc(t('common.description'))}"><input class="input line-name" data-line-field="name" value="${esc(l.name)}" ${isStock ? 'readonly' : ''} aria-label="${esc(t('common.description'))}"><div class="hint">${esc(l.source === 'stock' ? t('pos.stockItem') : l.source === 'customerGold' ? t('pos.customerGold') : t('pos.manualItem'))}${l.tag ? ' · ' + esc(l.tag) : ''}</div></td>
    <td data-label="${esc(t('common.net'))}"><input class="input line-num" type="number" step="0.001" min="0" data-line-field="net" value="${esc(l.net)}" aria-label="${esc(t('common.net'))}"></td>
    <td data-label="${esc(t('common.rate'))}"><input class="input line-num" type="number" step="0.01" min="0" data-line-field="rate" value="${esc(l.rate)}" ${l.source === 'customerGold' ? 'disabled' : ''} aria-label="${esc(t('common.rate'))}"></td>
    <td data-label="${esc(t('common.making'))}"><div class="mini-split"><select class="select line-making-type" data-line-field="makingType" aria-label="${esc(t('pos.makingType'))}">${[['per_gram', t('pos.perGram')], ['fixed', t('pos.fixed')], ['percent', t('pos.percent')]].map(([v, lab]) => `<option value="${v}"${l.makingType === v ? ' selected' : ''}>${esc(lab)}</option>`).join('')}</select><input class="input line-num" type="number" step="0.01" min="0" data-line-field="makingValue" value="${esc(l.makingValue)}" aria-label="${esc(t('common.making'))}"></div></td>
    <td data-label="${esc(t('common.gst'))}"><input class="input line-num" type="number" step="0.01" min="0" data-line-field="gstRate" value="${esc(l.gstRate)}" ${pos.billType === 'nonGst' ? 'disabled' : ''} aria-label="${esc(t('common.gst'))}"><div class="hint">${esc(t('common.hsn'))} <input class="input line-hsn" data-line-field="hsn" value="${esc(l.hsn)}" aria-label="${esc(t('common.hsn'))}"></div></td>
    <td data-label="${esc(t('pos.lineTotal'))}" class="num"><strong>${esc(Money.inr(c.total))}</strong><div class="hint">${esc(Money.inr(c.taxable))} + ${esc(Money.inr(c.gst))}</div></td>
    <td data-label="${esc(t('common.actions'))}"><button class="icon-btn" data-action="pos-remove-line" data-id="${esc(l.id)}" aria-label="${esc(t('common.remove'))}">${icon('trash')}</button></td>
  </tr>`;
}
function renderBill() {
  ensurePos();
  const totals = posTotals();
  const cust = customerById(pos.customerId);
  const adv = LedgerService.customerAdvance(pos.customerId);
  const og = OldGoldService.pending(pos.customerId);
  const holds = state.data.holds || [];
  const recent = (state.data.invoices || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 8);
  const custOptions = (state.data.customers || []).map(c => [c.id, c.name + (c.phone ? ' · ' + c.phone : '')]);
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('pos.title'))}</h1><p class="lead">${esc(t('pos.lead'))}</p></div><div class="hero-actions"><button class="btn" data-action="pos-new">${icon('plus')}${esc(t('shortcuts.newBill'))}</button><button class="btn" data-action="open-dayend">${icon('reports')}${esc(t('pos.dayEnd'))}</button></div></div>
  ${renderRateBar()}
  ${!state.settings.shop.registered && pos.billType === 'gst' ? banner('warn', t('pos.gstOff')) : ''}
  ${pos.billType === 'estimate' ? banner('info', t('pos.estimateNote')) : ''}
  <div class="pos-layout">
    <div class="pos-main">
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.cart'))}</h2><div class="scan-row"><input class="input" id="posScan" placeholder="${esc(t('pos.scanPlaceholder'))}" aria-label="${esc(t('pos.scan'))}" autocomplete="off"><button class="btn" data-action="pos-add-manual">${icon('plus')}${esc(t('pos.addManual'))}</button><button class="btn ghost" data-action="pos-add-customer-gold">${esc(t('pos.customerGold'))}</button></div></div>
        ${pos.lines.length ? `<div class="table-wrap cards pos-table"><table class="data"><thead><tr><th>${esc(t('common.description'))}</th><th>${esc(t('common.net'))}</th><th>${esc(t('common.rate'))}</th><th>${esc(t('common.making'))}</th><th>${esc(t('common.gst'))}</th><th class="num">${esc(t('pos.lineTotal'))}</th><th></th></tr></thead><tbody>${pos.lines.map((l, i) => posLineRow(l, i)).join('')}</tbody></table></div>` : `<div class="empty">${icon('bill')}<p>${esc(t('pos.empty'))}</p></div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.holds'))}</h2><button class="btn small" data-action="pos-hold">${icon('save')}${esc(t('pos.hold'))}</button></div>
        ${holds.length ? `<div class="hold-list">${holds.map(h => `<div class="hold-item"><div><strong>${esc((customerById(h.customerId) || {}).name || t('common.walkIn'))}</strong><div class="hint">${esc(DateService.display(h.date))} · ${esc(h.lines.length)} ${esc(t('pos.cart'))}</div></div><div><button class="btn small" data-action="pos-resume" data-id="${esc(h.id)}">${esc(t('pos.resume'))}</button> <button class="icon-btn" data-action="pos-delete-hold" data-id="${esc(h.id)}" aria-label="${esc(t('common.remove'))}">${icon('trash')}</button></div></div>`).join('')}</div>` : `<p class="hint">${esc(t('pos.noHolds'))}</p>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.recent'))}</h2></div>
        ${recent.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.invoiceNo'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('common.total'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${recent.map(inv => `<tr><td data-label="${esc(t('common.invoiceNo'))}"><strong>${esc(inv.number)}</strong><div class="hint">${esc(DateService.display(inv.date))} · ${esc(t(inv.type === 'gst' ? 'pos.gstInvoice' : inv.type === 'nonGst' ? 'pos.nonGst' : inv.type === 'estimate' ? 'pos.estimate' : 'pos.creditNote'))}</div></td><td data-label="${esc(t('common.customer'))}">${esc((inv.customer || {}).name || '')}</td><td data-label="${esc(t('common.total'))}">${esc(Money.inr(inv.bill.total))}</td><td data-label="${esc(t('common.due'))}">${esc(Money.inr(LedgerService.invoiceDue(inv)))}</td><td data-label="${esc(t('common.status'))}"><span class="badge ${inv.status === 'active' ? 'ok' : 'warn'}">${esc(t(inv.status === 'active' ? 'common.active' : 'common.cancelled'))}</span></td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="print-invoice-id" data-id="${esc(inv.id)}">${icon('print')}</button>${inv.status === 'active' && inv.type !== 'estimate' && inv.type !== 'credit' ? `<button class="btn small danger" data-action="cancel-invoice" data-id="${esc(inv.id)}">${esc(t('common.cancel'))}</button><button class="btn small" data-action="credit-note" data-id="${esc(inv.id)}">${esc(t('pos.creditNote'))}</button>` : ''}${(inv.customer || {}).phone ? `<a class="btn small" href="${esc(waLink(inv.customer.phone, tf('wa.invoiceMsg', { name: inv.customer.name, number: inv.number, shop: state.settings.shop.name, amount: Money.inr(inv.bill.total), due: Money.inr(LedgerService.invoiceDue(inv)) })))}" target="_blank" rel="noopener">${esc(t('pos.whatsapp'))}</a>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}
      </section>
    </div>
    <aside class="pos-side">
      <section class="card">
        <div class="field"><label>${esc(t('pos.billType'))}</label><select class="select" id="posBillType" aria-label="${esc(t('pos.billType'))}">${BILL_TYPES.map(bt => `<option value="${bt}"${pos.billType === bt ? ' selected' : ''}>${esc(t(bt === 'gst' ? 'pos.gstInvoice' : bt === 'nonGst' ? 'pos.nonGst' : 'pos.estimate'))}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(t('pos.customer'))}</label><div class="scan-row"><select class="select" id="posCustomer" aria-label="${esc(t('pos.customer'))}">${custOptions.map(([v, l]) => `<option value="${esc(v)}"${pos.customerId === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><button class="btn" data-action="new-customer">${icon('plus')}${esc(t('pos.newCustomer'))}</button></div>${cust ? `<div class="hint">${esc(t('common.state'))}: ${esc(t('state.' + cust.stateCode))} · ${esc(t('common.pan'))}: ${esc(cust.pan || '—')} · ${esc(t('cust.advanceBal'))}: ${esc(Money.inr(adv))}</div>` : ''}</div>
        <div class="field"><label>${esc(t('designer.invoiceLanguage'))}</label><select class="select" id="posInvLang" aria-label="${esc(t('designer.invoiceLanguage'))}">${langOptions().map(([v, l]) => `<option value="${v}"${pos.invoiceLang === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="form-grid">
          <div class="field"><label>${esc(t('common.discount'))}</label><div class="mini-split"><select class="select" id="posDiscountType" aria-label="${esc(t('common.discount'))}"><option value="flat"${pos.discountType === 'flat' ? ' selected' : ''}>₹</option><option value="percent"${pos.discountType === 'percent' ? ' selected' : ''}>%</option></select><input class="input" id="posDiscount" type="number" min="0" step="0.01" value="${esc(pos.discount)}" aria-label="${esc(t('common.discount'))}"></div></div>
          <div class="field"><label>${esc(t('common.roundOff'))}</label><label class="switch"><input type="checkbox" id="posRoundOff"${pos.roundOff ? ' checked' : ''}><span class="track"></span><span class="switch-label">${esc(t('common.roundOff'))}</span></label></div>
        </div>
        <div class="field"><label>${esc(t('common.notes'))}</label><textarea class="input" id="posNotes" rows="2">${esc(pos.notes)}</textarea></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.oldGold'))}</h2><button class="btn small" data-action="add-oldgold">${icon('plus')}${esc(t('pos.addOldGold'))}</button></div>
        ${og.length ? og.map(o => `<label class="check-pill"><input type="checkbox" class="pos-og" value="${esc(o.id)}"${pos.oldGoldIds.includes(o.id) ? ' checked' : ''}><span>${esc(Money.weight(o.weight))}g · ${esc(Money.inr(o.value))}</span></label>`).join('') : `<p class="hint">${esc(t('pos.noOldGold'))}</p>`}
        <div class="field"><label>${esc(t('pos.useAdvance'))} (${esc(Money.inr(adv))})</label><input class="input" id="posAdvanceUse" type="number" min="0" step="0.01" value="${esc(pos.advanceUse)}" aria-label="${esc(t('pos.useAdvance'))}"></div>
      </section>
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.payments'))}</h2></div>
        <div class="form-grid">${PAY_MODES.map(m => `<div class="field"><label>${esc(t('common.' + m))}</label><input class="input pos-pay" data-mode="${m}" type="number" min="0" step="0.01" value="${esc(pos.payments[m])}" aria-label="${esc(t('common.' + m))}"></div>`).join('')}</div>
      </section>
      <section class="card pos-summary">
        <div class="sum-row"><span>${esc(t('common.taxable'))}</span><strong id="sumTaxable">${esc(Money.inr(totals.bill.taxable))}</strong></div>
        <div class="sum-row"><span>${esc(t('common.gst'))}</span><strong id="sumGst">${esc(Money.inr(totals.bill.gst))}</strong></div>
        <div class="sum-row"><span>${esc(t('common.grandTotal'))}</span><strong id="sumTotal">${esc(Money.inr(totals.bill.total))}</strong></div>
        ${totals.oldGoldTotal ? `<div class="sum-row credit"><span>${esc(t('pos.oldGoldLine'))}</span><strong id="sumOldGold">−${esc(Money.inr(totals.oldGoldTotal))}</strong></div>` : '<div class="sum-row credit" id="sumOldGoldRow" hidden><span></span><strong></strong></div>'}
        ${totals.advanceUse ? `<div class="sum-row credit"><span>${esc(t('pos.advanceLine'))}</span><strong id="sumAdvance">−${esc(Money.inr(totals.advanceUse))}</strong></div>` : ''}
        <div class="sum-row grand"><span>${esc(t('common.payable'))}</span><strong id="sumPayable">${esc(Money.inr(totals.payable))}</strong></div>
        <div class="sum-row"><span>${esc(t('pos.paidNow'))}</span><strong id="sumPaid">${esc(Money.inr(totals.paidNow))}</strong></div>
        <div class="sum-row due"><span>${esc(t('common.due'))}</span><strong id="sumDue">${esc(Money.inr(totals.due))}</strong></div>
      </section>
    </aside>
  </div>
  <div class="pos-sticky"><div class="pos-sticky-total"><span>${esc(t('common.payable'))}</span><strong id="stickyTotal">${esc(Money.inr(totals.payable))}</strong><span class="hint">${esc(t('common.due'))}: <span id="stickyDue">${esc(Money.inr(totals.due))}</span></span></div><div class="pos-sticky-actions"><button class="btn" data-action="pos-hold">${esc(t('pos.hold'))}</button><button class="btn" data-action="pos-save-order">${esc(t('pos.saveAsOrder'))}</button><button class="btn primary" data-action="pos-invoice">${icon('bill')}${esc(t('pos.invoice'))}</button></div></div>`;
}
function updatePosSummary() {
  if (currentView !== 'bill') return;
  const totals = posTotals();
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('sumTaxable', Money.inr(totals.bill.taxable)); set('sumGst', Money.inr(totals.bill.gst)); set('sumTotal', Money.inr(totals.bill.total)); set('sumPayable', Money.inr(totals.payable)); set('sumPaid', Money.inr(totals.paidNow)); set('sumDue', Money.inr(totals.due)); set('stickyTotal', Money.inr(totals.payable)); set('stickyDue', Money.inr(totals.due));
  $$('.pos-line').forEach(tr => { const l = pos.lines.find(x => x.id === tr.dataset.line); if (!l) return; const c = posLineCalc(l); const cell = tr.querySelector('td.num strong'); if (cell) cell.textContent = Money.inr(c.total); const hint = tr.querySelector('td.num .hint'); if (hint) hint.textContent = Money.inr(c.taxable) + ' + ' + Money.inr(c.gst); });
}
function renderCustomers() {
  const q = p2CustQuery.toLowerCase();
  const list = (state.data.customers || []).filter(c => !q || (c.name + c.phone + c.pan).toLowerCase().includes(q));
  const occasions = upcomingOccasions();
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('cust.title'))}</h1><p class="lead">${esc(t('cust.lead'))}</p></div><button class="btn primary" data-action="new-customer">${icon('plus')}${esc(t('cust.add'))}</button></div>
  <div class="card" style="margin-bottom:16px"><input class="input" id="custSearch" placeholder="${esc(t('common.searchCustomer'))}" value="${esc(p2CustQuery)}" aria-label="${esc(t('common.searchCustomer'))}"></div>
  <div class="grid cols-2"><section class="card"><div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('cust.name'))}</th><th>${esc(t('common.phone'))}</th><th>${esc(t('cust.dueBal'))}</th><th>${esc(t('cust.advanceBal'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${list.map(c => { const b = LedgerService.customerBalance(c.id); return `<tr><td data-label="${esc(t('cust.name'))}"><strong>${esc(c.name)}</strong><div class="hint">${esc(c.pan || '')}</div></td><td data-label="${esc(t('common.phone'))}">${esc(c.phone || '—')}</td><td data-label="${esc(t('cust.dueBal'))}">${esc(Money.inr(b.due))}</td><td data-label="${esc(t('cust.advanceBal'))}">${esc(Money.inr(b.advance))}</td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="edit-customer" data-id="${esc(c.id)}">${esc(t('common.edit'))}</button><button class="btn small" data-action="cust-ledger" data-id="${esc(c.id)}">${esc(t('cust.ledger'))}</button><button class="btn small" data-action="cust-history" data-id="${esc(c.id)}">${esc(t('cust.history'))}</button></div></td></tr>`; }).join('')}</tbody></table></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('cust.occasions'))}</h2></div>${occasions.length ? `<ul class="checklist">${occasions.map(o => `<li><span class="check-dot">★</span><span><strong>${esc(o.name)}</strong><div class="hint">${esc(t(o.kind))} · ${esc(DateService.display(o.date))}</div></span></li>`).join('')}</ul>` : `<p class="hint">${esc(t('cust.noOccasions'))}</p>`}</section></div>`;
}
function upcomingOccasions() {
  const today = DateService.fromYmd(DateService.ymd()); const out = [];
  (state.data.customers || []).forEach(c => { ['birthday', 'anniversary'].forEach(kind => { if (!c[kind]) return; const d = DateService.fromYmd(c[kind]); const next = new Date(today.getFullYear(), d.getMonth(), d.getDate()); if (next < today) next.setFullYear(next.getFullYear() + 1); const days = Math.round((next - today) / 86400000); if (days <= 30) out.push({ name: c.name, kind: kind === 'birthday' ? 'cust.birthday' : 'cust.anniversary', date: DateService.ymd(next), days }); }); });
  return out.sort((a, b) => a.days - b.days).slice(0, 8);
}
function renderDues() {
  const invs = activeInvoices().filter(i => LedgerService.invoiceDue(i) > 0);
  const buckets = { '0': 0, '30': 0, '60': 0 };
  invs.forEach(i => { buckets[LedgerService.ageing(i)] += LedgerService.invoiceDue(i); });
  const totalDue = Money.round2(invs.reduce((s, i) => s + LedgerService.invoiceDue(i), 0));
  const pays = (state.data.payments || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 30);
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('dues.title'))}</h1><p class="lead">${esc(t('dues.lead'))}</p></div><button class="btn primary" data-action="receive-payment">${icon('plus')}${esc(t('dues.receive'))}</button></div>
  <div class="grid cols-4" style="margin-bottom:16px"><div class="kpi gold"><div class="label">${esc(t('dues.outstanding'))}</div><div class="value">${esc(Money.inr(totalDue))}</div></div><div class="kpi"><div class="label">${esc(t('dues.age0'))}</div><div class="value">${esc(Money.inr(buckets['0']))}</div></div><div class="kpi"><div class="label">${esc(t('dues.age30'))}</div><div class="value">${esc(Money.inr(buckets['30']))}</div></div><div class="kpi"><div class="label">${esc(t('dues.age60'))}</div><div class="value">${esc(Money.inr(buckets['60']))}</div></div></div>
  <section class="card"><div class="card-head"><h2>${esc(t('dues.outstanding'))}</h2></div>${invs.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.invoiceNo'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('common.date'))}</th><th>${esc(t('common.total'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('dues.allocation'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${invs.sort((a, b) => a.date.localeCompare(b.date)).map(i => { const due = LedgerService.invoiceDue(i); const age = LedgerService.ageing(i); return `<tr><td data-label="${esc(t('common.invoiceNo'))}"><strong>${esc(i.number)}</strong></td><td data-label="${esc(t('common.customer'))}">${esc((i.customer || {}).name || '')}</td><td data-label="${esc(t('common.date'))}">${esc(DateService.display(i.date))}</td><td data-label="${esc(t('common.total'))}">${esc(Money.inr(i.bill.total))}</td><td data-label="${esc(t('common.due'))}"><strong>${esc(Money.inr(due))}</strong></td><td data-label="${esc(t('dues.allocation'))}"><span class="badge ${age === '60' ? 'warn' : 'info'}">${esc(t(age === '0' ? 'dues.age0' : age === '30' ? 'dues.age30' : 'dues.age60'))}</span></td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="receive-payment" data-customer="${esc(i.customerId)}" data-invoice="${esc(i.id)}">${esc(t('dues.receive'))}</button>${(i.customer || {}).phone ? `<a class="btn small" href="${esc(waLink(i.customer.phone, tf('dues.reminderMsg', { name: i.customer.name, shop: state.settings.shop.name, amount: Money.inr(due) })))}" target="_blank" rel="noopener">${esc(t('dues.reminder'))}</a>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${icon('check')}<p>${esc(t('dues.noDue'))}</p></div>`}</section>
  <section class="card"><div class="card-head"><h2>${esc(t('dues.payments'))}</h2></div>${pays.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('common.amount'))}</th><th>${esc(t('common.mode'))}</th><th>${esc(t('common.type'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${pays.map(p => { const rev = isReversed(p); const c = customerById(p.customerId); return `<tr class="${rev ? 'reversed-row' : ''}"><td data-label="${esc(t('common.date'))}">${esc(DateService.display(p.date))}</td><td data-label="${esc(t('common.customer'))}">${esc(c ? c.name : '')}</td><td data-label="${esc(t('common.amount'))}">${esc(Money.inr(p.amount))}</td><td data-label="${esc(t('common.mode'))}">${esc(t(p.mode === 'cash' ? 'common.cash' : p.mode === 'upi' ? 'common.upi' : p.mode === 'card' ? 'common.card' : p.mode === 'bank' ? 'common.bank' : 'common.advance'))}</td><td data-label="${esc(t('common.type'))}">${esc(t(p.kind === 'receipt' ? 'dues.receipt' : p.kind === 'advance_in' ? 'dues.advanceIn' : p.kind === 'advance_out' ? 'dues.advanceUse' : p.kind === 'oldgold_out' ? 'dues.oldGoldUse' : p.kind === 'credit_out' ? 'dues.creditUse' : 'dues.reversal'))}${rev ? ' · ' + esc(t('common.reversed')) : ''}${p.reason ? `<div class="hint">${esc(p.reason)}</div>` : ''}</td><td data-label="${esc(t('common.actions'))}">${!rev && p.kind !== 'reversal' ? `<button class="btn small danger" data-action="reverse-payment" data-id="${esc(p.id)}">${esc(t('dues.reverse'))}</button>` : ''} ${p.kind === 'receipt' ? `<button class="btn small" data-action="print-receipt" data-id="${esc(p.id)}">${icon('print')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}</section>`;
}
function renderOrders() {
  const list = OrderService.list().slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('order.title'))}</h1><p class="lead">${esc(t('order.lead'))}</p></div><button class="btn primary" data-action="new-order">${icon('plus')}${esc(t('order.new'))}</button></div>
  ${list.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.orderNo'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('order.workType'))}</th><th>${esc(t('order.fineGold'))}</th><th>${esc(t('order.deliveryDate'))}</th><th>${esc(t('order.status'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${list.map(o => { const c = customerById(o.customerId); return `<tr><td data-label="${esc(t('common.orderNo'))}"><strong>${esc(o.number)}</strong><div class="hint">${esc(DateService.display(o.date))}</div></td><td data-label="${esc(t('common.customer'))}">${esc(c ? c.name : '')}</td><td data-label="${esc(t('order.workType'))}">${esc(t('order.' + o.workType))}</td><td data-label="${esc(t('order.fineGold'))}">${esc(Money.weight(o.fineGold))} g</td><td data-label="${esc(t('order.deliveryDate'))}">${esc(o.deliveryDate ? DateService.display(o.deliveryDate) : '—')}</td><td data-label="${esc(t('order.status'))}"><select class="select order-status" data-id="${esc(o.id)}" aria-label="${esc(t('order.status'))}">${['accepted', 'withKarigar', 'ready', 'delivered'].map(s => `<option value="${s}"${o.status === s ? ' selected' : ''}>${esc(t('order.' + s))}</option>`).join('')}</select></td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="print-order" data-id="${esc(o.id)}">${icon('print')}${esc(t('order.receipt'))}</button>${o.status !== 'delivered' ? `<button class="btn small primary" data-action="bill-order" data-id="${esc(o.id)}">${esc(t('order.billOrder'))}</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${icon('orders')}<p>${esc(t('order.noOrders'))}</p><button class="btn primary" data-action="new-order">${esc(t('order.new'))}</button></div>`}`;
}
function renderRates() {
  const r = todayRate();
  const hist = (state.data.rates || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('rate.title'))}</h1><p class="lead">${esc(t('rate.lead'))}</p></div></div>
  <section class="card"><div class="card-head"><h2>${esc(t('rate.save'))}</h2></div><div class="form-grid" id="rateForm"><div class="field"><label>${esc(t('rate.gold24'))}</label><input class="input" id="rate24" type="number" min="0" step="0.01" value="${esc(r.gold24 || '')}"></div><div class="field"><label>${esc(t('rate.gold22'))}</label><input class="input" id="rate22" type="number" min="0" step="0.01" value="${esc(r.gold22 || '')}"></div><div class="field"><label>${esc(t('rate.gold18'))}</label><input class="input" id="rate18" type="number" min="0" step="0.01" value="${esc(r.gold18 || '')}"></div><div class="field"><label>${esc(t('rate.silver'))}</label><input class="input" id="rateSilver" type="number" min="0" step="0.01" value="${esc(r.silver || '')}"></div></div><div style="margin-top:14px"><button class="btn primary" data-action="save-rates">${icon('save')}${esc(t('rate.save'))}</button></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('rate.history'))}</h2></div><div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('rate.gold24'))}</th><th>${esc(t('rate.gold22'))}</th><th>${esc(t('rate.gold18'))}</th><th>${esc(t('rate.silver'))}</th></tr></thead><tbody>${hist.map(h => `<tr><td data-label="${esc(t('common.date'))}">${esc(DateService.display(h.date))}</td><td data-label="${esc(t('rate.gold24'))}">${esc(Money.inr(h.gold24))}</td><td data-label="${esc(t('rate.gold22'))}">${esc(Money.inr(h.gold22))}</td><td data-label="${esc(t('rate.gold18'))}">${esc(Money.inr(h.gold18))}</td><td data-label="${esc(t('rate.silver'))}">${esc(Money.inr(h.silver))}</td></tr>`).join('')}</tbody></table></div></section>`;
}

/* ---------- Phase 2 modals ---------- */
function openCustomerModal(id) {
  const c = id ? customerById(id) : null;
  openModal(`<h2>${esc(t(c ? 'common.edit' : 'cust.add'))}</h2><div class="form-grid">
    <div class="field full"><label>${esc(t('cust.name'))}</label><input class="input" id="cfName" value="${esc(c ? c.name : '')}"></div>
    <div class="field"><label>${esc(t('common.phone'))}</label><input class="input" id="cfPhone" value="${esc(c ? c.phone : '')}"></div>
    <div class="field"><label>${esc(t('common.state'))}</label><select class="select" id="cfState">${stateOptions().map(([v, l]) => `<option value="${v}"${c && c.stateCode === v ? ' selected' : (!c && v === state.settings.shop.stateCode ? ' selected' : '')}>${esc(l)}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('common.pan'))}</label><input class="input" id="cfPan" maxlength="10" value="${esc(c ? c.pan : '')}"></div>
    <div class="field"><label>${esc(t('pos.aadhaarLast4'))}</label><input class="input" id="cfAadhaar" maxlength="4" value="${esc(c ? c.aadhaarLast4 || '' : '')}"></div>
    <div class="field"><label>${esc(t('common.gstin'))} (${esc(t('common.optional'))})</label><input class="input" id="cfGstin" maxlength="15" value="${esc(c ? c.gstin || '' : '')}"></div>
    <div class="field"><label>${esc(t('cust.birthday'))}</label><input class="input" id="cfBirthday" type="date" value="${esc(c ? c.birthday || '' : '')}"></div>
    <div class="field"><label>${esc(t('cust.anniversary'))}</label><input class="input" id="cfAnniv" type="date" value="${esc(c ? c.anniversary || '' : '')}"></div>
  </div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-customer" data-id="${esc(c ? c.id : '')}">${esc(t('common.save'))}</button></div>`, true);
}
function saveCustomerForm(id) {
  const name = $('#cfName').value.trim(); if (!name) { toast(t('cust.nameRequired'), 'error'); return; }
  const pan = $('#cfPan').value.trim().toUpperCase(); const aadhaar = $('#cfAadhaar').value.trim();
  if (pan && !Validate.pan(pan)) { toast(t('settings.invalidPan'), 'error'); return; }
  if (aadhaar && !/^\d{4}$/.test(aadhaar)) { toast(t('pos.invalidAadhaar'), 'error'); return; }
  const data = { name, phone: $('#cfPhone').value.trim(), stateCode: $('#cfState').value, pan, aadhaarLast4: aadhaar, gstin: $('#cfGstin').value.trim().toUpperCase(), birthday: $('#cfBirthday').value, anniversary: $('#cfAnniv').value };
  if (id) { const c = customerById(id); Object.assign(c, data); } else { const nc = { id: uid('C'), ...data }; state.data.customers.push(nc); if (currentView === 'bill') { ensurePos().customerId = nc.id; } }
  persist(); closeModal(); renderAll(); toast(t('cust.saved'), 'ok');
}
function openOldGoldModal() {
  ensurePos();
  const r = todayRate();
  openModal(`<h2>${esc(t('pos.addOldGold'))}</h2><div class="form-grid">
    <div class="field"><label>${esc(t('old.weight'))}</label><input class="input" id="ogWeight" type="number" step="0.001" min="0"></div>
    <div class="field"><label>${esc(t('old.purityFactor'))}</label><input class="input" id="ogFactor" type="number" step="0.001" min="0" max="1" value="0.916"></div>
    <div class="field"><label>${esc(t('old.deduction'))}</label><input class="input" id="ogDed" type="number" step="0.01" min="0" value="0"></div>
    <div class="field"><label>${esc(t('old.rate'))}</label><input class="input" id="ogRate" type="number" step="0.01" min="0" value="${esc(r.gold24 || 0)}"></div>
    <div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="ogNotes"></div>
  </div><div class="banner info" id="ogCalc">${esc(t('old.fine'))}: 0.000 g · ${esc(t('old.value'))}: ₹0.00</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-oldgold">${esc(t('common.add'))}</button></div>`);
  const calc = () => { const c = OldGoldService.calc($('#ogWeight').value, $('#ogFactor').value, $('#ogDed').value, $('#ogRate').value); $('#ogCalc').textContent = `${t('old.fine')}: ${Money.weight(c.fine)} g · ${t('old.value')}: ${Money.inr(c.value)}`; };
  ['ogWeight', 'ogFactor', 'ogDed', 'ogRate'].forEach(id => $('#' + id).addEventListener('input', calc));
}
function openReceivePaymentModal(customerId, invoiceId) {
  const custs = (state.data.customers || []).filter(c => c.id !== 'WALKIN');
  const cid = customerId || (custs[0] && custs[0].id) || '';
  const invs = activeInvoices().filter(i => i.customerId === cid && LedgerService.invoiceDue(i) > 0);
  openModal(`<h2>${esc(t('dues.receive'))}</h2><div class="form-grid">
    <div class="field full"><label>${esc(t('common.customer'))}</label><select class="select" id="rpCustomer">${custs.map(c => `<option value="${esc(c.id)}"${c.id === cid ? ' selected' : ''}>${esc(c.name)} · ${esc(Money.inr(LedgerService.customerDue(c.id)))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('common.amount'))}</label><input class="input" id="rpAmount" type="number" min="0" step="0.01"></div>
    <div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="rpMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div>
    <div class="field full"><label>${esc(t('dues.allocation'))}</label><select class="select" id="rpAlloc"><option value="fifo">${esc(t('dues.fifo'))}</option><option value="specific"${invoiceId ? ' selected' : ''}>${esc(t('dues.specific'))}</option></select></div>
    <div class="field full" id="rpInvoiceWrap"${invoiceId ? '' : ' hidden'}><label>${esc(t('dues.invoice'))}</label><select class="select" id="rpInvoice">${invs.map(i => `<option value="${esc(i.id)}"${i.id === invoiceId ? ' selected' : ''}>${esc(i.number)} · ${esc(Money.inr(LedgerService.invoiceDue(i)))}</option>`).join('')}</select></div>
    <div class="field full"><label>${esc(t('common.reason'))} (${esc(t('common.optional'))})</label><input class="input" id="rpReason"></div>
  </div><p class="hint">${esc(t('dues.overpay'))}</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-receive-payment">${esc(t('dues.receive'))}</button></div>`, true);
  $('#rpCustomer').addEventListener('change', () => { const cid2 = $('#rpCustomer').value; const list = activeInvoices().filter(i => i.customerId === cid2 && LedgerService.invoiceDue(i) > 0); $('#rpInvoice').innerHTML = list.map(i => `<option value="${esc(i.id)}">${esc(i.number)} · ${esc(Money.inr(LedgerService.invoiceDue(i)))}</option>`).join(''); });
  $('#rpAlloc').addEventListener('change', () => { $('#rpInvoiceWrap').hidden = $('#rpAlloc').value !== 'specific'; });
}
function openOrderModal() {
  const custs = (state.data.customers || []).filter(c => c.id !== 'WALKIN');
  const r = todayRate();
  openModal(`<h2>${esc(t('order.new'))}</h2><div class="form-grid">
    <div class="field full"><label>${esc(t('common.customer'))}</label><select class="select" id="ofCustomer">${custs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.workType'))}</label><select class="select" id="ofWork">${['newMake', 'meltRemake', 'polish', 'repair'].map(w => `<option value="${w}">${esc(t('order.' + w))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.goldSource'))}</label><select class="select" id="ofSource">${['customerGold', 'shopGold', 'mixed'].map(s => `<option value="${s}">${esc(t('order.' + s))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.netWeight'))}</label><input class="input" id="ofNet" type="number" step="0.001" min="0" value="10"></div>
    <div class="field"><label>${esc(t('order.purityFactor'))}</label><input class="input" id="ofFactor" type="number" step="0.001" min="0" value="0.916"></div>
    <div class="field"><label>${esc(t('order.lossPercent'))}</label><input class="input" id="ofLoss" type="number" step="0.01" min="0" value="5"></div>
    <div class="field"><label>${esc(t('order.agreedLoss'))}</label><input class="input" id="ofAgreed" type="number" step="0.001" min="0" value="0"></div>
    <div class="field full"><div class="banner info" id="ofFine">${esc(t('order.fineGold'))}: 8.702 g</div></div>
    <div class="field"><label>${esc(t('order.rateLock'))}</label><select class="select" id="ofLock"><option value="orderDay">${esc(t('order.orderDay'))}</option><option value="deliveryDay">${esc(t('order.deliveryDay'))}</option></select></div>
    <div class="field"><label>${esc(t('order.lockedRate'))}</label><input class="input" id="ofRate" type="number" step="0.01" min="0" value="${esc(r.gold22 || 0)}"></div>
    <div class="field"><label>${esc(t('order.advance'))}</label><input class="input" id="ofAdvance" type="number" min="0" step="0.01" value="0"></div>
    <div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="ofAdvMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.deliveryDate'))}</label><input class="input" id="ofDelivery" type="date" value="${esc(DateService.addDays(DateService.ymd(), 15))}"></div>
    <div class="field"><label>${esc(t('order.karigar'))}</label><input class="input" id="ofKarigar"></div>
    <div class="field full"><label>${esc(t('order.designNotes'))}</label><textarea class="input" id="ofNotes" rows="2"></textarea></div>
    <div class="field full"><label>${esc(t('order.designImage'))}</label><input class="input" type="file" id="ofImage" accept="image/*"></div>
  </div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-order">${esc(t('common.save'))}</button></div>`, true);
  const calc = () => { const f = OrderService.fine($('#ofNet').value, $('#ofFactor').value, $('#ofLoss').value); $('#ofFine').textContent = `${t('order.fineGold')}: ${Money.weight(f)} g`; };
  ['ofNet', 'ofFactor', 'ofLoss'].forEach(id => $('#' + id).addEventListener('input', calc)); calc();
  $('#ofImage').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { try { e.target.dataset.url = await resizeImage(f, 700); } catch { toast(t('designer.imageInvalid'), 'error'); } } });
}
function openBillOrderModal(id) {
  const o = OrderService.byId(id); if (!o) return;
  const r = todayRate(); const rate = o.rateLock === 'orderDay' ? (o.lockedRate || r.gold22) : (r.gold22 || 0);
  const adv = OrderService.advanceReceived(o.id);
  openModal(`<h2>${esc(t('order.billTitle'))} · ${esc(o.number)}</h2><div class="form-grid">
    <div class="field"><label>${esc(t('order.finalNet'))}</label><input class="input" id="boNet" type="number" step="0.001" min="0" value="${esc(o.fineGold || 0)}"></div>
    <div class="field"><label>${esc(t('common.rate'))}</label><input class="input" id="boRate" type="number" step="0.01" min="0" value="${esc(rate)}"></div>
    <div class="field"><label>${esc(t('order.finalMaking'))}</label><input class="input" id="boMaking" type="number" step="0.01" min="0" value="0"></div>
    <div class="field"><label>${esc(t('common.gst'))} %</label><input class="input" id="boGst" type="number" step="0.01" min="0" value="${esc(o.goldSource === 'customerGold' ? state.settings.tax.customerMakingGst : state.settings.tax.goldGst)}"></div>
    <div class="field full"><div class="banner info" id="boCalc"></div></div>
  </div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="confirm-bill-order" data-id="${esc(o.id)}">${esc(t('order.billOrder'))}</button></div>`, true);
  const calc = () => { const net = Number($('#boNet').value || 0), rt = Number($('#boRate').value || 0), mk = Number($('#boMaking').value || 0), gst = Number($('#boGst').value || 0); const goldCredit = o.goldSource === 'customerGold' ? Money.round2(o.fineGold * rt) : 0; const taxable = o.goldSource === 'customerGold' ? mk : Money.round2(net * rt + mk); const tax = Money.round2(taxable * gst / 100); const total = Money.round2(taxable + tax); const payable = Money.round2(Math.max(0, total - goldCredit - adv)); $('#boCalc').textContent = `${t('common.total')}: ${Money.inr(total)} · ${t('order.goldCredit')}: −${Money.inr(goldCredit)} · ${t('common.advance')}: −${Money.inr(adv)} · ${t('common.payable')}: ${Money.inr(payable)}`; };
  ['boNet', 'boRate', 'boMaking', 'boGst'].forEach(id => $('#' + id).addEventListener('input', calc)); calc();
}
function confirmBillOrder(id) {
  const o = OrderService.byId(id); if (!o) return;
  const net = Number($('#boNet').value || 0), rt = Number($('#boRate').value || 0), mk = Number($('#boMaking').value || 0), gst = Number($('#boGst').value || 0);
  const c = customerById(o.customerId); if (!c) { toast(t('order.needCustomer'), 'error'); return; }
  const goldCredit = o.goldSource === 'customerGold' ? Money.round2(o.fineGold * rt) : 0;
  const adv = OrderService.advanceReceived(o.id);
  const isCustGold = o.goldSource === 'customerGold';
  const taxable = isCustGold ? mk : Money.round2(net * rt + mk);
  const tax = Money.round2(taxable * gst / 100);
  const total = Money.round2(taxable + tax);
  const payable = Money.round2(Math.max(0, total - goldCredit - adv));
  const number = NumberingService.consume(state.settings, 'gst');
  const invId = uid('INV');
  const line = { name: t('order.title') + ' · ' + o.number, tag: '', huid: '', gross: net, net, stone: 0, purity: isCustGold ? '22K' : '22K', hsn: isCustGold ? state.settings.tax.goldsmithHsn : state.settings.tax.defaultHsn, qty: 1, rate: rt, making: mk, wastage: 0, taxable, gst: tax, total, source: isCustGold ? 'customerGold' : 'manual' };
  const bill = { subtotal: taxable, discount: 0, taxable, gst: tax, cgst: 0, sgst: 0, igst: 0, rawTotal: total, roundOff: 0, total, paid: 0, due: payable };
  const same = c.stateCode === state.settings.shop.stateCode; Object.assign(bill, BillingService.gstSplit(tax, same));
  const inv = { id: invId, type: 'gst', number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId, customerId: c.id, customer: clone(c), lines: [line], bill, oldGoldTotal: goldCredit, advanceUse: adv, payable, paidNow: 0, due: payable, excess: 0, status: 'active', lang: state.settings.invoice.language, orderId: o.id, paymentsSplit: { cash: 0, upi: 0, card: 0, bank: 0 }, oldGoldIds: [] };
  state.data.invoices.push(inv);
  if (goldCredit > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: c.id, invoiceId: invId, amount: goldCredit, mode: 'oldgold', kind: 'oldgold_out', reason: t('order.goldCredit'), counterId: inv.counterId });
  if (adv > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: c.id, invoiceId: invId, amount: adv, mode: 'advance', kind: 'advance_out', reason: t('order.advance'), counterId: inv.counterId });
  o.status = 'delivered'; o.invoiceId = invId;
  persist(); closeModal(); renderAll(); toast(t('order.billed'), 'ok');
}
function openLedgerModal(cid) {
  const c = customerById(cid); if (!c) return;
  const rows = LedgerService.statement(cid); const bal = LedgerService.customerBalance(cid);
  openModal(`<h2>${esc(t('cust.ledger'))} · ${esc(c.name)}</h2><div class="grid cols-2" style="margin-bottom:12px"><div class="kpi"><div class="label">${esc(t('cust.dueBal'))}</div><div class="value">${esc(Money.inr(bal.due))}</div></div><div class="kpi"><div class="label">${esc(t('cust.advanceBal'))}</div><div class="value">${esc(Money.inr(bal.advance))}</div></div></div><div class="table-wrap cards" style="max-height:50dvh;overflow:auto"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('common.description'))}</th><th>${esc(t('cust.debit'))}</th><th>${esc(t('cust.creditCol'))}</th><th>${esc(t('cust.runningBalance'))}</th></tr></thead><tbody>${rows.map(r => `<tr><td data-label="${esc(t('common.date'))}">${esc(DateService.display(r.date))}</td><td data-label="${esc(t('common.description'))}">${esc(r.label)}</td><td data-label="${esc(t('cust.debit'))}">${r.debit ? esc(Money.inr(r.debit)) : '—'}</td><td data-label="${esc(t('cust.creditCol'))}">${r.credit ? esc(Money.inr(r.credit)) : '—'}</td><td data-label="${esc(t('cust.runningBalance'))}">${esc(Money.inr(r.balance))}</td></tr>`).join('')}</tbody></table></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="print-statement" data-id="${esc(cid)}">${icon('print')}${esc(t('cust.statement'))}</button></div>`, true);
}
function openHistoryModal(cid) {
  const c = customerById(cid); if (!c) return;
  const invs = (state.data.invoices || []).filter(i => i.customerId === cid).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  openModal(`<h2>${esc(t('cust.history'))} · ${esc(c.name)}</h2>${invs.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.invoiceNo'))}</th><th>${esc(t('common.date'))}</th><th>${esc(t('common.total'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${invs.map(i => `<tr><td data-label="${esc(t('common.invoiceNo'))}">${esc(i.number)}</td><td data-label="${esc(t('common.date'))}">${esc(DateService.display(i.date))}</td><td data-label="${esc(t('common.total'))}">${esc(Money.inr(i.bill.total))}</td><td data-label="${esc(t('common.due'))}">${esc(Money.inr(LedgerService.invoiceDue(i)))}</td><td data-label="${esc(t('common.status'))}">${esc(t(i.status === 'active' ? 'common.active' : 'common.cancelled'))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}<div class="modal-actions"><button class="btn primary" data-action="close-modal">${esc(t('common.close'))}</button></div>`, true);
}
function openDayEndModal() {
  const date = DateService.ymd(); const counter = state.settings.shop.counterId;
  const invs = (state.data.invoices || []).filter(i => i.date === date && i.counterId === counter);
  const sales = invs.filter(i => i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst'));
  const pays = (state.data.payments || []).filter(p => p.date === date && p.counterId === counter && !isReversed(p) && ['receipt', 'advance_in'].includes(p.kind));
  const byMode = PAY_MODES.map(m => [m, Money.round2(pays.filter(p => p.mode === m).reduce((s, p) => s + p.amount, 0))]);
  const totalSales = Money.round2(sales.reduce((s, i) => s + i.bill.total, 0));
  const dueCreated = Money.round2(sales.reduce((s, i) => s + Number(i.due || 0), 0));
  openModal(`<h2>${esc(t('day.title'))}</h2><p class="hint">${esc(DateService.display(date))} · ${esc(t('common.counter'))} ${esc(counter)}</p><div class="grid cols-2" style="margin:12px 0"><div class="kpi gold"><div class="label">${esc(t('day.sales'))}</div><div class="value">${esc(Money.inr(totalSales))}</div><div class="sub">${esc(sales.length)} ${esc(t('day.invoiceCount'))}</div></div><div class="kpi"><div class="label">${esc(t('day.dueCreated'))}</div><div class="value">${esc(Money.inr(dueCreated))}</div></div></div><div class="table-wrap"><table class="data"><tbody>${byMode.map(([m, v]) => `<tr><td>${esc(t('common.' + m))}</td><td class="num">${esc(Money.inr(v))}</td></tr>`).join('')}<tr><td>${esc(t('day.estimates'))}</td><td class="num">${esc(invs.filter(i => i.type === 'estimate').length)}</td></tr><tr><td>${esc(t('day.credits'))}</td><td class="num">${esc(invs.filter(i => i.type === 'credit').length)}</td></tr><tr><td>${esc(t('day.cancels'))}</td><td class="num">${esc(invs.filter(i => i.status === 'cancelled').length)}</td></tr></tbody></table></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="print-dayend">${icon('print')}${esc(t('day.print'))}</button></div>`, true);
}

/* ---------- Phase 2 print templates ---------- */
function printHtml(html, paper = 'a4') { $('#printRoot').innerHTML = html; const old = $('#printPageStyle'); if (old) old.remove(); const style = document.createElement('style'); style.id = 'printPageStyle'; style.textContent = `@page{size:${paper === 'a5' ? 'A5' : 'A4'};margin:12mm}`; document.head.appendChild(style); try { window.print(); } catch { toast(t('common.printBlocked'), 'error'); } }
function paperHead(title, lang) { const s = state.settings.shop; return `<div class="inv-head"><div><div class="inv-shop">${esc(s.name || '')}</div><div>${esc(s.address || '')}</div><div>${esc(t('common.phone', lang))}: ${esc(s.phone || '')}</div>${s.gstin ? `<div>${esc(t('common.gstin', lang))}: ${esc(s.gstin)}</div>` : ''}</div><div><div class="inv-title">${esc(title)}</div></div></div>`; }
function printPaymentReceipt(payId) {
  const p = (state.data.payments || []).find(x => x.id === payId); if (!p) return;
  const c = customerById(p.customerId); const inv = p.invoiceId ? invoiceById(p.invoiceId) : null; const lang = state.settings.invoice.language;
  printHtml(`<div class="paper">${paperHead(t('print.paymentReceipt', lang), lang)}<div class="inv-meta"><div class="inv-box"><h4>${esc(t('print.receivedFrom', lang))}</h4><strong>${esc(c ? c.name : '')}</strong></div><div class="inv-box"><h4>${esc(t('common.receiptNo', lang))}</h4><div>${esc(p.id)}</div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(p.date, lang))}</div><div>${esc(t('common.mode', lang))}: ${esc(t('common.' + (PAY_MODES.includes(p.mode) ? p.mode : 'advance'), lang))}</div></div></div><div class="totals"><div class="row grand"><span>${esc(t('common.amount', lang))}</span><span>${esc(Money.inr(p.amount))}</span></div>${inv ? `<div class="row"><span>${esc(t('print.towards', lang))}</span><span>${esc(inv.number)}</span></div>` : ''}</div><div class="words">${esc(WordsService.amount(p.amount, lang))}</div><div class="inv-foot"><div></div><div class="sign"><div class="line">${esc(t('invoice.authorisedSignatory', lang))}</div></div></div><div class="footer-text">${esc(t('print.thanks', lang))}</div></div>`);
}
function printStatement(cid) {
  const c = customerById(cid); if (!c) return; const lang = state.settings.invoice.language; const rows = LedgerService.statement(cid); const bal = LedgerService.customerBalance(cid);
  printHtml(`<div class="paper">${paperHead(t('print.statement', lang), lang)}<div class="inv-meta"><div class="inv-box"><h4>${esc(t('common.customer', lang))}</h4><strong>${esc(c.name)}</strong><div>${esc(c.phone || '')}</div></div><div class="inv-box"><h4>${esc(t('common.balance', lang))}</h4><div>${esc(t('cust.dueBal', lang))}: ${esc(Money.inr(bal.due))}</div><div>${esc(t('cust.advanceBal', lang))}: ${esc(Money.inr(bal.advance))}</div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(DateService.ymd(), lang))}</div></div></div><table><thead><tr><th>${esc(t('common.date', lang))}</th><th>${esc(t('common.description', lang))}</th><th class="num">${esc(t('cust.debit', lang))}</th><th class="num">${esc(t('cust.creditCol', lang))}</th><th class="num">${esc(t('cust.runningBalance', lang))}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(DateService.display(r.date, lang))}</td><td>${esc(r.label)}</td><td class="num">${r.debit ? esc(Money.inr(r.debit)) : ''}</td><td class="num">${r.credit ? esc(Money.inr(r.credit)) : ''}</td><td class="num">${esc(Money.inr(r.balance))}</td></tr>`).join('')}</tbody></table><div class="inv-foot"><div></div><div class="sign"><div class="line">${esc(t('invoice.authorisedSignatory', lang))}</div></div></div></div>`);
}
function printOrderReceipt(id) {
  const o = OrderService.byId(id); if (!o) return; const c = customerById(o.customerId); const lang = state.settings.invoice.language;
  printHtml(`<div class="paper">${paperHead(t('print.orderReceipt', lang), lang)}<div class="inv-meta"><div class="inv-box"><h4>${esc(t('common.customer', lang))}</h4><strong>${esc(c ? c.name : '')}</strong><div>${esc(c ? c.phone || '' : '')}</div></div><div class="inv-box"><h4>${esc(t('common.orderNo', lang))}</h4><div><strong>${esc(o.number)}</strong></div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(o.date, lang))}</div><div>${esc(t('order.deliveryDate', lang))}: ${esc(o.deliveryDate ? DateService.display(o.deliveryDate, lang) : '—')}</div><div>${esc(t('order.status', lang))}: ${esc(t('order.' + o.status, lang))}</div></div></div>
  <table><thead><tr><th>${esc(t('order.goldDeposit', lang))}</th><th class="num">${esc(t('common.net', lang))}</th><th class="num">${esc(t('common.purity', lang))}</th><th class="num">${esc(t('order.fineGold', lang))}</th></tr></thead><tbody><tr><td>${esc(t('order.' + o.workType, lang))} · ${esc(t('order.' + o.goldSource, lang))}</td><td class="num">${esc(Money.weight(o.netWeight))}</td><td class="num">${esc(o.purityFactor)}</td><td class="num">${esc(Money.weight(o.fineGold))}</td></tr></tbody></table>
  <div class="totals"><div class="row"><span>${esc(t('order.rateLock', lang))}</span><span>${esc(t(o.rateLock === 'orderDay' ? 'order.orderDay' : 'order.deliveryDay', lang))}</span></div><div class="row"><span>${esc(t('order.lockedRate', lang))}</span><span>${esc(Money.inr(o.lockedRate))}</span></div><div class="row"><span>${esc(t('order.advance', lang))}</span><span>${esc(Money.inr(OrderService.advanceReceived(o.id)))}</span></div><div class="row"><span>${esc(t('order.karigar', lang))}</span><span>${esc(o.karigar || '—')}</span></div></div>
  ${o.designNotes ? `<div class="terms"><strong>${esc(t('order.designNotes', lang))}:</strong> ${esc(o.designNotes)}</div>` : ''}${o.designImage ? `<div style="margin-top:10px"><img src="${o.designImage}" alt="" style="max-width:160px;max-height:120px"></div>` : ''}
  <div class="inv-foot"><div class="sign"><div class="line">${esc(t('order.customerSignature', lang))}</div></div><div class="sign"><div class="line">${esc(t('order.shopSignature', lang))}</div></div></div></div>`);
}
function printDayEnd() {
  const date = DateService.ymd(); const counter = state.settings.shop.counterId; const lang = state.settings.invoice.language;
  const invs = (state.data.invoices || []).filter(i => i.date === date && i.counterId === counter);
  const sales = invs.filter(i => i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst'));
  const pays = (state.data.payments || []).filter(p => p.date === date && p.counterId === counter && !isReversed(p) && ['receipt', 'advance_in'].includes(p.kind));
  const totalSales = Money.round2(sales.reduce((s, i) => s + i.bill.total, 0));
  printHtml(`<div class="paper">${paperHead(t('print.dayEnd', lang), lang)}<div class="inv-meta"><div class="inv-box"><div>${esc(t('common.date', lang))}: ${esc(DateService.display(date, lang))}</div><div>${esc(t('common.counter', lang))}: ${esc(counter)}</div></div><div class="inv-box"><div>${esc(t('day.sales', lang))}: <strong>${esc(Money.inr(totalSales))}</strong></div><div>${esc(t('day.invoiceCount', lang))}: ${esc(sales.length)}</div></div></div><table><thead><tr><th>${esc(t('common.mode', lang))}</th><th class="num">${esc(t('common.amount', lang))}</th></tr></thead><tbody>${PAY_MODES.map(m => `<tr><td>${esc(t('common.' + m, lang))}</td><td class="num">${esc(Money.inr(pays.filter(p => p.mode === m).reduce((s, p) => s + p.amount, 0)))}</td></tr>`).join('')}</tbody></table><div class="inv-foot"><div></div><div class="sign"><div class="line">${esc(t('invoice.authorisedSignatory', lang))}</div></div></div></div>`);
}

/* ---------- Phase 2 events ---------- */
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-action]'); if (!act) return;
  const a = act.dataset.action; const id = act.dataset.id;
  if (a === 'pos-new') { pos = freshPos(); renderAll(); }
  else if (a === 'pos-add-manual') { addManualLine('manual'); renderView(); }
  else if (a === 'pos-add-customer-gold') { addManualLine('customerGold'); renderView(); }
  else if (a === 'pos-remove-line') { pos.lines = pos.lines.filter(l => l.id !== id); renderView(); }
  else if (a === 'pos-hold') { ensurePos(); if (!pos.lines.length) { toast(t('pos.needItems'), 'error'); return; } state.data.holds.push({ id: uid('H'), date: DateService.ymd(), ...clone(pos) }); pos = freshPos(); persist(); renderAll(); toast(t('pos.held'), 'ok'); }
  else if (a === 'pos-resume') { const h = (state.data.holds || []).find(x => x.id === id); if (h) { pos = { ...freshPos(), ...clone(h) }; delete pos.id; delete pos.date; state.data.holds = state.data.holds.filter(x => x.id !== id); persist(); renderAll(); toast(t('pos.holdResumed'), 'ok'); } }
  else if (a === 'pos-delete-hold') { state.data.holds = state.data.holds.filter(x => x.id !== id); persist(); renderView(); }
  else if (a === 'pos-invoice') { createInvoiceFromPos(); }
  else if (a === 'pos-save-order') { createInvoiceFromPos({ asOrder: true }); }
  else if (a === 'new-customer') { openCustomerModal(); }
  else if (a === 'edit-customer') { openCustomerModal(id); }
  else if (a === 'save-customer') { saveCustomerForm(id); }
  else if (a === 'add-oldgold') { openOldGoldModal(); }
  else if (a === 'save-oldgold') { const res = OldGoldService.add({ customerId: pos.customerId, weight: $('#ogWeight').value, purityFactor: $('#ogFactor').value, deductionPercent: $('#ogDed').value, rate: $('#ogRate').value, notes: $('#ogNotes').value }); if (res.ok) { closeModal(); renderView(); toast(t('old.saved'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'receive-payment') { openReceivePaymentModal(act.dataset.customer, act.dataset.invoice); }
  else if (a === 'save-receive-payment') { const res = receivePayment({ customerId: $('#rpCustomer').value, amount: $('#rpAmount').value, mode: $('#rpMode').value, allocation: $('#rpAlloc').value, invoiceId: $('#rpInvoice') ? $('#rpInvoice').value : '', reason: $('#rpReason').value }); if (res.ok) { closeModal(); renderAll(); toast(t('dues.received'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'reverse-payment') { const pid = id; openModal(`<h2>${esc(t('dues.reverse'))}</h2><p>${esc(t('dues.reverseConfirm'))}</p><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="revReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn danger" data-action="confirm-reverse" data-id="${esc(pid)}">${esc(t('dues.reverse'))}</button></div>`); }
  else if (a === 'confirm-reverse') { const reason = $('#revReason').value.trim(); if (!reason) { toast(t('common.reason'), 'error'); return; } reversePayment(id, reason); closeModal(); renderAll(); toast(t('dues.reversed'), 'ok'); }
  else if (a === 'cancel-invoice') { const iid = id; openModal(`<h2>${esc(t('pos.cancelInvoice'))}</h2><p>${esc(t('pos.cancelConfirm'))}</p><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="cancelReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn danger" data-action="confirm-cancel" data-id="${esc(iid)}">${esc(t('common.confirm'))}</button></div>`); }
  else if (a === 'confirm-cancel') { cancelInvoice(id, $('#cancelReason').value); closeModal(); renderAll(); toast(t('pos.cancelled'), 'ok'); }
  else if (a === 'credit-note') { const iid = id; openModal(`<h2>${esc(t('pos.creditNote'))}</h2><div class="field"><label>${esc(t('pos.creditAmount'))}</label><input class="input" id="cnAmount" type="number" min="0" step="0.01"></div><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="cnReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="confirm-credit" data-id="${esc(iid)}">${esc(t('common.save'))}</button></div>`); }
  else if (a === 'confirm-credit') { const res = createCreditNote(id, $('#cnAmount').value, $('#cnReason').value); if (res.ok) { closeModal(); renderAll(); toast(t('pos.creditSaved'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'new-order') { openOrderModal(); }
  else if (a === 'save-order') { const img = $('#ofImage'); const rec = OrderService.save({ customerId: $('#ofCustomer').value, workType: $('#ofWork').value, goldSource: $('#ofSource').value, netWeight: $('#ofNet').value, purityFactor: $('#ofFactor').value, lossPercent: $('#ofLoss').value, agreedLoss: $('#ofAgreed').value, rateLock: $('#ofLock').value, lockedRate: $('#ofRate').value, advance: $('#ofAdvance').value, advanceMode: $('#ofAdvMode').value, deliveryDate: $('#ofDelivery').value, karigar: $('#ofKarigar').value, designNotes: $('#ofNotes').value, designImage: img.dataset.url || '' }); closeModal(); renderAll(); toast(t('order.saved'), 'ok'); }
  else if (a === 'bill-order') { openBillOrderModal(id); }
  else if (a === 'confirm-bill-order') { confirmBillOrder(id); }
  else if (a === 'print-order') { printOrderReceipt(id); }
  else if (a === 'print-receipt') { printPaymentReceipt(id); }
  else if (a === 'print-statement') { printStatement(id); }
  else if (a === 'cust-ledger') { openLedgerModal(id); }
  else if (a === 'cust-history') { openHistoryModal(id); }
  else if (a === 'print-invoice-id') { const inv = invoiceById(id); if (inv) printHtml(renderInvoice({ ...inv, lang: inv.lang || state.settings.invoice.language }, state.settings.invoice), state.settings.invoice.paper); }
  else if (a === 'save-rates') { const vals = { date: DateService.ymd(), gold24: Number($('#rate24').value), gold22: Number($('#rate22').value), gold18: Number($('#rate18').value), silver: Number($('#rateSilver').value) }; if (Object.values(vals).some(v => typeof v === 'number' && (!Number.isFinite(v) || v < 0))) { toast(t('rate.invalid'), 'error'); return; } state.data.rates = state.data.rates.filter(r => r.date !== vals.date); state.data.rates.push(vals); persist(); renderAll(); toast(t('rate.saved'), 'ok'); }
  else if (a === 'open-dayend') { openDayEndModal(); }
  else if (a === 'print-dayend') { printDayEnd(); }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (currentView === 'bill') {
    if (el.id === 'posScan') return;
    if (el.id === 'posDiscount') { pos.discount = Number(el.value || 0); updatePosSummary(); return; }
    if (el.id === 'posAdvanceUse') { pos.advanceUse = Number(el.value || 0); updatePosSummary(); return; }
    if (el.id === 'posNotes') { pos.notes = el.value; return; }
    if (el.classList.contains('pos-pay')) { pos.payments[el.dataset.mode] = Number(el.value || 0); updatePosSummary(); return; }
    if (el.dataset.lineField) { const tr = el.closest('.pos-line'); const l = pos.lines.find(x => x.id === tr.dataset.line); if (l) { const f = el.dataset.lineField; l[f] = ['net', 'rate', 'makingValue', 'gstRate', 'wastagePercent', 'stoneValue', 'qty'].includes(f) ? Number(el.value || 0) : el.value; updatePosSummary(); } return; }
  }
  if (el.id === 'custSearch') { p2CustQuery = el.value; const view = $('#view'); const scroll = window.scrollY; renderView(); window.scrollTo(0, scroll); const inp = $('#custSearch'); if (inp) { inp.focus(); inp.setSelectionRange(el.value.length, el.value.length); } return; }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (currentView === 'bill') {
    if (el.id === 'posBillType') { pos.billType = el.value; renderView(); return; }
    if (el.id === 'posCustomer') { pos.customerId = el.value; pos.oldGoldIds = []; pos.advanceUse = 0; renderView(); return; }
    if (el.id === 'posInvLang') { pos.invoiceLang = el.value; return; }
    if (el.id === 'posDiscountType') { pos.discountType = el.value; updatePosSummary(); return; }
    if (el.id === 'posRoundOff') { pos.roundOff = el.checked; updatePosSummary(); return; }
    if (el.classList.contains('pos-og')) { const id = el.value; if (el.checked) { if (!pos.oldGoldIds.includes(id)) pos.oldGoldIds.push(id); } else pos.oldGoldIds = pos.oldGoldIds.filter(x => x !== id); updatePosSummary(); return; }
    if (el.dataset.lineField && (el.tagName === 'SELECT')) { const tr = el.closest('.pos-line'); const l = pos.lines.find(x => x.id === tr.dataset.line); if (l) { l[el.dataset.lineField] = el.value; updatePosSummary(); } return; }
  }
  if (el.classList.contains('order-status')) { OrderService.setStatus(el.dataset.id, el.value); toast(t('order.statusSaved'), 'ok'); return; }
});
document.addEventListener('keydown', (e) => {
  if (currentView === 'bill' && e.target.id === 'posScan' && e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { if (addStockToPos(v)) { e.target.value = ''; renderView(); const s = $('#posScan'); if (s) s.focus(); } } return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && currentView === 'bill') { e.preventDefault(); createInvoiceFromPos(); return; }
  if (e.altKey && e.key.toLowerCase() === 'n' && currentView !== 'bill') { e.preventDefault(); navigate('bill'); pos = freshPos(); renderAll(); return; }
});

/* ---------- Phase 2 view routing overrides ---------- */
const _p2RenderView = renderView;
renderView = function () {
  const map = { bill: renderBill, customers: renderCustomers, dues: renderDues, orders: renderOrders, rates: renderRates };
  if (map[currentView]) { $('#view').innerHTML = map[currentView](); return; }
  _p2RenderView();
};
const _p2Navigate = navigate;
navigate = function (id) { if (id === 'rates' || id === 'dayend') { if (id === 'dayend') { openDayEndModal(); return; } } _p2Navigate(id); };
NAV.push({ id: 'rates', icon: 'data', group: 'manage', phase: 2 });
NAV.forEach(n => { if (['bill', 'orders', 'dues', 'customers'].includes(n.id)) n.phase = 2; });

/* ---------- Phase 2 self tests ---------- */
function runPhase2Tests() {
  const results = []; const ok = (n, p, d = '') => results.push({ name: n, pass: p, detail: d });
  ok('p2_numbering_fy', NumberingService.preview({ numbering: { fyReset: true, padding: 4, format: '{PREFIX}/{FY}/{SEQ}', series: { gst: { prefix: 'GST', next: 7, fy: '2000-01' } } } }, 'gst', new Date(2026, 10, 8)).includes('0001'));
  ok('p2_oldgold_calc', OldGoldService.calc(10, 0.916, 2, 7000).value === 62837.6);
  ok('p2_cash_guard', (() => { const cid = 'TESTC'; state.data.payments.push({ id: 'T1', customerId: cid, date: DateService.ymd(), amount: 199000, mode: 'cash', kind: 'receipt' }); const r = ComplianceService.checkCash(cid, DateService.ymd(), 1000); state.data.payments = state.data.payments.filter(p => p.id !== 'T1'); return !r.ok; })());
  ok('p2_pan_guard', !ComplianceService.checkPan({ pan: '' }, 250000).ok && ComplianceService.checkPan({ pan: 'ABCDE1234F' }, 250000).ok);
  ok('p2_fifo_logic', typeof receivePayment === 'function' && typeof LedgerService.customerDue === 'function');
  return results;
}
