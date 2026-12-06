/* =========================================================
   PHASE 3 + 4 — inventory, purchase, artisan, repair, scheme,
   reports, dashboard, users/audit, backup.  Added on top of P2.
   ========================================================= */
const P34_MODULES = ['overview','bill','orders','dues','stock','customers','rates','oldgold','suppliers','purchases','artisans','repairs','schemes','reports','users','audit','backup','settings','designer','data'];
const P34_ROLES = ['owner','manager','staff','accountant'];
const STOCK_CATS = ['bangle','chain','earring','ring','necklace','pendant','anklet','bracelet','bullion','other'];
const MAKING_TYPES = ['per_gram','fixed','percent'];
let p34StockQuery = '', p34StockCat = 'all', p34StockStatus = 'all';
let p34ReportTab = 'sales', p34ReportFrom = '', p34ReportTo = '', p34ReportMode = 'all', p34ReportCat = 'all', p34ReportCustomer = 'all', p34ReportCounter = 'all';
let p34AuditFilter = { module: 'all', action: 'all', user: 'all', q: '' };
let p34Session = null, p34LastActivity = Date.now(), p34LockTimer = null;
let p34ActiveAuditId = null;

function p34DefaultPermissions() {
  const all = {}; P34_MODULES.forEach(m => all[m] = { view: true, edit: true });
  const pick = (view, edit) => { const o = {}; P34_MODULES.forEach(m => o[m] = { view: view.includes(m), edit: edit.includes(m) }); return o; };
  return {
    owner: clone(all),
    manager: pick(P34_MODULES.filter(m => m !== 'users'), P34_MODULES.filter(m => !['users','settings','designer','data'].includes(m))),
    staff: pick(['overview','bill','orders','dues','stock','customers','rates','oldgold','repairs'], ['bill','orders','dues','stock','customers','oldgold','repairs']),
    accountant: pick(['overview','dues','customers','reports','suppliers','purchases','artisans','schemes','backup','audit'], ['dues','customers','suppliers','purchases','artisans','schemes','backup'])
  };
}
function p34DefaultCategories() {
  return STOCK_CATS.map(id => ({ id, makingType: 'per_gram', makingValue: id === 'bullion' ? 0 : 450, wastagePercent: id === 'bullion' ? 0 : 2, lowStock: 2 }));
}
function p34HashPin(pin, salt) { return checksum(String(salt || '') + ':' + String(pin || '')); }
function p34OwnerUser() { const salt = uid('SALT'); return { id: 'U-OWNER', name: 'Owner', role: 'owner', active: true, salt, pinHash: p34HashPin('1234', salt), createdAt: DateService.localStamp() }; }

const SnapshotStorage = {
  key: 'jewellery_pos_snapshots_v1',
  load() { try { const raw = window.localStorage.getItem(this.key); if (!raw) return { ok: true, data: [] }; const data = JSON.parse(raw); return Array.isArray(data) ? { ok: true, data } : { ok: false, error: 'corrupt' }; } catch (e) { return { ok: false, error: e && e.name === 'SecurityError' ? 'unavailable' : 'corrupt' }; } },
  save(list) { try { window.localStorage.setItem(this.key, JSON.stringify(list)); return { ok: true }; } catch (e) { return { ok: false, error: e && (e.name === 'QuotaExceededError' || e.code === 22) ? 'quota' : 'unavailable' }; } }
};
window.POSSnapshotStorage = SnapshotStorage;

const AuditService = {
  list() { return state.data.audit || []; },
  log(module, action, entityId, before, after) {
    const list = this.list(); const prev = list.length ? list[list.length - 1].hash : 'GENESIS';
    const entry = { id: uid('AUD'), ts: DateService.localStamp(), userId: p34Session ? p34Session.id : (state.settings.security.enabled ? 'SYSTEM' : 'U-OWNER'), userName: p34Session ? p34Session.name : 'Owner', module, action, entityId: entityId || '', before: before === undefined ? null : clone(before), after: after === undefined ? null : clone(after), prev };
    entry.hash = checksum(prev + JSON.stringify({ id: entry.id, ts: entry.ts, userId: entry.userId, module, action, entityId: entry.entityId, before: entry.before, after: entry.after }));
    list.push(entry); state.data.audit = list; return entry;
  },
  verify() { let prev = 'GENESIS'; for (const e of this.list()) { if (e.prev !== prev) return false; const h = checksum(prev + JSON.stringify({ id: e.id, ts: e.ts, userId: e.userId, module: e.module, action: e.action, entityId: e.entityId, before: e.before, after: e.after })); if (h !== e.hash) return false; prev = e.hash; } return true; }
};

const SecurityService = {
  users() { return state.data.users || []; },
  enabled() { return !!state.settings.security.enabled; },
  locked() { return this.enabled() && !p34Session; },
  currentUser() { if (p34Session) return this.users().find(u => u.id === p34Session.id) || null; return this.users().find(u => u.role === 'owner' && u.active) || null; },
  can(module, level = 'view') {
    if (!this.enabled()) return true;
    const u = this.currentUser(); if (!u || !u.active) return false;
    if (u.role === 'owner') return true;
    const p = ((state.settings.security.permissions || {})[u.role] || {})[module]; return !!(p && p[level]);
  },
  login(userId, pin) {
    const u = this.users().find(x => x.id === userId && x.active); if (!u) return { ok: false, msg: t('usr.pinInvalid') };
    if (p34HashPin(pin, u.salt) !== u.pinHash) return { ok: false, msg: t('usr.pinInvalid') };
    p34Session = { id: u.id, name: u.name, role: u.role }; p34LastActivity = Date.now(); AuditService.log('users', 'login', u.id, null, { name: u.name, role: u.role }); persist(); return { ok: true, user: u };
  },
  logout() { if (p34Session) AuditService.log('users', 'logout', p34Session.id, null, null); p34Session = null; persist(); renderAll(); },
  lock() { p34Session = null; renderAll(); },
  touch() { p34LastActivity = Date.now(); },
  startTimer() { if (p34LockTimer) clearInterval(p34LockTimer); p34LockTimer = setInterval(() => { if (!this.enabled() || !p34Session) return; const mins = Number(state.settings.security.autoLockMinutes || 0); if (mins > 0 && Date.now() - p34LastActivity >= mins * 60000) this.lock(); }, 15000); ['click','keydown','input','change'].forEach(ev => document.addEventListener(ev, () => this.touch(), true)); },
  saveUser(form, id) {
    const name = String(form.name || '').trim(); if (!name) return { ok: false, msg: t('common.required') };
    const role = P34_ROLES.includes(form.role) ? form.role : 'staff';
    const list = this.users();
    if (id) { const u = list.find(x => x.id === id); if (!u) return { ok: false, msg: t('common.invalid') }; const before = clone(u); if (u.role === 'owner' && role !== 'owner' && list.filter(x => x.role === 'owner' && x.active && x.id !== id).length === 0) return { ok: false, msg: t('usr.lastOwner') }; Object.assign(u, { name, role, active: form.active !== false }); if (form.pin) { if (!/^\d{4,6}$/.test(form.pin)) return { ok: false, msg: t('usr.pinRequired') }; u.salt = uid('SALT'); u.pinHash = p34HashPin(form.pin, u.salt); } AuditService.log('users', 'update', id, before, u); }
    else { if (form.pin && !/^\d{4,6}$/.test(form.pin)) return { ok: false, msg: t('usr.pinRequired') }; const salt = uid('SALT'); const u = { id: uid('U'), name, role, active: true, salt, pinHash: p34HashPin(form.pin || '1234', salt), createdAt: DateService.localStamp() }; list.push(u); AuditService.log('users', 'create', u.id, null, { name, role }); }
    persist(); return { ok: true };
  },
  saveMatrix(matrix) { state.settings.security.permissions = deepMerge(p34DefaultPermissions(), matrix); AuditService.log('users', 'update', 'permissions', null, state.settings.security.permissions); persist(); return true; }
};

const BackupService = {
  payload() { return { meta: clone(state.meta), settings: clone(state.settings), data: clone(state.data), ui: clone(state.ui) }; },
  checksumOf(obj) { return checksum(JSON.stringify({ settings: obj.settings, data: obj.data })); },
  list() { const r = SnapshotStorage.load(); return r.ok ? r.data : []; },
  create(reason) {
    const payload = this.payload(); const snap = { id: uid('SNAP'), ts: DateService.localStamp(), date: DateService.ymd(), reason: reason || 'manual', checksum: this.checksumOf(payload), payload };
    const list = this.list(); list.push(snap); const keep = Math.max(1, Number(state.settings.backup.keep || 7)); while (list.length > keep) list.shift();
    const r = SnapshotStorage.save(list); if (!r.ok) { toast(t('bak.storageError'), 'error'); return { ok: false, error: r.error }; }
    state.meta.lastSnapshotDate = snap.date; return { ok: true, snap };
  },
  autoDaily() { if (!state.settings.backup.auto) return; const today = DateService.ymd(); if (state.meta.lastSnapshotDate === today) return; const r = this.create('auto'); if (r.ok) { persist(); toast(t('bak.autoSaved'), 'info'); } },
  integrity(obj) { const ok = !!obj && !!obj.settings && !!obj.data && this.checksumOf(obj) === (obj.meta || {}).checksum; return { ok, checksum: obj && obj.meta ? obj.meta.checksum : '' }; },
  preview(snap) { const d = snap.payload.data || {}; return { ts: snap.ts, reason: snap.reason, checksum: snap.checksum, ok: this.integrity(snap.payload).ok, counts: { customers: (d.customers || []).length, stock: (d.stock || []).length, invoices: (d.invoices || []).length, payments: (d.payments || []).length, orders: (d.orders || []).length, purchases: (d.purchases || []).length, schemes: (d.schemeEnrolments || []).length } }; },
  restore(snap) {
    if (!this.integrity(snap.payload).ok) return { ok: false, msg: t('bak.checkBad') };
    this.create('pre-restore');
    const before = { invoices: (state.data.invoices || []).length, checksum: state.meta.checksum };
    state = deepMerge(freshState(false, state.settings.ui.language), snap.payload);
    state.settings = deepMerge(defaultSettings(), snap.payload.settings || {});
    ensurePhase34(); pos = null; draft = clone(state.settings); corruptRaw = '';
    AuditService.log('backup', 'restore', snap.id, before, { checksum: state.meta.checksum });
    persist(); renderAll(); return { ok: true };
  }
};

const InventoryService = {
  categories() { return state.settings.inventory.categories || p34DefaultCategories(); },
  cat(id) { return this.categories().find(c => c.id === id) || this.categories()[this.categories().length - 1] || { id: 'other', makingType: 'per_gram', makingValue: 0, wastagePercent: 0, lowStock: 2 }; },
  catLabel(id) { const key = 'cat.' + id; const v = t(key); return v === key ? id : v; },
  list() { return state.data.stock || []; },
  byTag(tag) { return this.list().find(s => String(s.tag).toLowerCase() === String(tag || '').trim().toLowerCase()) || null; },
  lowStock() { return this.categories().map(c => ({ ...c, count: this.list().filter(s => s.category === c.id && s.status === 'in_stock').length })).filter(c => c.count < Number(c.lowStock || 0)); },
  save(form, oldTag) {
    const tag = String(form.tag || '').trim().toUpperCase(); const name = String(form.name || '').trim();
    if (!tag) return { ok: false, msg: t('stock.tagRequired') };
    if (!name) return { ok: false, msg: t('stock.nameRequired') };
    const dup = this.byTag(tag); if (dup && dup.tag !== oldTag) return { ok: false, msg: t('stock.tagExists') };
    const cat = this.cat(form.category); const gross = Money.round3(form.gross || 0), net = Money.round3(form.net || 0), stone = Money.round3(form.stone || 0);
    if (gross < 0 || net < 0 || stone < 0 || net > gross + 0.0005) return { ok: false, msg: t('common.invalid') };
    const factor = Number(form.factor || 0); if (!(factor > 0 && factor <= 1)) return { ok: false, msg: t('common.invalid') };
    if (form.huid && !Validate.huid(form.huid)) return { ok: false, msg: t('common.invalid') };
    const rec = { tag, name, category: cat.id, gross, net, stone, purity: form.purity || '22K', factor, huid: String(form.huid || '').toUpperCase(), rate: Money.round2(form.rate || 0), making: { type: MAKING_TYPES.includes(form.makingType) ? form.makingType : cat.makingType, value: Money.round2(form.makingValue != null && form.makingValue !== '' ? form.makingValue : cat.makingValue) }, wastagePercent: Money.round2(form.wastagePercent != null && form.wastagePercent !== '' ? form.wastagePercent : cat.wastagePercent), cost: Money.round2(form.cost || 0), image: form.image || '', status: form.status || 'in_stock', soldInvoiceId: form.soldInvoiceId || '', purchaseId: form.purchaseId || '' };
    if (oldTag) { const i = this.list().findIndex(s => s.tag === oldTag); const before = clone(this.list()[i]); this.list()[i] = { ...this.list()[i], ...rec }; AuditService.log('stock', 'update', tag, before, this.list()[i]); }
    else { rec.status = 'in_stock'; this.list().push(rec); AuditService.log('stock', 'create', tag, null, rec); }
    persist(); return { ok: true, rec };
  },
  marketValue(s) { const r = todayRate(); const rate = s.purity === '22K' ? r.gold22 : s.purity === '18K' ? r.gold18 : s.purity === '24K' ? r.gold24 : s.purity === 'Silver' ? r.silver : (s.rate || 0); return Money.round2(Number(s.net || 0) * Number(rate || 0)); },
  valuation() { const rows = this.list().filter(s => s.status === 'in_stock'); return { count: rows.length, cost: Money.round2(rows.reduce((a, s) => a + Number(s.cost || 0), 0)), market: Money.round2(rows.reduce((a, s) => a + this.marketValue(s), 0)), rows }; },
  barcodeSvg(tag, opts = {}) { try { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); window.JsBarcode(svg, String(tag), { format: 'CODE128', displayValue: opts.displayValue !== false, height: opts.height || 38, width: opts.width || 1.4, margin: 4, fontSize: opts.fontSize || 12 }); return svg.outerHTML; } catch (e) { return ''; } },
  parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false; const s = String(text || '');
    for (let i = 0; i < s.length; i++) { const ch = s[i]; if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; } else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); if (row.some(c => c.trim() !== '')) rows.push(row); row = []; cur = ''; } else cur += ch; }
    row.push(cur); if (row.some(c => c.trim() !== '')) rows.push(row); return rows;
  },
  importCsv(text) {
    const rows = this.parseCsv(text); if (!rows.length) return { ok: false, msg: t('stock.csvEmpty'), errors: [] };
    const head = rows[0].map(h => h.trim()); const need = ['tag','name','category','gross','net','stone','purity','factor','huid','rate','makingType','makingValue','wastagePercent','cost'];
    const idx = {}; need.forEach(k => idx[k] = head.indexOf(k)); if (idx.tag < 0 || idx.name < 0) return { ok: false, msg: t('stock.csvInvalid'), errors: ['header'] };
    const errors = [], recs = [], seen = new Set();
    rows.slice(1).forEach((r, n) => {
      const get = k => idx[k] >= 0 ? String(r[idx[k]] || '').trim() : '';
      const tag = get('tag').toUpperCase(); if (!tag) { errors.push('row ' + (n + 2) + ': tag'); return; }
      if (seen.has(tag) || this.byTag(tag)) { errors.push('row ' + (n + 2) + ': dup ' + tag); return; }
      const num = k => Number(get(k) || 0); const factor = num('factor') || 0.916;
      if (!(num('net') >= 0) || !(factor > 0 && factor <= 1) || (get('huid') && !Validate.huid(get('huid')))) { errors.push('row ' + (n + 2) + ': invalid'); return; }
      seen.add(tag); const cat = this.cat(get('category') || 'other');
      recs.push({ tag, name: get('name') || tag, category: cat.id, gross: Money.round3(num('gross') || num('net')), net: Money.round3(num('net')), stone: Money.round3(num('stone')), purity: get('purity') || '22K', factor, huid: get('huid').toUpperCase(), rate: Money.round2(num('rate')), making: { type: MAKING_TYPES.includes(get('makingType')) ? get('makingType') : cat.makingType, value: Money.round2(num('makingValue')) }, wastagePercent: Money.round2(num('wastagePercent')), cost: Money.round2(num('cost')), image: '', status: 'in_stock', soldInvoiceId: '', purchaseId: '' });
    });
    if (errors.length) return { ok: false, msg: t('stock.csvInvalid'), errors };
    recs.forEach(rec => { this.list().push(rec); AuditService.log('stock', 'create', rec.tag, null, rec); });
    persist(); return { ok: true, count: recs.length };
  },
  exportCsv() { const head = ['tag','name','category','gross','net','stone','purity','factor','huid','rate','makingType','makingValue','wastagePercent','cost','status']; const q = v => '"' + String(v ?? '').replaceAll('"', '""') + '"'; return [head.join(',')].concat(this.list().map(s => [s.tag, s.name, s.category, s.gross, s.net, s.stone, s.purity, s.factor, s.huid, s.rate, (s.making || {}).type, (s.making || {}).value, s.wastagePercent, s.cost, s.status].map(q).join(','))).join('\n'); },
  startAudit() { const a = { id: uid('AUDIT'), number: NumberingService.consume(state.settings, 'purchase'), date: DateService.ymd(), startedAt: DateService.localStamp(), status: 'open', scans: {}, counterId: state.settings.shop.counterId }; state.data.stockAudits.push(a); p34ActiveAuditId = a.id; AuditService.log('stock', 'create', a.id, null, { status: 'open' }); persist(); return a; },
  activeAudit() { return (state.data.stockAudits || []).find(a => a.id === p34ActiveAuditId && a.status === 'open') || (state.data.stockAudits || []).find(a => a.status === 'open') || null; },
  scanAudit(tag) { const a = this.activeAudit(); if (!a) return { ok: false, msg: t('stock.auditNone') }; const key = String(tag || '').trim().toUpperCase(); if (!key) return { ok: false, msg: t('stock.tagRequired') }; a.scans[key] = (a.scans[key] || 0) + 1; persist(); return { ok: true, tag: key, count: a.scans[key] }; },
  finishAudit() { const a = this.activeAudit(); if (!a) return { ok: false, msg: t('stock.auditNone') }; const expected = this.list().filter(s => s.status === 'in_stock').map(s => s.tag); const rows = []; const tags = new Set([...expected, ...Object.keys(a.scans)]); tags.forEach(tag => { const exp = expected.includes(tag) ? 1 : 0; const scan = a.scans[tag] || 0; rows.push({ tag, expected: exp, scanned: scan, diff: scan - exp, kind: scan < exp ? 'short' : scan > exp ? 'excess' : 'ok' }); }); a.status = 'closed'; a.finishedAt = DateService.localStamp(); a.rows = rows; AuditService.log('stock', 'update', a.id, { status: 'open' }, { status: 'closed', short: rows.filter(r => r.kind === 'short').length, excess: rows.filter(r => r.kind === 'excess').length }); persist(); return { ok: true, audit: a, rows }; }
};

const SupplierService = {
  list() { return state.data.suppliers || []; },
  byId(id) { return this.list().find(s => s.id === id) || null; },
  save(form, id) { const name = String(form.name || '').trim(); if (!name) return { ok: false, msg: t('sup.nameRequired') }; if (form.gstin && !Validate.gstin(form.gstin)) return { ok: false, msg: t('settings.invalidGstin') }; const data = { name, phone: form.phone || '', gstin: String(form.gstin || '').toUpperCase(), pan: String(form.pan || '').toUpperCase(), stateCode: form.stateCode || state.settings.shop.stateCode, address: form.address || '', notes: form.notes || '' }; if (id) { const s = this.byId(id); const before = clone(s); Object.assign(s, data); AuditService.log('suppliers', 'update', id, before, s); } else { const s = { id: uid('SUP'), ...data, active: true, createdAt: DateService.localStamp() }; this.list().push(s); AuditService.log('suppliers', 'create', s.id, null, s); } persist(); return { ok: true }; },
  ledger(id) {
    const rows = [];
    (state.data.purchases || []).filter(p => p.supplierId === id && p.status !== 'cancelled').forEach(p => rows.push({ date: p.date, ts: p.createdAt, label: p.number, debit: p.bill.total, credit: 0, fineIn: p.fine, fineOut: 0, kind: 'purchase', id: p.id }));
    (state.data.purchaseReturns || []).filter(r => r.supplierId === id).forEach(r => rows.push({ date: r.date, ts: r.createdAt, label: r.number, debit: 0, credit: r.amount, fineIn: 0, fineOut: r.fine, kind: 'return', id: r.id }));
    (state.data.supplierPayments || []).filter(p => p.supplierId === id).forEach(p => { const rev = (state.data.supplierPayments || []).some(x => x.reversalOf === p.id); if (p.kind === 'payment') rows.push({ date: p.date, ts: p.createdAt, label: t('sup.payment'), debit: 0, credit: p.amount, fineIn: 0, fineOut: 0, kind: 'payment', id: p.id, reversed: rev }); else rows.push({ date: p.date, ts: p.createdAt, label: t('dues.reversal'), debit: p.amount, credit: 0, fineIn: 0, fineOut: 0, kind: 'reversal', id: p.id }); });
    rows.sort((a, b) => String(a.ts).localeCompare(String(b.ts))); let bal = 0, fine = 0;
    return rows.map(r => { bal = Money.round2(bal + r.debit - r.credit); fine = Money.round3(fine + r.fineIn - r.fineOut); return { ...r, balance: bal, fineBalance: fine }; });
  },
  balance(id) { const l = this.ledger(id); const last = l[l.length - 1] || { balance: 0, fineBalance: 0 }; return { money: last.balance, fine: last.fineBalance }; },
  pay(form) { const amt = Money.round2(form.amount || 0); if (!(amt > 0) || !this.byId(form.supplierId)) return { ok: false, msg: t('common.invalid') }; const p = { id: uid('SPAY'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), supplierId: form.supplierId, amount: amt, mode: form.mode || 'cash', kind: 'payment', reason: form.reason || '', counterId: state.settings.shop.counterId }; state.data.supplierPayments.push(p); AuditService.log('suppliers', 'create', p.id, null, p); persist(); return { ok: true, rec: p }; },
  reversePay(id, reason) { const p = (state.data.supplierPayments || []).find(x => x.id === id && x.kind === 'payment'); if (!p || (state.data.supplierPayments || []).some(x => x.reversalOf === id)) return false; const r = { id: uid('SPAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), supplierId: p.supplierId, amount: p.amount, mode: p.mode, kind: 'reversal', reason: reason || '', reversalOf: id, counterId: state.settings.shop.counterId }; state.data.supplierPayments.push(r); AuditService.log('suppliers', 'reverse', id, p, r); persist(); return true; }
};

const PurchaseService = {
  list() { return state.data.purchases || []; },
  byId(id) { return this.list().find(p => p.id === id) || null; },
  calc(form) { const net = Money.round3(form.net || 0); const factor = Number(form.purityFactor || 0); const fine = Money.round3(net * factor); const taxable = Money.round2(net * Number(form.rate || 0) + Number(form.charges || 0)); const gst = Money.round2(taxable * Number(form.gstPercent || 0) / 100); const total = Money.round2(taxable + gst); return { fine, taxable, gst, total }; },
  itcEligible(p) { const s = SupplierService.byId(p.supplierId); return !!(state.settings.shop.registered && s && s.gstin && Number(p.bill.gst || 0) > 0); },
  save(form) {
    const sup = SupplierService.byId(form.supplierId); if (!sup) return { ok: false, msg: t('pur.noSupplier') };
    const billNo = String(form.billNo || '').trim(); const net = Number(form.net || 0), rate = Number(form.rate || 0), factor = Number(form.purityFactor || 0);
    if (!billNo || !(net > 0) || !(rate >= 0) || !(factor > 0 && factor <= 1)) return { ok: false, msg: t('pur.invalid') };
    const c = this.calc(form); const number = NumberingService.consume(state.settings, 'purchase'); const id = uid('PUR');
    const same = sup.stateCode === state.settings.shop.stateCode; const split = BillingService.gstSplit(c.gst, same);
    const rec = { id, number, date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), supplierId: sup.id, supplierBillNo: billNo, metal: form.metal || 'gold', net: Money.round3(net), gross: Money.round3(form.gross || net), stone: Money.round3(form.stone || 0), purity: form.purity || '22K', purityFactor: factor, fine: c.fine, rate: Money.round2(rate), charges: Money.round2(form.charges || 0), gstPercent: Money.round2(form.gstPercent || 0), bill: { subtotal: c.taxable, taxable: c.taxable, gst: c.gst, ...split, total: c.total }, tag: '', status: 'active', counterId: state.settings.shop.counterId, notes: form.notes || '' };
    const tag = String(form.tag || '').trim().toUpperCase() || ('PUR-' + number.replace(/[^A-Z0-9]/gi, '').slice(-8));
    if (InventoryService.byTag(tag)) return { ok: false, msg: t('stock.tagExists') };
    const cat = form.metal === 'finished' ? (form.category || 'other') : 'bullion'; const cr = InventoryService.cat(cat);
    const stock = { tag, name: form.name || (form.metal === 'finished' ? t('pur.finished') : form.metal === 'silver' ? t('pur.silver') : t('pur.gold')), category: cat, gross: rec.gross, net: rec.net, stone: rec.stone, purity: rec.purity, factor, huid: String(form.huid || '').toUpperCase(), rate, making: { type: cr.makingType, value: cr.makingValue }, wastagePercent: cr.wastagePercent, cost: c.total, image: '', status: 'in_stock', soldInvoiceId: '', purchaseId: id };
    rec.tag = tag; this.list().push(rec); state.data.stock.push(stock);
    AuditService.log('purchases', 'create', id, null, rec); AuditService.log('stock', 'create', tag, null, stock);
    persist(); return { ok: true, rec };
  },
  returnPurchase(form) {
    const p = this.byId(form.purchaseId); if (!p || p.status !== 'active') return { ok: false, msg: t('common.invalid') };
    const weight = Money.round3(form.weight || 0); const amount = Money.round2(form.amount || 0); const reason = String(form.reason || '').trim();
    if (!(weight > 0 && weight <= p.net + 0.0005) || !(amount >= 0) || !reason) return { ok: false, msg: t('common.invalid') };
    const stock = InventoryService.byTag(p.tag); if (stock && stock.status === 'sold') return { ok: false, msg: t('stock.sold') };
    const fine = Money.round3(weight * p.purityFactor); const number = NumberingService.consume(state.settings, 'purchaseReturn');
    const r = { id: uid('PRT'), number, date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), purchaseId: p.id, supplierId: p.supplierId, weight, fine, amount, reason, counterId: state.settings.shop.counterId };
    state.data.purchaseReturns.push(r); if (stock) { stock.status = 'returned'; stock.returnId = r.id; }
    if (weight >= p.net - 0.0005) p.status = 'returned';
    AuditService.log('purchases', 'create', r.id, null, r); persist(); return { ok: true, rec: r };
  }
};

const ArtisanService = {
  list() { return state.data.artisans || []; },
  byId(id) { return this.list().find(a => a.id === id) || null; },
  save(form, id) { const name = String(form.name || '').trim(); if (!name) return { ok: false, msg: t('art.nameRequired') }; const data = { name, phone: form.phone || '', address: form.address || '', notes: form.notes || '', active: form.active !== false }; if (id) { const a = this.byId(id); const before = clone(a); Object.assign(a, data); AuditService.log('artisans', 'update', id, before, a); } else { const a = { id: uid('ART'), ...data, createdAt: DateService.localStamp() }; this.list().push(a); AuditService.log('artisans', 'create', a.id, null, a); } persist(); return { ok: true }; },
  ledger(id) { return (state.data.artisanLedger || []).filter(x => x.artisanId === id).slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); },
  balance(id) { const l = this.ledger(id); let fine = 0, wages = 0; l.forEach(x => { if (x.kind === 'issue') fine = Money.round3(fine + x.fine); else if (x.kind === 'return') fine = Money.round3(fine - x.fine - (x.lossFine || 0)); else if (x.kind === 'wage_due') wages = Money.round2(wages + x.amount); else if (x.kind === 'wage_payment') wages = Money.round2(wages - x.amount); else if (x.kind === 'wage_reversal') wages = Money.round2(wages + x.amount); }); return { fine: Math.max(0, fine), wages }; },
  issue(form) { const fine = Money.round3(form.fine || 0); if (!this.byId(form.artisanId) || !(fine > 0)) return { ok: false, msg: t('common.invalid') }; const rec = { id: uid('AL'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), artisanId: form.artisanId, orderId: form.orderId || '', jobId: form.jobId || '', kind: 'issue', fine, net: Money.round3(form.net || 0), factor: Number(form.factor || 0), notes: form.notes || '' }; state.data.artisanLedger.push(rec); AuditService.log('artisans', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  returnGold(form) { const fine = Money.round3(form.fine || 0), loss = Money.round3(form.lossFine || 0); if (!this.byId(form.artisanId) || !(fine >= 0) || !(loss >= 0)) return { ok: false, msg: t('common.invalid') }; const rec = { id: uid('AL'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), artisanId: form.artisanId, orderId: form.orderId || '', jobId: form.jobId || '', kind: 'return', fine, lossFine: loss, wastagePercent: Money.round2(form.wastagePercent || 0), notes: form.notes || '' }; state.data.artisanLedger.push(rec); if (form.jobId) { const j = (state.data.jobCards || []).find(x => x.id === form.jobId); if (j) { j.status = 'returned'; j.returnedFine = fine; j.lossFine = loss; } } AuditService.log('artisans', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  wageDue(form) { const amount = Money.round2(form.amount || 0); if (!this.byId(form.artisanId) || !(amount > 0)) return { ok: false, msg: t('common.invalid') }; const rec = { id: uid('AL'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), artisanId: form.artisanId, jobId: form.jobId || '', kind: 'wage_due', amount, notes: form.notes || '' }; state.data.artisanLedger.push(rec); AuditService.log('artisans', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  wagePay(form) { const amount = Money.round2(form.amount || 0); if (!this.byId(form.artisanId) || !(amount > 0)) return { ok: false, msg: t('common.invalid') }; const rec = { id: uid('AL'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), artisanId: form.artisanId, kind: 'wage_payment', amount, mode: form.mode || 'cash', notes: form.notes || '' }; state.data.artisanLedger.push(rec); AuditService.log('artisans', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  reverseWage(id, reason) { const p = (state.data.artisanLedger || []).find(x => x.id === id && x.kind === 'wage_payment'); if (!p || (state.data.artisanLedger || []).some(x => x.reversalOf === id)) return false; const r = { id: uid('AL'), date: DateService.ymd(), createdAt: DateService.localStamp(), artisanId: p.artisanId, kind: 'wage_reversal', amount: p.amount, mode: p.mode, reason: reason || '', reversalOf: id }; state.data.artisanLedger.push(r); AuditService.log('artisans', 'reverse', id, p, r); persist(); return true; },
  saveJob(form) { const a = this.byId(form.artisanId); if (!a) return { ok: false, msg: t('common.invalid') }; const number = NumberingService.consume(state.settings, 'job'); const rec = { id: uid('JOB'), number, date: DateService.ymd(), createdAt: DateService.localStamp(), artisanId: a.id, orderId: form.orderId || '', description: form.description || '', fineIssued: Money.round3(form.fineIssued || 0), wage: Money.round2(form.wage || 0), status: 'open', counterId: state.settings.shop.counterId }; state.data.jobCards.push(rec); if (rec.fineIssued > 0) this.issue({ artisanId: a.id, orderId: rec.orderId, jobId: rec.id, fine: rec.fineIssued, net: rec.fineIssued, factor: 1, notes: rec.number }); if (rec.wage > 0) this.wageDue({ artisanId: a.id, jobId: rec.id, amount: rec.wage, notes: rec.number }); AuditService.log('artisans', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; }
};

const RepairService = {
  list() { return state.data.repairs || []; },
  byId(id) { return this.list().find(r => r.id === id) || null; },
  save(form) {
    const c = customerById(form.customerId); const item = String(form.item || '').trim(); if (!c || !item) return { ok: false, msg: t('rep.invalid') };
    const advance = Money.round2(form.advance || 0); if (advance > 0 && (form.advanceMode || 'cash') === 'cash') { const cc = ComplianceService.checkCash(c.id, DateService.ymd(), advance); if (!cc.ok) return { ok: false, msg: cc.msg }; }
    const number = NumberingService.consume(state.settings, 'repair'); const rec = { id: uid('REP'), number, date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: c.id, item, weight: Money.round3(form.weight || 0), estimate: Money.round2(form.estimate || 0), advance, advanceMode: form.advanceMode || 'cash', deliveryDate: form.deliveryDate || '', artisanId: form.artisanId || '', notes: form.notes || '', image: form.image || '', status: 'received', invoiceId: '', counterId: state.settings.shop.counterId };
    this.list().push(rec); if (advance > 0) state.data.payments.push({ id: uid('PAY'), date: rec.date, createdAt: rec.createdAt, customerId: c.id, invoiceId: '', repairId: rec.id, amount: advance, mode: rec.advanceMode, kind: 'advance_in', reason: t('rep.title'), counterId: rec.counterId });
    AuditService.log('repairs', 'create', rec.id, null, rec); persist(); return { ok: true, rec };
  },
  setStatus(id, status) { const r = this.byId(id); if (!r) return false; const before = clone(r); r.status = status; AuditService.log('repairs', 'update', id, before, r); persist(); return true; },
  bill(id, amount) {
    const r = this.byId(id); if (!r || r.invoiceId) return { ok: false, msg: t('common.invalid') };
    const c = customerById(r.customerId); const registered = state.settings.shop.registered; const docType = registered ? 'gst' : 'nonGst';
    const taxable = Money.round2(amount != null ? amount : r.estimate); const gstRate = registered ? Number(state.settings.tax.repairGst != null ? state.settings.tax.repairGst : state.settings.tax.customerMakingGst) : 0;
    const gst = Money.round2(taxable * gstRate / 100); const total = Money.round2(taxable + gst); const pc = ComplianceService.checkPan(c, total); if (!pc.ok) return { ok: false, msg: pc.msg };
    const adv = Money.round2((state.data.payments || []).filter(p => p.repairId === id && p.kind === 'advance_in' && !isReversed(p)).reduce((s, p) => s + p.amount, 0));
    const payable = Money.round2(Math.max(0, total - adv)); const number = NumberingService.consume(state.settings, docType); const invId = uid('INV');
    const same = c.stateCode === state.settings.shop.stateCode; const split = BillingService.gstSplit(gst, same);
    const line = { name: t('rep.title') + ' · ' + r.number, tag: '', huid: '', gross: r.weight, net: r.weight, stone: 0, purity: '', hsn: state.settings.tax.goldsmithHsn, qty: 1, rate: 0, making: taxable, wastage: 0, taxable, gst, total, source: 'repair', cost: 0 };
    const bill = { subtotal: taxable, discount: 0, taxable, gst, ...split, rawTotal: total, roundOff: 0, total, paid: 0, due: payable };
    const inv = { id: invId, type: docType, number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId, customerId: c.id, customer: clone(c), lines: [line], bill, oldGoldTotal: 0, advanceUse: adv, schemeCredit: 0, payable, paidNow: 0, due: payable, excess: 0, status: 'active', lang: state.settings.invoice.language, repairId: r.id, paymentsSplit: { cash: 0, upi: 0, card: 0, bank: 0 }, oldGoldIds: [], shop: clone(state.settings.shop), design: clone(state.settings.invoice) };
    state.data.invoices.push(inv); if (adv > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: inv.createdAt, customerId: c.id, invoiceId: invId, repairId: r.id, amount: adv, mode: 'advance', kind: 'advance_out', reason: t('rep.title'), counterId: inv.counterId });
    r.invoiceId = invId; r.status = 'delivered'; AuditService.log('repairs', 'create', invId, null, inv); persist(); return { ok: true, inv };
  }
};

const SchemeService = {
  plans() { return state.data.schemePlans || []; },
  enrolments() { return state.data.schemeEnrolments || []; },
  plan(id) { return this.plans().find(p => p.id === id) || null; },
  enrolment(id) { return this.enrolments().find(e => e.id === id) || null; },
  savePlan(form) { const monthly = Money.round2(form.monthly || 0), tenure = Number(form.tenure || 0); if (!String(form.name || '').trim() || !(monthly > 0) || !(tenure > 0)) return { ok: false, msg: t('sch.invalid') }; const rec = { id: uid('PLAN'), name: form.name.trim(), monthly, tenure, bonusType: form.bonusType === 'percent' ? 'percent' : 'fixed', bonusValue: Money.round2(form.bonusValue || 0), active: true, createdAt: DateService.localStamp() }; this.plans().push(rec); AuditService.log('schemes', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  addMonths(ymd, n) { const d = DateService.fromYmd(ymd); const day = d.getDate(); d.setMonth(d.getMonth() + Number(n || 0)); if (d.getDate() < day) d.setDate(0); return DateService.ymd(d); },
  enrol(form) { const plan = this.plan(form.planId); const c = customerById(form.customerId); if (!plan || !c) return { ok: false, msg: t('common.invalid') }; const start = form.startDate || DateService.ymd(); const number = NumberingService.consume(state.settings, 'schemeEnrol'); const rec = { id: uid('ENR'), number, planId: plan.id, customerId: c.id, startDate: start, maturityDate: this.addMonths(start, plan.tenure), status: 'active', createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId }; this.enrolments().push(rec); AuditService.log('schemes', 'create', rec.id, null, rec); persist(); return { ok: true, rec }; },
  paid(enrolmentId) { return Money.round2((state.data.payments || []).filter(p => p.enrolmentId === enrolmentId && p.kind === 'scheme_in' && !isReversed(p)).reduce((s, p) => s + Number(p.amount || 0), 0)); },
  paidCount(e) { const plan = this.plan(e.planId); return plan ? Math.floor(this.paid(e.id) / plan.monthly) : 0; },
  dueCount(e) { const plan = this.plan(e.planId); if (!plan || e.status === 'redeemed') return 0; const today = DateService.ymd(); let months = 0; let d = e.startDate; while (d <= today && months < plan.tenure) { months++; d = this.addMonths(e.startDate, months); } return Math.max(0, months - this.paidCount(e)); },
  bonus(e) { const plan = this.plan(e.planId); if (!plan) return 0; const paid = this.paid(e.id); return plan.bonusType === 'percent' ? Money.round2(paid * plan.bonusValue / 100) : Money.round2(plan.bonusValue); },
  matured(e) { return e.status === 'active' && DateService.ymd() >= e.maturityDate && this.dueCount(e) === 0; },
  redeemValue(e) { return Money.round2(this.paid(e.id) + (this.matured(e) ? this.bonus(e) : 0)); },
  instalment(form) { const e = this.enrolment(form.enrolmentId); if (!e || e.status !== 'active') return { ok: false, msg: t('common.invalid') }; const amt = Money.round2(form.amount || 0); if (!(amt > 0)) return { ok: false, msg: t('common.invalid') }; const date = form.date || DateService.ymd(); if ((form.mode || 'cash') === 'cash') { const cc = ComplianceService.checkCash(e.customerId, date, amt); if (!cc.ok) return { ok: false, msg: cc.msg }; } const p = { id: uid('PAY'), date, createdAt: DateService.localStamp(), customerId: e.customerId, invoiceId: '', enrolmentId: e.id, amount: amt, mode: form.mode || 'cash', kind: 'scheme_in', reason: t('sch.instalment'), counterId: state.settings.shop.counterId }; state.data.payments.push(p); AuditService.log('schemes', 'create', p.id, null, p); persist(); return { ok: true, rec: p }; },
  maturedFor(cid) { return this.enrolments().filter(e => e.customerId === cid && this.matured(e)); },
  overdue() { return this.enrolments().filter(e => e.status === 'active' && this.dueCount(e) > 0); },
  report() { return this.enrolments().map(e => { const plan = this.plan(e.planId); const c = customerById(e.customerId); return { enrolment: e, plan, customer: c, paid: this.paid(e.id), paidCount: this.paidCount(e), dueCount: this.dueCount(e), bonus: this.bonus(e), redeemValue: this.redeemValue(e), matured: this.matured(e) }; }); }
};

const ReportService = {
  inRange(date, from, to) { return (!from || date >= from) && (!to || date <= to); },
  sales(filter = {}) { return activeInvoices().filter(i => this.inRange(i.date, filter.from, filter.to) && (filter.counter === 'all' || !filter.counter || i.counterId === filter.counter) && (filter.customer === 'all' || !filter.customer || i.customerId === filter.customer) && (filter.mode === 'all' || !filter.mode || Object.entries(i.paymentsSplit || {}).some(([m, v]) => m === filter.mode && Number(v) > 0) || (state.data.payments || []).some(p => p.invoiceId === i.id && p.mode === filter.mode && !isReversed(p))) && (filter.category === 'all' || !filter.category || (i.lines || []).some(l => l.category === filter.category))); },
  salesTotal(rows) { return Money.round2(rows.reduce((s, i) => s + Number(i.bill.total || 0), 0)); },
  taxableTotal(rows) { return Money.round2(rows.reduce((s, i) => s + Number(i.bill.taxable || 0), 0)); },
  profit(rows) { let sale = 0, cost = 0, missing = 0; rows.forEach(i => (i.lines || []).forEach(l => { sale += Number(l.taxable || 0); if (l.cost != null) cost += Number(l.cost || 0); else missing++; })); return { sale: Money.round2(sale), cost: Money.round2(cost), profit: Money.round2(sale - cost), missing }; },
  gst(rows) { let b2b = { taxable: 0, gst: 0 }, b2c = { taxable: 0, gst: 0 }; const hsn = {}; rows.filter(i => i.type === 'gst').forEach(i => { const target = (i.customer || {}).gstin ? b2b : b2c; target.taxable = Money.round2(target.taxable + i.bill.taxable); target.gst = Money.round2(target.gst + i.bill.gst); (i.lines || []).forEach(l => { const k = l.hsn || '—'; hsn[k] = hsn[k] || { taxable: 0, gst: 0 }; hsn[k].taxable = Money.round2(hsn[k].taxable + Number(l.taxable || 0)); hsn[k].gst = Money.round2(hsn[k].gst + Number(l.gst || 0)); }); }); return { b2b, b2c, hsn }; },
  daybook(filter = {}) { const rows = []; this.sales(filter).forEach(i => rows.push({ date: i.date, ts: i.createdAt, label: i.number, type: t('rpt.sales'), debit: i.bill.total, credit: 0, counter: i.counterId })); (state.data.payments || []).filter(p => this.inRange(p.date, filter.from, filter.to) && !isReversed(p) && ['receipt','advance_in','scheme_in'].includes(p.kind) && (filter.counter === 'all' || !filter.counter || p.counterId === filter.counter)).forEach(p => rows.push({ date: p.date, ts: p.createdAt, label: t(p.kind === 'scheme_in' ? 'sch.instalment' : p.kind === 'advance_in' ? 'dues.advanceIn' : 'dues.receipt'), type: t('common.payment'), debit: 0, credit: p.amount, counter: p.counterId })); (state.data.purchases || []).filter(p => this.inRange(p.date, filter.from, filter.to) && (filter.counter === 'all' || !filter.counter || p.counterId === filter.counter)).forEach(p => rows.push({ date: p.date, ts: p.createdAt, label: p.number, type: t('common.purchase'), debit: 0, credit: p.bill.total, counter: p.counterId })); return rows.sort((a, b) => String(a.ts).localeCompare(String(b.ts))); },
  cashbook(filter = {}) { let opening = 0; const rows = []; const add = (p, dir) => { if (p.mode !== 'cash' || isReversed(p)) return; if (filter.from && p.date < filter.from) { opening = Money.round2(opening + dir * p.amount); return; } if (!this.inRange(p.date, filter.from, filter.to)) return; if (filter.counter !== 'all' && filter.counter && p.counterId !== filter.counter) return; rows.push({ date: p.date, ts: p.createdAt, label: t(p.kind === 'scheme_in' ? 'sch.instalment' : p.kind === 'advance_in' ? 'dues.advanceIn' : p.kind === 'reversal' ? 'dues.reversal' : 'dues.receipt'), in: dir > 0 ? p.amount : 0, out: dir < 0 ? p.amount : 0, counter: p.counterId }); };
    (state.data.payments || []).forEach(p => { if (['receipt','advance_in','scheme_in'].includes(p.kind)) add(p, 1); else if (['advance_out','oldgold_out','credit_out','scheme_out'].includes(p.kind)) { /* non-cash credits do not move cash */ } else if (p.kind === 'reversal') { const orig = (state.data.payments || []).find(x => x.id === p.reversalOf); if (orig && ['receipt','advance_in','scheme_in'].includes(orig.kind)) add(p, -1); } });
    (state.data.supplierPayments || []).forEach(p => { if (p.mode !== 'cash') return; const dir = p.kind === 'payment' ? -1 : 1; if (filter.from && p.date < filter.from) { opening = Money.round2(opening + dir * p.amount); return; } if (!this.inRange(p.date, filter.from, filter.to)) return; rows.push({ date: p.date, ts: p.createdAt, label: t('sup.payment'), in: dir > 0 ? p.amount : 0, out: dir < 0 ? p.amount : 0, counter: p.counterId }); });
    (state.data.artisanLedger || []).forEach(p => { if (p.mode !== 'cash' || !['wage_payment','wage_reversal'].includes(p.kind)) return; const dir = p.kind === 'wage_payment' ? -1 : 1; if (filter.from && p.date < filter.from) { opening = Money.round2(opening + dir * p.amount); return; } if (!this.inRange(p.date, filter.from, filter.to)) return; rows.push({ date: p.date, ts: p.createdAt, label: t('art.wagePayment'), in: dir > 0 ? p.amount : 0, out: dir < 0 ? p.amount : 0, counter: '' }); });
    rows.sort((a, b) => String(a.ts).localeCompare(String(b.ts))); let bal = opening; const withBal = rows.map(r => { bal = Money.round2(bal + r.in - r.out); return { ...r, balance: bal }; }); const cin = Money.round2(rows.reduce((s, r) => s + r.in, 0)); const cout = Money.round2(rows.reduce((s, r) => s + r.out, 0)); return { opening, rows: withBal, cashIn: cin, cashOut: cout, net: Money.round2(cin - cout), closing: bal };
  },
  ageing(filter = {}) { const buckets = { '0': 0, '30': 0, '60': 0 }; const rows = []; activeInvoices().forEach(i => { const due = LedgerService.invoiceDue(i); if (due <= 0) return; if (filter.customer !== 'all' && filter.customer && i.customerId !== filter.customer) return; const b = LedgerService.ageing(i); buckets[b] = Money.round2(buckets[b] + due); rows.push({ invoice: i, due, bucket: b }); }); return { buckets, rows }; },
  trend(days = 7) { const out = []; const today = DateService.ymd(); for (let i = days - 1; i >= 0; i--) { const d = DateService.addDays(today, -i); const total = this.salesTotal(activeInvoices().filter(x => x.date === d)); out.push({ date: d, total }); } return out; },
  topCategories(rows) { const m = {}; rows.forEach(i => (i.lines || []).forEach(l => { const c = l.category || 'other'; m[c] = Money.round2((m[c] || 0) + Number(l.taxable || 0)); })); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 6); },
  dashboard() { const today = DateService.ymd(); const month = today.slice(0, 7); const sales = activeInvoices(); const todaySales = this.salesTotal(sales.filter(i => i.date === today)); const monthSales = this.salesTotal(sales.filter(i => i.date.slice(0, 7) === month)); const dues = Money.round2(sales.reduce((s, i) => s + LedgerService.invoiceDue(i), 0)); const stock = InventoryService.valuation(); const pendingOrders = (state.data.orders || []).filter(o => o.status !== 'delivered').length; const low = InventoryService.lowStock(); const overdueDues = this.ageing().rows.filter(r => r.bucket !== '0'); const near = (state.data.orders || []).filter(o => o.status !== 'delivered' && o.deliveryDate && o.deliveryDate <= DateService.addDays(today, 7)); const inst = SchemeService.overdue(); const births = (state.data.customers || []).filter(c => { const md = today.slice(5); return (c.birthday || '').slice(5) === md || (c.anniversary || '').slice(5) === md; }); return { todaySales, monthSales, dues, stock, pendingOrders, low, overdueDues, near, inst, births, trend7: this.trend(7), trend30: this.trend(30), top: this.topCategories(sales.filter(i => i.date >= DateService.addDays(today, -30))) }; }
};

function ensurePhase34() {
  const d = state.data;
  ['suppliers','purchases','purchaseReturns','supplierPayments','artisans','artisanLedger','jobCards','repairs','schemePlans','schemeEnrolments','stockAudits','audit'].forEach(k => { d[k] = d[k] || []; });
  d.users = d.users && d.users.length ? d.users : [p34OwnerUser()];
  state.settings.inventory = deepMerge({ labelColumns: 4, labelWidth: 48, labelHeight: 25, categories: p34DefaultCategories() }, state.settings.inventory || {});
  state.settings.security = deepMerge({ enabled: false, autoLockMinutes: 10, permissions: p34DefaultPermissions() }, state.settings.security || {});
  state.settings.backup = deepMerge({ keep: 7, auto: true }, state.settings.backup || {});
  state.settings.tax.repairGst = state.settings.tax.repairGst != null ? state.settings.tax.repairGst : state.settings.tax.customerMakingGst;
  const series = state.settings.numbering.series;
  series.purchase = series.purchase || { prefix: 'PUR', next: 1 };
  series.purchaseReturn = series.purchaseReturn || { prefix: 'PRT', next: 1 };
  series.job = series.job || { prefix: 'JOB', next: 1 };
  series.schemeEnrol = series.schemeEnrol || { prefix: 'ENR', next: 1 };
  state.meta.schemaVersion = 3; state.meta.phase = 4;
  if (state.meta.demo && !state.meta.demoSeed34) { seedDemoPhase34(); state.meta.demoSeed34 = true; }
}
function seedDemoPhase34() {
  const lang = state.settings.ui.language; const today = DateService.ymd();
  SupplierService.save({ name: t('demo.supplier1', lang), phone: '9830098300', gstin: '19AAACR1234A1Z5', stateCode: '19', address: t('demo.address', lang) });
  SupplierService.save({ name: t('demo.supplier2', lang), phone: '9830098301', gstin: '', stateCode: '19' });
  const sup = state.data.suppliers[0];
  PurchaseService.save({ supplierId: sup.id, billNo: 'SB/2026/118', date: DateService.addDays(today, -20), metal: 'finished', name: t('demo.purchaseItem', lang), category: 'bangle', tag: 'AU-0101', gross: 15, net: 14.5, stone: 0.5, purity: '22K', purityFactor: 0.916, rate: 7100, charges: 2500, gstPercent: 3, huid: 'B7C8D9' });
  SupplierService.pay({ supplierId: sup.id, amount: 50000, mode: 'bank', date: DateService.addDays(today, -15), reason: t('common.demo') });
  ArtisanService.save({ name: t('demo.artisan1', lang), phone: '9000090000' });
  ArtisanService.save({ name: t('demo.artisan2', lang), phone: '9000090001' });
  const art = state.data.artisans[0]; const ord = (state.data.orders || [])[0];
  ArtisanService.saveJob({ artisanId: art.id, orderId: ord ? ord.id : '', description: ord ? ord.number : t('art.job'), fineIssued: 8.5, wage: 1800 });
  ArtisanService.returnGold({ artisanId: art.id, fine: 8.1, lossFine: 0.04, wastagePercent: 0.5, notes: t('common.demo') });
  const c = state.data.customers[0];
  RepairService.save({ customerId: c.id, item: t('demo.repairItem', lang), weight: 4.2, estimate: 800, advance: 300, advanceMode: 'upi', deliveryDate: DateService.addDays(today, 5), notes: t('common.demo') });
  SchemeService.savePlan({ name: t('demo.plan1', lang), monthly: 2000, tenure: 11, bonusType: 'fixed', bonusValue: 2000 });
  const plan = state.data.schemePlans[0];
  SchemeService.enrol({ planId: plan.id, customerId: c.id, startDate: DateService.addDays(today, -120) });
  const enr = state.data.schemeEnrolments[0];
  for (let i = 0; i < 3; i++) SchemeService.instalment({ enrolmentId: enr.id, amount: 2000, mode: 'upi', date: DateService.addDays(today, -90 + i * 30) });
  AuditService.log('data', 'create', 'demo34', null, { seeded: true });
}

/* Audit wrappers for earlier phases */
(function wrapAudit() {
  const wrap = (name, module, action) => { const orig = window.POS && window.POS.api ? null : null; };
  const _create = createInvoiceFromPos; createInvoiceFromPos = function (opts) { const inv = _create(opts); if (inv && inv.id) AuditService.log('bill', 'create', inv.id, null, inv); return inv; };
  const _cancel = cancelInvoice; cancelInvoice = function (id, reason) { const before = clone(invoiceById(id)); const ok = _cancel(id, reason); if (ok) AuditService.log('bill', 'cancel', id, before, invoiceById(id)); return ok; };
  const _receive = receivePayment; receivePayment = function (form) { const r = _receive(form); if (r && r.ok) AuditService.log('dues', 'create', (r.created || []).map(x => x.id).join(','), null, r.created); return r; };
  const _reverse = reversePayment; reversePayment = function (id, reason) { const before = clone((state.data.payments || []).find(p => p.id === id)); const ok = _reverse(id, reason); if (ok) AuditService.log('dues', 'reverse', id, before, { reason }); return ok; };
  const _osave = OrderService.save.bind(OrderService); OrderService.save = function (form) { const rec = _osave(form); if (rec && rec.id) AuditService.log('orders', 'create', rec.id, null, rec); return rec; };
  const _ostatus = OrderService.setStatus.bind(OrderService); OrderService.setStatus = function (id, status) { const before = clone(OrderService.byId(id)); const rec = _ostatus(id, status); if (rec) AuditService.log('orders', 'update', id, before, rec); return rec; };
  const _og = OldGoldService.add.bind(OldGoldService); OldGoldService.add = function (form) { const r = _og(form); if (r && r.ok) AuditService.log('oldgold', 'create', r.rec.id, null, r.rec); return r; };
  const _settings = saveSettings; saveSettings = function () { const before = clone(state.settings); const ok = _settings(); if (ok) AuditService.log('settings', 'update', 'settings', before, state.settings); return ok; };
  const _designer = saveDesigner; saveDesigner = function () { const before = clone(state.settings.invoice); const ok = _designer(); if (ok) AuditService.log('designer', 'update', 'invoice', before, state.settings.invoice); return ok; };
})();
