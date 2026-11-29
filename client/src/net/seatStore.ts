const SEAT_KEY = "wq-seat";

export function loadSeatToken(): string | null {
  try {
    const raw = localStorage.getItem(SEAT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: unknown };
    return typeof parsed.token === "string" && parsed.token.length > 0 ? parsed.token : null;
  } catch {
    return null;
  }
}

export function saveSeatToken(token: string): void {
  localStorage.setItem(SEAT_KEY, JSON.stringify({ token }));
}

export function clearSeatToken(): void {
  localStorage.removeItem(SEAT_KEY);
}
