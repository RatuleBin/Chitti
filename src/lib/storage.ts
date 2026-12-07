/**
 * Browser storage throws instead of returning null in private windows, in embedded webviews and when
 * a phone is out of space. A page must never fail because it could not remember which view you like
 * your tasks in, so every read and write goes through here.
 */
export function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage unavailable — the choice simply does not survive a reload
  }
}

export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // storage unavailable — the banner simply shows again next time
  }
}
