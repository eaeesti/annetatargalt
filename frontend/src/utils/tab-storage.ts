// What the site keeps in the browser tab's storage, not the browser's:
// closing the tab forgets it. The tab's storage can be switched off or full;
// then nothing is kept, and the site works as it would without it.

export function readFromTab(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function keepInTab(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // kept nothing
  }
}

export function forgetInTab(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // there was nothing to forget
  }
}
