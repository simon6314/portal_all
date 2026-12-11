// 字形小達人：看注音手寫國字，用 Google 手寫辨識比對答案
const WRONG_KEY = 'zhuyin_wrong_v1';
const STAT_KEY = 'zhuyin_stats_v1';
const HW_URL = 'https://inputtools.google.com/request?ime=handwriting&app=mobilesearch&cs=1&oe=UTF-8';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const Q = BANK.map(([word, ch, zy, lv, wrong]) => ({ id: word + ch, word, ch, zy, lv, wrong: wrong || '' }));
let level = 1, count = 10;
let wrongBook = load(WRONG_KEY, {});   // id → { n: 錯幾次, ok: 連續答對 }
let stats = load(STAT_KEY, { total: 0, right: 0, best: 0 });
let game = null;
let mode = load('zhuyin_mode', 'hand');   // hand：看注音寫國字；sound：看國字寫注音
const wk = q => (mode === 'sound' ? 'zy:' : '') + q.id;

// ── 注音（直排，聲調在右邊）──
function zhuyinHtml(zy) {
  let light = false, tone = '', body = zy;
  if (body.startsWith('˙')) { light = true; body = body.slice(1); }
  const last = body.slice(-1);
  if ('ˊˇˋ'.includes(last)) { tone = last; body = body.slice(0, -1); }
  return `<span class="zy">${light ? '<i class="light">˙</i>' : ''}<span class="zy-col">${[...body].map(c => `<i>${c}</i>`).join('')}</span>${tone ? `<i class="tone">${tone}</i>` : ''}</span>`;
}
function wordHtml(q, reveal, state) {
  // 疊字（例如「莘莘」「寥寥」）只在最後一個字放注音框，前面的同一個字做「同上」的標示
  const chars = [...q.word], last = chars.lastIndexOf(q.ch);
  return chars.map((c, i) => {
    if (c !== q.ch) return `<span class="tile">${esc(c)}</span>`;
    if (i !== last) {
      return mode === 'sound'
        ? `<span class="tile twin"><span class="hl">${esc(c)}</span></span>`
        : `<span class="tile twin"><span class="box small ${state || ''}">${reveal ? esc(c) : ''}</span></span>`;
    }
    if (mode === 'sound') return `<span class="tile target sound ${state || ''}"><span class="hl">${esc(c)}</span><span class="zbox">${reveal ? zhuyinHtml(q.zy) : (typed() ? zhuyinHtml(typed()) : '<b class="qm">？</b>')}</span></span>`;
    return `<span class="tile target ${state || ''}"><span class="box">${reveal ? esc(c) : ''}</span>${zhuyinHtml(q.zy)}</span>`;
  }).join('');
}

// ── 首頁 ──
function renderHome() {
  [0, 1, 2, 3].forEach(lv => { $('cnt' + lv).textContent = Q.filter(q => !lv || q.lv === lv).length + ' 題'; });
  $('wrongCnt').textContent = Q.filter(q => wrongBook[wk(q)]).length;
  $('modes').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === mode));
  $('modeTip').textContent = mode === 'sound' ? '看詞語裡標出來的字，用下方的注音鍵盤拼出讀音和聲調。' : '在格子裡用手指寫字，寫完按「送出」，系統會自動辨識。';
  $('wrongBtn').disabled = $('wrongCnt').textContent === '0';
  const rate = stats.total ? Math.round(stats.right / stats.total * 100) : 0;
  $('stats').innerHTML = `<div><b>${stats.total}</b><small>寫過的字</small></div><div><b>${rate}%</b><small>正確率</small></div><div><b>${stats.best}</b><small>最高連對</small></div>`;
  show('home');
}
function show(id) { ['home', 'quiz', 'done'].forEach(s => $(s).classList.toggle('hidden', s !== id)); window.scrollTo(0, 0); if (id === 'quiz') { $('handArea').classList.toggle('hidden', mode === 'sound'); $('soundArea').classList.toggle('hidden', mode !== 'sound'); if (mode === 'hand') sizePad(); } }

$('modes').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; mode = b.dataset.m; save('zhuyin_mode', mode); renderHome(); });
$('levels').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; level = +b.dataset.lv; $('levels').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
$('counts').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; count = +b.dataset.n; $('counts').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); });
$('startBtn').addEventListener('click', () => start(shuffle(Q.filter(q => !level || q.lv === level)).slice(0, count)));
$('wrongBtn').addEventListener('click', () => start(shuffle(Q.filter(q => wrongBook[wk(q)])).slice(0, 20), true));
$('quitBtn').addEventListener('click', () => { if (!game || game.i === 0 || confirm('要結束這一回合嗎？')) renderHome(); });

// ── 作答 ──
function start(list, isReview) {
  if (!list.length) return;
  game = { list, i: 0, score: 0, streak: 0, wrongs: [], review: !!isReview, tries: 0 };
  show('quiz');
  nextQ();
}
function nextQ() {
  const q = game.list[game.i];
  game.tries = 0;
  $('qNo').textContent = `${game.i + 1}/${game.list.length}`;
  $('qScore').textContent = game.score;
  $('barFill').style.width = (game.i / game.list.length * 100) + '%';
  $('word').className = 'word len' + [...q.word].length;
  $('word').innerHTML = wordHtml(q);
  $('result').classList.add('hidden');
  clearPad(); clearKeys();
}

function finishQ(correct, got) {
  const q = game.list[game.i];
  const first = game.tries === 0;
  stats.total++;
  if (correct) {
    stats.right++;
    if (first) { game.score += game.streak >= 2 ? 15 : 10; game.streak++; } else game.streak = 0;
    stats.best = Math.max(stats.best, game.streak);
    const w = wrongBook[wk(q)];
    if (w) { w.ok = (w.ok || 0) + 1; if (w.ok >= 2) delete wrongBook[wk(q)]; }
  } else {
    game.streak = 0;
    wrongBook[wk(q)] = { n: ((wrongBook[wk(q)] || {}).n || 0) + 1, ok: 0 };
    if (!game.wrongs.includes(q)) game.wrongs.push(q);
  }
  save(WRONG_KEY, wrongBook); save(STAT_KEY, stats);
  $('qScore').textContent = game.score;
  $('word').innerHTML = wordHtml(q, true, correct ? 'ok' : 'bad');
  const s = $('streak');
  s.classList.toggle('hidden', game.streak < 2);
  s.textContent = `🔥 連對 ${game.streak} 題！`;
  showResult(q, correct, got);
  if (correct) burst();
}

const stripTone = z => z.replace(/[ˊˇˋ˙]/g, '');
function answerHtml(q) {
  return mode === 'sound'
    ? `<div class="answer sound"><span>${esc(q.ch)}</span>${zhuyinHtml(q.zy)}</div>`
    : `<div class="answer">${esc(q.ch)}</div>`;
}
function explainHtml(q) {
  const e = (typeof EXPLAIN !== 'undefined' && EXPLAIN[q.word]) || null;
  if (!e) return '';
  return `<div class="explain"><p><b>📖 意思</b>${esc(e[0])}</p><p><b>💡 記住</b>${esc(e[1])}</p></div>`;
}
function showResult(q, correct, got) {
  const last = game.i === game.list.length - 1;
  const toneOnly = mode === 'sound' && !correct && got && stripTone(got) === stripTone(q.zy);
  const wrongHint = toneOnly ? '<p class="hint">只差聲調！再注意一下是第幾聲。</p>' : mode === 'hand' && !correct && got && got === q.wrong ? `<p class="hint">「${esc(got)}」是常見錯字，記住是「${esc(q.ch)}」喔！</p>` : '';
  $('resCard').className = 'res-card ' + (correct ? 'ok' : 'bad');
  $('resCard').innerHTML = correct
    ? `<div class="res-big">⭕</div><h3>${['答對了！', '太厲害了！', '完全正確！', '好棒！'][Math.floor(Math.random() * 4)]}</h3>
       ${answerHtml(q)}<p class="sub">${esc(q.word)}</p>${explainHtml(q)}
       <div class="res-btns"><button type="button" class="primary" data-act="next">${last ? '看成績' : '下一題 →'}</button></div>`
    : `<div class="res-big">❌</div><h3>${!got ? '再想想看' : mode === 'sound' ? `你拼的是 ${esc(got)}` : `辨識成「${esc(got)}」`}</h3>${wrongHint}
       <p class="sub">正確答案是</p>${answerHtml(q)}<p class="sub">${esc(q.word)}</p>${explainHtml(q)}
       <div class="res-btns">
         <button type="button" data-act="retry">✍️ 照著再${mode === 'sound' ? '拼' : '寫'}一次</button>
         <button type="button" class="primary" data-act="next">${last ? '看成績' : '下一題 →'}</button>
       </div>
       ${got && mode === 'hand' ? '<button type="button" class="linkish" data-act="override">我明明寫對了，是辨識錯誤</button>' : ''}`;
  $('result').classList.remove('hidden');
}
$('result').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'next') { game.i++; if (game.i >= game.list.length) return finish(); nextQ(); }
  if (act === 'retry') { game.tries++; $('result').classList.add('hidden'); clearPad(); clearKeys(); $('word').innerHTML = wordHtml(game.list[game.i], true, 'ghost'); }
  if (act === 'override') {
    // 辨識錯誤：把剛才的錯誤記錄改回答對
    const q = game.list[game.i];
    stats.right++; delete wrongBook[wk(q)]; game.wrongs = game.wrongs.filter(x => x !== q);
    if (game.tries === 0) { game.score += 10; game.streak++; }
    save(WRONG_KEY, wrongBook); save(STAT_KEY, stats);
    $('qScore').textContent = game.score;
    $('word').innerHTML = wordHtml(q, true, 'ok');
    showResult(q, true); burst();
  }
});

function finish() {
  const n = game.list.length, right = n - game.wrongs.length;
  const pct = Math.round(right / n * 100);
  const face = pct === 100 ? '🏆' : pct >= 80 ? '🎉' : pct >= 60 ? '💪' : '📚';
  const msg = pct === 100 ? '全對！你是字形小達人！' : pct >= 80 ? '很棒，只差一點點！' : pct >= 60 ? '不錯喔，錯的再練一次就記住了' : '多練幾次一定會進步！';
  $('doneCard').innerHTML = `<div class="done-face">${face}</div><h2>${msg}</h2>
    <div class="done-score"><b>${game.score}</b><small>分</small></div>
    <p class="sub">答對 ${right} / ${n} 題</p>
    ${game.wrongs.length ? `<h3>要再加油的字</h3><div class="wrong-list">${game.wrongs.map(q => `<span><b>${esc(q.ch)}</b>${mode === 'sound' ? `<em>${esc(q.zy)}</em>` : ''}<small>${esc(q.word)}</small></span>`).join('')}</div>` : ''}
    <div class="res-btns col">
      ${game.wrongs.length ? '<button type="button" class="primary big" id="againWrong">✍️ 再練這幾題</button>' : ''}
      <button type="button" class="big ${game.wrongs.length ? 'ghost' : 'primary'}" id="toHome">回首頁</button>
    </div>`;
  show('done');
  if (pct >= 80) setTimeout(burst, 200);
  const wr = game.wrongs.slice();
  $('toHome').addEventListener('click', renderHome);
  if ($('againWrong')) $('againWrong').addEventListener('click', () => start(shuffle(wr), true));
}

// ── 手寫板 ──
const pad = $('pad'), ctx = pad.getContext('2d');
let strokes = [], cur = null, t0 = 0;
function sizePad() {
  const w = Math.min(pad.parentElement.clientWidth, 360);
  const dpr = window.devicePixelRatio || 1;
  pad.style.width = pad.style.height = w + 'px';
  pad.width = pad.height = Math.round(w * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  redraw();
}
function redraw() {
  const w = pad.clientWidth;
  ctx.clearRect(0, 0, w, w);
  // 田字格
  ctx.strokeStyle = 'rgba(220,120,90,.28)'; ctx.lineWidth = 1; ctx.setLineDash([6, 6]);
  ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, w); ctx.moveTo(0, w / 2); ctx.lineTo(w, w / 2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#2b2118'; ctx.lineWidth = Math.max(6, w / 36); ctx.lineCap = ctx.lineJoin = 'round';
  strokes.forEach(s => {
    ctx.beginPath();
    s.x.forEach((x, i) => (i ? ctx.lineTo(x, s.y[i]) : ctx.moveTo(x, s.y[i])));
    if (s.x.length === 1) ctx.lineTo(s.x[0] + 0.1, s.y[0]);
    ctx.stroke();
  });
  $('padHint').classList.toggle('hidden', strokes.length > 0);
}
function pos(e) { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
pad.addEventListener('pointerdown', e => {
  if (!$('result').classList.contains('hidden')) return;
  e.preventDefault(); pad.setPointerCapture(e.pointerId);
  if (!t0) t0 = Date.now();
  const [x, y] = pos(e);
  cur = { x: [x], y: [y], t: [Date.now() - t0] };
  strokes.push(cur); redraw();
});
pad.addEventListener('pointermove', e => {
  if (!cur) return;
  e.preventDefault();
  const [x, y] = pos(e);
  cur.x.push(x); cur.y.push(y); cur.t.push(Date.now() - t0);
  redraw();
});
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => pad.addEventListener(ev, () => { cur = null; }));
function clearPad() { strokes = []; cur = null; t0 = 0; redraw(); }
$('clearBtn').addEventListener('click', clearPad);
$('undoBtn').addEventListener('click', () => { strokes.pop(); redraw(); });
window.addEventListener('resize', () => { if (!$('quiz').classList.contains('hidden')) sizePad(); });

// ── 辨識 ──
async function recognize() {
  const w = pad.clientWidth;
  const body = {
    options: 'enable_pre_space',
    requests: [{ writing_guide: { writing_area_width: w, writing_area_height: w }, ink: strokes.map(s => [s.x.map(Math.round), s.y.map(Math.round), s.t]), language: 'zh_TW' }]
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(HW_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal });
    const data = await res.json();
    if (data[0] !== 'SUCCESS') throw new Error('辨識失敗');
    return (data[1][0][1] || []).map(s => [...s][0]).filter(Boolean);
  } finally { clearTimeout(timer); }
}
$('sendBtn').addEventListener('click', async () => {
  if (!strokes.length) return flash('先寫一個字喔 ✍️');
  const q = game.list[game.i];
  const btn = $('sendBtn');
  btn.disabled = true; btn.textContent = '辨識中…';
  try {
    const cands = await recognize();
    // 前 5 個候選字有答案就算對（手機手寫比較潦草）
    const top = cands.slice(0, 5);
    if (top.includes(q.ch)) finishQ(true, q.ch);
    else finishQ(false, cands[0] || '');
  } catch (err) {
    selfCheck(q);
  } finally { btn.disabled = false; btn.textContent = '送出'; }
});
// 連不上辨識服務時：讓學生自己對答案
function selfCheck(q) {
  $('word').innerHTML = wordHtml(q, true, 'ghost');
  $('resCard').className = 'res-card';
  $('resCard').innerHTML = `<div class="res-big">🤔</div><h3>現在連不上辨識服務</h3><p class="sub">自己對對看，正確答案是</p>
    <div class="answer">${esc(q.ch)}</div><p class="sub">${esc(q.word)}</p>${explainHtml(q)}
    <div class="res-btns"><button type="button" data-self="0">寫錯了</button><button type="button" class="primary" data-self="1">我寫對了</button></div>`;
  $('result').classList.remove('hidden');
}
$('resCard').addEventListener('click', e => {
  const b = e.target.closest('[data-self]'); if (!b) return;
  e.stopPropagation();
  finishQ(b.dataset.self === '1');
});

// ── 小效果 ──
function flash(msg) {
  const t = document.createElement('div'); t.className = 'flash'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 1600);
}
function burst() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const em = ['⭐', '✨', '🎉', '💯', '🌟'];
  for (let i = 0; i < 16; i++) {
    const s = document.createElement('span');
    s.className = 'pop'; s.textContent = em[i % em.length];
    s.style.left = (window.innerWidth / 2) + 'px'; s.style.top = (window.innerHeight * 0.35) + 'px';
    s.style.setProperty('--dx', (Math.random() * 260 - 130).toFixed(0) + 'px');
    s.style.setProperty('--dy', (-40 - Math.random() * 180).toFixed(0) + 'px');
    s.style.setProperty('--r', (Math.random() * 160 - 80).toFixed(0) + 'deg');
    document.body.appendChild(s); setTimeout(() => s.remove(), 1300);
  }
}

// ── 注音鍵盤（看國字寫注音）──
const KEY_ROWS = [
  ['ㄅ', 'ㄆ', 'ㄇ', 'ㄈ', 'ㄉ', 'ㄊ', 'ㄋ', 'ㄌ'],
  ['ㄍ', 'ㄎ', 'ㄏ', 'ㄐ', 'ㄑ', 'ㄒ', 'ㄓ', 'ㄔ'],
  ['ㄕ', 'ㄖ', 'ㄗ', 'ㄘ', 'ㄙ', 'ㄧ', 'ㄨ', 'ㄩ'],
  ['ㄚ', 'ㄛ', 'ㄜ', 'ㄝ', 'ㄞ', 'ㄟ', 'ㄠ', 'ㄡ'],
  ['ㄢ', 'ㄣ', 'ㄤ', 'ㄥ', 'ㄦ'],
];
const INITIALS = 'ㄅㄆㄇㄈㄉㄊㄋㄌㄍㄎㄏㄐㄑㄒㄓㄔㄕㄖㄗㄘㄙ', MEDIALS = 'ㄧㄨㄩ';
const TONES = [['', '一聲'], ['ˊ', '二聲 ˊ'], ['ˇ', '三聲 ˇ'], ['ˋ', '四聲 ˋ'], ['˙', '輕聲 ˙']];
// 像注音輸入法一樣分成：聲母、介音、韻母、聲調，按同一類會取代
let keys = { ini: '', med: '', fin: '', tone: null };
function typed() {
  const body = keys.ini + keys.med + keys.fin;
  if (!body) return '';
  if (keys.tone === '˙') return '˙' + body;
  return body + (keys.tone || '');
}
function clearKeys() { keys = { ini: '', med: '', fin: '', tone: null }; refreshKeys(); }
function refreshKeys() {
  if (mode !== 'sound' || !game) return;
  const q = game.list[game.i];
  if ($('result').classList.contains('hidden')) {
    const z = $('word').querySelector('.zbox');
    if (z) {
      // 「照著再拼一次」時，還沒按鍵前淡淡顯示答案
      const t = z.parentElement;
      t.classList.toggle('ghost', !typed() && game.tries > 0);
      z.innerHTML = typed() ? zhuyinHtml(typed()) : game.tries > 0 ? zhuyinHtml(q.zy) : '<b class="qm">？</b>';
    }
  }
  $('kbd').querySelectorAll('[data-k]').forEach(b => {
    const k = b.dataset.k;
    b.classList.toggle('on', k === keys.ini || k === keys.med || k === keys.fin);
  });
  $('tones').querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', keys.tone === b.dataset.t));
  $('zySend').disabled = !(keys.ini + keys.med + keys.fin) || keys.tone === null;
}
function buildKeyboard() {
  $('kbd').innerHTML = KEY_ROWS.map(r => `<div class="krow">${r.map(k => `<button type="button" class="key${INITIALS.includes(k) ? ' ini' : MEDIALS.includes(k) ? ' med' : ' fin'}" data-k="${k}">${k}</button>`).join('')}</div>`).join('');
  $('tones').innerHTML = TONES.map(([t, label]) => `<button type="button" class="tone-key" data-t="${t}">${label}</button>`).join('');
}
$('kbd').addEventListener('click', e => {
  const b = e.target.closest('[data-k]'); if (!b) return;
  const k = b.dataset.k;
  const slot = INITIALS.includes(k) ? 'ini' : MEDIALS.includes(k) ? 'med' : 'fin';
  keys[slot] = keys[slot] === k ? '' : k;   // 再按一次同一個鍵就取消
  refreshKeys();
});
$('tones').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; keys.tone = keys.tone === b.dataset.t ? null : b.dataset.t; refreshKeys(); });
$('zyBack').addEventListener('click', () => {
  if (keys.tone !== null) keys.tone = null; else if (keys.fin) keys.fin = ''; else if (keys.med) keys.med = ''; else keys.ini = '';
  refreshKeys();
});
$('zySend').addEventListener('click', () => {
  const q = game.list[game.i], got = typed();
  if (!got) return;
  finishQ(got === q.zy, got);
});
buildKeyboard();

renderHome();
