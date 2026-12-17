// Everything this browser needs to bring a person back: private links, the judge's
// signing key and sealed scores. It never leaves the device except in a backup file
// that the person saves themselves.

const KEY = 'sealscore-places';
let memory = [];

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? memory; } catch { return memory; }
}
function write(list) {
  memory = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode: this page only */ }
}

/** role: organiser, judge or participant. token: the secret of the private link. */
export const places = {
  all: () => read().sort((a, b) => b.at - a.at),
  get: (token) => read().find((p) => p.token === token),
  save(place) {
    const list = read().filter((p) => p.token !== place.token);
    write([...list, { at: Date.now(), ...this.get(place.token), ...place }]);
  },
  forget(token) { write(read().filter((p) => p.token !== token)); },
  /** Adds the places from a backup, keeping what this browser has. */
  restore(list) {
    if (!Array.isArray(list) || list.some((p) => !/^[0-9a-f]{64}$/.test(p?.token ?? '') || !p.role)) throw new Error('bad-backup');
    for (const place of list) if (!this.get(place.token)) this.save(place);
    return list.length;
  },
};

export const linkTo = (place) => `#/${{ organiser: 'manage', judge: 'judge', participant: 'work' }[place.role]}/${place.token}`;
export const fullLink = (hash) => `${location.origin}/${hash}`;
