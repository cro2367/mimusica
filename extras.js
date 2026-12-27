/* Funciones extra: Me gusta, aleatorio, inicio con contenido e importar historial */
S.counts = S.counts || {};
const LIKES = 'Me gusta';
const thumb = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

document.head.insertAdjacentHTML('beforeend', '<style>@media(min-width:900px){.extra{flex-wrap:wrap}}</style>');

function pill(text, onClick) {
  const b = document.createElement('button');
  b.className = 'pill';
  b.textContent = text;
  b.addEventListener('click', onClick);
  document.querySelector('.extra').appendChild(b);
  return b;
}

/* Me gusta */
const likeBtn = pill('♡ Me gusta', () => {
  const t = S.queue[S.idx];
  if (!t) return toast('Elige una canción primero');
  const list = S.playlists[LIKES] ||= [];
  const i = list.findIndex(x => x.id === t.id);
  if (i < 0) list.unshift(t); else list.splice(i, 1);
  save(); renderLibrary(); renderLike();
});
function renderLike() {
  const on = !!S.playlists[LIKES]?.some(x => x.id === S.queue[S.idx]?.id);
  likeBtn.textContent = on ? '♥ Me gusta' : '♡ Me gusta';
  likeBtn.classList.toggle('on', on);
}

/* Aleatorio: mezcla lo que sigue */
pill('Aleatorio', () => {
  const rest = S.queue.slice(S.idx + 1);
  if (rest.length < 2) return toast('Añade más canciones primero');
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  S.queue.splice(S.idx + 1, rest.length, ...rest);
  save(); renderNext(); prepareNext(); toast('Cola mezclada');
});

/* Inicio */
const home = document.createElement('div');
$('genres').after(home);

const ranking = () => Object.values(S.counts).sort((a, b) => b.n - a.n);

function renderHome() {
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches';
  const best = ranking().slice(0, 6).map(x => x.t);
  const artists = [...new Set(ranking().map(x => x.t.artist.replace(/ - Topic$/, '')).filter(Boolean))].slice(0, 6);
  home.innerHTML = `<h1>${hello}</h1>
    ${artists.length ? '<h2>Mixes para ti</h2><div class="chips" data-mix></div>' : ''}
    ${best.length ? '<h2>Lo que más escuchas</h2><div data-best></div>' : ''}
    ${S.playlists['Me gusta de YouTube']?.length ? '<h2>Tu música de YouTube</h2><div data-yt></div>' : ''}
    <button class="btn ghost" data-import>Importar mi historial de YouTube</button>`;
  artists.forEach(a => {
    const c = document.createElement('button');
    c.className = 'chip';
    c.textContent = 'Mix ' + a;
    c.onclick = () => search(a);
    home.querySelector('[data-mix]').appendChild(c);
  });
  best.forEach(t => home.querySelector('[data-best]').appendChild(songRow(applyMod(t), best)));
  const yt = S.playlists['Me gusta de YouTube'] || [];
  yt.slice(0, 20).forEach(t => home.querySelector('[data-yt]').appendChild(songRow(applyMod(t), yt)));
  home.querySelector('[data-import]').onclick = () => picker.click();
  markPlaying();
}

/* Cuenta lo que se escucha */
const baseHistory = history;
history = t => {
  S.counts[t.id] = { t, n: (S.counts[t.id]?.n || 0) + 1 };
  baseHistory(t);
  renderHome();
};

const basePlayer = renderPlayer;
renderPlayer = () => { basePlayer(); renderLike(); };

/* Importar watch-history.json de Google Takeout */
const picker = document.createElement('input');
picker.type = 'file';
picker.accept = '.json,application/json';
picker.onchange = async () => {
  try {
    const data = JSON.parse(await picker.files[0].text());
    const seen = {};
    data.forEach(e => {
      const id = e.titleUrl?.match(/[?&]v=([\w-]{11})/)?.[1];
      const artist = e.subtitles?.[0]?.name || '';
      // Solo música: YouTube Music o canales "Artista - Topic" / VEVO
      if (!id || !(e.header === 'YouTube Music' || / - Topic$|VEVO$/.test(artist))) return;
      const title = e.title.replace(/^(Has visto|Viste|Watched) /, '');
      seen[id] ||= { n: 0, t: { id, title, artist: artist.replace(/ - Topic$/, ''), cover: thumb(id), duration: 0 } };
      seen[id].n++;
    });
    const list = Object.values(seen).sort((a, b) => b.n - a.n).slice(0, 200);
    if (!list.length) return toast('No encontré música en ese archivo');
    list.forEach(x => { S.counts[x.t.id] = { t: x.t, n: Math.max(x.n, S.counts[x.t.id]?.n || 0) }; });
    S.playlists['Tu YouTube'] = list.map(x => x.t);
    save(); renderLibrary(); renderHome();
    toast(`Importadas ${list.length} canciones`);
  } catch { toast('Ese archivo no es watch-history.json'); }
  picker.value = '';
};

renderHome(); renderLike();

/* ---------- Pantalla "Sonando ahora" ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
.now{cursor:pointer}
#full{width:100%;max-width:none;height:100%;max-height:none;margin:0;border-radius:0;background:linear-gradient(180deg,#2e2e2e 0,#272727 14%,#1f1f1f 30%,#161616 48%,#0e0e0e 66%,#060606 83%,#000 100%);padding:calc(14px + env(safe-area-inset-top)) 24px calc(20px + env(safe-area-inset-bottom));overflow:auto}
#full[open]{display:grid;gap:18px;justify-items:center;align-content:safe center}
#full h3{margin:0;font-size:24px}
#f-art{width:min(100%,46vh,520px);aspect-ratio:1;border-radius:12px;background:#161616 center/cover;box-shadow:0 20px 60px #000c}
.f-side{width:min(100%,480px);display:grid;gap:14px;min-width:0}
.f-side input{width:100%;accent-color:#fff}
.f-row{display:flex;justify-content:center;align-items:center;gap:22px;flex-wrap:wrap}
.f-row.small{gap:8px}
.f-side .seek span:last-child{margin-left:auto}
#full .ctrl.main{width:66px;height:66px}
@media(min-width:900px){#full[open]{grid-template-columns:auto minmax(0,480px);justify-content:center;align-content:center;gap:56px}#f-art{width:min(40vw,68vh,560px)}#full>.chip{position:fixed;top:20px;left:24px}}
</style>`);
document.body.insertAdjacentHTML('beforeend', `<dialog id="full">
  <button class="chip" data-f="close"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 9l7 7 7-7"/></svg> Cerrar</button>
  <div id="f-art"></div>
  <div class="f-side">
    <div><h3 id="f-title"></h3><p class="row-artist" id="f-artist"></p></div>
    <input id="f-progress" type="range" min="0" max="0" value="0" aria-label="Progreso">
    <div class="seek"><span id="f-time">0:00</span><span id="f-total">0:00</span></div>
    <div class="f-row">
      <button class="ctrl" data-f="btn-prev" aria-label="Anterior"></button>
      <button class="ctrl main" data-f="btn-play" aria-label="Reproducir o pausar"><svg viewBox="0 0 24 24" id="f-icon"></svg></button>
      <button class="ctrl" data-f="btn-next" aria-label="Siguiente"></button>
    </div>
    <div class="f-row small">
      <button class="chip" data-f="like">♡</button><button class="chip" data-f="shuffle">Aleatorio</button>
      <button class="chip" data-f="btn-repeat">Repetir</button><button class="chip" data-f="btn-lyrics">Letra</button>
      <button class="chip" data-f="btn-sleep">Temporizador</button><button class="chip" data-f="btn-mod">Editar</button>
      <button class="chip" data-f="mix">Mix</button>
    </div>
    <h2>A continuación</h2>
    <div id="f-queue"></div>
    
  </div>
</dialog>`);
['btn-prev', 'btn-next'].forEach(id => { $('full').querySelector(`[data-f=${id}]`).innerHTML = $(id).innerHTML; });
const shuffleBtn = [...document.querySelectorAll('.pill')].find(x => x.textContent === 'Aleatorio');

// Busca la portada más grande que exista (las miniaturas pequeñas se ven pixeladas).
function sharpCover(t) {
  const own = S.mods[t.id]?.cover;
  const urls = own ? [own] : ['maxresdefault', 'sddefault', 'hqdefault'].map(n => `https://i.ytimg.com/vi/${t.id}/${n}.jpg`);
  const el = $('f-art');
  if (el.dataset.id === t.id + (own || '')) return;
  el.dataset.id = t.id + (own || '');
  el.style.backgroundImage = `url(${JSON.stringify(t.cover || '')})`;
  const attempt = i => {
    if (!urls[i]) return;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth <= 120) return attempt(i + 1);
      if (el.dataset.id === t.id + (own || '')) el.style.backgroundImage = `url(${JSON.stringify(urls[i])})`;
    };
    img.onerror = () => attempt(i + 1);
    img.src = urls[i];
  };
  attempt(0);
}

function renderFull() {
  const cur = S.queue[S.idx];
  if (!cur) return;
  const t = applyMod(cur);
  $('f-title').textContent = t.title;
  $('f-artist').textContent = loading ? 'Cargando…' : t.artist;
  if ($('full').open) sharpCover(t);
  $('f-icon').innerHTML = $('play-icon').innerHTML;
  const q = n => $('full').querySelector(`[data-f=${n}]`);
  q('like').textContent = likeBtn.textContent;
  q('btn-repeat').textContent = $('btn-repeat').textContent;
}
$('full').addEventListener('click', e => {
  const action = e.target.closest('[data-f]')?.dataset.f;
  if (!action) return;
  if (action === 'close') return $('full').close();
  ({ like: likeBtn, shuffle: shuffleBtn, mix: mixBtn }[action] || $(action)).click();
  renderFull();
});
document.querySelector('.now').addEventListener('click', () => {
  if (!S.queue[S.idx]) return toast('Elige una canción primero');
  $('full').showModal(); renderFull();
});
$('menu').addEventListener('close', renderFull);
$('f-progress').addEventListener('input', e => { audio.currentTime = +e.target.value; });
[$('audio'), $('audio-b')].forEach(el => {
  ['play', 'pause'].forEach(ev => el.addEventListener(ev, () => { if (el === audio) renderFull(); }));
  el.addEventListener('timeupdate', () => {
    if (el !== audio) return;
    $('f-progress').max = audio.duration || 0;
    $('f-progress').value = audio.currentTime;
    $('f-time').textContent = fmt(audio.currentTime);
    $('f-total').textContent = fmt(audio.duration);
  });
});
const beforeFull = renderPlayer;
renderPlayer = () => { beforeFull(); renderFull(); };

/* ---------- Cuenta con correo (se guarda en este dispositivo) ---------- */
const login = document.createElement('button');
login.className = 'btn login';
login.textContent = USER ? USER : 'Iniciar sesión';
document.querySelector('main').prepend(login);

// Cada cuenta de Google guarda su historial en este dispositivo.
function enter(email) {
  const key = 'mm_state:' + email;
  if (!localStorage.getItem(key)) {
    localStorage.setItem(key, JSON.stringify(S));
    localStorage.removeItem('mm_state');
  }
  localStorage.setItem('mm_user', email);
  location.reload();
}
const gsi = document.createElement('script');
gsi.src = 'https://accounts.google.com/gsi/client';
document.head.appendChild(gsi);

function googleButton(box) {
  if (!CLIENT_ID) return void (box.textContent = 'Falta poner el ID de Google en config.js');
  if (!window.google?.accounts) return void gsi.addEventListener('load', () => googleButton(box), { once: true });
  google.accounts.id.initialize({
    client_id: CLIENT_ID,
    callback: r => {
      const data = r.credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      enter(JSON.parse(atob(data)).email);
    }
  });
  google.accounts.id.renderButton(box, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 260, locale: 'es' });
}

function openAccount() {
  $('menu-title').textContent = USER ? 'Tu cuenta' : 'Iniciar sesión';
  $('menu-body').innerHTML = USER
    ? `<p class="row-artist">${esc(USER)}</p><button class="option" data-out>Cerrar sesión</button>`
    : '<div data-google style="display:flex;justify-content:center"></div>';
  $('menu-body').querySelector('[data-out]')?.addEventListener('click', () => {
    localStorage.removeItem('mm_user'); location.reload();
  });
  $('menu').showModal();
  if (!USER) googleButton($('menu-body').querySelector('[data-google]'));
}
login.addEventListener('click', openAccount);

/* ---------- Estantes en Inicio ---------- */
const shelves = document.createElement('div');
$('view-home').appendChild(shelves);
[['Trap argentino', 'Trap para ti'], ['Reggaetón éxitos', 'Reggaetón del momento'], ['Rock en español clásicos', 'Rock en español']].forEach(async ([q, title]) => {
  const box = document.createElement('section');
  shelves.appendChild(box);
  try {
    const data = await api(`/api/v1/search?q=${encodeURIComponent(q)}&type=video`);
    const list = data.filter(i => i.videoId && i.lengthSeconds > 60 && i.lengthSeconds < 600).slice(0, 12)
      .map(i => ({ id: i.videoId, title: i.title, artist: i.author || '', cover: `https://i.ytimg.com/vi/${i.videoId}/hqdefault.jpg`, duration: i.lengthSeconds }));
    if (!list.length) return;
    box.innerHTML = `<h2>${title}</h2><div class="shelf"></div>`;
    list.forEach(t => {
      const card = document.createElement('article');
      card.className = 'card';
      card.innerHTML = `<div class="card-art" ${art(t.cover)}></div><p class="card-title">${esc(t.title)}</p><p class="card-artist">${esc(t.artist)}</p>`;
      card.onclick = () => choose(t, list);
      box.lastChild.appendChild(card);
    });
  } catch { box.remove(); }
});

/* ---------- Cola dentro de "Sonando ahora" y modo Mix ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
html:has(#full[open]){overflow:hidden}
#full h2{margin:8px 0 0;font-size:16px}
#f-queue,#f-similar{max-height:22vh;overflow:auto}
@media(max-width:899px){#f-queue,#f-similar{max-height:none}}
</style>`);
function playFromQueue(i) {
  const [t] = S.queue.splice(i, 1); // las demás se quedan en la lista
  S.queue.splice(S.idx + 1, 0, t);
  jump(S.idx + 1);
}
function renderQueue() {
  const items = S.queue.slice(S.idx + 1, S.idx + 31).map((t, n) => row(applyMod(t), [], () => playFromQueue(S.idx + 1 + n)));
  $('f-queue').replaceChildren(...items);
  if (!items.length) $('f-queue').innerHTML = '<p class="hint">No hay más canciones. Añade con el botón +.</p>';
}
const beforeNext = renderNext;
renderNext = () => { beforeNext(); renderQueue(); };

const mixBtn = pill('Mix', openMix);
async function mixNow() {
  const following = S.queue[S.idx + 1];
  if (!following) return toast('Añade una canción a la cola primero');
  if (audio.paused || loading || endFade) return toast('Espera a que esté sonando');
  const current = audio.dataset.id;
  toast('Preparando la mezcla…');
  if (spare.dataset.id !== following.id) await prepareNext();
  if (audio.dataset.id !== current || S.queue[S.idx + 1]?.id !== following.id || spare.dataset.id !== following.id) return;
  fading = true; jump(S.idx + 1);
}
function openMix() {
  $('menu-title').textContent = 'Mix';
  $('menu-body').innerHTML = `<div class="form">
    <button class="option" data-on></button>
    <label><span data-sec></span><input type="range" min="2" max="12" value="${S.mixSec || 6}"></label>
    <div class="chips" data-styles></div>
    <button class="btn" data-now>Mezclar ahora</button></div>`;
  const q = x => $('menu-body').querySelector(x);
  const paint = () => {
    q('[data-on]').textContent = S.mix ? 'Mezcla automática: activada ✓' : 'Mezcla automática: desactivada';
    q('[data-sec]').textContent = `Duración de la mezcla: ${S.mixSec || 6} s`;
    q('[data-styles]').replaceChildren(...[['suave', 'Suave'], ['fundido', 'Fundido'], ['subida', 'Subida']].map(([v, label]) => {
      const c = document.createElement('button');
      c.className = 'chip';
      c.textContent = ((S.mixStyle || 'suave') === v ? '✓ ' : '') + label;
      c.onclick = () => { S.mixStyle = v; save(); paint(); };
      return c;
    }));
    renderMix();
  };
  q('[data-on]').onclick = () => { S.mix = !S.mix; save(); paint(); };
  q('input').oninput = e => { S.mixSec = +e.target.value; save(); paint(); };
  q('[data-now]').onclick = () => { $('menu').close(); mixNow(); };
  paint();
  if (!$('menu').open) $('menu').showModal();
}
function renderMix() {
  mixBtn.classList.toggle('on', !!S.mix);
  const b = $('full').querySelector('[data-f=mix]');
  b.textContent = S.mix ? 'Mix: activado' : 'Mix';
  b.style.background = S.mix ? '#fff' : '';
  b.style.color = S.mix ? '#000' : '';
}
let prepared = null;
[$('audio'), $('audio-b')].forEach(el => {
  el.addEventListener('pause', () => { if (el === audio && !el.ended && endFade) endFade(); });
  el.addEventListener('timeupdate', () => {
    if (el !== audio || !S.mix || loading || endFade || el.paused || sleepAtEnd || (S.repeat !== 'off' && S.repeat !== 'all')) return;
    const left = (realEnd() || el.duration) - el.currentTime;
    const following = S.queue[S.idx + 1];
    if (!following || !(el.duration > 20)) return;
    if (left < (S.mixSec || 6) + 25 && prepared !== following.id && spare.dataset.id !== following.id) { prepared = following.id; prepareNext(); }
    if (left <= (S.mixSec || 6) && left > 1 && spare.dataset.id === following.id && spare.readyState >= 3) { fading = true; jump(S.idx + 1); }
  });
});
renderQueue(); renderMix();

/* ---------- Bienvenida ---------- */
if (!localStorage.getItem('mm_welcome') && !USER) {
  document.body.insertAdjacentHTML('beforeend', `<dialog id="welcome" style="text-align:center">
    <img src="logo.svg" alt="" width="72" height="72">
    <h3>Bienvenido a MiMusica</h3>
    <button class="btn" data-login>Continuar con Google</button>
    <button class="chip">Entrar sin cuenta</button></dialog>`);
  const w = $('welcome');
  w.addEventListener('close', () => localStorage.setItem('mm_welcome', '1'));
  w.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    w.close();
    if ('login' in b.dataset) openAccount();
  });
  w.showModal();
}

/* ---------- Botones con iconos ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
@media(min-width:900px){.extra{flex-wrap:nowrap}}
#full[open]{background:linear-gradient(#1c1c1c,#000 70%)}
#full .tool{display:grid;place-items:center;width:44px;height:44px;color:#a3a3a3;position:relative}
#full .tool.on{color:#fff}
#full .tool.on::after{content:"";position:absolute;bottom:2px;width:4px;height:4px;border-radius:50%;background:#fff}
#full h2{margin:4px 0 0}
#f-queue{background:#121212;border-radius:12px;padding:6px;max-height:34vh;overflow:auto;scrollbar-width:thin;scrollbar-color:#444 transparent}
</style>`);
const svg = (d, cls = '') => `<svg viewBox="0 0 24 24" class="ico ${cls}"><path d="${d}"/></svg>`;
const ICON = {
  heart: 'M12 20s-8-5-8-11a4.5 4.5 0 018-2.8A4.5 4.5 0 0120 9c0 6-8 11-8 11z',
  shuffle: 'M3 7h3c5 0 7 10 12 10h3M3 17h3c5 0 7-10 12-10h3M18 4l3 3-3 3M18 14l3 3-3 3',
  repeat: 'M17 3l3 3-3 3M20 6H8a4 4 0 00-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 004-4v-1',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  lyrics: 'M5 6h14M5 12h14M5 18h9',
  edit: 'M4 20l4-1L19 8l-3-3L5 16z',
  mix: 'M5 4v16M12 4v16M19 4v16M3 9h4M10 15h4M17 8h4'
};
const toolButtons = () => ({
  like: likeBtn, shuffle: shuffleBtn, 'btn-repeat': $('btn-repeat'), 'btn-lyrics': $('btn-lyrics'),
  'btn-sleep': $('btn-sleep'), 'btn-mod': $('btn-mod'), mix: mixBtn
});
function paintIcons() {
  const liked = !!S.playlists[LIKES]?.some(x => x.id === S.queue[S.idx]?.id);
  const left = sleepUntil ? `<small>${Math.ceil((sleepUntil - Date.now()) / 60000)}</small>` : '';
  const look = {
    like: [svg(ICON.heart, liked ? 'full' : ''), liked, 'Me gusta'],
    shuffle: [svg(ICON.shuffle), false, 'Aleatorio'],
    'btn-repeat': [svg(ICON.repeat) + (S.repeat === 'one' ? '<small>1</small>' : ''), S.repeat !== 'off', 'Repetir'],
    'btn-lyrics': [svg(ICON.lyrics), false, 'Letra'],
    'btn-sleep': [svg(ICON.clock) + left, !!sleepUntil || sleepAtEnd, 'Temporizador'],
    'btn-mod': [svg(ICON.edit), false, 'Editar canción'],
    mix: [svg(ICON.mix), !!S.mix, 'Mix']
  };
  Object.entries(toolButtons()).forEach(([key, btn]) => {
    [btn, $('full').querySelector(`[data-f="${key}"]`)].forEach(el => {
      const [html, on, label] = look[key];
      if (el.innerHTML !== html) el.innerHTML = html;
      el.classList.toggle('on', on);
      el.title = label;
      el.setAttribute('aria-label', label);
    });
  });
}
// Mismo orden que Spotify: aleatorio y repetir a los lados de los controles.
{
  const f = key => $('full').querySelector(`[data-f="${key}"]`);
  const controls = f('btn-play').parentElement;
  Object.keys(toolButtons()).forEach(key => { f(key).className = 'tool'; f(key).style.cssText = ''; });
  controls.prepend(f('shuffle'));
  controls.append(f('btn-repeat'));
  ['like', 'mix', 'btn-lyrics', 'btn-sleep', 'btn-mod'].forEach(k => f('like').parentElement.append(f(k)));
}
const baseRepeat = renderRepeat; renderRepeat = () => { baseRepeat(); paintIcons(); };
const baseSleep = renderSleep; renderSleep = () => { baseSleep(); paintIcons(); };
const baseLike = renderLike; renderLike = () => { baseLike(); paintIcons(); };
const baseMix = renderMix; renderMix = () => { baseMix(); $('full').querySelector('[data-f=mix]').style.cssText = ''; paintIcons(); };
const baseFull = renderFull; renderFull = () => { baseFull(); paintIcons(); };
// Repetir: un toque cambia entre apagado, toda la cola y esta canción.
$('btn-repeat').addEventListener('click', e => {
  e.stopImmediatePropagation();
  setRepeat({ off: 'all', all: 'one' }[S.repeat] || 'off');
}, { capture: true });
paintIcons();

/* ---------- A continuación: canciones relacionadas, como Spotify ---------- */
async function addRelated(seed) {
  const guess = seed.title.includes(' - ') ? seed.title.split(' - ')[0] : seed.artist;
  let items = await api(`/api/v1/videos/${seed.id}`).then(d => d.recommendedVideos || []).catch(() => []);
  if (!items.length) items = await api(`/api/v1/search?q=${encodeURIComponent(guess)}&type=video`).catch(() => []);
  if (S.queue[S.idx]?.id !== seed.id) return;
  const used = new Set(S.queue.map(x => x.id));
  S.queue.push(...items
    .filter(i => i.videoId && !used.has(i.videoId) && i.lengthSeconds > 60 && i.lengthSeconds < 480)
    .slice(0, 15)
    .map(i => ({ id: i.videoId, title: i.title, artist: i.author || '', cover: thumb(i.videoId), duration: i.lengthSeconds, auto: true })));
  save(); renderNext(); prepareNext();
}
const baseChoose = choose;
choose = (t, list = []) => {
  if (Object.values(S.playlists).includes(list)) return baseChoose(t, list); // tus listas van en su orden
  const past = S.queue.slice(0, S.idx + 1).filter(x => x.id !== t.id);
  const mine = S.queue.slice(S.idx + 1).filter(x => x.manual && x.id !== t.id);
  S.queue = [...past, t, ...mine];
  S.idx = past.length;
  resetCount(); save(); renderNext(); playTrack(t);
  addRelated(t);
};
// Lo que añades con + va antes de las sugerencias.
enqueue = t => {
  const i = S.queue.findIndex((x, n) => n > S.idx && x.auto);
  S.queue.splice(i < 0 ? S.queue.length : i, 0, { ...t, auto: false, manual: true });
  save(); renderNext(); prepareNext(); toast('Añadida a lo que sigue');
};

/* ---------- Mesa DJ dentro de Mix ---------- */
S.rate = S.rate || 1;
function applyRate() { [$('audio'), $('audio-b')].forEach(el => { el.defaultPlaybackRate = el.playbackRate = S.rate; }); }
applyRate();
let deck = false; // la segunda canción está sonando con el mezclador
function deckReset() {
  if (!deck) return;
  deck = false;
  spare.pause(); spare.currentTime = 0; spare.volume = 1; audio.volume = 1;
}
const baseOpenMix = openMix;
openMix = () => {
  baseOpenMix();
  const following = S.queue[S.idx + 1];
  $('menu-body').querySelector('.form').insertAdjacentHTML('beforeend', `
    <label><span data-names></span><input data-cross type="range" min="0" max="100" value="0"></label>
    <label><span data-speed></span><input data-rate type="range" min="0.8" max="1.2" step="0.01" value="${S.rate}"></label>`);
  const q = x => $('menu-body').querySelector(x);
  q('[data-names]').textContent = following ? `Mezclador: ${applyMod(S.queue[S.idx]).title} ⇄ ${applyMod(following).title}` : 'Mezclador: añade otra canción a la cola';
  const speed = () => { q('[data-speed]').textContent = `Velocidad: ${Math.round(S.rate * 100)} %`; };
  speed();
  q('[data-rate]').oninput = e => { S.rate = +e.target.value; save(); applyRate(); speed(); };
  const cross = q('[data-cross]');
  cross.oninput = async () => {
    if (!following || audio.paused || loading || endFade) return;
    if (spare.dataset.id !== following.id) { await prepareNext(); if (spare.dataset.id !== following.id) return; }
    const k = cross.value / 100;
    if (!k) return deckReset();
    if (!deck) { deck = true; spare.play().catch(() => {}); }
    audio.volume = Math.max(0, Math.cos(k * Math.PI / 2));
    spare.volume = Math.min(1, Math.sin(k * Math.PI / 2));
  };
  // Al soltar en el extremo, la segunda canción queda sonando sin reiniciarse.
  cross.onchange = () => {
    if (cross.value < 100 || !deck) return;
    deck = false; $('menu').close(); jump(S.idx + 1);
  };
};
mixBtn.addEventListener('click', e => { e.stopImmediatePropagation(); openMix(); }, { capture: true });
$('menu').addEventListener('close', deckReset);

/* ---------- Celular: si una canción se queda trabada, se reactiva sola ---------- */
let watch, tries = 0, watched = '';
function unstick() {
  clearTimeout(watch);
  const el = audio, at = el.currentTime;
  if (watched !== el.dataset.id) { watched = el.dataset.id; tries = 0; }
  watch = setTimeout(() => {
    if (el !== audio || el.paused || el.ended || loading || el.currentTime > at + .2 || tries > 3) return;
    if (++tries < 3) el.pause(); // lo mismo que pulsar pausa y play
    else { const pos = el.currentTime; el.load(); el.currentTime = pos; }
    el.play().catch(() => {});
    unstick();
  }, 2500);
}
[$('audio'), $('audio-b')].forEach(el => ['play', 'waiting', 'stalled'].forEach(ev =>
  el.addEventListener(ev, () => { if (el === audio) unstick(); })));

/* ---------- Música sin internet: archivos propios guardados en la cuenta ---------- */
const owner = USER || 'invitado';
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('mimusica', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
const store = async (mode, run) => {
  const tx = (await db).transaction('songs', mode);
  const req = run(tx.objectStore('songs'));
  return new Promise((ok, fail) => { tx.oncomplete = () => ok(req.result); tx.onerror = tx.onabort = () => fail(tx.error); });
};

$('playlists').insertAdjacentHTML('afterend', '<h2>Sin internet</h2><button class="btn" id="add-files">+ Añadir música de mi equipo</button><div id="offline"></div>');
const files = document.createElement('input');
files.type = 'file';
files.accept = 'audio/*';
files.multiple = true;
$('add-files').onclick = () => files.click();
files.onchange = async () => {
  try {
    for (const f of files.files) {
      const name = f.name.replace(/\.[^.]+$/, '');
      const [artist, ...rest] = name.split(' - ');
      await store('readwrite', s => s.put({ id: `local:${owner}:${f.name}`, owner, blob: f,
        title: rest.join(' - ') || name, artist: rest.length ? artist : 'Mi música' }));
    }
    navigator.storage?.persist?.();
    toast('Guardada para escuchar sin internet');
  } catch { toast('No hay espacio para guardar más'); }
  files.value = '';
  renderOffline();
};

async function renderOffline() {
  const songs = (await store('readonly', s => s.getAll())).filter(x => x.owner === owner);
  const list = songs.map(x => {
    if (!found.has(x.id)) found.set(x.id, Promise.resolve(URL.createObjectURL(x.blob)));
    return { id: x.id, title: x.title, artist: x.artist, cover: 'icon-512.png', duration: 0 };
  });
  $('offline').replaceChildren(...list.map(t => row(t, [['✕', 'Borrar', async () => {
    await store('readwrite', s => s.delete(t.id)); found.delete(t.id); renderOffline();
  }]], () => choose(t, list))));
  if (!list.length) $('offline').innerHTML = '<p class="hint">Añade tus archivos MP3 o M4A.</p>';
  markPlaying();
}
renderOffline().catch(console.warn);

// Con tus archivos se sigue el orden de la lista, sin buscar en internet.
const onlineChoose = choose;
choose = (t, list = []) => t.id.startsWith('local:') ? baseChoose(t, list) : onlineChoose(t, list);

/* ---------- iPhone: a veces informa el doble de duración y la canción "no termina" ---------- */
function realEnd() {
  const d = S.queue.find(x => x.id === audio.dataset.id)?.duration;
  return d && audio.duration > d * 1.6 ? d : 0;
}
[$('audio'), $('audio-b')].forEach(el => el.addEventListener('timeupdate', () => {
  const end = el === audio && realEnd();
  if (!end) return;
  const now = Math.min(el.currentTime, end);
  [['progress', 'total'], ['f-progress', 'f-total']].forEach(([bar, total]) => {
    $(bar).max = end; $(bar).value = now; $(total).textContent = fmt(end);
  });
  if (el.currentTime >= end - .3 && !el.paused && !loading) { el.pause(); ended(); }
}));
// iPhone solo deja sonar solos los reproductores que se activaron con un toque.
document.addEventListener('touchend', () => {
  [$('audio'), $('audio-b')].forEach(el => { if (!el.getAttribute('src')) el.load(); });
}, { once: true, capture: true });
