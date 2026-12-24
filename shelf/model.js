// Data rules with no DOM or network, so they can be tested in Node.

export const KINDS = { anime: 'Anime', manga: 'Manga', tv: 'TV', movie: 'Movie' };
export const STATUSES = ['CURRENT', 'REPEATING', 'COMPLETED', 'PAUSED', 'DROPPED', 'PLANNING'];
export const statusLabel = (status, kind) => ({
  CURRENT: kind === 'manga' ? 'Reading' : kind ? 'Watching' : 'Current',
  REPEATING: kind === 'manga' ? 'Rereading' : kind ? 'Rewatching' : 'Repeating',
  COMPLETED: 'Completed', PAUSED: 'Paused', DROPPED: 'Dropped', PLANNING: 'Planning'
})[status];

export const FORMATS = {
  POINT_100: { label: '100 point', max: 100, step: 1, to100: 1 },
  POINT_10_DECIMAL: { label: '10 point decimal', max: 10, step: 0.1, to100: 10 },
  POINT_10: { label: '10 point', max: 10, step: 1, to100: 10 },
  POINT_5: { label: '5 star', max: 5, step: 1, to100: 20 },
  POINT_3: { label: '3 point smiley', max: 3, step: 1, to100: null }
};
const SMILEY = [0, 35, 60, 85];

// Scores keep the format they were given in and are converted only for display,
// so switching formats never loses the original number.
export function convertScore(score, from, to) {
  if (!score || from === to) return score || 0;
  const hundred = from === 'POINT_3' ? SMILEY[score] : score * FORMATS[from].to100;
  if (to === 'POINT_3') return hundred >= 73 ? 3 : hundred >= 48 ? 2 : 1;
  const n = hundred / FORMATS[to].to100;
  const step = FORMATS[to].step;
  return Number(Math.max(step, Math.round(n / step) * step).toFixed(1));
}

export function showScore(score, format) {
  if (!score) return '';
  if (format === 'POINT_5') return '★'.repeat(score) + '☆'.repeat(5 - score);
  if (format === 'POINT_3') return ['', '🙁', '😐', '🙂'][score];
  return format === 'POINT_10_DECIMAL' ? score.toFixed(1) : String(score);
}

export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function newEntry(media, now = Date.now()) {
  return {
    status: 'PLANNING', score: 0, scoreFormat: 'POINT_10', advancedScores: {}, progress: 0, progressVolumes: 0,
    repeat: 0, priority: 0, private: false, hidden: false, notes: '', customLists: [], startedAt: '', completedAt: '',
    favourite: false, addedAt: now, updatedAt: now, editedAt: null,
    titles: [], genres: [], tags: [], studios: [], ...media
  };
}

// The bookkeeping AniList does for you when progress or status changes.
export function applyRules(before, after, date = today()) {
  const e = { ...after };
  if (e.total && e.progress > e.total) e.progress = e.total;
  if (e.progress !== before.progress && e.status === before.status) {
    if (e.total && e.progress === e.total) e.status = 'COMPLETED';
    else if (e.progress > 0 && e.status === 'PLANNING') e.status = 'CURRENT';
  }
  if (e.status !== before.status) {
    if ((e.status === 'CURRENT' || e.status === 'COMPLETED') && !e.startedAt && before.status === 'PLANNING') e.startedAt = date;
    if (e.status === 'COMPLETED') {
      if (!e.completedAt) e.completedAt = date;
      if (e.total) e.progress = e.total;
      if (e.kind === 'movie') e.progress = 1;
      if (before.status === 'REPEATING' && e.repeat === before.repeat) e.repeat++;
    }
    if (e.status === 'REPEATING' && before.status === 'COMPLETED' && e.progress === before.progress) e.progress = 0;
  }
  return e;
}

const fuzzy = d => !d?.year ? '' : [d.year, d.month, d.day].slice(0, !d.month ? 1 : !d.day ? 2 : 3)
  .map(n => String(n).padStart(2, '0')).join('-');

const plain = html => (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

export function mediaFromAniList(m) {
  const kind = m.type === 'MANGA' ? 'manga' : 'anime';
  return {
    key: `anilist:${m.id}`, source: 'anilist', kind, id: m.id,
    title: m.title.userPreferred || m.title.romaji || m.title.english || m.title.native,
    titles: [...new Set([m.title.romaji, m.title.english, m.title.native].filter(Boolean))],
    cover: m.coverImage?.large || '', format: m.format || '', year: m.seasonYear || m.startDate?.year || null,
    country: m.countryOfOrigin || '', genres: m.genres || [],
    tags: (m.tags || []).filter(t => t.rank >= 50 && !t.isMediaSpoiler).map(t => t.name),
    studios: (m.studios?.nodes || []).map(s => s.name),
    total: (kind === 'manga' ? m.chapters : m.episodes) || null, volumes: m.volumes || null,
    duration: m.duration || null, average: m.averageScore || null, url: m.siteUrl || '', description: plain(m.description)
  };
}

export function entryFromAniList(row, scoreFormat, now = Date.now()) {
  const updatedAt = row.updatedAt ? row.updatedAt * 1000 : now;
  return newEntry({
    ...mediaFromAniList(row.media),
    status: row.status, score: row.score || 0, scoreFormat,
    advancedScores: row.advancedScores || {}, progress: row.progress || 0, progressVolumes: row.progressVolumes || 0,
    repeat: row.repeat || 0, priority: row.priority || 0, private: !!row.private, hidden: !!row.hiddenFromStatusLists,
    notes: row.notes || '', customLists: (row.customLists || []).filter(l => l.enabled).map(l => l.name),
    startedAt: fuzzy(row.startedAt), completedAt: fuzzy(row.completedAt),
    addedAt: row.createdAt ? row.createdAt * 1000 : updatedAt, updatedAt
  }, now);
}

// TMDB genre names mapped onto AniList's, so one genre filter covers everything.
const GENRES = {
  'Science Fiction': ['Sci-Fi'], 'Action & Adventure': ['Action', 'Adventure'], 'Sci-Fi & Fantasy': ['Sci-Fi', 'Fantasy'],
  'War & Politics': ['War'], Animation: [], 'TV Movie': []
};
// AniList genres TMDB has no genre for, recovered from its keywords.
const KEYWORDS = [
  ['Supernatural', /supernatural|ghost|vampire|demon|paranormal/], ['Psychological', /psychological/],
  ['Slice of Life', /slice of life/], ['Sports', /\bsports?\b/], ['Mecha', /\bmecha\b|giant robot/],
  ['Thriller', /thriller/], ['Mahou Shoujo', /magical girl/]
];

export function tmdbGenres(names, keywords = []) {
  let out = names.flatMap(n => GENRES[n] ?? [n]);
  // "Sci-Fi & Fantasy" covers both; keywords can say which one it is.
  if (names.includes('Sci-Fi & Fantasy')) {
    const scifi = keywords.some(k => /sci-?fi|science fiction|space|dystopia|alien|future|robot|time travel/.test(k));
    const fantasy = keywords.some(k => /fantasy|magic|dragon|witch|wizard|myth/.test(k));
    if (scifi !== fantasy) out = out.filter(g => g !== (scifi ? 'Fantasy' : 'Sci-Fi'));
  }
  for (const [genre, re] of KEYWORDS) if (keywords.some(k => re.test(k))) out.push(genre);
  return [...new Set(out)].sort();
}

// TMDB's terms allow its data to be cached for 6 months at most.
// Refresh from 5 months, and drop whatever is still unrefreshed at 6.
export const REFRESH_AFTER = 150 * 864e5;
export const EXPIRES_AFTER = 180 * 864e5;
export const tmdbAge = (e, now = Date.now()) => now - (e.fetchedAt ?? e.addedAt);

// What is left is the TMDB ID and what you entered yourself.
export function stripTmdb(e) {
  if (e.source !== 'tmdb') return e;
  const season = e.season === null ? '' : `, season ${e.season}`;
  return {
    ...e, title: `${KINDS[e.kind]} #${e.id}${season}`, titles: [], cover: '', year: null, country: '',
    genres: e.genresEdited ? e.genres : [], tags: [], studios: [], total: null, duration: null, average: null,
    description: '', fetchedAt: 0
  };
}

// d is a /movie/{id} or /tv/{id} response with keywords (and credits for movies) appended.
export function mediaFromTmdb(type, d, season = null) {
  const s = season === null ? null : d.seasons.find(x => x.season_number === season);
  const words = (d.keywords?.keywords || d.keywords?.results || []).map(k => k.name.toLowerCase());
  const title = d.title || d.name;
  const poster = s?.poster_path || d.poster_path;
  const date = (s ? s.air_date : d.release_date || d.first_air_date) || '';
  const seasonName = s && (/^season \d+$/i.test(s.name) || !s.name ? `Season ${season}` : s.name);
  return {
    key: `tmdb:${type}:${d.id}` + (s ? `:s${season}` : ''), source: 'tmdb', fetchedAt: Date.now(), kind: type, id: d.id, season,
    title: s ? `${title}: ${seasonName}` : title,
    titles: [...new Set([d.original_title || d.original_name, title].filter(Boolean))],
    cover: poster ? `https://image.tmdb.org/t/p/w342${poster}` : '',
    format: type === 'movie' ? 'MOVIE' : s ? 'SEASON' : 'SERIES',
    year: Number(date.slice(0, 4)) || null,
    country: d.origin_country?.[0] || d.production_countries?.[0]?.iso_3166_1 || '',
    genres: tmdbGenres((d.genres || []).map(g => g.name), words),
    tags: words.slice(0, 12),
    studios: (type === 'tv' && d.networks?.length ? d.networks : d.production_companies || []).slice(0, 3).map(n => n.name),
    total: type === 'movie' ? 1 : (s ? s.episode_count : d.number_of_episodes) || null, volumes: null,
    duration: d.runtime || d.episode_run_time?.[0] || d.last_episode_to_air?.runtime || null,
    average: d.vote_average ? Math.round((s?.vote_average || d.vote_average) * 10) : null,
    url: `https://www.themoviedb.org/${type}/${d.id}` + (s ? `/season/${season}` : ''),
    description: s?.overview || d.overview || ''
  };
}

const USER_FIELDS = ['status', 'score', 'scoreFormat', 'advancedScores', 'progress', 'progressVolumes', 'repeat', 'priority',
  'private', 'hidden', 'notes', 'customLists', 'startedAt', 'completedAt', 'favourite', 'addedAt', 'updatedAt', 'editedAt'];

// Re-importing takes AniList's changes but keeps anything edited or removed here more recently.
export function mergeImport(entries, deleted, incoming, overwrite = false) {
  const out = { ...entries }, gone = { ...deleted };
  const count = { added: 0, updated: 0, kept: 0, removed: 0, changed: 0 };
  const mine = e => JSON.stringify(['status', 'score', 'progress', 'progressVolumes', 'repeat', 'notes', 'customLists', 'startedAt', 'completedAt', 'favourite'].map(f => e[f]));
  for (const next of incoming) {
    const old = out[next.key];
    if (!old) {
      if (!overwrite && gone[next.key] >= next.updatedAt) { count.removed++; continue; }
      delete gone[next.key];
      out[next.key] = next;
      count.added++;
      continue;
    }
    const keep = !overwrite && old.editedAt > next.updatedAt;
    const merged = { ...next };
    if (keep) for (const f of USER_FIELDS) merged[f] = old[f];
    else merged.addedAt = Math.min(old.addedAt, next.addedAt);
    if (old.genresEdited && !overwrite) { merged.genres = old.genres; merged.genresEdited = true; }
    out[next.key] = merged;
    count[keep ? 'kept' : 'updated']++;
    if (mine(merged) !== mine(old)) count.changed++;
  }
  return { entries: out, deleted: gone, count };
}

export function select(entries, f, format) {
  const q = (f.query || '').trim().toLowerCase();
  const list = Object.values(entries).filter(e =>
    (!f.kind || e.kind === f.kind) &&
    (!f.status || (e.status === f.status && !e.hidden)) &&
    (!f.list || e.customLists.includes(f.list)) &&
    (!f.favourite || e.favourite) &&
    (!f.genres?.length || f.genres.every(g => e.genres.includes(g))) &&
    (!f.year || e.year === Number(f.year)) &&
    (!f.country || e.country === f.country) &&
    (!q || [e.title, ...e.titles, ...e.studios, ...e.tags, e.notes].some(t => t.toLowerCase().includes(q))));
  const value = {
    title: () => 0, score: e => convertScore(e.score, e.scoreFormat, 'POINT_100'), progress: e => e.progress,
    updated: e => e.updatedAt, added: e => e.addedAt, started: e => e.startedAt, completed: e => e.completedAt,
    year: e => e.year || 0, average: e => e.average || 0, priority: e => e.priority
  }[f.sort || 'title'];
  return list.sort((a, b) => {
    const x = value(a), y = value(b);
    return x < y ? 1 : x > y ? -1 : a.title.localeCompare(b.title);
  });
}

export function stats(entries) {
  const list = Object.values(entries);
  const scored = list.filter(e => e.score);
  const genres = {};
  let minutes = 0, episodes = 0, chapters = 0;
  for (const e of list) {
    const n = e.progress + (e.repeat * (e.total || 0));
    if (e.kind === 'manga') chapters += n;
    else {
      if (e.kind !== 'movie') episodes += n;
      minutes += n * (e.duration || 0);
    }
    if (e.status !== 'PLANNING') for (const g of e.genres) genres[g] = (genres[g] || 0) + 1;
  }
  return {
    total: list.length, episodes, chapters, days: minutes / 1440,
    mean: scored.length ? scored.reduce((s, e) => s + convertScore(e.score, e.scoreFormat, 'POINT_100'), 0) / scored.length : 0,
    kinds: Object.fromEntries(Object.keys(KINDS).map(k => [k, list.filter(e => e.kind === k).length])),
    genres: Object.entries(genres).sort((a, b) => b[1] - a[1])
  };
}
