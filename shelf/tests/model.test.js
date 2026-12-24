import test from 'node:test';
import assert from 'node:assert/strict';
import { convertScore, showScore, newEntry, applyRules, entryFromAniList, mergeImport, tmdbGenres, mediaFromTmdb, select, stats, stripTmdb, tmdbAge } from '../model.js';

const row = (patch = {}) => ({
  status: 'COMPLETED', score: 8.5, progress: 12, repeat: 1, updatedAt: 100, createdAt: 50, notes: 'n',
  customLists: [{ name: 'Best', enabled: true }, { name: 'Other', enabled: false }],
  startedAt: { year: 2020, month: 3, day: null }, completedAt: { year: 2020, month: 4, day: 2 },
  media: { id: 1, type: 'ANIME', format: 'TV', episodes: 12, duration: 24, genres: ['Drama'], title: { userPreferred: 'A', romaji: 'A', english: null, native: 'ア' }, description: 'x<br>&amp; <i>y</i>' },
  ...patch
});

test('import keeps scores, lists and partial dates exactly', () => {
  const e = entryFromAniList(row(), 'POINT_10_DECIMAL');
  assert.equal(e.score, 8.5);
  assert.deepEqual(e.customLists, ['Best']);
  assert.equal(e.startedAt, '2020-03');
  assert.equal(e.completedAt, '2020-04-02');
  assert.deepEqual(e.genres, ['Drama']);
  assert.equal(e.description, 'x\n& y');
  assert.equal(e.updatedAt, 100000);
});

test('score conversion', () => {
  assert.equal(convertScore(8.5, 'POINT_10_DECIMAL', 'POINT_100'), 85);
  assert.equal(convertScore(8.5, 'POINT_10_DECIMAL', 'POINT_10_DECIMAL'), 8.5);
  assert.equal(convertScore(85, 'POINT_100', 'POINT_5'), 4);
  assert.equal(convertScore(5, 'POINT_100', 'POINT_5'), 1, 'a scored title never becomes unscored');
  assert.equal(convertScore(3, 'POINT_3', 'POINT_10'), 9);
  assert.equal(convertScore(0, 'POINT_5', 'POINT_100'), 0);
  assert.equal(showScore(3, 'POINT_5'), '★★★☆☆');
});

test('progress and status bookkeeping', () => {
  const e = newEntry({ kind: 'tv', total: 3 });
  const started = applyRules(e, { ...e, progress: 1 }, '2026-01-01');
  assert.equal(started.status, 'CURRENT');
  assert.equal(started.startedAt, '2026-01-01');
  const done = applyRules(started, { ...started, progress: 9 }, '2026-01-05');
  assert.deepEqual([done.status, done.progress, done.completedAt], ['COMPLETED', 3, '2026-01-05']);
  const again = applyRules(done, { ...done, status: 'REPEATING' });
  assert.equal(again.progress, 0);
  assert.equal(applyRules(again, { ...again, progress: 3 }).repeat, 1);
});

test('re-import keeps newer local edits and removals', () => {
  const first = mergeImport({}, {}, [entryFromAniList(row(), 'POINT_10')]);
  assert.equal(first.count.added, 1);
  const edited = { 'anilist:1': { ...first.entries['anilist:1'], score: 3, editedAt: 200000 } };
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row(), 'POINT_10')]).entries['anilist:1'].score, 3);
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row({ updatedAt: 300, score: 9 }), 'POINT_10')]).entries['anilist:1'].score, 9);
  assert.equal(mergeImport(edited, {}, [entryFromAniList(row(), 'POINT_10')], true).entries['anilist:1'].score, 8.5);
  const removed = mergeImport({}, { 'anilist:1': 200000 }, [entryFromAniList(row(), 'POINT_10')]);
  assert.deepEqual([removed.count.removed, Object.keys(removed.entries).length], [1, 0]);
});

test('TMDB genres use AniList names', () => {
  assert.deepEqual(tmdbGenres(['Science Fiction', 'Animation']), ['Sci-Fi']);
  assert.deepEqual(tmdbGenres(['Sci-Fi & Fantasy'], ['dragon']), ['Fantasy']);
  assert.deepEqual(tmdbGenres(['Sci-Fi & Fantasy']), ['Fantasy', 'Sci-Fi']);
  assert.deepEqual(tmdbGenres(['Drama'], ['psychological thriller']), ['Drama', 'Psychological', 'Thriller']);
});

test('TMDB seasons are separate titles', () => {
  const d = { id: 7, name: 'Show', first_air_date: '2010-01-01', number_of_episodes: 20, genres: [], seasons: [{ season_number: 2, name: 'Season 2', episode_count: 10, air_date: '2011-05-05' }] };
  const s = mediaFromTmdb('tv', d, 2);
  assert.deepEqual([s.key, s.title, s.total, s.year], ['tmdb:tv:7:s2', 'Show: Season 2', 10, 2011]);
  assert.equal(mediaFromTmdb('tv', d).total, 20);
});

test('filtering, sorting and stats across kinds', () => {
  const a = entryFromAniList(row(), 'POINT_10_DECIMAL');
  const b = newEntry({ key: 'tmdb:movie:2', kind: 'movie', title: 'B', genres: ['Drama'], status: 'COMPLETED', score: 90, scoreFormat: 'POINT_100', progress: 1, total: 1, duration: 120 });
  const all = { [a.key]: a, [b.key]: b };
  assert.deepEqual(select(all, { sort: 'score' }).map(e => e.title), ['B', 'A']);
  assert.deepEqual(select(all, { genres: ['Drama'], kind: 'movie' }).map(e => e.title), ['B']);
  assert.deepEqual(select(all, { list: 'Best' }).map(e => e.title), ['A']);
  const s = stats(all);
  assert.deepEqual([s.total, s.episodes, s.mean], [2, 24, 87.5]);
});

test('expired TMDB data is dropped and your own entries stay', () => {
  const media = mediaFromTmdb('movie', { id: 9, title: 'Film', overview: 'o', poster_path: '/p.jpg', genres: [{ name: 'Drama' }] });
  const e = newEntry({ ...media, score: 8, notes: 'mine', status: 'COMPLETED', progress: 1 });
  const s = stripTmdb(e);
  assert.deepEqual([s.title, s.cover, s.description, s.genres], ['Movie #9', '', '', []]);
  assert.deepEqual([s.id, s.score, s.notes, s.status, s.progress], [9, 8, 'mine', 'COMPLETED', 1]);
  assert.deepEqual(stripTmdb({ ...e, genres: ['Mine'], genresEdited: true }).genres, ['Mine']);
  assert.ok(tmdbAge(s) > 180 * 864e5, 'stripped entries are refetched');
  const anime = entryFromAniList(row(), 'POINT_10');
  assert.equal(stripTmdb(anime), anime);
});
