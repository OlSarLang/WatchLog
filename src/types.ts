export type ShowStatus = 'watching' | 'plan' | 'finished' | 'dropped';
export type MovieStatus = 'watchlist' | 'watched';

export interface Ep {
  season: number;
  episode: number;
}

export interface EpisodeRef extends Ep {
  name?: string;
  airDate?: string | null;
}

export interface SeasonSummary {
  season: number;
  episodeCount: number;
  name?: string;
  airDate?: string | null;
}

export interface TrackedShow {
  id: number; // TMDB id
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
  year?: string;
  status: ShowStatus;
  addedAt: number;
  seasons: SeasonSummary[];
  lastAired: EpisodeRef | null;
  nextToAir: EpisodeRef | null;
  tmdbStatus?: string; // "Returning Series", "Ended", "Canceled", ...
  runtime?: number; // typical episode length in minutes
  genres?: string[];
  fetchedAt: number;
}

export interface TrackedMovie {
  id: number; // TMDB id
  title: string;
  posterPath: string | null;
  year?: string;
  releaseDate?: string;
  runtime?: number;
  genres?: string[];
  status: MovieStatus;
  addedAt: number;
  watchedAt?: number;
  /** Release dates in your country (cinema / digital), fetched with the movie. */
  releases?: MovieReleases;
}

export interface MovieReleases {
  region: string; // your country when these were fetched (refetched if you change it)
  country?: string; // where the dates are from: your country, or the US when yours has none
  cinema?: string; // YYYY-MM-DD
  digital?: string; // streaming / rent / buy
  fetchedAt: number;
}

/** showId -> "season:episode" -> timestamp watched */
export type WatchedMap = Record<number, Record<string, number>>;

export type ReactionId = 'love' | 'happy' | 'wow' | 'sad' | 'bored' | 'awful';

export interface Rating {
  stars?: number; // 1-5
  reaction?: ReactionId;
  at: number;
}

/**
 * Ratings keyed by "show:<id>", "season:<showId>:<n>", "episode:<showId>:<season>:<episode>" or "movie:<id>".
 * Kept apart from show/movie data so refreshes never wipe them.
 */
export type RatingMap = Record<string, Rating>;

/** A user-made list ("Halloween", "Watch with partner"). Items are "show:<id>" / "movie:<id>". */
export interface CustomList {
  id: string;
  name: string;
  items: string[];
  createdAt: number;
  updatedAt: number;
}

/** Your private note on a show or movie. Keyed like ratings: "show:<id>" / "movie:<id>". */
export interface Note {
  text: string;
  at: number;
}

/**
 * Where you stopped in an episode or movie you didn't finish.
 * Keyed "ep:<showId>:<season>:<episode>" or "movie:<id>". Cleared when it's marked watched.
 */
export interface PausePoint {
  seconds: number;
  at: number;
}

export interface AppData {
  shows: Record<number, TrackedShow>;
  movies: Record<number, TrackedMovie>;
  watched: WatchedMap;
  ratings: RatingMap;
  lists: Record<string, CustomList>;
  notes: Record<string, Note>;
  paused: Record<string, PausePoint>;
}
