import { KINDS, STATUSES, FORMATS, statusLabel, convertScore, showScore, newEntry, applyRules, mergeImport, mediaFromAniList, mediaFromTmdb, select, stats, stripTmdb, tmdbAge, REFRESH_AFTER, EXPIRES_AFTER } from './model.js';
import { importAniList, searchAniList, searchAniListBoth, searchTmdb, tmdbDetails } from './api.js';
import { startSky } from './sky.js';
import { load, save } from './store.js';

const $ = id => document.getElementById(id);
const blank = () => ({ version: 1, entries: {}, deleted: {}, customLists: [], advancedScoring: [], scoreFormat: 'POINT_10', removedLists: [], username: '', lastSync: 0, autoSync: true, tmdbKey: '', view: 'grid' });
let state = blank();
const filter = { kind: '', status: '', list: '', favourite: false, genres: [], year: '', country: '', query: '', sort: 'title' };
let shown = 60, visible = [];
const VIEW = 'shelf-view';
try {
  const { kind, status, list, favourite, sort } = JSON.parse(localStorage.getItem(VIEW)) || {};
  Object.assign(filter, Object.fromEntries(Object.entries({ kind, status, list, favourite, sort }).filter(([, v]) => v !== undefined)));
} catch { /* start with everything shown */ }

// Re-fetches ageing movie and TV details, and drops any that cannot be renewed in time.
let refreshing = false;
async function refreshTmdb() {
  if (refreshing) return;
  refreshing = true;
  const groups = new Map();
  for (const e of Object.values(state.entries)) if (e.source === 'tmdb' && tmdbAge(e) > REFRESH_AFTER) {
    const id = `${e.kind}:${e.id}`;
    groups.set(id, [...groups.get(id) || [], e.key]);
  }
  for (const keys of groups.values()) {
    const first = state.entries[keys[0]];
    if (!first) continue;
    let d = null, gone = false;
    if (state.tmdbKey) {
      try { d = await tmdbDetails(state.tmdbKey, first.kind, first.id); } catch (error) { gone = error.status === 404; }
    }
    for (const key of keys) {
      const e = state.entries[key];
      if (!e) continue;
      const found = d && (e.season === null || d.seasons?.some(s => s.season_number === e.season));
      if (found) {
        const media = mediaFromTmdb(e.kind, d, e.season);
        state.entries[key] = { ...e, ...media, genres: e.genresEdited ? e.genres : media.genres };
      } else if (gone || d || !state.tmdbKey || tmdbAge(e) > EXPIRES_AFTER) {
        state.entries[key] = stripTmdb(e);
      }
    }
  }
  refreshing = false;
  if (!groups.size) return;
  await persist();
  render();
}

// All text from AniList and TMDB goes in as text nodes, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') || k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const toastBox = $('toast');
function toast(text, actions = []) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  ($('dialog').open ? $('dialog') : document.body).append(toastBox);
  toastBox.replaceChildren(h('span', {}, text), ...actions.map(([label, run]) =>
    h('button', { type: 'button', onclick: () => { toastBox.hidden = true; run(); } }, label)));
  toastBox.hidden = !text;
  clearTimeout(toast.timer);
  if (text) toast.timer = setTimeout(() => toastBox.hidden = true, actions.length ? 8000 : 5000);
}

// Asks the browser not to clear the library when it is short of space.
const keepStorage = () => navigator.storage?.persist?.().catch(() => {});

const persist = () => save(state).then(keepStorage).catch(() => toast('Could not save. Your browser is blocking or has run out of storage. Back up to a file now.'));

function change(key, patch) {
  const before = state.entries[key];
  const after = applyRules(before, { ...before, ...patch });
  after.updatedAt = after.editedAt = Date.now();
  state.entries[key] = after;
  persist();
  render();
}

function put(entry) {
  state.entries[entry.key] = entry;
  delete state.deleted[entry.key];
  persist();
  render();
}

// A change made straight from a card, which can be taken back.
function quick(key, patch) {
  const before = state.entries[key];
  change(key, patch);
  const e = state.entries[key];
  const done = e.status === 'COMPLETED' && before.status !== 'COMPLETED';
  toast(done ? `Finished ${e.title}` : e.progress !== before.progress ? `${e.title}: ${e.progress}` : `${statusLabel(e.status, e.kind)}: ${e.title}`,
    [...done ? [['Rate it', () => editor(key)]] : [], ['Undo', () => put(before)]]);
}

function remove(key) {
  const before = state.entries[key];
  delete state.entries[key];
  state.deleted[key] = Date.now();
  persist();
  render();
  toast(`Removed ${before.title}`, [['Undo', () => put(before)]]);
}

function add(media, patch = {}) {
  const base = newEntry({ ...media, scoreFormat: state.scoreFormat });
  const entry = applyRules(base, { ...base, ...patch });
  entry.editedAt = Date.now();
  put(entry);
  return entry;
}

const cover = e => e.cover ? h('img', { src: e.cover, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }, e.title);
const scoreText = e => showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat);
const progressText = e => e.kind === 'movie' ? '' : `${e.progress} / ${e.total || '?'}`;

function card(e) {
  const going = ['CURRENT', 'REPEATING'].includes(e.status);
  const action = going && (!e.total || e.progress < e.total) ? ['+1', `Add one to ${e.title}`, { progress: e.progress + 1 }]
    : e.status === 'PLANNING' && e.kind === 'movie' ? ['Watched', `Mark ${e.title} watched`, { status: 'COMPLETED' }]
    : e.status === 'PLANNING' ? ['Start', `Start ${e.title}`, { status: 'CURRENT' }] : null;
  const score = scoreText(e);
  return h('article', { className: `card ${e.status.toLowerCase()}`, 'data-key': e.key },
    h('button', { className: 'open', onclick: () => editor(e.key), 'aria-label': `Edit ${e.title}` }, cover(e),
      score && h('b', { className: 'score' }, ['POINT_5', 'POINT_3'].includes(state.scoreFormat) ? score : `✦ ${score}`)),
    h('div', { className: 'info' },
      h('h3', {}, e.favourite && h('span', { className: 'fav', title: 'Favourite' }, '♥ '), e.title),
      h('p', { className: 'muted' }, [KINDS[e.kind], e.year].filter(Boolean).join(' · ')),
      h('p', { className: 'genres muted' }, e.genres.join(', ')),
      h('p', { className: 'status' }, statusLabel(e.status, e.kind)),
      h('div', { className: 'orbit', style: `--done:${e.total ? Math.min(100, e.progress / e.total * 100) : 0}%` }, h('i')),
      h('div', { className: 'foot' },
        h('span', {}, progressText(e)),
        action && h('button', { className: 'step', 'aria-label': action[1], onclick: () => quick(e.key, action[2]) }, action[0]))));
}

const options = (values, current) => values.map(([value, label]) => h('option', { value, selected: String(value) === String(current) }, label));
const distinct = field => [...new Set(Object.values(state.entries).map(e => e[field]).filter(Boolean))].sort();

function render() {
  const all = Object.values(state.entries);
  const inKind = all.filter(e => !filter.kind || e.kind === filter.kind);
  $('kinds').replaceChildren(...[['', 'All'], ...Object.entries(KINDS)].map(([k, label]) =>
    h('button', { 'aria-pressed': String(filter.kind === k), onclick: () => { filter.kind = k; shown = 60; render(); } }, label)));

  const listButton = (label, count, on, patch) => h('button', {
    'aria-pressed': String(on), onclick: () => { Object.assign(filter, { status: '', list: '', favourite: false }, patch); shown = 60; render(); }
  }, h('span', {}, label), h('small', {}, count));
  $('lists').replaceChildren(
    listButton('All', inKind.length, !filter.status && !filter.list && !filter.favourite, {}),
    ...STATUSES.map(s => listButton(statusLabel(s, filter.kind), inKind.filter(e => e.status === s && !e.hidden).length, filter.status === s, { status: s })),
    listButton('Favourites', inKind.filter(e => e.favourite).length, filter.favourite, { favourite: true }),
    ...state.customLists.map(name => listButton(name, inKind.filter(e => e.customLists.includes(name)).length, filter.list === name, { list: name })));
  $('editLists').hidden = !filter.list;

  const genres = [...new Set(all.flatMap(e => e.genres))].sort();
  $('genres').replaceChildren(...genres.map(g => h('button', {
    'aria-pressed': String(filter.genres.includes(g)),
    onclick: () => { filter.genres = filter.genres.includes(g) ? filter.genres.filter(x => x !== g) : [...filter.genres, g]; shown = 60; render(); }
  }, g)));
  $('year').replaceChildren(...options([['', 'Any year'], ...distinct('year').reverse().map(y => [y, y])], filter.year));
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  $('country').replaceChildren(...options([['', 'Any country'], ...distinct('country').map(c => [c, /^[A-Z]{2}$/.test(c) ? names.of(c) : c])], filter.country));

  visible = select(state.entries, filter, state.scoreFormat);
  $('count').textContent = `${visible.length} title${visible.length === 1 ? '' : 's'}`;
  const focused = document.activeElement?.closest('.card');
  const wasStep = document.activeElement?.classList.contains('step');
  $('results').className = state.view;
  $('results').replaceChildren(...visible.slice(0, shown).map(card));
  if (focused) $('results').querySelector(`[data-key="${CSS.escape(focused.dataset.key)}"] ${wasStep ? '.step' : '.open'}`)?.focus({ preventScroll: true });
  $('more').hidden = visible.length <= shown;
  $('empty').hidden = all.length > 0;
  $('none').hidden = !all.length || visible.length > 0;
  $('none').textContent = 'No stars here yet. Try another list or filter.';
  const query = filter.query.trim();
  $('online').hidden = !query;
  $('online').textContent = `Search everywhere for “${query}”`;
  $('view').textContent = state.view === 'grid' ? 'List view' : 'Grid view';
  $('sort').value = filter.sort;
  try {
    const { kind, status, list, favourite, sort } = filter;
    localStorage.setItem(VIEW, JSON.stringify({ kind, status, list, favourite, sort }));
  } catch { /* the view is just not remembered */ }
}

function showMore() {
  if (visible.length <= shown) return;
  $('results').append(...visible.slice(shown, shown + 60).map(card));
  shown += 60;
  $('more').hidden = visible.length <= shown;
}

function dialog(title, ...body) {
  const d = $('dialog');
  searchRun++; // whatever replaces the search window must not be overwritten by a late answer
  d.replaceChildren(h('div', { className: 'head' }, h('h2', {}, title), h('button', { onclick: () => d.close(), 'aria-label': 'Close' }, '✕')), ...body.flat().filter(Boolean));
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}

const field = (label, control, wide) => h('label', { className: wide ? 'wide' : '' }, h('span', {}, label), control);
const number = (name, value, max, step = 1) => h('input', { name, type: 'number', inputMode: step === 1 ? 'numeric' : 'decimal', min: 0, max: max || '', step, value: value || 0 });
const check = (name, label, on) => h('label', { className: 'check' }, h('input', { name, type: 'checkbox', checked: on }), label);
// The phone's date picker cannot hold AniList's partial dates (a year, or a year and month), so those stay as text.
const dateInput = (name, value) => h('input', /^(\d{4}-\d{2}-\d{2})?$/.test(value)
  ? { name, type: 'date', value }
  : { name, value, placeholder: 'YYYY-MM-DD', pattern: '\\d{4}(-\\d{2}(-\\d{2})?)?' });

function scoreInput(name, score) {
  const f = state.scoreFormat;
  if (f === 'POINT_5' || f === 'POINT_3')
    return h('select', { name }, options([[0, 'No score'], ...Array.from({ length: FORMATS[f].max }, (_, i) => [i + 1, showScore(i + 1, f)])], score));
  return number(name, score, FORMATS[f].max, FORMATS[f].step);
}

function editor(key, back) {
  const e = state.entries[key];
  const score = convertScore(e.score, e.scoreFormat, state.scoreFormat);
  const advanced = [...new Set([...state.advancedScoring, ...Object.keys(e.advancedScores).filter(n => e.advancedScores[n])])];
  const form = h('form', { className: 'fields', onsubmit: event => {
    event.preventDefault();
    const data = new FormData(form);
    const num = n => Number(data.get(n)) || 0;
    const patch = {
      status: data.get('status'), progress: num('progress'), repeat: num('repeat'), priority: num('priority'),
      notes: data.get('notes'), startedAt: data.get('startedAt'), completedAt: data.get('completedAt'),
      private: data.has('private'), hidden: data.has('hidden'), favourite: data.has('favourite'),
      customLists: data.getAll('list')
    };
    if (e.kind === 'manga') patch.progressVolumes = num('progressVolumes');
    // Only rewrite ratings that were changed, so an untouched one keeps its original precision.
    if (num('score') !== score) Object.assign(patch, { score: num('score'), scoreFormat: state.scoreFormat });
    if (advanced.length) patch.advancedScores = { ...e.advancedScores, ...Object.fromEntries(advanced.map((n, i) => [n, num(`adv${i}`)])) };
    const genres = data.get('genres').split(',').map(g => g.trim()).filter(Boolean);
    if (genres.join() !== e.genres.join()) Object.assign(patch, { genres, genresEdited: true });
    change(key, patch);
    if (back) back(); else $('dialog').close();
  } },
    field('Status', h('select', { name: 'status' }, options(STATUSES.map(s => [s, statusLabel(s, e.kind)]), e.status))),
    field(`Score (${FORMATS[state.scoreFormat].label})`, scoreInput('score', score)),
    field(e.kind === 'manga' ? 'Chapters read' : e.kind === 'movie' ? 'Watched (0 or 1)' : 'Episodes watched', number('progress', e.progress, e.total)),
    e.kind === 'manga' && field('Volumes read', number('progressVolumes', e.progressVolumes, e.volumes)),
    field('Start date', dateInput('startedAt', e.startedAt)),
    field('Finish date', dateInput('completedAt', e.completedAt)),
    field(e.kind === 'manga' ? 'Rereads' : 'Rewatches', number('repeat', e.repeat)),
    field('Priority', number('priority', e.priority, 5)),
    advanced.map((n, i) => field(n, number(`adv${i}`, e.advancedScores[n], FORMATS[e.scoreFormat].max, 'any'))),
    field('Genres (comma separated)', h('input', { name: 'genres', value: e.genres.join(', ') }), true),
    field('Notes', h('textarea', { name: 'notes', rows: 3, value: e.notes }), true),
    h('div', { className: 'wide checks' },
      check('favourite', 'Favourite', e.favourite), check('private', 'Private', e.private), check('hidden', 'Hide from status lists', e.hidden),
      state.customLists.map(n => h('label', { className: 'check' },
        h('input', { name: 'list', type: 'checkbox', value: n, checked: e.customLists.includes(n) }), n))),
    h('div', { className: 'wide row save-bar' },
      h('button', { type: 'submit', className: 'primary' }, 'Save'),
      h('button', { type: 'button', className: 'danger', onclick: () => {
        if (back) back(); else $('dialog').close();
        remove(key);
      } }, 'Remove')));
  dialog(e.title,
    back && h('button', { className: 'back', onclick: back }, '‹ Back to results'),
    h('div', { className: 'about' }, cover(e), h('div', {},
      h('p', { className: 'muted' }, [KINDS[e.kind], e.format !== 'MOVIE' && e.format?.replace(/_/g, ' '), e.year, e.studios.join(', '), e.average && `Average ${e.average}%`].filter(Boolean).join(' · ')),
      h('p', { className: 'description' }, e.description),
      e.url && h('a', { href: e.url, target: '_blank', rel: 'noopener' }, `Open on ${e.source === 'tmdb' ? 'TMDB' : 'AniList'}`))),
    form);
}

// ---- Search and add ----
let searchKind = 'all', searchRun = 0, lastQuery = '';

function addDialog(query = lastQuery) {
  let timer;
  const input = h('input', { type: 'search', enterKeyHint: 'search', placeholder: 'Movie, show, anime or manga…', value: query, autocomplete: 'off', 'aria-label': 'Title to search for' });
  const out = h('div', { className: 'found', 'aria-live': 'polite' });
  const go = () => { clearTimeout(timer); search(input.value.trim(), out); };
  input.oninput = () => { clearTimeout(timer); if (input.value.trim().length !== 1) timer = setTimeout(go, 500); };
  const form = h('form', { className: 'row search-form', onsubmit: event => { event.preventDefault(); input.blur(); go(); } },
    h('select', { 'aria-label': 'Where to search', onchange: ev => { searchKind = ev.target.value; go(); } },
      options([['all', 'Everything'], ['screen', 'Movies & TV'], ['ANIME', 'Anime'], ['MANGA', 'Manga']], searchKind)),
    input, h('button', { className: 'primary' }, 'Search'));
  dialog('Add a title', form, out);
  input.focus();
  if (query) go();
}

async function search(query, out) {
  const run = ++searchRun;
  lastQuery = query;
  if (!query) return out.replaceChildren();
  const noKey = () => h('p', { className: 'muted' }, 'Movie and TV search needs a free TMDB key. Add it in ', h('button', { onclick: settings }, 'Settings'), '.');
  if (searchKind === 'screen' && !state.tmdbKey) return out.replaceChildren(noKey());

  const screen = async () => (await searchTmdb(state.tmdbKey, query)).map(tmdbResult);
  const anime = async () => {
    const both = await searchAniListBoth(query);
    return [['Anime', both.anime], ['Manga', both.manga]].flatMap(([label, list]) => list.length ? [h('h3', {}, label), ...list.map(aniResult)] : []);
  };
  const jobs = searchKind === 'all'
    ? [...state.tmdbKey ? [['Movies & TV', async () => (await screen()).slice(0, 8)]] : [], ['', anime]]
    : [['', searchKind === 'screen' ? screen : async () => (await searchAniList(query, searchKind)).map(aniResult)]];

  // Each source fills its own section as soon as it answers, so a slow one holds up nothing.
  const sections = jobs.map(() => h('section', {}, h('p', { className: 'muted' }, 'Scanning the sky…')));
  out.replaceChildren(...sections, ...searchKind === 'all' && !state.tmdbKey ? [noKey()] : []);
  let empty = 0;
  jobs.forEach(async ([label, job], i) => {
    let found;
    try {
      found = await job();
      if (label && found.length) found.unshift(h('h3', {}, label));
      if (!found.length && ++empty === jobs.length) found = [h('p', {}, 'Nothing found.')];
    } catch (error) {
      found = [h('p', { className: 'danger' }, error.message)];
    }
    if (run === searchRun) sections[i].replaceChildren(...found);
  });
}

const result = (image, title, sub, action) => h('div', { className: 'result' },
  image ? h('img', { src: image, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }),
  h('div', {}, h('h4', {}, title), h('p', { className: 'muted' }, sub)), action);

function addButton(media) {
  const open = key => editor(key, () => addDialog());
  if (state.entries[media.key]) return h('button', { onclick: () => open(media.key) }, 'Edit');
  return h('button', { className: 'primary', onclick: () => open(add(media).key) }, 'Add');
}

function aniResult(m) {
  const media = mediaFromAniList(m);
  return result(media.cover, media.title, [KINDS[media.kind], media.format.replace(/_/g, ' '), media.year].filter(Boolean).join(' · '), addButton(media));
}

function tmdbResult(r) {
  const date = r.release_date || r.first_air_date || '';
  const anime = r.original_language === 'ja' && r.genre_ids?.includes(16);
  const actions = h('div', { className: 'actions' });
  const pick = h('button', { className: 'primary', onclick: async () => {
    pick.disabled = true;
    try {
      const d = await tmdbDetails(state.tmdbKey, r.media_type, r.id);
      const seasons = r.media_type === 'tv' ? d.seasons.filter(s => s.season_number > 0 && s.episode_count) : [];
      if (seasons.length < 2) return actions.replaceChildren(addButton(mediaFromTmdb(r.media_type, d)));
      actions.replaceChildren(...[[null, 'Whole series'], ...seasons.map(s => [s.season_number, `Season ${s.season_number}`])].map(([n, label]) => {
        const media = mediaFromTmdb('tv', d, n);
        return h('div', { className: 'row' }, h('span', {}, label), addButton(media));
      }));
    } catch (error) {
      pick.disabled = false;
      toast(error.message);
    }
  } }, 'Choose');
  actions.append(pick);
  return result(r.poster_path && `https://image.tmdb.org/t/p/w154${r.poster_path}`, r.title || r.name,
    [r.media_type === 'tv' ? 'TV' : 'Movie', date.slice(0, 4), anime && 'Anime: search under Anime to keep it with your AniList titles'].filter(Boolean).join(' · '), actions);
}

// ---- Settings, import, stats, lists ----
function settings() {
  const form = h('form', { className: 'fields', onsubmit: event => {
    event.preventDefault();
    const data = new FormData(form);
    state.scoreFormat = data.get('scoreFormat');
    state.autoSync = data.has('autoSync');
    document.documentElement.dataset.theme = data.get('theme');
    try { localStorage.setItem('shelf-theme', data.get('theme')); } catch { /* applies until reload */ }
    redrawSky();
    tint();
    state.tmdbKey = data.get('tmdbKey').trim();
    persist();
    render();
    $('dialog').close();
    refreshTmdb();
  } },
    field('Score format', h('select', { name: 'scoreFormat' }, options(Object.entries(FORMATS).map(([k, f]) => [k, f.label]), state.scoreFormat)), true),
    field('Theme', h('select', { name: 'theme' }, options([['dark', 'Night sky'], ['light', 'Star atlas (light)'], ['auto', 'Match my device']], document.documentElement.dataset.theme)), true),
    h('div', { className: 'wide' }, check('autoSync', 'Sync with AniList automatically when I open Orrery', state.autoSync)),
    field('TMDB API key or read access token', h('input', { name: 'tmdbKey', value: state.tmdbKey, autocomplete: 'off', spellcheck: false }), true),
    h('p', { className: 'wide muted' }, 'For movie and TV search. Make a free account at themoviedb.org, then open Settings → API. The key stays in this browser and is left out of backups.'),
    h('button', { className: 'primary wide' }, 'Save'));
  dialog('Settings', form,
    h('h3', {}, 'On your phone'),
    h('p', { className: 'muted' }, 'Add Orrery to your home screen to open it like an app: in Safari use Share → Add to Home Screen, in Chrome use the menu → Add to Home screen. On iPhone and iPad the home screen app keeps its own library, separate from Safari, so add it before you import, or back up and restore. Safari may also erase a website’s data if you do not visit for a while.'),
    h('h3', {}, 'Backup'),
    h('p', { className: 'muted' }, 'Your library lives only in this browser. Back it up to keep a copy or move it to another device.'),
    h('div', { className: 'row wrap' },
      h('button', { onclick: backup }, 'Back up to a file'),
      h('button', { onclick: () => $('file').click() }, 'Restore from a file'),
      h('button', { className: 'danger', onclick: () => {
        if (!confirm('Erase your whole library from this browser? This cannot be undone.')) return;
        state = blank();
        persist();
        render();
        $('dialog').close();
      } }, 'Erase everything')),
    h('p', { className: 'muted' }, 'Backups hold only the TMDB number of each movie and show, plus what you entered. Restoring fetches the titles and posters again, which needs your TMDB key.'));
}

function backup() {
  const { tmdbKey, ...data } = state;
  data.entries = Object.fromEntries(Object.entries(data.entries).map(([k, e]) => [k, stripTmdb(e)]));
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  h('a', { href: url, download: 'orrery-backup.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function restore(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.version !== 1 || typeof data.entries !== 'object') throw new Error();
    if (!confirm(`Replace your library with the ${Object.keys(data.entries).length} titles in this file?`)) return;
    const entries = Object.fromEntries(Object.entries(data.entries).map(([k, e]) => [k, stripTmdb(newEntry(e))]));
    state = { ...blank(), ...data, entries, tmdbKey: state.tmdbKey };
    persist();
    render();
    $('dialog').close();
    refreshTmdb();
  } catch {
    toast('That file is not an Orrery backup.');
  }
}

function applyImport(got, overwrite) {
  const first = !Object.keys(state.entries).length;
  const merged = mergeImport(state.entries, state.deleted, got.entries, overwrite);
  Object.assign(state, { entries: merged.entries, deleted: merged.deleted, advancedScoring: got.advancedScoring, lastSync: Date.now() });
  // A list renamed or deleted here stays gone unless something is still in it.
  const used = name => overwrite || !state.removedLists.includes(name) || Object.values(state.entries).some(e => e.customLists.includes(name));
  state.customLists = [...new Set([...state.customLists, ...got.customLists.filter(used)])];
  if (first || overwrite) state.scoreFormat = got.scoreFormat;
  return merged.count;
}

// Picks up changes made on AniList, at most every six hours. Failures stay quiet: the Import window reports them.
let syncing = false;
async function autoSync() {
  if (syncing || !state.autoSync || !state.username || Date.now() - state.lastSync < 6 * 36e5) return;
  syncing = true;
  try {
    const count = applyImport(await importAniList(state.username, ''), false);
    await persist();
    render();
    if (count.added || count.changed) toast(`Synced with AniList: ${count.added} new, ${count.changed} changed`);
  } catch { /* offline or private: try again next time */ }
  syncing = false;
}

function importDialog() {
  const status = h('p', { className: 'wide', 'aria-live': 'polite' });
  const form = h('form', { className: 'fields', onsubmit: async event => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector('button');
    button.disabled = syncing = true;
    try {
      const got = await importAniList(data.get('username').trim(), data.get('token').trim(), text => status.textContent = text);
      state.username = data.get('username').trim();
      const c = applyImport(got, data.has('overwrite'));
      await persist();
      render();
      status.textContent = `Done. ${c.added} added, ${c.updated} updated` +
        (c.kept ? `, ${c.kept} kept as you edited them here` : '') + (c.removed ? `, ${c.removed} left out because you removed them here` : '') + '.';
    } catch (error) {
      status.textContent = error.message;
    }
    button.disabled = syncing = false;
  } },
    field('AniList username', h('input', { name: 'username', value: state.username, required: true, autocomplete: 'off', autocapitalize: 'off' }), true),
    h('details', { className: 'wide' },
      h('summary', {}, 'My list is private, or has private entries'),
      h('p', { className: 'muted' }, 'On anilist.co open Settings → Developer → Create new client, set the redirect URL to https://anilist.co/api/v2/oauth/pin, then open ',
        h('code', {}, 'https://anilist.co/api/v2/oauth/authorize?client_id=YOUR_ID&response_type=token'), ' and paste the token it shows. It is used for this import only and is not saved, so automatic syncing sees only your public list.'),
      h('input', { name: 'token', type: 'password', placeholder: 'Access token (optional)', autocomplete: 'off' })),
    h('div', { className: 'wide' }, check('overwrite', 'Replace changes I made here with what is on AniList', false)),
    h('button', { className: 'primary wide' }, 'Import'),
    status);
  dialog('Import from AniList', h('p', { className: 'muted' }, 'Brings in your anime and manga with scores, statuses, progress, dates, notes, custom lists and favourites. It only reads from AniList, and afterwards Orrery syncs by itself when you open it (you can turn that off in Settings).'), form);
}

function statsDialog() {
  const s = stats(state.entries);
  const top = s.genres[0]?.[1] || 1;
  const tile = (value, label) => h('div', {}, h('b', {}, value), h('span', { className: 'muted' }, label));
  dialog('Stats',
    h('div', { className: 'tiles' },
      tile(s.total, 'Titles'), ...Object.entries(s.kinds).map(([k, n]) => tile(n, KINDS[k])),
      tile(s.episodes, 'Episodes'), tile(s.chapters, 'Chapters'), tile(s.days.toFixed(1), 'Days watched'),
      tile(s.mean ? s.mean.toFixed(1) : '–', 'Mean score (out of 100)')),
    h('h3', {}, 'Genres'),
    h('div', { className: 'bars' }, s.genres.map(([g, n]) => [h('span', {}, g), h('i', { style: `width:${n / top * 100}%` }), h('span', {}, n)])));
}

function listsDialog() {
  const rename = (from, to) => {
    state.customLists = [...new Set(state.customLists.map(n => n === from ? to : n).filter(Boolean))];
    for (const e of Object.values(state.entries)) if (e.customLists.includes(from)) {
      e.customLists = [...new Set(e.customLists.map(n => n === from ? to : n).filter(Boolean))];
      e.updatedAt = e.editedAt = Date.now();
    }
    state.removedLists = [...new Set([...state.removedLists, from])].filter(n => n !== to);
    if (filter.list === from) filter.list = to || '';
    persist();
    render();
    listsDialog();
  };
  const input = h('input', { placeholder: 'New list name', required: true, 'aria-label': 'New list name' });
  dialog('Custom lists',
    state.customLists.map(name => h('div', { className: 'row' }, h('span', { className: 'grow' }, name),
      h('button', { onclick: () => { const to = prompt('New name', name)?.trim(); if (to && to !== name) rename(name, to); } }, 'Rename'),
      h('button', { className: 'danger', onclick: () => confirm(`Delete the list “${name}”? Its titles stay in your library.`) && rename(name, null) }, 'Delete'))),
    h('form', { className: 'row', onsubmit: event => {
      event.preventDefault();
      const name = input.value.trim();
      if (name && !state.customLists.includes(name)) state.customLists.push(name);
      state.removedLists = state.removedLists.filter(n => n !== name);
      persist();
      render();
      listsDialog();
    } }, input, h('button', { className: 'primary' }, 'Create')));
}

// ---- Start ----
$('add').onclick = () => addDialog('');
$('import').onclick = importDialog;
$('emptyImport').onclick = importDialog;
$('emptyAdd').onclick = () => addDialog('');
$('online').onclick = () => { searchKind = 'all'; addDialog(filter.query.trim()); };
$('stats').onclick = statsDialog;
$('settings').onclick = settings;
$('newList').onclick = listsDialog;
$('editLists').onclick = listsDialog;
$('file').onchange = e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
$('query').oninput = e => { filter.query = e.target.value; shown = 60; render(); };
for (const id of ['sort', 'year', 'country']) $(id).onchange = e => { filter[id] = e.target.value; shown = 60; render(); };
$('view').onclick = () => { state.view = state.view === 'grid' ? 'rows' : 'grid'; persist(); render(); };
$('more').onclick = showMore;
// Load the next titles before the end of the list is reached.
new IntersectionObserver(([entry]) => entry.isIntersecting && showMore(), { rootMargin: '600px' }).observe($('more'));

// A press and release outside the dialog closes it.
const outside = e => { const r = $('dialog').getBoundingClientRect(); return e.target === $('dialog') && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
let pressedOutside = false;
$('dialog').onpointerdown = e => pressedOutside = outside(e);
$('dialog').onclick = e => { if (pressedOutside && outside(e)) $('dialog').close(); };

document.onkeydown = e => {
  if ($('dialog').open || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  if (e.key === '/') { e.preventDefault(); $('query').focus(); }
  if (e.key === 'n') { e.preventDefault(); addDialog(''); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) autoSync(); });
const redrawSky = startSky($('sky'));
// The phone's status bar follows the theme that is showing.
const tint = () => document.querySelector('meta[name=theme-color]').content = (document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'auto' && matchMedia('(prefers-color-scheme: light)').matches ? '#fbf8f0' : '#10152b');
matchMedia('(prefers-color-scheme: light)').addEventListener('change', tint);
tint();
navigator.serviceWorker?.register('sw.js').catch(() => {});

try {
  state = { ...blank(), ...await load() };
} catch {
  // Do not render an empty library that a later save would write over the real one.
  toast('Your library could not be read. Reload the page, and check that this browser allows storage.');
  throw new Error('storage unavailable');
}
render();
refreshTmdb().then(autoSync);
