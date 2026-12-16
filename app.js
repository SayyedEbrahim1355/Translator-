/* مترجم سخنگوی آفلاین — app.js
 * فارسی / English / العربية — مکالمه دوطرفه
 *
 * سه موتور مستقل و قابل تعویض:
 *   1) STT  : پلاگین Capacitor SpeechRecognition (بومی اندروید، آفلاین با بسته‌های زبان) یا window.OfflineSTT (مثلاً Vosk)
 *   2) ترجمه: window.OfflineTranslator  →  NLLB محلی (Transformers.js)  →  عبارت‌نامه داخلی
 *   3) TTS  : پلاگین Capacitor TextToSpeech (موتور آفلاین اندروید)
 * در مرورگر دسکتاپ برای تست، از Web Speech API استفاده می‌شود (ممکن است آنلاین باشد).
 */
'use strict';

/* ======================== تنظیمات زبان‌ها ======================== */
const LANGS = {
  fa: { name: 'فارسی',    stt: 'fa-IR', tts: 'fa-IR', nllb: 'pes_Arab', dir: 'rtl' },
  en: { name: 'English',  stt: 'en-US', tts: 'en-US', nllb: 'eng_Latn', dir: 'ltr' },
  ar: { name: 'العربية',  stt: 'ar-SA', tts: 'ar-SA', nllb: 'arb_Arab', dir: 'rtl' },
};

const state = {
  lang: { A: 'fa', B: 'en' },
  speak: true,
  pivot: true,
  rate: 1,
  busy: false,
  stopCurrent: null,   // تابع توقف ضبط جاری
  engines: { stt: '—', mt: '—', tts: '—' },
};

const $ = (id) => document.getElementById(id);
const other = (s) => (s === 'A' ? 'B' : 'A');

/* دسترسی به پلاگین‌های Capacitor (فقط در نسخه APK موجودند) */
const cap = (name) => (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform())
  ? (Capacitor.Plugins || {})[name] : null;

/* ======================== ابزارهای UI ======================== */
function toast(msg, ms = 2600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function updateNet() {
  const on = navigator.onLine;
  $('netDot').className = 'dot ' + (on ? 'online' : 'offline');
  $('netText').textContent = on ? 'آنلاین' : 'حالت آفلاین';
}

const BADGE = { fa: 'فا', en: 'EN', ar: 'ع' };
function updateBadges() {
  $('badgeA').textContent = BADGE[state.lang.A];
  $('badgeB').textContent = BADGE[state.lang.B];
}

function fillSelect(sel, value) {
  sel.innerHTML = '';
  for (const [code, l] of Object.entries(LANGS)) {
    const o = document.createElement('option');
    o.value = code; o.textContent = l.name;
    sel.appendChild(o);
  }
  sel.value = value;
}

function clearEmpty(side) {
  const e = $('log' + side).querySelector('.empty');
  if (e) e.remove();
}

function showEmpty() {
  for (const s of ['A', 'B']) {
    const log = $('log' + s);
    if (!log.children.length) {
      log.innerHTML = '<div class="empty"><svg class="ic"><use href="#i-chat"/></svg><span>دکمه میکروفن را بزنید، صحبت کنید<br>و دوباره بزنید تا ترجمه شود.</span></div>';
    }
  }
}

/** افزودن حباب پیام؛ برای ویرایش حباب موقت، عنصر را برمی‌گرداند */
function addBubble(side, text, cls, lang, replayable) {
  clearEmpty(side);
  const log = $('log' + side);
  const el = document.createElement('div');
  el.className = 'msg ' + cls;
  setBubble(el, text, lang, replayable);
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}

function setBubble(el, text, lang, replayable) {
  el.innerHTML = '';
  const small = document.createElement('small');
  small.textContent = lang ? LANGS[lang].name : '';
  const span = document.createElement('span');
  span.textContent = text;
  span.dir = 'auto';
  el.append(small, span);
  if (replayable && text) {
    const b = document.createElement('button');
    b.className = 'replay'; b.type = 'button'; b.title = 'پخش دوباره'; b.setAttribute('aria-label', 'پخش دوباره'); b.innerHTML = '<svg class="ic"><use href="#i-volume"/></svg>';
    b.onclick = () => speak(text, lang);
    el.appendChild(b);
  }
}

function setHint(side, text) { $('hint' + side).textContent = text; }

/* ======================== ۱) تشخیص گفتار (STT) ======================== */
/**
 * شروع ضبط. تابعی برمی‌گرداند که ضبط را متوقف می‌کند.
 * promise نتیجه نهایی در result.done قرار دارد.
 */
function startListening(lang, onPartial) {
  const code = LANGS[lang].stt;

  /* الف) موتور سفارشی (مثلاً پلاگین Vosk که خودتان می‌نویسید) */
  if (window.OfflineSTT) {
    state.engines.stt = 'OfflineSTT (سفارشی)';
    return window.OfflineSTT.start(lang, onPartial);   // باید {stop, done} برگرداند
  }

  /* ب) پلاگین بومی اندروید */
  const SR = cap('SpeechRecognition');
  if (SR) {
    state.engines.stt = 'Android SpeechRecognizer';
    let last = '';
    let resolveDone, rejectDone;
    const done = new Promise((res, rej) => { resolveDone = res; rejectDone = rej; });
    const handles = [];
    let finished = false;
    const finish = (txt) => {
      if (finished) return;
      finished = true;
      handles.forEach((h) => h && h.remove && h.remove());
      resolveDone(txt || last);
    };

    (async () => {
      try {
        const perm = await SR.requestPermissions();
        if (perm.speechRecognition && perm.speechRecognition !== 'granted') {
          throw new Error('دسترسی میکروفن داده نشده است.');
        }
        handles.push(await SR.addListener('partialResults', (d) => {
          if (d.matches && d.matches[0]) { last = d.matches[0]; onPartial(last); }
        }));
        handles.push(await SR.addListener('listeningState', (d) => {
          if (d.status === 'stopped') setTimeout(() => finish(last), 150);
        }));
        const r = await SR.start({ language: code, maxResults: 1, partialResults: true, popup: false, prompt: '' });
        if (r && r.matches && r.matches[0]) finish(r.matches[0]);
      } catch (e) {
        finished = true;
        rejectDone(e);
      }
    })();

    return { stop: () => { try { SR.stop(); } catch (_) {} setTimeout(() => finish(last), 1200); }, done };
  }

  /* ج) Web Speech API (فقط برای تست روی کامپیوتر) */
  const WSR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (WSR) {
    state.engines.stt = 'Web Speech API (تست؛ احتمالاً آنلاین)';
    const rec = new WSR();
    rec.lang = code; rec.interimResults = true; rec.continuous = false;
    let last = '';
    const done = new Promise((res, rej) => {
      rec.onresult = (ev) => {
        last = Array.from(ev.results).map((r) => r[0].transcript).join(' ');
        onPartial(last);
      };
      rec.onerror = (ev) => rej(new Error('خطای تشخیص گفتار: ' + ev.error));
      rec.onend = () => res(last);
    });
    rec.start();
    return { stop: () => rec.stop(), done };
  }

  throw new Error('موتور تشخیص گفتار در دسترس نیست. از ورودی متنی استفاده کنید.');
}

/* ======================== ۲) ترجمه ======================== */

/* --- ۲.الف) عبارت‌نامه داخلی (کاملاً آفلاین، بدون مدل) --- */
const PHRASES = [
  { en: 'hello', fa: 'سلام', ar: 'مرحبا' },
  { en: 'good morning', fa: 'صبح بخیر', ar: 'صباح الخير' },
  { en: 'good evening', fa: 'عصر بخیر', ar: 'مساء الخير' },
  { en: 'thank you', fa: 'متشکرم', ar: 'شكرا لك' },
  { en: 'you are welcome', fa: 'خواهش می‌کنم', ar: 'عفوا' },
  { en: 'please', fa: 'لطفا', ar: 'من فضلك' },
  { en: 'yes', fa: 'بله', ar: 'نعم' },
  { en: 'no', fa: 'نه', ar: 'لا' },
  { en: 'excuse me', fa: 'ببخشید', ar: 'عفوا' },
  { en: 'i am sorry', fa: 'متاسفم', ar: 'أنا آسف' },
  { en: 'how are you', fa: 'حال شما چطور است', ar: 'كيف حالك' },
  { en: 'i am fine', fa: 'من خوبم', ar: 'أنا بخير' },
  { en: 'what is your name', fa: 'اسم شما چیست', ar: 'ما اسمك' },
  { en: 'my name is', fa: 'اسم من', ar: 'اسمي' },
  { en: 'i do not understand', fa: 'متوجه نمی‌شوم', ar: 'لا أفهم' },
  { en: 'please speak slowly', fa: 'لطفا آهسته صحبت کنید', ar: 'من فضلك تحدث ببطء' },
  { en: 'where is the bathroom', fa: 'دستشویی کجاست', ar: 'أين الحمام' },
  { en: 'where is the hospital', fa: 'بیمارستان کجاست', ar: 'أين المستشفى' },
  { en: 'i need help', fa: 'به کمک نیاز دارم', ar: 'أحتاج إلى مساعدة' },
  { en: 'call a doctor', fa: 'یک پزشک خبر کنید', ar: 'اتصل بالطبيب' },
  { en: 'how much is this', fa: 'این چند است', ar: 'كم سعر هذا' },
  { en: 'i want water', fa: 'آب می‌خواهم', ar: 'أريد ماء' },
  { en: 'i am hungry', fa: 'گرسنه‌ام', ar: 'أنا جائع' },
  { en: 'where is the hotel', fa: 'هتل کجاست', ar: 'أين الفندق' },
  { en: 'i do not speak english', fa: 'انگلیسی بلد نیستم', ar: 'لا أتكلم الإنجليزية' },
  { en: 'goodbye', fa: 'خداحافظ', ar: 'مع السلامة' },
];

function normalize(s) {
  return s.toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')      // اعراب و کشیده
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').replace(/ۀ|ة/g, 'ه')
    .replace(/[.,!?؟،؛:"'()\-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

function phrasebookTranslate(text, from, to) {
  const q = new Set(normalize(text).split(' ').filter(Boolean));
  if (!q.size) return null;
  let best = null, bestScore = 0;
  for (const p of PHRASES) {
    const t = new Set(normalize(p[from]).split(' ').filter(Boolean));
    let inter = 0;
    t.forEach((w) => { if (q.has(w)) inter++; });
    const score = inter / (t.size + q.size - inter);   // Jaccard
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return bestScore >= 0.6 ? best[to] : null;
}

/* --- ۲.ب) مدل NLLB محلی با Transformers.js (اختیاری) ---
 * فایل‌های لازم:  lib/transformers.min.js  +  lib/ort-wasm*.wasm  +  models/nllb-200-distilled-600M/...
 */
let nllbPromise = null;
function loadNLLB() {
  if (nllbPromise) return nllbPromise;
  nllbPromise = (async () => {
    try {
      const mod = await import('./lib/transformers.min.js');
      mod.env.allowRemoteModels = false;
      mod.env.allowLocalModels = true;
      mod.env.localModelPath = './models/';
      mod.env.backends.onnx.wasm.wasmPaths = './lib/';
      mod.env.backends.onnx.wasm.numThreads = 1;
      return await mod.pipeline('translation', 'nllb-200-distilled-600M', { quantized: true });
    } catch (e) {
      console.warn('NLLB در دسترس نیست:', e);
      return null;
    }
  })();
  return nllbPromise;
}

async function mtDirect(text, from, to) {
  if (from === to) return text;

  if (window.OfflineTranslator) {
    state.engines.mt = window.OfflineTranslator.name || 'OfflineTranslator (سفارشی)';
    return await window.OfflineTranslator.translate(text, from, to);
  }

  const pipe = await loadNLLB();
  if (pipe) {
    state.engines.mt = 'NLLB-200 محلی';
    const out = await pipe(text, { src_lang: LANGS[from].nllb, tgt_lang: LANGS[to].nllb, max_new_tokens: 200 });
    return out[0].translation_text;
  }

  state.engines.mt = 'عبارت‌نامه داخلی (محدود)';
  const hit = phrasebookTranslate(text, from, to);
  if (hit) return hit;
  throw new Error('مدل ترجمه نصب نیست و این عبارت در عبارت‌نامه داخلی نیست.');
}

async function translate(text, from, to) {
  if (from === to) return text;
  // اگر فقط عبارت‌نامه در دسترس باشد، پیوت انگلیسی لازم نیست؛ جدول سه‌زبانه است.
  try {
    return await mtDirect(text, from, to);
  } catch (e) {
    const needPivot = state.pivot && from !== 'en' && to !== 'en' && !(window.OfflineTranslator && window.OfflineTranslator.handlesPivot);
    if (!needPivot) throw e;
    const mid = await mtDirect(text, from, 'en');
    return await mtDirect(mid, 'en', to);
  }
}

/* ======================== ۳) تبدیل متن به گفتار (TTS) ======================== */
async function speak(text, lang) {
  if (!text) return;
  const code = LANGS[lang].tts;
  try {
    const TTS = cap('TextToSpeech');
    if (TTS) {
      state.engines.tts = 'Android TTS';
      await TTS.stop().catch(() => {});
      await TTS.speak({ text, lang: code, rate: state.rate, pitch: 1.0, volume: 1.0, category: 'ambient' });
      return;
    }
    if ('speechSynthesis' in window) {
      state.engines.tts = 'speechSynthesis (مرورگر)';
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = code; u.rate = state.rate;
      const v = speechSynthesis.getVoices().find((x) => x.lang.toLowerCase().startsWith(code.slice(0, 2)));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
      return;
    }
    throw new Error('موتور گفتار در دسترس نیست.');
  } catch (e) {
    toast('خواندن صوتی ممکن نشد. صدای ' + LANGS[lang].name + ' را در تنظیمات Text-to-speech نصب کنید.', 4200);
    console.warn(e);
  }
}

/* ======================== جریان اصلی مکالمه ======================== */
async function handleText(side, text) {
  text = (text || '').trim();
  if (!text) { toast('چیزی شنیده نشد. دوباره تلاش کنید.'); return; }

  const from = state.lang[side];
  const to = state.lang[other(side)];

  addBubble(side, text, 'mine', from, false);
  const pending = addBubble(other(side), '…', 'theirs partial', to, false);

  try {
    const out = await translate(text, from, to);
    pending.classList.remove('partial');
    setBubble(pending, out, to, true);
    $('log' + other(side)).scrollTop = 1e9;
    if (state.speak) await speak(out, to);
  } catch (e) {
    pending.classList.remove('partial');
    pending.classList.add('error');
    setBubble(pending, e.message || 'خطا در ترجمه', null, false);
  }
  renderEngineInfo();
}

async function toggleMic(side) {
  /* اگر در حال ضبط هستیم: توقف */
  if (state.stopCurrent) { state.stopCurrent(); return; }
  if (state.busy) return;

  const mic = $('mic' + side);
  const lang = state.lang[side];
  let partialBubble = null;
  state.busy = true;

  try {
    const session = startListening(lang, (txt) => {
      if (!partialBubble) partialBubble = addBubble(side, txt, 'mine partial', lang, false);
      else setBubble(partialBubble, txt, lang, false);
    });

    mic.classList.add('listening');
    setHint(side, 'در حال شنیدن… دوباره بزنید تا تمام شود');
    $('mic' + other(side)).classList.add('busy');
    state.stopCurrent = () => { session.stop(); state.stopCurrent = null; };

    const text = await session.done;
    if (partialBubble) partialBubble.remove();
    await handleText(side, text);
  } catch (e) {
    if (partialBubble) partialBubble.remove();
    toast(e.message || 'خطا در ضبط', 4000);
  } finally {
    state.busy = false;
    state.stopCurrent = null;
    mic.classList.remove('listening');
    $('mic' + other(side)).classList.remove('busy');
    setHint(side, 'برای صحبت بزنید');
  }
}

/* ======================== تنظیمات و رویدادها ======================== */
function renderEngineInfo() {
  $('engineInfo').innerHTML =
    'تشخیص گفتار: ' + state.engines.stt + '<br>' +
    'ترجمه: ' + state.engines.mt + '<br>' +
    'خروجی صدا: ' + state.engines.tts;
}

/* ---------- مدیریت مدل‌های ML Kit ---------- */
async function refreshModelStatus() {
  const ML = cap('MlKitTranslate');
  if (!ML) return;
  try {
    const { langs } = await ML.getDownloadedModels();
    const names = { fa: 'فارسی', ar: 'عربی', en: 'انگلیسی' };
    const have = ['fa', 'ar', 'en'].map((l) => (names[l] + (langs.includes(l) ? ' ✓' : ' ✗'))).join(' | ');
    $('modelStatus').textContent = 'مدل‌ها: ' + have;
  } catch (_) { $('modelStatus').textContent = 'وضعیت مدل‌ها نامشخص'; }
}

async function downloadModels() {
  const ML = cap('MlKitTranslate');
  $('btnModels').disabled = true;
  $('modelStatus').textContent = 'در حال دانلود… (به اینترنت نیاز است)';
  try {
    await ML.downloadModels({ langs: ['fa', 'ar', 'en'] });
    toast('مدل‌ها دانلود شد. از این پس آفلاین کار می‌کند.');
  } catch (e) {
    toast('دانلود ناموفق: اینترنت را بررسی کنید.', 4000);
  }
  $('btnModels').disabled = false;
  refreshModelStatus();
}

function init() {
  fillSelect($('langA'), state.lang.A);
  fillSelect($('langB'), state.lang.B);
  showEmpty();
  updateNet();
  window.addEventListener('online', updateNet);
  window.addEventListener('offline', updateNet);

  $('langA').onchange = (e) => { state.lang.A = e.target.value; updateBadges(); };
  $('langB').onchange = (e) => { state.lang.B = e.target.value; updateBadges(); };
  updateBadges();

  $('btnSwap').onclick = () => {
    [state.lang.A, state.lang.B] = [state.lang.B, state.lang.A];
    $('langA').value = state.lang.A;
    $('langB').value = state.lang.B;
    updateBadges();
  };

  $('btnFlip').onclick = () => $('panelB').classList.toggle('flipped');

  $('micA').onclick = () => toggleMic('A');
  $('micB').onclick = () => toggleMic('B');

  $('manualForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('manualInput').value;
    $('manualInput').value = '';
    handleText('A', v);
  };

  $('btnSettings').onclick = () => { renderEngineInfo(); $('settings').showModal(); };
  $('btnCloseSettings').onclick = () => $('settings').close();
  $('btnClear').onclick = () => {
    $('logA').innerHTML = ''; $('logB').innerHTML = '';
    showEmpty(); $('settings').close();
  };
  $('optSpeak').onchange = (e) => { state.speak = e.target.checked; };
  $('optPivot').onchange = (e) => { state.pivot = e.target.checked; };
  $('optRate').oninput = (e) => { state.rate = parseFloat(e.target.value); };


  /* اتصال ML Kit (فقط در APK با پلاگین MlKitTranslate) */
  const ML = cap('MlKitTranslate');
  if (ML) {
    window.OfflineTranslator = {
      name: 'Google ML Kit (آفلاین)',
      handlesPivot: true,   // ML Kit خودش فارسی↔عربی را از طریق انگلیسی انجام می‌دهد
      async translate(text, from, to) {
        try { return (await ML.translate({ text, from, to })).text; }
        catch (e) {
          const m = String(e.message || e);
          if (m.includes('MODEL_MISSING')) throw new Error('مدل ترجمه دانلود نشده. با اینترنت، از تنظیمات «دانلود مدل‌های ترجمه» را بزنید.');
          throw new Error('خطای ترجمه: ' + m);
        }
      },
    };
    $('modelBox').hidden = false;
    $('btnModels').onclick = downloadModels;
    refreshModelStatus();
  }

  /* پیش‌بارگذاری مدل ترجمه در پس‌زمینه تا اولین ترجمه سریع باشد */
  if (!window.OfflineTranslator) setTimeout(() => loadNLLB(), 1500);
}

document.addEventListener('DOMContentLoaded', init);
