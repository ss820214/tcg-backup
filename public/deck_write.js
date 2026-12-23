import {
  collection,
  doc,
  getDocsFromServer,
  query,
  where,
  setDoc,
} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { ensureSignedIn } from './auth.js?v=20260627_perm1';
import { deckRecord, publicationSlot, titleKey } from './deck_publication.js';

// Firestore Web v9 setDoc has no create-only precondition. Use documents:commit
// with the current user's ID token so name, slot and deck change atomically.
// Private reservations contain no deck map, so they are never playable decks.
const enc = (s) =>
  Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');
function keys(uid, slot, title) {
  if (!slot) return [];
  const name = 'pubName-' + enc(titleKey(title));
  if (name.length > 1499) throw new Error('公開名が長すぎます。短い名前にしてください。');
  return [name, 'pubSlot-' + enc(uid) + '-' + slot];
}
function value(v) {
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (Number.isSafeInteger(v)) return { integerValue: String(v) };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  if (v && Object.getPrototypeOf(v) === Object.prototype)
    return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } };
  throw new Error('デッキの保存内容を確認してください。');
}
const changed =
  'ほかの操作で公開状況が変わりました。一覧を再読み込みして、名前と公開枠を確認してください。';
export async function writeDeck(db, id, patch) {
  const user = await ensureSignedIn(),
    uid = user?.uid;
  if (!uid || (patch?.ownerUid && patch.ownerUid !== uid))
    throw new Error('ログイン情報を確認してください。');
  const decks = collection(db, 'decks');
  const creating = !id;
  if (creating) {
    if (patch?.ownerUid !== uid || !deckRecord(patch)) throw new Error('デッキを確認してください。');
    const ref = doc(decks);
    if (patch.visibility !== 'public') {
      await setDoc(ref, patch);
      return ref;
    }
    id = ref.id;
  }
  if (!id || /[/?#]/.test(id) || /^pub(Name|Slot)-/.test(id) || id === '.' || id === '..')
    throw new Error('デッキIDを確認してください。');
  const root = 'projects/' + db.app.options.projectId + '/databases/(default)/documents';
  const target = (key) => root + '/decks/' + key;
  const headers = {
    Authorization: 'Bearer ' + (await user.getIdToken()),
    'Content-Type': 'application/json',
  };
  async function request(path, body) {
    const r = await fetch('https://firestore.googleapis.com/v1/' + path, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    if (!r.ok) {
      if ([404, 409, 400, 412].includes(r.status)) throw new Error(changed);
      throw new Error('保存を完了できません。ログイン状態と通信を確認してください。');
    }
    return r.json();
  }
  const read = (key) => request(target(encodeURIComponent(key)));
  const old = creating ? null : await read(id);
  const fields = old?.fields;
  if (
    old &&
    (!old.updateTime ||
      fields?.ownerUid?.stringValue !== uid ||
      !fields.deck?.mapValue ||
      !['', 'deck'].includes(fields.type?.stringValue || '') ||
      (fields.docType?.stringValue || 'deck') !== 'deck')
  )
    throw new Error('自分のデッキだけを変更できます。');
  const previous = Number(fields?.publicationSlot?.integerValue || 0);
  const before = keys(uid, previous, fields?.title?.stringValue);
  const writes = [];
  let slot = 0;
  if (patch?.visibility === 'public') {
    const snap = await getDocsFromServer(query(decks, where('visibility', '==', 'public')));
    const rows = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    slot = publicationSlot(rows, uid, id, patch.title, previous);
  }
  const after = keys(uid, slot, patch?.title);
  for (const key of before.filter((k) => !after.includes(k))) {
    const claim = await read(key);
    if (
      claim.fields?.publicationClaim?.stringValue !== id ||
      claim.fields?.ownerUid?.stringValue !== uid ||
      !claim.updateTime
    )
      throw new Error(changed);
    writes.push({ delete: target(key), currentDocument: { updateTime: claim.updateTime } });
  }
  for (const key of after.filter((k) => !before.includes(k))) {
    const data = { ownerUid: uid, docType: 'deck', visibility: 'private', publicationClaim: id };
    writes.push({
      update: { name: target(key), fields: value(data).mapValue.fields },
      currentDocument: { exists: false },
    });
  }
  const currentDocument = creating ? { exists: false } : { updateTime: old.updateTime };
  if (patch) {
    const data = { ...patch, publicationSlot: slot };
    delete data.createdAt;
    delete data.updatedAt;
    const updateTransforms = (creating ? ['createdAt', 'updatedAt'] : ['updatedAt']).map((fieldPath) => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME',
    }));
    writes.push({
      update: { name: target(id), fields: value(data).mapValue.fields },
      updateMask: { fieldPaths: Object.keys(data) },
      updateTransforms,
      currentDocument,
    });
  } else writes.push({ delete: target(id), currentDocument });
  await request(root + ':commit', { writes });
  return { id };
}

export async function ownDeckCount(db, uid) {
  try {
    const snap = await getDocsFromServer(query(collection(db, 'decks'), where('ownerUid', '==', uid)));
    return snap.docs.filter((d) => deckRecord(d.data())).length;
  } catch (error) {
    throw new Error('保存デッキ数を確認できません。通信状態を確認してください。', { cause: error });
  }
}
