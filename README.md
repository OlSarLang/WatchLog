# Watchlog

A simple, login-free tracker for TV shows and movies, inspired by TV Time. Phone-first and installable as an app (PWA).
All data stays on your device (IndexedDB). Show and movie data comes from [TMDB](https://www.themoviedb.org).

## Features

- **Up Next**: the next unwatched episode of every show you're watching, with one-tap check-off and undo
- **Upcoming**: air dates of new episodes, plus release dates of movies on your watchlist
- **Shows**: per-episode and per-season tracking, with statuses (Watching / Plan to watch / Finished / Dropped)
- **Movies**: watchlist and watched list
- **Profile**: stats (TV time, episodes, movies), JSON backup export and import (merges), TMDB key settings
- **Import from TV Time**: reads the TV Time data export (zip, CSV or JSON) and matches titles on TMDB
- **Import from Trakt**: reads the Trakt data export (zip or JSON). Titles carry TMDB ids, so they match exactly

## Running

```sh
npm install
npm run dev        # http://localhost:5173 (also reachable from your phone on the same Wi-Fi)
npm run build      # production build in dist/
```

The first launch asks for a free TMDB API key (themoviedb.org → Settings → API).

## Using it on your phone

To install it as an app ("Add to Home Screen"), it has to be served over HTTPS. The easiest option is to deploy `dist/`
to a free static host, such as GitHub Pages, Netlify or Cloudflare Pages. The app uses relative paths and hash routing,
so it works from any sub-folder.

Each device keeps its own data. To move data between your phone and computer, use **Profile → Export backup**, then
**Import backup** on the other device.

On iPhone, install it to the Home Screen. Safari may clear data for websites that haven't been opened in a while,
but not for installed apps.
