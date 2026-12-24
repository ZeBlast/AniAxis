# Orrery

One list for anime, manga, TV shows and movies, with AniList-style statuses, scores and custom lists.

1. **Import AniList**: enter your username. Scores (in your own format), statuses, progress, dates, notes, custom lists and favourites come across. A private list needs an access token; the import window explains how to get one.
2. **Settings**: for movie and TV search, paste a free [TMDB](https://www.themoviedb.org/settings/api) API key.
3. **Add title**: search movies, TV (whole series or single seasons), anime or manga.

After the first import Orrery syncs with AniList by itself when opened (turn this off in Settings). On a computer, press `/` to filter your list and `N` to add a title. The app opens offline once it has been visited.

On a phone, add it to your home screen to open it like an app. On iPhone and iPad that app keeps its own library, so add it before importing.

Your library is saved in this browser only. Use **Settings → Back up to a file** to keep a copy or move to another device. Importing again takes AniList's changes, but keeps anything you edited or removed here more recently. Nothing is ever written back to AniList.

Movie and TV details are refreshed from TMDB every five months, because TMDB allows them to be cached for six at most. Backups hold only TMDB numbers and what you entered.

It is a static page with no build step. To run it locally, serve the repository root (`python3 -m http.server`) and open `/shelf/`. Tests: `npm test` in this folder.

This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB. The logo in `tmdb.svg` belongs to TMDB. Orrery is not affiliated with AniList. Use of TMDB is limited to non-commercial purposes under its [API terms](https://www.themoviedb.org/api-terms-of-use).
