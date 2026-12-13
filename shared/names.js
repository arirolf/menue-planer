// The key that item photos are remembered under: "  Deo  Roll-on " -> "deo roll-on".
// Used by the server (storing) and the web app (finding the photos of a list item).
export function normalizeItemName(name) {
  return String(name ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
}
