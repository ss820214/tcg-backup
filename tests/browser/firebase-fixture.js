const user = {
  getIdToken: async () => 'fixture',
  uid: window.testUid || 'test-a',
  isAnonymous: true,
  providerData: [],
};
export const initializeApp = () => ({}),
  getApps = () => [],
  getAuth = () => ({ currentUser: user }),
  onAuthStateChanged = (_, fn) => {
    queueMicrotask(() => fn(user));
    return () => {};
  },
  signInAnonymously = async () => ({ user }),
  getFirestore = () => ({ app: { options: { projectId: 'demo-deck-test' } } }),
  serverTimestamp = () => ({ seconds: Date.now() / 1000 }),
  Timestamp = { fromMillis: (n) => ({ seconds: n / 1000 }), now: serverTimestamp },
  increment = (n) => n;
export const where = () => {},
  orderBy = () => {},
  limit = () => {},
  startAfter = () => {},
  query = (r) => r,
  deleteField = () => null,
  arrayUnion = (v) => [v],
  documentId = () => '',
  getCountFromServer = async () => ({ data: () => ({ count: 0 }) });
const data = (window.testDb ??= new Map()),
  watch = (window.watch ??= new Map());
export const doc = (r, ...p) =>
    [r?.path, ...(p.length ? p : [crypto.randomUUID()])].filter(Boolean).join('/'),
  collection = (r, ...p) => ({ path: doc(r, ...p) });
const snapshot = (path) => ({
  id: path.split('/').pop(),
  ref: path,
  metadata: { fromCache: false },
  exists: () => data.has(path),
  data: () => structuredClone(data.get(path)),
});
export const getDoc = async (p) => snapshot(p),
  getDocFromServer = getDoc,
  getDocs = async (c) => {
    const docs = [...data.keys()]
      .filter((p) => p.startsWith(c.path + '/') && !p.slice(c.path.length + 1).includes('/'))
      .map(snapshot);
    return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) };
  };
export const getDocsFromServer = getDocs;
export const onSnapshot = (r, ...a) => {
  const fn = a.find((v) => typeof v === 'function');
  const call = () => Promise.resolve(typeof r === 'string' ? getDoc(r) : getDocs(r)).then(fn);
  watch.set(r, call);
  setTimeout(call, 1);
  return () => watch.delete(r);
};
function notify(r) {
  for (const [ref, fn] of watch)
    if (ref === r || ref.path === r.slice(0, r.lastIndexOf('/'))) setTimeout(fn, 0);
}
export const setDoc = async (r, v, o) => {
    data.set(r, structuredClone(o?.merge ? { ...data.get(r), ...v } : v));
    notify(r);
  },
  updateDoc = (r, v) => setDoc(r, v, { merge: true }),
  deleteDoc = async (r) => {
    data.delete(r);
    notify(r);
  },
  addDoc = async (c, v) => setDoc(doc(c, crypto.randomUUID()), v);
export const writeBatch = () => {
  const ops = [];
  return {
    set: (...a) => ops.push(() => setDoc(...a)),
    update: (...a) => ops.push(() => updateDoc(...a)),
    delete: (r) => ops.push(() => deleteDoc(r)),
    commit: () => Promise.all(ops.map((f) => f())),
  };
};
export async function runTransaction(db, fn) {
  const b = writeBatch(),
    v = await fn({ ...b, get: getDoc });
  await b.commit();
  return v;
}
