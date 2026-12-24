import { entryFromAniList } from './model.js';

const MEDIA = `id type format episodes chapters volumes duration genres seasonYear countryOfOrigin averageScore siteUrl
  description startDate { year } title { userPreferred romaji english native } coverImage { large }
  tags { name rank isMediaSpoiler } studios(isMain: true) { nodes { name } }`;

async function anilist(query, variables, token) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify({ query, variables })
    }).catch(() => null);
    if (res?.status === 429 && attempt < 3) {
      await new Promise(r => setTimeout(r, (Number(res.headers.get('Retry-After')) || 30) * 1000));
      continue;
    }
    const body = await res?.json().catch(() => null);
    if (body?.data && !body.errors) return body.data;
    throw new Error(body?.errors?.[0]?.message || (res ? `AniList returned an error (${res.status}).` : 'Could not reach AniList. Check your connection.'));
  }
}

export async function importAniList(name, token, progress = () => {}) {
  progress('Reading your profile…');
  const { User: user } = await anilist(`query ($name: String) { User(name: $name) { id mediaListOptions { scoreFormat
    animeList { customLists advancedScoring advancedScoringEnabled } mangaList { customLists advancedScoring advancedScoringEnabled } } } }`,
    { name }, token);
  const { scoreFormat, animeList, mangaList } = user.mediaListOptions;

  const rows = new Map();
  for (const type of ['ANIME', 'MANGA']) {
    for (let chunk = 1, more = true; more; chunk++) {
      progress(`Importing ${type.toLowerCase()}… ${rows.size} so far`);
      const data = await anilist(`query ($id: Int, $type: MediaType, $chunk: Int) {
        MediaListCollection(userId: $id, type: $type, chunk: $chunk, perChunk: 500) { hasNextChunk lists { entries {
          status score progress progressVolumes repeat priority private hiddenFromStatusLists notes advancedScores
          customLists(asArray: true) updatedAt createdAt startedAt { year month day } completedAt { year month day }
          media { ${MEDIA} } } } } }`, { id: user.id, type, chunk }, token);
      // An entry is repeated in every list it belongs to.
      for (const list of data.MediaListCollection.lists) for (const row of list.entries) rows.set(row.media.id, row);
      more = data.MediaListCollection.hasNextChunk;
    }
  }

  const favourites = new Set();
  for (const kind of ['anime', 'manga']) {
    for (let page = 1, more = true; more; page++) {
      progress('Importing favourites…');
      const data = await anilist(`query ($id: Int, $page: Int) { User(id: $id) { favourites {
        ${kind}(page: $page, perPage: 25) { pageInfo { hasNextPage } nodes { id } } } } }`, { id: user.id, page }, token);
      const fav = data.User.favourites[kind];
      for (const node of fav.nodes) favourites.add(node.id);
      more = fav.pageInfo.hasNextPage;
    }
  }

  return {
    scoreFormat,
    customLists: [...new Set([...animeList.customLists, ...mangaList.customLists])],
    advancedScoring: [...new Set([animeList, mangaList].filter(l => l.advancedScoringEnabled).flatMap(l => l.advancedScoring))],
    entries: [...rows.values()].map(row => ({ ...entryFromAniList(row, scoreFormat), favourite: favourites.has(row.media.id) }))
  };
}

export async function searchAniList(search, type) {
  const data = await anilist(`query ($search: String, $type: MediaType) {
    Page(perPage: 24) { media(search: $search, type: $type, sort: SEARCH_MATCH) { ${MEDIA} } } }`, { search, type });
  return data.Page.media;
}

export async function searchAniListBoth(search) {
  const data = await anilist(`query ($search: String) {
    anime: Page(perPage: 8) { media(search: $search, type: ANIME, sort: SEARCH_MATCH) { ${MEDIA} } }
    manga: Page(perPage: 8) { media(search: $search, type: MANGA, sort: SEARCH_MATCH) { ${MEDIA} } } }`, { search });
  return { anime: data.anime.media, manga: data.manga.media };
}

// Accepts either TMDB credential: the short API key or the long read access token.
export async function tmdb(key, path, params = {}) {
  const bearer = key.length > 40;
  const query = new URLSearchParams({ ...params, ...(!bearer && { api_key: key }) });
  const res = await fetch(`https://api.themoviedb.org/3/${path}?${query}`,
    { headers: bearer ? { Authorization: `Bearer ${key}` } : {} }).catch(() => null);
  if (res?.ok) return res.json();
  const error = new Error(res?.status === 401 ? 'TMDB rejected the key. Check it in Settings.'
    : res ? `TMDB returned an error (${res.status}).` : 'Could not reach TMDB. Check your connection.');
  error.status = res?.status;
  throw error;
}

export const searchTmdb = async (key, query) => (await tmdb(key, 'search/multi', { query, include_adult: false }))
  .results.filter(r => r.media_type === 'movie' || r.media_type === 'tv');

export const tmdbDetails = (key, type, id) => tmdb(key, `${type}/${id}`, { append_to_response: 'keywords' });
