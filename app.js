const INSTANCES = [
  'https://yt.chocolatemoo53.com',
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
  'https://inv.nadeko.net'
];
const USER = localStorage.getItem('mm_user');
const LS = USER ? 'mm_state:' + USER : 'mm_state';
let BASE = localStorage.getItem('mm_base') || INSTANCES[0];

const S = JSON.parse(localStorage.getItem(LS) || 'null') || { queue: [], idx: -1, playlists: {}, mods: {}, history: [] };
const save = () => localStorage.setItem(LS, JSON.stringify(S));


S.repeat = S.repeat || 'off';   // 'off' | 'all' | 'one' | número de veces
const $ = id => document.getElementById(id);
const rowsEl = $('rows');

async function api(path) {
  const order = [BASE, ...INSTANCES.filter(i => i !== BASE)];
  let err;
  for (const base of order) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(base + path, { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(res.status);
      const data = await res.json();
      BASE = base; localStorage.setItem('mm_base', base);
      return data;
    } catch (e) { clearTimeout(timer); err = e; }
  }
  throw err;
}

const fmt = s => Number.isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const applyMod = t => {
  const m = S.mods[t.id] || {};
  return { ...t, title: m.title || t.title, artist: m.artist || t.artist, cover: m.cover || t.cover };
};
const art = url => `style="background-image:url('${esc(url)}')"`;

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2500);
}

/* ---------- Audio: dos reproductores ----------
   Uno suena mientras el otro carga, así no hay silencio al cambiar. */
let audio = $('audio');
let spare = $('audio-b');
let playingId = null;  // lo que está sonando de verdad
let loading = false;
let fading = false; // la próxima entra mezclada
let endFade = null;
let playToken = 0;

const found = new Map(); // id -> promesa con la dirección de audio que funciona
const wait = ms => new Promise(ok => setTimeout(ok, ms));

// Comprueba con un <audio> aparte que la dirección carga de verdad.
function probe(url, signal) {
  return new Promise((ok, fail) => {
    const test = new Audio();
    test.preload = 'metadata';
    const end = good => {
      clearTimeout(timer);
      test.onloadedmetadata = test.onerror = null;
      test.removeAttribute('src');
      test.load();
      good ? ok(url) : fail(new Error('no carga'));
    };
    const timer = setTimeout(end, 9000, false);
    signal.addEventListener('abort', () => end(false));
    test.onloadedmetadata = () => end(true);
    test.onerror = () => end(false);
    test.src = url;
  });
}

// Las dos rutas de un servidor, a la vez.
function fromServer(base, id, signal) {
  const direct = probe(`${base}/latest_version?id=${id}&itag=140&local=true`, signal);
  const viaApi = fetch(`${base}/api/v1/videos/${id}?local=true`, { signal })
    .then(res => res.ok ? res.json() : Promise.reject(new Error(res.status)))
    .then(data => {
      const best = (data.adaptiveFormats || [])
        .filter(f => f.url && f.type && f.type.startsWith('audio/mp4'))
        .sort((a, b) => b.bitrate - a.bitrate)[0];
      if (!best) throw new Error('sin audio');
      return probe(new URL(best.url, base).href, signal);
    });
  return Promise.any([direct, viaApi]).then(url => ({ url, base }));
}

// Primero el último servidor que funcionó; si en 2,5 s no responde, compiten todos.
function findAudio(id) {
  if (found.has(id)) return found.get(id);
  const stop = new AbortController();
  const good = localStorage.getItem('mm_audio') || BASE;
  const first = fromServer(good, id, stop.signal);
  const rest = Promise.race([wait(2500), first.catch(() => {})])
    .then(() => {
      if (stop.signal.aborted) throw new Error('ya resuelto');
      return Promise.any(INSTANCES.filter(i => i !== good).map(i => fromServer(i, id, stop.signal)));
    });
  const promise = Promise.any([first, rest]).then(({ url, base }) => {
    stop.abort(); // cancela las demás pruebas
    localStorage.setItem('mm_audio', base);
    return url;
  });
  found.set(id, promise);
  promise.catch(() => found.delete(id));
  return promise;
}

function ready(el, url) {
  return new Promise((ok, fail) => {
    const done = good => {
      clearTimeout(timer);
      el.removeEventListener('canplay', yes);
      el.removeEventListener('error', no);
      good ? ok() : fail(new Error('no carga'));
    };
    const yes = () => done(true);
    const no = () => done(false);
    const timer = setTimeout(no, 15000);
    el.addEventListener('canplay', yes);
    el.addEventListener('error', no);
    el.dataset.id = '';
    el.src = url;
    el.load();
  });
}

function empty(el) {
  el.pause();
  el.dataset.id = '';
  el.removeAttribute('src');
  el.load();
}

async function playTrack(track) {
  const t = applyMod(track);
  const token = ++playToken;
  loading = true;
  if (endFade) endFade();
  renderPlayer();
  try {
    if (!(spare.dataset.id === t.id && spare.readyState >= 3)) {
      const url = await findAudio(t.id);
      if (token !== playToken) return;
      await ready(spare, url);
      if (token !== playToken) return;
    }
    [audio, spare] = [spare, audio];
    if (fading) fadeOut(spare, audio); else empty(spare);
    fading = false;
    audio.dataset.id = playingId = t.id;
    if (audio.paused) audio.currentTime = 0;
    if (!endFade) audio.volume = 1;
    loading = false;
    lyrics = [];
    await audio.play();
    if (token !== playToken) return;
    history(t);
    renderPlayer();
    prepareNext();
  } catch (e) {
    if (token !== playToken) return;
    loading = false;
    console.warn('No sonó', t.title, e);
    if (e.name !== 'NotAllowedError') {
      found.delete(t.id);
      toast(`No se pudo cargar "${t.title}"`);
      const back = S.queue.findIndex(x => x.id === playingId);
      if (back >= 0) { S.idx = back; save(); }
    } else toast('Pulsa play para empezar');
    renderPlayer();
  }
}

// Deja cargada la siguiente canción para que entre al instante.
async function prepareNext() {
  const following = S.queue[S.idx + 1];
  if (!following || loading || endFade || spare.dataset.id === following.id) return;
  try {
    const url = await findAudio(following.id);
    if (loading) return;
    await ready(spare, url);
    spare.dataset.id = following.id;
  } catch { /* se intentará al reproducirla */ }
}

function fadeOut(old, cur) {
  const start = Date.now();
  cur.volume = 0;
  const step = () => {
    const k = Math.min(1, (Date.now() - start) / ((S.mixSec || 6) * 1000));
    const [up, down] = {
      fundido: [k, 1 - k],
      subida: [k * k, k < .6 ? 1 : (1 - k) / .4]
    }[S.mixStyle] || [Math.sin(k * Math.PI / 2), Math.cos(k * Math.PI / 2)];
    cur.volume = Math.max(0, Math.min(1, up));
    old.volume = Math.max(0, Math.min(1, down));
    if (k === 1) endFade();
  };
  const timer = setInterval(step, 100);
  endFade = () => {
    clearInterval(timer);
    endFade = null;
    empty(old);
    old.volume = cur.volume = 1;
    prepareNext();
  };
}

/* ---------- Cola ---------- */
// Al tocar una canción va detrás de la actual; si no quedaba nada, sigue el resto de esa lista.
function choose(t, list = []) {
  const cur = S.queue[S.idx];
  if (cur?.id !== t.id) {
    const upcoming = S.queue.slice(S.idx + 1).filter(x => x.id !== t.id);
    const rest = upcoming.length ? upcoming : list.slice(list.findIndex(x => x.id === t.id) + 1);
    S.queue = [...S.queue.slice(0, S.idx + 1).filter(x => x.id !== t.id), t, ...rest];
    S.idx = S.queue.findIndex(x => x.id === t.id);
  }
  resetCount();
  save(); renderNext();
  playTrack(t);
}

function jump(i) {
  if (!S.queue[i]) return;
  S.idx = i; resetCount(); save(); renderNext();
  playTrack(S.queue[i]);
}

function enqueue(t) {
  S.queue.push(t); save(); renderNext(); prepareNext();
  toast('Añadida a lo que sigue');
}

function next() {
  if (S.idx < S.queue.length - 1) jump(S.idx + 1);
  else if (S.repeat === 'all') jump(0);
}
function prev() {
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  jump(S.idx - 1);
}

/* ---------- Filas y vistas ---------- */
function row(t, buttons, onPlay) {
  const el = document.createElement('div');
  el.className = 'row';
  el.dataset.id = t.id;
  el.innerHTML = `
    <div class="row-art" ${art(t.cover)}></div>
    <div class="row-text"><p class="row-title">${esc(t.title)}</p><p class="row-artist">${esc(t.artist)}</p></div>
    <span class="row-dur">${t.duration ? fmt(t.duration) : ''}</span>
    <div class="row-btns"></div>`;
  buttons.forEach(([text, label, action]) => {
    const b = document.createElement('button');
    b.className = 'icon-btn';
    b.textContent = text;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.addEventListener('click', e => { e.stopPropagation(); action(); });
    el.querySelector('.row-btns').appendChild(b);
  });
  el.addEventListener('click', onPlay);
  // Al pasar el ratón se va buscando el audio.
  let hover;
  el.addEventListener('pointerenter', () => { hover = setTimeout(() => findAudio(t.id).catch(() => {}), 200); });
  el.addEventListener('pointerleave', () => clearTimeout(hover));
  return el;
}

const songRow = (t, list, extra = []) =>
  row(t, [['+', 'Añadir a lo que sigue', () => enqueue(t)], ['♡', 'Guardar en una lista', () => listMenu(t)], ...extra], () => choose(t, list));

function renderNext() {
  const cur = S.queue[S.idx];
  $('now-row').replaceChildren(...(cur ? [row(applyMod(cur), [], () => togglePlay())] : []));
  const box = $('next-rows');
  box.innerHTML = '';
  S.queue.slice(S.idx + 1).forEach((t, n) => {
    const i = S.idx + 1 + n;
    const move = to => {
      if (to <= S.idx || to >= S.queue.length) return;
      S.queue.splice(to, 0, ...S.queue.splice(i, 1));
      save(); renderNext(); prepareNext();
    };
    box.appendChild(row(applyMod(t), [
      ['↑', 'Subir', () => move(i - 1)],
      ['↓', 'Bajar', () => move(i + 1)],
      ['✕', 'Quitar', () => { S.queue.splice(i, 1); save(); renderNext(); prepareNext(); }]
    ], () => jump(i)));
  });
  if (!box.children.length) box.innerHTML = '<p class="hint">No hay más canciones. Añade con el botón +.</p>';
}

$('clear-next').addEventListener('click', () => { S.queue = S.queue.slice(0, S.idx + 1); save(); renderNext(); });

function showView(name) {
  ['home', 'library', 'list', 'next'].forEach(v => { $('view-' + v).hidden = v !== name; });
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('is-active', t.dataset.view === name));
  window.scrollTo({ top: 0 });
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));

/* ---------- Búsqueda ---------- */
$('genres').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (chip) search(chip.dataset.q);
});
$('search-form').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (q) { $('q').blur(); search(q); }
});

let searchToken = 0;
let results = [];

async function search(q, page = 1) {
  const token = page === 1 ? ++searchToken : searchToken;
  if (page === 1) {
    results = [];
    showView('list');
    $('list-title').textContent = q;
    $('play-all').hidden = true;
    rowsEl.innerHTML = '<div class="skeleton"></div>'.repeat(6);
  }
  try {
    const data = await api(`/api/v1/search?q=${encodeURIComponent(q)}&type=video&page=${page}`);
    if (token !== searchToken) return;
    const items = (data || []).filter(i => i.type === 'video' && i.videoId).map(i => {
      const thumbs = i.videoThumbnails || [];
      const cover = (thumbs.find(x => x.quality === 'medium') || thumbs[0] || {}).url || '';
      return { id: i.videoId, title: i.title, artist: i.author || '', cover, duration: i.lengthSeconds || 0 };
    });
    if (page === 1) rowsEl.innerHTML = items.length ? '' : '<p class="hint">Sin resultados.</p>';
    $('more')?.remove();
    items.forEach(t => { results.push(t); rowsEl.appendChild(songRow(applyMod(t), results)); });
    markPlaying();
    if (!items.length) return;
    if (page === 1) findAudio(items[0].id).catch(() => {});
    const more = document.createElement('button');
    more.id = 'more';
    more.className = 'btn ghost';
    more.textContent = 'Ver más';
    more.addEventListener('click', () => { more.disabled = true; more.textContent = 'Cargando...'; search(q, page + 1); });
    rowsEl.appendChild(more);
  } catch {
    if (token !== searchToken) return;
    if (page === 1) rowsEl.innerHTML = '<p class="hint">Ninguna instancia responde. Prueba otra vez en un rato.</p>';
    else if ($('more')) { $('more').disabled = false; $('more').textContent = 'Reintentar'; }
  }
}

/* ---------- Reproductor ---------- */
function history(t) {
  S.history = [t, ...S.history.filter(x => x.id !== t.id)].slice(0, 12);
  save(); renderRecent();
}

function markPlaying() {
  const id = S.queue[S.idx]?.id;
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('is-playing', r.dataset.id === id));
}

function renderIcon() {
  $('btn-play').setAttribute('aria-label', audio.paused ? 'Reproducir' : 'Pausar');
  $('play-icon').innerHTML = audio.paused ? '<path d="M7 4l13 8-13 8z"/>' : '<path d="M7 4h4v16H7zM13 4h4v16h-4z"/>';
}

function renderPlayer() {
  renderIcon();
  const cur = S.queue[S.idx];
  markPlaying();
  if (!cur) return;
  const t = applyMod(cur);
  $('player-title').textContent = t.title;
  $('player-artist').textContent = loading ? 'Cargando…' : t.artist;
  $('player-art').style.backgroundImage = `url(${JSON.stringify(t.cover || '')})`;
  $('player-art').classList.toggle('busy', loading);
  if (!loading && 'mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, artwork: t.cover ? [{ src: t.cover }] : [] });
  }
}

function togglePlay() {
  if (!S.queue[S.idx]) return;
  if (!audio.getAttribute('src')) { if (!loading) playTrack(S.queue[S.idx]); }
  else if (audio.paused) audio.play().catch(console.warn);
  else audio.pause();
}

$('btn-play').addEventListener('click', togglePlay);
$('btn-next').addEventListener('click', next);
$('btn-prev').addEventListener('click', prev);
$('progress').addEventListener('input', e => { audio.currentTime = +e.target.value; });

[audio, spare].forEach(el => {
  const active = fn => () => { if (el === audio) fn(); };
  el.addEventListener('play', active(renderIcon));
  el.addEventListener('pause', active(renderIcon));
  el.addEventListener('emptied', active(renderIcon));
  el.addEventListener('ended', active(ended));
  el.addEventListener('timeupdate', active(() => {
    $('time').textContent = fmt(audio.currentTime);
    $('total').textContent = fmt(audio.duration);
    $('progress').max = audio.duration || 0;
    $('progress').value = audio.currentTime;
    checkSleep();
    syncLyrics();
  }));
});

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', togglePlay);
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  navigator.mediaSession.setActionHandler('nexttrack', next);
  navigator.mediaSession.setActionHandler('previoustrack', prev);
}

/* ---------- Menús ---------- */
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

function menu(title, options) {
  $('menu-title').textContent = title;
  $('menu-body').replaceChildren(...options.map(([label, action, selected]) => {
    const b = document.createElement('button');
    b.className = 'option' + (selected ? ' selected' : '');
    b.textContent = label;
    b.addEventListener('click', () => { $('menu').close(); action(); });
    return b;
  }));
  if (!$('menu').open) $('menu').showModal();
}

/* ---------- Repetir ---------- */
let repeatsLeft = 0;
const repeatName = v => ({ off: 'Repetir', all: 'Repetir todo', one: 'Repetir esta' }[v] || `Repetir ×${v}`);

function setRepeat(v) {
  S.repeat = v;
  repeatsLeft = typeof v === 'number' ? v - 1 : 0;
  save(); renderRepeat();
}
// "N veces" vale para una sola canción: al cambiar de tema se apaga.
function resetCount() { if (typeof S.repeat === 'number') setRepeat('off'); }
function renderRepeat() {
  $('btn-repeat').textContent = repeatName(S.repeat);
  $('btn-repeat').classList.toggle('on', S.repeat !== 'off');
}

$('btn-repeat').addEventListener('click', () => menu('Repetir', [
  ['No repetir', 'off'], ['Esta canción, sin parar', 'one'], ['Esta canción 2 veces', 2],
  ['Esta canción 3 veces', 3], ['Esta canción 5 veces', 5], ['Toda la cola', 'all']
].map(([label, v]) => [label, () => setRepeat(v), S.repeat === v])));

function replay() { audio.currentTime = 0; audio.play().catch(console.warn); }

function ended() {
  if (sleepAtEnd) return stopSleep('Temporizador: música detenida');
  if (loading) return; // ya viene otra canción
  if (S.repeat === 'one') return replay();
  if (typeof S.repeat === 'number') {
    if (repeatsLeft > 0) { repeatsLeft--; return replay(); }
    setRepeat('off');
  }
  next();
}

/* ---------- Temporizador de apagado ---------- */
let sleepUntil = 0;
let sleepAtEnd = false;

function setSleep(minutes, atEnd = false) {
  sleepUntil = minutes ? Date.now() + minutes * 60000 : 0;
  sleepAtEnd = atEnd;
  renderSleep();
}
function stopSleep(message) {
  setSleep(0);
  audio.pause();
  playToken++; loading = false; // cancela lo que estuviera cargando
  renderPlayer();
  toast(message);
}
function renderSleep() {
  const left = Math.ceil((sleepUntil - Date.now()) / 1000);
  $('btn-sleep').textContent = sleepAtEnd ? 'Apaga al terminar' : sleepUntil ? `Apaga en ${fmt(left)}` : 'Temporizador';
  $('btn-sleep').classList.toggle('on', sleepAtEnd || sleepUntil > 0);
}
function checkSleep() {
  if (!sleepUntil) return;
  if (Date.now() >= sleepUntil) stopSleep('Temporizador: música detenida');
  else renderSleep();
}
setInterval(checkSleep, 1000);

$('btn-sleep').addEventListener('click', () => menu('Apagar la música', [
  ...[5, 15, 30, 45, 60].map(m => [`En ${m} minutos`, () => setSleep(m)]),
  ['Al terminar esta canción', () => setSleep(0, true), sleepAtEnd],
  ['Desactivar', () => setSleep(0)]
]));

/* ---------- Letra ---------- */
let lyrics = [];
let activeLine = -1;

$('btn-lyrics').addEventListener('click', async () => {
  if (!S.queue[S.idx]) return toast('Elige una canción primero');
  const t = applyMod(S.queue[S.idx]);
  const box = $('lyrics-body');
  box.innerHTML = '<p>Buscando letra…</p>';
  lyrics = []; activeLine = -1;
  $('lyrics').showModal();
  try {
    const params = new URLSearchParams({ track_name: t.title, artist_name: t.artist });
    if (t.duration) params.set('duration', Math.round(t.duration));
    const res = await fetch('https://lrclib.net/api/get?' + params);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    lyrics = (data.syncedLyrics || '').split('\n').map(l => {
      const m = l.match(/\[(\d+):(\d+\.\d+)\]\s*(.*)/);
      return m ? { at: +m[1] * 60 + +m[2], text: m[3] || '♪' } : null;
    }).filter(Boolean);
    if (lyrics.length) box.innerHTML = lyrics.map(l => `<p>${esc(l.text)}</p>`).join('');
    else if (data.plainLyrics) box.innerHTML = `<p class="plain">${esc(data.plainLyrics)}</p>`;
    else box.innerHTML = '<p>Sin letra disponible.</p>';
    syncLyrics();
  } catch {
    box.innerHTML = '<p>Sin letra disponible.</p>';
  }
});

function syncLyrics() {
  if (!lyrics.length || !$('lyrics').open) return;
  const i = lyrics.findLastIndex(l => audio.currentTime >= l.at);
  if (i === activeLine) return;
  activeLine = i;
  [...$('lyrics-body').children].forEach((p, n) => p.classList.toggle('on', n === i));
  $('lyrics-body').children[i]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

/* ---------- Mods ---------- */
$('btn-mod').addEventListener('click', () => {
  const t = S.queue[S.idx];
  if (!t) return toast('Elige una canción primero');
  const m = applyMod(t);
  $('menu-title').textContent = 'Editar canción';
  $('menu-body').innerHTML = `<form class="form">
    <label>Título<input name="title" value="${esc(m.title)}"></label>
    <label>Artista<input name="artist" value="${esc(m.artist)}"></label>
    <label>Dirección de la portada<input name="cover" type="url" value="${esc(S.mods[t.id]?.cover || '')}"></label>
    <button class="btn">Guardar</button></form>`;
  $('menu-body').querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    S.mods[t.id] = Object.fromEntries(new FormData(e.target));
    save(); $('menu').close();
    renderPlayer(); renderNext(); renderRecent();
    toast('Guardado');
  });
  $('menu').showModal();
});

/* ---------- Listas ---------- */
function nameForm(after) {
  $('menu-title').textContent = 'Nueva lista';
  $('menu-body').innerHTML = '<form class="form"><input name="name" placeholder="Nombre de la lista" maxlength="60" required><button class="btn">Crear</button></form>';
  $('menu-body').querySelector('form').addEventListener('submit', e => {
    e.preventDefault();
    const name = new FormData(e.target).get('name').trim();
    if (!name) return;
    if (!Object.hasOwn(S.playlists, name)) S.playlists[name] = [];
    save(); $('menu').close(); renderLibrary(); after?.(name);
  });
  if (!$('menu').open) $('menu').showModal();
}

function addTo(name, t) {
  if (!S.playlists[name].some(x => x.id === t.id)) S.playlists[name].push(t);
  save(); renderLibrary(); toast(`Guardada en ${name}`);
}

function listMenu(t) {
  menu('Guardar en…', [
    ...Object.keys(S.playlists).map(name => [name, () => addTo(name, t)]),
    ['+ Nueva lista', () => setTimeout(() => nameForm(name => addTo(name, t)))]
  ]);
}

$('new-playlist').addEventListener('click', () => nameForm());

function renderLibrary() {
  const box = $('playlists');
  box.innerHTML = '';
  Object.keys(S.playlists).forEach(name => {
    const el = document.createElement('div');
    el.className = 'playlist-row';
    el.innerHTML = `<div class="playlist-art">♪</div><span>${esc(name)}<small>${S.playlists[name].length === 1 ? '1 canción' : S.playlists[name].length + ' canciones'}</small></span><button class="icon-btn" aria-label="Borrar lista">✕</button>`;
    el.addEventListener('click', () => openList(name));
    el.querySelector('button').addEventListener('click', e => {
      e.stopPropagation();
      if (!confirm(`¿Borrar la lista "${name}"?`)) return;
      delete S.playlists[name];
      save(); renderLibrary();
    });
    box.appendChild(el);
  });
  if (!box.children.length) box.innerHTML = '<p class="hint">Todavía no tienes listas.</p>';
}

function openList(name) {
  const items = S.playlists[name];
  searchToken++;
  showView('list');
  $('list-title').textContent = name;
  rowsEl.innerHTML = items.length ? '' : '<p class="hint">Lista vacía. Usa ♡ en una canción.</p>';
  items.forEach(t => rowsEl.appendChild(songRow(applyMod(t), items, [['✕', 'Quitar de la lista', () => {
    items.splice(items.indexOf(items.find(x => x.id === t.id)), 1);
    save(); renderLibrary(); openList(name);
  }]])));
  markPlaying();
  $('play-all').hidden = !items.length;
  $('play-all').onclick = () => {
    S.queue = items.slice(); S.idx = 0; resetCount(); save(); renderNext(); playTrack(S.queue[0]);
  };
}

function renderRecent() {
  const box = $('recent');
  box.innerHTML = '';
  S.history.map(applyMod).forEach(t => {
    const el = document.createElement('article');
    el.className = 'card';
    el.innerHTML = `<div class="card-art" ${art(t.cover)}></div><p class="card-title">${esc(t.title)}</p><p class="card-artist">${esc(t.artist)}</p>`;
    el.addEventListener('click', () => choose(t, S.history));
    box.appendChild(el);
  });
  if (!box.children.length) box.innerHTML = '<p class="hint">Lo que escuches aparecerá aquí.</p>';
}

['Trap argentino', 'Reggaetón', 'Cumbia', 'Rock en español', 'Pop', 'Lo-fi'].forEach(g => {
  const chip = document.createElement('button');
  chip.className = 'chip';
  chip.dataset.q = g;
  chip.textContent = g;
  $('genres').appendChild(chip);
});

renderRecent(); renderLibrary(); renderNext(); renderPlayer(); renderRepeat();
repeatsLeft = typeof S.repeat === 'number' ? S.repeat - 1 : 0;
showView('home');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
