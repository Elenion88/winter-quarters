/** Live Quick Play planning window from the game design (35 seconds). */
export const QUICK_PLAY_MS = 35_000;

/**
 * Extra time after the clock hits zero. Orders that arrive in this window
 * still count, so a slow mobile connection does not drop a last-second lock.
 */
export const GRACE_MS = 2_000;

/**
 * How long an Async Friends table holds a seat for a commander whose connection dropped
 * before the defensive AI steps in. Phones drop the socket whenever the screen locks or
 * the browser goes to the background; nobody should lose a turn to that.
 */
export const FRIENDS_RECONNECT_MS = 120_000;

/** Async Friends invite codes are four unambiguous characters. */
export const ROOM_CODE_LENGTH = 4;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";


/** Minimum gap between one seat's emotes. */
export const EMOTE_COOLDOWN_MS = 1_200;
