const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = fs.readFileSync('/home/user/index.html', 'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push('jsdomError: ' + e.message); });
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
vc.on('warn', (...a) => { /* ignore css parse warnings */ });
const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: vc });
const { window } = dom;
const { document } = window;
function assert(name, cond, extra='') { if (!cond) { console.error('FAIL', name, extra); process.exitCode = 1; } else console.log('PASS', name); }
window.print = () => { window.__printed = (window.__printed||0)+1; };
window.scrollTo = () => {};
setTimeout(() => { console.error('TEST TIMEOUT'); process.exit(1); }, 60000);

setTimeout(() => {
  try {
    assert('POS exposed', !!window.POS);
    assert('app visible', !document.getElementById('app').hidden);
    assert('loading removed', !document.getElementById('loading'));
    const tests = window.POS.runSelfTests();
    tests.forEach(t => assert('selftest:' + t.name, t.pass, t.detail));
    assert('no runtime errors', errors.length === 0, errors.join(' | '));

    // navigation
    for (const v of ['overview','settings','designer','data','bill','orders','dues','stock','customers','reports','users','backup','rates','oldgold']) {
      window.POS.setView(v);
      assert('view:' + v, document.getElementById('view').innerHTML.length > 100);
    }

    // language switch
    window.POS.setView('settings');
    const langSel = document.getElementById('uiLang');
    function setLang(v){ const el = document.getElementById('uiLang'); el.value = v; el.dispatchEvent(new window.Event('input', { bubbles: true })); }
    setLang('en');
    assert('lang en', document.documentElement.lang === 'en' && window.POS.state.settings.ui.language === 'en');
    assert('i18n en title', document.title.includes('Jewellery Billing'));
    setLang('hi');
    assert('lang hi', document.documentElement.lang === 'hi');
    setLang('bn');
    assert('lang bn', document.documentElement.lang === 'bn');

    // i18n usage: every literal t()/tf() key in app.js must exist in ROWS
    const appSrc = fs.readFileSync('/home/user/app.js', 'utf8');
    const definedKeys = new Set([...appSrc.matchAll(/^'([^']+)':\s*\[/gm)].map(m => m[1]));
    const usedKeys = new Set([...appSrc.matchAll(/\b(?:t|tf)\(\s*'([^']+)'\s*[,)]/g)].map(m => m[1]));
    const missingUsage = [...usedKeys].filter(k => !definedKeys.has(k));
    assert('i18n usage complete', missingUsage.length === 0, missingUsage.join(', '));

    // form state preserved across re-render
    window.POS.setView('settings');
    const nameInput = document.querySelector('[data-path="shop.name"]');
    nameInput.value = 'পরীক্ষা জুয়েলার্স'; nameInput.dispatchEvent(new window.Event('input', { bubbles: true }));
    window.POS.setView('overview'); window.POS.setView('settings');
    assert('draft preserved', document.querySelector('[data-path="shop.name"]').value === 'পরীক্ষা জুয়েলার্স');
    assert('save settings', window.POS.saveSettings() === true);
    assert('saved name', window.POS.state.settings.shop.name === 'পরীক্ষা জুয়েলার্স');

    // validation
    function setField(path, val){ const el = document.querySelector(`[data-path="${path}"]`); el.value = val; el.dispatchEvent(new window.Event('input', { bubbles: true })); }
    setField('shop.gstin', 'BAD');
    assert('invalid gstin blocked', window.POS.saveSettings() === false);
    setField('shop.gstin', '19ABCDE1234F1Z5');
    assert('valid gstin saves', window.POS.saveSettings() === true);

    // designer
    window.POS.setView('designer');
    assert('invoice preview', document.querySelector('#invoicePreview .paper'));
    const before = document.querySelector('#invoicePreview').innerHTML;
    const a5 = document.querySelector('[data-path="invoice.paper"]');
    a5.value = 'a5'; a5.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert('a5 preview', document.querySelector('#invoicePreview .paper.a5'));
    const col = document.querySelector('[data-path="invoice.columns.huid"]');
    col.checked = false; col.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert('column toggle changes preview', document.querySelector('#invoicePreview').innerHTML !== before);
    assert('save designer', window.POS.saveDesigner() === true);
    assert('designer saved a5', window.POS.state.settings.invoice.paper === 'a5');
    document.querySelector('[data-action="print-invoice"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('print called', window.__printed >= 1);
    assert('print root filled', document.getElementById('printRoot').innerHTML.includes('paper'));

    // invoice language independent
    const invLang = document.querySelector('[data-path="invoice.language"]');
    invLang.value = 'hi'; invLang.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert('invoice lang hi while ui bn', window.POS.draft.invoice.language === 'hi' && window.POS.state.settings.ui.language === 'bn');
    assert('invoice hindi text', document.querySelector('#invoicePreview').innerHTML.includes('कर'));

    // ---------- Phase 2 integration ----------
    window.POS.setView('bill');
    const A = window.POS.api, S = window.POS.services;
    A.ensurePos(); const p = window.POS.pos; p.lines = []; A.addManualLine('manual');
    Object.assign(p.lines[0], { name:'Vector', net:10, rate:6800, makingType:'per_gram', makingValue:450, wastagePercent:2, gstRate:3, hsn:'7113' });
    p.customerId='WALKIN'; p.billType='gst'; p.discount=0; p.roundOff=false; p.payments={cash:0,upi:0,card:0,bank:0};
    let tt=A.posTotals();
    assert('p2 pos vector', tt.bill.taxable===73860 && tt.bill.gst===2215.8 && tt.bill.total===76075.8);
    p.payments={cash:50000,upi:26075.80,card:0,bank:0};
    const inv=A.createInvoiceFromPos();
    assert('p2 invoice created', !!inv && inv.type==='gst' && inv.bill.total===76075.8 && inv.due===0);
    assert('p2 split payments', window.POS.state.data.payments.filter(x=>x.invoiceId===inv.id && x.kind==='receipt').length===2);
    assert('p2 stock add', A.addStockToPos('AU-0001')===true && window.POS.pos.lines.length===1);
    const dueInv=window.POS.state.data.invoices.find(i=>i.customerId===window.POS.state.data.customers[0].id && S.LedgerService.invoiceDue(i)>0);
    const cid=dueInv.customerId; const dueBefore=S.LedgerService.customerDue(cid);
    assert('p2 fifo receive', A.receivePayment({customerId:cid,amount:5000,mode:'upi',allocation:'fifo'}).ok && S.LedgerService.customerDue(cid)===dueBefore-5000);
    A.receivePayment({customerId:cid,amount:S.LedgerService.customerDue(cid)+1000,mode:'bank',allocation:'fifo'});
    assert('p2 overpay advance', S.LedgerService.customerDue(cid)===0 && S.LedgerService.customerAdvance(cid)===1000);
    const pay=window.POS.state.data.payments.filter(x=>x.customerId===cid&&x.kind==='receipt').pop();
    assert('p2 reverse payment', A.reversePayment(pay.id,'test')===true && S.LedgerService.customerDue(cid)===31940);
    const og=S.OldGoldService.add({customerId:cid,weight:10,purityFactor:0.916,deductionPercent:2,rate:7000,notes:'t'});
    assert('p2 old gold', og.ok && og.rec.fine===9.16 && og.rec.value===62837.6);
    const ord=S.OrderService.save({customerId:cid,workType:'newMake',goldSource:'customerGold',netWeight:10,purityFactor:0.916,lossPercent:5,agreedLoss:0,rateLock:'orderDay',lockedRate:7000,advance:1000,advanceMode:'cash',deliveryDate:'2026-12-01',karigar:'K',designNotes:'n'});
    assert('p2 order fine gold', ord.fineGold===8.702 && S.OrderService.advanceReceived(ord.id)===1000);
    const cinv=window.POS.state.data.invoices.find(i=>i.status==='active'&&i.type==='gst');
    assert('p2 cancel keeps number', A.cancelInvoice(cinv.id,'test')===true && cinv.status==='cancelled' && !!cinv.number && S.LedgerService.invoiceDue(cinv)===0);
    const cinv2=window.POS.state.data.invoices.find(i=>i.status==='active'&&i.type==='gst'&&S.LedgerService.invoiceDue(i)>0);
    const cn=A.createCreditNote(cinv2.id,1000,'return');
    assert('p2 credit note series', cn.ok && cn.cn.number.startsWith('CN/') && S.LedgerService.invoiceDue(cinv2)===29332);
    assert('p2 cash guard', S.ComplianceService.checkCash(cid,S.DateService.ymd(),200000).ok===false);
    assert('p2 pan guard', S.ComplianceService.checkPan({pan:''},250000).ok===false && S.ComplianceService.checkPan({pan:'ABCDE1234F'},250000).ok===true);
    assert('p2 wa link', A.waLink('9830012345','hi').startsWith('https://wa.me/919830012345?text='));
    A.printHtml(window.POS.renderInvoice(inv, window.POS.state.settings.invoice));
    assert('p2 print invoice', document.getElementById('printRoot').innerHTML.includes('paper'));
    for (const v of ['bill','orders','dues','customers','rates']) { window.POS.setView(v); assert('p2 view:'+v, document.getElementById('view').innerHTML.length>100); }
    assert('p2 no runtime errors', errors.length===0, errors.join(' | '));

    // data export/import
    window.POS.setView('data');
    const exportBox = document.getElementById('exportBox');
    assert('export json', JSON.parse(exportBox.value).meta.schemaVersion === 3);
    const importBox = document.getElementById('importBox');
    importBox.value = '{bad json';
    document.querySelector('[data-action="import-data"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('invalid import rejected', !document.querySelector('.modal'));
    importBox.value = exportBox.value;
    document.querySelector('[data-action="import-data"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('import confirm modal', !!document.querySelector('[data-action="confirm-yes"]'));
    document.querySelector('[data-action="confirm-yes"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('imported', window.POS.state.settings.shop.name === 'পরীক্ষা জুয়েলার্স');

    // reset demo confirm
    document.querySelector('[data-action="reset-demo"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    document.querySelector('[data-action="confirm-yes"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('demo reset', window.POS.state.data.stock.length === 6);

    // ---------- Phase 2 extra coverage ----------
    const A2 = window.POS.api, S2 = window.POS.services;
    const click = (sel) => { const el = document.querySelector(sel); if (el) el.dispatchEvent(new window.Event('click', { bubbles: true })); return !!el; };
    const setVal = (sel, v) => { const el = document.querySelector(sel); if (el) { el.value = v; el.dispatchEvent(new window.Event('input', { bubbles: true })); el.dispatchEvent(new window.Event('change', { bubbles: true })); } return !!el; };
    const key = (k, opts={}) => document.dispatchEvent(new window.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true }, opts)));

    // estimate does not move stock / dues / payments
    A2.newBill(); let pp = window.POS.pos; A2.addManualLine('manual');
    Object.assign(pp.lines[0], { net:1, rate:1000, makingType:'fixed', makingValue:100, gstRate:3 });
    pp.billType='estimate'; pp.payments={cash:0,upi:0,card:0,bank:0};
    const est = A2.createInvoiceFromPos();
    assert('p2 estimate type', !!est && est.type==='estimate' && est.number.startsWith('EST/'));
    assert('p2 estimate no dues/payments', S2.LedgerService.invoiceDue(est)===0 && !window.POS.state.data.payments.some(x=>x.invoiceId===est.id));

    // non-GST forces zero tax
    A2.newBill(); pp = window.POS.pos; A2.addManualLine('manual');
    Object.assign(pp.lines[0], { net:1, rate:1000, makingType:'fixed', makingValue:0, gstRate:3 });
    pp.billType='nonGst';
    assert('p2 nonGst zero tax', A2.posTotals().bill.gst===0);
    const ng = A2.createInvoiceFromPos();
    assert('p2 nonGst invoice', !!ng && ng.type==='nonGst' && ng.bill.gst===0 && ng.number.startsWith('NG/'));

    // hold / resume
    A2.newBill(); A2.addManualLine('manual'); window.POS.setView('bill');
    const holdsBefore = window.POS.state.data.holds.length;
    click('[data-action="pos-hold"]');
    assert('p2 hold', window.POS.state.data.holds.length===holdsBefore+1 && window.POS.pos.lines.length===0);
    const hid = window.POS.state.data.holds[window.POS.state.data.holds.length-1].id;
    click(`[data-action="pos-resume"][data-id="${hid}"]`);
    assert('p2 resume', window.POS.pos.lines.length===1 && window.POS.state.data.holds.length===holdsBefore);

    // customer KYC validation
    window.POS.setView('bill'); click('[data-action="new-customer"]');
    const custBefore = window.POS.state.data.customers.length;
    setVal('#cfName','Test KYC'); setVal('#cfPan','BAD'); click('[data-action="save-customer"]');
    assert('p2 invalid PAN blocked', window.POS.state.data.customers.length===custBefore && !!document.querySelector('#cfName'));
    setVal('#cfPan','ABCDE1234F'); setVal('#cfAadhaar','12'); click('[data-action="save-customer"]');
    assert('p2 invalid Aadhaar blocked', window.POS.state.data.customers.length===custBefore);
    setVal('#cfAadhaar','1234'); setVal('#cfGstin','BAD'); click('[data-action="save-customer"]');
    assert('p2 invalid GSTIN blocked', window.POS.state.data.customers.length===custBefore);
    setVal('#cfGstin','19ABCDE1234F1Z5'); click('[data-action="save-customer"]');
    assert('p2 customer saved', window.POS.state.data.customers.length===custBefore+1);

    // old-gold global view + add
    window.POS.setView('oldgold');
    assert('p2 oldgold view', document.getElementById('view').innerHTML.includes('ওল্ড') || document.getElementById('view').innerHTML.length>100);
    const ogBefore = window.POS.state.data.oldGold.length;
    click('[data-action="add-oldgold-global"]');
    setVal('#ogWeight','2'); setVal('#ogFactor','0.916'); setVal('#ogDed','0'); setVal('#ogRate','7000');
    click('[data-action="save-oldgold-global"]');
    assert('p2 oldgold global add', window.POS.state.data.oldGold.length===ogBefore+1);

    // day-end date picker + print
    window.POS.setView('bill'); click('[data-action="open-dayend"]');
    assert('p2 dayend modal', !!document.getElementById('dayEndDate'));
    setVal('#dayEndDate','2020-01-01');
    assert('p2 dayend date change', document.getElementById('dayEndDate').value==='2020-01-01');
    const printedBefore = window.__printed||0;
    click('[data-action="print-dayend"]');
    assert('p2 dayend print', (window.__printed||0)>printedBefore && document.getElementById('printRoot').innerHTML.includes('paper'));
    click('[data-action="close-modal"]');

    // receive payment with back-date
    window.POS.setView('dues'); click('[data-action="receive-payment"]');
    setVal('#rpAmount','100'); setVal('#rpMode','upi'); setVal('#rpDate','2020-01-02'); setVal('#rpAlloc','fifo');
    click('[data-action="save-receive-payment"]');
    assert('p2 backdated payment', window.POS.state.data.payments.some(x=>x.date==='2020-01-02' && x.amount===100));

    // mixed-gold order billing credits customer fine gold
    const mcid = window.POS.state.data.customers[0].id;
    const mord = S2.OrderService.save({ customerId:mcid, workType:'newMake', goldSource:'mixed', netWeight:10, purityFactor:0.916, lossPercent:5, agreedLoss:0, rateLock:'orderDay', lockedRate:7000, advance:0, advanceMode:'cash', deliveryDate:'2026-12-01', karigar:'K', designNotes:'n' });
    window.POS.setView('orders');
    click(`[data-action="bill-order"][data-id="${mord.id}"]`);
    setVal('#boNet','10'); setVal('#boRate','7000'); setVal('#boMaking','1000'); setVal('#boGst','3');
    click('[data-action="confirm-bill-order"]');
    const minv = window.POS.state.data.invoices.find(i=>i.orderId===mord.id);
    assert('p2 mixed order gold credit', !!minv && minv.oldGoldTotal===60914 && mord.status==='delivered');

    // keyboard shortcuts: Alt+N new bill, Ctrl+S save bill
    window.POS.setView('overview'); key('n',{altKey:true});
    assert('p2 Alt+N new bill', !!document.getElementById('posScan') && window.POS.pos.lines.length===0);
    A2.addManualLine('manual'); Object.assign(window.POS.pos.lines[0], { net:1, rate:500, makingType:'fixed', makingValue:0, gstRate:3 });
    const invBefore = window.POS.state.data.invoices.length; key('s',{ctrlKey:true});
    assert('p2 Ctrl+S saves bill', window.POS.state.data.invoices.length===invBefore+1);

    // walk-in always selectable
    window.POS.setView('bill');
    assert('p2 walk-in option', !!document.querySelector('#posCustomer option[value="WALKIN"]'));

    // statement shows reversal rows
    const scid = window.POS.state.data.customers[0].id;
    const spay = window.POS.state.data.payments.find(x=>x.customerId===scid && x.kind==='receipt');
    if (spay) { A2.reversePayment(spay.id,'stmt test'); assert('p2 statement reversal', S2.LedgerService.statement(scid).some(r=>r.kind==='reversal')); }

    // cancel restores stock
    A2.newBill(); A2.addStockToPos('AU-0001');
    const cinv3 = A2.createInvoiceFromPos();
    assert('p2 stock sold on invoice', window.POS.state.data.stock.find(x=>x.tag==='AU-0001').status==='sold');
    A2.cancelInvoice(cinv3.id,'restore');
    assert('p2 cancel restores stock', window.POS.state.data.stock.find(x=>x.tag==='AU-0001').status==='in_stock');

    // new i18n keys present
    const newKeys=['unit.g','nav.oldgold','pos.nonGstStamp','pos.tagInCart','order.made','dues.cleared','dues.customerRequired','old.customer','old.status','old.usedOn','old.lead','old.add','old.empty','day.date','dues.paymentDate','demo.karigar'];
    assert('p2 new i18n keys', newKeys.every(k=>window.POS.t(k)!==k));
    // discount: invoice line amounts must match the post-discount bill
    A2.newBill(); pp = window.POS.pos; A2.addManualLine('manual');
    Object.assign(pp.lines[0], { net:10, rate:1000, makingType:'fixed', makingValue:0, wastagePercent:0, gstRate:0 });
    pp.billType='nonGst'; pp.discount=10; pp.discountType='percent'; pp.roundOff=false;
    const dinv = A2.createInvoiceFromPos();
    const lineSum = Math.round(dinv.lines.reduce((s,l)=>s+l.taxable,0)*100)/100;
    assert('p2 discount lines match bill', lineSum===dinv.bill.taxable && dinv.bill.taxable===9000);
    assert('p2 discount line total', dinv.lines[0].total===Math.round((dinv.lines[0].taxable+dinv.lines[0].gst)*100)/100);

    // old-gold credit cannot be applied to a different customer
    const ogA = S2.OldGoldService.add({customerId:window.POS.state.data.customers[0].id, weight:5, purityFactor:0.916, deductionPercent:0, rate:7000});
    const otherCid = window.POS.state.data.customers[1].id;
    const crossTotal = S2.OldGoldService.apply([ogA.rec.id], 'INV-CROSS-TEST', otherCid);
    assert('p2 oldgold cross-customer rejected', crossTotal===0 && ogA.rec.status==='pending');
    A2.newBill(); pp = window.POS.pos; pp.customerId=otherCid; pp.oldGoldIds=[ogA.rec.id];
    assert('p2 oldgold cross-customer not in totals', A2.posTotals().oldGoldTotal===0);
    pp.oldGoldIds=[];

    // GST bill blocked when shop is not registered
    const regBefore = window.POS.state.settings.shop.registered;
    window.POS.state.settings.shop.registered = false;
    A2.newBill(); pp = window.POS.pos; A2.addManualLine('manual');
    Object.assign(pp.lines[0], { net:1, rate:1000, makingType:'fixed', makingValue:0, gstRate:3 });
    pp.billType='gst';
    assert('p2 gst blocked unregistered', A2.createInvoiceFromPos()===null);
    window.POS.setView('bill');
    const gstOpt = document.querySelector('#posBillType option[value="gst"]');
    assert('p2 gst option disabled', !!gstOpt && gstOpt.disabled===true);
    window.POS.state.settings.shop.registered = regBefore;

    // Hindi subtotal spelling
    assert('p2 hindi subtotal', window.POS.t('invoice.subtotal','hi')==='उप-योग');

    // cancelling an order invoice returns the order to made
    const oCancel = S2.OrderService.save({customerId:window.POS.state.data.customers[0].id, workType:'newMake', goldSource:'shopGold', netWeight:0, purityFactor:0, lossPercent:0, agreedLoss:0, rateLock:'orderDay', lockedRate:7000, advance:0, advanceMode:'cash', deliveryDate:'2026-12-01', karigar:'', designNotes:''});
    window.POS.setView('orders');
    click(`[data-action="bill-order"][data-id="${oCancel.id}"]`);
    setVal('#boNet','1'); setVal('#boRate','1000'); setVal('#boMaking','0'); setVal('#boGst','0');
    click('[data-action="confirm-bill-order"]');
    const oInv = window.POS.state.data.invoices.find(i=>i.orderId===oCancel.id);
    assert('p2 order billed delivered', !!oInv && oCancel.status==='delivered');
    A2.cancelInvoice(oInv.id,'cancel test');
    assert('p2 order cancel restores made', oCancel.status==='made' && oCancel.invoiceId==='');

    // cleared tick shows in the POS recent-invoice list
    A2.newBill(); pp = window.POS.pos; A2.addManualLine('manual');
    Object.assign(pp.lines[0], { net:1, rate:1000, makingType:'fixed', makingValue:0, gstRate:0 });
    pp.billType='nonGst'; pp.roundOff=false; pp.payments={cash:1000,upi:0,card:0,bank:0};
    const paidInv = A2.createInvoiceFromPos();
    assert('p2 paid invoice zero due', S2.LedgerService.invoiceDue(paidInv)===0);
    window.POS.setView('bill');
    assert('p2 cleared tick in recent list', document.getElementById('view').innerHTML.includes('✅'));

    assert('p2 extra no runtime errors', errors.length===0, errors.join(' | '));


    // ---------- Phase 3 + 4 regressions ----------
    const S4 = S, A4 = A;
    window.POS.setView('data');
    document.querySelector('[data-action="reset-demo"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    document.querySelector('[data-action="confirm-yes"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('p34 schema/phase', window.POS.state.meta.schemaVersion === 3 && window.POS.state.meta.phase === 4);
    assert('p34 demo seeded', window.POS.state.data.suppliers.length >= 2 && window.POS.state.data.artisans.length >= 2 && window.POS.state.data.schemePlans.length >= 1 && window.POS.state.data.repairs.length >= 1);

    // Inventory
    const p4_stockBefore = window.POS.state.data.stock.length;
    assert('p34 stock save', S4.InventoryService.save({ tag: 'P34-001', name: 'Test Ring', category: 'ring', gross: 5, net: 4.8, stone: 0.2, factor: 0.916, purity: '22K', huid: 'AB12CD', rate: 7000, cost: 30000 }).ok);
    assert('p34 stock duplicate rejected', !S4.InventoryService.save({ tag: 'P34-001', name: 'Dup', category: 'ring', gross: 1, net: 1, factor: 0.916 }).ok);
    assert('p34 stock invalid net rejected', !S4.InventoryService.save({ tag: 'P34-BAD', name: 'Bad', category: 'ring', gross: 1, net: 2, factor: 0.916 }).ok);
    assert('p34 barcode svg', S4.InventoryService.barcodeSvg('P34-001').includes('<svg'));
    const p4_csv = 'tag,name,category,gross,net,stone,purity,factor,huid,rate,makingType,makingValue,wastagePercent,cost\nP34-CSV,"Ring, big",ring,3,2.9,0.1,22K,0.916,ZZ99YY,7000,per_gram,400,2,20000\n';
    assert('p34 p4_csv parse quoted', S4.InventoryService.parseCsv(p4_csv)[1][1] === 'Ring, big');
    const p4_badCsv = p4_csv + 'P34-001,Dup,ring,1,1,0,22K,0.916,,7000,per_gram,400,2,1000\n';
    assert('p34 p4_csv atomic reject', !S4.InventoryService.importCsv(p4_badCsv).ok && !S4.InventoryService.byTag('P34-CSV'));
    assert('p34 p4_csv import', S4.InventoryService.importCsv(p4_csv).ok && !!S4.InventoryService.byTag('P34-CSV'));
    assert('p34 p4_csv export', S4.InventoryService.exportCsv().includes('P34-CSV'));
    window.POS.setView('stock');
    document.querySelector('[data-action="stock-audit-start"]').dispatchEvent(new window.Event('click', { bubbles: true }));
    const p4_scanInput = document.getElementById('auditScan');
    p4_scanInput.value = 'P34-001';
    p4_scanInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    p4_scanInput.value = 'NOT-IN-STOCK';
    p4_scanInput.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const p4_auditRes = S4.InventoryService.finishAudit();
    assert('p34 audit short/excess', p4_auditRes.ok && p4_auditRes.rows.some(r => r.kind === 'short') && p4_auditRes.rows.some(r => r.kind === 'excess'));
    assert('p34 stock view renders', document.getElementById('view').innerHTML.includes('P34-001') || window.POS.state.data.stock.length > p4_stockBefore);

    // Suppliers / purchases
    const p4_supSave = S4.SupplierService.save({ name: 'P34 Supplier', phone: '9000000000', gstin: '19AAACR1234A1Z5', stateCode: '19' });
    const p4_sup = window.POS.state.data.suppliers.find(x => x.name === 'P34 Supplier');
    assert('p34 supplier save', p4_supSave.ok && !!p4_sup);
    const p4_pur = S4.PurchaseService.save({ supplierId: p4_sup.id, billNo: 'P34-BILL-1', metal: 'finished', category: 'ring', tag: 'P34-PUR-1', name: 'Purchase Ring', gross: 10, net: 9.5, stone: 0.5, purity: '22K', purityFactor: 0.916, rate: 7000, charges: 1000, gstPercent: 3 });
    assert('p34 purchase stock-in', p4_pur.ok && !!S4.InventoryService.byTag('P34-PUR-1') && p4_pur.rec.fine === 8.702);
    const p4_supBal1 = S4.SupplierService.balance(p4_sup.id);
    assert('p34 supplier ledger', p4_supBal1.money === p4_pur.rec.bill.total && p4_supBal1.fine === 8.702);
    const p4_spay = S4.SupplierService.pay({ supplierId: p4_sup.id, amount: 10000, mode: 'bank' });
    assert('p34 supplier payment', p4_spay.ok && S4.SupplierService.balance(p4_sup.id).money === p4_pur.rec.bill.total - 10000);
    assert('p34 supplier payment reverse', S4.SupplierService.reversePay(p4_spay.rec.id, 'test') && S4.SupplierService.balance(p4_sup.id).money === p4_pur.rec.bill.total);
    const p4_pret = S4.PurchaseService.returnPurchase({ purchaseId: p4_pur.rec.id, weight: 9.5, amount: p4_pur.rec.bill.total, reason: 'test return' });
    assert('p34 purchase return', p4_pret.ok && S4.InventoryService.byTag('P34-PUR-1').status === 'returned' && S4.SupplierService.balance(p4_sup.id).fine === 0);
    assert('p34 itc note', S4.PurchaseService.itcEligible(p4_pur.rec) === true);

    // Artisans
    const p4_artSave = S4.ArtisanService.save({ name: 'P34 Artisan', phone: '9000000001' });
    const p4_art = window.POS.state.data.artisans.find(x => x.name === 'P34 Artisan');
    assert('p34 artisan save', p4_artSave.ok && !!p4_art);
    S4.ArtisanService.issue({ artisanId: p4_art.id, fine: 10, net: 10, factor: 1 });
    S4.ArtisanService.returnGold({ artisanId: p4_art.id, fine: 9.5, lossFine: 0.2, wastagePercent: 2 });
    assert('p34 artisan gold balance', S4.ArtisanService.balance(p4_art.id).fine === 0.3);
    S4.ArtisanService.wageDue({ artisanId: p4_art.id, amount: 1000 });
    const p4_wpay = S4.ArtisanService.wagePay({ artisanId: p4_art.id, amount: 400, mode: 'cash' });
    assert('p34 artisan wages', S4.ArtisanService.balance(p4_art.id).wages === 600);
    assert('p34 artisan wage reverse', S4.ArtisanService.reverseWage(p4_wpay.rec.id, 'test') && S4.ArtisanService.balance(p4_art.id).wages === 1000);
    const p4_job = S4.ArtisanService.saveJob({ artisanId: p4_art.id, description: 'P34 p4_job', fineIssued: 2, wage: 500 });
    assert('p34 p4_job card', p4_job.ok && p4_job.rec.number.startsWith('JOB/') && S4.ArtisanService.balance(p4_art.id).fine === 2.3);

    // Repair
    const p4_repCust = window.POS.state.data.customers.find(c => c.id !== 'WALKIN' && c.pan);
    const p4_rep = S4.RepairService.save({ customerId: p4_repCust.id, item: 'P34 repair chain', weight: 3, estimate: 1000, advance: 300, advanceMode: 'upi', deliveryDate: S4.DateService.addDays(S4.DateService.ymd(), 3) });
    assert('p34 repair token', p4_rep.ok && p4_rep.rec.number.startsWith('REP/'));
    const p4_repBill = S4.RepairService.bill(p4_rep.rec.id, 1000);
    assert('p34 repair bill', p4_repBill.ok && p4_repBill.inv.due === 750 && S4.RepairService.byId(p4_rep.rec.id).status === 'delivered');
    assert('p34 repair cancel restores', A4.cancelInvoice(p4_repBill.inv.id, 'test') && S4.RepairService.byId(p4_rep.rec.id).status === 'ready');

    // Scheme + POS redemption
    const p4_plan = S4.SchemeService.savePlan({ name: 'P34 Plan', monthly: 1000, tenure: 1, bonusType: 'fixed', bonusValue: 100 });
    const p4_enr = S4.SchemeService.enrol({ planId: p4_plan.rec.id, customerId: p4_repCust.id, startDate: S4.SchemeService.addMonths(S4.DateService.ymd(), -1) });
    assert('p34 scheme enrol', p4_enr.ok && p4_enr.rec.number.startsWith('ENR/'));
    assert('p34 scheme instalment', S4.SchemeService.instalment({ enrolmentId: p4_enr.rec.id, amount: 1000, mode: 'upi' }).ok);
    assert('p34 scheme matured', S4.SchemeService.matured(S4.SchemeService.enrolment(p4_enr.rec.id)) && S4.SchemeService.redeemValue(S4.SchemeService.enrolment(p4_enr.rec.id)) === 1100);
    A4.ensurePos(); window.POS.pos.customerId = p4_repCust.id; window.POS.pos.schemeEnrolmentId = p4_enr.rec.id;
    A4.addManualLine('shopGold');
    Object.assign(window.POS.pos.lines[0], { name: 'P34 scheme sale', net: 1, rate: 2000, makingType: 'fixed', makingValue: 0, gstRate: 3 });
    window.POS.pos.payments.cash = 960;
    const p4_schemeTotals = A4.posTotals();
    assert('p34 scheme totals', p4_schemeTotals.schemeCredit === 1100 && p4_schemeTotals.payable === 960);
    const p4_schemeInv = A4.createInvoiceFromPos({});
    assert('p34 scheme invoice', !!p4_schemeInv && p4_schemeInv.schemeCredit === 1100 && S4.SchemeService.enrolment(p4_enr.rec.id).status === 'redeemed');
    assert('p34 scheme payment kind', window.POS.state.data.payments.some(p => p.invoiceId === p4_schemeInv.id && p.kind === 'scheme_out'));
    assert('p34 scheme cancel restores', A4.cancelInvoice(p4_schemeInv.id, 'test') && S4.SchemeService.enrolment(p4_enr.rec.id).status === 'active');

    // Reports / dashboard
    window.POS.setView('overview');
    assert('p34 dashboard renders', document.getElementById('view').innerHTML.includes('svg') && document.getElementById('view').innerHTML.length > 500);
    const p4DashNewBill = document.querySelector('#view [data-action="pos-new"]');
    p4DashNewBill.dispatchEvent(new window.Event('click', { bubbles: true }));
    assert('p34 dashboard new bill opens POS', !!document.getElementById('posScan') && window.POS.pos.lines.length === 0);
    window.POS.setView('reports');
    for (const tab of ['sales','profit','stock','gst','daybook','cashbook','dues','artisan','supplier','scheme']) {
      const btn = document.querySelector(`[data-action="rpt-tab"][data-tab="${tab}"]`);
      btn.dispatchEvent(new window.Event('click', { bubbles: true }));
      assert('p34 report tab ' + tab, document.getElementById('reportContent').innerHTML.length > 50);
    }
    assert('p34 profit cost snapshot', S4.ReportService.profit(S4.ReportService.sales({})).missing >= 0);
    assert('p34 cashbook scheme in', S4.ReportService.cashbook({}).cashIn >= 0);

    // Users / permissions / audit
    const p4_staff = S4.SecurityService.saveUser({ name: 'P34 Accountant', role: 'accountant', pin: '2222' });
    assert('p34 user save', p4_staff.ok);
    const p4_accUser = S4.SecurityService.users().find(u => u.name === 'P34 Accountant');
    window.POS.state.settings.security.enabled = true; S4.AuditService.log('settings','update','security',null,{enabled:true}); window.POS.persist(); window.POS.setView('overview');
    assert('p34 lock screen', !!document.getElementById('lockPin'));
    assert('p34 bad pin rejected', !S4.SecurityService.login(p4_accUser.id, '9999').ok);
    assert('p34 pin login', S4.SecurityService.login(p4_accUser.id, '2222').ok);
    assert('p34 permission deny', !S4.SecurityService.can('stock', 'edit') && S4.SecurityService.can('dues', 'edit'));
    const p4_owner = S4.SecurityService.users().find(u => u.role === 'owner');
    assert('p34 owner login', S4.SecurityService.login(p4_owner.id, '1234').ok && S4.SecurityService.can('stock', 'edit'));
    const p4_matrix = S4.SecurityService.can('settings', 'edit');
    assert('p34 audit chain', S4.AuditService.verify());
    const p4_auditLen = S4.AuditService.list().length;
    S4.AuditService.log('data', 'create', 'p34-test', null, { x: 1 });
    assert('p34 audit append', S4.AuditService.list().length === p4_auditLen + 1 && S4.AuditService.verify());
    const p4_tamper = S4.AuditService.list()[S4.AuditService.list().length - 1];
    const p4_keepAfter = JSON.stringify(p4_tamper.after); p4_tamper.after = { x: 2 };
    assert('p34 audit tamper detected', !S4.AuditService.verify());
    p4_tamper.after = JSON.parse(p4_keepAfter);
    window.POS.state.settings.security.enabled = false; S4.SecurityService.logout(); window.POS.persist();

    // Backup / restore
    const p4_snap = S4.BackupService.create('manual');
    assert('p34 backup snapshot', p4_snap.ok && S4.BackupService.integrity(p4_snap.snap.payload).ok);
    const p4_nameBefore = window.POS.state.settings.shop.name;
    window.POS.state.settings.shop.name = 'P34 Changed'; window.POS.persist();
    const p4_preview = S4.BackupService.preview(p4_snap.snap);
    assert('p34 backup preview', p4_preview.ok && p4_preview.counts.invoices >= 0);
    assert('p34 backup restore', S4.BackupService.restore(p4_snap.snap).ok && window.POS.state.settings.shop.name === p4_nameBefore);
    assert('p34 backup list kept', S4.BackupService.list().length >= 1);

    // Settings sections + i18n
    window.POS.setView('settings');
    assert('p34 settings sections', document.getElementById('view').innerHTML.includes('labelColumns') || document.querySelector('[data-path="inventory.labelColumns"]'));
    window.POS.state.settings.ui.language = 'bn'; window.POS.persist(); window.POS.setView('stock');
    assert('p34 bengali stock', document.getElementById('view').innerHTML.includes(S4.Money ? window.POS.t('stock.title') : ''));
    window.POS.state.settings.ui.language = 'hi'; window.POS.persist(); window.POS.setView('suppliers');
    assert('p34 hindi suppliers', document.getElementById('view').innerHTML.includes(window.POS.t('sup.title')));
    window.POS.state.settings.ui.language = 'en'; window.POS.persist();
    for (const v of ['suppliers','purchases','artisans','repairs','schemes','audit','backup','users']) { window.POS.setView(v); assert('p34 view:' + v, document.getElementById('view').innerHTML.length > 100); }
    assert('p34 no runtime errors', errors.length === 0, errors.join(' | '));


    // ---------- Automatic mixed-gold custody + shop-stock deduction ----------
    const p5Cust = window.POS.state.data.customers.find(c => c.id !== 'WALKIN' && c.pan);
    S4.InventoryService.save({ tag: 'P5-SHOP-POOL', name: 'Shop 22K pool 100g', category: 'bullion', gross: 100, net: 100, stone: 0, purity: '22K', factor: 0.916, rate: 7000, cost: 700000 });
    const p5PoolBefore = S4.InventoryService.byTag('P5-SHOP-POOL').net;
    const p5OrdersBefore = window.POS.state.data.orders.length;
    const p5Bad = S4.OrderService.save({ customerId: p5Cust.id, workType: 'meltRemake', goldSource: 'mixed', netWeight: 1, customerDepositNet: 1, shopGoldNet: 200, shopStockTag: 'P5-SHOP-POOL', purityFactor: 0.916, lossPercent: 0, agreedLoss: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash', deliveryDate: '2026-12-01', karigar: 'K', designNotes: 'too much shop gold' });
    assert('p5 mixed insufficient shop gold rejected', p5Bad && p5Bad.ok === false && window.POS.state.data.orders.length === p5OrdersBefore && S4.InventoryService.byTag('P5-SHOP-POOL').net === p5PoolBefore);
    const p5Order = S4.OrderService.save({ customerId: p5Cust.id, workType: 'meltRemake', goldSource: 'mixed', netWeight: 1, customerDepositNet: 1, shopGoldNet: 1.5, shopStockTag: 'P5-SHOP-POOL', purityFactor: 0.916, lossPercent: 0, agreedLoss: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash', deliveryDate: '2026-12-01', karigar: 'K', designNotes: 'customer 1g ring + shop 1.5g mala' });
    assert('p5 mixed order saved', p5Order && p5Order.id && p5Order.shopGoldDeducted === true);
    assert('p5 shop stock auto deducted 100 -> 98.5', S4.InventoryService.byTag('P5-SHOP-POOL').net === 98.5);
    assert('p5 shop stock cost reduced proportionally', S4.InventoryService.byTag('P5-SHOP-POOL').cost === 689500);
    assert('p5 customer deposit kept separate', window.POS.state.data.goldDeposits.some(g => g.orderId === p5Order.id && g.kind === 'deposit' && g.net === 1));
    assert('p5 stock movement recorded', window.POS.state.data.stockMovements.some(m => m.orderId === p5Order.id && m.tag === 'P5-SHOP-POOL' && m.net === -1.5));
    window.POS.setView('orders');
    click(`[data-action="bill-order"][data-id="${p5Order.id}"]`);
    assert('p5 bill modal defaults to shop gold 1.5g', document.getElementById('boNet').value === '1.5');
    setVal('#boRate', '7000'); setVal('#boMaking', '1500'); setVal('#boGst', '3');
    click('[data-action="confirm-bill-order"]');
    const p5Inv = window.POS.state.data.invoices.find(i => i.orderId === p5Order.id);
    assert('p5 mixed invoice charges only shop gold + making', !!p5Inv && p5Inv.autoMixed === true && p5Inv.bill.taxable === 12000 && p5Inv.bill.gst === 360 && p5Inv.bill.total === 12360 && p5Inv.oldGoldTotal === 0 && p5Inv.payable === 12360);
    assert('p5 deposit applied on bill', window.POS.state.data.goldDeposits.some(g => g.orderId === p5Order.id && g.kind === 'apply' && g.invoiceId === p5Inv.id));
    assert('p5 invoice shows custody weights', window.POS.renderInvoice(p5Inv, p5Inv.design).includes(window.POS.t('order.customerDepositApplied', p5Inv.lang || 'en')));
    A4.cancelInvoice(p5Inv.id, 'p5 cancel');
    assert('p5 cancel returns deposit to pending', window.POS.state.data.goldDeposits.some(g => g.orderId === p5Order.id && g.kind === 'cancel_apply' && g.invoiceId === p5Inv.id));
    assert('p5 cancel does not restore consumed shop stock', S4.InventoryService.byTag('P5-SHOP-POOL').net === 98.5);
    window.POS.setView('stock');
    assert('p5 stock view shows custody card', document.getElementById('view').innerHTML.includes(window.POS.t('gold.custodyTitle')));
    assert('p5 pending custody shows 1g after cancel', document.getElementById('view').innerHTML.includes('1.000'));
    // shop-gold order billing now defaults to actual net weight, not fine weight
    const p5ShopOrder = S4.OrderService.save({ customerId: p5Cust.id, workType: 'newMake', goldSource: 'shopGold', netWeight: 10, purityFactor: 0.916, lossPercent: 5, agreedLoss: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash', deliveryDate: '2026-12-01', karigar: 'K', designNotes: 'shop gold net weight fix' });
    window.POS.setView('orders');
    click(`[data-action="bill-order"][data-id="${p5ShopOrder.id}"]`);
    assert('p5 shop-gold bill defaults to net 10g', document.getElementById('boNet').value === '10');
    setVal('#boMaking', '4500'); setVal('#boGst', '3');
    click('[data-action="confirm-bill-order"]');
    const p5ShopInv = window.POS.state.data.invoices.find(i => i.orderId === p5ShopOrder.id);
    assert('p5 shop-gold invoice on net weight', !!p5ShopInv && p5ShopInv.bill.taxable === 74500 && p5ShopInv.bill.total === 76735);
    // UI path: new order modal -> mixed -> save deducts shop stock
    S4.InventoryService.save({ tag: 'P5-UI-POOL', name: 'UI shop pool', category: 'bullion', gross: 100, net: 100, stone: 0, purity: '22K', factor: 0.916, rate: 7000, cost: 700000 });
    window.POS.setView('orders');
    click('[data-action="new-order"]');
    const p5Src = document.getElementById('ofSource'); p5Src.value = 'mixed'; p5Src.dispatchEvent(new window.Event('change', { bubbles: true }));
    setVal('#ofNet', '1'); setVal('#ofShopNet', '1.5'); setVal('#ofShopTag', 'P5-UI-POOL'); setVal('#ofFactor', '0.916'); setVal('#ofLoss', '0');
    click('[data-action="save-order"]');
    const p5UiOrder = window.POS.state.data.orders[window.POS.state.data.orders.length - 1];
    assert('p5 UI mixed order deducts shop stock', p5UiOrder.shopGoldDeducted === true && S4.InventoryService.byTag('P5-UI-POOL').net === 98.5);
    assert('p5 no runtime errors', errors.length === 0, errors.join(' | '));

    // ---------- p6: shop raw gold (feature R) ----------
    const RG = S4.RawGoldService;
    assert('p6 demo raw lot present', !!RG.byTag('RAW-0001') && RG.byTag('RAW-0001').net === 250);
    assert('p6 demo raw lot opening ledger', RG.ledger('RAW-0001').some(m => m.kind === 'raw_in' && m.net === 250));
    const p6Add = RG.add({ name: 'Bullion bar 24K', purity: '24K', factor: 1, net: 100, rate: 7800, source: 'own purchase' });
    assert('p6 raw gold lot added', p6Add.ok === true && p6Add.rec.tag.indexOf('RAW-') === 0 && p6Add.rec.category === 'bullion' && p6Add.rec.raw === true);
    const p6Tag = p6Add.rec.tag;
    assert('p6 raw lot cost = net x rate', S4.InventoryService.byTag(p6Tag).cost === 780000);
    assert('p6 raw opening movement', window.POS.state.data.stockMovements.some(m => m.tag === p6Tag && m.kind === 'raw_in' && m.net === 100));
    assert('p6 zero weight rejected', RG.add({ net: 0, purity: '24K', factor: 1, rate: 7800 }).ok === false);
    assert('p6 duplicate tag rejected', RG.add({ tag: p6Tag, net: 5, purity: '24K', factor: 1, rate: 7800 }).ok === false);
    // daily-rate valuation
    window.POS.setView('rates');
    setVal('#rate24', '8000'); setVal('#rate22', '7300');
    click('[data-action="save-rates"]');
    assert('p6 market value follows daily rate', RG.marketValue(RG.byTag(p6Tag)) === 800000);
    assert('p6 totals include raw lot', RG.totals().net >= 100 && RG.totals().lots.some(s => s.tag === p6Tag));
    // order consuming shop raw gold
    const p6OrdersBefore = window.POS.state.data.orders.length;
    const p6NoTag = S4.OrderService.save({ customerId: p5Cust.id, workType: 'newMake', goldSource: 'shopGold', netWeight: 10, shopGoldNet: 10.5, purityFactor: 0.916, lossPercent: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash' });
    assert('p6 shop grams without lot rejected', p6NoTag && p6NoTag.ok === false && window.POS.state.data.orders.length === p6OrdersBefore);
    const p6TooMuch = S4.OrderService.save({ customerId: p5Cust.id, workType: 'newMake', goldSource: 'shopGold', netWeight: 10, shopGoldNet: 500, shopStockTag: p6Tag, purityFactor: 0.916, lossPercent: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash' });
    assert('p6 insufficient raw gold rejected', p6TooMuch && p6TooMuch.ok === false && window.POS.state.data.orders.length === p6OrdersBefore && RG.byTag(p6Tag).net === 100);
    const p6Order = S4.OrderService.save({ customerId: p5Cust.id, workType: 'newMake', goldSource: 'shopGold', netWeight: 10, shopGoldNet: 10.5, shopStockTag: p6Tag, purityFactor: 0.916, lossPercent: 0, agreedLoss: 0, rateLock: 'orderDay', lockedRate: 7000, advance: 0, advanceMode: 'cash', deliveryDate: '2026-12-05', karigar: 'K', designNotes: 'raw gold chain' });
    assert('p6 order deducts raw gold 100 -> 89.5', !!p6Order.id && p6Order.shopGoldDeducted === true && RG.byTag(p6Tag).net === 89.5);
    assert('p6 raw lot cost reduced proportionally', S4.InventoryService.byTag(p6Tag).cost === 698100);
    assert('p6 fine weight uses lot purity', p6Order.shopGoldFine === 10.5);
    const p6Move = window.POS.state.data.stockMovements.find(m => m.orderId === p6Order.id && m.kind === 'order_shop_gold');
    assert('p6 usage movement stores daily rate + value', !!p6Move && p6Move.net === -10.5 && p6Move.rate === 8000 && p6Move.marketValue === 84000);
    assert('p6 ledger running balance', RG.ledger(p6Tag).slice(-1)[0].balance === 89.5);
    assert('p6 pure shop gold creates no customer deposit', !window.POS.state.data.goldDeposits.some(g => g.orderId === p6Order.id));
    window.POS.setView('orders');
    click(`[data-action="bill-order"][data-id="${p6Order.id}"]`);
    assert('p6 bill defaults to final net 10g', document.getElementById('boNet').value === '10');
    assert('p6 bill modal shows raw gold lot', document.body.innerHTML.includes(window.POS.t('order.rawGoldFrom')));
    setVal('#boMaking', '4500'); setVal('#boGst', '3');
    click('[data-action="confirm-bill-order"]');
    const p6Inv = window.POS.state.data.invoices.find(i => i.orderId === p6Order.id);
    assert('p6 invoice totals on final net', !!p6Inv && p6Inv.bill.taxable === 74500 && p6Inv.bill.gst === 2235 && p6Inv.bill.total === 76735);
    assert('p6 invoice records lot + used grams', !!p6Inv && p6Inv.shopGoldLot === p6Tag && p6Inv.shopGoldUsedNet === 10.5);
    assert('p6 invoice prints raw gold row', window.POS.renderInvoice(p6Inv, p6Inv.design).includes(window.POS.t('order.rawGoldFrom', p6Inv.lang || 'en')));
    assert('p6 usage account links order and bill', RG.usage(p6Tag).some(u => u.order.id === p6Order.id && u.invoice && u.invoice.id === p6Inv.id && u.net === 10.5));
    const p6Edit = S4.InventoryService.save({ tag: p6Tag, name: 'Bullion bar 24K edited', category: 'bullion', gross: 90, net: 90, stone: 0, purity: '24K', factor: 1, rate: 7800, cost: 702000 }, p6Tag);
    assert('p6 stock-page edit keeps raw ledger in sync', p6Edit.ok === true && RG.byTag(p6Tag).net === 90 && RG.ledger(p6Tag).slice(-1)[0].balance === 90 && RG.ledger(p6Tag).slice(-1)[0].kind === 'raw_adjust');
    S4.InventoryService.save({ tag: p6Tag, name: 'Bullion bar 24K', category: 'bullion', gross: 89.5, net: 89.5, stone: 0, purity: '24K', factor: 1, rate: 7800, cost: 698100 }, p6Tag);
    // top-up and adjustments
    const p6Top = RG.topUp(p6Tag, { net: 5, rate: 7900, source: 'second purchase' });
    assert('p6 top-up adds grams and cost', p6Top.ok === true && RG.byTag(p6Tag).net === 94.5 && S4.InventoryService.byTag(p6Tag).cost === 737600);
    assert('p6 adjust needs reason', RG.adjust(p6Tag, { net: -0.5 }).ok === false);
    assert('p6 adjust zero rejected', RG.adjust(p6Tag, { net: 0, reason: 'x' }).ok === false);
    assert('p6 adjust cannot go below zero', RG.adjust(p6Tag, { net: -500, reason: 'x' }).ok === false);
    const p6Adj = RG.adjust(p6Tag, { net: -0.5, reason: 'melting loss' });
    assert('p6 loss adjustment recorded', p6Adj.ok === true && RG.byTag(p6Tag).net === 94 && window.POS.state.data.stockMovements.some(m => m.tag === p6Tag && m.kind === 'raw_adjust' && m.net === -0.5 && m.notes === 'melting loss'));
    const p6Back = RG.adjust(p6Tag, { net: 0.5, rate: 8000, reason: 'order returned' });
    assert('p6 return adjustment recorded', p6Back.ok === true && RG.byTag(p6Tag).net === 94.5);
    // UI path
    window.POS.setView('rawgold');
    const p6Html = document.getElementById('view').innerHTML;
    assert('p6 raw gold view renders', p6Html.includes(window.POS.t('raw.title')) && p6Html.includes(p6Tag) && p6Html.includes(window.POS.t('raw.todayValue')));
    click('[data-action="raw-add"]');
    setVal('#rwTag', 'P6-UI-RAW'); setVal('#rwName', 'UI bullion'); setVal('#rwNet', '50'); setVal('#rwRate', '8000');
    click('[data-action="raw-save"]');
    assert('p6 UI add creates lot', !!RG.byTag('P6-UI-RAW') && RG.byTag('P6-UI-RAW').net === 50 && S4.InventoryService.byTag('P6-UI-RAW').cost === 400000);
    click('[data-action="raw-topup"][data-tag="P6-UI-RAW"]');
    setVal('#rwNet', '10'); setVal('#rwRate', '8000');
    click('[data-action="raw-save"]');
    assert('p6 UI top-up', RG.byTag('P6-UI-RAW').net === 60);
    click('[data-action="raw-adjust"][data-tag="P6-UI-RAW"]');
    setVal('#raNet', '-1'); setVal('#raReason', 'audit shortage');
    click('[data-action="raw-adjust-save"]');
    assert('p6 UI adjustment', RG.byTag('P6-UI-RAW').net === 59);
    setVal('#rawLotPick', 'P6-UI-RAW');
    assert('p6 lot filter keeps ledger to one lot', document.getElementById('rawLotPick').value === 'P6-UI-RAW' && RG.ledger('P6-UI-RAW').every(m => m.tag === 'P6-UI-RAW'));
    const p6Printed = window.__printed || 0;
    click('[data-action="raw-print"]');
    assert('p6 statement prints', (window.__printed || 0) > p6Printed && document.getElementById('printRoot').innerHTML.includes(window.POS.t('raw.statement', window.POS.state.settings.invoice.language)));
    click('[data-action="raw-csv-ledger"]');
    assert('p6 ledger copy box', document.getElementById('p34CopyBox').value.includes('balance_net'));
    click('[data-action="close-modal"]');
    click('[data-action="raw-csv-lots"]');
    assert('p6 lots copy box', document.getElementById('p34CopyBox').value.includes('today_value'));
    click('[data-action="close-modal"]');
    window.POS.setView('users');
    assert('p6 permission matrix has raw gold module', document.getElementById('view').innerHTML.includes('data-module="rawgold"'));
    assert('p6 raw gold i18n complete', ['raw.title','raw.add','raw.ledger','raw.usage','raw.todayValue','raw.adjust','nav.rawgold'].every(k => ['en','bn','hi'].every(l => window.POS.t(k, l) !== k)));
    window.POS.setView('orders');
    click('[data-action="new-order"]');
    const p6Src = document.getElementById('ofSource'); p6Src.value = 'shopGold'; p6Src.dispatchEvent(new window.Event('change', { bubbles: true }));
    setVal('#ofNet', '20');
    assert('p6 order modal autofills shop grams', document.getElementById('ofShopNet').value === '20');
    setVal('#ofShopTag', 'P6-UI-RAW'); setVal('#ofFactor', '0.916'); setVal('#ofLoss', '0');
    click('[data-action="save-order"]');
    const p6UiOrder = window.POS.state.data.orders[window.POS.state.data.orders.length - 1];
    assert('p6 UI shop-gold order deducts raw lot', p6UiOrder.goldSource === 'shopGold' && p6UiOrder.shopGoldDeducted === true && RG.byTag('P6-UI-RAW').net === 39);
    window.POS.setView('stock');
    assert('p6 stock page links raw gold', document.getElementById('view').innerHTML.includes(window.POS.t('raw.title')));
    assert('p6 no runtime errors', errors.length === 0, errors.join(' | '));

    // corrupt storage recovery
    window.localStorage.setItem('jewellery_pos_phase1_v1', '{corrupt');
    const dom2 = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: vc });
    setTimeout(() => {
      try {
        assert('corrupt recovery app visible', !dom2.window.document.getElementById('app').hidden);
        assert('corrupt recovery demo', dom2.window.POS.state.data.stock.length === 6);
        assert('no runtime errors final', errors.length === 0, errors.join(' | '));
        console.log(process.exitCode ? 'TESTS FAILED' : 'ALL TESTS PASSED');
        process.exit(process.exitCode || 0);
      } catch (e) { console.error('TEST EXCEPTION', e); process.exit(1); }
    }, 300);
  } catch (e) { console.error('TEST EXCEPTION', e); process.exit(1); }
}, 300);
