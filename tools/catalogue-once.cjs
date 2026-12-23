// One-time public catalogue reset. Only output aggregate counters and a
// conditional-write fingerprint. No player data is written to workflow logs.
const admin = require("firebase-admin");
const {createHash} = require("node:crypto");
const {publicRecord, titleKey} = awaitPolicy();
function awaitPolicy() {return require("./deck_publication.js")}
const projectId="tcg-0bato";
const service=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
if (service.project_id !== projectId) throw Error("project mismatch");
admin.initializeApp({credential:admin.credential.cert(service),projectId});
const db=admin.firestore();
async function read() {
 const refs=db.collection("decks");
 const snap=await refs.where('visibility','==','public').get();
 const rows=snap.docs.filter(row=>publicRecord(row.data()));
 const list=rows.map(row=>[row.id,row.updateTime.seconds,row.updateTime.nanoseconds]).sort();
 const digest=createHash('sha256').update(JSON.stringify(list)).digest('hex');
 const names=new Set(rows.map(r=>titleKey(r.get('title'))));
 const info={publicDecks:rows.length,distinctNames:names.size,otherRecordsSkipped:snap.size-rows.length,
   withSlot:rows.filter(r=>!!r.get("publicationSlot")).length,digest};
 console.log("CATALOGUE", JSON.stringify(info));
 return {rows,digest};
}
async function main(){
 const {rows,digest}=await read();
 const expected='01ae2be128d6fd7dfe43ed3c25a139f62b4fd654917ba8eb396493f6052cce77';
 if(rows.length!==12 || digest!==expected || rows.some(r=>r.get('publicationSlot'))) throw Error('catalogue changed');
 const batch=db.batch();
 for (const r of rows) batch.update(r.ref,{visibility:'private'}, {lastUpdateTime:r.updateTime});
 await batch.commit();
 const after=await db.getAll(...rows.map(r=>r.ref));
 const privateCount=after.filter(r=>r.get('visibility')==='private' &&
   r.get('ownerUid')===rows.find(x=>x.id===r.id).get('ownerUid') && !!r.get('deck')).length;
 console.log('WITHDRAWN', privateCount);
 await read();
 if(privateCount!==rows.length) throw Error('verification failed');
}
main().then(()=>process.exit(0)).catch(e=>{console.error('maintenance failure',Number(e.code)||'setup');process.exit(1)});
