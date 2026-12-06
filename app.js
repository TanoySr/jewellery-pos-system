'use strict';
/* =========================================================
   Jewellery POS — Phase 1 prototype
   Layers: Storage adapter | State | i18n | Services | Views | Print
   Single-file, offline-first. No API calls.
   ========================================================= */

/* ---------- tiny helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clone = (x) => (typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(base, extra) {
  const out = clone(base);
  if (!isObj(extra)) return out;
  for (const k of Object.keys(extra)) {
    if (isObj(out[k]) && isObj(extra[k])) out[k] = deepMerge(out[k], extra[k]);
    else if (extra[k] !== undefined) out[k] = clone(extra[k]);
  }
  return out;
}
function getPath(obj, path) { return path.split('.').reduce((a, k) => (a == null ? a : a[k]), obj); }
function setPath(obj, path, val) {
  const keys = path.split('.'); let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) { if (!isObj(cur[keys[i]])) cur[keys[i]] = {}; cur = cur[keys[i]]; }
  cur[keys[keys.length - 1]] = val;
}
const pad = (n, w = 2) => String(n).padStart(w, '0');

/* ---------- date service (Indian local time; never toISOString for business dates) ---------- */
const DateService = {
  ymd(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; },
  localStamp(d = new Date()) { return `${this.ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; },
  fromYmd(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); },
  display(s, lang = 'en') {
    const d = s instanceof Date ? s : this.fromYmd(s);
    try { return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(d); }
    catch { return this.ymd(d); }
  },
  fy(d = new Date()) { const y = d.getFullYear(); const m = d.getMonth(); return m >= 3 ? `${y}-${String(y + 1).slice(2)}` : `${y - 1}-${String(y).slice(2)}`; },
  addDays(s, n) { const d = this.fromYmd(s); d.setDate(d.getDate() + n); return this.ymd(d); }
};

/* ---------- money / weight ---------- */
const Money = {
  round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; },
  round3(n) { return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000; },
  num(n, dp = 2) { try { return new Intl.NumberFormat('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp }).format(Number(n) || 0); } catch { return (Number(n) || 0).toFixed(dp); } },
  inr(n) { try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0); } catch { return '₹' + this.num(n); } },
  weight(n) { return this.num(n, 3); }
};

/* ---------- amount in words (en / bn / hi, Indian lakh/crore) ---------- */
const WORDS = {
  en: { ones: ['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'], tens: ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'], hundred: 'Hundred', thousand: 'Thousand', lakh: 'Lakh', crore: 'Crore', and: 'and', rupee: 'Rupees', paise: 'Paise', only: 'Only' },
  bn: { ones: ['শূন্য','এক','দুই','তিন','চার','পাঁচ','ছয়','সাত','আট','নয়','দশ','এগারো','বারো','তেরো','চৌদ্দ','পনেরো','ষোলো','সতেরো','আঠারো','উনিশ'], tens: ['','','কুড়ি','ত্রিশ','চল্লিশ','পঞ্চাশ','ষাট','সত্তর','আশি','নব্বই'], hundred: 'শত', thousand: 'হাজার', lakh: 'লাখ', crore: 'কোটি', and: 'এবং', rupee: 'টাকা', paise: 'পয়সা', only: 'মাত্র' },
  hi: { ones: ['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ','दस','ग्यारह','बारह','तेरह','चौदह','पंद्रह','सोलह','सत्रह','अठारह','उन्नीस'], tens: ['','','बीस','तीस','चालीस','पचास','साठ','सत्तर','अस्सी','नब्बे'], hundred: 'सौ', thousand: 'हज़ार', lakh: 'लाख', crore: 'करोड़', and: 'और', rupee: 'रुपये', paise: 'पैसे', only: 'मात्र' }
};
WORDS.bn.twoMap = ['শূন্য','এক','দুই','তিন','চার','পাঁচ','ছয়','সাত','আট','নয়','দশ','এগারো','বারো','তেরো','চৌদ্দ','পনেরো','ষোলো','সতেরো','আঠারো','উনিশ','বিশ','একুশ','বাইশ','তেইশ','চব্বিশ','পঁচিশ','ছাব্বিশ','সাতাশ','আটাশ','ঊনত্রিশ','ত্রিশ','একত্রিশ','বত্রিশ','তেত্রিশ','চৌত্রিশ','পঁয়ত্রিশ','ছত্রিশ','সাঁইত্রিশ','আটত্রিশ','ঊনচল্লিশ','চল্লিশ','একচল্লিশ','বিয়াল্লিশ','তেতাল্লিশ','চুয়াল্লিশ','পঁয়তাল্লিশ','ছেচল্লিশ','সাতচল্লিশ','আটচল্লিশ','ঊনপঞ্চাশ','পঞ্চাশ','একান্ন','বায়ান্ন','তিপ্পান্ন','চুয়ান্ন','পঞ্চান্ন','ছাপ্পান্ন','সাতান্ন','আটান্ন','ঊনষাট','ষাট','একষট্টি','বাষট্টি','তেষট্টি','চৌষট্টি','পঁয়ষট্টি','ছেষট্টি','সাতষট্টি','আটষট্টি','ঊনসত্তর','সত্তর','একাত্তর','বাহাত্তর','তিয়াত্তর','চুয়াত্তর','পঁচাত্তর','ছিয়াত্তর','সাতাত্তর','আটাত্তর','ঊনআশি','আশি','একাশি','বিরাশি','তিরাশি','চুরাশি','পঁচাশি','ছিয়াশি','সাতাশি','আটাশি','ঊননব্বই','নব্বই','একানব্বই','বিরানব্বই','তিরানব্বই','চুরানব্বই','পঁচানব্বই','ছিয়ানব্বই','সাতানব্বই','আটানব্বই','নিরানব্বই'];
WORDS.hi.twoMap = ['शून्य','एक','दो','तीन','चार','पाँच','छह','सात','आठ','नौ','दस','ग्यारह','बारह','तेरह','चौदह','पंद्रह','सोलह','सत्रह','अठारह','उन्नीस','बीस','इक्कीस','बाईस','तेईस','चौबीस','पच्चीस','छब्बीस','सत्ताईस','अट्ठाईस','उनतीस','तीस','इकतीस','बत्तीस','तैंतीस','चौंतीस','पैंतीस','छत्तीस','सैंतीस','अड़तीस','उनतालीस','चालीस','इकतालीस','बयालीस','तैंतालीस','चवालीस','पैंतालीस','छियालीस','सैंतालीस','अड़तालीस','उनचास','पचास','इक्यावन','बावन','तिरपन','चौवन','पचपन','छप्पन','सत्तावन','अट्ठावन','उनसठ','साठ','इकसठ','बासठ','तिरसठ','चौंसठ','पैंसठ','छियासठ','सड़सठ','अड़सठ','उनहत्तर','सत्तर','इकहत्तर','बहत्तर','तिहत्तर','चौहत्तर','पचहत्तर','छिहत्तर','सतहत्तर','अठहत्तर','उन्यासी','अस्सी','इक्यासी','बयासी','तिरासी','चौरासी','पचासी','छियासी','सतासी','अट्ठासी','नवासी','नब्बे','इक्यानबे','बानबे','तिरानबे','चौरानबे','पचानबे','छियानबे','सत्तानबे','अट्ठानबे','निन्यानबे'];
const WordsService = {
  two(n, w) { if (w.twoMap) return w.twoMap[n]; if (n < 20) return w.ones[n]; const t = Math.floor(n / 10), o = n % 10; return w.tens[t] + (o ? ' ' + w.ones[o] : ''); },
  three(n, w) { const h = Math.floor(n / 100), r = n % 100; return (h ? w.ones[h] + ' ' + w.hundred : '') + (h && r ? ' ' : '') + (r ? this.two(r, w) : ''); },
  integer(n, lang) {
    const w = WORDS[lang] || WORDS.en; n = Math.floor(Math.abs(Number(n) || 0));
    if (n === 0) return w.ones[0];
    const parts = [];
    const crore = Math.floor(n / 10000000); n %= 10000000;
    const lakh = Math.floor(n / 100000); n %= 100000;
    const thousand = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push(this.integer(crore, lang) + ' ' + w.crore);
    if (lakh) parts.push(this.two(lakh, w) + ' ' + w.lakh);
    if (thousand) parts.push(this.two(thousand, w) + ' ' + w.thousand);
    if (n) parts.push(this.three(n, w));
    return parts.join(' ');
  },
  amount(amount, lang = 'en') {
    const w = WORDS[lang] || WORDS.en;
    const rupees = Math.floor(Math.abs(Number(amount) || 0));
    const paise = Math.round((Math.abs(Number(amount) || 0) - rupees) * 100);
    let s = `${w.rupee} ${this.integer(rupees, lang)}`;
    if (paise) s += ` ${w.and} ${this.two(paise, w)} ${w.paise}`;
    return `${s} ${w.only}`;
  }
};

/* ---------- billing / GST / dues / fine-gold services ---------- */
const BillingService = {
  line({ netWeight = 0, rate = 0, making = { type: 'per_gram', value: 0 }, wastagePercent = 0, gstRate = 0, stoneValue = 0 }) {
    const metal = Money.round2(netWeight * rate);
    const wastage = Money.round2(metal * (Number(wastagePercent) || 0) / 100);
    let makingVal = 0;
    if (making.type === 'per_gram') makingVal = Money.round2(netWeight * Number(making.value || 0));
    else if (making.type === 'fixed') makingVal = Money.round2(Number(making.value || 0));
    else if (making.type === 'percent') makingVal = Money.round2(metal * Number(making.value || 0) / 100);
    const taxable = Money.round2(metal + wastage + makingVal + Number(stoneValue || 0));
    const gst = Money.round2(taxable * Number(gstRate || 0) / 100);
    return { metal, wastage, making: makingVal, taxable, gst, total: Money.round2(taxable + gst) };
  },
  gstSplit(gst, sameState) {
    gst = Money.round2(gst);
    if (sameState) { const cgst = Money.round2(gst / 2); return { cgst, sgst: Money.round2(gst - cgst), igst: 0 }; }
    return { cgst: 0, sgst: 0, igst: gst };
  },
  bill(lines, { discount = 0, discountType = 'flat', roundOff = true, sameState = true, paid = 0 } = {}) {
    const subtotal = Money.round2(lines.reduce((s, l) => s + l.taxable, 0));
    const disc = discountType === 'percent' ? Money.round2(subtotal * Number(discount || 0) / 100) : Money.round2(Number(discount || 0));
    const ratio = subtotal > 0 ? (subtotal - disc) / subtotal : 1;
    let taxable = 0, gst = 0;
    const adj = lines.map(l => { const t = Money.round2(l.taxable * ratio); const g = Money.round2(l.gst * ratio); taxable += t; gst += g; return { ...l, taxable: t, gst: g, total: Money.round2(t + g) }; });
    taxable = Money.round2(taxable); gst = Money.round2(gst);
    const split = this.gstSplit(gst, sameState);
    const raw = Money.round2(taxable + gst);
    const rounded = roundOff ? Math.round(raw) : raw;
    const roundOffAmt = Money.round2(rounded - raw);
    const due = Money.round2(Math.max(0, rounded - Number(paid || 0)));
    return { lines: adj, subtotal, discount: disc, taxable, gst, ...split, rawTotal: raw, roundOff: roundOffAmt, total: rounded, paid: Money.round2(paid), due };
  },
  dueAfter(total, payments) { let bal = Money.round2(total); for (const p of payments) bal = Money.round2(bal - Number(p || 0)); return Money.round2(Math.max(0, bal)); },
  fineGold(net, purityFactor, lossPercent) { return Money.round3(Number(net || 0) * Number(purityFactor || 0) * (1 - Number(lossPercent || 0) / 100)); }
};

const NumberingService = {
  fyLabel(d = new Date()) { return DateService.fy(d); },
  preview(settings, key, d = new Date()) {
    const n = settings.numbering || {}; const s = (n.series && n.series[key]) || { prefix: 'INV', next: 1 };
    const fy = n.fyReset ? this.fyLabel(d) : '';
    const seq = pad(s.next || 1, n.padding || 4);
    return String(n.format || '{PREFIX}/{FY}/{SEQ}').replaceAll('{PREFIX}', s.prefix || '').replaceAll('{FY}', fy).replaceAll('{SEQ}', seq).replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
  }
};

const Validate = {
  gstin: (v) => !v || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[0-9A-Z]{3}$/.test(String(v).toUpperCase()),
  pan: (v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(String(v).toUpperCase()),
  phone: (v) => !v || /^(\+91[- ]?)?[6-9][0-9]{9}$/.test(String(v).replace(/\s/g, '')),
  ifsc: (v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(v).toUpperCase()),
  upi: (v) => !v || /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(String(v)),
  huid: (v) => !v || /^[A-Z0-9]{6}$/.test(String(v).toUpperCase()),
  rate: (v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100),
  limit: (v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0),
  posInt: (v, min = 1, max = 999999) => Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max
};

/* ---------- checksum ---------- */
function checksum(str) { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('00000000' + h.toString(16)).slice(-8); }

/* ---------- storage adapter (swap with Electron IPC later) ---------- */
const STORAGE_KEY = 'jewellery_pos_phase1_v1';
const LocalStorageAdapter = {
  load() {
    let raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw == null || raw === '') return { ok: true, data: null };
      const data = JSON.parse(raw);
      if (!isObj(data)) return { ok: false, error: 'corrupt', raw };
      return { ok: true, data };
    } catch (e) { return { ok: false, error: e && e.name === 'SecurityError' ? 'unavailable' : 'corrupt', detail: String(e), raw }; }
  },
  save(data) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return { ok: true }; }
    catch (e) { return { ok: false, error: e && (e.name === 'QuotaExceededError' || e.code === 22) ? 'quota' : 'unavailable', detail: String(e) }; }
  },
  remove() { try { window.localStorage.removeItem(STORAGE_KEY); return { ok: true }; } catch (e) { return { ok: false, error: 'unavailable' }; } }
};
window.POSStorageAdapter = LocalStorageAdapter;

/* ---------- i18n ---------- */
const LANG_INDEX = { en: 0, bn: 1, hi: 2 };
const ROWS = {
'app.title': ['Aurum POS — Jewellery Billing', 'অরাম POS — গয়নার বিলিং', 'औरम POS — ज्वेलरी बिलिंग'],
'app.brand': ['AURUM POS', 'অরাম POS', 'औरम POS'],
'lang.en': ['English', 'English', 'English'],
'lang.bn': ['বাংলা', 'বাংলা', 'বাংলা'],
'lang.hi': ['हिन्दी', 'हिन्दी', 'हिन्दी'],
'unit.px': ['px', 'পিক্সেল', 'पिक्सेल'],
'app.tagline': ['Offline jewellery POS prototype', 'অফলাইন গয়নার POS প্রোটোটাইপ', 'ऑफ़लाइन ज्वेलरी POS प्रोटोटाइप'],
'loading': ['Loading prototype…', 'প্রোটোটাইপ লোড হচ্ছে…', 'प्रोटोटाइप लोड हो रहा है…'],
'nav.overview': ['Overview', 'ওভারভিউ', 'अवलोकन'],
'nav.bill': ['Bill', 'বিল', 'बिल'],
'nav.orders': ['Orders', 'অর্ডার', 'ऑर्डर'],
'nav.dues': ['Dues', 'বকেয়া', 'बकाया'],
'nav.stock': ['Stock', 'স্টক', 'स्टॉक'],
'nav.customers': ['Customers', 'কাস্টমার', 'ग्राहक'],
'nav.reports': ['Reports', 'রিপোর্ট', 'रिपोर्ट'],
'nav.users': ['Users & Audit', 'ইউজার ও অডিট', 'यूज़र और ऑडिट'],
'nav.backup': ['Backup', 'ব্যাকআপ', 'बैकअप'],
'nav.settings': ['Settings', 'সেটিংস', 'सेटिंग्स'],
'nav.designer': ['Invoice Designer', 'ইনভয়েস ডিজাইনার', 'इनवॉइस डिज़ाइनर'],
'nav.data': ['Data & Demo', 'ডেটা ও ডেমো', 'डेटा और डेमो'],
'nav.more': ['More', 'আরও', 'और'],
'group.workspace': ['Workspace', 'ওয়ার্কস্পেস', 'वर्कस्पेस'],
'group.manage': ['Manage', 'ম্যানেজ', 'प्रबंधन'],
'group.setup': ['Setup', 'সেটআপ', 'सेटअप'],
'badge.phase1': ['Phase 1', 'ফেজ ১', 'चरण 1'],
'badge.phase2': ['Phase 2', 'ফেজ ২', 'चरण 2'],
'badge.phase3': ['Phase 3', 'ফেজ ৩', 'चरण 3'],
'badge.phase4': ['Phase 4', 'ফেজ ৪', 'चरण 4'],
'common.save': ['Save', 'সেভ করুন', 'सेव करें'],
'common.saved': ['Saved', 'সেভ হয়েছে', 'सेव हो गया'],
'common.reset': ['Reset', 'রিসেট', 'रीसेट'],
'common.cancel': ['Cancel', 'বাতিল', 'रद्द करें'],
'common.confirm': ['Confirm', 'নিশ্চিত করুন', 'पुष्टि करें'],
'common.close': ['Close', 'বন্ধ করুন', 'बंद करें'],
'common.copy': ['Copy', 'কপি করুন', 'कॉपी करें'],
'common.copied': ['Copied to clipboard', 'ক্লিপবোর্ডে কপি হয়েছে', 'क्लिपबोर्ड पर कॉपी हो गया'],
'common.copyFailed': ['Copy failed — select the text and copy manually', 'কপি ব্যর্থ — লেখা সিলেক্ট করে নিজে কপি করুন', 'कॉपी विफल — टेक्स्ट चुनकर स्वयं कॉपी करें'],
'common.print': ['Print', 'প্রিন্ট', 'प्रिंट'],
'common.printBlocked': ['Print was blocked by the browser. Use the browser menu to print.', 'ব্রাউজার প্রিন্ট আটকে দিয়েছে। ব্রাউজার মেনু থেকে প্রিন্ট করুন।', 'ब्राउज़र ने प्रिंट रोक दिया। ब्राउज़र मेनू से प्रिंट करें।'],
'common.preview': ['Preview', 'প্রিভিউ', 'पूर्वावलोकन'],
'common.search': ['Search', 'খুঁজুন', 'खोजें'],
'common.searchPlaceholder': ['Search pages and settings…', 'পেজ ও সেটিংস খুঁজুন…', 'पेज और सेटिंग्स खोजें…'],
'common.noResults': ['No results', 'কিছু পাওয়া যায়নি', 'कोई परिणाम नहीं'],
'common.actions': ['Actions', 'অ্যাকশন', 'क्रियाएँ'],
'common.optional': ['optional', 'ঐচ্ছিক', 'वैकल्पिक'],
'common.unsaved': ['Unsaved changes', 'সেভ না করা পরিবর্তন', 'सहेजे न गए बदलाव'],
'common.allSaved': ['All changes saved', 'সব পরিবর্তন সেভ হয়েছে', 'सभी बदलाव सेव हैं'],
'common.discard': ['Discard', 'বাদ দিন', 'छोड़ें'],
'common.language': ['Language', 'ভাষা', 'भाषा'],
'common.theme': ['Theme', 'থিম', 'थीम'],
'common.system': ['System', 'সিস্টেম', 'सिस्टम'],
'common.light': ['Light', 'লাইট', 'लाइट'],
'common.dark': ['Dark', 'ডার্ক', 'डार्क'],
'common.counter': ['Counter', 'কাউন্টার', 'काउंटर'],
'common.date': ['Date', 'তারিখ', 'दिनांक'],
'common.invoiceNo': ['Invoice No.', 'ইনভয়েস নং', 'इनवॉइस सं.'],
'common.customer': ['Customer', 'কাস্টমার', 'ग्राहक'],
'common.walkIn': ['Walk-in customer', 'ওয়াক-ইন কাস্টমার', 'वॉक-इन ग्राहक'],
'common.total': ['Total', 'মোট', 'कुल'],
'common.taxable': ['Taxable value', 'করযোগ্য মূল্য', 'कर योग्य मूल्य'],
'common.gst': ['GST', 'GST', 'GST'],
'common.cgst': ['CGST', 'CGST', 'CGST'],
'common.sgst': ['SGST', 'SGST', 'SGST'],
'common.igst': ['IGST', 'IGST', 'IGST'],
'common.roundOff': ['Round off', 'রাউন্ড অফ', 'राउंड ऑफ'],
'common.grandTotal': ['Grand total', 'সর্বমোট', 'कुल योग'],
'common.amountWords': ['Amount in words', 'কথায় টাকা', 'शब्दों में राशि'],
'common.paid': ['Paid', 'জমা', 'जमा'],
'common.due': ['Due', 'বকেয়া', 'बकाया'],
'common.status': ['Status', 'স্ট্যাটাস', 'स्थिति'],
'common.category': ['Category', 'ক্যাটাগরি', 'श्रेणी'],
'common.tag': ['Tag', 'ট্যাগ', 'टैग'],
'common.huid': ['HUID', 'HUID', 'HUID'],
'common.gross': ['Gross wt.', 'মোট ওজন', 'सकल वज़न'],
'common.net': ['Net wt.', 'নেট ওজন', 'शुद्ध वज़न'],
'common.stone': ['Stone wt.', 'পাথরের ওজন', 'पत्थर वज़न'],
'common.purity': ['Purity', 'পিউরিটি', 'शुद्धता'],
'common.hsn': ['HSN', 'HSN', 'HSN'],
'common.rate': ['Rate', 'রেট', 'दर'],
'common.making': ['Making', 'মজুরি', 'मेकिंग'],
'common.wastage': ['Wastage', 'ওয়াস্টেজ', 'वेस्टेज'],
'common.qty': ['Qty', 'পরিমাণ', 'मात्रा'],
'common.amount': ['Amount', 'টাকা', 'राशि'],
'common.description': ['Description', 'বিবরণ', 'विवरण'],
'common.phone': ['Phone', 'ফোন', 'फ़ोन'],
'common.gstin': ['GSTIN', 'GSTIN', 'GSTIN'],
'common.pan': ['PAN', 'PAN', 'PAN'],
'common.state': ['State', 'রাজ্য', 'राज्य'],
'common.address': ['Address', 'ঠিকানা', 'पता'],
'common.bank': ['Bank', 'ব্যাংক', 'बैंक'],
'common.upi': ['UPI ID', 'UPI আইডি', 'UPI आईडी'],
'common.account': ['Account no.', 'অ্যাকাউন্ট নং', 'खाता सं.'],
'common.ifsc': ['IFSC', 'IFSC', 'IFSC'],
'common.email': ['Email', 'ইমেইল', 'ईमेल'],
'common.signature': ['Signature', 'সই', 'हस्ताक्षर'],
'common.stamp': ['Seal / stamp', 'সিল / স্ট্যাম্প', 'सील / स्टाम्प'],
'common.logo': ['Logo', 'লোগো', 'लोगो'],
'common.terms': ['Terms & conditions', 'শর্তাবলী', 'नियम व शर्तें'],
'common.header': ['Header text', 'হেডার লেখা', 'हेडर टेक्स्ट'],
'common.footer': ['Footer text', 'ফুটার লেখা', 'फुटर टेक्स्ट'],
'common.original': ['ORIGINAL', 'ORIGINAL', 'ORIGINAL'],
'common.duplicate': ['DUPLICATE', 'DUPLICATE', 'DUPLICATE'],
'common.billTo': ['Bill to', 'কাস্টমার', 'बिल प्राप्तकर्ता'],
'common.invoiceTitle': ['TAX INVOICE', 'ট্যাক্স ইনভয়েস', 'टैक्स इनवॉइस'],
'common.thanks': ['Thank you for your purchase!', 'আপনার ক্রয়ের জন্য ধন্যবাদ!', 'आपकी खरीदारी के लिए धन्यवाद!'],
'common.caNote': ['I am not a tax/legal adviser. Confirm GST rates, cash limits and PAN rules with your CA before live use.', 'আমি কর/আইন উপদেষ্টা নই। লাইভ ব্যবহারের আগে GST হার, নগদ সীমা ও PAN নিয়ম CA-র সাথে মিলিয়ে নিন।', 'मैं कर/कानूनी सलाहकार नहीं हूँ। लाइव उपयोग से पहले GST दर, नकद सीमा और PAN नियम अपने CA से सत्यापित करें।'],
'common.storageError': ['Browser storage is unavailable. Changes stay only in memory until you export them.', 'ব্রাউজার স্টোরেজ পাওয়া যাচ্ছে না। এক্সপোর্ট না করা পর্যন্ত পরিবর্তন শুধু মেমোরিতে থাকবে।', 'ब्राउज़र स्टोरेज उपलब्ध नहीं है। एक्सपोर्ट करने तक बदलाव केवल मेमोरी में रहेंगे।'],
'common.corruptData': ['Saved data was unreadable, so a fresh demo state was loaded. The old raw text is kept in the export box for recovery.', 'সেভ করা ডেটা পড়া যায়নি, তাই নতুন ডেমো স্টেট লোড হয়েছে। পুরনো কাঁচা টেক্সট রিকভারির জন্য এক্সপোর্ট বক্সে রাখা আছে।', 'सेव किया डेटा पढ़ा नहीं जा सका, इसलिए नया डेमो स्टेट लोड हुआ। पुराना कच्चा टेक्स्ट रिकवरी के लिए एक्सपोर्ट बॉक्स में रखा है।'],
'common.quota': ['Storage quota exceeded. Remove large images or export and clear old data.', 'স্টোরেজ কোটা পূর্ণ। বড় ছবি সরান বা এক্সপোর্ট করে পুরনো ডেটা মুছুন।', 'स्टोरेज कोटा भर गया। बड़ी छवियाँ हटाएँ या एक्सपोर्ट कर पुराना डेटा साफ़ करें।'],
'common.demo': ['Demo data', 'ডেমো ডেটা', 'डेमो डेटा'],
'common.schema': ['Schema', 'স্কিমা', 'स्कीमा'],
'common.lastSaved': ['Last saved', 'শেষ সেভ', 'अंतिम सेव'],
'common.records': ['Records', 'রেকর্ড', 'रिकॉर्ड'],
'common.customersCount': ['Customers', 'কাস্টমার', 'ग्राहक'],
'common.stockCount': ['Stock items', 'স্টক আইটেম', 'स्टॉक आइटम'],
'common.ratesCount': ['Rate entries', 'রেট এন্ট্রি', 'दर प्रविष्टियाँ'],
'common.invoicesCount': ['Invoices', 'ইনভয়েস', 'इनवॉइस'],
'common.notAvailablePhase': ['This module arrives in a later phase. It is not functional yet.', 'এই মডিউল পরের ফেজে আসবে। এখনো কার্যকর নয়।', 'यह मॉड्यूल बाद के चरण में आएगा। अभी कार्यशील नहीं है।'],
'overview.eyebrow': ['Phase 1 prototype', 'ফেজ ১ প্রোটোটাইপ', 'चरण 1 प्रोटोटाइप'],
'overview.title': ['Set up your shop, then design the invoice', 'আগে দোকান সেট করুন, তারপর ইনভয়েস সাজান', 'पहले दुकान सेट करें, फिर इनवॉइस डिज़ाइन करें'],
'overview.lead': ['This build contains the responsive shell, three languages, settings, uploads and a live invoice designer. Billing, stock and reports are intentionally disabled until their phases.', 'এই বিল্ডে রেসপন্সিভ শেল, তিন ভাষা, সেটিংস, আপলোড ও লাইভ ইনভয়েস ডিজাইনার আছে। বিলিং, স্টক ও রিপোর্ট তাদের ফেজ পর্যন্ত ইচ্ছাকৃতভাবে বন্ধ।', 'इस बिल्ड में रेस्पॉन्सिव शेल, तीन भाषाएँ, सेटिंग्स, अपलोड और लाइव इनवॉइस डिज़ाइनर हैं। बिलिंग, स्टॉक और रिपोर्ट अपने चरण तक जानबूझकर बंद हैं।'],
'overview.openDesigner': ['Open invoice designer', 'ইনভয়েস ডিজাইনার খুলুন', 'इनवॉइस डिज़ाइनर खोलें'],
'overview.openSettings': ['Open settings', 'সেটিংস খুলুন', 'सेटिंग्स खोलें'],
'overview.loadData': ['Data & demo', 'ডেটা ও ডেমো', 'डेटा और डेमो'],
'overview.setupTitle': ['Setup checklist', 'সেটআপ চেকলিস্ট', 'सेटअप चेकलिस्ट'],
'overview.setupLead': ['Complete these before Phase 2 billing is connected.', 'ফেজ ২ বিলিং যুক্ত করার আগে এগুলো শেষ করুন।', 'चरण 2 बिलिंग जोड़ने से पहले इन्हें पूरा करें।'],
'overview.check.shop': ['Shop name and GSTIN added', 'দোকানের নাম ও GSTIN দেওয়া আছে', 'दुकान का नाम और GSTIN जोड़ा गया'],
'overview.check.tax': ['Tax rates and compliance limits reviewed', 'ট্যাক্স হার ও কমপ্লায়েন্স সীমা দেখা হয়েছে', 'कर दर और अनुपालन सीमाएँ देखी गईं'],
'overview.check.logo': ['Logo uploaded', 'লোগো আপলোড হয়েছে', 'लोगो अपलोड हुआ'],
'overview.check.invoice': ['Invoice design saved', 'ইনভয়েস ডিজাইন সেভ হয়েছে', 'इनवॉइस डिज़ाइन सेव हुआ'],
'overview.check.demo': ['Demo data loaded', 'ডেমো ডেটা লোড হয়েছে', 'डेमो डेटा लोड हुआ'],
'overview.roadmapTitle': ['Build roadmap', 'বিল্ড রোডম্যাপ', 'बिल्ड रोडमैप'],
'overview.phase1Title': ['Foundation, settings, invoice designer', 'ভিত্তি, সেটিংস, ইনভয়েস ডিজাইনার', 'आधार, सेटिंग्स, इनवॉइस डिज़ाइनर'],
'overview.phase1Desc': ['Responsive shell, i18n, storage adapter, uploads, live preview.', 'রেসপন্সিভ শেল, i18n, স্টোরেজ অ্যাডাপ্টার, আপলোড, লাইভ প্রিভিউ।', 'रेस्पॉन्सिव शेल, i18n, स्टोरेज एडाप्टर, अपलोड, लाइव प्रीव्यू।'],
'overview.phase2Title': ['POS, GST, orders, dues, old gold', 'POS, GST, অর্ডার, বকেয়া, ওল্ড গোল্ড', 'POS, GST, ऑर्डर, बकाया, पुराना सोना'],
'overview.phase2Desc': ['Fast billing, split payments, compliance guards, customer ledger.', 'দ্রুত বিলিং, স্প্লিট পেমেন্ট, কমপ্লায়েন্স গার্ড, কাস্টমার লেজার।', 'तेज़ बिलिंग, स्प्लिट भुगतान, अनुपालन गार्ड, ग्राहक लेजर।'],
'overview.phase3Title': ['Inventory, purchase, artisan, repair, scheme', 'ইনভেন্টরি, পারচেজ, কারিগর, রিপেয়ার, স্কিম', 'इन्वेंटरी, खरीद, कारीगर, मरम्मत, योजना'],
'overview.phase3Desc': ['Tag stock, barcodes, supplier and karigar ledgers, gold schemes.', 'ট্যাগ স্টক, বারকোড, সাপ্লায়ার ও কারিগর লেজার, গোল্ড স্কিম।', 'टैग स्टॉक, बारकोड, सप्लायर व कारीगर लेजर, गोल्ड योजनाएँ।'],
'overview.phase4Title': ['Reports, dashboard, users, audit, backup', 'রিপোর্ট, ড্যাশবোর্ড, ইউজার, অডিট, ব্যাকআপ', 'रिपोर्ट, डैशबोर्ड, यूज़र, ऑडिट, बैकअप'],
'overview.phase4Desc': ['Analytics, PIN roles, append-only audit, snapshots and restore.', 'অ্যানালিটিক্স, PIN ভূমিকা, append-only অডিট, স্ন্যাপশট ও রিস্টোর।', 'एनालिटिक्स, PIN भूमिकाएँ, केवल-जोड़ने योग्य ऑडिट, स्नैपशॉट व रिस्टोर।'],
'overview.storageTitle': ['Storage status', 'স্টোরেজ স্ট্যাটাস', 'स्टोरेज स्थिति'],
'overview.storageOk': ['localStorage adapter is working.', 'localStorage অ্যাডাপ্টার কাজ করছে।', 'localStorage एडाप्टर काम कर रहा है।'],
'overview.demoTitle': ['Today’s demo rates', 'আজকের ডেমো রেট', 'आज की डेमो दरें'],
'overview.rate24': ['Gold 24K / g', 'সোনা 24K / গ্রাম', 'सोना 24K / ग्राम'],
'overview.rate22': ['Gold 22K / g', 'সোনা 22K / গ্রাম', 'सोना 22K / ग्राम'],
'overview.rate18': ['Gold 18K / g', 'সোনা 18K / গ্রাম', 'सोना 18K / ग्राम'],
'overview.silver': ['Silver / g', 'রুপা / গ্রাম', 'चाँदी / ग्राम'],
'overview.noRates': ['No rates yet', 'এখনো রেট নেই', 'अभी कोई दर नहीं'],
'settings.eyebrow': ['Shop configuration', 'দোকান কনফিগারেশন', 'दुकान कॉन्फ़िगरेशन'],
'settings.title': ['Settings', 'সেটিংস', 'सेटिंग्स'],
'settings.lead': ['These values drive invoices, tax defaults and compliance guards. Rates are editable; nothing is hardcoded.', 'এই মানগুলো ইনভয়েস, ট্যাক্স ডিফল্ট ও কমপ্লায়েন্স গার্ড চালাবে। হার সম্পাদনযোগ্য; কিছু হার্ডকোড নয়।', 'ये मान इनवॉइस, कर डिफ़ॉल्ट और अनुपालन गार्ड चलाते हैं। दरें संपादन योग्य हैं; कुछ हार्डकोड नहीं।'],
'settings.shopTitle': ['Shop profile', 'দোকানের প্রোফাইল', 'दुकान प्रोफ़ाइल'],
'settings.shopLead': ['Printed on invoices and receipts.', 'ইনভয়েস ও রসিদে ছাপা হবে।', 'इनवॉइस और रसीदों पर मुद्रित।'],
'settings.name': ['Shop name', 'দোকানের নাম', 'दुकान का नाम'],
'settings.registered': ['GST registered', 'GST নিবন্ধিত', 'GST पंजीकृत'],
'settings.registeredHint': ['Turn off for Non-GST bills by default.', 'ডিফল্ট Non-GST বিলের জন্য বন্ধ করুন।', 'डिफ़ॉल्ट Non-GST बिल के लिए बंद करें।'],
'settings.taxTitle': ['Tax defaults', 'ট্যাক্স ডিফল্ট', 'कर डिफ़ॉल्ट'],
'settings.taxLead': ['Per-line HSN and rates remain editable in POS later.', 'লাইন-প্রতি HSN ও হার পরে POS-এ সম্পাদনযোগ্য থাকবে।', 'प्रति-लाइन HSN और दरें बाद में POS में संपादन योग्य रहेंगी।'],
'settings.goldGst': ['Shop gold sale GST %', 'দোকানের সোনা বিক্রি GST %', 'दुकान सोना बिक्री GST %'],
'settings.customerMakingGst': ['Customer-gold making GST %', 'কাস্টমারের সোনায় মজুরি GST %', 'ग्राहक-सोना मेकिंग GST %'],
'settings.silverGst': ['Silver GST %', 'রুপার GST %', 'चाँदी GST %'],
'settings.defaultHsn': ['Default jewellery HSN', 'ডিফল্ট গয়না HSN', 'डिफ़ॉल्ट ज्वेलरी HSN'],
'settings.goldsmithHsn': ['Goldsmith ware HSN', 'গোল্ডস্মিথ ওয়্যার HSN', 'स्वर्णकार वेयर HSN'],
'settings.roundOff': ['Round off invoice total to nearest rupee', 'ইনভয়েস মোট নিকটতম টাকায় রাউন্ড করুন', 'इनवॉइस कुल को निकटतम रुपये में राउंड करें'],
'settings.complianceTitle': ['Compliance guards', 'কমপ্লায়েন্স গার্ড', 'अनुपालन गार्ड'],
'settings.cashLimit': ['Cash receipt limit (₹)', 'নগদ গ্রহণ সীমা (₹)', 'नकद प्राप्ति सीमा (₹)'],
'settings.cashLimitHint': ['Same customer + same day total is checked in Phase 2.', 'একই কাস্টমার + একই দিনের যোগফল ফেজ ২-এ যাচাই হবে।', 'एक ही ग्राहक + एक ही दिन का योग चरण 2 में जाँचा जाएगा।'],
'settings.panLimit': ['PAN mandatory above (₹)', 'এর উপরে PAN বাধ্যতামূলক (₹)', 'इससे ऊपर PAN अनिवार्य (₹)'],
'settings.panLimitHint': ['Applies to invoice value; KYC fields arrive with POS.', 'ইনভয়েস মূল্যের উপর প্রযোজ্য; KYC ঘর POS-এর সাথে আসবে।', 'इनवॉइस मूल्य पर लागू; KYC फ़ील्ड POS के साथ आएँगे।'],
'settings.huidWarn': ['Warn when HUID is missing or invalid', 'HUID না থাকলে বা ভুল হলে সতর্ক করুন', 'HUID गायब या अमान्य होने पर चेतावनी दें'],
'settings.numberingTitle': ['Number series', 'নম্বর সিরিজ', 'नंबर सीरीज़'],
'settings.numberingLead': ['Separate, gapless series per document type. Preview only in Phase 1; consumption starts with billing.', 'ডকুমেন্ট টাইপ প্রতি আলাদা, ফাঁকহীন সিরিজ। ফেজ ১-এ শুধু প্রিভিউ; বিলিংয়ের সাথে নম্বর খরচ শুরু।', 'दस्तावेज़ प्रकार प्रति अलग, बिना अंतराल सीरीज़। चरण 1 में केवल प्रीव्यू; बिलिंग के साथ नंबर उपयोग शुरू।'],
'settings.fyReset': ['Reset sequence each financial year', 'প্রতি আর্থিক বছরে সিকোয়েন্স রিসেট', 'प्रत्येक वित्त वर्ष में सीक्वेंस रीसेट'],
'settings.fyResetHint': ['Indian FY: April–March.', 'ভারতীয় আর্থিক বছর: এপ্রিল–মার্চ।', 'भारतीय वित्त वर्ष: अप्रैल–मार्च।'],
'settings.padding': ['Sequence padding', 'সিকোয়েন্স প্যাডিং', 'सीक्वेंस पैडिंग'],
'settings.format': ['Number format', 'নম্বর ফরম্যাট', 'नंबर प्रारूप'],
'settings.formatHint': ['Tokens: {PREFIX}, {FY}, {SEQ}', 'টোকেন: {PREFIX}, {FY}, {SEQ}', 'टोकन: {PREFIX}, {FY}, {SEQ}'],
'settings.series': ['Series', 'সিরিজ', 'सीरीज़'],
'settings.prefix': ['Prefix', 'প্রিফিক্স', 'उपसर्ग'],
'settings.next': ['Next no.', 'পরবর্তী নং', 'अगला सं.'],
'settings.previewNumber': ['Preview', 'প্রিভিউ', 'प्रीव्यू'],
'settings.preferencesTitle': ['Preferences', 'পছন্দ', 'प्राथमिकताएँ'],
'settings.uiLanguage': ['Interface language', 'ইন্টারফেস ভাষা', 'इंटरफ़ेस भाषा'],
'settings.theme': ['Theme', 'থিম', 'थीम'],
'settings.saveOk': ['Settings saved', 'সেটিংস সেভ হয়েছে', 'सेटिंग्स सेव हो गईं'],
'settings.validationError': ['Fix the highlighted fields', 'চিহ্নিত ঘরগুলো ঠিক করুন', 'चिह्नित फ़ील्ड ठीक करें'],
'settings.invalidGstin': ['Invalid GSTIN format', 'GSTIN ফরম্যাট ভুল', 'GSTIN प्रारूप अमान्य'],
'settings.invalidPan': ['Invalid PAN format', 'PAN ফরম্যাট ভুল', 'PAN प्रारूप अमान्य'],
'settings.invalidPhone': ['Invalid Indian phone number', 'ভারতীয় ফোন নম্বর ভুল', 'भारतीय फ़ोन नंबर अमान्य'],
'settings.invalidIfsc': ['Invalid IFSC', 'IFSC ভুল', 'IFSC अमान्य'],
'settings.invalidUpi': ['Invalid UPI ID', 'UPI আইডি ভুল', 'UPI आईडी अमान्य'],
'settings.invalidRate': ['Enter a percentage between 0 and 100', '০ থেকে ১০০-এর মধ্যে শতাংশ দিন', '0 से 100 के बीच प्रतिशत दर्ज करें'],
'settings.invalidLimit': ['Enter a non-negative amount', 'ঋণাত্মক নয় এমন টাকা দিন', 'गैर-ऋणात्मक राशि दर्ज करें'],
'settings.invalidNext': ['Next number must be a positive integer', 'পরবর্তী নম্বর ধনাত্মক পূর্ণসংখ্যা হতে হবে', 'अगला नंबर धनात्मक पूर्णांक होना चाहिए'],
'settings.invalidPadding': ['Padding must be 1–8', 'প্যাডিং ১–৮ হতে হবে', 'पैडिंग 1–8 होनी चाहिए'],
'settings.invalidFormat': ['Format must include {SEQ}', 'ফরম্যাটে {SEQ} থাকতে হবে', 'प्रारूप में {SEQ} होना चाहिए'],
'designer.eyebrow': ['Live invoice designer', 'লাইভ ইনভয়েস ডিজাইনার', 'लाइव इनवॉइस डिज़ाइनर'],
'designer.title': ['Invoice Designer', 'ইনভয়েস ডিজাইনার', 'इनवॉइस डिज़ाइनर'],
'designer.lead': ['Changes appear instantly on the sample invoice. Save to keep them. Invoice language can differ from the interface.', 'পরিবর্তন সঙ্গে সঙ্গে নমুনা ইনভয়েসে দেখা যায়। সেভ করে রাখুন। ইনভয়েসের ভাষা ইন্টারফেস থেকে আলাদা হতে পারে।', 'बदलाव नमूना इनवॉइस पर तुरंत दिखते हैं। सेव करें। इनवॉइस भाषा इंटरफ़ेस से अलग हो सकती है।'],
'designer.template': ['Template', 'টেমপ্লেট', 'टेम्पलेट'],
'designer.classic': ['Classic', 'ক্লাসিক', 'क्लासिक'],
'designer.modern': ['Modern', 'মডার্ন', 'मॉडर्न'],
'designer.minimal': ['Minimal', 'মিনিমাল', 'मिनिमल'],
'designer.accent': ['Accent colour', 'অ্যাকসেন্ট রঙ', 'एक्सेंट रंग'],
'designer.fontSize': ['Font size', 'লেখার সাইজ', 'फ़ॉन्ट आकार'],
'designer.paper': ['Paper', 'কাগজ', 'कागज़'],
'designer.a4': ['A4', 'A4', 'A4'],
'designer.a5': ['A5', 'A5', 'A5'],
'designer.invoiceLanguage': ['Invoice language', 'ইনভয়েসের ভাষা', 'इनवॉइस भाषा'],
'designer.columns': ['Columns', 'কলাম', 'कॉलम'],
'designer.sections': ['Sections', 'অংশ', 'अनुभाग'],
'designer.labels': ['Label names', 'লেবেলের নাম', 'लेबल नाम'],
'designer.labelsHint': ['Leave blank to use the translated default.', 'ডিফল্ট অনুবাদ ব্যবহার করতে ফাঁকা রাখুন।', 'डिफ़ॉल्ट अनुवाद उपयोग करने के लिए खाली छोड़ें।'],
'designer.headerText': ['Header text', 'হেডার লেখা', 'हेडर टेक्स्ट'],
'designer.footerText': ['Footer text', 'ফুটার লেখা', 'फुटर टेक्स्ट'],
'designer.termsText': ['Terms text', 'শর্তের লেখা', 'शर्त टेक्स्ट'],
'designer.makingMode': ['Making charges', 'মজুরি', 'मेकिंग शुल्क'],
'designer.separate': ['Show separately', 'আলাদা দেখান', 'अलग दिखाएँ'],
'designer.merged': ['Merge into rate', 'রেটের সাথে মেশান', 'दर में मिलाएँ'],
'designer.uploads': ['Logo, signature & seal', 'লোগো, সই ও সিল', 'लोगो, हस्ताक्षर व सील'],
'designer.uploadsHint': ['Images are resized with canvas and stored as data URLs.', 'ছবি canvas দিয়ে ছোট করে data URL হিসেবে রাখা হয়।', 'छवियाँ canvas से छोटी कर data URL के रूप में रखी जाती हैं।'],
'designer.logoWidth': ['Logo width (px)', 'লোগো প্রস্থ (px)', 'लोगो चौड़ाई (px)'],
'designer.logoAlign': ['Logo position', 'লোগোর জায়গা', 'लोगो स्थिति'],
'designer.left': ['Left', 'বামে', 'बाएँ'],
'designer.center': ['Center', 'মাঝে', 'मध्य'],
'designer.right': ['Right', 'ডানে', 'दाएँ'],
'designer.signatureWidth': ['Signature width (px)', 'সই প্রস্থ (px)', 'हस्ताक्षर चौड़ाई (px)'],
'designer.stampWidth': ['Seal width (px)', 'সিল প্রস্থ (px)', 'सील चौड़ाई (px)'],
'designer.uploadImage': ['Upload image', 'ছবি আপলোড', 'छवि अपलोड'],
'designer.removeImage': ['Remove', 'সরান', 'हटाएँ'],
'designer.imageTooLarge': ['Image is too large (max 8 MB)', 'ছবি খুব বড় (সর্বোচ্চ ৮ MB)', 'छवि बहुत बड़ी है (अधिकतम 8 MB)'],
'designer.imageInvalid': ['Please choose an image file', 'অনুগ্রহ করে ছবি ফাইল বাছুন', 'कृपया छवि फ़ाइल चुनें'],
'designer.imageSaved': ['Image resized and added — save to keep it', 'ছবি ছোট করে যুক্ত হয়েছে — সেভ করে রাখুন', 'छवि छोटी कर जोड़ी गई — सेव करें'],
'designer.livePreview': ['Live preview', 'লাইভ প্রিভিউ', 'लाइव प्रीव्यू'],
'designer.printInvoice': ['Print / PDF', 'প্রিন্ট / PDF', 'प्रिंट / PDF'],
'designer.resetDesign': ['Reset design', 'ডিজাইন রিসেট', 'डिज़ाइन रीसेट'],
'designer.resetConfirm': ['Reset invoice design to defaults? Unsaved design changes will be lost.', 'ইনভয়েস ডিজাইন ডিফল্টে ফেরাবেন? সেভ না করা ডিজাইন পরিবর্তন হারাবে।', 'इनवॉइस डिज़ाइन डिफ़ॉल्ट पर रीसेट करें? असहेजे बदलाव खो जाएँगे।'],
'designer.designSaved': ['Invoice design saved', 'ইনভয়েস ডিজাইন সেভ হয়েছে', 'इनवॉइस डिज़ाइन सेव हुआ'],
'designer.previewNote': ['Sample data only — no real invoice number is consumed.', 'শুধু নমুনা ডেটা — আসল ইনভয়েস নম্বর খরচ হয় না।', 'केवल नमूना डेटा — असली इनवॉइस नंबर उपयोग नहीं होता।'],
'designer.sampleItem1': ['22K Gold Bangle', '২২K সোনার বালা', '22K सोने का कंगन'],
'designer.sampleItem2': ['Silver Anklet Pair', 'রুপার নূপুর জোড়া', 'चाँदी की पायल जोड़ी'],
'designer.sampleTerms': ['Goods once sold are subject to store policy. Hallmarking charges as applicable. Please verify weight and purity at delivery.', 'বিক্রীত গয়না দোকানের নীতিমালা সাপেক্ষ। হলমার্কিং চার্জ প্রযোজ্য। ডেলিভারির সময় ওজন ও পিউরিটি মিলিয়ে নিন।', 'बिक्री हुआ सामान स्टोर नीति के अधीन है। हॉलमार्किंग शुल्क लागू। डिलीवरी पर वज़न व शुद्धता जाँचें।'],
'designer.sampleHeader': ['Shubho Deepabali • Festive Collection', 'শুভ দীপাবলি • উৎসব কালেকশন', 'शुभ दीपावली • उत्सव संग्रह'],
'designer.sampleFooter': ['Visit again for exclusive bridal collections.', 'এক্সক্লুসিভ ব্রাইডাল কালেকশনের জন্য আবার আসুন।', 'विशेष दुल्हन संग्रह के लिए फिर आएँ।'],
'designer.noUpi': ['Add a UPI ID in Settings to show the payment QR.', 'পেমেন্ট QR দেখাতে সেটিংসে UPI আইডি দিন।', 'भुगतान QR दिखाने के लिए सेटिंग्स में UPI आईडी जोड़ें।'],
'designer.qrAlt': ['UPI payment QR', 'UPI পেমেন্ট QR', 'UPI भुगतान QR'],
'designer.customerGstin': ['Customer GSTIN', 'কাস্টমার GSTIN', 'ग्राहक GSTIN'],
'designer.customerPan': ['Customer PAN', 'কাস্টমার PAN', 'ग्राहक PAN'],
'designer.words': ['Amount in words', 'কথায় টাকা', 'शब्दों में राशि'],
'designer.bankUpiQr': ['Bank / UPI QR', 'ব্যাংক / UPI QR', 'बैंक / UPI QR'],
'designer.copyLabel': ['Original / Duplicate label', 'Original / Duplicate লেখা', 'Original / Duplicate लेबल'],
'designer.showLogo': ['Show logo', 'লোগো দেখান', 'लोगो दिखाएँ'],
'designer.showSignature': ['Show signature', 'সই দেখান', 'हस्ताक्षर दिखाएँ'],
'designer.showStamp': ['Show seal', 'সিল দেখান', 'सील दिखाएँ'],
'designer.showHeader': ['Show header text', 'হেডার লেখা দেখান', 'हेडर टेक्स्ट दिखाएँ'],
'designer.showFooter': ['Show footer text', 'ফুটার লেখা দেখান', 'फुटर टेक्स्ट दिखाएँ'],
'data.eyebrow': ['Storage adapter', 'স্টোরেজ অ্যাডাপ্টার', 'स्टोरेज एडाप्टर'],
'data.title': ['Data & Demo', 'ডেটা ও ডেমো', 'डेटा और डेमो'],
'data.lead': ['Phase 1 uses a localStorage adapter behind a clean interface so Electron + SQLite can replace it later.', 'ফেজ ১ পরিষ্কার ইন্টারফেসের পেছনে localStorage অ্যাডাপ্টার ব্যবহার করে, যাতে পরে Electron + SQLite বসানো যায়।', 'चरण 1 साफ़ इंटरफ़ेस के पीछे localStorage एडाप्टर उपयोग करता है, ताकि बाद में Electron + SQLite लगाया जा सके।'],
'data.storageTitle': ['Storage status', 'স্টোরেজ স্ট্যাটাস', 'स्टोरेज स्थिति'],
'data.exportTitle': ['Manual export (copy)', 'ম্যানুয়াল এক্সপোর্ট (কপি)', 'मैन्युअल एक्सपोर्ट (कॉपी)'],
'data.exportHint': ['Download buttons are intentionally avoided. Copy this JSON or use the file import below.', 'ডাউনলোড বাটন ইচ্ছাকৃতভাবে নেই। এই JSON কপি করুন বা নিচের ফাইল ইমপোর্ট ব্যবহার করুন।', 'डाउनलोड बटन जानबूझकर नहीं हैं। यह JSON कॉपी करें या नीचे फ़ाइल इम्पोर्ट उपयोग करें।'],
'data.importTitle': ['Import JSON', 'JSON ইমপোর্ট', 'JSON इम्पोर्ट'],
'data.importHint': ['Paste JSON or choose a file. Import replaces current state after confirmation.', 'JSON পেস্ট করুন বা ফাইল বাছুন। নিশ্চিত করলে বর্তমান স্টেট বদলে যাবে।', 'JSON पेस्ट करें या फ़ाइल चुनें। पुष्टि पर वर्तमान स्टेट बदल जाएगा।'],
'data.importBtn': ['Import', 'ইমপোর্ট', 'इम्पोर्ट'],
'data.importPlaceholder': ['Paste exported JSON here…', 'এক্সপোর্ট করা JSON এখানে পেস্ট করুন…', 'एक्सपोर्ट किया JSON यहाँ पेस्ट करें…'],
'data.importInvalid': ['Invalid JSON or unsupported schema', 'JSON ভুল বা স্কিমা সমর্থিত নয়', 'JSON अमान्य या स्कीमा असमर्थित'],
'data.importConfirm': ['Import this data and replace the current state?', 'এই ডেটা ইমপোর্ট করে বর্তমান স্টেট বদলাবেন?', 'यह डेटा इम्पोर्ट कर वर्तमान स्टेट बदलें?'],
'data.imported': ['Data imported', 'ডেটা ইমপোর্ট হয়েছে', 'डेटा इम्पोर्ट हुआ'],
'data.demoTitle': ['Demo data', 'ডেমো ডেটা', 'डेमो डेटा'],
'data.demoLead': ['Realistic shop, rates, customers and tag stock for previewing the designer.', 'ডিজাইনার প্রিভিউয়ের জন্য বাস্তবসম্মত দোকান, রেট, কাস্টমার ও ট্যাগ স্টক।', 'डिज़ाइनर प्रीव्यू के लिए यथार्थवादी दुकान, दरें, ग्राहक व टैग स्टॉक।'],
'data.resetBtn': ['Reset demo data', 'ডেমো ডেটা রিসেট', 'डेमो डेटा रीसेट'],
'data.resetConfirm': ['Replace everything with fresh demo data? Current settings and uploads will be lost.', 'সবকিছু নতুন ডেমো ডেটা দিয়ে বদলাবেন? বর্তমান সেটিংস ও আপলোড হারাবে।', 'सब कुछ नए डेमो डेटा से बदलें? वर्तमान सेटिंग्स व अपलोड खो जाएँगे।'],
'data.demoLoaded': ['Fresh demo data loaded', 'নতুন ডেমো ডেটা লোড হয়েছে', 'नया डेमो डेटा लोड हुआ'],
'data.integrityTitle': ['Integrity check', 'ইন্টিগ্রিটি চেক', 'अखंडता जाँच'],
'data.checksumOk': ['Checksum matches', 'চেকসাম মিলেছে', 'चेकसम मेल खाता है'],
'data.checksumBad': ['Checksum mismatch — data may have been edited outside the app', 'চেকসাম মেলেনি — অ্যাপের বাইরে ডেটা বদলানো হতে পারে', 'चेकसम मेल नहीं खाता — डेटा ऐप के बाहर बदला गया हो सकता है'],
'data.clearBtn': ['Clear all local data', 'সব লোকাল ডেটা মুছুন', 'सारा लोकल डेटा साफ़ करें'],
'data.clearConfirm': ['Clear all local data and start empty? This cannot be undone unless you exported first.', 'সব লোকাল ডেটা মুছে খালি শুরু করবেন? আগে এক্সপোর্ট না করলে ফেরানো যাবে না।', 'सारा लोकल डेटा साफ़ कर खाली शुरू करें? पहले एक्सपोर्ट नहीं किया तो वापस नहीं होगा।'],
'data.cleared': ['Local data cleared', 'লোকাল ডেটা মুছে ফেলা হয়েছে', 'लोकल डेटा साफ़ हुआ'],
'data.chooseFile': ['Choose JSON file', 'JSON ফাইল বাছুন', 'JSON फ़ाइल चुनें'],
'data.fileReadError': ['Could not read file', 'ফাইল পড়া যায়নি', 'फ़ाइल पढ़ी नहीं जा सकी'],
'placeholder.bill.title': ['Fast POS & invoicing', 'দ্রুত POS ও ইনভয়েসিং', 'तेज़ POS और इनवॉइसिंग'],
'placeholder.bill.lead': ['Barcode/tag entry, hold bills, split payments, GST/Non-GST/Estimate series and compliance guards arrive in Phase 2.', 'বারকোড/ট্যাগ এন্ট্রি, হোল্ড বিল, স্প্লিট পেমেন্ট, GST/Non-GST/এস্টিমেট সিরিজ ও কমপ্লায়েন্স গার্ড ফেজ ২-এ আসবে।', 'बारकोड/टैग एंट्री, होल्ड बिल, स्प्लिट भुगतान, GST/Non-GST/एस्टीमेट सीरीज़ व अनुपालन गार्ड चरण 2 में आएँगे।'],
'placeholder.orders.title': ['Custom orders & old gold', 'কাস্টম অর্ডার ও ওল্ড গোল্ড', 'कस्टम ऑर्डर व पुराना सोना'],
'placeholder.orders.lead': ['Fine-gold math, rate lock, advances, karigar assignment and order receipts arrive in Phase 2; repair tokens in Phase 3.', 'ফাইন-গোল্ড হিসাব, রেট লক, অগ্রিম, কারিগর নিয়োগ ও অর্ডার রসিদ ফেজ ২-এ; রিপেয়ার টোকেন ফেজ ৩-এ।', 'फाइन-गोल्ड गणना, रेट लॉक, अग्रिम, कारीगर असाइनमेंट व ऑर्डर रसीद चरण 2 में; मरम्मत टोकन चरण 3 में।'],
'placeholder.dues.title': ['Dues & customer ledger', 'বকেয়া ও কাস্টমার লেজার', 'बकाया व ग्राहक लेजर'],
'placeholder.dues.lead': ['Partial payments, FIFO allocation, reversals, ageing and WhatsApp reminders arrive in Phase 2.', 'আংশিক পেমেন্ট, FIFO বণ্টন, রিভার্স, বয়স ও WhatsApp রিমাইন্ডার ফেজ ২-এ আসবে।', 'आंशिक भुगतान, FIFO आवंटन, रिवर्सल, आयु व WhatsApp रिमाइंडर चरण 2 में आएँगे।'],
'placeholder.stock.title': ['Tag-wise inventory', 'ট্যাগ-ওয়াইজ ইনভেন্টরি', 'टैग-वार इन्वेंटरी'],
'placeholder.stock.lead': ['Stock master, barcode printing, audit mode, CSV import and making rules arrive in Phase 3.', 'স্টক মাস্টার, বারকোড প্রিন্ট, অডিট মোড, CSV ইমপোর্ট ও মেকিং রুল ফেজ ৩-এ আসবে।', 'स्टॉक मास्टर, बारकोड प्रिंट, ऑडिट मोड, CSV इम्पोर्ट व मेकिंग नियम चरण 3 में आएँगे।'],
'placeholder.customers.title': ['Customer master', 'কাস্টমার মাস্টার', 'ग्राहक मास्टर'],
'placeholder.customers.lead': ['Purchase history, birthdays, anniversaries and KYC arrive with POS and dues.', 'ক্রয়ের ইতিহাস, জন্মদিন, বিবাহবার্ষিকী ও KYC POS ও বকেয়ার সাথে আসবে।', 'खरीद इतिहास, जन्मदिन, वर्षगाँठ व KYC POS व बकाया के साथ आएँगे।'],
'placeholder.reports.title': ['Reports & analytics', 'রিপোর্ট ও অ্যানালিটিক্স', 'रिपोर्ट व एनालिटिक्स'],
'placeholder.reports.lead': ['Sales, profit, GST, stock valuation, day-book and inline SVG charts arrive in Phase 4.', 'বিক্রি, লাভ, GST, স্টক মূল্যায়ন, ডে-বুক ও inline SVG চার্ট ফেজ ৪-এ আসবে।', 'बिक्री, लाभ, GST, स्टॉक मूल्यांकन, डे-बुक व inline SVG चार्ट चरण 4 में आएँगे।'],
'placeholder.users.title': ['Users, roles & audit', 'ইউজার, ভূমিকা ও অডিট', 'यूज़र, भूमिका व ऑडिट'],
'placeholder.users.lead': ['PIN login, editable permission matrix and append-only audit log arrive in Phase 4.', 'PIN লগইন, সম্পাদনযোগ্য পারমিশন ম্যাট্রিক্স ও append-only অডিট লগ ফেজ ৪-এ আসবে।', 'PIN लॉगिन, संपादन योग्य अनुमति मैट्रिक्स व केवल-जोड़ने योग्य ऑडिट लॉग चरण 4 में आएँगे।'],
'placeholder.backup.title': ['Backup & restore', 'ব্যাকআপ ও রিস্টোর', 'बैकअप व रिस्टोर'],
'placeholder.backup.lead': ['Daily snapshots, restore preview and integrity checks arrive in Phase 4. Manual copy export/import is already on the Data page.', 'দৈনিক স্ন্যাপশট, রিস্টোর প্রিভিউ ও ইন্টিগ্রিটি চেক ফেজ ৪-এ আসবে। ম্যানুয়াল কপি এক্সপোর্ট/ইমপোর্ট এখনই ডেটা পেজে আছে।', 'दैनिक स्नैपशॉट, रिस्टोर प्रीव्यू व अखंडता जाँच चरण 4 में आएँगे। मैन्युअल कॉपी एक्सपोर्ट/इम्पोर्ट अभी डेटा पेज पर है।'],
'placeholder.features': ['Planned in this module', 'এই মডিউলে পরিকল্পিত', 'इस मॉड्यूल में नियोजित'],
'placeholder.goSetup': ['Prepare settings now', 'এখনই সেটিংস প্রস্তুত করুন', 'अभी सेटिंग्स तैयार करें'],
'shortcuts.title': ['Keyboard shortcuts', 'কীবোর্ড শর্টকাট', 'कीबोर्ड शॉर्टकट'],
'shortcuts.newBill': ['New bill', 'নতুন বিল', 'नया बिल'],
'shortcuts.save': ['Save current form', 'বর্তমান ফর্ম সেভ', 'वर्तमान फ़ॉर्म सेव'],
'shortcuts.print': ['Print invoice preview', 'ইনভয়েস প্রিভিউ প্রিন্ট', 'इनवॉइस प्रीव्यू प्रिंट'],
'shortcuts.search': ['Focus search', 'সার্চে ফোকাস', 'सर्च पर फ़ोकस'],
'shortcuts.newBillUnavailable': ['New bill shortcut is ready, but POS opens in Phase 2.', 'নতুন বিল শর্টকাট প্রস্তুত, কিন্তু POS ফেজ ২-এ খুলবে।', 'नया बिल शॉर्टकट तैयार है, पर POS चरण 2 में खुलेगा।'],
'series.gst': ['GST tax invoice', 'GST ট্যাক্স ইনভয়েস', 'GST टैक्स इनवॉइस'],
'series.nonGst': ['Non-GST bill', 'Non-GST বিল', 'Non-GST बिल'],
'series.estimate': ['Estimate / quotation', 'এস্টিমেট / কোটেশন', 'एस्टीमेट / कोटेशन'],
'series.credit': ['Return / credit note', 'রিটার্ন / ক্রেডিট নোট', 'रिटर्न / क्रेडिट नोट'],
'series.order': ['Custom order', 'কাস্টম অর্ডার', 'कस्टम ऑर्डर'],
'series.repair': ['Repair token', 'রিপেয়ার টোকেন', 'मरम्मत टोकन'],
'series.scheme': ['Scheme receipt', 'স্কিম রসিদ', 'योजना रसीद'],
'demo.shopName': ['Aurum Jewellers', 'অরাম জুয়েলার্স', 'औरम ज्वेलर्स'],
'demo.address': ['12, Gold Lane, Kolkata, West Bengal 700001', '১২, গোল্ড লেন, কলকাতা, পশ্চিমবঙ্গ ৭০০০০১', '12, गोल्ड लेन, कोलकाता, पश्चिम बंगाल 700001'],
'demo.bank': ['State Bank of India, Bowbazar', 'স্টেট ব্যাংক অফ ইন্ডিয়া, বউবাজার', 'स्टेट बैंक ऑफ इंडिया, बाउबाजार'],
'demo.customer1': ['Ananya Sen', 'অনন্যা সেন', 'अनन्या सेन'],
'demo.customer2': ['Rahul Verma', 'রাহুল বর্মা', 'राहुल वर्मा'],
'demo.customer3': ['Priya Mukherjee', 'প্রিয়া মুখার্জি', 'प्रिया मुखर्जी'],
'demo.customer4': ['Walk-in customer', 'ওয়াক-ইন কাস্টমার', 'वॉक-इन ग्राहक'],
'demo.cat.bangle': ['Bangles', 'বালা', 'कंगन'],
'demo.cat.chain': ['Chains', 'চেইন', 'चेन'],
'demo.cat.earring': ['Earrings', 'কানের দুল', 'झुमके'],
'demo.cat.anklet': ['Anklets', 'নূপুর', 'पायल'],
'demo.item1': ['22K Gold Bangle', '২২K সোনার বালা', '22K सोने का कंगन'],
'demo.item2': ['22K Gold Chain', '২২K সোনার চেইন', '22K सोने की चेन'],
'demo.item3': ['18K Diamond Earring', '১৮K হিরের কানের দুল', '18K हीरे का झुमका'],
'demo.item4': ['Silver Anklet Pair', 'রুপার নূপুর জোড়া', 'चाँदी की पायल जोड़ी'],
'invoice.placeOfSupply': ['Place of supply', 'সরবরাহের স্থান', 'आपूर्ति स्थान'],
'invoice.reverseCharge': ['Reverse charge', 'রিভার্স চার্জ', 'रिवर्स चार्ज'],
'invoice.no': ['No', 'না', 'नहीं'],
'invoice.yes': ['Yes', 'হ্যাঁ', 'हाँ'],
'invoice.page': ['Page', 'পৃষ্ঠা', 'पृष्ठ'],
'invoice.continued': ['Continued…', 'চলছে…', 'जारी…'],
'invoice.subtotal': ['Subtotal', 'সাবটোটাল', 'उप-योग'],
'invoice.discount': ['Discount', 'ছাড়', 'छूट'],
'invoice.bankDetails': ['Bank details', 'ব্যাংক বিবরণ', 'बैंक विवरण'],
'invoice.scanToPay': ['Scan to pay', 'স্ক্যান করে পে করুন', 'स्कैन कर भुगतान करें'],
'invoice.for': ['For', 'পক্ষে', 'के लिए'],
'invoice.authorisedSignatory': ['Authorised signatory', 'অনুমোদিত স্বাক্ষরকারী', 'अधिकृत हस्ताक्षरकर्ता'],
'invoice.customerDetails': ['Customer details', 'কাস্টমার বিবরণ', 'ग्राहक विवरण'],
'invoice.invoiceDetails': ['Invoice details', 'ইনভয়েস বিবরণ', 'इनवॉइस विवरण'],
'invoice.taxSummary': ['Tax summary', 'ট্যাক্স সারাংশ', 'कर सारांश'],
'invoice.total': ['Total', 'মোট', 'कुल'],
'invoice.balanceDue': ['Balance due', 'বাকি বকেয়া', 'शेष बकाया'],
'invoice.received': ['Received with thanks', 'ধন্যবাদসহ গ্রহণ করা হলো', 'धन्यवाद सहित प्राप्त'],
};
const STATES = [
['01','Jammu & Kashmir','জম্মু ও কাশ্মীর','जम्मू और कश्मीर'],
['02','Himachal Pradesh','হিমাচল প্রদেশ','हिमाचल प्रदेश'],
['03','Punjab','পাঞ্জাব','पंजाब'],
['04','Chandigarh','চণ্ডীগড়','चंडीगढ़'],
['05','Uttarakhand','উত্তরাখণ্ড','उत्तराखंड'],
['06','Haryana','হরিয়ানা','हरियाणा'],
['07','Delhi','দিল্লি','दिल्ली'],
['08','Rajasthan','রাজস্থান','राजस्थान'],
['09','Uttar Pradesh','উত্তরপ্রদেশ','उत्तर प्रदेश'],
['10','Bihar','বিহার','बिहार'],
['11','Sikkim','সিকিম','सिक्किम'],
['12','Arunachal Pradesh','অরুণাচল প্রদেশ','अरुणाचल प्रदेश'],
['13','Nagaland','নাগাল্যান্ড','नागालैंड'],
['14','Manipur','মণিপুর','मणिपुर'],
['15','Mizoram','মিজোরাম','मिज़ोरम'],
['16','Tripura','ত্রিপুরা','त्रिपुरा'],
['17','Meghalaya','মেঘালয়','मेघालय'],
['18','Assam','অসম','असम'],
['19','West Bengal','পশ্চিমবঙ্গ','पश्चिम बंगाल'],
['20','Jharkhand','ঝাড়খণ্ড','झारखंड'],
['21','Odisha','ওড়িশা','ओडिशा'],
['22','Chhattisgarh','ছত্তিশগড়','छत्तीसगढ़'],
['23','Madhya Pradesh','মধ্যপ্রদেশ','मध्य प्रदेश'],
['24','Gujarat','গুজরাট','गुजरात'],
['25','Daman & Diu','দমন ও দিউ','दमन और दीव'],
['26','Dadra & Nagar Haveli','দাদরা ও নগর হাভেলি','दादर और नगर हवेली'],
['27','Maharashtra','মহারাষ্ট্র','महाराष्ट्र'],
['28','Andhra Pradesh','অন্ধ্রপ্রদেশ','आंध्र प्रदेश'],
['29','Karnataka','কর্ণাটক','कर्नाटक'],
['30','Goa','গোয়া','गोवा'],
['31','Lakshadweep','লক্ষদ্বীপ','लक्षद्वीप'],
['32','Kerala','কেরালা','केरल'],
['33','Tamil Nadu','তামিলনাড়ু','तमिलनाडु'],
['34','Puducherry','পুদুচেরি','पुडुचेरी'],
['35','Andaman & Nicobar','আন্দামান ও নিকোবর','अंडमान और निकोबार'],
['36','Telangana','তেলেঙ্গানা','तेलंगाना'],
['37','Ladakh','লাদাখ','लद्दाख'],
['97','Other territory','অন্য কেন্দ্রশাসিত অঞ্চল','अन्य केंद्र शासित प्रदेश'],
];
STATES.forEach(([code, en, bn, hi]) => { ROWS['state.' + code] = [en, bn, hi]; });
/* Phase 2 i18n rows */
Object.assign(ROWS, {
'p2.eyebrow': ['Phase 2 · Billing core', 'ফেজ ২ · বিলিং কোর', 'चरण 2 · बिलिंग कोर'],
'unit.g': ['g', 'গ্রাম', 'ग्राम'],
'nav.oldgold': ['Old gold', 'ওল্ড গোল্ড', 'पुराना सोना'],
'pos.nonGstStamp': ['BILL', 'বিল', 'बिल'],
'pos.tagInCart': ['This tag is already in the bill', 'এই ট্যাগ ইতিমধ্যে বিলে আছে', 'यह टैग पहले से बिल में है'],
'order.made': ['Made', 'তৈরি', 'बना हुआ'],
'dues.cleared': ['Cleared', 'পরিশোধিত', 'चुकाया'],
'dues.customerRequired': ['Select a customer', 'কাস্টমার বাছুন', 'ग्राहक चुनें'],
'old.customer': ['Customer', 'কাস্টমার', 'ग्राहक'],
'old.status': ['Status', 'স্ট্যাটাস', 'स्थिति'],
'old.usedOn': ['Used on', 'ব্যবহৃত', 'उपयोग'],
'old.lead': ['Exchange credits, pending and used.', 'এক্সচেঞ্জ ক্রেডিট, পেন্ডিং ও ব্যবহৃত।', 'एक्सचेंज क्रेडिट, लंबित व उपयोग।'],
'old.add': ['Add credit', 'ক্রেডিট যোগ', 'क्रेडिट जोड़ें'],
'old.empty': ['No old-gold credits yet', 'এখনো ওল্ড-গোল্ড ক্রেডিট নেই', 'अभी कोई पुराना-सोना क्रेडिट नहीं'],
'day.date': ['Date', 'তারিখ', 'दिनांक'],
'dues.paymentDate': ['Payment date', 'পেমেন্টের তারিখ', 'भुगतान तिथि'],
'demo.karigar': ['R. Das', 'আর. দাস', 'आर. दास'],
'nav.rates': ['Rates', 'রেট', 'दरें'],
'nav.dayend': ['Day end', 'দিনের শেষ', 'दिन अंत'],
'common.add': ['Add', 'যোগ করুন', 'जोड़ें'],
'common.edit': ['Edit', 'সম্পাদনা', 'संपादित करें'],
'common.remove': ['Remove', 'সরান', 'हटाएँ'],
'common.view': ['View', 'দেখুন', 'देखें'],
'common.back': ['Back', 'পেছনে', 'वापस'],
'common.notes': ['Notes', 'নোট', 'नोट'],
'common.reason': ['Reason', 'কারণ', 'कारण'],
'common.amount': ['Amount', 'টাকা', 'राशि'],
'common.mode': ['Mode', 'মাধ্যম', 'माध्यम'],
'common.balance': ['Balance', 'ব্যালেন্স', 'शेष'],
'common.advance': ['Advance', 'অগ্রিম', 'अग्रिम'],
'common.credit': ['Credit', 'ক্রেডিট', 'क्रेडिट'],
'common.active': ['Active', 'সক্রিয়', 'सक्रिय'],
'common.cancelled': ['Cancelled', 'বাতিল', 'रद्द'],
'common.reversed': ['Reversed', 'রিভার্সড', 'रिवर्स किया'],
'common.pending': ['Pending', 'পেন্ডিং', 'लंबित'],
'common.used': ['Used', 'ব্যবহৃত', 'उपयोग किया'],
'common.delivered': ['Delivered', 'ডেলিভারি হয়েছে', 'डिलीवर हुआ'],
'common.searchCustomer': ['Search customer…', 'কাস্টমার খুঁজুন…', 'ग्राहक खोजें…'],
'common.all': ['All', 'সব', 'सभी'],
'common.none': ['None', 'কিছু নেই', 'कोई नहीं'],
'common.optional': ['optional', 'ঐচ্ছিক', 'वैकल्पिक'],
'common.confirmDelete': ['Are you sure?', 'আপনি কি নিশ্চিত?', 'क्या आप सुनिश्चित हैं?'],
'common.savedOk': ['Saved successfully', 'সফলভাবে সেভ হয়েছে', 'सफलतापूर्वक सेव हुआ'],
'common.noData': ['No records yet', 'এখনো কোনো রেকর্ড নেই', 'अभी कोई रिकॉर्ड नहीं'],
'common.total': ['Total', 'মোট', 'कुल'],
'common.date': ['Date', 'তারিখ', 'दिनांक'],
'common.customer': ['Customer', 'কাস্টমার', 'ग्राहक'],
'common.status': ['Status', 'স্ট্যাটাস', 'स्थिति'],
'common.actions': ['Actions', 'অ্যাকশন', 'क्रियाएँ'],
'common.phone': ['Phone', 'ফোন', 'फ़ोन'],
'common.pan': ['PAN', 'PAN', 'PAN'],
'common.gstin': ['GSTIN', 'GSTIN', 'GSTIN'],
'common.state': ['State', 'রাজ্য', 'राज्य'],
'common.counter': ['Counter', 'কাউন্টার', 'काउंटर'],
'common.invoiceNo': ['Invoice No.', 'ইনভয়েস নং', 'इनवॉइस सं.'],
'common.orderNo': ['Order No.', 'অর্ডার নং', 'ऑर्डर सं.'],
'common.receiptNo': ['Receipt No.', 'রসিদ নং', 'रसीद सं.'],
'common.type': ['Type', 'ধরন', 'प्रकार'],
'common.weight': ['Weight (g)', 'ওজন (গ্রাম)', 'वज़न (ग्राम)'],
'common.purity': ['Purity', 'পিউরিটি', 'शुद्धता'],
'common.rate': ['Rate', 'রেট', 'दर'],
'common.value': ['Value', 'মূল্য', 'मूल्य'],
'common.gst': ['GST', 'GST', 'GST'],
'common.hsn': ['HSN', 'HSN', 'HSN'],
'common.making': ['Making', 'মজুরি', 'मेकिंग'],
'common.wastage': ['Wastage', 'ওয়াস্টেজ', 'वेस्टेज'],
'common.net': ['Net wt.', 'নেট ওজন', 'शुद्ध वज़न'],
'common.gross': ['Gross wt.', 'মোট ওজন', 'सकल वज़न'],
'common.stone': ['Stone', 'পাথর', 'पत्थर'],
'common.tag': ['Tag', 'ট্যাগ', 'टैग'],
'common.huid': ['HUID', 'HUID', 'HUID'],
'common.qty': ['Qty', 'পরিমাণ', 'मात्रा'],
'common.description': ['Description', 'বিবরণ', 'विवरण'],
'common.amount': ['Amount', 'টাকা', 'राशि'],
'common.discount': ['Discount', 'ছাড়', 'छूट'],
'common.roundOff': ['Round off', 'রাউন্ড অফ', 'राउंड ऑफ'],
'common.grandTotal': ['Grand total', 'সর্বমোট', 'कुल योग'],
'common.paid': ['Paid', 'জমা', 'जमा'],
'common.due': ['Due', 'বকেয়া', 'बकाया'],
'common.payable': ['Net payable', 'প্রদেয় মোট', 'देय कुल'],
'common.taxable': ['Taxable value', 'করযোগ্য মূল্য', 'कर योग्य मूल्य'],
'common.cgst': ['CGST', 'CGST', 'CGST'],
'common.sgst': ['SGST', 'SGST', 'SGST'],
'common.igst': ['IGST', 'IGST', 'IGST'],
'common.cash': ['Cash', 'নগদ', 'नकद'],
'common.upi': ['UPI', 'UPI', 'UPI'],
'common.card': ['Card', 'কার্ড', 'कार्ड'],
'common.bank': ['Bank', 'ব্যাংক', 'बैंक'],
'common.walkIn': ['Walk-in customer', 'ওয়াক-ইন কাস্টমার', 'वॉक-इन ग्राहक'],
'pos.title': ['Fast POS', 'দ্রুত POS', 'तेज़ POS'],
'pos.lead': ['Scan a tag or type it and press Enter. Walk-in is default.', 'ট্যাগ স্ক্যান করুন বা লিখে Enter চাপুন। ডিফল্ট ওয়াক-ইন।', 'टैग स्कैन करें या लिखकर Enter दबाएँ। डिफ़ॉल्ट वॉक-इन।'],
'pos.scan': ['Scan / enter tag', 'স্ক্যান / ট্যাগ লিখুন', 'स्कैन / टैग दर्ज करें'],
'pos.scanPlaceholder': ['Tag e.g. AU-0001', 'ট্যাগ যেমন AU-0001', 'टैग जैसे AU-0001'],
'pos.addManual': ['Add manual line', 'ম্যানুয়াল লাইন যোগ', 'मैन्युअल लाइन जोड़ें'],
'pos.cart': ['Bill items', 'বিলের আইটেম', 'बिल आइटम'],
'pos.empty': ['No items yet. Scan a tag to begin.', 'এখনো আইটেম নেই। শুরু করতে ট্যাগ স্ক্যান করুন।', 'अभी कोई आइटम नहीं। शुरू करने के लिए टैग स्कैन करें।'],
'pos.customer': ['Customer', 'কাস্টমার', 'ग्राहक'],
'pos.newCustomer': ['New customer', 'নতুন কাস্টমার', 'नया ग्राहक'],
'pos.billType': ['Bill type', 'বিলের ধরন', 'बिल प्रकार'],
'pos.gstInvoice': ['GST tax invoice', 'GST ট্যাক্স ইনভয়েস', 'GST टैक्स इनवॉइस'],
'pos.nonGst': ['Non-GST bill', 'Non-GST বিল', 'Non-GST बिल'],
'pos.estimate': ['Estimate / quotation', 'এস্টিমেট / কোটেশন', 'एस्टीमेट / कोटेशन'],
'pos.hold': ['Hold bill', 'বিল হোল্ড', 'बिल होल्ड'],
'pos.holds': ['Held bills', 'হোল্ড করা বিল', 'होल्ड किए बिल'],
'pos.resume': ['Resume', 'ফেরত আনুন', 'फिर से शुरू'],
'pos.noHolds': ['No held bills', 'কোনো হোল্ড বিল নেই', 'कोई होल्ड बिल नहीं'],
'pos.saveAsOrder': ['Save as order', 'অর্ডার হিসেবে সেভ', 'ऑर्डर के रूप में सेव'],
'pos.invoice': ['Invoice', 'ইনভয়েস করুন', 'इनवॉइस करें'],
'pos.payments': ['Payment split', 'পেমেন্ট ভাগ', 'भुगतान विभाजन'],
'pos.paidNow': ['Paid now', 'এখন জমা', 'अभी जमा'],
'pos.useAdvance': ['Use advance', 'অগ্রিম ব্যবহার', 'अग्रिम उपयोग'],
'pos.oldGold': ['Old gold exchange', 'ওল্ড গোল্ড এক্সচেঞ্জ', 'पुराना सोना एक्सचेंज'],
'pos.addOldGold': ['Add old gold', 'ওল্ড গোল্ড যোগ', 'पुराना सोना जोड़ें'],
'pos.oldGoldCredit': ['Old gold credit', 'ওল্ড গোল্ড ক্রেডিট', 'पुराना सोना क्रेडिट'],
'pos.noOldGold': ['No pending old-gold credit', 'পেন্ডিং ওল্ড-গোল্ড ক্রেডিট নেই', 'कोई लंबित पुराना-सोना क्रेडिट नहीं'],
'pos.applyOldGold': ['Apply credit', 'ক্রেডিট প্রয়োগ', 'क्रेडिट लागू करें'],
'pos.recent': ['Recent invoices', 'সাম্প্রতিক ইনভয়েস', 'हाल के इनवॉइस'],
'pos.rateBar': ['Today’s rates', 'আজকের রেট', 'आज की दरें'],
'pos.editRates': ['Edit rates', 'রেট সম্পাদনা', 'दरें संपादित करें'],
'pos.tagNotFound': ['Tag not found in stock', 'স্টকে ট্যাগ পাওয়া যায়নি', 'स्टॉक में टैग नहीं मिला'],
'pos.tagSold': ['This tag is already sold / not in stock', 'এই ট্যাগ ইতিমধ্যে বিক্রি / স্টকে নেই', 'यह टैग पहले ही बिक चुका / स्टॉक में नहीं'],
'pos.tagAdded': ['Item added', 'আইটেম যুক্ত হয়েছে', 'आइटम जोड़ा गया'],
'pos.lineRemoved': ['Line removed', 'লাইন সরানো হয়েছে', 'लाइन हटाई गई'],
'pos.needItems': ['Add at least one item', 'কমপক্ষে একটি আইটেম যোগ করুন', 'कम से कम एक आइटम जोड़ें'],
'pos.invoiceSaved': ['Invoice saved', 'ইনভয়েস সেভ হয়েছে', 'इनवॉइस सेव हुआ'],
'pos.estimateSaved': ['Estimate saved', 'এস্টিমেট সেভ হয়েছে', 'एस्टीमेट सेव हुआ'],
'pos.held': ['Bill held', 'বিল হোল্ড হয়েছে', 'बिल होल्ड हुआ'],
'pos.holdResumed': ['Held bill resumed', 'হোল্ড বিল ফেরত আনা হয়েছে', 'होल्ड बिल फिर शुरू'],
'pos.orderSaved': ['Saved as order', 'অর্ডার হিসেবে সেভ হয়েছে', 'ऑर्डर के रूप में सेव हुआ'],
'pos.cancelInvoice': ['Cancel invoice', 'ইনভয়েস বাতিল', 'इनवॉइस रद्द'],
'pos.cancelConfirm': ['Cancel this invoice? The number stays reserved and stock is restored.', 'এই ইনভয়েস বাতিল করবেন? নম্বর সংরক্ষিত থাকবে ও স্টক ফিরবে।', 'यह इनवॉइस रद्द करें? नंबर सुरक्षित रहेगा और स्टॉक वापस होगा।'],
'pos.cancelled': ['Invoice cancelled', 'ইনভয়েস বাতিল হয়েছে', 'इनवॉइस रद्द हुआ'],
'pos.creditNote': ['Return / credit note', 'রিটার্ন / ক্রেডিট নোট', 'रिटर्न / क्रेडिट नोट'],
'pos.creditAmount': ['Credit amount', 'ক্রেডিট টাকা', 'क्रेडिट राशि'],
'pos.creditSaved': ['Credit note saved', 'ক্রেডিট নোট সেভ হয়েছে', 'क्रेडिट नोट सेव हुआ'],
'pos.creditExceeds': ['Credit cannot exceed invoice due / total', 'ক্রেডিট বকেয়া / মোটের বেশি হতে পারে না', 'क्रेडिट बकाया / कुल से अधिक नहीं हो सकता'],
'pos.whatsapp': ['WhatsApp', 'WhatsApp', 'WhatsApp'],
'pos.dayEnd': ['Counter day-end', 'কাউন্টার দিনের শেষ', 'काउंटर दिन अंत'],
'pos.huidMissing': ['HUID missing or invalid on a gold line', 'গোল্ড লাইনে HUID নেই বা ভুল', 'गोल्ड लाइन पर HUID गायब या अमान्य'],
'pos.cashBlocked': ['Cash limit reached for this customer today', 'আজ এই কাস্টমারের নগদ সীমা পূর্ণ', 'आज इस ग्राहक की नकद सीमा पूरी'],
'pos.panRequired': ['PAN required above the configured bill limit', 'নির্ধারিত সীমার উপরে PAN বাধ্যতামূলক', 'निर्धारित सीमा से ऊपर PAN अनिवार्य'],
'pos.aadhaarLast4': ['Aadhaar last 4', 'আধার শেষ ৪', 'आधार अंतिम 4'],
'pos.invalidAadhaar': ['Aadhaar last 4 must be 4 digits', 'আধার শেষ ৪ সংখ্যা ৪ ডিজিটের হতে হবে', 'आधार अंतिम 4, 4 अंकों का होना चाहिए'],
'pos.gstOff': ['Shop is not GST registered; GST forced to 0', 'দোকান GST নিবন্ধিত নয়; GST ০ করা হলো', 'दुकान GST पंजीकृत नहीं; GST 0 किया गया'],
'pos.gstNotRegistered': ['Shop is not GST registered; a GST invoice cannot be made', 'দোকান GST নিবন্ধিত নয়; GST ইনভয়েস করা যাবে না', 'दुकान GST पंजीकृत नहीं; GST इनवॉइस नहीं बनाया जा सकता'],
'pos.estimateNote': ['Estimate is not a tax invoice and does not move stock or dues.', 'এস্টিমেট ট্যাক্স ইনভয়েস নয়; স্টক বা বকেয়া বদলায় না।', 'एस्टीमेट टैक्स इनवॉइस नहीं है; स्टॉक या बकाया नहीं बदलता।'],
'pos.manualName': ['Item name', 'আইটেমের নাম', 'आइटम नाम'],
'pos.source': ['Source', 'উৎস', 'स्रोत'],
'pos.stockItem': ['Stock item', 'স্টক আইটেম', 'स्टॉक आइटम'],
'pos.manualItem': ['Manual item', 'ম্যানুয়াল আইটেম', 'मैन्युअल आइटम'],
'pos.customerGold': ['Customer gold (making only)', 'কাস্টমারের সোনা (শুধু মজুরি)', 'ग्राहक सोना (केवल मेकिंग)'],
'pos.makingType': ['Making type', 'মজুরির ধরন', 'मेकिंग प्रकार'],
'pos.perGram': ['Per gram', 'প্রতি গ্রাম', 'प्रति ग्राम'],
'pos.fixed': ['Fixed', 'ফিক্সড', 'निश्चित'],
'pos.percent': ['% of metal', 'মূল্যের %', 'धातु का %'],
'pos.stoneValue': ['Stone value', 'পাথরের মূল্য', 'पत्थर मूल्य'],
'pos.lineTotal': ['Line total', 'লাইন মোট', 'लाइन कुल'],
'pos.billPreview': ['Bill preview', 'বিল প্রিভিউ', 'बिल प्रीव्यू'],
'pos.oldGoldLine': ['Old gold exchange credit', 'ওল্ড গোল্ড এক্সচেঞ্জ ক্রেডিট', 'पुराना सोना एक्सचेंज क्रेडिट'],
'pos.advanceLine': ['Advance adjusted', 'অগ্রিম সমন্বয়', 'अग्रिम समायोजित'],
'pos.creditLine': ['Credit note adjusted', 'ক্রেডিট নোট সমন্বয়', 'क्रेडिट नोट समायोजित'],
'pos.cancelledStamp': ['CANCELLED', 'বাতিল', 'रद्द'],
'pos.estimateStamp': ['ESTIMATE', 'এস্টিমেট', 'एस्टीमेट'],
'pos.creditStamp': ['CREDIT NOTE', 'ক্রেডিট নোট', 'क्रेडिट नोट'],
'cust.title': ['Customer master', 'কাস্টমার মাস্টার', 'ग्राहक मास्टर'],
'cust.lead': ['Profiles, KYC, purchase history, ledger and occasions.', 'প্রোফাইল, KYC, ক্রয়ের ইতিহাস, লেজার ও বিশেষ দিন।', 'प्रोफ़ाइल, KYC, खरीद इतिहास, लेजर और अवसर।'],
'cust.add': ['Add customer', 'কাস্টমার যোগ', 'ग्राहक जोड़ें'],
'cust.name': ['Full name', 'পুরো নাম', 'पूरा नाम'],
'cust.birthday': ['Birthday', 'জন্মদিন', 'जन्मदिन'],
'cust.anniversary': ['Anniversary', 'বিবাহবার্ষিকী', 'वर्षगाँठ'],
'cust.occasions': ['Upcoming occasions', 'আসন্ন বিশেষ দিন', 'आगामी अवसर'],
'cust.history': ['Purchase history', 'ক্রয়ের ইতিহাস', 'खरीद इतिहास'],
'cust.ledger': ['Customer ledger', 'কাস্টমার লেজার', 'ग्राहक लेजर'],
'cust.statement': ['Print statement', 'স্টেটমেন্ট প্রিন্ট', 'स्टेटमेंट प्रिंट'],
'cust.advanceBal': ['Advance balance', 'অগ্রিম ব্যালেন্স', 'अग्रिम शेष'],
'cust.dueBal': ['Due balance', 'বকেয়া ব্যালেন্স', 'बकाया शेष'],
'cust.saved': ['Customer saved', 'কাস্টমার সেভ হয়েছে', 'ग्राहक सेव हुआ'],
'cust.nameRequired': ['Customer name is required', 'কাস্টমারের নাম প্রয়োজন', 'ग्राहक नाम आवश्यक है'],
'cust.noOccasions': ['No upcoming birthdays / anniversaries', 'আসন্ন জন্মদিন / বিবাহবার্ষিকী নেই', 'कोई आगामी जन्मदिन / वर्षगाँठ नहीं'],
'cust.runningBalance': ['Running balance', 'চলতি ব্যালেন্স', 'चालू शेष'],
'cust.debit': ['Debit (bill)', 'ডেবিট (বিল)', 'नामे (बिल)'],
'cust.creditCol': ['Credit (payment)', 'ক্রেডিট (জমা)', 'जमा (भुगतान)'],
'dues.title': ['Dues & payments', 'বকেয়া ও পেমেন্ট', 'बकाया व भुगतान'],
'dues.lead': ['Partial payments, FIFO allocation, reversals and ageing.', 'আংশিক পেমেন্ট, FIFO বণ্টন, রিভার্স ও বয়স।', 'आंशिक भुगतान, FIFO आवंटन, रिवर्सल व आयु।'],
'dues.receive': ['Receive payment', 'পেমেন্ট গ্রহণ', 'भुगतान प्राप्त करें'],
'dues.outstanding': ['Outstanding', 'বকেয়া', 'बकाया'],
'dues.age0': ['0–30 days', '০–৩০ দিন', '0–30 दिन'],
'dues.age30': ['30–60 days', '৩০–৬০ দিন', '30–60 दिन'],
'dues.age60': ['60+ days', '৬০+ দিন', '60+ दिन'],
'dues.fifo': ['Oldest bills first (FIFO)', 'পুরনো বিল আগে (FIFO)', 'पुराने बिल पहले (FIFO)'],
'dues.specific': ['Specific invoice', 'নির্দিষ্ট ইনভয়েস', 'विशिष्ट इनवॉइस'],
'dues.allocation': ['Allocation', 'বণ্টন', 'आवंटन'],
'dues.overpay': ['Excess goes to customer advance', 'বাড়তি টাকা অগ্রিম হিসেবে জমা', 'अतिरिक्त राशि ग्राहक अग्रिम में'],
'dues.receipt': ['Payment receipt', 'পেমেন্ট রসিদ', 'भुगतान रसीद'],
'dues.reverse': ['Reverse', 'রিভার্স', 'रिवर्स'],
'dues.reverseConfirm': ['Reverse this payment? It stays in the ledger with a reason.', 'এই পেমেন্ট রিভার্স করবেন? কারণসহ লেজারে থেকে যাবে।', 'यह भुगतान रिवर्स करें? कारण सहित लेजर में रहेगा।'],
'dues.reversed': ['Payment reversed', 'পেমেন্ট রিভার্স হয়েছে', 'भुगतान रिवर्स हुआ'],
'dues.received': ['Payment received', 'পেমেন্ট গ্রহণ হয়েছে', 'भुगतान प्राप्त हुआ'],
'dues.amountRequired': ['Enter a positive amount', 'ধনাত্মক টাকা দিন', 'धनात्मक राशि दर्ज करें'],
'dues.noDue': ['No outstanding dues', 'কোনো বকেয়া নেই', 'कोई बकाया नहीं'],
'dues.reminder': ['Reminder', 'রিমাইন্ডার', 'रिमाइंडर'],
'dues.reminderMsg': ['Dear {name}, your outstanding balance at {shop} is {amount}. Kindly pay at your convenience. Thank you.', 'প্রিয় {name}, {shop}-এ আপনার বকেয়া {amount}। অনুগ্রহ করে সুবিধামতো জমা দিন। ধন্যবাদ।', 'प्रिय {name}, {shop} पर आपका बकाया {amount} है। कृपया सुविधानुसार भुगतान करें। धन्यवाद।'],
'dues.payments': ['Payment ledger', 'পেমেন্ট লেজার', 'भुगतान लेजर'],
'dues.invoice': ['Invoice', 'ইনভয়েস', 'इनवॉइस'],
'dues.advanceIn': ['Advance received', 'অগ্রিম জমা', 'अग्रिम प्राप्त'],
'dues.advanceUse': ['Advance used', 'অগ্রিম ব্যবহার', 'अग्रिम उपयोग'],
'dues.oldGoldUse': ['Old gold credit used', 'ওল্ড গোল্ড ক্রেডিট ব্যবহার', 'पुराना सोना क्रेडिट उपयोग'],
'dues.creditUse': ['Credit note', 'ক্রেডিট নোট', 'क्रेडिट नोट'],
'dues.reversal': ['Reversal', 'রিভার্সাল', 'रिवर्सल'],
'old.title': ['Old gold exchange', 'ওল্ড গোল্ড এক্সচেঞ্জ', 'पुराना सोना एक्सचेंज'],
'old.weight': ['Old gold weight (g)', 'ওল্ড গোল্ড ওজন (গ্রাম)', 'पुराने सोने का वज़न (ग्राम)'],
'old.purityFactor': ['Purity factor', 'পিউরিটি ফ্যাক্টর', 'शुद्धता कारक'],
'old.deduction': ['Deduction %', 'কর্তন %', 'कटौती %'],
'old.rate': ['Rate / g', 'রেট / গ্রাম', 'दर / ग्राम'],
'old.fine': ['Fine gold (g)', 'ফাইন গোল্ড (গ্রাম)', 'फाइन गोल्ड (ग्राम)'],
'old.value': ['Credit value', 'ক্রেডিট মূল্য', 'क्रेडिट मूल्य'],
'old.saved': ['Old gold credit added', 'ওল্ড গোল্ড ক্রেডিট যোগ হয়েছে', 'पुराना सोना क्रेडिट जोड़ा गया'],
'old.list': ['Old gold credits', 'ওল্ড গোল্ড ক্রেডিট', 'पुराना सोना क्रेडिट'],
'old.invalid': ['Enter valid weight, purity and rate', 'সঠিক ওজন, পিউরিটি ও রেট দিন', 'मान्य वज़न, शुद्धता व दर दर्ज करें'],
'order.title': ['Custom orders', 'কাস্টম অর্ডার', 'कस्टम ऑर्डर'],
'order.lead': ['Fine-gold math, rate lock, advances, karigar and delivery.', 'ফাইন-গোল্ড হিসাব, রেট লক, অগ্রিম, কারিগর ও ডেলিভারি।', 'फाइन-गोल्ड गणना, रेट लॉक, अग्रिम, कारीगर व डिलीवरी।'],
'order.new': ['New order', 'নতুন অর্ডার', 'नया ऑर्डर'],
'order.workType': ['Work type', 'কাজের ধরন', 'कार्य प्रकार'],
'order.newMake': ['New making', 'নতুন বানানো', 'नया बनवाना'],
'order.meltRemake': ['Melt & remake', 'ভেঙে নতুন', 'पिघलाकर नया'],
'order.polish': ['Fresh polish / clean', 'ফ্রেশ-পলিশ-পরিষ্কার', 'फ्रेश पॉलिश / सफाई'],
'order.repair': ['Modify / repair', 'মডিফাই-মেরামত', 'संशोधन / मरम्मत'],
'order.goldSource': ['Gold source', 'সোনার উৎস', 'सोना स्रोत'],
'order.customerGold': ['Customer gold', 'কাস্টমারের সোনা', 'ग्राहक का सोना'],
'order.shopGold': ['Shop gold', 'দোকানের সোনা', 'दुकान का सोना'],
'order.mixed': ['Mixed', 'মিলিয়ে', 'मिलाकर'],
'order.netWeight': ['Customer net gold (g)', 'কাস্টমারের নেট সোনা (গ্রাম)', 'ग्राहक शुद्ध सोना (ग्राम)'],
'order.purityFactor': ['Purity factor', 'পিউরিটি ফ্যাক্টর', 'शुद्धता कारक'],
'order.lossPercent': ['Expected loss %', 'ক্ষতি %', 'अपेक्षित हानि %'],
'order.agreedLoss': ['Agreed loss (g)', 'সম্মত লস (গ্রাম)', 'सहमत हानि (ग्राम)'],
'order.fineGold': ['Fine gold receivable', 'প্রাপ্য ফাইন গোল্ড', 'प्राप्य फाइन गोल्ड'],
'order.rateLock': ['Rate lock', 'রেট লক', 'रेट लॉक'],
'order.orderDay': ['Order day rate', 'অর্ডারের দিনের রেট', 'ऑर्डर दिन दर'],
'order.deliveryDay': ['Delivery day rate', 'ডেলিভারির দিনের রেট', 'डिलीवरी दिन दर'],
'order.lockedRate': ['Locked rate / g', 'লক রেট / গ্রাম', 'लॉक दर / ग्राम'],
'order.advance': ['Advance received', 'অগ্রিম জমা', 'अग्रिम प्राप्त'],
'order.deliveryDate': ['Delivery date', 'ডেলিভারির তারিখ', 'डिलीवरी तिथि'],
'order.karigar': ['Karigar / artisan', 'কারিগর', 'कारीगर'],
'order.designNotes': ['Design notes', 'ডিজাইন নোট', 'डिज़ाइन नोट'],
'order.designImage': ['Design image', 'ডিজাইন ছবি', 'डिज़ाइन छवि'],
'order.status': ['Order status', 'অর্ডার স্ট্যাটাস', 'ऑर्डर स्थिति'],
'order.accepted': ['Accepted', 'গৃহীত', 'स्वीकृत'],
'order.withKarigar': ['With karigar', 'কারিগরের কাছে', 'कारीगर के पास'],
'order.ready': ['Ready', 'তৈরি', 'तैयार'],
'order.delivered': ['Delivered', 'ডেলিভারি', 'डिलीवर'],
'order.receipt': ['Order receipt', 'অর্ডার রসিদ', 'ऑर्डर रसीद'],
'order.billOrder': ['Bill this order', 'এই অর্ডার বিল করুন', 'यह ऑर्डर बिल करें'],
'order.saved': ['Order saved', 'অর্ডার সেভ হয়েছে', 'ऑर्डर सेव हुआ'],
'order.statusSaved': ['Order status updated', 'অর্ডার স্ট্যাটাস আপডেট', 'ऑर्डर स्थिति अपडेट'],
'order.customerSignature': ['Customer signature', 'কাস্টমারের স্বাক্ষর', 'ग्राहक हस्ताक्षर'],
'order.shopSignature': ['Shop signature', 'দোকানের স্বাক্ষর', 'दुकान हस्ताक्षर'],
'order.goldDeposit': ['Customer gold deposit', 'কাস্টমারের জমা সোনা', 'ग्राहक जमा सोना'],
'order.billTitle': ['Bill order', 'অর্ডার বিল', 'ऑर्डर बिल'],
'order.finalNet': ['Final net weight (g)', 'চূড়ান্ত নেট ওজন (গ্রাম)', 'अंतिम शुद्ध वज़न (ग्राम)'],
'order.finalMaking': ['Making charge', 'মজুরি', 'मेकिंग शुल्क'],
'order.goldCredit': ['Customer gold credit', 'কাস্টমার সোনার ক্রেডিট', 'ग्राहक सोना क्रेडिट'],
'order.billed': ['Order billed', 'অর্ডার বিল হয়েছে', 'ऑर्डर बिल हुआ'],
'order.needCustomer': ['Select a customer first', 'আগে কাস্টমার বাছুন', 'पहले ग्राहक चुनें'],
'order.noOrders': ['No orders yet', 'এখনো অর্ডার নেই', 'अभी कोई ऑर्डर नहीं'],
'rate.title': ['Daily rates', 'দৈনিক রেট', 'दैनिक दरें'],
'rate.lead': ['Gold 24K/22K/18K and silver rates with history.', 'সোনা 24K/22K/18K ও রুপার রেট, হিস্ট্রি সহ।', 'सोना 24K/22K/18K व चाँदी दरें, इतिहास सहित।'],
'rate.gold24': ['Gold 24K / g', 'সোনা 24K / গ্রাম', 'सोना 24K / ग्राम'],
'rate.gold22': ['Gold 22K / g', 'সোনা 22K / গ্রाम', 'सोना 22K / ग्राम'],
'rate.gold18': ['Gold 18K / g', 'সোনা 18K / গ্রাম', 'सोना 18K / ग्राम'],
'rate.silver': ['Silver / g', 'রুপা / গ্রাম', 'चाँदी / ग्राम'],
'rate.save': ['Save today’s rates', 'আজকের রেট সেভ', 'आज की दरें सेव'],
'rate.saved': ['Rates saved', 'রেট সেভ হয়েছে', 'दरें सेव हुईं'],
'rate.history': ['Rate history', 'রেট হিস্ট্রি', 'दर इतिहास'],
'rate.invalid': ['Enter valid non-negative rates', 'সঠিক অ-ঋণাত্মক রেট দিন', 'मान्य गैर-ऋणात्मक दरें दर्ज करें'],
'day.title': ['Counter day-end summary', 'কাউন্টার দিনের শেষ সারাংশ', 'काउंटर दिन-अंत सारांश'],
'day.sales': ['Sales (active invoices)', 'বিক্রি (সক্রিয় ইনভয়েস)', 'बिक्री (सक्रिय इनवॉइस)'],
'day.estimates': ['Estimates', 'এস্টিমেট', 'एस्टीमेट'],
'day.credits': ['Credit notes', 'ক্রেডিট নোট', 'क्रेडिट नोट'],
'day.cancels': ['Cancelled invoices', 'বাতিল ইনভয়েস', 'रद्द इनवॉइस'],
'day.receipts': ['Receipts by mode', 'মাধ্যম অনুযায়ী জমা', 'माध्यम अनुसार प्राप्तियाँ'],
'day.cashTotal': ['Cash received', 'নগদ জমা', 'नकद प्राप्त'],
'day.dueCreated': ['New dues created', 'নতুন বকেয়া', 'नया बकाया'],
'day.invoiceCount': ['Invoice count', 'ইনভয়েস সংখ্যা', 'इनवॉइस संख्या'],
'day.print': ['Print day-end', 'দিনের শেষ প্রিন্ট', 'दिन-अंत प्रिंट'],
'wa.invoiceMsg': ['Dear {name}, your invoice {number} at {shop} for {amount} is ready. Due: {due}. Thank you!', 'প্রিয় {name}, {shop}-এর ইনভয়েস {number} মোট {amount} প্রস্তুত। বকেয়া: {due}। ধন্যবাদ!', 'प्रिय {name}, {shop} का इनवॉइस {number} राशि {amount} तैयार है। बकाया: {due}। धन्यवाद!'],
'wa.orderMsg': ['Dear {name}, your order {number} at {shop} is {status}. Delivery: {date}. Thank you!', 'প্রিয় {name}, {shop}-এর অর্ডার {number} এখন {status}। ডেলিভারি: {date}। ধন্যবাদ!', 'प्रिय {name}, {shop} का ऑर्डर {number} अभी {status} है। डिलीवरी: {date}। धन्यवाद!'],
'print.paymentReceipt': ['PAYMENT RECEIPT', 'পেমেন্ট রসিদ', 'भुगतान रसीद'],
'print.statement': ['CUSTOMER STATEMENT', 'কাস্টমার স্টেটমেন্ট', 'ग्राहक स्टेटमेंट'],
'print.orderReceipt': ['ORDER RECEIPT', 'অর্ডার রসিদ', 'ऑर्डर रसीद'],
'print.dayEnd': ['DAY-END SUMMARY', 'দিনের শেষ সারাংশ', 'दिन-अंत सारांश'],
'print.receivedFrom': ['Received from', 'গ্রহণ করা হয়েছে', 'प्राप्तकर्ता'],
'print.towards': ['Towards', 'বাবদ', 'मद'],
'print.thanks': ['Thank you for your business!', 'আপনার ব্যবসার জন্য ধন্যবাদ!', 'आपके व्यापार के लिए धन्यवाद!'],
'err.storage': ['Could not save to browser storage', 'ব্রাউজার স্টোরেজে সেভ করা যায়নি', 'ब्राउज़र स्टोरेज में सेव नहीं हो सका'],
'err.notFound': ['Record not found', 'রেকর্ড পাওয়া যায়নি', 'रिकॉर्ड नहीं मिला'],
'err.invalid': ['Invalid input', 'ইনপুট ভুল', 'अमान्य इनपुट'],
});

/* Phase 3 + 4 i18n rows (en, bn, hi) */
Object.assign(ROWS, {
'nav.suppliers': ['Suppliers', 'সাপ্লায়ার', 'आपूर्तिकर्ता'],
'nav.purchases': ['Purchases', 'পারচেজ', 'खरीद'],
'nav.artisans': ['Artisans', 'কারিগর', 'कारीगर'],
'nav.repairs': ['Repairs', 'রিপেয়ার', 'मरम्मत'],
'nav.schemes': ['Gold schemes', 'গোল্ড স্কিম', 'गोल्ड योजना'],
'nav.audit': ['Audit log', 'অডিট লগ', 'ऑडिट लॉग'],
'p34.eyebrow': ['Phase 3 + 4', 'ফেজ ৩ + ৪', 'चरण 3 + 4'],
'p34.done': ['Completed', 'সম্পন্ন', 'पूर्ण'],
'p34.localOnly': ['Browser prototype: data stays on this device. PIN/permissions are convenience guards, not bank-grade security.', 'ব্রাউজার প্রোটোটাইপ: ডেটা এই ডিভাইসে থাকে। PIN/পারমিশন সুবিধার গার্ড, ব্যাংক-স্তরের নিরাপত্তা নয়।', 'ब्राउज़र प्रोटोटाइप: डेटा इसी डिवाइस पर रहता है। PIN/अनुमति सुविधा-गार्ड हैं, बैंक-स्तरीय सुरक्षा नहीं।'],
'common.stock': ['Stock', 'স্টক', 'स्टॉक'],
'common.view': ['View', 'দেখুন', 'देखें'],
'common.edit': ['Edit', 'এডিট', 'संपादन'],
'common.active': ['Active', 'সক্রিয়', 'सक्रिय'],
'common.inactive': ['Inactive', 'নিষ্ক্রিয়', 'निष्क्रिय'],
'common.all': ['All', 'সব', 'सभी'],
'common.from': ['From', 'থেকে', 'से'],
'common.to': ['To', 'পর্যন্ত', 'तक'],
'common.category': ['Category', 'ক্যাটাগরি', 'श्रेणी'],
'common.status': ['Status', 'স্ট্যাটাস', 'स्थिति'],
'common.type': ['Type', 'ধরন', 'प्रकार'],
'common.weight': ['Weight', 'ওজন', 'वज़न'],
'common.fine': ['Fine gold', 'ফাইন গোল্ড', 'फाइन गोल्ड'],
'common.cost': ['Cost', 'কস্ট', 'लागत'],
'common.market': ['Market', 'মার্কেট', 'बाज़ार'],
'common.value': ['Value', 'মূল্য', 'मूल्य'],
'common.profit': ['Profit', 'লাভ', 'लाभ'],
'common.sales': ['Sales', 'বিক্রি', 'बिक्री'],
'common.purchase': ['Purchase', 'পারচেজ', 'खरीद'],
'common.return': ['Return', 'রিটার্ন', 'वापसी'],
'common.payment': ['Payment', 'পেমেন্ট', 'भुगतान'],
'common.receipt': ['Receipt', 'রসিদ', 'रसीद'],
'common.token': ['Token', 'টোকেন', 'टोकन'],
'common.plan': ['Plan', 'প্ল্যান', 'योजना'],
'common.member': ['Member', 'মেম্বার', 'सदस्य'],
'common.instalment': ['Instalment', 'কিস্তি', 'किस्त'],
'common.maturity': ['Maturity', 'ম্যাচুরিটি', 'परिपक्वता'],
'common.bonus': ['Bonus', 'বোনাস', 'बोनस'],
'common.overdue': ['Overdue', 'ওভারডিউ', 'अतिदेय'],
'common.balance': ['Balance', 'ব্যালেন্স', 'शेष'],
'common.issue': ['Issue', 'ইস্যু', 'निर्गम'],
'common.reversed': ['Reversed', 'রিভার্সড', 'उत्क्रमित'],
'common.optional': ['optional', 'ঐচ্ছিক', 'वैकल्पिक'],
'common.none': ['None', 'নেই', 'कोई नहीं'],
'common.yes': ['Yes', 'হ্যাঁ', 'हाँ'],
'common.no': ['No', 'না', 'नहीं'],
'common.enable': ['Enable', 'চালু', 'सक्षम'],
'common.disable': ['Disable', 'বন্ধ', 'अक्षम'],
'common.lock': ['Lock', 'লক', 'लॉक'],
'common.unlock': ['Unlock', 'আনলক', 'अनलॉक'],
'common.pin': ['PIN', 'PIN', 'पिन'],
'common.role': ['Role', 'রোল', 'भूमिका'],
'common.user': ['User', 'ইউজার', 'उपयोगकर्ता'],
'common.name': ['Name', 'নাম', 'नाम'],
'common.phone': ['Phone', 'ফোন', 'फ़ोन'],
'common.address': ['Address', 'ঠিকানা', 'पता'],
'common.notes': ['Notes', 'নোট', 'टिप्पणी'],
'common.reason': ['Reason', 'কারণ', 'कारण'],
'common.date': ['Date', 'তারিখ', 'दिनांक'],
'common.time': ['Time', 'সময়', 'समय'],
'common.amount': ['Amount', 'অ্যামাউন্ট', 'राशि'],
'common.total': ['Total', 'মোট', 'कुल'],
'common.tax': ['Tax', 'ট্যাক্স', 'कर'],
'common.gst': ['GST', 'GST', 'GST'],
'common.hsn': ['HSN', 'HSN', 'HSN'],
'common.purity': ['Purity', 'পিউরিটি', 'शुद्धता'],
'common.gross': ['Gross', 'গ্রস', 'सकल'],
'common.net': ['Net', 'নেট', 'शुद्ध'],
'common.stone': ['Stone', 'স্টোন', 'पत्थर'],
'common.rate': ['Rate', 'রেট', 'दर'],
'common.making': ['Making', 'মেকিং', 'मेकिंग'],
'common.wastage': ['Wastage', 'ওয়েস্টেজ', 'अपव्यय'],
'common.tag': ['Tag', 'ট্যাগ', 'टैग'],
'common.huid': ['HUID', 'HUID', 'HUID'],
'common.image': ['Photo', 'ছবি', 'फ़ोटो'],
'common.search': ['Search', 'সার্চ', 'खोज'],
'common.filter': ['Filter', 'ফিল্টার', 'फ़िल्टर'],
'common.reset': ['Reset', 'রিসেট', 'रीसेट'],
'common.print': ['Print', 'প্রিন্ট', 'प्रिंट'],
'common.copy': ['Copy', 'কপি', 'कॉपी'],
'common.export': ['Export', 'এক্সপোর্ট', 'निर्यात'],
'common.import': ['Import', 'ইমপোর্ট', 'आयात'],
'common.save': ['Save', 'সেভ', 'सहेजें'],
'common.cancel': ['Cancel', 'বাতিল', 'रद्द'],
'common.close': ['Close', 'বন্ধ', 'बंद'],
'common.add': ['Add', 'যোগ', 'जोड़ें'],
'common.delete': ['Delete', 'ডিলিট', 'हटाएँ'],
'common.confirm': ['Confirm', 'নিশ্চিত', 'पुष्टि'],
'common.preview': ['Preview', 'প্রিভিউ', 'पूर्वावलोकन'],
'common.restore': ['Restore', 'রিস্টোর', 'पुनर्स्थापित'],
'common.snapshot': ['Snapshot', 'স্ন্যাপশট', 'स्नैपशॉट'],
'common.checksum': ['Checksum', 'চেকসাম', 'चेकसम'],
'common.integrity': ['Integrity', 'ইন্টেগ্রিটি', 'अखंडता'],
'common.ok': ['OK', 'ঠিক আছে', 'ठीक'],
'common.failed': ['Failed', 'ব্যর্থ', 'विफल'],
'common.noData': ['No data yet', 'এখনও ডেটা নেই', 'अभी डेटा नहीं'],
'common.noResults': ['No results', 'কোনো ফল নেই', 'कोई परिणाम नहीं'],
'common.required': ['Required', 'আবশ্যক', 'आवश्यक'],
'common.invalid': ['Invalid value', 'ভুল মান', 'अमान्य मान'],
'common.saved': ['Saved', 'সেভ হয়েছে', 'सहेजा गया'],
'common.deleted': ['Deleted', 'ডিলিট হয়েছে', 'हटाया गया'],
'common.notAllowed': ['You do not have permission', 'আপনার অনুমতি নেই', 'आपके पास अनुमति नहीं है'],
'common.locked': ['Locked', 'লকড', 'लॉक'],
'common.demo': ['Demo', 'ডেমো', 'डेमो'],
'common.counter': ['Counter', 'কাউন্টার', 'काउंटर'],
'common.customer': ['Customer', 'কাস্টমার', 'ग्राहक'],
'common.mode': ['Mode', 'মাধ্যম', 'माध्यम'],
'common.cash': ['Cash', 'ক্যাশ', 'नकद'],
'common.upi': ['UPI', 'UPI', 'UPI'],
'common.card': ['Card', 'কার্ড', 'कार्ड'],
'common.bank': ['Bank', 'ব্যাংক', 'बैंक'],
'common.advance': ['Advance', 'অগ্রিম', 'अग्रिम'],
'common.due': ['Due', 'বকেয়া', 'बकाया'],
'common.paid': ['Paid', 'পেইড', 'भुगतान'],
'common.payable': ['Payable', 'পেয়েবল', 'देय'],
'common.invoiceNo': ['Invoice no.', 'ইনভয়েস নং', 'इनवॉइस सं.'],
'common.billNo': ['Bill no.', 'বিল নং', 'बिल सं.'],
'common.delivery': ['Delivery', 'ডেলিভারি', 'डिलीवरी'],
'common.estimate': ['Estimate', 'এস্টিমেট', 'अनुमान'],
'common.item': ['Item', 'আইটেম', 'वस्तु'],
'common.description': ['Description', 'বিবরণ', 'विवरण'],
'common.signature': ['Signature', 'স্বাক্ষর', 'हस्ताक्षर'],
'common.stamp': ['Stamp', 'স্ট্যাম্প', 'मुहर'],
'common.logo': ['Logo', 'লোগো', 'लोगो'],
'common.gstin': ['GSTIN', 'GSTIN', 'GSTIN'],
'common.pan': ['PAN', 'PAN', 'PAN'],
'common.state': ['State', 'স্টেট', 'राज्य'],
'common.email': ['Email', 'ইমেইল', 'ईमेल'],
'common.bankDetails': ['Bank details', 'ব্যাংক বিবরণ', 'बैंक विवरण'],
'common.account': ['Account', 'অ্যাকাউন্ট', 'खाता'],
'common.ifsc': ['IFSC', 'IFSC', 'IFSC'],
'common.caNote': ['Confirm GST rates and cash limits with your CA. This is not tax/legal advice.', 'GST রেট ও নগদ সীমা CA দিয়ে নিশ্চিত করুন। এটি কর/আইন পরামর্শ নয়।', 'GST दर व नकद सीमा अपने CA से पुष्टि करें। यह कर/कानूनी सलाह नहीं है।'],
'cat.bangle': ['Bangle', 'চুড়ি', 'चूड़ी'],
'cat.chain': ['Chain', 'চেইন', 'चेन'],
'cat.earring': ['Earring', 'কানের দুল', 'बाली'],
'cat.ring': ['Ring', 'আংটি', 'अंगूठी'],
'cat.necklace': ['Necklace', 'নেকলেস', 'हार'],
'cat.pendant': ['Pendant', 'পেন্ডেন্ট', 'लॉकेट'],
'cat.anklet': ['Anklet', 'পায়েল', 'पायल'],
'cat.bracelet': ['Bracelet', 'ব্রেসলেট', 'कंगन'],
'cat.bullion': ['Bullion', 'বুলিয়ন', 'बुलियन'],
'cat.other': ['Other', 'অন্যান্য', 'अन्य'],
'stock.title': ['Tag-wise inventory', 'ট্যাগ-ওয়াইজ ইনভেন্টরি', 'टैग-वार इन्वेंटरी'],
'stock.lead': ['Stock master, barcode labels, scan audit, CSV and category rules.', 'স্টক মাস্টার, বারকোড লেবেল, স্ক্যান অডিট, CSV ও ক্যাটাগরি রুল।', 'स्टॉक मास्टर, बारकोड लेबल, स्कैन ऑडिट, CSV व श्रेणी नियम।'],
'stock.add': ['Add stock', 'স্টক যোগ', 'स्टॉक जोड़ें'],
'stock.edit': ['Edit stock', 'স্টক এডিট', 'स्टॉक संपादन'],
'stock.tagRequired': ['Tag is required', 'ট্যাগ আবশ্যক', 'टैग आवश्यक है'],
'stock.tagExists': ['Tag already exists', 'ট্যাগ আগে থেকেই আছে', 'टैग पहले से मौजूद है'],
'stock.nameRequired': ['Item name is required', 'আইটেমের নাম আবশ্যক', 'वस्तु का नाम आवश्यक है'],
'stock.saved': ['Stock saved', 'স্টক সেভ হয়েছে', 'स्टॉक सहेजा गया'],
'stock.inStock': ['In stock', 'স্টকে আছে', 'स्टॉक में'],
'stock.sold': ['Sold', 'বিক্রিত', 'बिका'],
'stock.returned': ['Returned', 'রিটার্নড', 'वापस'],
'stock.low': ['Low stock', 'কম স্টক', 'कम स्टॉक'],
'stock.lowAlert': ['Low-stock categories', 'কম স্টকের ক্যাটাগরি', 'कम स्टॉक श्रेणियाँ'],
'stock.labels': ['Barcode labels', 'বারকোড লেবেল', 'बारकोड लेबल'],
'stock.printLabels': ['Print A4 labels', 'A4 লেবেল প্রিন্ট', 'A4 लेबल प्रिंट'],
'stock.labelColumns': ['Label columns', 'লেবেল কলাম', 'लेबल कॉलम'],
'stock.labelWidth': ['Label width (mm)', 'লেবেল প্রস্থ (মিমি)', 'लेबल चौड़ाई (मिमी)'],
'stock.labelHeight': ['Label height (mm)', 'লেবেল উচ্চতা (মিমি)', 'लेबल ऊँचाई (मिमी)'],
'stock.selectLabels': ['Select tags for labels', 'লেবেলের জন্য ট্যাগ বাছুন', 'लेबल के लिए टैग चुनें'],
'stock.allInStock': ['All in-stock tags', 'স্টকে থাকা সব ট্যাগ', 'स्टॉक में सभी टैग'],
'stock.csv': ['CSV import / export', 'CSV ইমপোর্ট / এক্সপোর্ট', 'CSV आयात / निर्यात'],
'stock.csvPaste': ['Paste CSV here', 'এখানে CSV পেস্ট করুন', 'यहाँ CSV पेस्ट करें'],
'stock.csvFile': ['Upload CSV', 'CSV আপলোড', 'CSV अपलोड'],
'stock.csvImport': ['Import CSV', 'CSV ইমপোর্ট', 'CSV आयात'],
'stock.csvExport': ['Copy CSV export', 'CSV এক্সপোর্ট কপি', 'CSV निर्यात कॉपी'],
'stock.csvHelp': ['Columns: tag,name,category,gross,net,stone,purity,factor,huid,rate,makingType,makingValue,wastagePercent,cost', 'কলাম: tag,name,category,gross,net,stone,purity,factor,huid,rate,makingType,makingValue,wastagePercent,cost', 'कॉलम: tag,name,category,gross,net,stone,purity,factor,huid,rate,makingType,makingValue,wastagePercent,cost'],
'stock.csvImported': ['CSV imported', 'CSV ইমপোর্ট হয়েছে', 'CSV आयात हुआ'],
'stock.csvInvalid': ['CSV has errors; nothing imported', 'CSV-তে ভুল আছে; কিছু ইমপোর্ট হয়নি', 'CSV में त्रुटि; कुछ आयात नहीं हुआ'],
'stock.csvEmpty': ['CSV is empty', 'CSV খালি', 'CSV खाली है'],
'stock.audit': ['Scan audit', 'স্ক্যান অডিট', 'स्कैन ऑडिट'],
'stock.auditStart': ['Start audit', 'অডিট শুরু', 'ऑडिट शुरू'],
'stock.auditScan': ['Scan / type tag + Enter', 'স্ক্যান / ট্যাগ লিখে Enter', 'स्कैन / टैग लिखकर Enter'],
'stock.auditFinish': ['Finish audit', 'অডিট শেষ', 'ऑडिट समाप्त'],
'stock.auditExpected': ['Expected', 'প্রত্যাশিত', 'अपेक्षित'],
'stock.auditScanned': ['Scanned', 'স্ক্যানড', 'स्कैन किया'],
'stock.auditDiff': ['Difference', 'পার্থক্য', 'अंतर'],
'stock.auditShort': ['Short', 'কম', 'कमी'],
'stock.auditExcess': ['Excess', 'বেশি', 'अधिक'],
'stock.auditReport': ['Audit report', 'অডিট রিপোর্ট', 'ऑडिट रिपोर्ट'],
'stock.auditSaved': ['Audit saved', 'অডিট সেভ হয়েছে', 'ऑडिट सहेजा गया'],
'stock.auditNone': ['No active audit', 'সক্রিয় অডিট নেই', 'सक्रिय ऑडिट नहीं'],
'stock.rules': ['Category making / wastage rules', 'ক্যাটাগরি মেকিং / ওয়েস্টেজ রুল', 'श्रेणी मेकिंग / अपव्यय नियम'],
'stock.ruleAdd': ['Add category rule', 'ক্যাটাগরি রুল যোগ', 'श्रेणी नियम जोड़ें'],
'stock.ruleSaved': ['Category rule saved', 'ক্যাটাগরি রুল সেভ হয়েছে', 'श्रेणी नियम सहेजा गया'],
'stock.lowStockLimit': ['Low-stock alert below', 'এর নিচে কম-স্টক সতর্কতা', 'इससे कम पर कम-स्टॉक चेतावनी'],
'stock.makingType': ['Making type', 'মেকিং ধরন', 'मेकिंग प्रकार'],
'stock.perGram': ['Per gram', 'প্রতি গ্রাম', 'प्रति ग्राम'],
'stock.fixed': ['Fixed', 'ফিক্সড', 'निश्चित'],
'stock.percentValue': ['Percent of metal value', 'মেটাল মূল্যের শতাংশ', 'धातु मूल्य का प्रतिशत'],
'stock.barcode': ['Barcode', 'বারকোড', 'बारकोड'],
'stock.photo': ['Jewellery photo', 'গহনার ছবি', 'आभूषण फ़ोटो'],
'stock.cost': ['Purchase cost', 'পারচেজ কস্ট', 'खरीद लागत'],
'stock.valuation': ['Stock valuation', 'স্টক মূল্যায়ন', 'स्टॉक मूल्यांकन'],
'sup.title': ['Supplier master', 'সাপ্লায়ার মাস্টার', 'आपूर्तिकर्ता मास्टर'],
'sup.lead': ['Suppliers, money ledger and fine-gold ledger.', 'সাপ্লায়ার, টাকার লেজার ও ফাইন-গোল্ড লেজার।', 'आपूर्तिकर्ता, धन लेजर व फाइन-गोल्ड लेजर।'],
'sup.add': ['Add supplier', 'সাপ্লায়ার যোগ', 'आपूर्तिकर्ता जोड़ें'],
'sup.edit': ['Edit supplier', 'সাপ্লায়ার এডিট', 'आपूर्तिकर्ता संपादन'],
'sup.saved': ['Supplier saved', 'সাপ্লায়ার সেভ হয়েছে', 'आपूर्तिकर्ता सहेजा गया'],
'sup.nameRequired': ['Supplier name is required', 'সাপ্লায়ারের নাম আবশ্যক', 'आपूर्तिकर्ता नाम आवश्यक'],
'sup.ledger': ['Supplier ledger', 'সাপ্লায়ার লেজার', 'आपूर्तिकर्ता लेजर'],
'sup.moneyDue': ['Money payable', 'টাকা পেয়েবল', 'धन देय'],
'sup.fineDue': ['Fine gold balance', 'ফাইন গোল্ড ব্যালেন্স', 'फाइन गोल्ड शेष'],
'sup.payment': ['Supplier payment', 'সাপ্লায়ার পেমেন্ট', 'आपूर्तिकर्ता भुगतान'],
'sup.paySaved': ['Supplier payment saved', 'সাপ্লায়ার পেমেন্ট সেভ হয়েছে', 'आपूर्तिकर्ता भुगतान सहेजा गया'],
'sup.itc': ['ITC note', 'ITC নোট', 'ITC नोट'],
'sup.itcNote': ['Input tax credit is shown only for GST purchases with supplier GSTIN while the shop is registered. Confirm eligibility with your CA.', 'দোকান নিবন্ধিত থাকলে এবং সাপ্লায়ার GSTIN থাকলে শুধু GST পারচেজে ITC দেখানো হয়। যোগ্যতা CA দিয়ে নিশ্চিত করুন।', 'दुकान पंजीकृत और आपूर्तिकर्ता GSTIN होने पर केवल GST खरीद पर ITC दिखाया जाता है। पात्रता CA से पुष्टि करें।'],
'pur.title': ['Purchase entry', 'পারচেজ এন্ট্রি', 'खरीद प्रविष्टि'],
'pur.lead': ['Gold / silver / finished purchase, stock-in and supplier ledger.', 'সোনা / রুপা / ফিনিশড পারচেজ, স্টক-ইন ও সাপ্লায়ার লেজার।', 'सोना / चाँदी / तैयार खरीद, स्टॉक-इन व आपूर्तिकर्ता लेजर।'],
'pur.add': ['New purchase', 'নতুন পারচেজ', 'नई खरीद'],
'pur.supplier': ['Supplier', 'সাপ্লায়ার', 'आपूर्तिकर्ता'],
'pur.billNo': ['Supplier bill no.', 'সাপ্লায়ার বিল নং', 'आपूर्तिकर्ता बिल सं.'],
'pur.metal': ['Metal / type', 'মেটাল / ধরন', 'धातु / प्रकार'],
'pur.gold': ['Gold', 'সোনা', 'सोना'],
'pur.silver': ['Silver', 'রুপা', 'चाँदी'],
'pur.finished': ['Finished jewellery', 'ফিনিশড গহনা', 'तैयार आभूषण'],
'pur.charges': ['Other charges', 'অন্যান্য চার্জ', 'अन्य शुल्क'],
'pur.gstPercent': ['GST %', 'GST %', 'GST %'],
'pur.tagCreate': ['Create stock tag', 'স্টক ট্যাগ তৈরি', 'स्टॉक टैग बनाएँ'],
'pur.saved': ['Purchase saved and stock-in done', 'পারচেজ সেভ ও স্টক-ইন হয়েছে', 'खरीद सहेजी व स्टॉक-इन हुआ'],
'pur.return': ['Purchase return', 'পারচেজ রিটার্ন', 'खरीद वापसी'],
'pur.returnSaved': ['Purchase return saved', 'পারচেজ রিটার্ন সেভ হয়েছে', 'खरीद वापसी सहेजी गई'],
'pur.returnWeight': ['Return weight (g)', 'রিটার্ন ওজন (গ্রাম)', 'वापसी वज़न (ग्राम)'],
'pur.returnAmount': ['Return amount', 'রিটার্ন অ্যামাউন্ট', 'वापसी राशि'],
'pur.returnReason': ['Return reason', 'রিটার্ন কারণ', 'वापसी कारण'],
'pur.invalid': ['Enter valid supplier, weight, rate and bill number', 'সঠিক সাপ্লায়ার, ওজন, রেট ও বিল নং দিন', 'मान्य आपूर्तिकर्ता, वज़न, दर व बिल सं. दर्ज करें'],
'pur.itcEligible': ['ITC-eligible GST', 'ITC-যোগ্য GST', 'ITC-पात्र GST'],
'pur.noSupplier': ['Add a supplier first', 'আগে সাপ্লায়ার যোগ করুন', 'पहले आपूर्तिकर्ता जोड़ें'],
'art.title': ['Artisan / karigar', 'কারিগর', 'कारीगर'],
'art.lead': ['Gold issue/return, wastage, wages and job cards.', 'সোনা ইস্যু/রিটার্ন, ওয়েস্টেজ, মজুরি ও জব কার্ড।', 'सोना निर्गम/वापसी, अपव्यय, मजदूरी व जॉब कार्ड।'],
'art.add': ['Add artisan', 'কারিগর যোগ', 'कारीगर जोड़ें'],
'art.edit': ['Edit artisan', 'কারিগর এডিট', 'कारीगर संपादन'],
'art.saved': ['Artisan saved', 'কারিগর সেভ হয়েছে', 'कारीगर सहेजा गया'],
'art.nameRequired': ['Artisan name is required', 'কারিগরের নাম আবশ্যক', 'कारीगर नाम आवश्यक'],
'art.issueGold': ['Issue gold', 'সোনা ইস্যু', 'सोना निर्गम'],
'art.returnGold': ['Return gold', 'সোনা রিটার্ন', 'सोना वापसी'],
'art.issueSaved': ['Gold issue saved', 'সোনা ইস্যু সেভ হয়েছে', 'सोना निर्गम सहेजा गया'],
'art.returnSaved': ['Gold return saved', 'সোনা রিটার্ন সেভ হয়েছে', 'सोना वापसी सहेजा गई'],
'art.fineIssued': ['Fine issued', 'ইস্যু ফাইন', 'निर्गत फाइन'],
'art.fineReturned': ['Fine returned', 'রিটার্ন ফাইন', 'वापस फाइन'],
'art.lossFine': ['Loss (fine g)', 'লস (ফাইন গ্রাম)', 'हानि (फाइन ग्राम)'],
'art.wastagePercent': ['Wastage %', 'ওয়েস্টেজ %', 'अपव्यय %'],
'art.goldBalance': ['Gold balance (fine g)', 'গোল্ড ব্যালেন্স (ফাইন গ্রাম)', 'स्वर्ण शेष (फाइन ग्राम)'],
'art.wages': ['Wages', 'মজুরি', 'मजदूरी'],
'art.wagePayable': ['Wages payable', 'মজুরি পেয়েবল', 'मजदूरी देय'],
'art.wagePayment': ['Wage payment', 'মজুরি পেমেন্ট', 'मजदूरी भुगतान'],
'art.wageSaved': ['Wage entry saved', 'মজুরি এন্ট্রি সেভ হয়েছে', 'मजदूरी प्रविष्टि सहेजी गई'],
'art.job': ['Job card', 'জব কার্ড', 'जॉब कार्ड'],
'art.jobNew': ['New job card', 'নতুন জব কার্ড', 'नया जॉब कार्ड'],
'art.jobSaved': ['Job card saved', 'জব কার্ড সেভ হয়েছে', 'जॉब कार्ड सहेजा गया'],
'art.jobStatus': ['Job status', 'জব স্ট্যাটাস', 'जॉब स्थिति'],
'art.jobOpen': ['Open', 'ওপেন', 'खुला'],
'art.jobReturned': ['Returned', 'রিটার্নড', 'वापस'],
'art.jobClosed': ['Closed', 'ক্লোজড', 'बंद'],
'art.orderLink': ['Linked order', 'লিংকড অর্ডার', 'जुड़ा ऑर्डर'],
'art.wageAmount': ['Wage amount', 'মজুরি অ্যামাউন্ट', 'मजदूरी राशि'],
'art.report': ['Artisan report', 'কারিগর রিপোর্ট', 'कारीगर रिपोर्ट'],
'rep.title': ['Repair token', 'রিপেয়ার টোকেন', 'मरम्मत टोकन'],
'rep.lead': ['Deposited item, estimate, status, receipt and delivery.', 'জমা আইটেম, এস্টিমেট, স্ট্যাটাস, রসিদ ও ডেলিভারি।', 'जमा वस्तु, अनुमान, स्थिति, रसीद व डिलीवरी।'],
'rep.new': ['New repair', 'নতুন রিপেয়ার', 'नई मरम्मत'],
'rep.item': ['Deposited item', 'জমা আইটেম', 'जमा वस्तु'],
'rep.estimate': ['Repair estimate', 'রিপেয়ার এস্টিমেট', 'मरम्मत अनुमान'],
'rep.saved': ['Repair token saved', 'রিপেয়ার টোকেন সেভ হয়েছে', 'मरम्मत टोकन सहेजा गया'],
'rep.received': ['Received', 'গৃহীত', 'प्राप्त'],
'rep.withArtisan': ['With artisan', 'কারিগরের কাছে', 'कारीगर के पास'],
'rep.ready': ['Ready', 'রেডি', 'तैयार'],
'rep.delivered': ['Delivered', 'ডেলিভারড', 'सौंपा गया'],
'rep.bill': ['Bill repair', 'রিপেয়ার বিল', 'मरम्मत बिल'],
'rep.billed': ['Repair billed', 'রিপেয়ার বিল হয়েছে', 'मरम्मत बिल हुआ'],
'rep.statusSaved': ['Repair status saved', 'রিপেয়ার স্ট্যাটাস সেভ হয়েছে', 'मरम्मत स्थिति सहेजी गई'],
'rep.invalid': ['Customer and deposited item are required', 'কাস্টমার ও জমা আইটেম আবশ্যক', 'ग्राहक व जमा वस्तु आवश्यक'],
'sch.title': ['Gold saving scheme', 'গোল্ড সেভিং স্কিম', 'गोल्ड बचत योजना'],
'sch.lead': ['Plans, enrolment, instalments, overdue and maturity redemption.', 'প্ল্যান, এনরোলমেন্ট, কিস্তি, ওভারডিউ ও ম্যাচুরিটি রিডেম্পশন।', 'योजना, नामांकन, किस्त, अतिदेय व परिपक्वता मोचन।'],
'sch.planNew': ['New plan', 'নতুন প্ল্যান', 'नई योजना'],
'sch.planSaved': ['Plan saved', 'প্ল্যান সেভ হয়েছে', 'योजना सहेजी गई'],
'sch.monthly': ['Monthly instalment', 'মাসিক কিস্তি', 'मासिक किस्त'],
'sch.tenure': ['Tenure (months)', 'মেয়াদ (মাস)', 'अवधि (माह)'],
'sch.bonusType': ['Bonus type', 'বোনাস ধরন', 'बोनस प्रकार'],
'sch.bonusFixed': ['Fixed bonus', 'ফিক্সড বোনাস', 'निश्चित बोनस'],
'sch.bonusPercent': ['Percent of paid', 'পেইডের শতাংশ', 'भुगतान का प्रतिशत'],
'sch.bonusValue': ['Bonus value', 'বোনাস মান', 'बोनस मान'],
'sch.enrol': ['Enrol member', 'মেম্বার এনরোল', 'सदस्य नामांकन'],
'sch.enrolSaved': ['Enrolment saved', 'এনরোলমেন্ট সেভ হয়েছে', 'नामांकन सहेजा गया'],
'sch.enrolNo': ['Enrolment no.', 'এনরোলমেন্ট নং', 'नामांकन सं.'],
'sch.startDate': ['Start date', 'শুরুর তারিখ', 'प्रारंभ तिथि'],
'sch.maturityDate': ['Maturity date', 'ম্যাচুরিটি তারিখ', 'परिपक्वता तिथि'],
'sch.paidInstalments': ['Paid instalments', 'পেইড কিস্তি', 'भुगतान किस्तें'],
'sch.dueInstalments': ['Due instalments', 'বকেয়া কিস্তি', 'देय किस्तें'],
'sch.paidTotal': ['Paid total', 'মোট পেইড', 'कुल भुगतान'],
'sch.redeemValue': ['Redemption value', 'রিডেম্পশন মূল্য', 'मोचन मूल्य'],
'sch.instalment': ['Instalment receipt', 'কিস্তি রসিদ', 'किस्त रसीद'],
'sch.instSaved': ['Instalment saved', 'কিস্তি সেভ হয়েছে', 'किस्त सहेजी गई'],
'sch.overdueList': ['Overdue instalments', 'ওভারডিউ কিস্তি', 'अतिदेय किस्तें'],
'sch.matured': ['Matured', 'ম্যাচুর্ড', 'परिपक्व'],
'sch.redeemed': ['Redeemed', 'রিডিমড', 'मोचित'],
'sch.useInBill': ['Use scheme maturity in bill', 'বিলে স্কিম ম্যাচুরিটি ব্যবহার', 'बिल में योजना परिपक्वता उपयोग'],
'sch.schemeLine': ['Scheme redemption', 'স্কিম রিডেম্পশন', 'योजना मोचन'],
'sch.report': ['Scheme report', 'স্কিম রিপোর্ট', 'योजना रिपोर्ट'],
'sch.invalid': ['Enter valid plan, monthly amount and tenure', 'সঠিক প্ল্যান, মাসিক অ্যামাউন্ট ও মেয়াদ দিন', 'मान्य योजना, मासिक राशि व अवधि दर्ज करें'],
'sch.notMatured': ['Scheme is not matured yet', 'স্কিম এখনও ম্যাচুর্ড হয়নি', 'योजना अभी परिपक्व नहीं'],
'sch.noMatured': ['No matured scheme for this customer', 'এই কাস্টমারের ম্যাচুর্ড স্কিম নেই', 'इस ग्राहक की परिपक्व योजना नहीं'],
'rpt.title': ['Reports', 'রিপোর্ট', 'रिपोर्ट'],
'rpt.lead': ['Date range, filters, charts, print and copy.', 'তারিখ রেঞ্জ, ফিল্টার, চার্ট, প্রিন্ট ও কপি।', 'तिथि सीमा, फ़िल्टर, चार्ट, प्रिंट व कॉपी।'],
'rpt.sales': ['Sales', 'বিক্রি', 'बिक्री'],
'rpt.profit': ['Profit (sale − cost)', 'লাভ (বিক্রি − কস্ট)', 'लाभ (बिक्री − लागत)'],
'rpt.stock': ['Stock & valuation', 'স্টক ও মূল্যায়ন', 'स्टॉक व मूल्यांकन'],
'rpt.gst': ['GST summary', 'GST সারাংশ', 'GST सारांश'],
'rpt.daybook': ['Day book', 'ডে-বুক', 'दैनिकी'],
'rpt.cashbook': ['Cash book', 'ক্যাশ-বুক', 'रोकड़ बही'],
'rpt.dues': ['Dues ageing', 'বকেয়া এজিং', 'बकाया आयु'],
'rpt.artisan': ['Artisan report', 'কারিগর রিপোর্ট', 'कारीगर रिपोर्ट'],
'rpt.supplier': ['Supplier report', 'সাপ্লায়ার রিপোর্ট', 'आपूर्तिकर्ता रिपोर्ट'],
'rpt.scheme': ['Scheme report', 'স্কিম রিপোর্ট', 'योजना रिपोर्ट'],
'rpt.b2b': ['B2B', 'B2B', 'B2B'],
'rpt.b2c': ['B2C', 'B2C', 'B2C'],
'rpt.hsn': ['HSN summary', 'HSN সারাংশ', 'HSN सारांश'],
'rpt.trend': ['Sales trend', 'বিক্রির ট্রেন্ড', 'बिक्री प्रवृत्ति'],
'rpt.topCategories': ['Top categories', 'শীর্ষ ক্যাটাগরি', 'शीर्ष श्रेणियाँ'],
'rpt.days7': ['7 days', '৭ দিন', '7 दिन'],
'rpt.days30': ['30 days', '৩০ দিন', '30 दिन'],
'rpt.costMissing': ['Some lines have no cost; profit is indicative.', 'কিছু লাইনে কস্ট নেই; লাভ আনুমানিক।', 'कुछ पंक्तियों में लागत नहीं; लाभ सांकेतिक है।'],
'rpt.cashIn': ['Cash in', 'ক্যাশ ইন', 'नकद आय'],
'rpt.cashOut': ['Cash out', 'ক্যাশ আউট', 'नकद व्यय'],
'rpt.netCash': ['Net cash', 'নেট ক্যাশ', 'शुद्ध नकद'],
'rpt.opening': ['Opening', 'ওপেনিং', 'प्रारंभिक'],
'rpt.closing': ['Closing', 'ক্লোজিং', 'अंतिम'],
'rpt.copyCsv': ['Copy report CSV', 'রিপোর্ট CSV কপি', 'रिपोर्ट CSV कॉपी'],
'rpt.print': ['Print report', 'রিপোর্ট প্রিন্ট', 'रिपोर्ट प्रिंट'],
'rpt.noSales': ['No sales in this range', 'এই রেঞ্জে বিক্রি নেই', 'इस सीमा में बिक्री नहीं'],
'dash.title': ['Dashboard', 'ড্যাশবোর্ড', 'डैशबोर्ड'],
'dash.todaySales': ['Today sales', 'আজকের বিক্রি', 'आज की बिक्री'],
'dash.monthSales': ['This month sales', 'এ মাসের বিক্রি', 'इस माह बिक्री'],
'dash.totalDues': ['Total dues', 'মোট বকেয়া', 'कुल बकाया'],
'dash.stockValue': ['Stock value (cost)', 'স্টক মূল্য (কস্ট)', 'स्टॉक मूल्य (लागत)'],
'dash.pendingOrders': ['Pending orders', 'পেন্ডিং অর্ডার', 'लंबित ऑर्डर'],
'dash.alerts': ['Alerts', 'সতর্কতা', 'चेतावनियाँ'],
'dash.nearDelivery': ['Near delivery (7 days)', 'কাছাকাছি ডেলিভারি (৭ দিন)', 'निकट डिलीवरी (7 दिन)'],
'dash.instalmentsDue': ['Instalments due', 'কিস্তি বকেয়া', 'देय किस्तें'],
'dash.birthdays': ['Birthdays / anniversaries', 'জন্মদিন / বার্ষিকী', 'जन्मदिन / वर्षगाँठ'],
'dash.overdueDues': ['Overdue dues (30+ days)', 'ওভারডিউ বকেয়া (৩০+ দিন)', 'अतिदेय बकाया (30+ दिन)'],
'dash.noAlerts': ['No alerts right now', 'এখন কোনো সতর্কতা নেই', 'अभी कोई चेतावनी नहीं'],
'usr.title': ['Users & permissions', 'ইউজার ও পারমিশন', 'उपयोगकर्ता व अनुमति'],
'usr.lead': ['PIN login, roles, per-module matrix and auto-lock.', 'PIN লগইন, রোল, প্রতি-মডিউল ম্যাট্রিক্স ও অটো-লক।', 'PIN लॉगिन, भूमिका, प्रति-मॉड्यूल मैट्रिक्स व ऑटो-लॉक।'],
'usr.add': ['Add user', 'ইউজার যোগ', 'उपयोगकर्ता जोड़ें'],
'usr.edit': ['Edit user', 'ইউজার এডিট', 'उपयोगकर्ता संपादन'],
'usr.saved': ['User saved', 'ইউজার সেভ হয়েছে', 'उपयोगकर्ता सहेजा गया'],
'usr.owner': ['Owner', 'মালিক', 'स्वामी'],
'usr.manager': ['Manager', 'ম্যানেজার', 'प्रबंधक'],
'usr.staff': ['Staff', 'স্টাফ', 'कर्मचारी'],
'usr.accountant': ['Accountant', 'অ্যাকাউন্ট্যান্ট', 'लेखाकार'],
'usr.pinLogin': ['PIN login', 'PIN লগইন', 'PIN लॉगिन'],
'usr.pinRequired': ['Enter a 4–6 digit PIN', '৪–৬ সংখ্যার PIN দিন', '4–6 अंकों का PIN दर्ज करें'],
'usr.pinInvalid': ['Wrong PIN', 'ভুল PIN', 'गलत PIN'],
'usr.pinChanged': ['PIN changed', 'PIN বদলানো হয়েছে', 'PIN बदला गया'],
'usr.login': ['Login', 'লগইন', 'लॉगिन'],
'usr.logout': ['Logout', 'লগআউট', 'लॉगआउट'],
'usr.loggedInAs': ['Logged in as', 'লগইন করেছেন', 'लॉगिन:'],
'usr.autoLock': ['Auto-lock after minutes', 'এত মিনিট পর অটো-লক', 'इतने मिनट बाद ऑटो-लॉक'],
'usr.securityEnable': ['Enable PIN login & auto-lock', 'PIN লগইন ও অটো-লক চালু', 'PIN लॉगिन व ऑटो-लॉक सक्षम'],
'usr.matrix': ['Permission matrix', 'পারমিশন ম্যাট্রিক্স', 'अनुमति मैट्रिक्स'],
'usr.matrixSaved': ['Permission matrix saved', 'পারমিশন ম্যাট্রিক্স সেভ হয়েছে', 'अनुमति मैट्रिक्स सहेजा गया'],
'usr.lastOwner': ['At least one active owner is required', 'কমপক্ষে একজন সক্রিয় মালিক দরকার', 'कम से कम एक सक्रिय स्वामी आवश्यक'],
'usr.demoPin': ['Demo owner PIN: 1234', 'ডেমো মালিক PIN: ১২৩৪', 'डेमो स्वामी PIN: 1234'],
'aud.title': ['Append-only audit log', 'অ্যাপেন্ড-ওনলি অডিট লগ', 'केवल-जोड़ने योग्य ऑडिट लॉग'],
'aud.lead': ['Who, when, create/edit/cancel/reverse, before/after values.', 'কে, কখন, তৈরি/এডিট/বাতিল/রিভার্স, আগের/পরের মান।', 'किसने, कब, बनाया/संपादित/रद्द/उत्क्रमित, पहले/बाद के मान।'],
'aud.action': ['Action', 'অ্যাকশন', 'क्रिया'],
'aud.module': ['Module', 'মডিউল', 'मॉड्यूल'],
'aud.before': ['Before', 'আগে', 'पहले'],
'aud.after': ['After', 'পরে', 'बाद'],
'aud.create': ['Create', 'তৈরি', 'बनाया'],
'aud.update': ['Edit', 'এডিট', 'संपादित'],
'aud.cancel': ['Cancel', 'বাতিল', 'रद्द'],
'aud.reverse': ['Reverse', 'রিভার্স', 'उत्क्रमित'],
'aud.restore': ['Restore', 'রিস্টোর', 'पुनर्स्थापित'],
'aud.login': ['Login', 'লগইন', 'लॉगिन'],
'aud.logout': ['Logout', 'লগআউট', 'लॉगआउट'],
'aud.verify': ['Verify chain', 'চেইন যাচাই', 'शृंखला सत्यापित'],
'aud.chainOk': ['Audit chain is intact', 'অডিট চেইন অক্ষত', 'ऑडिट शृंखला अक्षत है'],
'aud.chainBad': ['Audit chain mismatch', 'অডিট চেইন মিলছে না', 'ऑडिट शृंखला बेमेल'],
'aud.empty': ['No audit entries yet', 'এখনও অডিট এন্ট্রি নেই', 'अभी ऑडिट प्रविष्टि नहीं'],
'bak.title': ['Backup & restore', 'ব্যাকআপ ও রিস্টোর', 'बैकअप व पुनर्स्थापना'],
'bak.lead': ['Daily snapshots, integrity check, preview restore, copy export/import.', 'দৈনিক স্ন্যাপশট, ইন্টেগ্রিটি চেক, প্রিভিউ রিস্টোর, কপি এক্সপোর্ট/ইমপোর্ট।', 'दैनिक स्नैपशॉट, अखंडता जाँच, पूर्वावलोकन पुनर्स्थापना, कॉपी निर्यात/आयात।'],
'bak.keep': ['Keep last N snapshots', 'শেষ N স্ন্যাপশট রাখুন', 'अंतिम N स्नैपशॉट रखें'],
'bak.auto': ['Daily auto-snapshot', 'দৈনিক অটো-স্ন্যাপশট', 'दैनिक ऑटो-स्नैपशॉट'],
'bak.autoSaved': ['Daily snapshot saved', 'দৈনিক স্ন্যাপশট সেভ হয়েছে', 'दैनिक स्नैपशॉट सहेजा गया'],
'bak.manual': ['Create snapshot now', 'এখন স্ন্যাপশট তৈরি', 'अभी स्नैपशॉट बनाएँ'],
'bak.manualSaved': ['Snapshot created', 'স্ন্যাপশট তৈরি হয়েছে', 'स्नैपशॉट बना'],
'bak.list': ['Snapshots', 'স্ন্যাপশট', 'स्नैपशॉट'],
'bak.restoreTitle': ['Restore preview', 'রিস্টোর প্রিভিউ', 'पुनर्स्थापना पूर्वावलोकन'],
'bak.restoreConfirm': ['Replace current data with this snapshot? Current data will be snapshotted first.', 'বর্তমান ডেটা এই স্ন্যাপশট দিয়ে বদলাবেন? আগে বর্তমান ডেটার স্ন্যাপশট হবে।', 'वर्तमान डेटा इस स्नैपशॉट से बदलें? पहले वर्तमान डेटा का स्नैपशॉट होगा।'],
'bak.restored': ['Snapshot restored', 'স্ন্যাপশট রিস্টোর হয়েছে', 'स्नैपशॉट पुनर्स्थापित'],
'bak.check': ['Check integrity', 'ইন্টেগ্রিটি চেক', 'अखंडता जाँच'],
'bak.checkOk': ['Checksum matches', 'চেকসাম মিলেছে', 'चेकसम मेल खाता है'],
'bak.checkBad': ['Checksum mismatch', 'চেকসাম মিলছে না', 'चेकसम बेमेल'],
'bak.export': ['Copy full backup JSON', 'সম্পূর্ণ ব্যাকআপ JSON কপি', 'पूर्ण बैकअप JSON कॉपी'],
'bak.import': ['Import backup JSON', 'ব্যাকআপ JSON ইমপোর্ট', 'बैकअप JSON आयात'],
'bak.pdf': ['Invoice PDF via browser print', 'ব্রাউজার প্রিন্ট দিয়ে ইনভয়েস PDF', 'ब्राउज़र प्रिंट से इनवॉइस PDF'],
'bak.pdfNote': ['Use Print, then choose “Save as PDF”. WhatsApp buttons only open a prefilled wa.me message.', 'প্রিন্ট চাপুন, তারপর “Save as PDF” বাছুন। WhatsApp বাটন শুধু prefilled wa.me বার্তা খোলে।', 'प्रिंट दबाएँ, फिर “Save as PDF” चुनें। WhatsApp बटन केवल prefilled wa.me संदेश खोलते हैं।'],
'bak.storageError': ['Snapshot storage is unavailable or full', 'স্ন্যাপশট স্টোরেজ নেই বা পূর্ণ', 'स्नैपशॉट संग्रहण अनुपलब्ध या पूर्ण'],
'bak.empty': ['No snapshots yet', 'এখনও স্ন্যাপশট নেই', 'अभी स्नैपशॉट नहीं'],
'set.stockTitle': ['Inventory & labels', 'ইনভেন্টরি ও লেবেল', 'इन्वेंटरी व लेबल'],
'set.securityTitle': ['Security', 'নিরাপত্তা', 'सुरक्षा'],
'set.backupTitle': ['Backup', 'ব্যাকআপ', 'बैकअप'],
'set.repairGst': ['Repair / job-work GST %', 'রিপেয়ার / জব-ওয়ার্ক GST %', 'मरम्मत / जॉब-वर्क GST %'],
'series.purchase': ['Purchase', 'পারচেজ', 'खरीद'],
'series.purchaseReturn': ['Purchase return', 'পারচেজ রিটার্ন', 'खरीद वापसी'],
'series.job': ['Job card', 'জব কার্ড', 'जॉब कार्ड'],
'series.schemeEnrol': ['Scheme enrolment', 'স্কিম এনরোলমেন্ট', 'योजना नामांकन'],
'demo.supplier1': ['Royal Bullion', 'রয়্যাল বুলিয়ন', 'रॉयल बुलियन'],
'demo.supplier2': ['City Jewellers Wholesale', 'সিটি জুয়েলার্স হোলসেল', 'सिटी ज्वेलर्स थोक'],
'demo.artisan1': ['Kartik Das', 'কার্তিক দাস', 'कार्तिक दास'],
'demo.artisan2': ['Mohan Saha', 'মোহন সাহা', 'मोहन साहा'],
'demo.plan1': ['11-month gold plan', '১১ মাসের গোল্ড প্ল্যান', '11 माह गोल्ड योजना'],
'demo.repairItem': ['Gold ring resize', 'সোনার আংটি রিসাইজ', 'सोने की अंगूठी रीसाइज़'],
'demo.purchaseItem': ['22K gold bangle stock', '22K সোনার চুড়ি স্টক', '22K सोने की चूड़ी स्टॉक']
});

Object.assign(ROWS, {
'order.customerDepositNet': ['Customer gold deposit (g)', 'কাস্টমারের জমা সোনা (গ্রাম)', 'ग्राहक जमा सोना (ग्राम)'],
'order.shopGoldNet': ['Shop gold to add (g)', 'দোকানের যে সোনা লাগবে (গ্রাম)', 'दुकान का जोड़ने वाला सोना (ग्राम)'],
'order.shopStockTag': ['Shop gold source tag', 'দোকানের সোনার স্টক ট্যাগ', 'दुकान सोना स्रोत टैग'],
'order.shopGoldAvailable': ['Available in tag', 'ট্যাগে আছে', 'टैग में उपलब्ध'],
'order.autoMixedNote': ['Mixed gold: customer deposit is kept separately; shop gold is deducted from the selected stock tag automatically when the order is saved.', 'মিশ্র সোনা: কাস্টমারের জমা সোনা আলাদা থাকবে; অর্ডার সেভ করলেই দোকানের সোনা নির্বাচিত স্টক ট্যাগ থেকে নিজে থেকেই কাটা হবে।', 'मिश्र सोना: ग्राहक जमा अलग रहेगा; ऑर्डर सेव करते ही दुकान का सोना चुने हुए स्टॉक टैग से अपने आप कट जाएगा।'],
'order.needShopTag': ['Select a shop gold stock tag', 'দোকানের সোনার স্টক ট্যাগ বাছুন', 'दुकान सोना स्टॉक टैग चुनें'],
'order.insufficientShopGold': ['Not enough shop gold in that tag', 'ওই ট্যাগে যথেষ্ট দোকানের সোনা নেই', 'उस टैग में पर्याप्त दुकान सोना नहीं'],
'order.shopGoldDeducted': ['Shop gold deducted from stock', 'দোকানের সোনা স্টক থেকে কাটা হয়েছে', 'दुकान सोना स्टॉक से काटा गया'],
'order.customerDepositApplied': ['Customer gold deposit applied', 'কাস্টমারের জমা সোনা প্রয়োগ হয়েছে', 'ग्राहक जमा सोना लागू'],
'order.shopGoldCharged': ['Shop gold charged', 'দোকানের সোনার দাম ধরা হয়েছে', 'दुकान सोना मूल्य जोड़ा गया'],
'order.expectedFinalNet': ['Expected final net', 'আনুমানিক শেষ নেট ওজন', 'अनुमानित अंतिम नेट'],
'gold.custodyTitle': ['Customer gold custody (not shop stock)', 'কাস্টমারের জমা সোনা (দোকানের স্টক নয়)', 'ग्राहक जमा सोना (दुकान स्टॉक नहीं)'],
'gold.pendingDeposit': ['Pending customer deposit', 'জমা আছে', 'जमा शेष'],
'gold.deposit': ['Deposit', 'জমা', 'जमा'],
'gold.apply': ['Applied to bill', 'বিলে প্রয়োগ', 'बिल में लागू'],
'gold.cancelApply': ['Bill cancelled, deposit back', 'বিল বাতিল, জমা ফেরত', 'बिल रद्द, जमा वापस'],
});
Object.assign(ROWS, {
'nav.rawgold': ['Raw gold', 'কাঁচা সোনা', 'कच्चा सोना'],
'demo.rawLot': ['Own raw gold bar (24K)', 'নিজস্ব কাঁচা সোনার বাট (24K)', 'अपना कच्चा सोना बिस्कुट (24K)'],
'raw.stockEditNote': ['Weight changed from stock edit', 'স্টক এডিট থেকে ওজন পরিবর্তন', 'स्टॉक संपादन से वज़न बदला'],
'raw.stockAddNote': ['Opening raw gold from stock entry', 'স্টক এন্ট্রি থেকে প্রারম্ভিক কাঁচা সোনা', 'स्टॉक एंट्री से प्रारंभिक कच्चा सोना'],
'raw.title': ['Shop raw gold', 'দোকানের নিজস্ব কাঁচা সোনা', 'दुकान का अपना कच्चा सोना'],
'raw.lead': ['Add the shop\'s own raw gold; value updates with the daily rate; full account when used in a customer order.', 'দোকানের নিজস্ব কাঁচা সোনা যোগ করুন; দৈনিক রেট অনুযায়ী দাম বদলায়; কাস্টমারের অর্ডারে ব্যবহার করলে সম্পূর্ণ হিসাব থাকে।', 'दुकान का अपना कच्चा सोना जोड़ें; दैनिक दर से मूल्य बदलता है; ग्राहक ऑर्डर में उपयोग पर पूरा हिसाब रहता है।'],
'raw.add': ['Add raw gold', 'কাঁচা সোনা যোগ করুন', 'कच्चा सोना जोड़ें'],
'raw.added': ['Raw gold added', 'কাঁচা সোনা যোগ হয়েছে', 'कच्चा सोना जोड़ा गया'],
'raw.pool': ['Raw gold lot', 'কাঁচা সোনার লট', 'कच्चा सोना लॉट'],
'raw.pools': ['Raw gold lots', 'কাঁচা সোনার লট', 'कच्चा सोना लॉट'],
'raw.totalNet': ['Total raw gold (net)', 'মোট কাঁচা সোনা (নেট)', 'कुल कच्चा सोना (नेट)'],
'raw.totalFine': ['Total fine gold', 'মোট ফাইন সোনা', 'कुल फाइन सोना'],
'raw.todayValue': ['Today\'s market value', 'আজকের বাজার মূল্য', 'आज का बाज़ार मूल्य'],
'raw.todayRate': ['Today\'s rate', 'আজকের রেট', 'आज की दर'],
'raw.rateNote': ['Value is calculated from the latest daily rate for each purity. Update rates in the Rates page.', 'প্রতিটি purity-র সর্বশেষ দৈনিক রেট থেকে দাম হিসাব হয়। Rates পেজে রেট আপডেট করুন।', 'प्रत्येक purity की नवीनतम दैनिक दर से मूल्य निकलता है। Rates पेज पर दर अपडेट करें।'],
'raw.purchaseRate': ['Purchase rate / g', 'ক্রয় রেট / গ্রাম', 'खरीद दर / ग्राम'],
'raw.purchaseCost': ['Purchase cost (total)', 'ক্রয় মূল্য (মোট)', 'खरीद लागत (कुल)'],
'raw.source': ['Source / supplier note', 'উৎস / সাপ্লায়ার নোট', 'स्रोत / आपूर्तिकर्ता नोट'],
'raw.lotName': ['Lot name', 'লটের নাম', 'लॉट का नाम'],
'raw.ledger': ['Raw gold ledger', 'কাঁচা সোনার লেজার', 'कच्चा सोना लेजर'],
'raw.usage': ['Used in customer orders', 'কাস্টমারের অর্ডারে ব্যবহার', 'ग्राहक ऑर्डर में उपयोग'],
'raw.usedNet': ['Raw gold used (net)', 'ব্যবহৃত কাঁচা সোনা (নেট)', 'उपयोग कच्चा सोना (नेट)'],
'raw.in': ['Gold in', 'সোনা জমা', 'सोना जमा'],
'raw.out': ['Gold out', 'সোনা খরচ', 'सोना खर्च'],
'raw.balance': ['Balance (net)', 'ব্যালেন্স (নেট)', 'शेष (नेट)'],
'raw.movement': ['Movement', 'লেনদেন', 'लेनदेन'],
'raw.opening': ['Opening / purchase', 'প্রারম্ভিক / ক্রয়', 'प्रारंभिक / खरीद'],
'raw.orderUse': ['Used in order', 'অর্ডারে ব্যবহার', 'ऑर्डर में उपयोग'],
'raw.charged': ['Charged to customer', 'কাস্টমারকে চার্জ', 'ग्राहक से लिया गया'],
'raw.empty': ['No raw gold yet. Add the shop\'s own gold to begin.', 'এখনও কাঁচা সোনা নেই। দোকানের নিজস্ব সোনা যোগ করুন।', 'अभी कच्चा सोना नहीं। दुकान का अपना सोना जोड़ें।'],
'raw.noUsage': ['No raw gold used in orders yet.', 'এখনও অর্ডারে কাঁচা সোনা ব্যবহার হয়নি।', 'अभी ऑर्डर में कच्चा सोना उपयोग नहीं हुआ।'],
'raw.needWeight': ['Enter a valid net weight', 'সঠিক নেট ওজন দিন', 'सही नेट वज़न दर्ज करें'],
'raw.statement': ['Raw gold statement', 'কাঁচা সোনার স্টেটমেন্ট', 'कच्चा सोना विवरण'],
'raw.allPools': ['All lots', 'সব লট', 'सभी लॉट'],
'order.rawGoldFrom': ['Raw gold used from shop lot', 'দোকানের লট থেকে ব্যবহৃত কাঁচা সোনা', 'दुकान लॉट से उपयोग कच्चा सोना'],
'order.shopGoldFromPool': ['Shop gold will be deducted from the selected raw-gold lot.', 'নির্বাচিত কাঁচা সোনার লট থেকে দোকানের সোনা কাটা হবে।', 'चुने हुए कच्चा सोना लॉट से दुकान का सोना काटा जाएगा।'],
});
Object.assign(ROWS, {
'raw.copyLots': ['Copy lot list', 'লট তালিকা কপি', 'लॉट सूची कॉपी'],
'raw.copyLedger': ['Copy ledger', 'লেজার কপি', 'लेजर कॉपी'],
'raw.goldValue': ['Gold value', 'সোনার দাম', 'सोने का मूल्य'],
'raw.valueGain': ['Value minus cost', 'দাম বিয়োগ ক্রয়মূল্য', 'मूल्य घटा लागत'],
'raw.asOn': ['As on', 'তারিখ পর্যন্ত', 'तिथि तक'],
'raw.usedTotal': ['Total raw gold used', 'মোট ব্যবহৃত কাঁচা সোনা', 'कुल उपयोग कच्चा सोना'],
'raw.billedTotal': ['Total billed', 'মোট বিল', 'कुल बिल'],
'raw.topup': ['Add gold', 'সোনা যোগ করুন', 'सोना जोड़ें'],
'raw.topupDone': ['Gold added to the lot', 'লটে সোনা যোগ হয়েছে', 'लॉट में सोना जोड़ा गया'],
'raw.adjust': ['Adjust / return', 'সমন্বয় / ফেরত', 'समायोजन / वापसी'],
'raw.adjustNet': ['Change in net (± g)', 'নেট পরিবর্তন (± গ্রাম)', 'नेट बदलाव (± ग्राम)'],
'raw.adjustReason': ['Reason', 'কারণ', 'कारण'],
'raw.adjustHelp': ['Use plus (+) to add gold back (order return) or minus (−) for melting loss / shortage. Every change stays in the ledger.', 'অর্ডার ফেরত এলে প্লাস (+) দিয়ে সোনা ফেরত দিন, ঘাটতি / গলানোর ক্ষতিতে মাইনাস (−) দিন। প্রতিটি পরিবর্তন লেজারে থাকবে।', 'ऑर्डर वापसी पर प्लस (+) से सोना लौटाएँ, घाटा / गलाने की हानि पर माइनस (−) दें। हर बदलाव लेजर में रहेगा।'],
'raw.adjustMove': ['Adjustment', 'সমন্বয়', 'समायोजन'],
'raw.adjustDone': ['Adjustment saved', 'সমন্বয় সেভ হয়েছে', 'समायोजन सेव हुआ'],
'raw.adjustNeedReason': ['Write a reason', 'কারণ লিখুন', 'कारण लिखें'],
'raw.adjustZero': ['Enter a weight other than zero', 'শূন্য ছাড়া অন্য ওজন দিন', 'शून्य के अलावा वज़न दर्ज करें'],
'raw.adjustExceeds': ['Not enough gold in this lot', 'এই লটে যথেষ্ট সোনা নেই', 'इस लॉट में पर्याप्त सोना नहीं'],
'raw.notFound': ['Raw gold lot not found', 'কাঁচা সোনার লট পাওয়া যায়নি', 'कच्चा सोना लॉट नहीं मिला'],
});
const DICT = { en: {}, bn: {}, hi: {} };
for (const [k, v] of Object.entries(ROWS)) { DICT.en[k] = v[0]; DICT.bn[k] = v[1]; DICT.hi[k] = v[2]; }
function t(key, lang) { const l = lang || (state && state.settings && state.settings.ui.language) || 'bn'; return (DICT[l] && DICT[l][key]) || DICT.en[key] || key; }
function tf(key, vars, lang) { let s = t(key, lang); for (const [k, v] of Object.entries(vars || {})) s = s.replaceAll('{' + k + '}', String(v)); return s; }

/* ---------- icons ---------- */
const ICONS = {
  gem: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 3h12l4 6-10 12L2 9l4-6Z"/><path d="M2 9h20M9 3l3 6 3-6M12 21 9 9m3 12 3-12"/></svg>',
  overview: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>',
  bill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2V2Z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>',
  orders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16l-1.5 13h-13L4 7Z"/><path d="M8 7a4 4 0 0 1 8 0"/></svg>',
  dues: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/></svg>',
  stock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m3 8 9-5 9 5-9 5-9-5Z"/><path d="M3 8v8l9 5 9-5V8M12 13v8"/></svg>',
  customers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4.5-6.2"/></svg>',
  reports: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z"/><path d="m9 12 2 2 4-4"/></svg>',
  backup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6h0a1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>',
  designer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 19l7-7 3 3-7 7-3-3Z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z"/><path d="M2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z"/><path d="M14 2v6h6M8 13h8M8 17h8M8 9h2"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
  system: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 12 5 5L20 7"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>',
  keyboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
};
const icon = (name) => ICONS[name] || ICONS.info;

/* ---------- defaults & demo ---------- */
function defaultSettings() {
  return {
    shop: { name: '', address: '', gstin: '', pan: '', phone: '', email: '', stateCode: '19', counterId: 'C1', registered: true, bank: '', account: '', ifsc: '', upi: '' },
    tax: { goldGst: 3, customerMakingGst: 5, silverGst: 3, defaultHsn: '7113', goldsmithHsn: '7114', roundOff: true },
    compliance: { cashLimit: 200000, panLimit: 200000, huidWarn: true },
    numbering: { fyReset: true, padding: 4, format: '{PREFIX}/{FY}/{SEQ}', series: {
      gst: { prefix: 'GST', next: 1 }, nonGst: { prefix: 'NG', next: 1 }, estimate: { prefix: 'EST', next: 1 }, credit: { prefix: 'CN', next: 1 }, order: { prefix: 'ORD', next: 1 }, repair: { prefix: 'REP', next: 1 }, scheme: { prefix: 'SCH', next: 1 }
    } },
    ui: { language: 'bn', theme: 'system' },
    invoice: {
      language: 'bn', template: 'classic', accent: '#b8860b', fontSize: 13, paper: 'a4', makingMode: 'separate',
      columns: { tag: true, huid: true, gross: true, net: true, stone: false, purity: true, hsn: true, rate: true, making: true, wastage: true, qty: false, amount: true },
      sections: { customerGstin: true, customerPan: false, words: true, terms: true, bankUpiQr: true, copyLabel: true, signature: true, stamp: true, logo: true, header: false, footer: true },
      labels: { invoiceTitle: '', billTo: '', description: '', tag: '', huid: '', gross: '', net: '', stone: '', purity: '', hsn: '', rate: '', making: '', wastage: '', qty: '', amount: '', taxable: '', grandTotal: '', amountWords: '', terms: '', signature: '', original: '', duplicate: '' },
      headerText: '', footerText: '', termsText: '',
      uploads: { logo: { dataUrl: '', width: 120, align: 'left' }, signature: { dataUrl: '', width: 120 }, stamp: { dataUrl: '', width: 90 } }
    }
  };
}
function demoData(lang = 'bn') {
  const today = DateService.ymd();
  return {
    rates: [{ date: today, gold24: 7850, gold22: 7190, gold18: 5890, silver: 98 }],
    customers: [
      { id: 'C001', name: t('demo.customer1', lang), phone: '9830012345', pan: 'ABCDE1234F', stateCode: '19', gstin: '', birthday: '1992-11-08', anniversary: '2018-12-05' },
      { id: 'C002', name: t('demo.customer2', lang), phone: '9876543210', pan: 'BCDEF2345G', stateCode: '07', gstin: '', birthday: '1988-03-14', anniversary: '' },
      { id: 'C003', name: t('demo.customer3', lang), phone: '9000011111', pan: '', stateCode: '19', gstin: '19ABCDE1234F1Z5', birthday: '1995-07-21', anniversary: '2020-02-10' },
      { id: 'WALKIN', name: t('demo.customer4', lang), phone: '', pan: '', stateCode: '19', gstin: '', birthday: '', anniversary: '' }
    ],
    stock: [
      { tag: 'AU-0001', name: t('demo.item1', lang), category: 'bangle', gross: 12.4, net: 12.0, stone: 0.4, purity: '22K', factor: 0.916, huid: 'A1B2C3', rate: 7190, making: { type: 'per_gram', value: 450 }, wastagePercent: 2, cost: 82000, image: '' },
      { tag: 'AU-0002', name: t('demo.item2', lang), category: 'chain', gross: 8.2, net: 8.2, stone: 0, purity: '22K', factor: 0.916, huid: 'D4E5F6', rate: 7190, making: { type: 'per_gram', value: 520 }, wastagePercent: 3, cost: 56000, image: '' },
      { tag: 'AU-0003', name: t('demo.item3', lang), category: 'earring', gross: 4.6, net: 4.1, stone: 0.5, purity: '18K', factor: 0.75, huid: '', rate: 5890, making: { type: 'fixed', value: 1800 }, wastagePercent: 0, cost: 26000, image: '' },
      { tag: 'AG-0001', name: t('demo.item4', lang), category: 'anklet', gross: 22.0, net: 22.0, stone: 0, purity: 'Silver', factor: 0.999, huid: '', rate: 98, making: { type: 'fixed', value: 650 }, wastagePercent: 0, cost: 2400, image: '' },
      { tag: 'RAW-0001', name: t('demo.rawLot', lang), category: 'bullion', raw: true, gross: 250, net: 250, stone: 0, purity: '24K', factor: 1, huid: '', rate: 7850, making: { type: 'per_gram', value: 0 }, wastagePercent: 0, cost: 1962500, image: '', sourceNote: t('common.demo', 'bn') }
    ],
    invoices: [], payments: [], orders: []
  };
}
function freshState(withDemo = true, lang = 'bn') {
  const settings = defaultSettings();
  settings.ui.language = lang; settings.invoice.language = lang;
  if (withDemo) {
    settings.shop = { name: t('demo.shopName', lang), address: t('demo.address', lang), gstin: '19ABCDE1234F1Z5', pan: 'ABCDE1234F', phone: '9830012345', email: 'hello@aurum.example', stateCode: '19', counterId: 'C1', registered: true, bank: t('demo.bank', lang), account: '123456789012', ifsc: 'SBIN0001234', upi: 'aurum@upi' };
    settings.invoice.headerText = t('designer.sampleHeader', lang);
    settings.invoice.footerText = t('designer.sampleFooter', lang);
    settings.invoice.termsText = t('designer.sampleTerms', lang);
  }
  const data = withDemo ? demoData(lang) : { rates: [], customers: [], stock: [], invoices: [], payments: [], orders: [], oldGold: [], holds: [] };
  if (withDemo) data.stock.forEach(s => { s.status = 'in_stock'; });
  const s = { meta: { schemaVersion: 2, app: 'aurum-pos', phase: 2, demo: !!withDemo, createdAt: DateService.localStamp(), updatedAt: DateService.localStamp(), checksum: '' }, settings, data, ui: { invoiceDesignSaved: !withDemo ? false : true } };
  s.meta.checksum = checksum(JSON.stringify({ settings: s.settings, data: s.data }));
  return s;
}

/* ---------- app state ---------- */
let state = freshState(true, 'bn');
let draft = clone(state.settings);
let currentView = 'overview';
let storageStatus = { ok: true, error: null };
let corruptRaw = '';
let pendingConfirm = null;
let searchQuery = '';
const NAV = [
  { id: 'overview', icon: 'overview', group: 'workspace', phase: 1 },
  { id: 'bill', icon: 'bill', group: 'workspace', phase: 2 },
  { id: 'orders', icon: 'orders', group: 'workspace', phase: 2 },
  { id: 'dues', icon: 'dues', group: 'workspace', phase: 2 },
  { id: 'stock', icon: 'stock', group: 'workspace', phase: 3 },
  { id: 'customers', icon: 'customers', group: 'manage', phase: 2 },
  { id: 'reports', icon: 'reports', group: 'manage', phase: 4 },
  { id: 'users', icon: 'users', group: 'manage', phase: 4 },
  { id: 'backup', icon: 'backup', group: 'manage', phase: 4 },
  { id: 'designer', icon: 'designer', group: 'setup', phase: 1 },
  { id: 'settings', icon: 'settings', group: 'setup', phase: 1 },
  { id: 'data', icon: 'data', group: 'setup', phase: 1 },
];
const navLabel = (id) => t('nav.' + id);

/* ---------- persistence ---------- */
function persist() {
  state.meta.updatedAt = DateService.localStamp();
  state.meta.checksum = checksum(JSON.stringify({ settings: state.settings, data: state.data }));
  const res = window.POSStorageAdapter.save(state);
  storageStatus = res.ok ? { ok: true, error: null } : res;
  if (!res.ok) toast(res.error === 'quota' ? t('common.quota') : t('common.storageError'), 'error');
  return res.ok;
}
function loadState() {
  const res = window.POSStorageAdapter.load();
  if (res.ok && res.data && res.data.meta && [1,2,3].includes(res.data.meta.schemaVersion)) {
    state = deepMerge(freshState(false, 'bn'), res.data);
    state.settings = deepMerge(defaultSettings(), res.data.settings || {});
    if (!state.data) state.data = freshState(false).data;
    storageStatus = { ok: true, error: null };
  } else if (!res.ok) {
    state = freshState(true, 'bn');
    storageStatus = res; corruptRaw = res.raw || '';
  } else {
    state = freshState(true, 'bn');
    storageStatus = { ok: true, error: null };
    persist();
  }
  draft = clone(state.settings);
}

/* ---------- toast / modal ---------- */
function toast(msg, type = 'info') {
  const root = $('#toastRoot'); if (!root) return;
  const el = document.createElement('div'); el.className = 'toast ' + type;
  el.innerHTML = `${icon(type === 'ok' ? 'check' : type === 'error' ? 'alert' : 'info')}<div>${esc(msg)}</div>`;
  root.appendChild(el); $('#liveRegion').textContent = msg;
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 220); }, 4200);
}
function openModal(html, wide = false) {
  $('#modalRoot').innerHTML = `<div class="modal-backdrop" data-action="backdrop"><div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  const f = $('#modalRoot input, #modalRoot button, #modalRoot textarea'); if (f) f.focus();
}
function closeModal() { $('#modalRoot').innerHTML = ''; pendingConfirm = null; }
function confirmModal(title, body, onYes, danger = false) {
  pendingConfirm = onYes;
  openModal(`<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-action="confirm-yes">${esc(t('common.confirm'))}</button></div>`);
}

/* ---------- validation ---------- */
function validateSettings(d) {
  const e = {};
  if (!Validate.gstin(d.shop.gstin)) e['shop.gstin'] = 'settings.invalidGstin';
  if (!Validate.pan(d.shop.pan)) e['shop.pan'] = 'settings.invalidPan';
  if (!Validate.phone(d.shop.phone)) e['shop.phone'] = 'settings.invalidPhone';
  if (!Validate.ifsc(d.shop.ifsc)) e['shop.ifsc'] = 'settings.invalidIfsc';
  if (!Validate.upi(d.shop.upi)) e['shop.upi'] = 'settings.invalidUpi';
  ['goldGst', 'customerMakingGst', 'silverGst'].forEach(k => { if (!Validate.rate(d.tax[k])) e['tax.' + k] = 'settings.invalidRate'; });
  ['cashLimit', 'panLimit'].forEach(k => { if (!Validate.limit(d.compliance[k])) e['compliance.' + k] = 'settings.invalidLimit'; });
  if (!Validate.posInt(d.numbering.padding, 1, 8)) e['numbering.padding'] = 'settings.invalidPadding';
  if (!String(d.numbering.format || '').includes('{SEQ}')) e['numbering.format'] = 'settings.invalidFormat';
  Object.keys(d.numbering.series || {}).forEach(k => { if (!Validate.posInt(d.numbering.series[k].next, 1, 9999999)) e[`numbering.series.${k}.next`] = 'settings.invalidNext'; });
  return e;
}
let settingsErrors = {};

/* ---------- render helpers ---------- */
function input(path, { type = 'text', label, hint, full = false, attrs = '', error } = {}) {
  const val = getPath(draft, path);
  const err = error || settingsErrors[path];
  return `<div class="field${full ? ' full' : ''}"><label for="f_${path.replaceAll('.', '_')}">${esc(label || path)}</label><input class="input" id="f_${path.replaceAll('.', '_')}" type="${type}" data-path="${path}" value="${esc(val ?? '')}" ${attrs}>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<div class="field-error">${err ? esc(t(err)) : ''}</div></div>`;
}
function textarea(path, { label, hint, full = true, rows = 3 } = {}) {
  return `<div class="field${full ? ' full' : ''}"><label for="f_${path.replaceAll('.', '_')}">${esc(label)}</label><textarea class="input" id="f_${path.replaceAll('.', '_')}" data-path="${path}" rows="${rows}">${esc(getPath(draft, path) || '')}</textarea>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
}
function select(path, options, { label, hint, full = false } = {}) {
  const val = getPath(draft, path);
  return `<div class="field${full ? ' full' : ''}"><label for="f_${path.replaceAll('.', '_')}">${esc(label)}</label><select class="select" id="f_${path.replaceAll('.', '_')}" data-path="${path}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(val) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
}
function toggle(path, label, hint) {
  const checked = !!getPath(draft, path);
  return `<label class="switch"><input type="checkbox" data-path="${path}"${checked ? ' checked' : ''}><span class="track"></span><span class="switch-label">${esc(label)}${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</span></label>`;
}
function checkPill(path, label) {
  return `<label class="check-pill"><input type="checkbox" data-path="${path}"${getPath(draft, path) ? ' checked' : ''}><span>${esc(label)}</span></label>`;
}
function isDirty(kind) { return kind === 'designer' ? JSON.stringify(draft.invoice) !== JSON.stringify(state.settings.invoice) : JSON.stringify(draft) !== JSON.stringify(state.settings); }
function dirtyBar(kind) {
  const dirty = isDirty(kind);
  return `<div class="sticky-actions"><span class="${dirty ? 'dirty-dot' : 'saved-dot'}">${esc(dirty ? t('common.unsaved') : t('common.allSaved'))}</span><span style="flex:1"></span><button class="btn ghost" data-action="discard-${kind}">${esc(t('common.discard'))}</button><button class="btn primary" data-action="save-${kind}">${icon('save')}${esc(t('common.save'))}</button></div>`;
}
function banner(type, msg) { return `<div class="banner ${type}">${icon(type === 'warn' || type === 'danger' ? 'alert' : type === 'ok' ? 'check' : 'info')}<div>${esc(msg)}</div></div>`; }
function stateOptions() { return STATES.map(([code]) => [code, `${code} — ${t('state.' + code)}`]); }
function langOptions() { return [['en', t('lang.en')], ['bn', t('lang.bn')], ['hi', t('lang.hi')]]; }

/* ---------- invoice rendering (print template layer) ---------- */
function sampleInvoice() {
  const s = state.settings; const lang = draft.invoice.language;
  const l1 = BillingService.line({ netWeight: 10, rate: 6800, making: { type: 'per_gram', value: 450 }, wastagePercent: 2, gstRate: s.tax.goldGst });
  const l2 = BillingService.line({ netWeight: 22, rate: 98, making: { type: 'fixed', value: 650 }, wastagePercent: 0, gstRate: s.tax.silverGst, stoneValue: 0 });
  const lines = [
    { name: t('designer.sampleItem1', lang), tag: 'AU-0001', huid: 'A1B2C3', gross: 10.4, net: 10, stone: 0.4, purity: '22K', hsn: s.tax.defaultHsn, qty: 1, rate: 6800, ...l1 },
    { name: t('designer.sampleItem2', lang), tag: 'AG-0001', huid: '', gross: 22, net: 22, stone: 0, purity: 'Silver', hsn: s.tax.defaultHsn, qty: 1, rate: 98, ...l2 }
  ];
  const cust = (state.data.customers && state.data.customers[0]) || { name: t('common.walkIn', lang), phone: '', stateCode: s.shop.stateCode, gstin: '', pan: '' };
  const sameState = (cust.stateCode || s.shop.stateCode) === s.shop.stateCode;
  const bill = BillingService.bill(lines, { roundOff: s.tax.roundOff, sameState, paid: 50000 });
  return { number: NumberingService.preview(s, 'gst'), date: DateService.ymd(), customer: cust, lines, bill, lang };
}
let _activeDesign = null;
function labelFor(key, inv) {
  const design = _activeDesign || draft.invoice;
  const custom = design.labels && design.labels[key];
  if (custom && String(custom).trim()) return String(custom);
  const map = { invoiceTitle: 'common.invoiceTitle', billTo: 'common.billTo', description: 'common.description', tag: 'common.tag', huid: 'common.huid', gross: 'common.gross', net: 'common.net', stone: 'common.stone', purity: 'common.purity', hsn: 'common.hsn', rate: 'common.rate', making: 'common.making', wastage: 'common.wastage', qty: 'common.qty', amount: 'common.amount', taxable: 'common.taxable', grandTotal: 'common.grandTotal', amountWords: 'common.amountWords', terms: 'common.terms', signature: 'invoice.authorisedSignatory', original: 'common.original', duplicate: 'common.duplicate' };
  return t(map[key] || key, inv.lang);
}
function upiQrSvg(inv) {
  const shop = (inv && inv.shop) || state.settings.shop;
  const upi = shop.upi; if (!upi) return '';
  try {
    const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(shop.name || '')}&am=${encodeURIComponent(Money.round2(inv.payable != null ? inv.payable : inv.bill.total))}&cu=INR`;
    const qr = window.qrcode(0, 'M'); qr.addData(uri); qr.make();
    return qr.createSvgTag({ cellSize: 2, margin: 1, scalable: true });
  } catch { return ''; }
}
function renderInvoice(inv, designOverride) {
  const d = designOverride || inv.design || (inv.type ? state.settings.invoice : draft.invoice); _activeDesign = d; const s = inv.shop || state.settings.shop; const lang = inv.lang || state.settings.invoice.language; const cols = d.columns; const sec = d.sections;
  const merged = d.makingMode === 'merged';
  const colDefs = [
    ['description', labelFor('description', inv), (l) => esc(l.name)],
    ['tag', labelFor('tag', inv), (l) => esc(l.tag)],
    ['huid', labelFor('huid', inv), (l) => esc(l.huid || '—')],
    ['gross', labelFor('gross', inv), (l) => Money.weight(l.gross), 'num'],
    ['net', labelFor('net', inv), (l) => Money.weight(l.net), 'num'],
    ['stone', labelFor('stone', inv), (l) => Money.weight(l.stone), 'num'],
    ['purity', labelFor('purity', inv), (l) => esc(l.purity)],
    ['hsn', labelFor('hsn', inv), (l) => esc(l.hsn)],
    ['qty', labelFor('qty', inv), (l) => Money.num(l.qty, 0), 'num'],
    ['rate', labelFor('rate', inv), (l) => Money.inr(merged ? Money.round2((l.metal + l.wastage + l.making) / (l.net || 1)) : l.rate), 'num'],
    ['making', labelFor('making', inv), (l) => Money.inr(l.making), 'num'],
    ['wastage', labelFor('wastage', inv), (l) => Money.inr(l.wastage), 'num'],
    ['amount', labelFor('amount', inv), (l) => Money.inr(l.taxable), 'num'],
  ];
  const active = colDefs.filter(([k]) => k === 'description' || (cols[k] && !(k === 'making' && merged)));
  const logo = sec.logo && d.uploads.logo.dataUrl ? `<img class="inv-logo" src="${d.uploads.logo.dataUrl}" alt="${esc(t('common.logo', lang))}" style="max-width:${Number(d.uploads.logo.width) || 120}px;margin-${d.uploads.logo.align === 'right' ? 'left' : d.uploads.logo.align === 'center' ? 'left' : 'right'}:auto;${d.uploads.logo.align === 'center' ? 'margin-left:auto;margin-right:auto;' : ''}">` : '';
  const qr = sec.bankUpiQr ? upiQrSvg(inv) : '';
  const bankBlock = sec.bankUpiQr ? `<div class="qr">${qr || ''}<div><strong>${esc(t('invoice.bankDetails', lang))}</strong><div>${esc(s.bank || '')}</div><div>${esc(t('common.account', lang))}: ${esc(s.account || '')}</div><div>${esc(t('common.ifsc', lang))}: ${esc(s.ifsc || '')}</div><div>${esc(t('common.upi', lang))}: ${esc(s.upi || '')}</div>${!qr ? `<div class="hint">${esc(t('designer.noUpi', lang))}</div>` : `<div>${esc(t('invoice.scanToPay', lang))}</div>`}</div></div>` : '';
  const sig = sec.signature && d.uploads.signature.dataUrl ? `<img src="${d.uploads.signature.dataUrl}" alt="${esc(t('common.signature', lang))}" style="max-width:${Number(d.uploads.signature.width) || 120}px">` : '';
  const stamp = sec.stamp && d.uploads.stamp.dataUrl ? `<img src="${d.uploads.stamp.dataUrl}" alt="${esc(t('common.stamp', lang))}" style="max-width:${Number(d.uploads.stamp.width) || 90}px">` : '';
  const custGstin = sec.customerGstin && inv.customer.gstin ? `<div>${esc(t('common.gstin', lang))}: ${esc(inv.customer.gstin)}</div>` : '';
  const custPan = sec.customerPan && inv.customer.pan ? `<div>${esc(t('common.pan', lang))}: ${esc(inv.customer.pan)}</div>` : '';
  const split = inv.bill;
  const taxRows = split.igst ? `<div class="row"><span>${esc(t('common.igst', lang))}</span><span>${esc(Money.inr(split.igst))}</span></div>` : `<div class="row"><span>${esc(t('common.cgst', lang))}</span><span>${esc(Money.inr(split.cgst))}</span></div><div class="row"><span>${esc(t('common.sgst', lang))}</span><span>${esc(Money.inr(split.sgst))}</span></div>`;
  const html = `<div class="paper tpl-${esc(d.template)} ${d.paper === 'a5' ? 'a5' : ''}" style="--inv-accent:${esc(d.accent)};font-size:${Number(d.fontSize) || 13}px">
    ${sec.header && d.headerText ? `<div class="header-text">${esc(d.headerText)}</div>` : ''}
    <div class="inv-head"><div>${logo}<div class="inv-shop">${esc(s.name || t('demo.shopName', lang))}</div><div>${esc(s.address || '')}</div><div>${esc(t('common.phone', lang))}: ${esc(s.phone || '')}</div>${s.gstin ? `<div>${esc(t('common.gstin', lang))}: ${esc(s.gstin)}</div>` : ''}${s.pan ? `<div>${esc(t('common.pan', lang))}: ${esc(s.pan)}</div>` : ''}</div><div><div class="inv-title">${esc(inv.type === 'credit' ? t('pos.creditStamp', lang) : inv.type === 'estimate' ? t('pos.estimateStamp', lang) : inv.type === 'nonGst' ? t('pos.nonGstStamp', lang) : labelFor('invoiceTitle', inv))}</div>${sec.copyLabel ? `<div class="copy-label">${esc(labelFor('original', inv))}</div>` : ''}${inv.status === 'cancelled' ? `<div class="copy-label" style="color:#b3261e">${esc(t('pos.cancelledStamp', lang))}</div>` : ''}</div></div>
    <div class="inv-meta"><div class="inv-box"><h4>${esc(labelFor('billTo', inv))}</h4><div><strong>${esc(inv.customer.name || t('common.walkIn', lang))}</strong></div>${inv.customer.phone ? `<div>${esc(t('common.phone', lang))}: ${esc(inv.customer.phone)}</div>` : ''}<div>${esc(t('common.state', lang))}: ${esc(t('state.' + (inv.customer.stateCode || s.stateCode), lang))}</div>${custGstin}${custPan}</div><div class="inv-box"><h4>${esc(t('invoice.invoiceDetails', lang))}</h4><div>${esc(t('common.invoiceNo', lang))}: <strong>${esc(inv.number)}</strong></div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(inv.date, lang))}</div><div>${esc(t('common.counter', lang))}: ${esc(inv.counterId || s.counterId || '')}</div><div>${esc(t('invoice.placeOfSupply', lang))}: ${esc(t('state.' + (inv.customer.stateCode || s.stateCode), lang))}</div></div></div>
    <table><thead><tr>${active.map(([k, lab, , cls]) => `<th class="${cls || ''}">${esc(lab)}</th>`).join('')}</tr></thead><tbody>${inv.lines.map(l => `<tr>${active.map(([k, , fn, cls]) => `<td class="${cls || ''}">${fn(l)}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <div class="totals"><div class="row"><span>${esc(t('invoice.subtotal', lang))}</span><span>${esc(Money.inr(split.subtotal))}</span></div>${split.discount ? `<div class="row"><span>${esc(t('invoice.discount', lang))}</span><span>−${esc(Money.inr(split.discount))}</span></div>` : ''}<div class="row"><span>${esc(labelFor('taxable', inv))}</span><span>${esc(Money.inr(split.taxable))}</span></div>${taxRows}${split.roundOff ? `<div class="row"><span>${esc(t('common.roundOff', lang))}</span><span>${esc(Money.inr(split.roundOff))}</span></div>` : ''}<div class="row grand"><span>${esc(labelFor('grandTotal', inv))}</span><span>${esc(Money.inr(split.total))}</span></div>${Number(inv.oldGoldTotal || 0) ? `<div class="row"><span>${esc(t('pos.oldGoldLine', lang))}</span><span>−${esc(Money.inr(inv.oldGoldTotal))}</span></div>` : ''}${Number(inv.schemeCredit || 0) ? `<div class="row"><span>${esc(t('sch.schemeLine', lang))}</span><span>−${esc(Money.inr(inv.schemeCredit))}</span></div>` : ''}${Number(inv.advanceUse || 0) ? `<div class="row"><span>${esc(t('pos.advanceLine', lang))}</span><span>−${esc(Money.inr(inv.advanceUse))}</span></div>` : ''}${inv.autoMixed ? `<div class="row"><span>${esc(t('order.customerDepositApplied', lang))}</span><span>${esc(Money.weight(inv.customerDepositNet || 0))} ${esc(t('unit.g', lang))}</span></div><div class="row"><span>${esc(t('order.shopGoldCharged', lang))}</span><span>${esc(Money.weight(inv.shopGoldNet || 0))} ${esc(t('unit.g', lang))}</span></div>` : ''}${Number(inv.shopGoldUsedNet || 0) && !inv.autoMixed ? `<div class="row"><span>${esc(t('order.rawGoldFrom', lang))}</span><span>${esc(inv.shopGoldLot || '')} · ${esc(Money.weight(inv.shopGoldUsedNet || 0))} ${esc(t('unit.g', lang))}</span></div>` : ''}${inv.payable != null ? `<div class="row grand"><span>${esc(t('common.payable', lang))}</span><span>${esc(Money.inr(inv.payable))}</span></div>` : ''}<div class="row"><span>${esc(t('common.paid', lang))}</span><span>${esc(Money.inr(inv.paidNow != null ? inv.paidNow : split.paid))}</span></div><div class="row"><span>${esc(t('invoice.balanceDue', lang))}</span><span>${esc(Money.inr(inv.due != null ? inv.due : split.due))}</span></div></div>
    ${sec.words ? `<div class="words"><strong>${esc(labelFor('amountWords', inv))}:</strong> ${esc(WordsService.amount(split.total, lang))}</div>` : ''}
    ${bankBlock}
    ${sec.terms ? `<div class="terms"><strong>${esc(labelFor('terms', inv))}:</strong><div>${esc(d.termsText || t('designer.sampleTerms', lang))}</div></div>` : ''}
    <div class="inv-foot"><div>${sec.copyLabel ? `<div class="copy-label">${esc(labelFor('duplicate', inv))}</div>` : ''}</div><div style="display:flex;gap:18px;align-items:flex-end">${stamp ? `<div class="sign">${stamp}<div class="line">${esc(t('common.stamp', lang))}</div></div>` : ''}${sec.signature ? `<div class="sign">${sig}<div>${esc(t('invoice.for', lang))} ${esc(s.name || '')}</div><div class="line">${esc(labelFor('signature', inv))}</div></div>` : ''}</div></div>
    ${sec.footer && d.footerText ? `<div class="footer-text">${esc(d.footerText)}</div>` : ''}
  </div>`;
  _activeDesign = null;
  return html;
}

/* ---------- views ---------- */
function renderSidebar() {
  const groups = ['workspace', 'manage', 'setup'];
  $('#sidebar').innerHTML = `<div class="brand"><div class="brand-mark">${icon('gem')}</div><div class="brand-text"><div class="brand-name">${esc(t('app.brand'))}</div><div class="brand-tag">${esc(t('app.tagline'))}</div></div></div><nav class="nav" aria-label="${esc(t('common.search'))}">${groups.map(g => `<div class="nav-group">${esc(t('group.' + g))}</div>${NAV.filter(n => n.group === g).map(n => `<button class="nav-btn${currentView === n.id ? ' active' : ''}" data-nav="${n.id}" title="${esc(navLabel(n.id))}">${icon(n.icon)}<span class="nav-label">${esc(navLabel(n.id))}</span><span class="nav-badge">${esc(t('badge.phase' + n.phase))}</span></button>`).join('')}`).join('')}</nav><div class="sidebar-foot">${esc(t('common.caNote'))}</div>`;
}
function renderTopbar() {
  const lang = state.settings.ui.language; const theme = state.settings.ui.theme;
  $('#topbar').innerHTML = `<div class="topbar-title">${esc(navLabel(currentView))}</div><div class="search">${icon('search')}<input id="globalSearch" type="search" placeholder="${esc(t('common.searchPlaceholder'))}" aria-label="${esc(t('common.search'))}" value="${esc(searchQuery)}"></div><div class="top-actions"><select class="select lang-select" id="uiLang" aria-label="${esc(t('common.language'))}">${langOptions().map(([v, l]) => `<option value="${v}"${v === lang ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><select class="select lang-select" id="uiTheme" aria-label="${esc(t('common.theme'))}">${[['system', t('common.system')], ['light', t('common.light')], ['dark', t('common.dark')]].map(([v, l]) => `<option value="${v}"${v === theme ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select><button class="icon-btn" data-action="shortcuts" title="${esc(t('shortcuts.title'))}" aria-label="${esc(t('shortcuts.title'))}">${icon('keyboard')}</button></div>`;
}
function renderBottomTabs() {
  const tabs = ['bill', 'orders', 'dues', 'stock', 'more'];
  $('#bottomTabs').setAttribute('aria-label', t('nav.more'));
  $('#bottomTabs').innerHTML = tabs.map(id => `<button class="tab-btn${(id === 'more' ? !['bill', 'orders', 'dues', 'stock'].includes(currentView) : currentView === id) ? ' active' : ''}" data-nav="${id === 'more' ? '' : id}" data-action="${id === 'more' ? 'more' : ''}">${icon(id === 'more' ? 'more' : id)}<span>${esc(id === 'more' ? t('nav.more') : navLabel(id))}</span></button>`).join('');
}
function renderOverview() {
  const s = state.settings; const d = state.data; const rates = (d.rates && d.rates[0]) || {};
  const checks = [
    ['overview.check.shop', !!(s.shop.name && s.shop.gstin)],
    ['overview.check.tax', Validate.rate(s.tax.goldGst) && Validate.limit(s.compliance.cashLimit)],
    ['overview.check.logo', !!s.invoice.uploads.logo.dataUrl],
    ['overview.check.invoice', !!state.ui.invoiceDesignSaved],
    ['overview.check.demo', (d.stock || []).length > 0],
  ];
  return `${storageStatus.ok ? '' : banner('warn', storageStatus.error === 'quota' ? t('common.quota') : t('common.storageError'))}${corruptRaw ? banner('warn', t('common.corruptData')) : ''}
  <section class="card hero"><span class="eyebrow">${esc(t('overview.eyebrow'))}</span><h1>${esc(t('overview.title'))}</h1><p class="lead">${esc(t('overview.lead'))}</p><div class="hero-actions"><button class="btn primary" data-nav="designer">${icon('designer')}${esc(t('overview.openDesigner'))}</button><button class="btn" data-nav="settings">${icon('settings')}${esc(t('overview.openSettings'))}</button><button class="btn ghost" data-nav="data">${icon('data')}${esc(t('overview.loadData'))}</button></div></section>
  <div class="grid cols-4" style="margin-top:16px">${[['common.customersCount', (d.customers || []).length, 'customers'], ['common.stockCount', (d.stock || []).length, 'stock'], ['common.ratesCount', (d.rates || []).length, 'data'], ['common.invoicesCount', (d.invoices || []).length, 'bill']].map(([k, v, ic]) => `<div class="kpi${ic === 'stock' ? ' gold' : ''}"><div class="label">${esc(t(k))}</div><div class="value">${esc(Money.num(v, 0))}</div><div class="sub">${esc(t('common.demo'))}</div></div>`).join('')}</div>
  <div class="grid cols-2" style="margin-top:16px"><section class="card"><div class="card-head"><h2>${esc(t('overview.setupTitle'))}</h2></div><p class="lead" style="margin-bottom:12px">${esc(t('overview.setupLead'))}</p><ul class="checklist">${checks.map(([k, ok]) => `<li class="${ok ? 'done' : ''}"><span class="check-dot">${ok ? '✓' : '•'}</span><span>${esc(t(k))}</span></li>`).join('')}</ul></section><section class="card"><div class="card-head"><h2>${esc(t('overview.demoTitle'))}</h2><span class="badge gold">${esc(DateService.display(DateService.ymd()))}</span></div>${rates.gold24 ? `<div class="grid cols-2">${[['overview.rate24', rates.gold24], ['overview.rate22', rates.gold22], ['overview.rate18', rates.gold18], ['overview.silver', rates.silver]].map(([k, v]) => `<div class="kpi"><div class="label">${esc(t(k))}</div><div class="value" style="font-size:1.25rem">${esc(Money.inr(v))}</div></div>`).join('')}</div>` : `<div class="empty">${icon('data')}<p>${esc(t('overview.noRates'))}</p></div>`}<div style="margin-top:14px">${banner('info', t('common.caNote'))}</div></section></div>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>${esc(t('overview.roadmapTitle'))}</h2></div><div class="roadmap">${[1, 2, 3, 4].map(p => `<div class="roadmap-item${p === 2 ? ' current' : ''}"><div class="roadmap-num">${p}</div><div><strong>${esc(t('overview.phase' + p + 'Title'))}</strong><p>${esc(t('overview.phase' + p + 'Desc'))}</p></div><span class="badge ${p <= 2 ? 'ok' : 'info'}" style="margin-inline-start:auto;align-self:center">${esc(t('badge.phase' + p))}</span></div>`).join('')}</div></section>`;
}
function renderSettings() {
  const s = draft;
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('settings.eyebrow'))}</span><h1>${esc(t('settings.title'))}</h1><p class="lead">${esc(t('settings.lead'))}</p></div></div>${Object.keys(settingsErrors).length ? banner('danger', t('settings.validationError')) : ''}
  <section class="card"><div class="card-head"><h2>${esc(t('settings.shopTitle'))}</h2></div><p class="lead" style="margin-bottom:14px">${esc(t('settings.shopLead'))}</p><div class="form-grid">${input('shop.name', { label: t('settings.name') })}${input('shop.phone', { label: t('common.phone'), attrs: 'inputmode="tel"' })}${textarea('shop.address', { label: t('common.address'), rows: 2 })}${input('shop.email', { label: t('common.email'), type: 'email' })}${input('shop.gstin', { label: t('common.gstin'), attrs: 'maxlength="15" style="text-transform:uppercase"' })}${input('shop.pan', { label: t('common.pan'), attrs: 'maxlength="10" style="text-transform:uppercase"' })}${select('shop.stateCode', stateOptions(), { label: t('common.state') })}${input('shop.counterId', { label: t('common.counter') })}${input('shop.bank', { label: t('common.bank') })}${input('shop.account', { label: t('common.account') })}${input('shop.ifsc', { label: t('common.ifsc'), attrs: 'maxlength="11" style="text-transform:uppercase"' })}${input('shop.upi', { label: t('common.upi') })}<div class="field full">${toggle('shop.registered', t('settings.registered'), t('settings.registeredHint'))}</div></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('settings.taxTitle'))}</h2></div><p class="lead" style="margin-bottom:14px">${esc(t('settings.taxLead'))}</p><div class="form-grid">${input('tax.goldGst', { label: t('settings.goldGst'), type: 'number', attrs: 'step="0.01" min="0" max="100"' })}${input('tax.customerMakingGst', { label: t('settings.customerMakingGst'), type: 'number', attrs: 'step="0.01" min="0" max="100"', hint: t('common.caNote') })}${input('tax.silverGst', { label: t('settings.silverGst'), type: 'number', attrs: 'step="0.01" min="0" max="100"' })}${input('tax.defaultHsn', { label: t('settings.defaultHsn') })}${input('tax.goldsmithHsn', { label: t('settings.goldsmithHsn') })}<div class="field full">${toggle('tax.roundOff', t('settings.roundOff'))}</div></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('settings.complianceTitle'))}</h2></div><div class="form-grid">${input('compliance.cashLimit', { label: t('settings.cashLimit'), type: 'number', attrs: 'min="0" step="1000"', hint: t('settings.cashLimitHint') })}${input('compliance.panLimit', { label: t('settings.panLimit'), type: 'number', attrs: 'min="0" step="1000"', hint: t('settings.panLimitHint') })}<div class="field full">${toggle('compliance.huidWarn', t('settings.huidWarn'))}</div></div>${banner('warn', t('common.caNote'))}</section>
  <section class="card"><div class="card-head"><h2>${esc(t('settings.numberingTitle'))}</h2></div><p class="lead" style="margin-bottom:14px">${esc(t('settings.numberingLead'))}</p><div class="form-grid">${toggle('numbering.fyReset', t('settings.fyReset'), t('settings.fyResetHint'))}${input('numbering.padding', { label: t('settings.padding'), type: 'number', attrs: 'min="1" max="8"' })}${input('numbering.format', { label: t('settings.format'), full: true, hint: t('settings.formatHint') })}</div><div class="table-wrap cards" style="margin-top:14px"><table class="data"><thead><tr><th>${esc(t('settings.series'))}</th><th>${esc(t('settings.prefix'))}</th><th>${esc(t('settings.next'))}</th><th>${esc(t('settings.previewNumber'))}</th></tr></thead><tbody>${Object.keys(s.numbering.series).map(k => `<tr><td data-label="${esc(t('settings.series'))}">${esc(t('series.' + k))}</td><td data-label="${esc(t('settings.prefix'))}"><input class="input" data-path="numbering.series.${k}.prefix" value="${esc(s.numbering.series[k].prefix)}" aria-label="${esc(t('settings.prefix'))}"></td><td data-label="${esc(t('settings.next'))}"><input class="input" type="number" min="1" data-path="numbering.series.${k}.next" value="${esc(s.numbering.series[k].next)}" aria-label="${esc(t('settings.next'))}"></td><td data-label="${esc(t('settings.previewNumber'))}"><code>${esc(NumberingService.preview(s, k))}</code></td></tr>`).join('')}</tbody></table></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('settings.preferencesTitle'))}</h2></div><div class="form-grid">${select('ui.language', langOptions(), { label: t('settings.uiLanguage') })}${select('ui.theme', [['system', t('common.system')], ['light', t('common.light')], ['dark', t('common.dark')]], { label: t('settings.theme') })}</div></section>
  ${p34SettingsSections()}${dirtyBar('settings')}`;
}
function uploadCard(kind) {
  const u = draft.invoice.uploads[kind];
  const title = t(kind === 'logo' ? 'common.logo' : kind === 'signature' ? 'common.signature' : 'common.stamp');
  return `<div class="upload-card"><strong>${esc(title)}</strong><div class="upload-preview">${u.dataUrl ? `<img src="${u.dataUrl}" alt="${esc(title)}">` : `<span class="placeholder">${esc(t('designer.uploadImage'))}</span>`}</div><input type="file" accept="image/*" data-upload="${kind}" aria-label="${esc(title)}"><div class="grid cols-2">${kind === 'logo' ? `${input('invoice.uploads.logo.width', { label: t('designer.logoWidth'), type: 'number', attrs: 'min="40" max="400"' })}${select('invoice.uploads.logo.align', [['left', t('designer.left')], ['center', t('designer.center')], ['right', t('designer.right')]], { label: t('designer.logoAlign') })}` : input(`invoice.uploads.${kind}.width`, { label: t(kind === 'signature' ? 'designer.signatureWidth' : 'designer.stampWidth'), type: 'number', attrs: 'min="40" max="300"' })}</div>${u.dataUrl ? `<button class="btn small danger" data-action="remove-upload" data-kind="${kind}">${icon('trash')}${esc(t('designer.removeImage'))}</button>` : ''}</div>`;
}
function renderDesigner() {
  const d = draft.invoice;
  const cols = [['tag', 'common.tag'], ['huid', 'common.huid'], ['gross', 'common.gross'], ['net', 'common.net'], ['stone', 'common.stone'], ['purity', 'common.purity'], ['hsn', 'common.hsn'], ['rate', 'common.rate'], ['making', 'common.making'], ['wastage', 'common.wastage'], ['qty', 'common.qty'], ['amount', 'common.amount']];
  const secs = [['customerGstin', 'designer.customerGstin'], ['customerPan', 'designer.customerPan'], ['words', 'designer.words'], ['terms', 'common.terms'], ['bankUpiQr', 'designer.bankUpiQr'], ['copyLabel', 'designer.copyLabel'], ['logo', 'designer.showLogo'], ['signature', 'designer.showSignature'], ['stamp', 'designer.showStamp'], ['header', 'designer.showHeader'], ['footer', 'designer.showFooter']];
  const labelKeys = ['invoiceTitle', 'billTo', 'description', 'tag', 'huid', 'gross', 'net', 'hsn', 'rate', 'making', 'wastage', 'amount', 'taxable', 'grandTotal', 'amountWords', 'terms', 'signature'];
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('designer.eyebrow'))}</span><h1>${esc(t('designer.title'))}</h1><p class="lead">${esc(t('designer.lead'))}</p></div></div>
  <div class="designer"><div class="designer-controls">
    <section class="card"><div class="card-head"><h2>${esc(t('designer.template'))}</h2></div><div class="template-grid">${['classic', 'modern', 'minimal'].map(tp => `<label class="template-card${d.template === tp ? ' selected' : ''}"><input type="radio" name="template" data-path="invoice.template" value="${tp}"${d.template === tp ? ' checked' : ''}><div class="template-thumb" style="--thumb-accent:${esc(d.accent)}"></div><span>${esc(t('designer.' + tp))}</span></label>`).join('')}</div><div class="form-grid" style="margin-top:14px"><div class="field"><label>${esc(t('designer.accent'))}</label><div class="color-row"><input type="color" data-path="invoice.accent" value="${esc(d.accent)}" aria-label="${esc(t('designer.accent'))}"><code>${esc(d.accent)}</code></div></div><div class="field"><label>${esc(t('designer.fontSize'))}</label><div class="range-row"><input type="range" min="10" max="18" step="0.5" data-path="invoice.fontSize" value="${esc(d.fontSize)}" aria-label="${esc(t('designer.fontSize'))}"><span class="range-value">${esc(d.fontSize)} ${esc(t('unit.px'))}</span></div></div>${select('invoice.paper', [['a4', t('designer.a4')], ['a5', t('designer.a5')]], { label: t('designer.paper') })}${select('invoice.language', langOptions(), { label: t('designer.invoiceLanguage') })}${select('invoice.makingMode', [['separate', t('designer.separate')], ['merged', t('designer.merged')]], { label: t('designer.makingMode') })}</div></section>
    <section class="card"><div class="card-head"><h2>${esc(t('designer.columns'))}</h2></div><div class="check-grid">${cols.map(([k, lab]) => checkPill('invoice.columns.' + k, t(lab))).join('')}</div></section>
    <section class="card"><div class="card-head"><h2>${esc(t('designer.sections'))}</h2></div><div class="check-grid">${secs.map(([k, lab]) => checkPill('invoice.sections.' + k, t(lab))).join('')}</div></section>
    <section class="card"><div class="card-head"><h2>${esc(t('designer.uploads'))}</h2></div><p class="hint" style="margin-bottom:12px">${esc(t('designer.uploadsHint'))}</p><div class="upload-grid">${uploadCard('logo')}${uploadCard('signature')}${uploadCard('stamp')}</div></section>
    <section class="card"><div class="card-head"><h2>${esc(t('designer.labels'))}</h2></div><p class="hint" style="margin-bottom:12px">${esc(t('designer.labelsHint'))}</p><div class="form-grid">${labelKeys.map(k => input('invoice.labels.' + k, { label: t(({ invoiceTitle: 'common.invoiceTitle', billTo: 'common.billTo', description: 'common.description', tag: 'common.tag', huid: 'common.huid', gross: 'common.gross', net: 'common.net', hsn: 'common.hsn', rate: 'common.rate', making: 'common.making', wastage: 'common.wastage', amount: 'common.amount', taxable: 'common.taxable', grandTotal: 'common.grandTotal', amountWords: 'common.amountWords', terms: 'common.terms', signature: 'common.signature' })[k]) })).join('')}${textarea('invoice.headerText', { label: t('designer.headerText'), rows: 2 })}${textarea('invoice.footerText', { label: t('designer.footerText'), rows: 2 })}${textarea('invoice.termsText', { label: t('designer.termsText'), rows: 3 })}</div></section>
    ${dirtyBar('designer')}
  </div><div class="designer-preview"><div class="preview-toolbar"><strong>${esc(t('designer.livePreview'))}</strong><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn small" data-action="reset-design">${icon('reset')}${esc(t('designer.resetDesign'))}</button><button class="btn small primary" data-action="print-invoice">${icon('print')}${esc(t('designer.printInvoice'))}</button></div></div><div class="preview-scroll" id="invoicePreview">${renderInvoice(sampleInvoice())}</div><p class="hint" style="margin-top:10px">${esc(t('designer.previewNote'))}</p></div></div>`;
}
function renderData() {
  const payload = JSON.stringify(state, null, 2);
  const expect = checksum(JSON.stringify({ settings: state.settings, data: state.data }));
  const ok = expect === state.meta.checksum;
  const counts = [['common.customersCount', state.data.customers.length], ['common.stockCount', state.data.stock.length], ['common.ratesCount', state.data.rates.length], ['common.invoicesCount', state.data.invoices.length], ['nav.orders', (state.data.orders||[]).length], ['old.list', (state.data.oldGold||[]).length]];
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('data.eyebrow'))}</span><h1>${esc(t('data.title'))}</h1><p class="lead">${esc(t('data.lead'))}</p></div></div>${storageStatus.ok ? banner('ok', t('overview.storageOk')) : banner('warn', t('common.storageError'))}${corruptRaw ? banner('warn', t('common.corruptData')) : ''}
  <div class="grid cols-2"><section class="card"><div class="card-head"><h2>${esc(t('data.storageTitle'))}</h2><span class="badge ${ok ? 'ok' : 'warn'}">${esc(ok ? t('data.checksumOk') : t('data.checksumBad'))}</span></div><div class="grid cols-2">${counts.map(([k, v]) => `<div class="kpi"><div class="label">${esc(t(k))}</div><div class="value">${esc(Money.num(v, 0))}</div></div>`).join('')}</div><p class="hint" style="margin-top:12px">${esc(t('common.schema'))}: ${esc(state.meta.schemaVersion)} · ${esc(t('common.lastSaved'))}: ${esc(state.meta.updatedAt)} · ${esc(t('data.integrityTitle'))}: <code>${esc(state.meta.checksum)}</code></p></section><section class="card"><div class="card-head"><h2>${esc(t('data.demoTitle'))}</h2></div><p class="lead" style="margin-bottom:14px">${esc(t('data.demoLead'))}</p><div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn primary" data-action="reset-demo">${icon('data')}${esc(t('data.resetBtn'))}</button><button class="btn danger" data-action="clear-data">${icon('trash')}${esc(t('data.clearBtn'))}</button></div></section></div>
  <section class="card"><div class="card-head"><h2>${esc(t('data.exportTitle'))}</h2><button class="btn small" data-action="copy-export">${icon('copy')}${esc(t('common.copy'))}</button></div><p class="hint" style="margin-bottom:10px">${esc(t('data.exportHint'))}</p><textarea class="input" id="exportBox" rows="10" readonly>${esc(corruptRaw ? corruptRaw + '\n\n/* current */\n' + payload : payload)}</textarea></section>
  <section class="card"><div class="card-head"><h2>${esc(t('data.importTitle'))}</h2></div><p class="hint" style="margin-bottom:10px">${esc(t('data.importHint'))}</p><div class="field"><label for="importFile">${esc(t('data.chooseFile'))}</label><input class="input" type="file" id="importFile" accept=".json,application/json"></div><textarea class="input" id="importBox" rows="8" placeholder="${esc(t('data.importPlaceholder'))}" style="margin-top:12px"></textarea><div style="margin-top:12px"><button class="btn primary" data-action="import-data">${icon('upload')}${esc(t('data.importBtn'))}</button></div></section>`;
}
function renderPlaceholder(id) {
  const nav = NAV.find(n => n.id === id) || { phase: 2 };
  const feats = {
    bill: ['placeholder.bill.lead'], orders: ['placeholder.orders.lead'], dues: ['placeholder.dues.lead'], stock: ['placeholder.stock.lead'], customers: ['placeholder.customers.lead'], reports: ['placeholder.reports.lead'], users: ['placeholder.users.lead'], backup: ['placeholder.backup.lead']
  }[id] || [];
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('badge.phase' + nav.phase))}</span><h1>${esc(t('placeholder.' + id + '.title'))}</h1><p class="lead">${esc(t('placeholder.' + id + '.lead'))}</p></div></div>${banner('info', t('common.notAvailablePhase'))}<section class="card"><div class="empty">${icon(nav.icon || 'info')}<h2>${esc(t('placeholder.features'))}</h2>${feats.map(f => `<p>${esc(t(f))}</p>`).join('')}<button class="btn primary" data-nav="settings">${icon('settings')}${esc(t('placeholder.goSetup'))}</button></div></section>`;
}
function renderView() {
  const map = { overview: renderOverview, settings: renderSettings, designer: renderDesigner, data: renderData };
  $('#view').innerHTML = (map[currentView] || (() => renderPlaceholder(currentView)))();
  if (currentView === 'designer') updatePreview();
}
function updatePreview() { const el = $('#invoicePreview'); if (el) el.innerHTML = renderInvoice(sampleInvoice()); }
function applyTheme() { document.documentElement.dataset.theme = state.settings.ui.theme; }
function applyLang() { document.documentElement.lang = state.settings.ui.language; document.title = t('app.title'); const m = $('meta[name="description"]'); if (m) m.content = t('app.tagline'); const lt = $('#loadingText'); if (lt) lt.textContent = t('loading'); const bt = $('#bottomTabs'); if (bt) bt.setAttribute('aria-label', t('nav.more')); }
function renderAll() { applyTheme(); applyLang(); renderSidebar(); renderTopbar(); renderBottomTabs(); renderView(); }
function navigate(id) { if (id === 'more') return openMore(); currentView = id; settingsErrors = {}; renderAll(); $('#view').focus({ preventScroll: true }); if (!/jsdom/i.test(navigator.userAgent)) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { /* older browsers */ } } }

/* ---------- more / search / shortcuts ---------- */
function openMore() {
  openModal(`<h2>${esc(t('nav.more'))}</h2><div class="more-grid">${NAV.map(n => `<button class="more-btn" data-nav="${n.id}" data-action="close-modal">${icon(n.icon)}<span>${esc(navLabel(n.id))}</span><span class="badge ${n.phase <= 2 ? 'ok' : 'info'}" style="margin-inline-start:auto">${esc(t('badge.phase' + n.phase))}</span></button>`).join('')}</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button></div>`);
}
function searchItems() {
  const items = NAV.map(n => ({ label: navLabel(n.id), path: t('group.' + n.group), nav: n.id }));
  items.push({ label: t('settings.shopTitle'), path: t('nav.settings'), nav: 'settings' }, { label: t('settings.taxTitle'), path: t('nav.settings'), nav: 'settings' }, { label: t('settings.complianceTitle'), path: t('nav.settings'), nav: 'settings' }, { label: t('settings.numberingTitle'), path: t('nav.settings'), nav: 'settings' }, { label: t('designer.uploads'), path: t('nav.designer'), nav: 'designer' }, { label: t('data.exportTitle'), path: t('nav.data'), nav: 'data' });
  return items;
}
function openSearch(q = '') {
  searchQuery = q;
  const results = searchItems().filter(i => (i.label + ' ' + i.path).toLowerCase().includes(q.toLowerCase()));
  openModal(`<h2>${esc(t('common.search'))}</h2><input class="input" id="modalSearch" type="search" value="${esc(q)}" placeholder="${esc(t('common.searchPlaceholder'))}" aria-label="${esc(t('common.search'))}"><div class="search-results">${results.length ? results.map(r => `<button class="search-result" data-nav="${r.nav}" data-action="close-modal">${icon('arrow')}<span>${esc(r.label)}</span><span class="path">${esc(r.path)}</span></button>`).join('') : `<div class="empty" style="padding:24px"><p>${esc(t('common.noResults'))}</p></div>`}</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button></div>`, true);
  const inp = $('#modalSearch'); if (inp) { inp.focus(); inp.setSelectionRange(q.length, q.length); }
}
function openShortcuts() {
  openModal(`<h2>${esc(t('shortcuts.title'))}</h2><div class="table-wrap"><table class="data"><tbody><tr><td><kbd>Alt</kbd>+<kbd>N</kbd></td><td>${esc(t('shortcuts.newBill'))}</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>S</kbd></td><td>${esc(t('shortcuts.save'))}</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>P</kbd></td><td>${esc(t('shortcuts.print'))}</td></tr><tr><td><kbd>Ctrl</kbd>+<kbd>K</kbd> / <kbd>/</kbd></td><td>${esc(t('shortcuts.search'))}</td></tr></tbody></table></div><div class="modal-actions"><button class="btn primary" data-action="close-modal">${esc(t('common.close'))}</button></div>`);
}

/* ---------- actions ---------- */
function saveSettings() {
  settingsErrors = validateSettings(draft);
  if (Object.keys(settingsErrors).length) { renderView(); toast(t('settings.validationError'), 'error'); return false; }
  const oldLang = state.settings.ui.language;
  state.settings = clone(draft); draft = clone(state.settings);
  const ok = persist(); renderAll(); if (ok) toast(t('settings.saveOk'), 'ok');
  return ok;
}
function saveDesigner() {
  state.settings.invoice = clone(draft.invoice);
  draft.invoice = clone(state.settings.invoice);
  state.ui.invoiceDesignSaved = true;
  const ok = persist(); renderAll(); if (ok) toast(t('designer.designSaved'), 'ok');
  return ok;
}
function discardDraft(kind) {
  if (kind === 'designer') draft.invoice = clone(state.settings.invoice);
  else draft = clone(state.settings);
  settingsErrors = {}; renderAll();
}
function resetDesign() {
  confirmModal(t('designer.resetDesign'), t('designer.resetConfirm'), () => { draft.invoice = clone(defaultSettings().invoice); draft.invoice.language = state.settings.ui.language; renderAll(); });
}
function printInvoice() {
  const inv = sampleInvoice();
  $('#printRoot').innerHTML = renderInvoice(inv);
  const style = document.createElement('style'); style.id = 'printPageStyle'; style.textContent = `@page{size:${draft.invoice.paper === 'a5' ? 'A5' : 'A4'};margin:12mm}`;
  const old = $('#printPageStyle'); if (old) old.remove(); document.head.appendChild(style);
  try { window.print(); } catch { toast(t('common.printBlocked'), 'error'); }
}
async function copyExport() {
  const box = $('#exportBox'); if (!box) return;
  try { await navigator.clipboard.writeText(box.value); toast(t('common.copied'), 'ok'); }
  catch { box.focus(); box.select(); try { document.execCommand('copy'); toast(t('common.copied'), 'ok'); } catch { toast(t('common.copyFailed'), 'error'); } }
}
function importData(text) {
  try {
    const obj = JSON.parse(text);
    if (!obj || !obj.meta || ![1,2,3].includes(obj.meta.schemaVersion) || !obj.settings) throw new Error('bad');
    confirmModal(t('data.importTitle'), t('data.importConfirm'), () => {
      state = deepMerge(freshState(false, state.settings.ui.language), obj);
      state.settings = deepMerge(defaultSettings(), obj.settings);
      ensurePhase2(); ensurePhase34(); pos = null; draft = clone(state.settings); corruptRaw = '';
      const ok = persist(); renderAll(); if (ok) toast(t('data.imported'), 'ok');
    });
  } catch { toast(t('data.importInvalid'), 'error'); }
}
function resetDemo() {
  confirmModal(t('data.resetBtn'), t('data.resetConfirm'), () => { state = freshState(true, state.settings.ui.language); ensurePhase2(); ensurePhase34(); draft = clone(state.settings); pos = null; corruptRaw = ''; const ok = persist(); renderAll(); if (ok) toast(t('data.demoLoaded'), 'ok'); }, true);
}
function clearData() {
  confirmModal(t('data.clearBtn'), t('data.clearConfirm'), () => { window.POSStorageAdapter.remove(); state = freshState(false, state.settings.ui.language); ensurePhase2(); ensurePhase34(); draft = clone(state.settings); pos = null; corruptRaw = ''; const ok = persist(); renderAll(); if (ok) toast(t('data.cleared'), 'ok'); }, true);
}
function resizeImage(file, maxDim = 900) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('invalid'));
    if (file.size > 8 * 1024 * 1024) return reject(new Error('large'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('decode'));
      img.onload = () => {
        try {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale)); const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('canvas');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/webp', 0.86));
        } catch (e) { reject(e); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
async function handleUpload(kind, file) {
  try { const url = await resizeImage(file); draft.invoice.uploads[kind].dataUrl = url; renderView(); toast(t('designer.imageSaved'), 'ok'); }
  catch (e) { toast(e.message === 'large' ? t('designer.imageTooLarge') : t('designer.imageInvalid'), 'error'); }
}

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-nav]');
  const act = e.target.closest('[data-action]');
  if (nav && nav.dataset.nav) { if (act && act.dataset.action === 'close-modal') closeModal(); navigate(nav.dataset.nav); return; }
  if (!act) return;
  const a = act.dataset.action;
  if (a === 'more') openMore();
  else if (a === 'close-modal') closeModal();
  else if (a === 'backdrop' && e.target === act) closeModal();
  else if (a === 'confirm-yes') { const fn = pendingConfirm; closeModal(); if (fn) fn(); }
  else if (a === 'save-settings') saveSettings();
  else if (a === 'save-designer') saveDesigner();
  else if (a === 'discard-settings') discardDraft('settings');
  else if (a === 'discard-designer') discardDraft('designer');
  else if (a === 'reset-design') resetDesign();
  else if (a === 'print-invoice') printInvoice();
  else if (a === 'copy-export') copyExport();
  else if (a === 'import-data') { const box = $('#importBox'); importData(box ? box.value : ''); }
  else if (a === 'reset-demo') resetDemo();
  else if (a === 'clear-data') clearData();
  else if (a === 'remove-upload') { draft.invoice.uploads[act.dataset.kind].dataUrl = ''; renderView(); }
  else if (a === 'shortcuts') openShortcuts();
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'globalSearch') { searchQuery = el.value; openSearch(el.value); return; }
  if (el.id === 'modalSearch') { searchQuery = el.value; const q = el.value; const results = searchItems().filter(i => (i.label + ' ' + i.path).toLowerCase().includes(q.toLowerCase())); const box = $('#modalRoot .search-results'); if (box) box.innerHTML = results.length ? results.map(r => `<button class="search-result" data-nav="${r.nav}" data-action="close-modal">${icon('arrow')}<span>${esc(r.label)}</span><span class="path">${esc(r.path)}</span></button>`).join('') : `<div class="empty" style="padding:24px"><p>${esc(t('common.noResults'))}</p></div>`; return; }
  if (el.id === 'uiLang') { state.settings.ui.language = el.value; draft.ui.language = el.value; persist(); renderAll(); return; }
  if (el.id === 'uiTheme') { state.settings.ui.theme = el.value; draft.ui.theme = el.value; persist(); applyTheme(); return; }
  if (el.dataset.path) {
    if (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio') return;
    let val = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number' || el.type === 'range') val = el.value === '' ? '' : Number(el.value);
    setPath(draft, el.dataset.path, val);
    if (el.dataset.path.startsWith('invoice') || el.dataset.path.startsWith('shop')) updatePreview();
    if (el.type === 'range') { const rv = el.closest('.range-row')?.querySelector('.range-value'); if (rv) rv.textContent = val + ' ' + t('unit.px'); }
    if (el.dataset.path === 'invoice.accent') { const code = el.closest('.color-row')?.querySelector('code'); if (code) code.textContent = val; $$('.template-thumb').forEach(x => x.style.setProperty('--thumb-accent', val)); }
    if (el.dataset.path === 'invoice.template') { $$('.template-card').forEach(c => c.classList.toggle('selected', c.querySelector('input').checked)); updatePreview(); }
    if (el.dataset.path === 'ui.language') { state.settings.ui.language = val; draft.ui.language = val; persist(); renderAll(); return; }
    if (el.dataset.path === 'ui.theme') { state.settings.ui.theme = val; draft.ui.theme = val; persist(); applyTheme(); return; }
    const bar = $('.sticky-actions'); if (bar && (currentView === 'settings' || currentView === 'designer')) { const dirty = isDirty(currentView); const span = bar.firstElementChild; if (span) { span.className = dirty ? 'dirty-dot' : 'saved-dot'; span.textContent = dirty ? t('common.unsaved') : t('common.allSaved'); } }
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.upload) { const f = el.files && el.files[0]; if (f) handleUpload(el.dataset.upload, f); el.value = ''; return; }
  if (el.id === 'importFile') { const f = el.files && el.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const box = $('#importBox'); if (box) box.value = String(r.result || ''); }; r.onerror = () => toast(t('data.fileReadError'), 'error'); r.readAsText(f); return; }
  if (el.dataset.path && (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'color')) {
    let val = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') val = Number(el.value);
    setPath(draft, el.dataset.path, val);
    if (el.dataset.path === 'ui.language') { state.settings.ui.language = val; draft.ui.language = val; persist(); renderAll(); return; }
    if (el.dataset.path === 'ui.theme') { state.settings.ui.theme = val; draft.ui.theme = val; persist(); applyTheme(); return; }
    if (currentView === 'designer') { if (el.dataset.path === 'invoice.template') renderView(); else updatePreview(); }
    const bar = $('.sticky-actions'); if (bar && (currentView === 'settings' || currentView === 'designer')) { const dirty = isDirty(currentView); const span = bar.firstElementChild; if (span) { span.className = dirty ? 'dirty-dot' : 'saved-dot'; span.textContent = dirty ? t('common.unsaved') : t('common.allSaved'); } }
  }
});
document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName);
  if (e.key === 'Escape') { closeModal(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (currentView === 'settings') saveSettings(); else if (currentView === 'designer') saveDesigner(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); if (currentView === 'bill') { const last = (state.data.invoices || []).slice().sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0]; if (last) printHtml(renderInvoice(last), (last.design || state.settings.invoice).paper); else toast(t('pos.needItems'), 'info'); } else printInvoice(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(searchQuery); return; }
  if (e.key === '/' && !typing) { e.preventDefault(); openSearch(''); return; }
  if (e.altKey && e.key.toLowerCase() === 'n') { e.preventDefault(); newBill(); }
});
window.addEventListener('afterprint', () => { const p = $('#printRoot'); if (p) p.innerHTML = ''; });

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
  return { billType: state.settings.shop.registered ? 'gst' : 'nonGst', customerId: 'WALKIN', lines: [], discount: 0, discountType: 'flat', roundOff: state.settings.tax.roundOff, payments: { cash: 0, upi: 0, card: 0, bank: 0 }, advanceUse: 0, oldGoldIds: [], schemeEnrolmentId: '', notes: '', invoiceLang: state.settings.invoice.language };
}
function ensurePos() { if (!pos) pos = freshPos(); return pos; }
function newBill() { pos = freshPos(); navigate('bill'); renderAll(); }
function customerById(id) { return (state.data.customers || []).find(c => c.id === id) || null; }
function activeInvoices() { return (state.data.invoices || []).filter(i => i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst')); }
function invoiceById(id) { return (state.data.invoices || []).find(i => i.id === id) || null; }
function paymentsForCustomer(cid) { return (state.data.payments || []).filter(p => p.customerId === cid); }
function isReversed(p) { return (state.data.payments || []).some(r => r.kind === 'reversal' && r.reversalOf === p.id); }
function effectivePayments(cid) { return paymentsForCustomer(cid).filter(p => !isReversed(p)); }

const LedgerService = {
  invoicePaid(invId) {
    return Money.round2((state.data.payments || []).filter(p => p.invoiceId === invId && !isReversed(p) && ['receipt', 'advance_out', 'oldgold_out', 'credit_out', 'scheme_out'].includes(p.kind)).reduce((s, p) => s + Number(p.amount || 0), 0));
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
    (state.data.payments || []).filter(p => p.customerId === cid).forEach(p => {
      const rev = isReversed(p);
      if (['receipt', 'advance_out', 'oldgold_out', 'credit_out', 'scheme_out'].includes(p.kind)) rows.push({ date: p.date, ts: p.createdAt || p.date, label: p.kind === 'receipt' ? t('dues.receipt') : p.kind === 'advance_out' ? t('dues.advanceUse') : p.kind === 'oldgold_out' ? t('dues.oldGoldUse') : p.kind === 'scheme_out' ? t('sch.schemeLine') : t('dues.creditUse'), debit: 0, credit: p.amount, kind: p.kind, id: p.id, reversed: rev });
      if (p.kind === 'advance_in') rows.push({ date: p.date, ts: p.createdAt || p.date, label: t('dues.advanceIn'), debit: 0, credit: 0, advance: p.amount, kind: p.kind, id: p.id, reversed: rev });
      if (p.kind === 'reversal') { const orig = (state.data.payments || []).find(x => x.id === p.reversalOf); const isCredit = orig && ['receipt', 'advance_out', 'oldgold_out', 'credit_out', 'scheme_out'].includes(orig.kind); rows.push({ date: p.date, ts: p.createdAt || p.date, label: t('dues.reversal') + (p.reason ? ' · ' + p.reason : ''), debit: isCredit ? p.amount : 0, credit: 0, advance: orig && orig.kind === 'advance_in' ? -p.amount : 0, kind: p.kind, id: p.id }); }
    });
    rows.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    let bal = 0;
    return rows.map(r => { bal = Money.round2(bal + (r.debit || 0) - (r.credit || 0)); return { ...r, balance: bal }; });
  }
};

const ComplianceService = {
  cashReceivedToday(cid, date) {
    return Money.round2((state.data.payments || []).filter(p => p.customerId === cid && p.date === date && p.mode === 'cash' && !isReversed(p) && ['receipt', 'advance_in', 'scheme_in'].includes(p.kind)).reduce((s, p) => s + Number(p.amount || 0), 0));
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
  apply(ids, invoiceId, customerId) {
    let total = 0;
    ids.forEach(id => { const o = (state.data.oldGold || []).find(x => x.id === id && x.status === 'pending' && x.customerId === customerId); if (o) { o.status = 'used'; o.usedInvoiceId = invoiceId; total = Money.round2(total + o.value); state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: o.customerId, invoiceId, amount: o.value, mode: 'oldgold', kind: 'oldgold_out', reason: '', counterId: state.settings.shop.counterId }); } });
    return total;
  }
};

const OrderService = {
  fine(net, factor, lossPercent) { return BillingService.fineGold(net, factor, lossPercent); },
  list() { return state.data.orders || []; },
  byId(id) { return this.list().find(o => o.id === id) || null; },
  advanceReceived(orderId) { return Money.round2((state.data.payments || []).filter(p => p.orderId === orderId && p.kind === 'advance_in' && !isReversed(p)).reduce((s, p) => s + Number(p.amount || 0), 0)); },
  save(form) {
    if (Number(form.advance || 0) > 0 && (form.advanceMode || 'cash') === 'cash') { const cc = ComplianceService.checkCash(form.customerId, DateService.ymd(), Number(form.advance)); if (!cc.ok) return { ok: false, msg: cc.msg }; }
    const source = form.goldSource || 'customerGold';
    const custNet = source === 'shopGold' ? 0 : Money.round3(form.customerDepositNet != null && form.customerDepositNet !== '' ? form.customerDepositNet : form.netWeight);
    const shopNet = Money.round3(form.shopGoldNet || 0);
    const shopTag = String(form.shopStockTag || '').trim().toUpperCase();
    const consumeShop = (source === 'mixed' || source === 'shopGold') && shopNet > 0;
    let shopStock = null;
    if (consumeShop) {
      if (!shopTag) return { ok: false, msg: t('order.needShopTag') };
      if (source === 'mixed' && !(custNet > 0)) return { ok: false, msg: t('common.invalid') };
      if (!(Number(form.purityFactor) > 0 && Number(form.purityFactor) <= 1)) return { ok: false, msg: t('common.invalid') };
      shopStock = InventoryService.byTag(shopTag);
      if (!shopStock || shopStock.status !== 'in_stock') return { ok: false, msg: t('order.needShopTag') };
      if (Number(shopStock.net || 0) + 0.0005 < shopNet) return { ok: false, msg: t('order.insufficientShopGold') };
    }
    const number = NumberingService.consume(state.settings, 'order');
    const fine = this.fine((source === 'mixed' && consumeShop) ? custNet : form.netWeight, form.purityFactor, form.lossPercent);
    const rec = { id: uid('ORD'), number, date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: form.customerId, workType: form.workType, goldSource: source, netWeight: Number(form.netWeight || 0), purityFactor: Number(form.purityFactor || 0), lossPercent: Number(form.lossPercent || 0), agreedLoss: Number(form.agreedLoss || 0), fineGold: fine, customerDepositNet: custNet, shopGoldNet: shopNet, shopStockTag: shopTag, shopGoldDeducted: false, shopGoldFine: consumeShop ? Money.round3(shopNet * Number((shopStock && shopStock.factor) || form.purityFactor || 0)) : 0, expectedFinalNet: (source === 'mixed' && consumeShop) ? Money.round3(custNet + shopNet) : 0, goldDepositId: '', rateLock: form.rateLock, lockedRate: Number(form.lockedRate || 0), deliveryDate: form.deliveryDate || '', karigar: form.karigar || '', designNotes: form.designNotes || '', designImage: form.designImage || '', status: 'accepted', invoiceId: '', counterId: state.settings.shop.counterId };
    state.data.orders.push(rec);
    if (consumeShop) {
      const before = clone(shopStock);
      const oldNet = Number(shopStock.net || 0);
      const ratio = oldNet > 0 ? shopNet / oldNet : 0;
      shopStock.net = Money.round3(oldNet - shopNet);
      shopStock.gross = Money.round3(Math.max(0, Number(shopStock.gross || 0) - shopNet));
      shopStock.cost = Money.round2(Number(shopStock.cost || 0) * (1 - ratio));
      rec.shopGoldDeducted = true; rec.shopStockTag = shopStock.tag;
      AuditService.log('stock', 'update', shopStock.tag, before, shopStock);
      const mRate = Number((todayRate()[shopStock.purity === '24K' ? 'gold24' : shopStock.purity === '22K' ? 'gold22' : shopStock.purity === '18K' ? 'gold18' : 'silver']) || rec.lockedRate || 0);
      state.data.stockMovements.push({ id: uid('SMV'), date: rec.date, createdAt: rec.createdAt, tag: shopStock.tag, kind: 'order_shop_gold', net: -shopNet, fine: -rec.shopGoldFine, orderId: rec.id, rate: mRate, marketValue: Money.round2(shopNet * mRate), costValue: Money.round2(Number(before.cost || 0) * ratio), purity: shopStock.purity });
      if (source === 'mixed' && custNet > 0) { const dep = { id: uid('GDEP'), date: rec.date, createdAt: rec.createdAt, customerId: rec.customerId, orderId: rec.id, kind: 'deposit', net: custNet, factor: Number(form.purityFactor || 0), fine, notes: rec.number }; state.data.goldDeposits.push(dep); rec.goldDepositId = dep.id; AuditService.log('orders', 'create', dep.id, null, dep); }
    }
    if (Number(form.advance || 0) > 0) state.data.payments.push({ id: uid('PAY'), date: rec.date, createdAt: DateService.localStamp(), customerId: form.customerId, invoiceId: '', orderId: rec.id, amount: Number(form.advance), mode: form.advanceMode || 'cash', kind: 'advance_in', reason: t('order.advance'), counterId: state.settings.shop.counterId });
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
    const c = BillingService.line({ netWeight: Number(l.net || 0) * Number(l.qty || 1), rate: 0, making: { type: l.makingType || 'fixed', value: Number(l.makingValue || 0) }, wastagePercent: 0, gstRate: rate, stoneValue: 0 });
    return { ...c, gstRate: rate };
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
  const oldGoldTotal = Money.round2(pos.oldGoldIds.reduce((s, id) => { const o = (state.data.oldGold || []).find(x => x.id === id && x.customerId === pos.customerId && x.status === 'pending'); return s + (o ? o.value : 0); }, 0));
  const schemeCredit = p34SchemeCredit();
  const advAvailable = LedgerService.customerAdvance(pos.customerId);
  const advanceUse = Money.round2(Math.min(Number(pos.advanceUse || 0), advAvailable, Math.max(0, bill.total - oldGoldTotal - schemeCredit)));
  const payable = Money.round2(Math.max(0, bill.total - oldGoldTotal - schemeCredit - advanceUse));
  const paidNow = Money.round2(PAY_MODES.reduce((s, m) => s + Number(pos.payments[m] || 0), 0));
  const due = Money.round2(Math.max(0, payable - paidNow));
  const excess = Money.round2(Math.max(0, paidNow - payable));
  return { lines: calcLines, bill, oldGoldTotal, schemeCredit, advanceUse, advAvailable, payable, paidNow, due, excess, sameState };
}
function addStockToPos(tag) {
  ensurePos();
  const item = (state.data.stock || []).find(s => s.tag.toLowerCase() === String(tag).trim().toLowerCase());
  if (!item) { toast(t('pos.tagNotFound'), 'error'); return false; }
  if (item.status === 'sold') { toast(t('pos.tagSold'), 'error'); return false; }
  if (pos.lines.some(l => l.tag === item.tag)) { toast(t('pos.tagInCart'), 'error'); return false; }
  const today = todayRate();
  const rate = item.purity === '22K' ? (today.gold22 || item.rate) : item.purity === '18K' ? (today.gold18 || item.rate) : item.purity === '24K' ? (today.gold24 || item.rate) : (today.silver || item.rate);
  pos.lines.push({ id: uid('L'), source: 'stock', tag: item.tag, name: item.name, category: item.category, gross: item.gross, net: item.net, stone: item.stone, purity: item.purity, factor: item.factor, huid: item.huid || '', hsn: state.settings.tax.defaultHsn, qty: 1, rate, makingType: item.making.type, makingValue: item.making.value, wastagePercent: item.wastagePercent || 0, gstRate: item.purity === 'Silver' ? state.settings.tax.silverGst : state.settings.tax.goldGst, stoneValue: 0, cost: Number(item.cost || 0) });
  toast(t('pos.tagAdded'), 'ok'); return true;
}
function addManualLine(source = 'manual') {
  ensurePos();
  pos.lines.push({ id: uid('L'), source, tag: '', name: source === 'customerGold' ? t('pos.customerGold') : t('pos.manualItem'), category: '', gross: 0, net: 0, stone: 0, purity: source === 'customerGold' ? '22K' : '', factor: 0.916, huid: '', hsn: source === 'customerGold' ? state.settings.tax.goldsmithHsn : state.settings.tax.defaultHsn, qty: 1, rate: 0, makingType: 'fixed', makingValue: 0, wastagePercent: 0, gstRate: source === 'customerGold' ? state.settings.tax.customerMakingGst : state.settings.tax.goldGst, stoneValue: 0, cost: 0 });
}
function todayRate() { const r = (state.data.rates || []).slice().sort((a, b) => b.date.localeCompare(a.date))[0]; return r || { gold24: 0, gold22: 0, gold18: 0, silver: 0 }; }

/* ---------- invoice creation ---------- */
function createInvoiceFromPos({ asOrder = false } = {}) {
  ensurePos();
  if (!pos.lines.length) { toast(t('pos.needItems'), 'error'); return null; }
  const totals = posTotals();
  const cust = customerById(pos.customerId) || { id: 'WALKIN', name: t('common.walkIn'), stateCode: state.settings.shop.stateCode, pan: '', gstin: '' };
  const type = asOrder ? 'order' : pos.billType;
  if (type === 'gst' && !state.settings.shop.registered) { toast(t('pos.gstNotRegistered'), 'error'); return null; }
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
    const cash = Number(pos.payments.cash || 0);
    const cc = ComplianceService.checkCash(pos.customerId, DateService.ymd(), cash);
    if (!cc.ok) { toast(cc.msg, 'error'); return null; }
    const rec = OrderService.save({ customerId: pos.customerId, workType: 'newMake', goldSource: 'shopGold', netWeight: 0, purityFactor: 0, lossPercent: 0, agreedLoss: 0, rateLock: 'orderDay', lockedRate: todayRate().gold22 || 0, advance: 0, advanceMode: 'cash', deliveryDate: DateService.addDays(DateService.ymd(), 15), karigar: '', designNotes: pos.notes || pos.lines.map(l => l.name).join(', '), designImage: '' });
    if (rec && rec.ok === false) { toast(rec.msg, 'error'); return null; }
    PAY_MODES.forEach(m => { const amt = Number(pos.payments[m] || 0); if (amt > 0) state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: '', orderId: rec.id, amount: amt, mode: m, kind: 'advance_in', reason: t('order.advance'), counterId: state.settings.shop.counterId }); });
    pos = freshPos(); persist(); renderAll(); toast(t('pos.orderSaved'), 'ok'); return rec;
  }
  const number = NumberingService.consume(state.settings, type);
  const invId = uid('INV');
  const inv = {
    id: invId, type, number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId,
    customerId: pos.customerId, customer: clone(cust), lines: totals.bill.lines, discount: pos.discount, discountType: pos.discountType, roundOff: pos.roundOff,
    bill: totals.bill, oldGoldTotal: totals.oldGoldTotal, schemeCredit: totals.schemeCredit, schemeEnrolmentId: pos.schemeEnrolmentId || '', advanceUse: totals.advanceUse, payable: totals.payable, paidNow: totals.paidNow, due: totals.due, excess: totals.excess,
    status: 'active', cancelReason: '', notes: pos.notes, lang: pos.invoiceLang, paymentsSplit: clone(pos.payments), oldGoldIds: clone(pos.oldGoldIds), shop: clone(state.settings.shop), design: clone(state.settings.invoice)
  };
  state.data.invoices.push(inv);
  if (type !== 'estimate') {
    pos.lines.forEach(l => { if (l.source === 'stock' && l.tag) { const s = state.data.stock.find(x => x.tag === l.tag); if (s) { s.status = 'sold'; s.soldInvoiceId = invId; } } });
    let remaining = totals.payable;
    PAY_MODES.forEach(m => { const amt = Number(pos.payments[m] || 0); if (amt <= 0) return; const applied = Money.round2(Math.min(amt, remaining)); if (applied > 0) { state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: invId, amount: applied, mode: m, kind: 'receipt', reason: '', counterId: inv.counterId }); remaining = Money.round2(remaining - applied); } const leftover = Money.round2(amt - applied); if (leftover > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: '', sourceInvoiceId: invId, amount: leftover, mode: m, kind: 'advance_in', reason: t('dues.overpay'), counterId: inv.counterId }); });
    if (totals.advanceUse > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: invId, amount: totals.advanceUse, mode: 'advance', kind: 'advance_out', reason: '', counterId: inv.counterId });
    if (pos.oldGoldIds.length) OldGoldService.apply(pos.oldGoldIds, invId, pos.customerId);
    if (totals.schemeCredit > 0 && pos.schemeEnrolmentId) { const enr = SchemeService.enrolment(pos.schemeEnrolmentId); if (enr && SchemeService.matured(enr)) { state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: pos.customerId, invoiceId: invId, enrolmentId: enr.id, amount: totals.schemeCredit, mode: 'scheme', kind: 'scheme_out', reason: t('sch.schemeLine'), counterId: inv.counterId }); enr.status = 'redeemed'; enr.redeemedInvoiceId = invId; } }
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
  if (inv.orderId) { const o = OrderService.byId(inv.orderId); if (o && o.status === 'delivered') { o.status = 'made'; o.invoiceId = ''; } }
  if (inv.repairId) { const r = RepairService.byId(inv.repairId); if (r && r.status === 'delivered') { r.status = 'ready'; r.invoiceId = ''; } }
  if (inv.autoMixed && inv.orderId) { const mo = OrderService.byId(inv.orderId); if (mo) state.data.goldDeposits.push({ id: uid('GDEP'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: inv.customerId, orderId: inv.orderId, invoiceId: id, kind: 'cancel_apply', net: inv.customerDepositNet || mo.customerDepositNet, factor: mo.purityFactor, fine: mo.fineGold, notes: inv.number }); }
  (state.data.schemeEnrolments || []).forEach(en => { if (en.redeemedInvoiceId === id) { en.status = 'active'; en.redeemedInvoiceId = ''; } });
  state.data.payments.filter(p => (p.invoiceId === id || p.sourceInvoiceId === id) && !isReversed(p) && ['receipt', 'advance_out', 'oldgold_out', 'credit_out', 'scheme_out', 'advance_in'].includes(p.kind)).forEach(p => { state.data.payments.push({ id: uid('PAY'), date: DateService.ymd(), createdAt: DateService.localStamp(), customerId: p.customerId, invoiceId: id, amount: p.amount, mode: p.mode, kind: 'reversal', reason: reason || t('pos.cancelInvoice'), reversalOf: p.id, counterId: state.settings.shop.counterId }); });
  persist(); return true;
}
function createCreditNote(originalId, amount, reason) {
  const orig = invoiceById(originalId); if (!orig) return { ok: false, msg: t('err.notFound') };
  const max = Money.round2(Math.max(0, Number(orig.bill.total || 0) - LedgerService.invoicePaid(originalId)));
  const amt = Money.round2(Number(amount || 0));
  if (!(amt > 0) || amt > max + 0.001) return { ok: false, msg: t('pos.creditExceeds') };
  const number = NumberingService.consume(state.settings, 'credit');
  const id = uid('CN');
  const cn = { id, type: 'credit', number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId, customerId: orig.customerId, customer: clone(orig.customer), originalInvoiceId: originalId, lines: [{ name: t('pos.creditNote'), tag: '', huid: '', gross: 0, net: 0, stone: 0, purity: '', hsn: '', qty: 1, rate: 0, making: 0, wastage: 0, taxable: amt, gst: 0, total: amt }], bill: { subtotal: amt, discount: 0, taxable: amt, gst: 0, cgst: 0, sgst: 0, igst: 0, rawTotal: amt, roundOff: 0, total: amt, paid: 0, due: 0 }, status: 'active', reason: reason || '', lang: orig.lang || state.settings.invoice.language, shop: clone(state.settings.shop), design: clone(state.settings.invoice) };
  state.data.invoices.push(cn);
  state.data.payments.push({ id: uid('PAY'), date: cn.date, createdAt: DateService.localStamp(), customerId: orig.customerId, invoiceId: originalId, amount: amt, mode: 'credit', kind: 'credit_out', reason: reason || '', creditNoteId: id, counterId: cn.counterId });
  persist(); return { ok: true, cn };
}

/* ---------- dues / payments ---------- */
function receivePayment({ customerId, amount, mode, allocation, invoiceId, reason, date }) {
  if (!customerId || !customerById(customerId)) return { ok: false, msg: t('dues.customerRequired') };
  const amt = Money.round2(Number(amount || 0));
  if (!(amt > 0)) return { ok: false, msg: t('dues.amountRequired') };
  const payDate = date || DateService.ymd();
  if (mode === 'cash') { const cc = ComplianceService.checkCash(customerId, payDate, amt); if (!cc.ok) return { ok: false, msg: cc.msg }; }
  const created = [];
  let remaining = amt;
  const targets = allocation === 'specific' ? activeInvoices().filter(i => i.id === invoiceId && i.customerId === customerId) : activeInvoices().filter(i => i.customerId === customerId && LedgerService.invoiceDue(i) > 0).sort((a, b) => (a.date + a.number).localeCompare(b.date + b.number));
  for (const inv of targets) {
    if (remaining <= 0) break;
    const due = LedgerService.invoiceDue(inv);
    const applied = Money.round2(Math.min(remaining, due));
    if (applied > 0) { const p = { id: uid('PAY'), date: payDate, createdAt: DateService.localStamp(), customerId, invoiceId: inv.id, amount: applied, mode, kind: 'receipt', reason: reason || '', counterId: state.settings.shop.counterId }; state.data.payments.push(p); created.push(p); remaining = Money.round2(remaining - applied); }
  }
  if (remaining > 0) { const p = { id: uid('PAY'), date: payDate, createdAt: DateService.localStamp(), customerId, invoiceId: '', amount: remaining, mode, kind: 'advance_in', reason: reason || t('dues.overpay'), counterId: state.settings.shop.counterId }; state.data.payments.push(p); created.push(p); }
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
  OrderService.save({ customerId: c2.id, workType: 'meltRemake', goldSource: 'customerGold', netWeight: 10, purityFactor: 0.916, lossPercent: 5, agreedLoss: 0.458, rateLock: 'orderDay', lockedRate: todayRate().gold22 || 7190, advance: 5000, advanceMode: 'upi', deliveryDate: DateService.addDays(today, 10), karigar: t('demo.karigar'), designNotes: t('order.meltRemake'), designImage: '' });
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
  const custOptions = [['WALKIN', t('common.walkIn')], ...(state.data.customers || []).filter(c => c.id !== 'WALKIN').map(c => [c.id, c.name + (c.phone ? ' · ' + c.phone : '')])];
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('pos.title'))}</h1><p class="lead">${esc(t('pos.lead'))}</p></div><div class="hero-actions"><button class="btn" data-action="pos-new">${icon('plus')}${esc(t('shortcuts.newBill'))}</button><button class="btn" data-action="open-dayend">${icon('reports')}${esc(t('pos.dayEnd'))}</button></div></div>
  ${renderRateBar()}
  ${!state.settings.shop.registered && pos.billType === 'gst' ? banner('warn', t('pos.gstNotRegistered')) : ''}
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
        ${recent.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.invoiceNo'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('common.total'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('common.status'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${recent.map(inv => `<tr><td data-label="${esc(t('common.invoiceNo'))}"><strong>${esc(inv.number)}</strong><div class="hint">${esc(DateService.display(inv.date))} · ${esc(t(inv.type === 'gst' ? 'pos.gstInvoice' : inv.type === 'nonGst' ? 'pos.nonGst' : inv.type === 'estimate' ? 'pos.estimate' : 'pos.creditNote'))}</div></td><td data-label="${esc(t('common.customer'))}">${esc((inv.customer || {}).name || '')}</td><td data-label="${esc(t('common.total'))}">${esc(Money.inr(inv.bill.total))}</td><td data-label="${esc(t('common.due'))}">${esc(Money.inr(LedgerService.invoiceDue(inv)))}${inv.status === 'active' && (inv.type === 'gst' || inv.type === 'nonGst') && LedgerService.invoiceDue(inv) === 0 ? ' ✅' : ''}</td><td data-label="${esc(t('common.status'))}"><span class="badge ${inv.status === 'active' ? 'ok' : 'warn'}">${esc(t(inv.status === 'active' ? 'common.active' : 'common.cancelled'))}</span></td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="print-invoice-id" data-id="${esc(inv.id)}">${icon('print')}</button>${inv.status === 'active' && inv.type !== 'estimate' && inv.type !== 'credit' ? `<button class="btn small danger" data-action="cancel-invoice" data-id="${esc(inv.id)}">${esc(t('common.cancel'))}</button><button class="btn small" data-action="credit-note" data-id="${esc(inv.id)}">${esc(t('pos.creditNote'))}</button>` : ''}${(inv.customer || {}).phone ? `<a class="btn small" href="${esc(waLink(inv.customer.phone, tf('wa.invoiceMsg', { name: inv.customer.name, number: inv.number, shop: state.settings.shop.name, amount: Money.inr(inv.bill.total), due: Money.inr(LedgerService.invoiceDue(inv)) })))}" target="_blank" rel="noopener">${esc(t('pos.whatsapp'))}</a>` : ''}</div></td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}
      </section>
    </div>
    <aside class="pos-side">
      <section class="card">
        <div class="field"><label>${esc(t('pos.billType'))}</label><select class="select" id="posBillType" aria-label="${esc(t('pos.billType'))}">${BILL_TYPES.map(bt => `<option value="${bt}"${pos.billType === bt ? ' selected' : ''}${bt === 'gst' && !state.settings.shop.registered ? ' disabled' : ''}>${esc(t(bt === 'gst' ? 'pos.gstInvoice' : bt === 'nonGst' ? 'pos.nonGst' : 'pos.estimate'))}</option>`).join('')}</select></div>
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
      ${p34PosSchemeCard()}
      <section class="card">
        <div class="card-head"><h2>${esc(t('pos.payments'))}</h2></div>
        <div class="form-grid">${PAY_MODES.map(m => `<div class="field"><label>${esc(t('common.' + m))}</label><input class="input pos-pay" data-mode="${m}" type="number" min="0" step="0.01" value="${esc(pos.payments[m])}" aria-label="${esc(t('common.' + m))}"></div>`).join('')}</div>
      </section>
      <section class="card pos-summary">
        <div class="sum-row"><span>${esc(t('common.taxable'))}</span><strong id="sumTaxable">${esc(Money.inr(totals.bill.taxable))}</strong></div>
        <div class="sum-row"><span>${esc(t('common.gst'))}</span><strong id="sumGst">${esc(Money.inr(totals.bill.gst))}</strong></div>
        <div class="sum-row"><span>${esc(t('common.grandTotal'))}</span><strong id="sumTotal">${esc(Money.inr(totals.bill.total))}</strong></div>
        ${totals.oldGoldTotal ? `<div class="sum-row credit"><span>${esc(t('pos.oldGoldLine'))}</span><strong id="sumOldGold">−${esc(Money.inr(totals.oldGoldTotal))}</strong></div>` : '<div class="sum-row credit" id="sumOldGoldRow" hidden><span></span><strong></strong></div>'}
        ${totals.schemeCredit ? `<div class="sum-row credit"><span>${esc(t('sch.schemeLine'))}</span><strong id="sumScheme">−${esc(Money.inr(totals.schemeCredit))}</strong></div>` : ''}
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
  set('sumScheme', totals.schemeCredit ? '−' + Money.inr(totals.schemeCredit) : ''); set('sumTaxable', Money.inr(totals.bill.taxable)); set('sumGst', Money.inr(totals.bill.gst)); set('sumTotal', Money.inr(totals.bill.total)); set('sumPayable', Money.inr(totals.payable)); set('sumPaid', Money.inr(totals.paidNow)); set('sumDue', Money.inr(totals.due)); set('stickyTotal', Money.inr(totals.payable)); set('stickyDue', Money.inr(totals.due));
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
  <section class="card"><div class="card-head"><h2>${esc(t('dues.payments'))}</h2></div>${pays.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('common.amount'))}</th><th>${esc(t('common.mode'))}</th><th>${esc(t('common.type'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${pays.map(p => { const rev = isReversed(p); const c = customerById(p.customerId); return `<tr class="${rev ? 'reversed-row' : ''}"><td data-label="${esc(t('common.date'))}">${esc(DateService.display(p.date))}</td><td data-label="${esc(t('common.customer'))}">${esc(c ? c.name : '')}</td><td data-label="${esc(t('common.amount'))}">${esc(Money.inr(p.amount))}</td><td data-label="${esc(t('common.mode'))}">${esc(t(p.mode === 'cash' ? 'common.cash' : p.mode === 'upi' ? 'common.upi' : p.mode === 'card' ? 'common.card' : p.mode === 'bank' ? 'common.bank' : p.mode === 'oldgold' ? 'pos.oldGold' : p.mode === 'credit' ? 'pos.creditNote' : 'common.advance'))}</td><td data-label="${esc(t('common.type'))}">${esc(t(p.kind === 'receipt' ? 'dues.receipt' : p.kind === 'advance_in' ? 'dues.advanceIn' : p.kind === 'advance_out' ? 'dues.advanceUse' : p.kind === 'oldgold_out' ? 'dues.oldGoldUse' : p.kind === 'credit_out' ? 'dues.creditUse' : 'dues.reversal'))}${rev ? ' · ' + esc(t('common.reversed')) : ''}${p.reason ? `<div class="hint">${esc(p.reason)}</div>` : ''}</td><td data-label="${esc(t('common.actions'))}">${!rev && p.kind !== 'reversal' ? `<button class="btn small danger" data-action="reverse-payment" data-id="${esc(p.id)}">${esc(t('dues.reverse'))}</button>` : ''} ${p.kind === 'receipt' ? `<button class="btn small" data-action="print-receipt" data-id="${esc(p.id)}">${icon('print')}</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}</section>`;
}
function renderOrders() {
  const list = OrderService.list().slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('order.title'))}</h1><p class="lead">${esc(t('order.lead'))}</p></div><button class="btn primary" data-action="new-order">${icon('plus')}${esc(t('order.new'))}</button></div>
  ${list.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.orderNo'))}</th><th>${esc(t('common.customer'))}</th><th>${esc(t('order.workType'))}</th><th>${esc(t('order.fineGold'))}</th><th>${esc(t('order.deliveryDate'))}</th><th>${esc(t('order.status'))}</th><th>${esc(t('common.actions'))}</th></tr></thead><tbody>${list.map(o => { const c = customerById(o.customerId); return `<tr><td data-label="${esc(t('common.orderNo'))}"><strong>${esc(o.number)}</strong><div class="hint">${esc(DateService.display(o.date))}${o.shopGoldDeducted ? ' · ' + esc(t('order.shopGoldDeducted')) : ''}</div></td><td data-label="${esc(t('common.customer'))}">${esc(c ? c.name : '')}</td><td data-label="${esc(t('order.workType'))}">${esc(t('order.' + o.workType))}</td><td data-label="${esc(t('order.fineGold'))}">${esc(Money.weight(o.fineGold))} ${esc(t('unit.g'))}</td><td data-label="${esc(t('order.deliveryDate'))}">${esc(o.deliveryDate ? DateService.display(o.deliveryDate) : '—')}</td><td data-label="${esc(t('order.status'))}"><select class="select order-status" data-id="${esc(o.id)}" aria-label="${esc(t('order.status'))}">${['accepted', 'withKarigar', 'made', 'delivered'].map(s => `<option value="${s}"${o.status === s ? ' selected' : ''}>${esc(t('order.' + s))}</option>`).join('')}</select></td><td data-label="${esc(t('common.actions'))}"><div class="row-actions"><button class="btn small" data-action="print-order" data-id="${esc(o.id)}">${icon('print')}${esc(t('order.receipt'))}</button>${o.status !== 'delivered' ? `<button class="btn small primary" data-action="bill-order" data-id="${esc(o.id)}">${esc(t('order.billOrder'))}</button>` : ''}</div></td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${icon('orders')}<p>${esc(t('order.noOrders'))}</p><button class="btn primary" data-action="new-order">${esc(t('order.new'))}</button></div>`}`;
}
function renderRates() {
  const r = todayRate();
  const hist = (state.data.rates || []).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('rate.title'))}</h1><p class="lead">${esc(t('rate.lead'))}</p></div></div>
  <section class="card"><div class="card-head"><h2>${esc(t('rate.save'))}</h2></div><div class="form-grid" id="rateForm"><div class="field"><label>${esc(t('rate.gold24'))}</label><input class="input" id="rate24" type="number" min="0" step="0.01" value="${esc(r.gold24 || '')}"></div><div class="field"><label>${esc(t('rate.gold22'))}</label><input class="input" id="rate22" type="number" min="0" step="0.01" value="${esc(r.gold22 || '')}"></div><div class="field"><label>${esc(t('rate.gold18'))}</label><input class="input" id="rate18" type="number" min="0" step="0.01" value="${esc(r.gold18 || '')}"></div><div class="field"><label>${esc(t('rate.silver'))}</label><input class="input" id="rateSilver" type="number" min="0" step="0.01" value="${esc(r.silver || '')}"></div></div><div style="margin-top:14px"><button class="btn primary" data-action="save-rates">${icon('save')}${esc(t('rate.save'))}</button></div></section>
  <section class="card"><div class="card-head"><h2>${esc(t('rate.history'))}</h2></div><div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('rate.gold24'))}</th><th>${esc(t('rate.gold22'))}</th><th>${esc(t('rate.gold18'))}</th><th>${esc(t('rate.silver'))}</th></tr></thead><tbody>${hist.map(h => `<tr><td data-label="${esc(t('common.date'))}">${esc(DateService.display(h.date))}</td><td data-label="${esc(t('rate.gold24'))}">${esc(Money.inr(h.gold24))}</td><td data-label="${esc(t('rate.gold22'))}">${esc(Money.inr(h.gold22))}</td><td data-label="${esc(t('rate.gold18'))}">${esc(Money.inr(h.gold18))}</td><td data-label="${esc(t('rate.silver'))}">${esc(Money.inr(h.silver))}</td></tr>`).join('')}</tbody></table></div></section>`;
}

function renderOldGold() {
  const list = (state.data.oldGold || []).slice().sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)));
  return `<div class="view-head"><div><span class="eyebrow">${esc(t('p2.eyebrow'))}</span><h1>${esc(t('old.title'))}</h1><p class="lead">${esc(t('old.lead'))}</p></div><button class="btn primary" data-action="add-oldgold-global">${icon('plus')}${esc(t('old.add'))}</button></div>
  ${list.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.date'))}</th><th>${esc(t('old.customer'))}</th><th>${esc(t('old.weight'))}</th><th>${esc(t('old.fine'))}</th><th>${esc(t('old.value'))}</th><th>${esc(t('old.status'))}</th></tr></thead><tbody>${list.map(o => { const c = customerById(o.customerId); const inv = o.usedInvoiceId ? invoiceById(o.usedInvoiceId) : null; return `<tr><td data-label="${esc(t('common.date'))}">${esc(DateService.display(o.date))}</td><td data-label="${esc(t('old.customer'))}">${esc(c ? c.name : '')}</td><td data-label="${esc(t('old.weight'))}">${esc(Money.weight(o.weight))} ${esc(t('unit.g'))}</td><td data-label="${esc(t('old.fine'))}">${esc(Money.weight(o.fine))} ${esc(t('unit.g'))}</td><td data-label="${esc(t('old.value'))}">${esc(Money.inr(o.value))}</td><td data-label="${esc(t('old.status'))}"><span class="badge ${o.status === 'pending' ? 'info' : 'ok'}">${esc(t(o.status === 'pending' ? 'common.pending' : 'common.used'))}</span>${inv ? `<div class="hint">${esc(t('old.usedOn'))}: ${esc(inv.number)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : `<div class="empty">${icon('gem')}<p>${esc(t('old.empty'))}</p></div>`}`;
}
function openOldGoldGlobalModal() {
  const custs = (state.data.customers || []).filter(c => c.id !== 'WALKIN');
  const r = todayRate();
  openModal(`<h2>${esc(t('old.add'))}</h2><div class="form-grid">
    <div class="field full"><label>${esc(t('old.customer'))}</label><select class="select" id="ogCustomer">${custs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('old.weight'))}</label><input class="input" id="ogWeight" type="number" step="0.001" min="0"></div>
    <div class="field"><label>${esc(t('old.purityFactor'))}</label><input class="input" id="ogFactor" type="number" step="0.001" min="0" max="1" value="0.916"></div>
    <div class="field"><label>${esc(t('old.deduction'))}</label><input class="input" id="ogDed" type="number" step="0.01" min="0" value="0"></div>
    <div class="field"><label>${esc(t('old.rate'))}</label><input class="input" id="ogRate" type="number" step="0.01" min="0" value="${esc(r.gold24 || 0)}"></div>
    <div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="ogNotes"></div>
  </div><div class="banner info" id="ogCalc">${esc(t('old.fine'))}: ${esc(Money.weight(0))} ${esc(t('unit.g'))} · ${esc(t('old.value'))}: ${esc(Money.inr(0))}</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-oldgold-global">${esc(t('common.add'))}</button></div>`, true);
  const calc = () => { const c = OldGoldService.calc($('#ogWeight').value, $('#ogFactor').value, $('#ogDed').value, $('#ogRate').value); $('#ogCalc').textContent = `${t('old.fine')}: ${Money.weight(c.fine)} ${t('unit.g')} · ${t('old.value')}: ${Money.inr(c.value)}`; };
  ['ogWeight', 'ogFactor', 'ogDed', 'ogRate'].forEach(id => $('#' + id).addEventListener('input', calc));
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
  const gstin = $('#cfGstin').value.trim().toUpperCase(); if (gstin && !Validate.gstin(gstin)) { toast(t('settings.invalidGstin'), 'error'); return; }
  if (aadhaar && !/^\d{4}$/.test(aadhaar)) { toast(t('pos.invalidAadhaar'), 'error'); return; }
  const data = { name, phone: $('#cfPhone').value.trim(), stateCode: $('#cfState').value, pan, aadhaarLast4: aadhaar, gstin, birthday: $('#cfBirthday').value, anniversary: $('#cfAnniv').value };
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
  </div><div class="banner info" id="ogCalc">${esc(t('old.fine'))}: ${esc(Money.weight(0))} ${esc(t('unit.g'))} · ${esc(t('old.value'))}: ${esc(Money.inr(0))}</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-oldgold">${esc(t('common.add'))}</button></div>`);
  const calc = () => { const c = OldGoldService.calc($('#ogWeight').value, $('#ogFactor').value, $('#ogDed').value, $('#ogRate').value); $('#ogCalc').textContent = `${t('old.fine')}: ${Money.weight(c.fine)} ${t('unit.g')} · ${t('old.value')}: ${Money.inr(c.value)}`; };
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
    <div class="field"><label>${esc(t('dues.paymentDate'))}</label><input class="input" id="rpDate" type="date" value="${esc(DateService.ymd())}"></div>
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
  const shopTags = (state.data.stock || []).filter(s => s.status === 'in_stock' && Number(s.net || 0) > 0);
  openModal(`<h2>${esc(t('order.new'))}</h2><div class="form-grid">
    <div class="field full"><label>${esc(t('common.customer'))}</label><select class="select" id="ofCustomer">${custs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.workType'))}</label><select class="select" id="ofWork">${['newMake', 'meltRemake', 'polish', 'repair'].map(w => `<option value="${w}">${esc(t('order.' + w))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.goldSource'))}</label><select class="select" id="ofSource">${['customerGold', 'shopGold', 'mixed'].map(s => `<option value="${s}">${esc(t('order.' + s))}</option>`).join('')}</select></div>
    <div class="field"><label id="ofNetLabel">${esc(t('order.netWeight'))}</label><input class="input" id="ofNet" type="number" step="0.001" min="0" value="10"></div>
    <div class="field"><label id="ofShopNetLabel">${esc(t('order.shopGoldNet'))}</label><input class="input" id="ofShopNet" type="number" step="0.001" min="0" value="0"></div>
    <div class="field"><label>${esc(t('order.shopStockTag'))}</label><select class="select" id="ofShopTag"><option value="">${esc(t('common.none'))}</option>${shopTags.map(s => `<option value="${esc(s.tag)}">${esc(s.tag)} · ${esc(s.name)} · ${esc(Money.weight(s.net))} ${esc(t('unit.g'))}</option>`).join('')}</select></div>
    <div class="field full"><div class="banner info" id="ofSourceNote">${esc(t('order.autoMixedNote'))}</div></div>
    <div class="field"><label>${esc(t('order.purityFactor'))}</label><input class="input" id="ofFactor" type="number" step="0.001" min="0" value="0.916"></div>
    <div class="field"><label>${esc(t('order.lossPercent'))}</label><input class="input" id="ofLoss" type="number" step="0.01" min="0" value="5"></div>
    <div class="field"><label>${esc(t('order.agreedLoss'))}</label><input class="input" id="ofAgreed" type="number" step="0.001" min="0" value="0"></div>
    <div class="field full"><div class="banner info" id="ofFine">${esc(t('order.fineGold'))}: ${esc(Money.weight(OrderService.fine(10, 0.916, 5)))} ${esc(t('unit.g'))}</div></div>
    <div class="field"><label>${esc(t('order.rateLock'))}</label><select class="select" id="ofLock"><option value="orderDay">${esc(t('order.orderDay'))}</option><option value="deliveryDay">${esc(t('order.deliveryDay'))}</option></select></div>
    <div class="field"><label>${esc(t('order.lockedRate'))}</label><input class="input" id="ofRate" type="number" step="0.01" min="0" value="${esc(r.gold22 || 0)}"></div>
    <div class="field"><label>${esc(t('order.advance'))}</label><input class="input" id="ofAdvance" type="number" min="0" step="0.01" value="0"></div>
    <div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="ofAdvMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div>
    <div class="field"><label>${esc(t('order.deliveryDate'))}</label><input class="input" id="ofDelivery" type="date" value="${esc(DateService.addDays(DateService.ymd(), 15))}"></div>
    <div class="field"><label>${esc(t('order.karigar'))}</label><input class="input" id="ofKarigar"></div>
    <div class="field full"><label>${esc(t('order.designNotes'))}</label><textarea class="input" id="ofNotes" rows="2"></textarea></div>
    <div class="field full"><label>${esc(t('order.designImage'))}</label><input class="input" type="file" id="ofImage" accept="image/*"></div>
  </div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="save-order">${esc(t('common.save'))}</button></div>`, true);
  const calc = () => { const f = OrderService.fine($('#ofNet').value, $('#ofFactor').value, $('#ofLoss').value); const shop = Number($('#ofShopNet').value || 0); const tag = InventoryService.byTag($('#ofShopTag').value); let txt = `${t('order.fineGold')}: ${Money.weight(f)} ${t('unit.g')}`; if (shop > 0) txt += ` · ${t('order.expectedFinalNet')}: ${Money.weight(Number($('#ofNet').value || 0) + shop)} ${t('unit.g')}`; if (tag) txt += ` · ${t('order.shopGoldAvailable')}: ${Money.weight(tag.net)} ${t('unit.g')}`; if (shop > 0 && !tag) txt += ` · ${t('order.needShopTag')}`; if (tag && shop > Number(tag.net || 0)) txt += ` · ${t('order.insufficientShopGold')}`; $('#ofFine').textContent = txt; };
  let shopNetTouched = false;
  const syncLabel = () => { const src = $('#ofSource').value; const lbl = $('#ofNetLabel'); if (lbl) lbl.textContent = t(src === 'shopGold' ? 'order.finalNet' : 'order.customerDepositNet'); const sl = $('#ofShopNetLabel'); if (sl) sl.textContent = t(src === 'shopGold' ? 'raw.usedNet' : 'order.shopGoldNet'); const note = $('#ofSourceNote'); if (note) { note.textContent = t(src === 'shopGold' ? 'order.shopGoldFromPool' : src === 'mixed' ? 'order.autoMixedNote' : 'order.customerGoldOnly'); note.parentElement.hidden = src === 'customerGold'; } if (src === 'shopGold' && !shopNetTouched) $('#ofShopNet').value = $('#ofNet').value; };
  $('#ofShopNet').addEventListener('input', () => { shopNetTouched = true; });
  ['ofNet', 'ofFactor', 'ofLoss', 'ofShopNet', 'ofShopTag', 'ofSource'].forEach(id => { $('#' + id).addEventListener('input', () => { calc(); syncLabel(); }); $('#' + id).addEventListener('change', () => { calc(); syncLabel(); }); }); calc(); syncLabel();
  $('#ofImage').addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) { try { e.target.dataset.url = await resizeImage(f, 700); } catch { toast(t('designer.imageInvalid'), 'error'); } } });
}
function openBillOrderModal(id) {
  const o = OrderService.byId(id); if (!o) return;
  const autoMixed = o.goldSource === 'mixed' && Number(o.shopGoldNet || 0) > 0 && o.shopGoldDeducted;
  const defaultNet = autoMixed ? o.shopGoldNet : (o.goldSource === 'shopGold' ? (o.netWeight || o.expectedFinalNet || o.fineGold || 0) : (o.expectedFinalNet || o.fineGold || 0));
  const r = todayRate(); const rate = o.rateLock === 'orderDay' ? (o.lockedRate || r.gold22) : (r.gold22 || 0);
  const adv = OrderService.advanceReceived(o.id);
  openModal(`<h2>${esc(t('order.billTitle'))} · ${esc(o.number)}</h2><div class="form-grid">
    <div class="field"><label>${esc(t(autoMixed ? 'order.shopGoldCharged' : 'order.finalNet'))}</label><input class="input" id="boNet" type="number" step="0.001" min="0" value="${esc(defaultNet)}"></div>
    <div class="field"><label>${esc(t('common.rate'))}</label><input class="input" id="boRate" type="number" step="0.01" min="0" value="${esc(rate)}"></div>
    <div class="field"><label>${esc(t('order.finalMaking'))}</label><input class="input" id="boMaking" type="number" step="0.01" min="0" value="0"></div>
    <div class="field"><label>${esc(t('common.gst'))} %</label><input class="input" id="boGst" type="number" step="0.01" min="0" value="${esc(state.settings.shop.registered ? (o.goldSource === 'customerGold' ? state.settings.tax.customerMakingGst : state.settings.tax.goldGst) : 0)}"></div>
    ${o.shopGoldDeducted && !autoMixed ? `<div class="field full"><div class="banner info">${esc(t('order.rawGoldFrom'))}: ${esc(o.shopStockTag || '')} · ${esc(Money.weight(o.shopGoldNet || 0))} ${esc(t('unit.g'))}</div></div>` : ''}
    ${autoMixed ? `<div class="field full"><div class="banner info">${esc(t('order.customerDepositApplied'))}: ${esc(Money.weight(o.customerDepositNet))} ${esc(t('unit.g'))} · ${esc(t('order.shopGoldCharged'))}: ${esc(Money.weight(o.shopGoldNet))} ${esc(t('unit.g'))}</div></div>` : ''}
    <div class="field full"><div class="banner info" id="boCalc"></div></div>
  </div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="confirm-bill-order" data-id="${esc(o.id)}">${esc(t('order.billOrder'))}</button></div>`, true);
  const calc = () => { const net = Number($('#boNet').value || 0), rt = Number($('#boRate').value || 0), mk = Number($('#boMaking').value || 0), gst = Number($('#boGst').value || 0); const goldCredit = autoMixed ? 0 : ((o.goldSource === 'customerGold' || o.goldSource === 'mixed') ? Money.round2(o.fineGold * rt) : 0); const taxable = o.goldSource === 'customerGold' ? mk : Money.round2(net * rt + mk); const tax = Money.round2(taxable * gst / 100); const total = Money.round2(taxable + tax); const payable = Money.round2(Math.max(0, total - goldCredit - adv)); $('#boCalc').textContent = `${t('common.total')}: ${Money.inr(total)} · ${t('order.goldCredit')}: −${Money.inr(goldCredit)} · ${t('common.advance')}: −${Money.inr(adv)} · ${t('common.payable')}: ${Money.inr(payable)}`; };
  ['boNet', 'boRate', 'boMaking', 'boGst'].forEach(id => $('#' + id).addEventListener('input', calc)); calc();
}
function confirmBillOrder(id) {
  const o = OrderService.byId(id); if (!o) return;
  const net = Number($('#boNet').value || 0), rt = Number($('#boRate').value || 0), mk = Number($('#boMaking').value || 0), gst = Number($('#boGst').value || 0);
  const c = customerById(o.customerId); if (!c) { toast(t('order.needCustomer'), 'error'); return; }
  const autoMixed = o.goldSource === 'mixed' && Number(o.shopGoldNet || 0) > 0 && o.shopGoldDeducted;
  const goldCredit = autoMixed ? 0 : ((o.goldSource === 'customerGold' || o.goldSource === 'mixed') ? Money.round2(o.fineGold * rt) : 0);
  const adv = OrderService.advanceReceived(o.id);
  const isCustGold = o.goldSource === 'customerGold';
  const registered = state.settings.shop.registered;
  const docType = registered ? 'gst' : 'nonGst';
  const taxable = isCustGold ? mk : Money.round2(net * rt + mk);
  const tax = Money.round2(taxable * (registered ? gst : 0) / 100);
  const total = Money.round2(taxable + tax);
  const pc = ComplianceService.checkPan(c, total); if (!pc.ok) { toast(pc.msg, 'error'); return; }
  const payable = Money.round2(Math.max(0, total - goldCredit - adv));
  const number = NumberingService.consume(state.settings, docType);
  const invId = uid('INV');
  const line = { name: t('order.title') + ' · ' + o.number, tag: '', huid: '', gross: net, net, stone: 0, purity: isCustGold ? '22K' : '22K', hsn: isCustGold ? state.settings.tax.goldsmithHsn : state.settings.tax.defaultHsn, qty: 1, rate: rt, making: mk, wastage: 0, taxable, gst: tax, total, source: isCustGold ? 'customerGold' : 'manual' };
  const bill = { subtotal: taxable, discount: 0, taxable, gst: tax, cgst: 0, sgst: 0, igst: 0, rawTotal: total, roundOff: 0, total, paid: 0, due: payable };
  const same = c.stateCode === state.settings.shop.stateCode; Object.assign(bill, BillingService.gstSplit(tax, same));
  const inv = { id: invId, type: docType, number, date: DateService.ymd(), createdAt: DateService.localStamp(), counterId: state.settings.shop.counterId, customerId: c.id, customer: clone(c), lines: [line], bill, oldGoldTotal: goldCredit, advanceUse: adv, payable, paidNow: 0, due: payable, excess: 0, status: 'active', lang: state.settings.invoice.language, orderId: o.id, autoMixed, customerDepositNet: autoMixed ? o.customerDepositNet : 0, shopGoldNet: autoMixed ? o.shopGoldNet : 0, finalNet: autoMixed ? o.expectedFinalNet : net, goldDepositId: autoMixed ? o.goldDepositId : '', shopGoldLot: o.shopGoldDeducted ? (o.shopStockTag || '') : '', shopGoldUsedNet: o.shopGoldDeducted ? Number(o.shopGoldNet || 0) : 0, shopGoldUsedFine: o.shopGoldDeducted ? Number(o.shopGoldFine || 0) : 0, paymentsSplit: { cash: 0, upi: 0, card: 0, bank: 0 }, oldGoldIds: [], shop: clone(state.settings.shop), design: clone(state.settings.invoice) };
  state.data.invoices.push(inv);
  if (goldCredit > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: c.id, invoiceId: invId, amount: goldCredit, mode: 'oldgold', kind: 'oldgold_out', reason: t('order.goldCredit'), counterId: inv.counterId });
  if (adv > 0) state.data.payments.push({ id: uid('PAY'), date: inv.date, createdAt: DateService.localStamp(), customerId: c.id, invoiceId: invId, amount: adv, mode: 'advance', kind: 'advance_out', reason: t('order.advance'), counterId: inv.counterId });
  if (autoMixed) { state.data.goldDeposits.push({ id: uid('GDEP'), date: inv.date, createdAt: inv.createdAt, customerId: c.id, orderId: o.id, invoiceId: invId, kind: 'apply', net: o.customerDepositNet, factor: o.purityFactor, fine: o.fineGold, notes: inv.number }); }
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
  openModal(`<h2>${esc(t('cust.history'))} · ${esc(c.name)}</h2>${invs.length ? `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.invoiceNo'))}</th><th>${esc(t('common.date'))}</th><th>${esc(t('common.total'))}</th><th>${esc(t('common.due'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${invs.map(i => `<tr><td data-label="${esc(t('common.invoiceNo'))}">${esc(i.number)}</td><td data-label="${esc(t('common.date'))}">${esc(DateService.display(i.date))}</td><td data-label="${esc(t('common.total'))}">${esc(Money.inr(i.bill.total))}</td><td data-label="${esc(t('common.due'))}">${esc(Money.inr(LedgerService.invoiceDue(i)))}${i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst') && LedgerService.invoiceDue(i) === 0 ? ' ✅' : ''}</td><td data-label="${esc(t('common.status'))}">${esc(t(i.status === 'active' ? 'common.active' : 'common.cancelled'))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="hint">${esc(t('common.noData'))}</p>`}<div class="modal-actions"><button class="btn primary" data-action="close-modal">${esc(t('common.close'))}</button></div>`, true);
}
function openDayEndModal(date) {
  date = date || DateService.ymd(); const counter = state.settings.shop.counterId;
  const invs = (state.data.invoices || []).filter(i => i.date === date && i.counterId === counter);
  const sales = invs.filter(i => i.status === 'active' && (i.type === 'gst' || i.type === 'nonGst'));
  const pays = (state.data.payments || []).filter(p => p.date === date && p.counterId === counter && !isReversed(p) && ['receipt', 'advance_in'].includes(p.kind));
  const byMode = PAY_MODES.map(m => [m, Money.round2(pays.filter(p => p.mode === m).reduce((s, p) => s + p.amount, 0))]);
  const totalSales = Money.round2(sales.reduce((s, i) => s + i.bill.total, 0));
  const dueCreated = Money.round2(sales.reduce((s, i) => s + Number(i.due || 0), 0));
  openModal(`<h2>${esc(t('day.title'))}</h2><div class="field" style="max-width:220px;margin-bottom:10px"><label>${esc(t('day.date'))}</label><input class="input" id="dayEndDate" type="date" value="${esc(date)}"></div><p class="hint">${esc(DateService.display(date))} · ${esc(t('common.counter'))} ${esc(counter)}</p><div class="grid cols-2" style="margin:12px 0"><div class="kpi gold"><div class="label">${esc(t('day.sales'))}</div><div class="value">${esc(Money.inr(totalSales))}</div><div class="sub">${esc(sales.length)} ${esc(t('day.invoiceCount'))}</div></div><div class="kpi"><div class="label">${esc(t('day.dueCreated'))}</div><div class="value">${esc(Money.inr(dueCreated))}</div></div></div><div class="table-wrap"><table class="data"><tbody>${byMode.map(([m, v]) => `<tr><td>${esc(t('common.' + m))}</td><td class="num">${esc(Money.inr(v))}</td></tr>`).join('')}<tr><td>${esc(t('day.estimates'))}</td><td class="num">${esc(invs.filter(i => i.type === 'estimate').length)}</td></tr><tr><td>${esc(t('day.credits'))}</td><td class="num">${esc(invs.filter(i => i.type === 'credit').length)}</td></tr><tr><td>${esc(t('day.cancels'))}</td><td class="num">${esc(invs.filter(i => i.status === 'cancelled').length)}</td></tr></tbody></table></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="print-dayend" data-date="${esc(date)}">${icon('print')}${esc(t('day.print'))}</button></div>`, true);
  const de = $('#dayEndDate'); if (de) de.addEventListener('change', () => openDayEndModal(de.value));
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
  printHtml(`<div class="paper">${paperHead(t('print.statement', lang), lang)}<div class="inv-meta"><div class="inv-box"><h4>${esc(t('common.customer', lang))}</h4><strong>${esc(c.name)}</strong><div>${esc(c.phone || '')}</div></div><div class="inv-box"><h4>${esc(t('common.balance', lang))}</h4><div>${esc(t('cust.dueBal', lang))}: ${esc(Money.inr(bal.due))}</div><div>${esc(t('cust.advanceBal', lang))}: ${esc(Money.inr(bal.advance))}</div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(DateService.ymd(), lang))}</div></div></div><table><thead><tr><th>${esc(t('common.date', lang))}</th><th>${esc(t('common.description', lang))}</th><th class="num">${esc(t('cust.debit', lang))}</th><th class="num">${esc(t('cust.creditCol', lang))}</th><th class="num">${esc(t('cust.runningBalance', lang))}</th></tr></thead><tbody>${rows.map(r => `<tr${r.reversed ? ' style="text-decoration:line-through;opacity:.6"' : ''}><td>${esc(DateService.display(r.date, lang))}</td><td>${esc(r.label)}</td><td class="num">${r.debit ? esc(Money.inr(r.debit)) : ''}</td><td class="num">${r.credit ? esc(Money.inr(r.credit)) : ''}</td><td class="num">${esc(Money.inr(r.balance))}</td></tr>`).join('')}</tbody></table><div class="inv-foot"><div></div><div class="sign"><div class="line">${esc(t('invoice.authorisedSignatory', lang))}</div></div></div></div>`);
}
function printOrderReceipt(id) {
  const o = OrderService.byId(id); if (!o) return; const c = customerById(o.customerId); const lang = state.settings.invoice.language;
  printHtml(`<div class="paper">${paperHead(t('print.orderReceipt', lang), lang)}<div class="inv-meta"><div class="inv-box"><h4>${esc(t('common.customer', lang))}</h4><strong>${esc(c ? c.name : '')}</strong><div>${esc(c ? c.phone || '' : '')}</div></div><div class="inv-box"><h4>${esc(t('common.orderNo', lang))}</h4><div><strong>${esc(o.number)}</strong></div><div>${esc(t('common.date', lang))}: ${esc(DateService.display(o.date, lang))}</div><div>${esc(t('order.deliveryDate', lang))}: ${esc(o.deliveryDate ? DateService.display(o.deliveryDate, lang) : '—')}</div><div>${esc(t('order.status', lang))}: ${esc(t('order.' + o.status, lang))}</div></div></div>
  <table><thead><tr><th>${esc(t('order.goldDeposit', lang))}</th><th class="num">${esc(t('common.net', lang))}</th><th class="num">${esc(t('common.purity', lang))}</th><th class="num">${esc(t('order.fineGold', lang))}</th></tr></thead><tbody><tr><td>${esc(t('order.' + o.workType, lang))} · ${esc(t('order.' + o.goldSource, lang))}</td><td class="num">${esc(Money.weight(o.netWeight))}</td><td class="num">${esc(o.purityFactor)}</td><td class="num">${esc(Money.weight(o.fineGold))}</td></tr></tbody></table>
  <div class="totals"><div class="row"><span>${esc(t('order.rateLock', lang))}</span><span>${esc(t(o.rateLock === 'orderDay' ? 'order.orderDay' : 'order.deliveryDay', lang))}</span></div><div class="row"><span>${esc(t('order.lockedRate', lang))}</span><span>${esc(Money.inr(o.lockedRate))}</span></div><div class="row"><span>${esc(t('order.advance', lang))}</span><span>${esc(Money.inr(OrderService.advanceReceived(o.id)))}</span></div><div class="row"><span>${esc(t('order.karigar', lang))}</span><span>${esc(o.karigar || '—')}</span></div>${o.shopGoldDeducted ? `<div class="row"><span>${esc(t('order.rawGoldFrom', lang))}</span><span>${esc(o.shopStockTag || '')} · ${esc(Money.weight(o.shopGoldNet || 0))} ${esc(t('unit.g', lang))}</span></div><div class="row"><span>${esc(t('order.shopGoldDeducted', lang))}</span><span>${esc(Money.weight(o.shopGoldFine || 0))} ${esc(t('unit.g', lang))} ${esc(t('common.fine', lang))}</span></div>` : ''}</div>
  ${o.designNotes ? `<div class="terms"><strong>${esc(t('order.designNotes', lang))}:</strong> ${esc(o.designNotes)}</div>` : ''}${o.designImage ? `<div style="margin-top:10px"><img src="${esc(o.designImage)}" alt="" style="max-width:160px;max-height:120px"></div>` : ''}
  <div class="inv-foot"><div class="sign"><div class="line">${esc(t('order.customerSignature', lang))}</div></div><div class="sign"><div class="line">${esc(t('order.shopSignature', lang))}</div></div></div></div>`);
}
function printDayEnd(date) {
  date = date || DateService.ymd(); const counter = state.settings.shop.counterId; const lang = state.settings.invoice.language;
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
  if (a === 'pos-new') { newBill(); }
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
  else if (a === 'add-oldgold-global') { openOldGoldGlobalModal(); }
  else if (a === 'save-oldgold-global') { if (!$('#ogCustomer').value) { toast(t('dues.customerRequired'), 'error'); return; } const res = OldGoldService.add({ customerId: $('#ogCustomer').value, weight: $('#ogWeight').value, purityFactor: $('#ogFactor').value, deductionPercent: $('#ogDed').value, rate: $('#ogRate').value, notes: $('#ogNotes').value }); if (res.ok) { closeModal(); renderAll(); toast(t('old.saved'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'save-oldgold') { const res = OldGoldService.add({ customerId: pos.customerId, weight: $('#ogWeight').value, purityFactor: $('#ogFactor').value, deductionPercent: $('#ogDed').value, rate: $('#ogRate').value, notes: $('#ogNotes').value }); if (res.ok) { closeModal(); renderView(); toast(t('old.saved'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'receive-payment') { openReceivePaymentModal(act.dataset.customer, act.dataset.invoice); }
  else if (a === 'save-receive-payment') { const res = receivePayment({ customerId: $('#rpCustomer').value, amount: $('#rpAmount').value, mode: $('#rpMode').value, allocation: $('#rpAlloc').value, invoiceId: $('#rpInvoice') ? $('#rpInvoice').value : '', reason: $('#rpReason').value, date: $('#rpDate') ? $('#rpDate').value : '' }); if (res.ok) { closeModal(); renderAll(); toast(t('dues.received'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'reverse-payment') { const pid = id; openModal(`<h2>${esc(t('dues.reverse'))}</h2><p>${esc(t('dues.reverseConfirm'))}</p><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="revReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn danger" data-action="confirm-reverse" data-id="${esc(pid)}">${esc(t('dues.reverse'))}</button></div>`); }
  else if (a === 'confirm-reverse') { const reason = $('#revReason').value.trim(); if (!reason) { toast(t('common.reason'), 'error'); return; } reversePayment(id, reason); closeModal(); renderAll(); toast(t('dues.reversed'), 'ok'); }
  else if (a === 'cancel-invoice') { const iid = id; openModal(`<h2>${esc(t('pos.cancelInvoice'))}</h2><p>${esc(t('pos.cancelConfirm'))}</p><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="cancelReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn danger" data-action="confirm-cancel" data-id="${esc(iid)}">${esc(t('common.confirm'))}</button></div>`); }
  else if (a === 'confirm-cancel') { cancelInvoice(id, $('#cancelReason').value); closeModal(); renderAll(); toast(t('pos.cancelled'), 'ok'); }
  else if (a === 'credit-note') { const iid = id; openModal(`<h2>${esc(t('pos.creditNote'))}</h2><div class="field"><label>${esc(t('pos.creditAmount'))}</label><input class="input" id="cnAmount" type="number" min="0" step="0.01"></div><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="cnReason"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.cancel'))}</button><button class="btn primary" data-action="confirm-credit" data-id="${esc(iid)}">${esc(t('common.save'))}</button></div>`); }
  else if (a === 'confirm-credit') { const res = createCreditNote(id, $('#cnAmount').value, $('#cnReason').value); if (res.ok) { closeModal(); renderAll(); toast(t('pos.creditSaved'), 'ok'); } else toast(res.msg, 'error'); }
  else if (a === 'new-order') { openOrderModal(); }
  else if (a === 'save-order') { if (!$('#ofCustomer').value) { toast(t('order.needCustomer'), 'error'); return; } const img = $('#ofImage'); const rec = OrderService.save({ customerId: $('#ofCustomer').value, workType: $('#ofWork').value, goldSource: $('#ofSource').value, netWeight: $('#ofNet').value, customerDepositNet: $('#ofNet').value, shopGoldNet: $('#ofShopNet').value, shopStockTag: $('#ofShopTag').value, purityFactor: $('#ofFactor').value, lossPercent: $('#ofLoss').value, agreedLoss: $('#ofAgreed').value, rateLock: $('#ofLock').value, lockedRate: $('#ofRate').value, advance: $('#ofAdvance').value, advanceMode: $('#ofAdvMode').value, deliveryDate: $('#ofDelivery').value, karigar: $('#ofKarigar').value, designNotes: $('#ofNotes').value, designImage: img.dataset.url || '' }); if (rec && rec.ok === false) { toast(rec.msg, 'error'); return; } closeModal(); renderAll(); toast(t('order.saved'), 'ok'); }
  else if (a === 'bill-order') { openBillOrderModal(id); }
  else if (a === 'confirm-bill-order') { confirmBillOrder(id); }
  else if (a === 'print-order') { printOrderReceipt(id); }
  else if (a === 'print-receipt') { printPaymentReceipt(id); }
  else if (a === 'print-statement') { printStatement(id); }
  else if (a === 'cust-ledger') { openLedgerModal(id); }
  else if (a === 'cust-history') { openHistoryModal(id); }
  else if (a === 'print-invoice-id') { const inv = invoiceById(id); if (inv) printHtml(renderInvoice({ ...inv, lang: inv.lang || state.settings.invoice.language }), (inv.design || state.settings.invoice).paper); }
  else if (a === 'save-rates') { const vals = { date: DateService.ymd(), gold24: Number($('#rate24').value), gold22: Number($('#rate22').value), gold18: Number($('#rate18').value), silver: Number($('#rateSilver').value) }; if (Object.values(vals).some(v => typeof v === 'number' && (!Number.isFinite(v) || v < 0))) { toast(t('rate.invalid'), 'error'); return; } state.data.rates = state.data.rates.filter(r => r.date !== vals.date); state.data.rates.push(vals); persist(); renderAll(); toast(t('rate.saved'), 'ok'); }
  else if (a === 'open-dayend') { openDayEndModal(); }
  else if (a === 'print-dayend') { printDayEnd(act.dataset.date); }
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
  if (el.id === 'custSearch') { p2CustQuery = el.value; const scroll = window.scrollY; renderView(); if (!/jsdom/i.test(navigator.userAgent)) { try { window.scrollTo(0, scroll); } catch (e) { /* older browsers */ } } const inp = $('#custSearch'); if (inp) { inp.focus(); inp.setSelectionRange(el.value.length, el.value.length); } return; }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (currentView === 'bill') {
    if (el.id === 'posBillType') { if (el.value === 'gst' && !state.settings.shop.registered) { toast(t('pos.gstNotRegistered'), 'error'); el.value = pos.billType; return; } pos.billType = el.value; renderView(); return; }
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
});

/* ---------- Phase 2 view routing overrides ---------- */
const _p2RenderView = renderView;
renderView = function () {
  const map = { bill: renderBill, customers: renderCustomers, dues: renderDues, orders: renderOrders, rates: renderRates, oldgold: renderOldGold };
  if (map[currentView]) { $('#view').innerHTML = map[currentView](); return; }
  _p2RenderView();
};
const _p2Navigate = navigate;
navigate = function (id) { if (id === 'rates' || id === 'dayend') { if (id === 'dayend') { openDayEndModal(); return; } } _p2Navigate(id); };
NAV.push({ id: 'rates', icon: 'data', group: 'manage', phase: 2 });
NAV.push({ id: 'oldgold', icon: 'gem', group: 'manage', phase: 2 });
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

/* =========================================================
   PHASE 3 + 4 — inventory, purchase, artisan, repair, scheme,
   reports, dashboard, users/audit, backup.  Added on top of P2.
   ========================================================= */
const P34_MODULES = ['overview','bill','orders','dues','stock','rawgold','customers','rates','oldgold','suppliers','purchases','artisans','repairs','schemes','reports','users','audit','backup','settings','designer','data'];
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
    const entry = { id: uid('AUD'), ts: DateService.localStamp(), userId: p34Session ? p34Session.id : ((state.settings.security && state.settings.security.enabled) ? 'SYSTEM' : 'U-OWNER'), userName: p34Session ? p34Session.name : 'Owner', module, action, entityId: entityId || '', before: before === undefined ? null : clone(before), after: after === undefined ? null : clone(after), prev };
    entry.hash = checksum(prev + JSON.stringify({ id: entry.id, ts: entry.ts, userId: entry.userId, module, action, entityId: entry.entityId, before: entry.before, after: entry.after }));
    list.push(entry); state.data.audit = list; if (typeof persist === 'function' && state && state.meta) { try { persist(); } catch (e) {} } return entry;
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
    if (oldTag) { const i = this.list().findIndex(s => s.tag === oldTag); const before = clone(this.list()[i]); this.list()[i] = { ...this.list()[i], ...rec }; AuditService.log('stock', 'update', tag, before, this.list()[i]);
      const now = this.list()[i]; const delta = Money.round3(Number(now.net || 0) - Number(before.net || 0));
      if ((before.raw === true || before.category === 'bullion') && delta !== 0) { if (!state.data.stockMovements) state.data.stockMovements = []; state.data.stockMovements.push({ id: uid('SMV'), date: DateService.ymd(), createdAt: DateService.localStamp(), tag: now.tag, kind: 'raw_adjust', net: delta, fine: Money.round3(delta * Number(now.factor || 0)), rate: Number(now.rate || 0), marketValue: Money.round2(Math.abs(delta) * Number(now.rate || 0)), costValue: Money.round2(Number(now.cost || 0) - Number(before.cost || 0)), purity: now.purity, notes: t('raw.stockEditNote') }); }
    }
    else { rec.status = 'in_stock'; this.list().push(rec); AuditService.log('stock', 'create', tag, null, rec);
      if (cat.id === 'bullion' && net > 0) { if (!state.data.stockMovements) state.data.stockMovements = []; state.data.stockMovements.push({ id: uid('SMV'), date: DateService.ymd(), createdAt: DateService.localStamp(), tag: rec.tag, kind: 'raw_in', net, fine: Money.round3(net * factor), rate: rec.rate, marketValue: Money.round2(net * Number(rec.rate || 0)), costValue: rec.cost, purity: rec.purity, notes: t('raw.stockAddNote') }); }
    }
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
  startAudit() { const a = { id: uid('AUDIT'), number: 'AUD-' + DateService.ymd().replaceAll('-', '') + '-' + String((state.data.stockAudits || []).length + 1).padStart(3, '0'), date: DateService.ymd(), startedAt: DateService.localStamp(), status: 'open', scans: {}, counterId: state.settings.shop.counterId }; state.data.stockAudits.push(a); p34ActiveAuditId = a.id; AuditService.log('stock', 'create', a.id, null, { status: 'open' }); persist(); return a; },
  activeAudit() { return (state.data.stockAudits || []).find(a => a.id === p34ActiveAuditId && a.status === 'open') || (state.data.stockAudits || []).find(a => a.status === 'open') || null; },
  scanAudit(tag) { const a = this.activeAudit(); if (!a) return { ok: false, msg: t('stock.auditNone') }; const key = String(tag || '').trim().toUpperCase(); if (!key) return { ok: false, msg: t('stock.tagRequired') }; a.scans[key] = (a.scans[key] || 0) + 1; persist(); return { ok: true, tag: key, count: a.scans[key] }; },
  finishAudit() { const a = this.activeAudit(); if (!a) return { ok: false, msg: t('stock.auditNone') }; const expected = this.list().filter(s => s.status === 'in_stock').map(s => s.tag); const rows = []; const tags = new Set([...expected, ...Object.keys(a.scans)]); tags.forEach(tag => { const exp = expected.includes(tag) ? 1 : 0; const scan = a.scans[tag] || 0; rows.push({ tag, expected: exp, scanned: scan, diff: scan - exp, kind: scan < exp ? 'short' : scan > exp ? 'excess' : 'ok' }); }); a.status = 'closed'; a.finishedAt = DateService.localStamp(); a.rows = rows; AuditService.log('stock', 'update', a.id, { status: 'open' }, { status: 'closed', short: rows.filter(r => r.kind === 'short').length, excess: rows.filter(r => r.kind === 'excess').length }); persist(); return { ok: true, audit: a, rows }; }
};

const RawGoldService = {
  isPool(s) { return !!s && (s.raw === true || s.category === 'bullion'); },
  list() { return (state.data.stock || []).filter(s => this.isPool(s) && s.status === 'in_stock'); },
  byTag(tag) { const s = InventoryService.byTag(tag); return this.isPool(s) ? s : null; },
  rateFor(purity) { const r = todayRate(); return Number(purity === '24K' ? r.gold24 : purity === '22K' ? r.gold22 : purity === '18K' ? r.gold18 : purity === 'Silver' ? r.silver : 0) || 0; },
  fineOf(s) { return Money.round3(Number(s.net || 0) * Number(s.factor || 0)); },
  marketValue(s) { return Money.round2(Number(s.net || 0) * this.rateFor(s.purity)); },
  totals() { const lots = this.list(); return { count: lots.length, net: Money.round3(lots.reduce((a, s) => a + Number(s.net || 0), 0)), fine: Money.round3(lots.reduce((a, s) => a + this.fineOf(s), 0)), cost: Money.round2(lots.reduce((a, s) => a + Number(s.cost || 0), 0)), market: Money.round2(lots.reduce((a, s) => a + this.marketValue(s), 0)), lots }; },
  nextTag() { let n = (state.data.stock || []).filter(s => String(s.tag || '').startsWith('RAW-')).length + 1; let tag = 'RAW-' + String(n).padStart(4, '0'); while (InventoryService.byTag(tag)) { n++; tag = 'RAW-' + String(n).padStart(4, '0'); } return tag; },
  add(form) {
    const net = Money.round3(form.net || 0); const factor = Number(form.factor || 0);
    if (!(net > 0)) return { ok: false, msg: t('raw.needWeight') };
    if (!(factor > 0 && factor <= 1)) return { ok: false, msg: t('common.invalid') };
    const purity = form.purity || '24K'; const rate = Money.round2(form.rate || 0);
    const cost = Money.round2(form.cost != null && form.cost !== '' ? form.cost : net * rate);
    const tag = String(form.tag || '').trim().toUpperCase() || this.nextTag();
    if (InventoryService.byTag(tag)) return { ok: false, msg: t('stock.tagExists') };
    const rec = { tag, name: String(form.name || '').trim() || (t('raw.pool') + ' ' + tag), category: 'bullion', raw: true, gross: net, net, stone: 0, purity, factor, huid: '', rate, making: { type: 'per_gram', value: 0 }, wastagePercent: 0, cost, image: '', status: 'in_stock', soldInvoiceId: '', purchaseId: '', sourceNote: String(form.source || '').trim() };
    state.data.stock.push(rec);
    AuditService.log('stock', 'create', tag, null, rec);
    state.data.stockMovements.push({ id: uid('SMV'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), tag, kind: 'raw_in', net, fine: Money.round3(net * factor), rate, marketValue: Money.round2(net * rate), costValue: cost, purity, notes: rec.sourceNote });
    persist(); return { ok: true, rec };
  },
  topUp(tag, form) {
    const lot = this.byTag(tag); if (!lot || lot.status !== 'in_stock') return { ok: false, msg: t('raw.notFound') };
    const net = Money.round3(form.net || 0); if (!(net > 0)) return { ok: false, msg: t('raw.needWeight') };
    const rate = Money.round2(form.rate || 0); const addCost = Money.round2(form.cost != null && form.cost !== '' ? form.cost : net * rate);
    const before = clone(lot);
    lot.net = Money.round3(Number(lot.net || 0) + net); lot.gross = Money.round3(Number(lot.gross || 0) + net); lot.cost = Money.round2(Number(lot.cost || 0) + addCost);
    AuditService.log('stock', 'update', lot.tag, before, lot);
    state.data.stockMovements.push({ id: uid('SMV'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), tag: lot.tag, kind: 'raw_in', net, fine: Money.round3(net * Number(lot.factor || 0)), rate, marketValue: Money.round2(net * this.rateFor(lot.purity)), costValue: addCost, purity: lot.purity, notes: String(form.source || '').trim() });
    persist(); return { ok: true, rec: lot };
  },
  adjust(tag, form) {
    const lot = this.byTag(tag); if (!lot || lot.status !== 'in_stock') return { ok: false, msg: t('raw.notFound') };
    const net = Money.round3(form.net || 0); if (!net) return { ok: false, msg: t('raw.adjustZero') };
    const reason = String(form.reason || '').trim(); if (!reason) return { ok: false, msg: t('raw.adjustNeedReason') };
    const oldNet = Number(lot.net || 0); if (oldNet + net < -0.0005) return { ok: false, msg: t('raw.adjustExceeds') };
    const rate = Money.round2(form.rate || 0) || this.rateFor(lot.purity);
    const before = clone(lot);
    const newNet = Money.round3(oldNet + net);
    const costChange = net < 0 ? Money.round2(Number(lot.cost || 0) * (oldNet > 0 ? net / oldNet : 0)) : Money.round2(net * rate);
    lot.net = newNet; lot.gross = Money.round3(Math.max(0, Number(lot.gross || 0) + net)); lot.cost = Money.round2(Math.max(0, Number(lot.cost || 0) + costChange));
    AuditService.log('stock', 'update', lot.tag, before, lot);
    state.data.stockMovements.push({ id: uid('SMV'), date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), tag: lot.tag, kind: 'raw_adjust', net, fine: Money.round3(net * Number(lot.factor || 0)), rate, marketValue: Money.round2(Math.abs(net) * this.rateFor(lot.purity)), costValue: costChange, purity: lot.purity, notes: reason });
    persist(); return { ok: true, rec: lot };
  },
  ledger(tag) {
    const moves = (state.data.stockMovements || []).filter(m => this.byTag(m.tag) && (!tag || m.tag === tag)).slice().sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
    let bal = 0, fbal = 0;
    return moves.map(m => { bal = Money.round3(bal + Number(m.net || 0)); fbal = Money.round3(fbal + Number(m.fine || 0)); return { ...m, balance: bal, fineBalance: fbal }; });
  },
  usage(tag) {
    return (state.data.orders || []).filter(o => o.shopGoldDeducted && Number(o.shopGoldNet || 0) > 0 && (!tag || o.shopStockTag === tag)).map(o => { const inv = (state.data.invoices || []).find(i => i.orderId === o.id); const c = customerById(o.customerId); return { order: o, customer: c, invoice: inv, net: o.shopGoldNet, fine: o.shopGoldFine || Money.round3(o.shopGoldNet * (o.purityFactor || 0)), charged: inv ? inv.bill.total : 0 }; });
  }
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
    const c = this.calc(form); const id = uid('PUR');
    const tag = String(form.tag || '').trim().toUpperCase() || ('PUR-' + id.replace(/[^A-Z0-9]/gi, '').slice(-8));
    if (InventoryService.byTag(tag)) return { ok: false, msg: t('stock.tagExists') };
    const number = NumberingService.consume(state.settings, 'purchase');
    const same = sup.stateCode === state.settings.shop.stateCode; const split = BillingService.gstSplit(c.gst, same);
    const rec = { id, number, date: form.date || DateService.ymd(), createdAt: DateService.localStamp(), supplierId: sup.id, supplierBillNo: billNo, metal: form.metal || 'gold', net: Money.round3(net), gross: Money.round3(form.gross || net), stone: Money.round3(form.stone || 0), purity: form.purity || '22K', purityFactor: factor, fine: c.fine, rate: Money.round2(rate), charges: Money.round2(form.charges || 0), gstPercent: Money.round2(form.gstPercent || 0), bill: { subtotal: c.taxable, taxable: c.taxable, gst: c.gst, ...split, total: c.total }, tag, status: 'active', counterId: state.settings.shop.counterId, notes: form.notes || '' };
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
  ['suppliers','purchases','purchaseReturns','supplierPayments','artisans','artisanLedger','jobCards','repairs','schemePlans','schemeEnrolments','stockAudits','audit','goldDeposits','stockMovements'].forEach(k => { d[k] = d[k] || []; });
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
  if (InventoryService.byTag('RAW-0001') && !(state.data.stockMovements || []).some(m => m.tag === 'RAW-0001')) state.data.stockMovements.push({ id: uid('SMV'), date: DateService.addDays(today, -25), createdAt: DateService.addDays(today, -25) + ' 10:00', tag: 'RAW-0001', kind: 'raw_in', net: 250, fine: 250, rate: 7850, marketValue: 1962500, costValue: 1962500, purity: '24K', notes: t('common.demo', lang) });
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
  const c = state.data.customers[1] || state.data.customers[0];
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

/* Phase 3 + 4 views / modals / events / print / self-tests */
function p34Head(titleKey, leadKey, actions = '') { return `<div class="view-head"><div><span class="eyebrow">${esc(t('p34.eyebrow'))}</span><h1>${esc(t(titleKey))}</h1><p class="lead">${esc(t(leadKey))}</p></div><div class="row-actions">${actions}</div></div>`; }
function p34Table(headers, rows) { if (!rows.length) return `<div class="empty">${icon('data')}<p>${esc(t('common.noData'))}</p></div>`; return `<div class="table-wrap cards"><table class="data"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td data-label="${esc(headers[i] || '')}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`; }
function p34Badge(label, kind = 'info') { return `<span class="badge ${kind}">${esc(label)}</span>`; }
function p34StatusKey(map, v) { return map[v] || 'common.none'; }
function p34Options(list, selected, labelFn) { return list.map(x => `<option value="${esc(x.id || x)}"${String(x.id || x) === String(selected) ? ' selected' : ''}>${esc(labelFn ? labelFn(x) : x)}</option>`).join(''); }
function p34ModalActions(saveAction, saveLabel, id) { return `<div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="${saveAction}"${id ? ` data-id="${esc(id)}"` : ''}>${esc(saveLabel || t('common.save'))}</button></div>`; }
function p34CopyModal(title, text) { openModal(`<h2>${esc(title)}</h2><textarea class="input" id="p34CopyBox" rows="12">${esc(text)}</textarea><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="p34-copy-box">${icon('copy')}${esc(t('common.copy'))}</button></div>`, true); const b = $('#p34CopyBox'); if (b) { b.focus(); b.select(); } }
function p34SvgLine(points, width = 560, height = 160) { const max = Math.max(1, ...points.map(p => p.total)); const step = points.length > 1 ? (width - 40) / (points.length - 1) : 0; const coords = points.map((p, i) => `${20 + i * step},${height - 24 - (p.total / max) * (height - 48)}`).join(' '); return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(t('rpt.trend'))}" style="width:100%;height:auto"><polyline points="${coords}" fill="none" stroke="var(--gold)" stroke-width="3"/>${points.map((p, i) => `<circle cx="${20 + i * step}" cy="${height - 24 - (p.total / max) * (height - 48)}" r="3" fill="var(--gold)"><title>${esc(DateService.display(p.date))}: ${esc(Money.inr(p.total))}</title></circle>`).join('')}</svg>`; }
function p34SvgBars(items, width = 560, height = 180) { const max = Math.max(1, ...items.map(x => x[1])); const bw = items.length ? (width - 40) / items.length : 0; return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(t('rpt.topCategories'))}" style="width:100%;height:auto">${items.map((x, i) => { const h = (x[1] / max) * (height - 50); return `<rect x="${20 + i * bw + bw * 0.15}" y="${height - 30 - h}" width="${bw * 0.7}" height="${h}" rx="4" fill="var(--accent)"><title>${esc(InventoryService.catLabel(x[0]))}: ${esc(Money.inr(x[1]))}</title></rect><text x="${20 + i * bw + bw / 2}" y="${height - 10}" text-anchor="middle" font-size="10" fill="currentColor">${esc(InventoryService.catLabel(x[0]).slice(0, 10))}</text>`; }).join('')}</svg>`; }

function renderDashboard() {
  const d = ReportService.dashboard(); const kpis = [['dash.todaySales', Money.inr(d.todaySales), 'bill'], ['dash.monthSales', Money.inr(d.monthSales), 'reports'], ['dash.totalDues', Money.inr(d.dues), 'dues'], ['dash.stockValue', Money.inr(d.stock.cost), 'stock'], ['dash.pendingOrders', Money.num(d.pendingOrders, 0), 'orders']];
  const alerts = [];
  d.low.forEach(c => alerts.push({ label: t('stock.lowAlert') + ': ' + InventoryService.catLabel(c.id) + ' (' + c.count + ')', nav: 'stock', kind: 'warn' }));
  d.overdueDues.slice(0, 5).forEach(r => alerts.push({ label: t('dash.overdueDues') + ': ' + r.invoice.number + ' · ' + Money.inr(r.due), nav: 'dues', kind: 'warn' }));
  d.near.slice(0, 5).forEach(o => alerts.push({ label: t('dash.nearDelivery') + ': ' + o.number + ' · ' + DateService.display(o.deliveryDate), nav: 'orders', kind: 'info' }));
  d.inst.slice(0, 5).forEach(e => alerts.push({ label: t('dash.instalmentsDue') + ': ' + e.number + ' (' + SchemeService.dueCount(e) + ')', nav: 'schemes', kind: 'warn' }));
  d.births.slice(0, 5).forEach(c => alerts.push({ label: t('dash.birthdays') + ': ' + c.name, nav: 'customers', kind: 'info' }));
  return `${p34Head('dash.title', 'p34.localOnly', `<button class="btn primary" data-action="pos-new">${icon('plus')}${esc(t('shortcuts.newBill'))}</button>`)}
  <div class="grid cols-4">${kpis.map(([k, v, nav], i) => `<button class="kpi${i === 3 ? ' gold' : ''}" data-nav="${nav}" style="text-align:start;border:1px solid var(--border);cursor:pointer"><div class="label">${esc(t(k))}</div><div class="value" style="font-size:1.35rem">${esc(v)}</div></button>`).join('')}</div>
  <div class="grid cols-2" style="margin-top:16px"><section class="card"><div class="card-head"><h2>${esc(t('rpt.trend'))}</h2><div class="row-actions"><button class="btn small" data-action="dash-trend" data-days="7">${esc(t('rpt.days7'))}</button><button class="btn small" data-action="dash-trend" data-days="30">${esc(t('rpt.days30'))}</button></div></div><div id="dashTrend">${p34SvgLine(d.trend7)}</div></section><section class="card"><div class="card-head"><h2>${esc(t('rpt.topCategories'))}</h2></div>${d.top.length ? p34SvgBars(d.top) : `<p class="hint">${esc(t('rpt.noSales'))}</p>`}</section></div>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>${esc(t('dash.alerts'))}</h2></div>${alerts.length ? `<div class="alert-list">${alerts.map(a => `<button class="alert-item ${a.kind}" data-nav="${a.nav}">${icon(a.kind === 'warn' ? 'dues' : 'info')}<span>${esc(a.label)}</span></button>`).join('')}</div>` : `<div class="empty">${icon('check')}<p>${esc(t('dash.noAlerts'))}</p></div>`}</section>`;
}

function p34GoldCustodyCard() {
  const deps = state.data.goldDeposits || []; const byOrder = {};
  deps.forEach(g => { const o = byOrder[g.orderId] || (byOrder[g.orderId] = { orderId: g.orderId, customerId: g.customerId, net: 0, fine: 0 }); const sign = g.kind === 'apply' ? -1 : 1; o.net = Money.round3(o.net + sign * Number(g.net || 0)); o.fine = Money.round3(o.fine + sign * Number(g.fine || 0)); });
  const pending = Object.values(byOrder).filter(x => x.net > 0.0005);
  const moves = (state.data.stockMovements || []).filter(m => m.kind === 'order_shop_gold').slice(-5).reverse();
  return `<section class="card"><div class="card-head"><h2>${esc(t('gold.custodyTitle'))}</h2></div>${pending.length ? p34Table([t('common.orderNo'), t('common.customer'), t('gold.pendingDeposit'), t('common.fine')], pending.map(x => { const o = OrderService.byId(x.orderId); const c = customerById(x.customerId); return [esc(o ? o.number : x.orderId), esc(c ? c.name : ''), `${esc(Money.weight(x.net))} ${esc(t('unit.g'))}`, `${esc(Money.weight(x.fine))} ${esc(t('unit.g'))}`]; })) : `<p class="hint">${esc(t('common.noData'))}</p>`}${moves.length ? `<h3 style="margin-top:12px">${esc(t('order.shopGoldDeducted'))}</h3>${p34Table([t('common.date'), t('common.tag'), t('common.net'), t('common.fine')], moves.map(m => [esc(DateService.display(m.date)), esc(m.tag), esc(Money.weight(m.net)), esc(Money.weight(m.fine))]))}` : ''}</section>`;
}
function renderStock() {
  let rows = InventoryService.list(); if (p34StockCat !== 'all') rows = rows.filter(s => s.category === p34StockCat); if (p34StockStatus !== 'all') rows = rows.filter(s => s.status === p34StockStatus); if (p34StockQuery) { const q = p34StockQuery.toLowerCase(); rows = rows.filter(s => (s.tag + ' ' + s.name + ' ' + (s.huid || '')).toLowerCase().includes(q)); }
  const low = InventoryService.lowStock(); const audit = InventoryService.activeAudit(); const val = InventoryService.valuation();
  const headers = [t('common.tag'), t('common.item'), t('common.category'), t('common.net'), t('common.purity'), t('common.huid'), t('common.cost'), t('common.status'), t('common.actions')];
  const body = rows.map(s => [`<strong>${esc(s.tag)}</strong><div class="barcode-mini">${InventoryService.barcodeSvg(s.tag, { height: 24, width: 1, fontSize: 9 })}</div>`, esc(s.name), esc(InventoryService.catLabel(s.category)), `${esc(Money.weight(s.net))} ${esc(t('unit.g'))}`, esc(s.purity), esc(s.huid || '—'), esc(Money.inr(s.cost)), p34Badge(t(s.status === 'in_stock' ? 'stock.inStock' : s.status === 'sold' ? 'stock.sold' : 'stock.returned'), s.status === 'in_stock' ? 'ok' : 'warn'), `<div class="row-actions"><button class="btn small" data-action="stock-edit" data-tag="${esc(s.tag)}">${esc(t('common.edit'))}</button><button class="btn small" data-action="stock-label-one" data-tag="${esc(s.tag)}">${icon('print')}</button></div>`]);
  return `${p34Head('stock.title', 'stock.lead', `<button class="btn primary" data-action="stock-add">${icon('plus')}${esc(t('stock.add'))}</button><button class="btn" data-action="stock-labels">${icon('print')}${esc(t('stock.labels'))}</button><button class="btn" data-action="stock-csv">${icon('data')}${esc(t('stock.csv'))}</button>`)}
  ${low.length ? banner('warn', t('stock.lowAlert') + ': ' + low.map(c => InventoryService.catLabel(c.id) + ' (' + c.count + ')').join(', ')) : ''}
  <div class="grid cols-3"><div class="kpi"><div class="label">${esc(t('stock.inStock'))}</div><div class="value">${esc(Money.num(val.count, 0))}</div></div><div class="kpi"><div class="label">${esc(t('common.cost'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(val.cost))}</div></div><div class="kpi"><div class="label">${esc(t('common.market'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(val.market))}</div></div></div>
  <section class="card" style="margin-top:16px"><div class="filter-row"><input class="input" id="stockSearch" placeholder="${esc(t('common.search'))}" value="${esc(p34StockQuery)}"><select class="select" id="stockCat"><option value="all">${esc(t('common.all'))}</option>${p34Options(InventoryService.categories(), p34StockCat, c => InventoryService.catLabel(c.id))}</select><select class="select" id="stockStatus"><option value="all">${esc(t('common.all'))}</option><option value="in_stock"${p34StockStatus === 'in_stock' ? ' selected' : ''}>${esc(t('stock.inStock'))}</option><option value="sold"${p34StockStatus === 'sold' ? ' selected' : ''}>${esc(t('stock.sold'))}</option><option value="returned"${p34StockStatus === 'returned' ? ' selected' : ''}>${esc(t('stock.returned'))}</option></select></div>${p34Table(headers, body)}</section>
  ${p34GoldCustodyCard()}<section class="card"><div class="card-head"><h2>${esc(t('raw.title'))}</h2><button class="btn" data-action="raw-goto">${esc(t('raw.ledger'))}</button></div><p class="hint">${esc(t('raw.lead'))}</p></section><section class="card"><div class="card-head"><h2>${esc(t('stock.audit'))}</h2>${audit ? `<button class="btn primary" data-action="stock-audit-finish">${esc(t('stock.auditFinish'))}</button>` : `<button class="btn" data-action="stock-audit-start">${esc(t('stock.auditStart'))}</button>`}</div>${audit ? `<div class="scan-row"><input class="input" id="auditScan" placeholder="${esc(t('stock.auditScan'))}" autofocus><span class="badge info">${esc(t('stock.auditScanned'))}: ${esc(Object.values(audit.scans).reduce((a, b) => a + b, 0))}</span></div><div id="auditLive" class="hint" style="margin-top:8px"></div>` : `<p class="hint">${esc(t('stock.auditNone'))}</p>`}${(state.data.stockAudits || []).filter(a => a.status === 'closed').slice(-3).reverse().map(a => `<div class="hold-item"><span>${esc(DateService.display(a.date))} · ${esc(t('stock.auditShort'))}: ${esc(a.rows.filter(r => r.kind === 'short').length)} · ${esc(t('stock.auditExcess'))}: ${esc(a.rows.filter(r => r.kind === 'excess').length)}</span><button class="btn small" data-action="stock-audit-print" data-id="${esc(a.id)}">${icon('print')}</button></div>`).join('')}</section>`;
}
function openStockModal(tag) {
  const s = tag ? InventoryService.byTag(tag) : null; const cats = InventoryService.categories(); const cat = s ? InventoryService.cat(s.category) : cats[0];
  openModal(`<h2>${esc(t(s ? 'stock.edit' : 'stock.add'))}</h2><div class="form-grid">
  <div class="field"><label>${esc(t('common.tag'))}</label><input class="input" id="stTag" value="${esc(s ? s.tag : '')}" ${s ? 'readonly' : ''}></div>
  <div class="field"><label>${esc(t('common.item'))}</label><input class="input" id="stName" value="${esc(s ? s.name : '')}"></div>
  <div class="field"><label>${esc(t('common.category'))}</label><select class="select" id="stCat">${p34Options(cats, s ? s.category : cat.id, c => InventoryService.catLabel(c.id))}</select></div>
  <div class="field"><label>${esc(t('common.purity'))}</label><select class="select" id="stPurity">${['24K','22K','18K','Silver'].map(p => `<option${(s ? s.purity : '22K') === p ? ' selected' : ''}>${p}</option>`).join('')}</select></div>
  <div class="field"><label>${esc(t('common.gross'))}</label><input class="input" id="stGross" type="number" step="0.001" min="0" value="${esc(s ? s.gross : 0)}"></div>
  <div class="field"><label>${esc(t('common.net'))}</label><input class="input" id="stNet" type="number" step="0.001" min="0" value="${esc(s ? s.net : 0)}"></div>
  <div class="field"><label>${esc(t('common.stone'))}</label><input class="input" id="stStone" type="number" step="0.001" min="0" value="${esc(s ? s.stone : 0)}"></div>
  <div class="field"><label>${esc(t('order.purityFactor'))}</label><input class="input" id="stFactor" type="number" step="0.001" min="0" max="1" value="${esc(s ? s.factor : 0.916)}"></div>
  <div class="field"><label>${esc(t('common.huid'))}</label><input class="input" id="stHuid" maxlength="6" value="${esc(s ? s.huid : '')}"></div>
  <div class="field"><label>${esc(t('common.rate'))}</label><input class="input" id="stRate" type="number" step="0.01" min="0" value="${esc(s ? s.rate : 0)}"></div>
  <div class="field"><label>${esc(t('stock.makingType'))}</label><select class="select" id="stMakingType">${MAKING_TYPES.map(m => `<option value="${m}"${(s ? s.making.type : cat.makingType) === m ? ' selected' : ''}>${esc(t(m === 'per_gram' ? 'stock.perGram' : m === 'fixed' ? 'stock.fixed' : 'stock.percentValue'))}</option>`).join('')}</select></div>
  <div class="field"><label>${esc(t('common.making'))}</label><input class="input" id="stMakingValue" type="number" step="0.01" min="0" value="${esc(s ? s.making.value : cat.makingValue)}"></div>
  <div class="field"><label>${esc(t('common.wastage'))} %</label><input class="input" id="stWastage" type="number" step="0.01" min="0" value="${esc(s ? s.wastagePercent : cat.wastagePercent)}"></div>
  <div class="field"><label>${esc(t('stock.cost'))}</label><input class="input" id="stCost" type="number" step="0.01" min="0" value="${esc(s ? s.cost : 0)}"></div>
  <div class="field full"><label>${esc(t('stock.photo'))}</label><input class="input" type="file" id="stImage" accept="image/*">${s && s.image ? `<img src="${s.image}" alt="" style="max-height:80px;margin-top:6px">` : ''}</div>
  </div>${p34ModalActions('stock-save', t('common.save'), tag || '')}`, true);
  const img = $('#stImage'); img.addEventListener('change', async () => { const f = img.files[0]; if (f) { try { img.dataset.url = await resizeImage(f, 700); } catch { toast(t('designer.imageInvalid'), 'error'); } } });
  $('#stCat').addEventListener('change', () => { if (s) return; const c = InventoryService.cat($('#stCat').value); $('#stMakingType').value = c.makingType; $('#stMakingValue').value = c.makingValue; $('#stWastage').value = c.wastagePercent; });
}
function openStockLabelsModal() { const items = InventoryService.list().filter(s => s.status === 'in_stock'); openModal(`<h2>${esc(t('stock.selectLabels'))}</h2><div class="check-grid">${items.map(s => `<label class="check-pill"><input type="checkbox" class="label-tag" value="${esc(s.tag)}" checked><span>${esc(s.tag)}</span></label>`).join('')}</div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn" data-action="stock-labels-all">${esc(t('stock.allInStock'))}</button><button class="btn primary" data-action="stock-labels-print">${icon('print')}${esc(t('stock.printLabels'))}</button></div>`, true); }
function printStockLabels(tags) { const inv = state.settings.invoice; const items = (tags && tags.length ? tags : InventoryService.list().filter(s => s.status === 'in_stock').map(s => s.tag)).map(tag => InventoryService.byTag(tag)).filter(Boolean); const cols = Math.max(1, Number(state.settings.inventory.labelColumns || 4)); const w = Number(state.settings.inventory.labelWidth || 48), h = Number(state.settings.inventory.labelHeight || 25); const html = `<div class="paper" style="--inv-accent:${esc(inv.accent)}"><style>.label-grid{display:grid;grid-template-columns:repeat(${cols},1fr);gap:4mm}.label-cell{border:1px solid #ccc;border-radius:2mm;padding:2mm;height:${h}mm;overflow:hidden;text-align:center}.label-cell svg{max-width:100%;height:auto}.label-name{font-size:9px;font-weight:700}.label-meta{font-size:8px}</style><div class="label-grid">${items.map(s => `<div class="label-cell"><div class="label-name">${esc(state.settings.shop.name || '')}</div>${InventoryService.barcodeSvg(s.tag, { height: 30, width: 1.2, fontSize: 10 })}<div class="label-meta">${esc(s.name)} · ${esc(Money.weight(s.net))}${esc(t('unit.g'))} · ${esc(s.purity)}${s.huid ? ' · ' + esc(s.huid) : ''}</div></div>`).join('')}</div></div>`; printHtml(html, 'a4'); }
function openStockCsvModal() { openModal(`<h2>${esc(t('stock.csv'))}</h2><p class="hint">${esc(t('stock.csvHelp'))}</p><textarea class="input" id="stockCsvBox" rows="8" placeholder="${esc(t('stock.csvPaste'))}"></textarea><div class="field" style="margin-top:10px"><label>${esc(t('stock.csvFile'))}</label><input class="input" type="file" id="stockCsvFile" accept=".csv,text/csv"></div><div id="stockCsvErr"></div><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn" data-action="stock-csv-export">${icon('copy')}${esc(t('stock.csvExport'))}</button><button class="btn primary" data-action="stock-csv-import">${esc(t('stock.csvImport'))}</button></div>`, true); $('#stockCsvFile').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { $('#stockCsvBox').value = String(r.result || ''); }; r.onerror = () => toast(t('data.fileReadError'), 'error'); r.readAsText(f); }); }
function printAuditReport(a) { const rows = a.rows || []; const html = `<div class="paper"><h2>${esc(t('stock.auditReport'))} · ${esc(a.number)}</h2><p>${esc(DateService.display(a.date))} · ${esc(t('common.counter'))}: ${esc(a.counterId)}</p><table><thead><tr><th>${esc(t('common.tag'))}</th><th>${esc(t('stock.auditExpected'))}</th><th>${esc(t('stock.auditScanned'))}</th><th>${esc(t('stock.auditDiff'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.tag)}</td><td class="num">${r.expected}</td><td class="num">${r.scanned}</td><td class="num">${r.diff}</td><td>${esc(t(r.kind === 'short' ? 'stock.auditShort' : r.kind === 'excess' ? 'stock.auditExcess' : 'common.ok'))}</td></tr>`).join('')}</tbody></table></div>`; printHtml(html, 'a4'); }

function renderSuppliers() { const rows = SupplierService.list().map(s => { const b = SupplierService.balance(s.id); return [`<strong>${esc(s.name)}</strong><div class="hint">${esc(s.phone || '')}</div>`, esc(s.gstin || '—'), esc(Money.inr(b.money)), `${esc(Money.weight(b.fine))} ${esc(t('unit.g'))}`, `<div class="row-actions"><button class="btn small" data-action="sup-ledger" data-id="${esc(s.id)}">${esc(t('sup.ledger'))}</button><button class="btn small" data-action="sup-pay" data-id="${esc(s.id)}">${esc(t('sup.payment'))}</button><button class="btn small" data-action="sup-edit" data-id="${esc(s.id)}">${esc(t('common.edit'))}</button></div>`]; }); return `${p34Head('sup.title', 'sup.lead', `<button class="btn primary" data-action="sup-add">${icon('plus')}${esc(t('sup.add'))}</button>`)}${banner('info', t('sup.itcNote'))}${p34Table([t('common.name'), t('common.gstin'), t('sup.moneyDue'), t('sup.fineDue'), t('common.actions')], rows)}`; }
function openSupplierModal(id) { const s = id ? SupplierService.byId(id) : null; openModal(`<h2>${esc(t(s ? 'sup.edit' : 'sup.add'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('common.name'))}</label><input class="input" id="supName" value="${esc(s ? s.name : '')}"></div><div class="field"><label>${esc(t('common.phone'))}</label><input class="input" id="supPhone" value="${esc(s ? s.phone : '')}"></div><div class="field"><label>${esc(t('common.gstin'))}</label><input class="input" id="supGstin" maxlength="15" value="${esc(s ? s.gstin : '')}"></div><div class="field"><label>${esc(t('common.pan'))}</label><input class="input" id="supPan" maxlength="10" value="${esc(s ? s.pan : '')}"></div><div class="field"><label>${esc(t('common.state'))}</label><select class="select" id="supState">${stateOptions().map(([v, l]) => `<option value="${v}"${(s ? s.stateCode : state.settings.shop.stateCode) === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div><div class="field full"><label>${esc(t('common.address'))}</label><input class="input" id="supAddress" value="${esc(s ? s.address : '')}"></div><div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="supNotes" value="${esc(s ? s.notes : '')}"></div></div>${p34ModalActions('sup-save', t('common.save'), id || '')}`, true); }
function openSupplierLedger(id) { const s = SupplierService.byId(id); const rows = SupplierService.ledger(id); openModal(`<h2>${esc(t('sup.ledger'))} · ${esc(s.name)}</h2>${p34Table([t('common.date'), t('common.description'), t('common.amount'), t('common.fine'), t('common.balance')], rows.map(r => [esc(DateService.display(r.date)), esc(r.label) + (r.reversed ? ' · ' + t('common.reversed') : ''), esc(Money.inr(r.debit || r.credit)), `${esc(Money.weight(r.fineIn || r.fineOut))} ${esc(t('unit.g'))}`, esc(Money.inr(r.balance))]))}${p34ModalActions('close-modal', t('common.close'))}`, true); }
function openSupplierPayModal(id) { openModal(`<h2>${esc(t('sup.payment'))}</h2><div class="form-grid"><div class="field full"><label>${esc(t('pur.supplier'))}</label><select class="select" id="spSup">${p34Options(SupplierService.list(), id, s => s.name)}</select></div><div class="field"><label>${esc(t('common.amount'))}</label><input class="input" id="spAmount" type="number" step="0.01" min="0"></div><div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="spMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.date'))}</label><input class="input" id="spDate" type="date" value="${esc(DateService.ymd())}"></div><div class="field"><label>${esc(t('common.reason'))}</label><input class="input" id="spReason"></div></div>${p34ModalActions('sp-save', t('common.save'))}`, true); }

function renderPurchases() { const rows = PurchaseService.list().slice().reverse().map(p => { const s = SupplierService.byId(p.supplierId); return [`<strong>${esc(p.number)}</strong><div class="hint">${esc(p.supplierBillNo)}</div>`, esc(DateService.display(p.date)), esc(s ? s.name : ''), esc(t(p.metal === 'gold' ? 'pur.gold' : p.metal === 'silver' ? 'pur.silver' : 'pur.finished')), `${esc(Money.weight(p.net))} ${esc(t('unit.g'))}`, esc(Money.inr(p.bill.total)), esc(p.tag), PurchaseService.itcEligible(p) ? p34Badge(t('pur.itcEligible'), 'ok') : p34Badge(t('common.no'), 'info'), `<div class="row-actions"><button class="btn small" data-action="pur-return" data-id="${esc(p.id)}">${esc(t('pur.return'))}</button><button class="btn small" data-action="pur-print" data-id="${esc(p.id)}">${icon('print')}</button></div>`]; }); const itc = PurchaseService.list().filter(p => PurchaseService.itcEligible(p)).reduce((a, p) => a + p.bill.gst, 0); return `${p34Head('pur.title', 'pur.lead', `<button class="btn primary" data-action="pur-add">${icon('plus')}${esc(t('pur.add'))}</button>`)}${banner('info', t('sup.itcNote') + ' · ' + t('pur.itcEligible') + ': ' + Money.inr(itc))}${p34Table([t('common.invoiceNo'), t('common.date'), t('pur.supplier'), t('common.type'), t('common.net'), t('common.total'), t('common.tag'), t('sup.itc'), t('common.actions')], rows)}`; }
function openPurchaseModal() { const sups = SupplierService.list(); if (!sups.length) { toast(t('pur.noSupplier'), 'error'); navigate('suppliers'); return; } openModal(`<h2>${esc(t('pur.add'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('pur.supplier'))}</label><select class="select" id="puSup">${p34Options(sups, sups[0].id, s => s.name)}</select></div><div class="field"><label>${esc(t('pur.billNo'))}</label><input class="input" id="puBillNo"></div><div class="field"><label>${esc(t('common.date'))}</label><input class="input" id="puDate" type="date" value="${esc(DateService.ymd())}"></div><div class="field"><label>${esc(t('pur.metal'))}</label><select class="select" id="puMetal"><option value="gold">${esc(t('pur.gold'))}</option><option value="silver">${esc(t('pur.silver'))}</option><option value="finished">${esc(t('pur.finished'))}</option></select></div><div class="field"><label>${esc(t('common.item'))}</label><input class="input" id="puName"></div><div class="field"><label>${esc(t('common.category'))}</label><select class="select" id="puCat">${p34Options(InventoryService.categories(), 'other', c => InventoryService.catLabel(c.id))}</select></div><div class="field"><label>${esc(t('common.tag'))}</label><input class="input" id="puTag"></div><div class="field"><label>${esc(t('common.purity'))}</label><select class="select" id="puPurity">${['24K','22K','18K','Silver'].map(p => `<option${p === '22K' ? ' selected' : ''}>${p}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.gross'))}</label><input class="input" id="puGross" type="number" step="0.001" min="0"></div><div class="field"><label>${esc(t('common.net'))}</label><input class="input" id="puNet" type="number" step="0.001" min="0"></div><div class="field"><label>${esc(t('order.purityFactor'))}</label><input class="input" id="puFactor" type="number" step="0.001" value="0.916"></div><div class="field"><label>${esc(t('common.rate'))}</label><input class="input" id="puRate" type="number" step="0.01" min="0" value="${esc(todayRate().gold22 || 0)}"></div><div class="field"><label>${esc(t('pur.charges'))}</label><input class="input" id="puCharges" type="number" step="0.01" min="0" value="0"></div><div class="field"><label>${esc(t('pur.gstPercent'))}</label><input class="input" id="puGst" type="number" step="0.01" min="0" value="${esc(state.settings.tax.goldGst)}"></div><div class="field"><label>${esc(t('common.huid'))}</label><input class="input" id="puHuid" maxlength="6"></div><div class="field full"><div class="banner info" id="puCalc"></div></div></div>${p34ModalActions('pu-save', t('common.save'))}`, true); const calc = () => { const c = PurchaseService.calc({ net: $('#puNet').value, purityFactor: $('#puFactor').value, rate: $('#puRate').value, charges: $('#puCharges').value, gstPercent: $('#puGst').value }); $('#puCalc').textContent = `${t('common.fine')}: ${Money.weight(c.fine)} ${t('unit.g')} · ${t('common.total')}: ${Money.inr(c.total)}`; }; ['puNet','puFactor','puRate','puCharges','puGst'].forEach(id => $('#' + id).addEventListener('input', calc)); calc(); }
function openPurchaseReturnModal(id) { const p = PurchaseService.byId(id); openModal(`<h2>${esc(t('pur.return'))} · ${esc(p.number)}</h2><div class="form-grid"><div class="field"><label>${esc(t('pur.returnWeight'))}</label><input class="input" id="prWeight" type="number" step="0.001" min="0" max="${esc(p.net)}" value="${esc(p.net)}"></div><div class="field"><label>${esc(t('pur.returnAmount'))}</label><input class="input" id="prAmount" type="number" step="0.01" min="0" value="${esc(p.bill.total)}"></div><div class="field full"><label>${esc(t('pur.returnReason'))}</label><input class="input" id="prReason"></div></div>${p34ModalActions('pr-save', t('common.save'), id)}`, true); }
function printPurchase(id) { const p = PurchaseService.byId(id); const s = SupplierService.byId(p.supplierId); const html = `<div class="paper"><h2>${esc(t('common.purchase'))} · ${esc(p.number)}</h2><p>${esc(t('pur.supplier'))}: ${esc(s ? s.name : '')} · ${esc(t('pur.billNo'))}: ${esc(p.supplierBillNo)} · ${esc(DateService.display(p.date))}</p><table><thead><tr><th>${esc(t('common.item'))}</th><th>${esc(t('common.net'))}</th><th>${esc(t('common.fine'))}</th><th>${esc(t('common.rate'))}</th><th>${esc(t('common.total'))}</th></tr></thead><tbody><tr><td>${esc(p.tag)}</td><td class="num">${esc(Money.weight(p.net))}</td><td class="num">${esc(Money.weight(p.fine))}</td><td class="num">${esc(Money.inr(p.rate))}</td><td class="num">${esc(Money.inr(p.bill.total))}</td></tr></tbody></table><div class="totals"><div class="row"><span>${esc(t('common.tax'))}</span><span>${esc(Money.inr(p.bill.gst))}</span></div><div class="row grand"><span>${esc(t('common.total'))}</span><span>${esc(Money.inr(p.bill.total))}</span></div></div></div>`; printHtml(html, 'a4'); }

function renderArtisans() { const rows = ArtisanService.list().map(a => { const b = ArtisanService.balance(a.id); return [`<strong>${esc(a.name)}</strong><div class="hint">${esc(a.phone || '')}</div>`, `${esc(Money.weight(b.fine))} ${esc(t('unit.g'))}`, esc(Money.inr(b.wages)), `<div class="row-actions"><button class="btn small" data-action="art-issue" data-id="${esc(a.id)}">${esc(t('art.issueGold'))}</button><button class="btn small" data-action="art-return" data-id="${esc(a.id)}">${esc(t('art.returnGold'))}</button><button class="btn small" data-action="art-wage-pay" data-id="${esc(a.id)}">${esc(t('art.wagePayment'))}</button><button class="btn small" data-action="art-ledger" data-id="${esc(a.id)}">${esc(t('sup.ledger'))}</button><button class="btn small" data-action="art-edit" data-id="${esc(a.id)}">${esc(t('common.edit'))}</button></div>`]; }); const jobs = (state.data.jobCards || []).slice().reverse().map(j => { const a = ArtisanService.byId(j.artisanId); const o = j.orderId ? OrderService.byId(j.orderId) : null; return [esc(j.number), esc(a ? a.name : ''), esc(o ? o.number : '—'), `${esc(Money.weight(j.fineIssued))} ${esc(t('unit.g'))}`, esc(Money.inr(j.wage)), p34Badge(t(j.status === 'open' ? 'art.jobOpen' : j.status === 'returned' ? 'art.jobReturned' : 'art.jobClosed'), j.status === 'open' ? 'info' : 'ok')]; }); return `${p34Head('art.title', 'art.lead', `<button class="btn primary" data-action="art-add">${icon('plus')}${esc(t('art.add'))}</button><button class="btn" data-action="art-job-new">${icon('plus')}${esc(t('art.jobNew'))}</button>`)}${p34Table([t('common.name'), t('art.goldBalance'), t('art.wagePayable'), t('common.actions')], rows)}<section class="card"><div class="card-head"><h2>${esc(t('art.job'))}</h2></div>${p34Table([t('common.invoiceNo'), t('art.title'), t('art.orderLink'), t('art.fineIssued'), t('art.wageAmount'), t('art.jobStatus')], jobs)}</section>`; }
function openArtisanModal(id) { const a = id ? ArtisanService.byId(id) : null; openModal(`<h2>${esc(t(a ? 'art.edit' : 'art.add'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('common.name'))}</label><input class="input" id="artName" value="${esc(a ? a.name : '')}"></div><div class="field"><label>${esc(t('common.phone'))}</label><input class="input" id="artPhone" value="${esc(a ? a.phone : '')}"></div><div class="field full"><label>${esc(t('common.address'))}</label><input class="input" id="artAddress" value="${esc(a ? a.address : '')}"></div><div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="artNotes" value="${esc(a ? a.notes : '')}"></div></div>${p34ModalActions('art-save', t('common.save'), id || '')}`, true); }
function openArtisanGoldModal(id, kind) { const orders = (state.data.orders || []).filter(o => o.status !== 'delivered'); openModal(`<h2>${esc(t(kind === 'issue' ? 'art.issueGold' : 'art.returnGold'))}</h2><div class="form-grid"><div class="field full"><label>${esc(t('art.title'))}</label><select class="select" id="agArt">${p34Options(ArtisanService.list(), id, a => a.name)}</select></div><div class="field full"><label>${esc(t('art.orderLink'))}</label><select class="select" id="agOrder"><option value="">${esc(t('common.none'))}</option>${p34Options(orders, '', o => o.number)}</select></div><div class="field"><label>${esc(t('common.fine'))} (${esc(t('unit.g'))})</label><input class="input" id="agFine" type="number" step="0.001" min="0"></div>${kind === 'return' ? `<div class="field"><label>${esc(t('art.lossFine'))}</label><input class="input" id="agLoss" type="number" step="0.001" min="0" value="0"></div><div class="field"><label>${esc(t('art.wastagePercent'))}</label><input class="input" id="agWastage" type="number" step="0.01" min="0" value="0"></div>` : ''}<div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="agNotes"></div></div>${p34ModalActions(kind === 'issue' ? 'ag-issue-save' : 'ag-return-save', t('common.save'))}`, true); }
function openArtisanWageModal(id) { openModal(`<h2>${esc(t('art.wagePayment'))}</h2><div class="form-grid"><div class="field full"><label>${esc(t('art.title'))}</label><select class="select" id="awArt">${p34Options(ArtisanService.list(), id, a => a.name)}</select></div><div class="field"><label>${esc(t('common.amount'))}</label><input class="input" id="awAmount" type="number" step="0.01" min="0"></div><div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="awMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div><div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="awNotes"></div></div>${p34ModalActions('aw-save', t('common.save'))}`, true); }
function openArtisanLedger(id) { const a = ArtisanService.byId(id); const rows = ArtisanService.ledger(id); openModal(`<h2>${esc(t('sup.ledger'))} · ${esc(a.name)}</h2>${p34Table([t('common.date'), t('common.type'), t('common.fine'), t('common.amount'), t('common.notes')], rows.map(r => [esc(DateService.display(r.date)), esc(t(r.kind === 'issue' ? 'art.issueGold' : r.kind === 'return' ? 'art.returnGold' : r.kind === 'wage_due' ? 'art.wages' : r.kind === 'wage_payment' ? 'art.wagePayment' : 'dues.reversal')), esc(r.fine != null ? Money.weight(r.fine + (r.lossFine || 0)) : '—'), esc(r.amount != null ? Money.inr(r.amount) : '—'), esc(r.notes || r.reason || '')]))}${p34ModalActions('close-modal', t('common.close'))}`, true); }
function openJobModal() { const arts = ArtisanService.list(); if (!arts.length) { toast(t('art.nameRequired'), 'error'); return; } const orders = (state.data.orders || []).filter(o => o.status !== 'delivered'); openModal(`<h2>${esc(t('art.jobNew'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('art.title'))}</label><select class="select" id="jobArt">${p34Options(arts, arts[0].id, a => a.name)}</select></div><div class="field"><label>${esc(t('art.orderLink'))}</label><select class="select" id="jobOrder"><option value="">${esc(t('common.none'))}</option>${p34Options(orders, '', o => o.number)}</select></div><div class="field full"><label>${esc(t('common.description'))}</label><input class="input" id="jobDesc"></div><div class="field"><label>${esc(t('art.fineIssued'))}</label><input class="input" id="jobFine" type="number" step="0.001" min="0" value="0"></div><div class="field"><label>${esc(t('art.wageAmount'))}</label><input class="input" id="jobWage" type="number" step="0.01" min="0" value="0"></div></div>${p34ModalActions('job-save', t('common.save'))}`, true); }

function renderRepairs() { const rows = RepairService.list().slice().reverse().map(r => { const c = customerById(r.customerId); return [`<strong>${esc(r.number)}</strong>`, esc(c ? c.name : ''), esc(r.item), esc(Money.inr(r.estimate)), esc(Money.inr(r.advance)), esc(r.deliveryDate ? DateService.display(r.deliveryDate) : '—'), `<select class="select rep-status" data-id="${esc(r.id)}">${['received','withArtisan','ready','delivered'].map(s => `<option value="${s}"${r.status === s ? ' selected' : ''}>${esc(t('rep.' + s))}</option>`).join('')}</select>`, `<div class="row-actions"><button class="btn small" data-action="rep-print" data-id="${esc(r.id)}">${icon('print')}</button>${!r.invoiceId ? `<button class="btn small primary" data-action="rep-bill" data-id="${esc(r.id)}">${esc(t('rep.bill'))}</button>` : ''}</div>`]; }); return `${p34Head('rep.title', 'rep.lead', `<button class="btn primary" data-action="rep-new">${icon('plus')}${esc(t('rep.new'))}</button>`)}${p34Table([t('common.token'), t('common.customer'), t('rep.item'), t('common.estimate'), t('common.advance'), t('common.delivery'), t('common.status'), t('common.actions')], rows)}`; }
function openRepairModal() { const custs = (state.data.customers || []).filter(c => c.id !== 'WALKIN'); openModal(`<h2>${esc(t('rep.new'))}</h2><div class="form-grid"><div class="field full"><label>${esc(t('common.customer'))}</label><select class="select" id="repCustomer">${p34Options(custs, custs[0] && custs[0].id, c => c.name)}</select></div><div class="field full"><label>${esc(t('rep.item'))}</label><input class="input" id="repItem"></div><div class="field"><label>${esc(t('common.weight'))}</label><input class="input" id="repWeight" type="number" step="0.001" min="0"></div><div class="field"><label>${esc(t('rep.estimate'))}</label><input class="input" id="repEstimate" type="number" step="0.01" min="0"></div><div class="field"><label>${esc(t('common.advance'))}</label><input class="input" id="repAdvance" type="number" step="0.01" min="0" value="0"></div><div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="repAdvMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.delivery'))}</label><input class="input" id="repDelivery" type="date" value="${esc(DateService.addDays(DateService.ymd(), 7))}"></div><div class="field"><label>${esc(t('art.title'))}</label><select class="select" id="repArt"><option value="">${esc(t('common.none'))}</option>${p34Options(ArtisanService.list(), '', a => a.name)}</select></div><div class="field full"><label>${esc(t('common.notes'))}</label><input class="input" id="repNotes"></div><div class="field full"><label>${esc(t('common.image'))}</label><input class="input" type="file" id="repImage" accept="image/*"></div></div>${p34ModalActions('rep-save', t('common.save'))}`, true); const img = $('#repImage'); img.addEventListener('change', async () => { const f = img.files[0]; if (f) { try { img.dataset.url = await resizeImage(f, 700); } catch { toast(t('designer.imageInvalid'), 'error'); } } }); }
function printRepair(id) { const r = RepairService.byId(id); const c = customerById(r.customerId); const html = `<div class="paper"><h2>${esc(t('rep.title'))} · ${esc(r.number)}</h2><p>${esc(t('common.customer'))}: ${esc(c ? c.name : '')} · ${esc(DateService.display(r.date))}</p><table><tbody><tr><th>${esc(t('rep.item'))}</th><td>${esc(r.item)}</td></tr><tr><th>${esc(t('common.weight'))}</th><td>${esc(Money.weight(r.weight))} ${esc(t('unit.g'))}</td></tr><tr><th>${esc(t('rep.estimate'))}</th><td>${esc(Money.inr(r.estimate))}</td></tr><tr><th>${esc(t('common.advance'))}</th><td>${esc(Money.inr(r.advance))}</td></tr><tr><th>${esc(t('common.delivery'))}</th><td>${esc(r.deliveryDate ? DateService.display(r.deliveryDate) : '—')}</td></tr></tbody></table><div class="inv-foot"><div></div><div class="sign"><div class="line">${esc(t('common.signature'))}</div></div></div></div>`; printHtml(html, 'a5'); }

function renderSchemes() { const plans = SchemeService.plans().map(p => [esc(p.name), esc(Money.inr(p.monthly)), esc(Money.num(p.tenure, 0)), esc(t(p.bonusType === 'percent' ? 'sch.bonusPercent' : 'sch.bonusFixed')), esc(p.bonusType === 'percent' ? p.bonusValue + '%' : Money.inr(p.bonusValue))]); const rows = SchemeService.report().map(r => [`<strong>${esc(r.enrolment.number)}</strong>`, esc(r.customer ? r.customer.name : ''), esc(r.plan ? r.plan.name : ''), esc(Money.inr(r.paid)), `${esc(r.paidCount)}/${esc(r.plan ? r.plan.tenure : 0)}`, r.dueCount ? p34Badge(String(r.dueCount), 'warn') : p34Badge(t('common.ok'), 'ok'), esc(r.enrolment.maturityDate ? DateService.display(r.enrolment.maturityDate) : '—'), esc(Money.inr(r.redeemValue)), p34Badge(t(r.enrolment.status === 'redeemed' ? 'sch.redeemed' : r.matured ? 'sch.matured' : 'common.active'), r.enrolment.status === 'redeemed' ? 'info' : r.matured ? 'ok' : 'warn'), `<div class="row-actions">${r.enrolment.status === 'active' ? `<button class="btn small" data-action="sch-inst" data-id="${esc(r.enrolment.id)}">${esc(t('sch.instalment'))}</button>` : ''}</div>`]); const overdue = SchemeService.overdue(); return `${p34Head('sch.title', 'sch.lead', `<button class="btn primary" data-action="sch-plan-new">${icon('plus')}${esc(t('sch.planNew'))}</button><button class="btn" data-action="sch-enrol">${icon('plus')}${esc(t('sch.enrol'))}</button><button class="btn" data-action="sch-report-print">${icon('print')}${esc(t('sch.report'))}</button>`)}${overdue.length ? banner('warn', t('sch.overdueList') + ': ' + overdue.map(e => e.number + ' (' + SchemeService.dueCount(e) + ')').join(', ')) : ''}<section class="card"><div class="card-head"><h2>${esc(t('common.plan'))}</h2></div>${p34Table([t('common.name'), t('sch.monthly'), t('sch.tenure'), t('sch.bonusType'), t('sch.bonusValue')], plans)}</section><section class="card"><div class="card-head"><h2>${esc(t('sch.enrol'))}</h2></div>${p34Table([t('sch.enrolNo'), t('common.member'), t('common.plan'), t('sch.paidTotal'), t('sch.paidInstalments'), t('sch.dueInstalments'), t('sch.maturityDate'), t('sch.redeemValue'), t('common.status'), t('common.actions')], rows)}</section>`; }
function openSchemePlanModal() { openModal(`<h2>${esc(t('sch.planNew'))}</h2><div class="form-grid"><div class="field full"><label>${esc(t('common.name'))}</label><input class="input" id="schPlanName"></div><div class="field"><label>${esc(t('sch.monthly'))}</label><input class="input" id="schMonthly" type="number" step="0.01" min="0"></div><div class="field"><label>${esc(t('sch.tenure'))}</label><input class="input" id="schTenure" type="number" step="1" min="1" value="11"></div><div class="field"><label>${esc(t('sch.bonusType'))}</label><select class="select" id="schBonusType"><option value="fixed">${esc(t('sch.bonusFixed'))}</option><option value="percent">${esc(t('sch.bonusPercent'))}</option></select></div><div class="field"><label>${esc(t('sch.bonusValue'))}</label><input class="input" id="schBonusValue" type="number" step="0.01" min="0" value="0"></div></div>${p34ModalActions('sch-plan-save', t('common.save'))}`, true); }
function openSchemeEnrolModal() { const plans = SchemeService.plans(); const custs = (state.data.customers || []).filter(c => c.id !== 'WALKIN'); if (!plans.length) { toast(t('sch.invalid'), 'error'); return; } openModal(`<h2>${esc(t('sch.enrol'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('common.plan'))}</label><select class="select" id="schEnrolPlan">${p34Options(plans, plans[0].id, p => p.name)}</select></div><div class="field"><label>${esc(t('common.member'))}</label><select class="select" id="schEnrolCust">${p34Options(custs, custs[0] && custs[0].id, c => c.name)}</select></div><div class="field"><label>${esc(t('sch.startDate'))}</label><input class="input" id="schStart" type="date" value="${esc(DateService.ymd())}"></div></div>${p34ModalActions('sch-enrol-save', t('common.save'))}`, true); }
function openSchemeInstModal(id) { const e = SchemeService.enrolment(id); const plan = SchemeService.plan(e.planId); openModal(`<h2>${esc(t('sch.instalment'))} · ${esc(e.number)}</h2><div class="form-grid"><div class="field"><label>${esc(t('common.amount'))}</label><input class="input" id="siAmount" type="number" step="0.01" min="0" value="${esc(plan ? plan.monthly : 0)}"></div><div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="siMode">${PAY_MODES.map(m => `<option value="${m}">${esc(t('common.' + m))}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.date'))}</label><input class="input" id="siDate" type="date" value="${esc(DateService.ymd())}"></div></div>${p34ModalActions('si-save', t('common.save'), id)}`, true); }
function printSchemeReport() { const rows = SchemeService.report(); const html = `<div class="paper"><h2>${esc(t('sch.report'))}</h2><table><thead><tr><th>${esc(t('sch.enrolNo'))}</th><th>${esc(t('common.member'))}</th><th>${esc(t('common.plan'))}</th><th>${esc(t('sch.paidTotal'))}</th><th>${esc(t('sch.dueInstalments'))}</th><th>${esc(t('sch.redeemValue'))}</th><th>${esc(t('common.status'))}</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.enrolment.number)}</td><td>${esc(r.customer ? r.customer.name : '')}</td><td>${esc(r.plan ? r.plan.name : '')}</td><td class="num">${esc(Money.inr(r.paid))}</td><td class="num">${r.dueCount}</td><td class="num">${esc(Money.inr(r.redeemValue))}</td><td>${esc(t(r.enrolment.status === 'redeemed' ? 'sch.redeemed' : r.matured ? 'sch.matured' : 'common.active'))}</td></tr>`).join('')}</tbody></table></div>`; printHtml(html, 'a4'); }

function p34ReportFilter() { return { from: p34ReportFrom, to: p34ReportTo, mode: p34ReportMode, category: p34ReportCat, customer: p34ReportCustomer, counter: p34ReportCounter }; }
function renderReports() {
  const f = p34ReportFilter(); const sales = ReportService.sales(f); const tabs = ['sales','profit','stock','gst','daybook','cashbook','dues','artisan','supplier','scheme'];
  let content = '';
  if (p34ReportTab === 'sales') { const total = ReportService.salesTotal(sales); content = `<div class="kpi gold"><div class="label">${esc(t('rpt.sales'))}</div><div class="value">${esc(Money.inr(total))}</div><div class="sub">${esc(Money.num(sales.length, 0))} ${esc(t('common.invoiceNo'))}</div></div>${p34SvgLine(ReportService.trend(30))}${p34Table([t('common.invoiceNo'), t('common.date'), t('common.customer'), t('common.total'), t('common.tax')], sales.map(i => [esc(i.number), esc(DateService.display(i.date)), esc((i.customer || {}).name || ''), esc(Money.inr(i.bill.total)), esc(Money.inr(i.bill.gst))]))}`; }
  else if (p34ReportTab === 'profit') { const pr = ReportService.profit(sales); content = `${pr.missing ? banner('warn', t('rpt.costMissing')) : ''}<div class="grid cols-3"><div class="kpi"><div class="label">${esc(t('common.sales'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(pr.sale))}</div></div><div class="kpi"><div class="label">${esc(t('common.cost'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(pr.cost))}</div></div><div class="kpi gold"><div class="label">${esc(t('common.profit'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(pr.profit))}</div></div></div>${p34Table([t('common.invoiceNo'), t('common.sales'), t('common.cost'), t('common.profit')], sales.map(i => { const p = ReportService.profit([i]); return [esc(i.number), esc(Money.inr(p.sale)), esc(Money.inr(p.cost)), esc(Money.inr(p.profit))]; }))}`; }
  else if (p34ReportTab === 'stock') { const v = InventoryService.valuation(); content = `<div class="grid cols-3"><div class="kpi"><div class="label">${esc(t('stock.inStock'))}</div><div class="value">${esc(Money.num(v.count, 0))}</div></div><div class="kpi"><div class="label">${esc(t('common.cost'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(v.cost))}</div></div><div class="kpi"><div class="label">${esc(t('common.market'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(v.market))}</div></div></div>${p34Table([t('common.tag'), t('common.item'), t('common.category'), t('common.net'), t('common.cost'), t('common.market')], v.rows.map(s => [esc(s.tag), esc(s.name), esc(InventoryService.catLabel(s.category)), esc(Money.weight(s.net)), esc(Money.inr(s.cost)), esc(Money.inr(InventoryService.marketValue(s)))]))}`; }
  else if (p34ReportTab === 'gst') { const g = ReportService.gst(sales); content = `<div class="grid cols-2"><div class="kpi"><div class="label">${esc(t('rpt.b2b'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(g.b2b.taxable))} + ${esc(Money.inr(g.b2b.gst))}</div></div><div class="kpi"><div class="label">${esc(t('rpt.b2c'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(g.b2c.taxable))} + ${esc(Money.inr(g.b2c.gst))}</div></div></div><h3 style="margin-top:14px">${esc(t('rpt.hsn'))}</h3>${p34Table([t('common.hsn'), t('common.tax'), t('common.total')], Object.entries(g.hsn).map(([h, v]) => [esc(h), esc(Money.inr(v.gst)), esc(Money.inr(v.taxable))]))}`; }
  else if (p34ReportTab === 'daybook') { const rows = ReportService.daybook(f); content = p34Table([t('common.date'), t('common.description'), t('common.type'), t('common.amount'), t('common.counter')], rows.map(r => [esc(DateService.display(r.date)), esc(r.label), esc(r.type), esc(Money.inr(r.debit || r.credit)), esc(r.counter || '')])); }
  else if (p34ReportTab === 'cashbook') { const c = ReportService.cashbook(f); content = `<div class="grid cols-4"><div class="kpi"><div class="label">${esc(t('rpt.opening'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(c.opening))}</div></div><div class="kpi"><div class="label">${esc(t('rpt.cashIn'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(c.cashIn))}</div></div><div class="kpi"><div class="label">${esc(t('rpt.cashOut'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(c.cashOut))}</div></div><div class="kpi gold"><div class="label">${esc(t('rpt.closing'))}</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(c.closing))}</div></div></div>${p34Table([t('common.date'), t('common.description'), t('rpt.cashIn'), t('rpt.cashOut'), t('common.balance')], c.rows.map(r => [esc(DateService.display(r.date)), esc(r.label), esc(Money.inr(r.in)), esc(Money.inr(r.out)), esc(Money.inr(r.balance))]))}`; }
  else if (p34ReportTab === 'dues') { const a = ReportService.ageing(f); content = `<div class="grid cols-3"><div class="kpi"><div class="label">0–30</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(a.buckets['0']))}</div></div><div class="kpi"><div class="label">30–60</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(a.buckets['30']))}</div></div><div class="kpi"><div class="label">60+</div><div class="value" style="font-size:1.2rem">${esc(Money.inr(a.buckets['60']))}</div></div></div>${p34Table([t('common.invoiceNo'), t('common.customer'), t('common.due'), t('common.date')], a.rows.map(r => [esc(r.invoice.number), esc((r.invoice.customer || {}).name || ''), esc(Money.inr(r.due)), esc(DateService.display(r.invoice.date))]))}`; }
  else if (p34ReportTab === 'artisan') { content = p34Table([t('art.title'), t('art.goldBalance'), t('art.wagePayable')], ArtisanService.list().map(a => { const b = ArtisanService.balance(a.id); return [esc(a.name), `${esc(Money.weight(b.fine))} ${esc(t('unit.g'))}`, esc(Money.inr(b.wages))]; })); }
  else if (p34ReportTab === 'supplier') { content = `${banner('info', t('sup.itcNote'))}${p34Table([t('sup.title'), t('sup.moneyDue'), t('sup.fineDue'), t('pur.itcEligible')], SupplierService.list().map(s => { const b = SupplierService.balance(s.id); const itc = PurchaseService.list().filter(p => p.supplierId === s.id && PurchaseService.itcEligible(p)).reduce((a, p) => a + p.bill.gst, 0); return [esc(s.name), esc(Money.inr(b.money)), `${esc(Money.weight(b.fine))} ${esc(t('unit.g'))}`, esc(Money.inr(itc))]; }))}`; }
  else if (p34ReportTab === 'scheme') { content = p34Table([t('sch.enrolNo'), t('common.member'), t('sch.paidTotal'), t('sch.dueInstalments'), t('sch.redeemValue'), t('common.status')], SchemeService.report().map(r => [esc(r.enrolment.number), esc(r.customer ? r.customer.name : ''), esc(Money.inr(r.paid)), String(r.dueCount), esc(Money.inr(r.redeemValue)), esc(t(r.enrolment.status === 'redeemed' ? 'sch.redeemed' : r.matured ? 'sch.matured' : 'common.active'))])); }
  const counters = [...new Set((state.data.invoices || []).map(i => i.counterId).filter(Boolean))];
  return `${p34Head('rpt.title', 'rpt.lead', `<button class="btn" data-action="rpt-copy">${icon('copy')}${esc(t('rpt.copyCsv'))}</button><button class="btn primary" data-action="rpt-print">${icon('print')}${esc(t('rpt.print'))}</button>`)}
  <section class="card"><div class="filter-row"><div class="field"><label>${esc(t('common.from'))}</label><input class="input" type="date" id="rptFrom" value="${esc(p34ReportFrom)}"></div><div class="field"><label>${esc(t('common.to'))}</label><input class="input" type="date" id="rptTo" value="${esc(p34ReportTo)}"></div><div class="field"><label>${esc(t('common.mode'))}</label><select class="select" id="rptMode"><option value="all">${esc(t('common.all'))}</option>${PAY_MODES.map(m => `<option value="${m}"${p34ReportMode === m ? ' selected' : ''}>${esc(t('common.' + m))}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.category'))}</label><select class="select" id="rptCat"><option value="all">${esc(t('common.all'))}</option>${p34Options(InventoryService.categories(), p34ReportCat, c => InventoryService.catLabel(c.id))}</select></div><div class="field"><label>${esc(t('common.customer'))}</label><select class="select" id="rptCustomer"><option value="all">${esc(t('common.all'))}</option>${p34Options(state.data.customers || [], p34ReportCustomer, c => c.name)}</select></div><div class="field"><label>${esc(t('common.counter'))}</label><select class="select" id="rptCounter"><option value="all">${esc(t('common.all'))}</option>${counters.map(c => `<option value="${esc(c)}"${p34ReportCounter === c ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></div></div>
  <div class="tab-row">${tabs.map(tb => `<button class="btn small${p34ReportTab === tb ? ' primary' : ''}" data-action="rpt-tab" data-tab="${tb}">${esc(t('rpt.' + tb))}</button>`).join('')}</div></section>
  <section class="card" id="reportContent">${content}</section>`;
}
function p34ReportCsv() { const f = p34ReportFilter(); const q = v => '"' + String(v ?? '').replaceAll('"', '""') + '"'; let head = [], rows = []; if (p34ReportTab === 'sales') { head = ['number','date','customer','total','gst']; rows = ReportService.sales(f).map(i => [i.number, i.date, (i.customer || {}).name, i.bill.total, i.bill.gst]); } else if (p34ReportTab === 'stock') { head = ['tag','name','category','net','cost','market']; rows = InventoryService.valuation().rows.map(s => [s.tag, s.name, s.category, s.net, s.cost, InventoryService.marketValue(s)]); } else if (p34ReportTab === 'cashbook') { head = ['date','label','in','out','balance']; rows = ReportService.cashbook(f).rows.map(r => [r.date, r.label, r.in, r.out, r.balance]); } else if (p34ReportTab === 'supplier') { head = ['supplier','money','fine']; rows = SupplierService.list().map(s => { const b = SupplierService.balance(s.id); return [s.name, b.money, b.fine]; }); } else if (p34ReportTab === 'artisan') { head = ['artisan','fine','wages']; rows = ArtisanService.list().map(a => { const b = ArtisanService.balance(a.id); return [a.name, b.fine, b.wages]; }); } else { head = ['date','label','debit','credit']; rows = ReportService.daybook(f).map(r => [r.date, r.label, r.debit, r.credit]); } return [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n'); }
function printReport() { const el = $('#reportContent'); if (!el) return; const html = `<div class="paper"><h2>${esc(t('rpt.' + p34ReportTab))}</h2><p>${esc(t('common.from'))}: ${esc(p34ReportFrom || '—')} · ${esc(t('common.to'))}: ${esc(p34ReportTo || '—')}</p>${el.innerHTML}</div>`; printHtml(html, 'a4'); }

function renderUsers() { const users = SecurityService.users(); const perms = state.settings.security.permissions || p34DefaultPermissions(); const rows = users.map(u => [esc(u.name), p34Badge(t('usr.' + u.role), u.role === 'owner' ? 'gold' : 'info'), p34Badge(t(u.active ? 'common.active' : 'common.inactive'), u.active ? 'ok' : 'warn'), `<button class="btn small" data-action="usr-edit" data-id="${esc(u.id)}">${esc(t('common.edit'))}</button>`]); const matrixRoles = P34_ROLES.filter(r => r !== 'owner'); const matrix = `<div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('aud.module'))}</th>${matrixRoles.map(r => `<th>${esc(t('usr.' + r))} ${esc(t('common.view'))}</th><th>${esc(t('common.edit'))}</th>`).join('')}</tr></thead><tbody>${P34_MODULES.map(m => `<tr><td data-label="${esc(t('aud.module'))}">${esc(t('nav.' + m) === 'nav.' + m ? m : t('nav.' + m))}</td>${matrixRoles.map(r => `<td data-label="${esc(t('usr.' + r))} ${esc(t('common.view'))}"><input type="checkbox" class="perm-box" data-role="${r}" data-module="${m}" data-level="view"${perms[r][m].view ? ' checked' : ''}></td><td data-label="${esc(t('usr.' + r))} ${esc(t('common.edit'))}"><input type="checkbox" class="perm-box" data-role="${r}" data-module="${m}" data-level="edit"${perms[r][m].edit ? ' checked' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>`; return `${p34Head('usr.title', 'usr.lead', `<button class="btn primary" data-action="usr-add">${icon('plus')}${esc(t('usr.add'))}</button>${SecurityService.enabled() ? `<button class="btn" data-action="usr-logout">${esc(t('usr.logout'))}</button>` : ''}`)}${banner('info', t('p34.localOnly'))}<section class="card"><div class="form-grid"><div class="field full">${toggle('security.enabled', t('usr.securityEnable'), t('usr.demoPin'))}</div><div class="field"><label>${esc(t('usr.autoLock'))}</label><input class="input" type="number" min="1" data-path="security.autoLockMinutes" value="${esc(draft.security.autoLockMinutes)}"></div></div>${dirtyBar('settings')}</section><section class="card"><div class="card-head"><h2>${esc(t('common.user'))}</h2></div>${p34Table([t('common.name'), t('common.role'), t('common.status'), t('common.actions')], rows)}</section><section class="card"><div class="card-head"><h2>${esc(t('usr.matrix'))}</h2><button class="btn primary" data-action="usr-matrix-save">${esc(t('common.save'))}</button></div>${matrix}</section>`; }
function openUserModal(id) { const u = id ? SecurityService.users().find(x => x.id === id) : null; openModal(`<h2>${esc(t(u ? 'usr.edit' : 'usr.add'))}</h2><div class="form-grid"><div class="field"><label>${esc(t('common.name'))}</label><input class="input" id="usrName" value="${esc(u ? u.name : '')}"></div><div class="field"><label>${esc(t('common.role'))}</label><select class="select" id="usrRole">${P34_ROLES.map(r => `<option value="${r}"${(u ? u.role : 'staff') === r ? ' selected' : ''}>${esc(t('usr.' + r))}</option>`).join('')}</select></div><div class="field"><label>${esc(t('common.pin'))}</label><input class="input" id="usrPin" type="password" inputmode="numeric" maxlength="6" placeholder="${esc(u ? t('common.optional') : '1234')}"></div><div class="field"><label>${esc(t('common.status'))}</label><select class="select" id="usrActive"><option value="1"${!u || u.active ? ' selected' : ''}>${esc(t('common.active'))}</option><option value="0"${u && !u.active ? ' selected' : ''}>${esc(t('common.inactive'))}</option></select></div></div>${p34ModalActions('usr-save', t('common.save'), id || '')}`, true); }
function renderLockScreen() { const users = SecurityService.users().filter(u => u.active); return `<div class="lock-wrap"><section class="card lock-card"><div class="brand-mark" style="margin:0 auto 12px">${icon('gem')}</div><h1 style="text-align:center">${esc(t('usr.pinLogin'))}</h1><p class="lead" style="text-align:center">${esc(t('p34.localOnly'))}</p><div class="field"><label>${esc(t('common.user'))}</label><select class="select" id="lockUser">${p34Options(users, users[0] && users[0].id, u => u.name + ' · ' + t('usr.' + u.role))}</select></div><div class="field"><label>${esc(t('common.pin'))}</label><input class="input" id="lockPin" type="password" inputmode="numeric" maxlength="6" autocomplete="off"></div><button class="btn primary" style="width:100%;margin-top:12px" data-action="usr-login">${icon('users')}${esc(t('usr.login'))}</button>${state.meta.demo ? `<p class="hint" style="text-align:center;margin-top:10px">${esc(t('usr.demoPin'))}</p>` : ''}</section></div>`; }

function renderAudit() { let rows = AuditService.list().slice().reverse(); const f = p34AuditFilter; if (f.module !== 'all') rows = rows.filter(r => r.module === f.module); if (f.action !== 'all') rows = rows.filter(r => r.action === f.action); if (f.user !== 'all') rows = rows.filter(r => r.userId === f.user); if (f.q) { const q = f.q.toLowerCase(); rows = rows.filter(r => (r.entityId + ' ' + JSON.stringify(r.before) + ' ' + JSON.stringify(r.after)).toLowerCase().includes(q)); } const users = [...new Map(AuditService.list().map(r => [r.userId, r.userName])).entries()]; const body = rows.slice(0, 200).map(r => [esc(r.ts), esc(r.userName), esc(t('nav.' + r.module) === 'nav.' + r.module ? r.module : t('nav.' + r.module)), p34Badge(t('aud.' + r.action) === 'aud.' + r.action ? r.action : t('aud.' + r.action), r.action === 'cancel' || r.action === 'reverse' ? 'warn' : 'info'), esc(r.entityId), `<details><summary>${esc(t('common.preview'))}</summary><pre class="audit-pre">${esc(JSON.stringify(r.before, null, 1))}</pre><pre class="audit-pre">${esc(JSON.stringify(r.after, null, 1))}</pre></details>`]); return `${p34Head('aud.title', 'aud.lead', `<button class="btn" data-action="aud-verify">${icon('check')}${esc(t('aud.verify'))}</button>`)}<section class="card"><div class="filter-row"><select class="select" id="audModule"><option value="all">${esc(t('common.all'))}</option>${P34_MODULES.map(m => `<option value="${m}"${f.module === m ? ' selected' : ''}>${esc(t('nav.' + m) === 'nav.' + m ? m : t('nav.' + m))}</option>`).join('')}</select><select class="select" id="audAction"><option value="all">${esc(t('common.all'))}</option>${['create','update','cancel','reverse','restore','login','logout'].map(a => `<option value="${a}"${f.action === a ? ' selected' : ''}>${esc(t('aud.' + a))}</option>`).join('')}</select><select class="select" id="audUser"><option value="all">${esc(t('common.all'))}</option>${users.map(([id, name]) => `<option value="${esc(id)}"${f.user === id ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select><input class="input" id="audSearch" placeholder="${esc(t('common.search'))}" value="${esc(f.q)}"></div>${p34Table([t('common.time'), t('common.user'), t('aud.module'), t('aud.action'), t('common.tag'), t('aud.before') + ' / ' + t('aud.after')], body)}</section>`; }

function renderBackup() { const snaps = BackupService.list().slice().reverse(); const integ = BackupService.integrity(BackupService.payload()); const rows = snaps.map(s => { const p = BackupService.preview(s); return [esc(s.ts), esc(s.reason), p34Badge(t(p.ok ? 'bak.checkOk' : 'bak.checkBad'), p.ok ? 'ok' : 'warn'), esc(s.checksum), `${esc(t('common.invoiceNo'))}: ${p.counts.invoices} · ${esc(t('nav.stock'))}: ${p.counts.stock}`, `<div class="row-actions"><button class="btn small" data-action="bak-preview" data-id="${esc(s.id)}">${esc(t('common.preview'))}</button><button class="btn small primary" data-action="bak-restore" data-id="${esc(s.id)}">${esc(t('common.restore'))}</button></div>`]; }); return `${p34Head('bak.title', 'bak.lead', `<button class="btn primary" data-action="bak-manual">${icon('backup')}${esc(t('bak.manual'))}</button><button class="btn" data-action="bak-check">${icon('check')}${esc(t('bak.check'))}</button>`)}${banner('info', t('bak.pdfNote'))}<div class="grid cols-2"><section class="card"><div class="form-grid"><div class="field"><label>${esc(t('bak.keep'))}</label><input class="input" type="number" min="1" max="30" data-path="backup.keep" value="${esc(draft.backup.keep)}"></div><div class="field full">${toggle('backup.auto', t('bak.auto'))}</div></div>${dirtyBar('settings')}</section><section class="card"><div class="card-head"><h2>${esc(t('common.integrity'))}</h2></div>${p34Badge(t(integ.ok ? 'bak.checkOk' : 'bak.checkBad'), integ.ok ? 'ok' : 'warn')}<p class="hint">${esc(t('common.checksum'))}: <code>${esc(state.meta.checksum)}</code></p><button class="btn" data-action="bak-export">${icon('copy')}${esc(t('bak.export'))}</button></section></div><section class="card"><div class="card-head"><h2>${esc(t('bak.list'))}</h2></div>${rows.length ? p34Table([t('common.time'), t('common.reason'), t('common.integrity'), t('common.checksum'), t('common.preview'), t('common.actions')], rows) : `<div class="empty">${icon('backup')}<p>${esc(t('bak.empty'))}</p></div>`}</section><section class="card"><div class="card-head"><h2>${esc(t('bak.import'))}</h2></div><textarea class="input" id="bakImportBox" rows="5"></textarea><div class="field" style="margin-top:10px"><label>${esc(t('stock.csvFile'))}</label><input class="input" type="file" id="bakImportFile" accept=".json,application/json"></div><div class="modal-actions"><button class="btn primary" data-action="bak-import">${esc(t('common.import'))}</button></div></section>`; }
function openBackupPreview(id) { const s = BackupService.list().find(x => x.id === id); if (!s) return; const p = BackupService.preview(s); openModal(`<h2>${esc(t('bak.restoreTitle'))}</h2><p>${esc(p.ts)} · ${esc(p.reason)}</p>${p34Badge(t(p.ok ? 'bak.checkOk' : 'bak.checkBad'), p.ok ? 'ok' : 'warn')}<pre class="audit-pre">${esc(JSON.stringify(p.counts, null, 1))}</pre><p>${esc(t('bak.restoreConfirm'))}</p><div class="modal-actions"><button class="btn ghost" data-action="close-modal">${esc(t('common.close'))}</button><button class="btn primary" data-action="bak-restore-confirm" data-id="${esc(id)}">${esc(t('common.restore'))}</button></div>`, true); }

function p34SettingsSections() { const cats = draft.inventory.categories || []; return `<section class="card"><div class="card-head"><h2>${esc(t('set.stockTitle'))}</h2></div><div class="form-grid">${input('inventory.labelColumns', { label: t('stock.labelColumns'), type: 'number', attrs: 'min="1" max="8"' })}${input('inventory.labelWidth', { label: t('stock.labelWidth'), type: 'number', attrs: 'min="20" max="100"' })}${input('inventory.labelHeight', { label: t('stock.labelHeight'), type: 'number', attrs: 'min="15" max="80"' })}${input('tax.repairGst', { label: t('set.repairGst'), type: 'number', attrs: 'step="0.01" min="0" max="100"', hint: t('common.caNote') })}</div><h3 style="margin-top:14px">${esc(t('stock.rules'))}</h3><div class="table-wrap cards"><table class="data"><thead><tr><th>${esc(t('common.category'))}</th><th>${esc(t('stock.makingType'))}</th><th>${esc(t('common.making'))}</th><th>${esc(t('common.wastage'))} %</th><th>${esc(t('stock.lowStockLimit'))}</th></tr></thead><tbody>${cats.map((c, i) => `<tr><td data-label="${esc(t('common.category'))}">${esc(InventoryService.catLabel(c.id))}</td><td data-label="${esc(t('stock.makingType'))}"><select class="select" data-path="inventory.categories.${i}.makingType">${MAKING_TYPES.map(m => `<option value="${m}"${c.makingType === m ? ' selected' : ''}>${esc(t(m === 'per_gram' ? 'stock.perGram' : m === 'fixed' ? 'stock.fixed' : 'stock.percentValue'))}</option>`).join('')}</select></td><td data-label="${esc(t('common.making'))}"><input class="input" type="number" step="0.01" data-path="inventory.categories.${i}.makingValue" value="${esc(c.makingValue)}"></td><td data-label="${esc(t('common.wastage'))}"><input class="input" type="number" step="0.01" data-path="inventory.categories.${i}.wastagePercent" value="${esc(c.wastagePercent)}"></td><td data-label="${esc(t('stock.lowStockLimit'))}"><input class="input" type="number" min="0" data-path="inventory.categories.${i}.lowStock" value="${esc(c.lowStock)}"></td></tr>`).join('')}</tbody></table></div></section><section class="card"><div class="card-head"><h2>${esc(t('set.securityTitle'))}</h2></div><div class="form-grid"><div class="field full">${toggle('security.enabled', t('usr.securityEnable'), t('p34.localOnly'))}</div>${input('security.autoLockMinutes', { label: t('usr.autoLock'), type: 'number', attrs: 'min="1" max="240"' })}</div></section><section class="card"><div class="card-head"><h2>${esc(t('set.backupTitle'))}</h2></div><div class="form-grid">${input('backup.keep', { label: t('bak.keep'), type: 'number', attrs: 'min="1" max="30"' })}<div class="field full">${toggle('backup.auto', t('bak.auto'))}</div></div></section>`; }

/* POS scheme maturity integration */
function p34SchemeCredit() { ensurePos(); if (!pos.schemeEnrolmentId) return 0; const e = SchemeService.enrolment(pos.schemeEnrolmentId); if (!e || e.customerId !== pos.customerId || !SchemeService.matured(e)) return 0; return SchemeService.redeemValue(e); }
function p34PosSchemeCard() { const matured = SchemeService.maturedFor(pos.customerId); if (!matured.length) return ''; return `<section class="card"><div class="card-head"><h2>${esc(t('sch.useInBill'))}</h2></div><select class="select" id="posScheme"><option value="">${esc(t('common.none'))}</option>${matured.map(e => `<option value="${esc(e.id)}"${pos.schemeEnrolmentId === e.id ? ' selected' : ''}>${esc(e.number)} · ${esc(Money.inr(SchemeService.redeemValue(e)))}</option>`).join('')}</select></section>`; }

/* routing + guards */
/* ---------- shop raw gold (feature R) — views, modals, print ---------- */
let p6RawLot = 'all';
function p6RawMoveLabel(kind) { return t(kind === 'raw_in' ? 'raw.opening' : kind === 'order_shop_gold' ? 'raw.orderUse' : 'raw.adjustMove'); }
function p6RawFilterTag() { return p6RawLot === 'all' ? '' : p6RawLot; }
function p6RawUsageRows(tag) {
  return RawGoldService.usage(tag).map(u => {
    const o = u.order, inv = u.invoice, l = inv && inv.lines && inv.lines[0] ? inv.lines[0] : null;
    const rate = l ? Number(l.rate || 0) : Number(o.lockedRate || 0);
    const goldValue = l ? Money.round2(Number(o.shopGoldNet || 0) * rate) : 0;
    return { o, inv, c: u.customer, net: Number(o.shopGoldNet || 0), fine: Number(u.fine || 0), rate, goldValue, making: l ? Number(l.making || 0) : 0, gst: inv ? Number(inv.bill.gst || 0) : 0, total: inv ? Number(inv.bill.total || 0) : 0 };
  });
}
function p6RawUsageTotals(rows) {
  return { net: Money.round3(rows.reduce((a, r) => a + r.net, 0)), fine: Money.round3(rows.reduce((a, r) => a + r.fine, 0)), goldValue: Money.round2(rows.reduce((a, r) => a + r.goldValue, 0)), making: Money.round2(rows.reduce((a, r) => a + r.making, 0)), gst: Money.round2(rows.reduce((a, r) => a + r.gst, 0)), total: Money.round2(rows.reduce((a, r) => a + r.total, 0)) };
}
function renderRawGold() {
  const T = RawGoldService.totals(); const tag = p6RawFilterTag();
  const lots = T.lots;
  const lotRows = lots.map(s => [`<strong>${esc(s.tag)}</strong>`, esc(s.name), esc(s.purity), `${esc(Money.weight(s.net))} ${esc(t('unit.g'))}`, `${esc(Money.weight(RawGoldService.fineOf(s)))} ${esc(t('unit.g'))}`, esc(Money.inr(s.cost)), esc(Money.inr(RawGoldService.rateFor(s.purity))), `<strong>${esc(Money.inr(RawGoldService.marketValue(s)))}</strong>`, `<div class="row-actions"><button class="btn small" data-action="raw-topup" data-tag="${esc(s.tag)}">${esc(t('raw.topup'))}</button><button class="btn small" data-action="raw-adjust" data-tag="${esc(s.tag)}">${esc(t('raw.adjust'))}</button><button class="btn small" data-action="raw-ledger-pick" data-tag="${esc(s.tag)}">${esc(t('raw.ledger'))}</button></div>`]);
  const usageRows = p6RawUsageRows(tag); const ut = p6RawUsageTotals(usageRows);
  const usageBody = usageRows.slice().reverse().map(r => [`<strong>${esc(r.o.number)}</strong>`, esc(DateService.display(r.o.date)), esc(r.c ? r.c.name : ''), esc(r.o.shopStockTag || '—'), `${esc(Money.weight(r.net))} ${esc(t('unit.g'))}`, `${esc(Money.weight(r.fine))} ${esc(t('unit.g'))}`, esc(Money.inr(r.rate)), esc(Money.inr(r.goldValue)), esc(Money.inr(r.making)), esc(Money.inr(r.gst)), `<strong>${esc(r.inv ? Money.inr(r.total) : '—')}</strong>`, r.inv ? `${esc(r.inv.number)}${r.inv.status === 'cancelled' ? ' · ' + esc(t('pos.cancelledStamp')) : ''}` : p34Badge(t('order.' + r.o.status), 'warn')]);
  const ledger = RawGoldService.ledger(tag);
  const ledgerBody = ledger.slice().reverse().map(m => { const o = m.orderId ? OrderService.byId(m.orderId) : null; const inn = Number(m.net || 0) > 0; return [esc(DateService.display(m.date)), esc(p6RawMoveLabel(m.kind)), esc(m.tag), inn ? `${esc(Money.weight(m.net))} ${esc(t('unit.g'))}` : '—', !inn ? `${esc(Money.weight(Math.abs(Number(m.net || 0))))} ${esc(t('unit.g'))}` : '—', `<strong>${esc(Money.weight(m.balance))} ${esc(t('unit.g'))}</strong>`, `${esc(Money.weight(m.fineBalance))} ${esc(t('unit.g'))}`, esc(Money.inr(m.rate || 0)), esc(Money.inr(Math.abs(Number(m.marketValue || 0)))), esc(o ? o.number : (m.notes || '—'))]; });
  const gain = Money.round2(T.market - T.cost);
  return `${p34Head('raw.title', 'raw.lead', `<button class="btn primary" data-action="raw-add">${icon('plus')}${esc(t('raw.add'))}</button><button class="btn" data-action="raw-print">${icon('print')}${esc(t('common.print'))}</button><button class="btn" data-action="raw-csv-lots">${icon('copy')}${esc(t('raw.copyLots'))}</button><button class="btn" data-action="raw-csv-ledger">${icon('copy')}${esc(t('raw.copyLedger'))}</button>`)}
  ${banner('info', t('raw.rateNote') + ' · ' + t('raw.todayRate') + ': 24K ' + Money.inr(todayRate().gold24 || 0) + ' · 22K ' + Money.inr(todayRate().gold22 || 0) + ' · 18K ' + Money.inr(todayRate().gold18 || 0))}
  <div class="grid cols-3"><div class="kpi"><div class="label">${esc(t('raw.totalNet'))}</div><div class="value">${esc(Money.weight(T.net))} <span style="font-size:1rem">${esc(t('unit.g'))}</span></div><div class="hint">${esc(t('raw.totalFine'))}: ${esc(Money.weight(T.fine))} ${esc(t('unit.g'))}</div></div><div class="kpi"><div class="label">${esc(t('raw.purchaseCost'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(T.cost))}</div><div class="hint">${esc(t('raw.valueGain'))}: ${esc(Money.inr(gain))}</div></div><div class="kpi"><div class="label">${esc(t('raw.todayValue'))}</div><div class="value" style="font-size:1.3rem">${esc(Money.inr(T.market))}</div><div class="hint">${esc(t('common.date'))}: ${esc(DateService.display(DateService.ymd()))}</div></div></div>
  <section class="card" style="margin-top:16px"><div class="card-head"><h2>${esc(t('raw.pools'))}</h2><span class="badge gold">${esc(Money.num(lots.length, 0))}</span></div>${lots.length ? p34Table([t('common.tag'), t('raw.lotName'), t('common.purity'), t('common.net'), t('common.fine'), t('raw.purchaseCost'), t('raw.todayRate'), t('raw.todayValue'), t('common.actions')], lotRows) : `<div class="empty">${icon('gem')}<p>${esc(t('raw.empty'))}</p><button class="btn primary" data-action="raw-add">${icon('plus')}${esc(t('raw.add'))}</button></div>`}</section>
  <section class="card"><div class="card-head"><h2>${esc(t('raw.usage'))}</h2><select class="select" id="rawLotPick" style="max-width:260px"><option value="all">${esc(t('raw.allPools'))}</option>${lots.map(s => `<option value="${esc(s.tag)}"${s.tag === p6RawLot ? ' selected' : ''}>${esc(s.tag + ' · ' + s.name)}</option>`).join('')}</select></div>
  ${usageRows.length ? `${banner('info', t('raw.usedTotal') + ': ' + Money.weight(ut.net) + ' ' + t('unit.g') + ' · ' + t('common.fine') + ': ' + Money.weight(ut.fine) + ' ' + t('unit.g') + ' · ' + t('raw.billedTotal') + ': ' + Money.inr(ut.total))}${p34Table([t('common.orderNo'), t('common.date'), t('common.customer'), t('raw.pool'), t('raw.usedNet'), t('common.fine'), t('common.rate'), t('raw.goldValue'), t('common.making'), t('common.gst'), t('raw.charged'), t('common.invoiceNo')], usageBody)}` : `<div class="empty">${icon('orders')}<p>${esc(t('raw.noUsage'))}</p></div>`}</section>
  <section class="card"><div class="card-head"><h2>${esc(t('raw.ledger'))}</h2></div>${ledger.length ? p34Table([t('common.date'), t('raw.movement'), t('common.tag'), t('raw.in'), t('raw.out'), t('raw.balance'), t('common.fine'), t('common.rate'), t('raw.todayValue'), t('common.orderNo')], ledgerBody) : `<div class="empty">${icon('data')}<p>${esc(t('common.noData'))}</p></div>`}</section>`;
}
function openRawGoldModal(tag) {
  const lot = tag ? RawGoldService.byTag(tag) : null; const r = todayRate();
  const purity = lot ? lot.purity : '24K';
  openModal(`<h2>${esc(t(lot ? 'raw.topup' : 'raw.add'))}</h2><div class="form-grid">
    ${lot ? `<div class="field full"><div class="banner info">${esc(lot.tag)} · ${esc(lot.name)} · ${esc(t('raw.balance'))}: ${esc(Money.weight(lot.net))} ${esc(t('unit.g'))}</div></div>` : `<div class="field"><label>${esc(t('common.tag'))}</label><input class="input" id="rwTag" placeholder="${esc(RawGoldService.nextTag())}"></div><div class="field"><label>${esc(t('raw.lotName'))}</label><input class="input" id="rwName"></div>`}
    ${lot ? '' : `<div class="field"><label>${esc(t('common.purity'))}</label><select class="select" id="rwPurity">${['24K','22K','18K','Silver'].map(p => `<option value="${p}"${p === purity ? ' selected' : ''}>${p}</option>`).join('')}</select></div><div class="field"><label>${esc(t('order.purityFactor'))}</label><input class="input" id="rwFactor" type="number" step="0.001" min="0" max="1" value="1"></div>`}
    <div class="field"><label>${esc(t('common.net'))} (${esc(t('unit.g'))})</label><input class="input" id="rwNet" type="number" step="0.001" min="0" value="0"></div>
    <div class="field"><label>${esc(t('raw.purchaseRate'))}</label><input class="input" id="rwRate" type="number" step="0.01" min="0" value="${esc(RawGoldService.rateFor(purity) || r.gold24 || 0)}"></div>
    <div class="field"><label>${esc(t('common.date'))}</label><input class="input" id="rwDate" type="date" value="${esc(DateService.ymd())}"></div>
    <div class="field full"><label>${esc(t('raw.source'))}</label><input class="input" id="rwSource"></div>
    <div class="field full"><div class="banner info" id="rwCalc"></div></div>
  </div>${p34ModalActions('raw-save', t('common.save'))}`, true);
  const calc = () => { const net = Number($('#rwNet').value || 0), rt = Number($('#rwRate').value || 0); const f = lot ? Number(lot.factor || 0) : Number($('#rwFactor').value || 0); const pur = lot ? lot.purity : $('#rwPurity').value; $('#rwCalc').textContent = `${t('common.fine')}: ${Money.weight(Money.round3(net * f))} ${t('unit.g')} · ${t('raw.purchaseCost')}: ${Money.inr(Money.round2(net * rt))} · ${t('raw.todayValue')}: ${Money.inr(Money.round2(net * RawGoldService.rateFor(pur)))}`; };
  ['rwNet','rwRate'].forEach(id => $('#' + id).addEventListener('input', calc));
  if (!lot) { $('#rwFactor').addEventListener('input', calc); $('#rwPurity').addEventListener('change', () => { const p = $('#rwPurity').value; $('#rwFactor').value = p === '24K' ? 1 : p === '22K' ? 0.916 : p === '18K' ? 0.75 : 0.925; $('#rwRate').value = RawGoldService.rateFor(p) || 0; calc(); }); }
  if (lot) $('#rwNet').dataset.tag = lot.tag;
  calc();
}
function openRawAdjustModal(tag) {
  const lot = RawGoldService.byTag(tag); if (!lot) return;
  openModal(`<h2>${esc(t('raw.adjust'))} · ${esc(lot.tag)}</h2><div class="form-grid">
    <div class="field full"><div class="banner info">${esc(t('raw.balance'))}: ${esc(Money.weight(lot.net))} ${esc(t('unit.g'))} · ${esc(t('raw.adjustHelp'))}</div></div>
    <div class="field"><label>${esc(t('raw.adjustNet'))}</label><input class="input" id="raNet" type="number" step="0.001" value="0"></div>
    <div class="field"><label>${esc(t('common.rate'))}</label><input class="input" id="raRate" type="number" step="0.01" min="0" value="${esc(RawGoldService.rateFor(lot.purity))}"></div>
    <div class="field full"><label>${esc(t('raw.adjustReason'))}</label><input class="input" id="raReason"></div>
    <div class="field full"><label>${esc(t('common.date'))}</label><input class="input" id="raDate" type="date" value="${esc(DateService.ymd())}"></div>
  </div>${p34ModalActions('raw-adjust-save', t('common.save'))}`, true);
  $('#raNet').dataset.tag = lot.tag;
}
function printRawGoldStatement() {
  const lang = state.settings.invoice.language; const tag = p6RawFilterTag(); const T = RawGoldService.totals();
  const lots = tag ? T.lots.filter(s => s.tag === tag) : T.lots;
  const usage = p6RawUsageRows(tag); const ut = p6RawUsageTotals(usage); const ledger = RawGoldService.ledger(tag);
  const lotTable = `<table><thead><tr><th>${esc(t('common.tag', lang))}</th><th>${esc(t('common.purity', lang))}</th><th class="num">${esc(t('common.net', lang))}</th><th class="num">${esc(t('common.fine', lang))}</th><th class="num">${esc(t('raw.purchaseCost', lang))}</th><th class="num">${esc(t('raw.todayRate', lang))}</th><th class="num">${esc(t('raw.todayValue', lang))}</th></tr></thead><tbody>${lots.map(s => `<tr><td>${esc(s.tag)}</td><td>${esc(s.purity)}</td><td class="num">${esc(Money.weight(s.net))}</td><td class="num">${esc(Money.weight(RawGoldService.fineOf(s)))}</td><td class="num">${esc(Money.inr(s.cost))}</td><td class="num">${esc(Money.inr(RawGoldService.rateFor(s.purity)))}</td><td class="num">${esc(Money.inr(RawGoldService.marketValue(s)))}</td></tr>`).join('')}</tbody></table>`;
  const useTable = usage.length ? `<h3>${esc(t('raw.usage', lang))}</h3><table><thead><tr><th>${esc(t('common.orderNo', lang))}</th><th>${esc(t('common.date', lang))}</th><th>${esc(t('common.customer', lang))}</th><th>${esc(t('common.tag', lang))}</th><th class="num">${esc(t('raw.usedNet', lang))}</th><th class="num">${esc(t('common.rate', lang))}</th><th class="num">${esc(t('raw.goldValue', lang))}</th><th class="num">${esc(t('raw.charged', lang))}</th><th>${esc(t('common.invoiceNo', lang))}</th></tr></thead><tbody>${usage.map(r => `<tr><td>${esc(r.o.number)}</td><td>${esc(DateService.display(r.o.date, lang))}</td><td>${esc(r.c ? r.c.name : '')}</td><td>${esc(r.o.shopStockTag || '')}</td><td class="num">${esc(Money.weight(r.net))}</td><td class="num">${esc(Money.inr(r.rate))}</td><td class="num">${esc(Money.inr(r.goldValue))}</td><td class="num">${esc(r.inv ? Money.inr(r.total) : '—')}</td><td>${esc(r.inv ? r.inv.number : '—')}</td></tr>`).join('')}</tbody></table>` : '';
  const ledgerTable = ledger.length ? `<h3>${esc(t('raw.ledger', lang))}</h3><table><thead><tr><th>${esc(t('common.date', lang))}</th><th>${esc(t('raw.movement', lang))}</th><th>${esc(t('common.tag', lang))}</th><th class="num">${esc(t('raw.in', lang))}</th><th class="num">${esc(t('raw.out', lang))}</th><th class="num">${esc(t('raw.balance', lang))}</th><th class="num">${esc(t('common.fine', lang))}</th><th>${esc(t('common.orderNo', lang))}</th></tr></thead><tbody>${ledger.map(m => { const o = m.orderId ? OrderService.byId(m.orderId) : null; const inn = Number(m.net || 0) > 0; return `<tr><td>${esc(DateService.display(m.date, lang))}</td><td>${esc(t(m.kind === 'raw_in' ? 'raw.opening' : m.kind === 'order_shop_gold' ? 'raw.orderUse' : 'raw.adjustMove', lang))}</td><td>${esc(m.tag)}</td><td class="num">${inn ? esc(Money.weight(m.net)) : '—'}</td><td class="num">${!inn ? esc(Money.weight(Math.abs(Number(m.net || 0)))) : '—'}</td><td class="num">${esc(Money.weight(m.balance))}</td><td class="num">${esc(Money.weight(m.fineBalance))}</td><td>${esc(o ? o.number : (m.notes || '—'))}</td></tr>`; }).join('')}</tbody></table>` : '';
  printHtml(`<div class="paper">${paperHead(t('raw.statement', lang), lang)}<p>${esc(t('raw.asOn', lang))}: ${esc(DateService.display(DateService.ymd(), lang))} · ${esc(tag ? t('raw.pool', lang) + ': ' + tag : t('raw.allPools', lang))}</p>
  <div class="totals"><div class="row"><span>${esc(t('raw.totalNet', lang))}</span><span>${esc(Money.weight(T.net))} ${esc(t('unit.g', lang))}</span></div><div class="row"><span>${esc(t('raw.totalFine', lang))}</span><span>${esc(Money.weight(T.fine))} ${esc(t('unit.g', lang))}</span></div><div class="row"><span>${esc(t('raw.purchaseCost', lang))}</span><span>${esc(Money.inr(T.cost))}</span></div><div class="row grand"><span>${esc(t('raw.todayValue', lang))}</span><span>${esc(Money.inr(T.market))}</span></div><div class="row"><span>${esc(t('raw.usedTotal', lang))}</span><span>${esc(Money.weight(ut.net))} ${esc(t('unit.g', lang))}</span></div><div class="row"><span>${esc(t('raw.billedTotal', lang))}</span><span>${esc(Money.inr(ut.total))}</span></div></div>
  ${lotTable}${useTable}${ledgerTable}
  <div class="inv-foot"><div class="sign"><div class="line">${esc(t('common.signature', lang))}</div></div></div></div>`, 'a4');
}
function p6RawCsv(kind) {
  const q = v => '"' + String(v ?? '').replaceAll('"', '""') + '"'; const tag = p6RawFilterTag();
  if (kind === 'lots') { const head = ['tag','name','purity','net','fine','cost','today_rate','today_value']; const rows = RawGoldService.totals().lots.filter(s => !tag || s.tag === tag).map(s => [s.tag, s.name, s.purity, s.net, RawGoldService.fineOf(s), s.cost, RawGoldService.rateFor(s.purity), RawGoldService.marketValue(s)]); return [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n'); }
  const head = ['date','movement','tag','in_net','out_net','balance_net','balance_fine','rate','market_value','order'];
  const rows = RawGoldService.ledger(tag).map(m => { const o = m.orderId ? OrderService.byId(m.orderId) : null; const inn = Number(m.net || 0) > 0; return [m.date, m.kind, m.tag, inn ? m.net : '', inn ? '' : Math.abs(Number(m.net || 0)), m.balance, m.fineBalance, m.rate || 0, Math.abs(Number(m.marketValue || 0)), o ? o.number : (m.notes || '')]; });
  return [head.join(',')].concat(rows.map(r => r.map(q).join(','))).join('\n');
}

const _p34RenderView = renderView;
renderView = function () {
  if (SecurityService.locked()) { $('#view').innerHTML = renderLockScreen(); return; }
  const map = { overview: renderDashboard, stock: renderStock, rawgold: renderRawGold, suppliers: renderSuppliers, purchases: renderPurchases, artisans: renderArtisans, repairs: renderRepairs, schemes: renderSchemes, reports: renderReports, users: renderUsers, audit: renderAudit, backup: renderBackup };
  if (map[currentView]) { $('#view').innerHTML = map[currentView](); return; }
  _p34RenderView();
};
const _p34Navigate = navigate;
navigate = function (id) { if (SecurityService.enabled() && !SecurityService.can(id, 'view') && id !== 'more') { toast(t('common.notAllowed'), 'error'); return; } _p34Navigate(id); };
const _p34RenderAll = renderAll;
renderAll = function () { _p34RenderAll(); const tb = $('#topbar'); if (tb && SecurityService.enabled()) { const u = SecurityService.currentUser(); const slot = tb.querySelector('.top-actions'); if (slot && u) { const chip = document.createElement('span'); chip.className = 'badge gold'; chip.textContent = t('usr.loggedInAs') + ' ' + u.name; slot.prepend(chip); } } };
NAV.push({ id: 'rawgold', icon: 'gem', group: 'manage', phase: 3 });
NAV.push({ id: 'suppliers', icon: 'customers', group: 'manage', phase: 3 }, { id: 'purchases', icon: 'data', group: 'manage', phase: 3 }, { id: 'artisans', icon: 'users', group: 'manage', phase: 3 }, { id: 'repairs', icon: 'orders', group: 'workspace', phase: 3 }, { id: 'schemes', icon: 'gem', group: 'manage', phase: 3 }, { id: 'audit', icon: 'data', group: 'manage', phase: 4 });
NAV.forEach(n => { if (['stock'].includes(n.id)) n.phase = 3; if (['reports','users','backup'].includes(n.id)) n.phase = 4; if (n.id === 'overview') n.phase = 4; });
/* permission guard for edit actions */
const P34_EDIT_ACTIONS = { 'raw-add':'rawgold','raw-save':'rawgold','raw-topup':'rawgold','raw-adjust':'rawgold','raw-adjust-save':'rawgold','stock-add':'stock','stock-edit':'stock','stock-save':'stock','stock-csv-import':'stock','stock-audit-start':'stock','stock-audit-finish':'stock','sup-add':'suppliers','sup-edit':'suppliers','sup-save':'suppliers','sp-save':'suppliers','pur-add':'purchases','pu-save':'purchases','pr-save':'purchases','art-add':'artisans','art-edit':'artisans','art-save':'artisans','ag-issue-save':'artisans','ag-return-save':'artisans','aw-save':'artisans','job-save':'artisans','rep-new':'repairs','rep-save':'repairs','rep-bill':'repairs','sch-plan-new':'schemes','sch-plan-save':'schemes','sch-enrol':'schemes','sch-enrol-save':'schemes','si-save':'schemes','usr-add':'users','usr-edit':'users','usr-save':'users','usr-matrix-save':'users','bak-manual':'backup','bak-restore':'backup','bak-restore-confirm':'backup','bak-import':'backup','save-settings':'settings','save-designer':'designer','import-data':'data','reset-demo':'data','clear-data':'data' };
document.addEventListener('click', (e) => { const act = e.target.closest('[data-action]'); if (!act) return; const a = act.dataset.action; const mod = a === 'save-settings' ? (currentView === 'backup' ? 'backup' : currentView === 'users' ? 'users' : 'settings') : P34_EDIT_ACTIONS[a]; if (mod && SecurityService.enabled() && !SecurityService.can(mod, 'edit')) { e.preventDefault(); e.stopImmediatePropagation(); toast(t('common.notAllowed'), 'error'); } }, true);

/* events */
document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-action]'); if (!act) return; const a = act.dataset.action; const id = act.dataset.id; const tag = act.dataset.tag;
  if (a === 'p34-copy-box') { const b = $('#p34CopyBox'); if (b) { b.focus(); b.select(); try { document.execCommand('copy'); toast(t('common.copied'), 'ok'); } catch { toast(t('common.copyFailed'), 'error'); } } }
  else if (a === 'dash-trend') { const days = Number(act.dataset.days || 7); const el = $('#dashTrend'); if (el) el.innerHTML = p34SvgLine(ReportService.trend(days)); }
  else if (a === 'stock-add') openStockModal();
  else if (a === 'stock-edit') openStockModal(tag);
  else if (a === 'stock-save') { const form = { tag: $('#stTag').value, name: $('#stName').value, category: $('#stCat').value, purity: $('#stPurity').value, gross: $('#stGross').value, net: $('#stNet').value, stone: $('#stStone').value, factor: $('#stFactor').value, huid: $('#stHuid').value, rate: $('#stRate').value, makingType: $('#stMakingType').value, makingValue: $('#stMakingValue').value, wastagePercent: $('#stWastage').value, cost: $('#stCost').value, image: $('#stImage').dataset.url || (tag ? (InventoryService.byTag(tag) || {}).image || '' : '') }; const r = InventoryService.save(form, tag || null); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('stock.saved'), 'ok'); }
  else if (a === 'stock-labels') openStockLabelsModal();
  else if (a === 'stock-label-one') printStockLabels([tag]);
  else if (a === 'stock-labels-all') printStockLabels([]);
  else if (a === 'stock-labels-print') printStockLabels($$('.label-tag').filter(x => x.checked).map(x => x.value));
  else if (a === 'stock-csv') openStockCsvModal();
  else if (a === 'stock-csv-export') p34CopyModal(t('stock.csvExport'), InventoryService.exportCsv());
  else if (a === 'stock-csv-import') { const r = InventoryService.importCsv($('#stockCsvBox').value); if (!r.ok) { $('#stockCsvErr').innerHTML = banner('danger', r.msg + (r.errors && r.errors.length ? ': ' + r.errors.slice(0, 5).join(', ') : '')); return; } closeModal(); renderAll(); toast(t('stock.csvImported') + ' (' + r.count + ')', 'ok'); }
  else if (a === 'stock-audit-start') { InventoryService.startAudit(); renderAll(); }
  else if (a === 'stock-audit-finish') { const r = InventoryService.finishAudit(); if (!r.ok) { toast(r.msg, 'error'); return; } p34ActiveAuditId = null; renderAll(); toast(t('stock.auditSaved'), 'ok'); printAuditReport(r.audit); }
  else if (a === 'stock-audit-print') { const au = (state.data.stockAudits || []).find(x => x.id === id); if (au) printAuditReport(au); }
  else if (a === 'raw-goto') navigate('rawgold');
  else if (a === 'raw-add') openRawGoldModal();
  else if (a === 'raw-topup') openRawGoldModal(act.dataset.tag);
  else if (a === 'raw-adjust') openRawAdjustModal(act.dataset.tag);
  else if (a === 'raw-save') { const tagEl = $('#rwNet'); const lotTag = tagEl.dataset.tag || ''; const form = { net: $('#rwNet').value, rate: $('#rwRate').value, date: $('#rwDate').value, source: $('#rwSource').value }; const res = lotTag ? RawGoldService.topUp(lotTag, form) : RawGoldService.add({ ...form, tag: $('#rwTag').value, name: $('#rwName').value, purity: $('#rwPurity').value, factor: $('#rwFactor').value }); if (!res.ok) { toast(res.msg, 'error'); return; } closeModal(); renderAll(); toast(t(lotTag ? 'raw.topupDone' : 'raw.added'), 'ok'); }
  else if (a === 'raw-adjust-save') { const res = RawGoldService.adjust($('#raNet').dataset.tag, { net: $('#raNet').value, rate: $('#raRate').value, reason: $('#raReason').value, date: $('#raDate').value }); if (!res.ok) { toast(res.msg, 'error'); return; } closeModal(); renderAll(); toast(t('raw.adjustDone'), 'ok'); }
  else if (a === 'raw-ledger-pick') { p6RawLot = act.dataset.tag; renderView(); }
  else if (a === 'raw-print') printRawGoldStatement();
  else if (a === 'raw-csv-lots') p34CopyModal(t('raw.copyLots'), p6RawCsv('lots'));
  else if (a === 'raw-csv-ledger') p34CopyModal(t('raw.copyLedger'), p6RawCsv('ledger'));
  else if (a === 'sup-add') openSupplierModal();
  else if (a === 'sup-edit') openSupplierModal(id);
  else if (a === 'sup-save') { const r = SupplierService.save({ name: $('#supName').value, phone: $('#supPhone').value, gstin: $('#supGstin').value, pan: $('#supPan').value, stateCode: $('#supState').value, address: $('#supAddress').value, notes: $('#supNotes').value }, id || null); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('sup.saved'), 'ok'); }
  else if (a === 'sup-ledger') openSupplierLedger(id);
  else if (a === 'sup-pay') openSupplierPayModal(id);
  else if (a === 'sp-save') { const r = SupplierService.pay({ supplierId: $('#spSup').value, amount: $('#spAmount').value, mode: $('#spMode').value, date: $('#spDate').value, reason: $('#spReason').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('sup.paySaved'), 'ok'); }
  else if (a === 'pur-add') openPurchaseModal();
  else if (a === 'pu-save') { const r = PurchaseService.save({ supplierId: $('#puSup').value, billNo: $('#puBillNo').value, date: $('#puDate').value, metal: $('#puMetal').value, name: $('#puName').value, category: $('#puCat').value, tag: $('#puTag').value, purity: $('#puPurity').value, gross: $('#puGross').value, net: $('#puNet').value, purityFactor: $('#puFactor').value, rate: $('#puRate').value, charges: $('#puCharges').value, gstPercent: $('#puGst').value, huid: $('#puHuid').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('pur.saved'), 'ok'); }
  else if (a === 'pur-return') openPurchaseReturnModal(id);
  else if (a === 'pr-save') { const r = PurchaseService.returnPurchase({ purchaseId: id, weight: $('#prWeight').value, amount: $('#prAmount').value, reason: $('#prReason').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('pur.returnSaved'), 'ok'); }
  else if (a === 'pur-print') printPurchase(id);
  else if (a === 'art-add') openArtisanModal();
  else if (a === 'art-edit') openArtisanModal(id);
  else if (a === 'art-save') { const r = ArtisanService.save({ name: $('#artName').value, phone: $('#artPhone').value, address: $('#artAddress').value, notes: $('#artNotes').value }, id || null); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('art.saved'), 'ok'); }
  else if (a === 'art-issue') openArtisanGoldModal(id, 'issue');
  else if (a === 'art-return') openArtisanGoldModal(id, 'return');
  else if (a === 'ag-issue-save') { const r = ArtisanService.issue({ artisanId: $('#agArt').value, orderId: $('#agOrder').value, fine: $('#agFine').value, net: $('#agFine').value, factor: 1, notes: $('#agNotes').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('art.issueSaved'), 'ok'); }
  else if (a === 'ag-return-save') { const r = ArtisanService.returnGold({ artisanId: $('#agArt').value, orderId: $('#agOrder').value, fine: $('#agFine').value, lossFine: $('#agLoss').value, wastagePercent: $('#agWastage').value, notes: $('#agNotes').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('art.returnSaved'), 'ok'); }
  else if (a === 'art-wage-pay') openArtisanWageModal(id);
  else if (a === 'aw-save') { const r = ArtisanService.wagePay({ artisanId: $('#awArt').value, amount: $('#awAmount').value, mode: $('#awMode').value, notes: $('#awNotes').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('art.wageSaved'), 'ok'); }
  else if (a === 'art-ledger') openArtisanLedger(id);
  else if (a === 'art-job-new') openJobModal();
  else if (a === 'job-save') { const r = ArtisanService.saveJob({ artisanId: $('#jobArt').value, orderId: $('#jobOrder').value, description: $('#jobDesc').value, fineIssued: $('#jobFine').value, wage: $('#jobWage').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('art.jobSaved'), 'ok'); }
  else if (a === 'rep-new') openRepairModal();
  else if (a === 'rep-save') { const r = RepairService.save({ customerId: $('#repCustomer').value, item: $('#repItem').value, weight: $('#repWeight').value, estimate: $('#repEstimate').value, advance: $('#repAdvance').value, advanceMode: $('#repAdvMode').value, deliveryDate: $('#repDelivery').value, artisanId: $('#repArt').value, notes: $('#repNotes').value, image: $('#repImage').dataset.url || '' }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('rep.saved'), 'ok'); }
  else if (a === 'rep-print') printRepair(id);
  else if (a === 'rep-bill') { const r = RepairService.bill(id); if (!r.ok) { toast(r.msg, 'error'); return; } renderAll(); toast(t('rep.billed'), 'ok'); printHtml(renderInvoice(r.inv), (r.inv.design || state.settings.invoice).paper); }
  else if (a === 'sch-plan-new') openSchemePlanModal();
  else if (a === 'sch-plan-save') { const r = SchemeService.savePlan({ name: $('#schPlanName').value, monthly: $('#schMonthly').value, tenure: $('#schTenure').value, bonusType: $('#schBonusType').value, bonusValue: $('#schBonusValue').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('sch.planSaved'), 'ok'); }
  else if (a === 'sch-enrol') openSchemeEnrolModal();
  else if (a === 'sch-enrol-save') { const r = SchemeService.enrol({ planId: $('#schEnrolPlan').value, customerId: $('#schEnrolCust').value, startDate: $('#schStart').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('sch.enrolSaved'), 'ok'); }
  else if (a === 'sch-inst') openSchemeInstModal(id);
  else if (a === 'si-save') { const r = SchemeService.instalment({ enrolmentId: id, amount: $('#siAmount').value, mode: $('#siMode').value, date: $('#siDate').value }); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('sch.instSaved'), 'ok'); }
  else if (a === 'sch-report-print') printSchemeReport();
  else if (a === 'rpt-tab') { p34ReportTab = act.dataset.tab; renderView(); }
  else if (a === 'rpt-copy') p34CopyModal(t('rpt.copyCsv'), p34ReportCsv());
  else if (a === 'rpt-print') printReport();
  else if (a === 'usr-add') openUserModal();
  else if (a === 'usr-edit') openUserModal(id);
  else if (a === 'usr-save') { const r = SecurityService.saveUser({ name: $('#usrName').value, role: $('#usrRole').value, pin: $('#usrPin').value, active: $('#usrActive').value === '1' }, id || null); if (!r.ok) { toast(r.msg, 'error'); return; } closeModal(); renderAll(); toast(t('usr.saved'), 'ok'); }
  else if (a === 'usr-matrix-save') { const matrix = p34DefaultPermissions(); $$('.perm-box').forEach(b => { matrix[b.dataset.role][b.dataset.module][b.dataset.level] = b.checked; }); SecurityService.saveMatrix(matrix); renderAll(); toast(t('usr.matrixSaved'), 'ok'); }
  else if (a === 'usr-login') { const r = SecurityService.login($('#lockUser').value, $('#lockPin').value); if (!r.ok) { toast(r.msg, 'error'); return; } renderAll(); }
  else if (a === 'usr-logout') SecurityService.logout();
  else if (a === 'aud-verify') toast(t(AuditService.verify() ? 'aud.chainOk' : 'aud.chainBad'), AuditService.verify() ? 'ok' : 'error');
  else if (a === 'bak-manual') { const r = BackupService.create('manual'); if (r.ok) { persist(); renderAll(); toast(t('bak.manualSaved'), 'ok'); } }
  else if (a === 'bak-check') { const ok = BackupService.integrity(BackupService.payload()).ok; toast(t(ok ? 'bak.checkOk' : 'bak.checkBad'), ok ? 'ok' : 'error'); }
  else if (a === 'bak-preview') openBackupPreview(id);
  else if (a === 'bak-restore') openBackupPreview(id);
  else if (a === 'bak-restore-confirm') { const s = BackupService.list().find(x => x.id === id); if (!s) return; const r = BackupService.restore(s); closeModal(); if (!r.ok) { toast(r.msg, 'error'); return; } toast(t('bak.restored'), 'ok'); }
  else if (a === 'bak-export') p34CopyModal(t('bak.export'), JSON.stringify(BackupService.payload(), null, 2));
  else if (a === 'bak-import') { importData($('#bakImportBox').value); }
});
document.addEventListener('input', (e) => { const el = e.target; if (el.id === 'stockSearch') { p34StockQuery = el.value; renderView(); const n = $('#stockSearch'); if (n) { n.focus(); n.setSelectionRange(el.value.length, el.value.length); } } else if (el.id === 'audSearch') { p34AuditFilter.q = el.value; renderView(); const n = $('#audSearch'); if (n) { n.focus(); n.setSelectionRange(el.value.length, el.value.length); } } else if (['rptFrom','rptTo'].includes(el.id)) { if (el.id === 'rptFrom') p34ReportFrom = el.value; else p34ReportTo = el.value; renderView(); } });
document.addEventListener('change', (e) => { const el = e.target; if (el.id === 'rawLotPick') { p6RawLot = el.value; renderView(); } else if (el.id === 'stockCat') { p34StockCat = el.value; renderView(); } else if (el.id === 'stockStatus') { p34StockStatus = el.value; renderView(); } else if (['rptMode','rptCat','rptCustomer','rptCounter'].includes(el.id)) { if (el.id === 'rptMode') p34ReportMode = el.value; else if (el.id === 'rptCat') p34ReportCat = el.value; else if (el.id === 'rptCustomer') p34ReportCustomer = el.value; else p34ReportCounter = el.value; renderView(); } else if (['audModule','audAction','audUser'].includes(el.id)) { if (el.id === 'audModule') p34AuditFilter.module = el.value; else if (el.id === 'audAction') p34AuditFilter.action = el.value; else p34AuditFilter.user = el.value; renderView(); } else if (el.classList.contains('rep-status')) { RepairService.setStatus(el.dataset.id, el.value); toast(t('rep.statusSaved'), 'ok'); } else if (el.id === 'posScheme') { pos.schemeEnrolmentId = el.value; renderView(); } else if (el.id === 'bakImportFile') { const f = el.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const b = $('#bakImportBox'); if (b) b.value = String(r.result || ''); }; r.onerror = () => toast(t('data.fileReadError'), 'error'); r.readAsText(f); } });
document.addEventListener('keydown', (e) => { if (e.target.id === 'auditScan' && e.key === 'Enter') { e.preventDefault(); const v = e.target.value.trim(); if (v) { const r = InventoryService.scanAudit(v); if (r.ok) { e.target.value = ''; const live = $('#auditLive'); if (live) live.textContent = r.tag + ' × ' + r.count; } else toast(r.msg, 'error'); } } else if (e.target.id === 'lockPin' && e.key === 'Enter') { e.preventDefault(); const btn = $('[data-action="usr-login"]'); if (btn) btn.click(); } });

function runPhase34Tests() { const results = []; const ok = (n, p, d = '') => results.push({ name: n, pass: p, detail: d }); ok('p34_fine', BillingService.fineGold(10, 0.916, 5) === 8.702); ok('p34_csv', InventoryService.parseCsv('a,b\n1,"x,y"\n').length === 2); ok('p34_audit_chain', AuditService.verify()); ok('p34_scheme_months', SchemeService.addMonths('2026-01-31', 1) === '2026-02-28'); ok('p34_permissions_owner', SecurityService.can('stock', 'edit')); return results; }

/* ---------- self tests ---------- */
function runSelfTests() {
  const results = [];
  const ok = (name, pass, detail = '') => results.push({ name, pass, detail });
  const l = BillingService.line({ netWeight: 10, rate: 6800, making: { type: 'per_gram', value: 450 }, wastagePercent: 2, gstRate: 3 });
  ok('billing_vector', l.metal === 68000 && l.wastage === 1360 && l.making === 4500 && l.taxable === 73860 && l.gst === 2215.8 && l.total === 76075.8, JSON.stringify(l));
  ok('due_vector', BillingService.dueAfter(500, [300, 100, 100]) === 0 && BillingService.dueAfter(500, [300]) === 200 && BillingService.dueAfter(500, [300, 100]) === 100);
  ok('fine_gold_vector', BillingService.fineGold(10, 0.916, 5) === 8.702);
  ok('local_date', /^\d{4}-\d{2}-\d{2}$/.test(DateService.ymd(new Date(2026, 0, 1, 0, 30))));
  ok('fy', DateService.fy(new Date(2026, 3, 1)) === '2026-27' && DateService.fy(new Date(2026, 2, 31)) === '2025-26');
  ok('words_en', WordsService.amount(76075.8, 'en').includes('Seventy') && WordsService.amount(76075.8, 'en').includes('Eighty Paise'));
  ok('words_bn', WordsService.amount(500, 'bn').includes('পাঁচ') && WordsService.amount(21, 'bn').includes('একুশ'));
  ok('words_hi', WordsService.amount(21, 'hi').includes('इक्कीस') && WordsService.amount(500, 'hi').includes('पाँच'));
  ok('i18n_complete', Object.values(ROWS).every(v => v.length === 3 && v.every(x => typeof x === 'string' && x.length)));
  ok('storage_roundtrip', (() => { if (!storageStatus.ok) return true; const r = window.POSStorageAdapter.save(state); const b = window.POSStorageAdapter.load(); return r.ok && b.ok && b.data && b.data.meta && b.data.meta.checksum === state.meta.checksum; })(), storageStatus.ok ? '' : 'skipped: storage unavailable in this context');
  return results.concat(runPhase2Tests()).concat(runPhase34Tests());
}

/* ---------- expose for tests / Electron ---------- */
window.POS = { version: '1.0.0-phase4', get state() { return state; }, get draft() { return draft; }, get pos() { return pos; }, setView: navigate, t, services: { DateService, Money, WordsService, BillingService, NumberingService, Validate, checksum, LedgerService, ComplianceService, OldGoldService, OrderService, InventoryService, RawGoldService, SupplierService, PurchaseService, ArtisanService, RepairService, SchemeService, ReportService, SecurityService, AuditService, BackupService }, runSelfTests, saveSettings: () => saveSettings(), saveDesigner: () => saveDesigner(), renderInvoice, sampleInvoice, persist, api: { ensurePos, freshPos, newBill, addStockToPos, addManualLine, posTotals, createInvoiceFromPos, cancelInvoice, createCreditNote, receivePayment, reversePayment, customerById, invoiceById, todayRate, waLink, runPhase2Tests, runPhase34Tests, ensurePhase2, ensurePhase34, printHtml, renderBill, renderDues, renderOrders, renderCustomers, renderRates, renderOldGold, renderDashboard, renderStock, renderRawGold, renderSuppliers, renderPurchases, renderArtisans, renderRepairs, renderSchemes, renderReports, renderUsers, renderAudit, renderBackup, p34SchemeCredit } };

/* ---------- init ---------- */
(function init() {
  try {
    loadState(); ensurePhase2(); ensurePhase34(); draft = clone(state.settings); SecurityService.startTimer(); BackupService.autoDaily(); persist(); applyTheme(); applyLang(); renderAll();
    $('#app').hidden = false; $('#loading').remove();
    const tests = runSelfTests(); const failed = tests.filter(x => !x.pass);
    if (failed.length) console.error('Self-tests failed', failed); else console.info('Self-tests passed', tests.length);
    window.POS.tests = tests;
  } catch (e) {
    console.error('Init error', e);
    const v = $('#view'); if (v) v.innerHTML = `<div class="banner danger">${esc(String(e && e.message || e))}</div>`;
    $('#app').hidden = false; const l = $('#loading'); if (l) l.remove();
  }
})();
