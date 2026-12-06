/** Live Quick Play planning window from the game design (35 seconds). */
export const QUICK_PLAY_MS = 35_000;

/**
 * Extra time after the clock hits zero. Orders that arrive in this window
 * still count, so a slow mobile connection does not drop a last-second lock.
 */
export const GRACE_MS = 2_000;

/** Visible 3-2-1 countdown after a multiplayer table fills, before planning opens. */
export const MATCH_START_COUNTDOWN_MS = 3_000;

/** Async Friends invite codes are four unambiguous characters. */
export const ROOM_CODE_LENGTH = 4;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Wilderness Fog bands. Exact counts stay on your tiles and anything you border.
 * 1–3 Low, 4–7 Med, 8+ High. A starting stack of 6 reads as Med.
 */
export const FOG_LOW_MAX = 3;
export const FOG_MED_MAX = 7;
