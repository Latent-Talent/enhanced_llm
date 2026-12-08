// Keep the legacy widget name/position for compatibility with workflow JSON.
// The version 2 reference contains no prompt collection or reasoning text.
const ID = /^[0-9a-f]{64}$/;
export const freshState = () => ({
  version:1, sets:[{name:"Unsaved",items:[],step:0,shuffleSeed:0}], active:0,index:0
});
const integer = (v, fallback=0) => Number.isSafeInteger(v) && v>=0 ? v : fallback;
const bound = (v,max) => Math.max(0,Math.min(max,integer(v)));

export function parseState(raw) {
  if (raw==="" || raw==null) return freshState();
  const x=typeof raw==="string"?JSON.parse(raw):raw;
  if (x?.version!==1 || !Array.isArray(x.sets) || !x.sets.length)
    throw new Error("Invalid embedded prompt collection.");
  const sets=x.sets.map(s=>{
    if (typeof s?.name!=="string" || !Array.isArray(s.items))
      throw new Error("Invalid prompt set.");
    const items=s.items.map(v=>{
      if (typeof v?.text!=="string" || (v.thinking!=null && typeof v.thinking!=="string"))
        throw new Error("Invalid prompt or reasoning.");
      return {text:v.text,thinking:v.thinking??""};
    });
    return {name:s.name,items,step:integer(s.step),shuffleSeed:integer(s.shuffleSeed)>>>0};
  });
  const active=bound(x.active,sets.length-1);
  return {version:1,sets,active,index:bound(x.index,sets[active].items.length-1)};
}

export function splitState(state) {
  return {
    collection:{version:1,sets:state.sets.map(({name,items})=>({
      name,items:items.map(({text,thinking})=>({text,thinking}))
    }))},
    cursor:{active:state.active,index:state.index,
      cycles:state.sets.map(s=>[s.step,s.shuffleSeed])}
  };
}
export function makeReference(id,cursor) {
  if (!ID.test(id)) throw new Error("Invalid saved collection ID.");
  return {version:2,id,...cursor};
}
export function parseReference(raw) {
  if (raw==="" || raw==null) return null;
  const x=typeof raw==="string"?JSON.parse(raw):raw;
  if (x?.version!==2) return null;
  if (typeof x.id!=="string" || !ID.test(x.id) || !Array.isArray(x.cycles))
    throw new Error("Invalid prompt collection reference.");
  return x;
}
export function restoreReference(collection,ref) {
  if (collection?.version!==1 || !Array.isArray(collection.sets) ||
      collection.sets.length!==ref.cycles.length)
    throw new Error("Invalid stored prompt collection.");
  return parseState({...collection,sets:collection.sets.map((s,i)=>({
    ...s,step:ref.cycles[i]?.[0],shuffleSeed:ref.cycles[i]?.[1]
  })),active:ref.active,index:ref.index});
}

// Latest-write-wins on the client, immutable snapshots on the server.
// Coalesce edits while a request is active. A workflow reference is published
// only after its exact collection has been durably acknowledged.
export function createSnapshotWriter({save,commit,failed,changed=()=>{}}) {
  let generation=0, revision=0, job=null, running=null, known=null, dirty=false;
  function notify(value) { dirty=value; changed(value); }
  function reset(initial=null) {
    generation++; revision++; job=null; known=initial; notify(false);
  }
  async function drain() {
    while (job) {
      const next=job; job=null;
      try {
        const id=known?.payload===next.payload?known.id:await save(next.payload);
        if (next.generation!==generation) continue;
        if (!ID.test(id)) throw new Error("Invalid prompt collection save response.");
        known={payload:next.payload,id};
        if (next.revision!==revision) continue;
        commit(makeReference(id,next.cursor));
        notify(false);
      } catch (error) {
        if (next.generation===generation && next.revision===revision) {
          failed(error);
          // Retain the dirty flag until the user retries or exports.
        }
      }
    }
  }
  function schedule() {
    if (!running) {
      running=Promise.resolve().then(drain).finally(()=>{
        running=null;
        if (job) schedule();
      });
    }
    return running;
  }
  function write(state) {
    const {collection,cursor}=splitState(state);
    const payload=JSON.stringify(collection);
    const next={generation,revision:++revision,payload,cursor};
    if (known?.payload===payload) {
      job=null;
      commit(makeReference(known.id,cursor));
      notify(false);
      return Promise.resolve();
    }
    job=next;
    notify(true);
    return schedule();
  }
  async function flush() { while (running) await running; return !dirty; }
  return {write,reset,flush,get dirty(){return dirty;}};
}
