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
 const ids=['normal_arm','rare_arm','itou1','nabe_tate','kenkyuui','mamoru_kun','wind1','sennpuuki'];
 const cards=await db.getAll(...ids.map(id=>db.collection("cards").doc(id)));
 console.log('STARTER_UNITS',JSON.stringify(cards.map((d,i)=>[ids[i], d.exists && !d.get('hidden') && (!d.get('id') || d.get('id')===d.id)])));
}
main().then(()=>process.exit(0)).catch(e=>{console.error('maintenance failure',Number(e.code)||'setup');process.exit(1)});
