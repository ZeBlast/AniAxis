import { KINDS, STATUSES, FORMATS, statusLabel, convertScore, showScore, newEntry, applyRules, mergeImport, mediaFromAniList, mediaFromTmdb, select, stats, stripTmdb, tmdbAge, REFRESH_AFTER, EXPIRES_AFTER } from './model.js';
import { importAniList, searchAniList, searchTmdb, tmdbDetails } from './api.js';
import { load, save } from './store.js';

const $ = id => document.getElementById(id);
const blank = () => ({ version: 1, entries: {}, deleted: {}, customLists: [], advancedScoring: [], scoreFormat: 'POINT_10', removedLists: [], username: '', tmdbKey: '', view: 'grid' });
let state = blank();
const filter = { kind: '', status: '', list: '', favourite: false, genres: [], year: '', country: '', query: '', sort: 'title' };
let shown = 60;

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
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const toastBox = $('toast');
function toast(text) {
  // An open dialog covers the rest of the page, so the message has to go inside it.
  ($('dialog').open ? $('dialog') : document.body).append(toastBox);
  toastBox.textContent = text;
  toastBox.hidden = !text;
  clearTimeout(toast.timer);
  if (text) toast.timer = setTimeout(() => toastBox.hidden = true, 6000);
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

function add(media, patch = {}) {
  const base = newEntry({ ...media, scoreFormat: state.scoreFormat });
  const entry = applyRules(base, { ...base, ...patch });
  entry.editedAt = Date.now();
  state.entries[entry.key] = entry;
  delete state.deleted[entry.key];
  persist();
  render();
  return entry;
}

const cover = e => e.cover ? h('img', { src: e.cover, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }, e.title);
const scoreText = e => showScore(convertScore(e.score, e.scoreFormat, state.scoreFormat), state.scoreFormat);
const progressText = e => e.kind === 'movie' ? '' : `${e.progress} / ${e.total || '?'}`;

function card(e) {
  const canStep = ['CURRENT', 'REPEATING'].includes(e.status) && (!e.total || e.progress < e.total);
  return h('article', { className: 'card' },
    h('button', { className: 'open', onclick: () => editor(e.key), 'aria-label': `Edit ${e.title}` }, cover(e)),
    h('div', { className: 'info' },
      h('h3', {}, e.favourite && h('span', { className: 'fav', title: 'Favourite' }, '♥ '), e.title),
      h('p', { className: 'muted' }, [KINDS[e.kind], e.year, statusLabel(e.status, e.kind)].filter(Boolean).join(' · ')),
      h('p', { className: 'genres muted' }, e.genres.join(', ')),
      h('div', { className: 'foot' },
        h('b', { className: 'score' }, scoreText(e)),
        h('span', {}, progressText(e)),
        canStep && h('button', { className: 'step', 'aria-label': `Add one to ${e.title}`, onclick: () => change(e.key, { progress: e.progress + 1 }) }, '+1'))));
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

  const list = select(state.entries, filter, state.scoreFormat);
  $('count').textContent = `${list.length} title${list.length === 1 ? '' : 's'}`;
  $('results').className = state.view;
  $('results').replaceChildren(...list.slice(0, shown).map(card));
  $('more').hidden = list.length <= shown;
  $('empty').hidden = all.length > 0;
  $('view').textContent = state.view === 'grid' ? 'List view' : 'Grid view';
}

function dialog(title, ...body) {
  const d = $('dialog');
  d.replaceChildren(h('div', { className: 'head' }, h('h2', {}, title), h('button', { onclick: () => d.close(), 'aria-label': 'Close' }, '✕')), ...body.flat());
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

function editor(key) {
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
    $('dialog').close();
    change(key, patch);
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
        if (!confirm(`Remove “${e.title}” from your lists?`)) return;
        delete state.entries[key];
        state.deleted[key] = Date.now();
        $('dialog').close();
        persist();
        render();
      } }, 'Remove')));
  dialog(e.title,
    h('div', { className: 'about' }, cover(e), h('div', {},
      h('p', { className: 'muted' }, [KINDS[e.kind], e.format !== 'MOVIE' && e.format?.replace(/_/g, ' '), e.year, e.studios.join(', '), e.average && `Average ${e.average}%`].filter(Boolean).join(' · ')),
      h('p', { className: 'description' }, e.description),
      e.url && h('a', { href: e.url, target: '_blank', rel: 'noopener' }, `Open on ${e.source === 'tmdb' ? 'TMDB' : 'AniList'}`))),
    form);
}

// ---- Search and add ----
let searchKind = 'screen', searchRun = 0;

function addDialog() {
  const input = h('input', { type: 'search', enterKeyHint: 'search', placeholder: 'Title…', required: true, 'aria-label': 'Title to search for' });
  const out = h('div', { className: 'found', 'aria-live': 'polite' });
  const form = h('form', { className: 'row search-form', onsubmit: event => { event.preventDefault(); input.blur(); search(input.value.trim(), out); } },
    h('select', { 'aria-label': 'Where to search', onchange: ev => { searchKind = ev.target.value; out.replaceChildren(); } },
      options([['screen', 'Movies & TV'], ['ANIME', 'Anime'], ['MANGA', 'Manga']], searchKind)),
    input, h('button', { className: 'primary' }, 'Search'));
  dialog('Add a title', form, out);
  input.focus();
}

async function search(query, out) {
  if (!query) return;
  if (searchKind === 'screen' && !state.tmdbKey) {
    out.replaceChildren(h('p', {}, 'Movie and TV search needs a free TMDB key. Add it in ', h('button', { onclick: settings }, 'Settings'), '.'));
    return;
  }
  const run = ++searchRun;
  out.replaceChildren(h('p', { className: 'muted' }, 'Searching…'));
  try {
    const found = searchKind === 'screen'
      ? (await searchTmdb(state.tmdbKey, query)).map(tmdbResult)
      : (await searchAniList(query, searchKind)).map(aniResult);
    if (run === searchRun) out.replaceChildren(...found.length ? found : [h('p', {}, 'Nothing found.')]);
  } catch (error) {
    if (run === searchRun) out.replaceChildren(h('p', { className: 'danger' }, error.message));
  }
}

const result = (image, title, sub, action) => h('div', { className: 'result' },
  image ? h('img', { src: image, alt: '', loading: 'lazy' }) : h('div', { className: 'nocover' }),
  h('div', {}, h('h3', {}, title), h('p', { className: 'muted' }, sub)), action);

function addButton(media) {
  if (state.entries[media.key]) return h('button', { onclick: () => editor(media.key) }, 'Edit');
  return h('button', { className: 'primary', onclick: () => editor(add(media).key) }, 'Add');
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
    state.tmdbKey = data.get('tmdbKey').trim();
    persist();
    render();
    $('dialog').close();
    refreshTmdb();
  } },
    field('Score format', h('select', { name: 'scoreFormat' }, options(Object.entries(FORMATS).map(([k, f]) => [k, f.label]), state.scoreFormat)), true),
    field('TMDB API key or read access token', h('input', { name: 'tmdbKey', value: state.tmdbKey, autocomplete: 'off', spellcheck: false }), true),
    h('p', { className: 'wide muted' }, 'For movie and TV search. Make a free account at themoviedb.org, then open Settings → API. The key stays in this browser and is left out of backups.'),
    h('button', { className: 'primary wide' }, 'Save'));
  dialog('Settings', form,
    h('h3', {}, 'On your phone'),
    h('p', { className: 'muted' }, 'Add Shelf to your home screen to open it like an app: in Safari use Share → Add to Home Screen, in Chrome use the menu → Add to Home screen. On iPhone and iPad the home screen app keeps its own library, separate from Safari, so add it before you import, or back up and restore. Safari may also erase a website’s data if you do not visit for a while.'),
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
  h('a', { href: url, download: 'shelf-backup.json' }).click();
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
    toast('That file is not a Shelf backup.');
  }
}

function importDialog() {
  const status = h('p', { className: 'wide', 'aria-live': 'polite' });
  const form = h('form', { className: 'fields', onsubmit: async event => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const got = await importAniList(data.get('username').trim(), data.get('token').trim(), text => status.textContent = text);
      const first = !Object.keys(state.entries).length;
      const merged = mergeImport(state.entries, state.deleted, got.entries, data.has('overwrite'));
      Object.assign(state, { entries: merged.entries, deleted: merged.deleted, username: data.get('username').trim(), advancedScoring: got.advancedScoring });
      // A list renamed or deleted here stays gone unless something is still in it.
      const used = name => data.has('overwrite') || !state.removedLists.includes(name) || Object.values(state.entries).some(e => e.customLists.includes(name));
      state.customLists = [...new Set([...state.customLists, ...got.customLists.filter(used)])];
      if (first || data.has('overwrite')) state.scoreFormat = got.scoreFormat;
      await persist();
      render();
      const c = merged.count;
      status.textContent = `Done. ${c.added} added, ${c.updated} updated` +
        (c.kept ? `, ${c.kept} kept as you edited them here` : '') + (c.removed ? `, ${c.removed} left out because you removed them here` : '') + '.';
    } catch (error) {
      status.textContent = error.message;
    }
    button.disabled = false;
  } },
    field('AniList username', h('input', { name: 'username', value: state.username, required: true, autocomplete: 'off' }), true),
    h('details', { className: 'wide' },
      h('summary', {}, 'My list is private, or has private entries'),
      h('p', { className: 'muted' }, 'On anilist.co open Settings → Developer → Create new client, set the redirect URL to https://anilist.co/api/v2/oauth/pin, then open ',
        h('code', {}, 'https://anilist.co/api/v2/oauth/authorize?client_id=YOUR_ID&response_type=token'), ' and paste the token it shows. It is used for this import only and is not saved.'),
      h('input', { name: 'token', type: 'password', placeholder: 'Access token (optional)', autocomplete: 'off' })),
    h('div', { className: 'wide' }, check('overwrite', 'Replace changes I made here with what is on AniList', false)),
    h('button', { className: 'primary wide' }, 'Import'),
    status);
  dialog('Import from AniList', h('p', { className: 'muted' }, 'Brings in your anime and manga with scores, statuses, progress, dates, notes, custom lists and favourites. It only reads from AniList.'), form);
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
$('add').onclick = addDialog;
$('import').onclick = importDialog;
$('emptyImport').onclick = importDialog;
$('emptyAdd').onclick = addDialog;
$('stats').onclick = statsDialog;
$('settings').onclick = settings;
$('newList').onclick = listsDialog;
$('editLists').onclick = listsDialog;
$('file').onchange = e => { if (e.target.files[0]) restore(e.target.files[0]); e.target.value = ''; };
$('query').oninput = e => { filter.query = e.target.value; shown = 60; render(); };
for (const id of ['sort', 'year', 'country']) $(id).onchange = e => { filter[id] = e.target.value; shown = 60; render(); };
$('view').onclick = () => { state.view = state.view === 'grid' ? 'rows' : 'grid'; persist(); render(); };
$('more').onclick = () => { shown += 60; render(); };

try {
  state = { ...blank(), ...await load() };
} catch {
  // Do not render an empty library that a later save would write over the real one.
  toast('Your library could not be read. Reload the page, and check that this browser allows storage.');
  throw new Error('storage unavailable');
}
render();
refreshTmdb();
