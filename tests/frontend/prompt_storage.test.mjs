import test from "node:test";
import assert from "node:assert/strict";
import {freshState,parseState,parseReference,splitState,restoreReference,
  makeReference,createSnapshotWriter} from "../../web/prompt_storage.mjs";

const id="a".repeat(64), second="b".repeat(64);
const legacy=()=>({version:1,sets:[{name:"set",items:[
  {text:"a".repeat(150000),thinking:"b".repeat(200000)},
  {text:"next",thinking:"next thought"}],step:4,shuffleSeed:29}],active:0,index:1});

test("large legacy data migrates without truncation; reference has cursor only",()=>{
  const state=parseState(JSON.stringify(legacy()));
  assert.deepEqual(state,legacy());
  const {collection,cursor}=splitState(state);
  const ref=makeReference(id,cursor);
  assert.ok(JSON.stringify(ref).length<200);
  assert.deepEqual(restoreReference(collection,parseReference(JSON.stringify(ref))),state);
  assert.equal(parseReference(JSON.stringify(state)),null);
  assert.throws(()=>parseState('{"version":2}'));
  assert.throws(()=>parseReference('{"version":2,"id":"bad"}'));
});

test("migration never publishes an uncommitted reference",async()=>{
  let release;const commits=[];
  const writer=createSnapshotWriter({
    save:()=>new Promise(resolve=>release=resolve),
    commit:r=>commits.push(r),failed:e=>assert.fail(e)
  });
  writer.write(legacy());
  await Promise.resolve();
  assert.equal(commits.length,0);
  assert.equal(writer.dirty,true);
  release(id);
  assert.equal(await writer.flush(),true);
  assert.equal(commits[0].id,id);
});

test("cycling reuses content; edits create independent snapshots",async()=>{
  let saves=0;const commits=[];
  const writer=createSnapshotWriter({
    save:async()=>++saves===1?id:second,
    commit:r=>commits.push(r),failed:e=>assert.fail(e)
  });
  const s=legacy();
  await writer.write(s);s.index=0;s.sets[0].step++;
  await writer.write(s);
  assert.equal(saves,1);
  assert.equal(commits.at(-1).index,0);
  s.sets[0].items[0].text="edited";await writer.write(s);
  assert.equal(saves,2);assert.equal(commits.at(-1).id,second);
});

test("latest edit wins; reset discards old asynchronous completion",async()=>{
  let release;const commits=[];
  const writer=createSnapshotWriter({
    save:()=>new Promise(resolve=>release=resolve),
    commit:r=>commits.push(r),failed:e=>assert.fail(e)
  });
  writer.write(legacy());await Promise.resolve();
  writer.reset();
  release(id);
  await writer.flush();
  assert.deepEqual(commits,[]);
});

test("failed writes are dirty, publish no reference, and can be retried",async()=>{
  let fail=true;const commits=[],errors=[];
  const writer=createSnapshotWriter({
    save:async()=>{if(fail)throw Error("offline");return id;},
    commit:r=>commits.push(r),failed:e=>errors.push(e.message)
  });
  await writer.write(freshState());
  assert.equal(await writer.flush(),false);
  assert.deepEqual(commits,[]);assert.deepEqual(errors,["offline"]);
  fail=false;await writer.write(freshState());
  assert.equal(await writer.flush(),true);assert.equal(commits[0].id,id);
});
