# <img src="favicon.svg" width="32" alt=""> AniAxis

Plot the anime you have watched on two axes: forgettable to memorable, and dislike to like.

**Open it: https://zeblast.github.io/AniAxis/**

1. Enter your AniList username and press **Sync**. Your list needs to be public, unless you sign in (below).
2. Click a show to place it, or drag it onto the chart. A clicked show starts at the height of your score.
3. Click a show for its details, or to place it precisely.
4. Scroll, pinch or use the buttons to zoom, and drag empty space to move around.

The button at the chart's top right, or `F`, shows the chart full screen. Press it again or `Esc` to leave.

Selecting a show draws its constellation: lines to the shows on your chart most like it, by genre and studio.

**Sign in with AniList** (optional, in the menu) reads your whole list, private entries included, with no username to type. AniAxis only reads; it never changes your AniList. Set it up once:

1. On anilist.co, open Settings → Developer → Create new client.
2. Give it any name and set its redirect URL to the address you open AniAxis at, exactly (for the hosted copy, `https://zeblast.github.io/AniAxis/`). The sign-in window in AniAxis shows the address to use.
3. In AniAxis, open **Menu → Sign in with AniList**, paste the client's ID number and press **Sign in**, then approve it on AniList.

The sign-in lasts a year and stays in this browser only; it is never put in a backup file. **Menu → Sign out of AniList** forgets it here. To remove AniAxis's access from your account too, open AniList Settings → Apps. While signed in you can still sync anyone's public list by typing their username.

Syncing again only adds new shows. Your chart is saved in your browser and stays there until you erase it from the menu or clear the browser's site data. Use **Menu → Back up to a file** to keep a copy or move to another device.

AniAxis is one static page, `index.html`, with no build step. It reads from the AniList API (public lists, or your own when signed in) and never changes your account. It is not affiliated with AniList.

[Orrery](https://github.com/ZeBlast/Orrery), a tracker for anime, manga, TV shows and movies that imports your AniList, now has its own repository. The old `shelf/` address only points there.

The Manrope and Cormorant fonts in `fonts/` are used under the SIL Open Font License.
