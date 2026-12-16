// Release comparison for the update check: "1.10.0" is newer than "1.9.2".
// A leading v and a pre-release suffix are ignored; anything unreadable never counts as an update.
export function newer(latest, current) {
  const parts = (v) => String(v ?? '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const a = parts(latest), b = parts(current);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
