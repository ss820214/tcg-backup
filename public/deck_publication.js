// Shared by the editor, the list and CPU matchmaking. Never change saved
// visibility just because a legacy record loses a place in the catalogue.
export const PUBLIC_LIMIT = 3;
export const PUBLIC_HINT = '公開は1人3件まで。ほかの人と同じ名前は使えません。';
export function titleKey(title) {
  return String(title ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '');
}
export function deckRecord(d) {
  return (
    !!d &&
    (!d.type || d.type === 'deck') &&
    (!d.docType || d.docType === 'deck') &&
    !d.publicationClaim &&
    !!d.deck &&
    typeof d.deck === 'object' &&
    !Array.isArray(d.deck) &&
    Object.keys(d.deck).length > 0
  );
}
export function publicRecord(d) {
  return deckRecord(d) && d.visibility === 'public';
}
function age({ data }) {
  const ts = data.createdAt;
  return ts?.toMillis?.() ?? (typeof ts === 'number' ? ts : (ts?.seconds ?? 0) * 1000);
}
export function catalogue(rows) {
  const owners = new Map(),
    names = new Set();
  return rows
    .filter((r) => publicRecord(r.data))
    .sort((a, b) => age(a) - age(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .filter(({ data }) => {
      const key = titleKey(data.title),
        uid = data.ownerUid || data.ownerKey;
      const count = owners.get(uid) || 0;
      if (!key || names.has(key) || (uid && count >= PUBLIC_LIMIT)) return false;
      names.add(key);
      if (uid) owners.set(uid, count + 1);
      return true;
    });
}

export function publicationSlot(rows, uid, id, title, previous) {
  const key = titleKey(title);
  if (!key) throw new Error('公開デッキには名前を付けてください。');
  const others = rows.filter((r) => r.id !== id && publicRecord(r.data));
  if (others.some((r) => titleKey(r.data.title) === key))
    throw new Error(
      '同じ名前の公開デッキがあります。全角・半角、英字の大小、空白の違いは同じ名前とみなします。',
    );
  const mine = others.filter((r) => r.data.ownerUid === uid);
  if (mine.length >= PUBLIC_LIMIT)
    throw new Error(
      '公開できるデッキは3件までです。「自分のデッキ」で公開中のデッキを非公開か限定公開にしてください。',
    );
  // Legacy records count towards the cap but don't have a slot yet. All
  // contenders for the last place must attempt the same conditional create.
  const used = new Set(mine.map((r) => r.data.publicationSlot));
  if (previous && !used.has(previous)) return previous;
  for (let n = 1; n <= PUBLIC_LIMIT; n++) if (!used.has(n)) return n;
  throw new Error('公開枠を確認できません。再読み込みしてください。');
}
