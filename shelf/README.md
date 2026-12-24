# Shelf

One list for anime, manga, TV shows and movies, with AniList-style statuses, scores and custom lists.

1. **Import AniList**: enter your username. Scores (in your own format), statuses, progress, dates, notes, custom lists and favourites come across. A private list needs an access token; the import window explains how to get one.
2. **Settings**: for movie and TV search, paste a free [TMDB](https://www.themoviedb.org/settings/api) API key.
3. **Add title**: search movies, TV (whole series or single seasons), anime or manga.

Your library is saved in this browser only. Use **Settings → Back up to a file** to keep a copy or move to another device. Importing again takes AniList's changes, but keeps anything you edited or removed here more recently. Nothing is ever written back to AniList.

It is a static page with no build step. To run it locally, serve the repository root (`python3 -m http.server`) and open `/shelf/`. Tests: `npm test` in this folder.

This product uses the TMDB API but is not endorsed or certified by TMDB. It is not affiliated with AniList.
