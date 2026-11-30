import test from "node:test";
import assert from "node:assert/strict";
import {
  parseSeed, nextSeed, MAX_SEED, isSeedLinked,
  createLLMSeedController, SEED_MODE_PROPERTY,LAST_SEED_PROPERTY,
} from "../../web/llm_seed.mjs";

const native=(initial=17,mode="fixed",linked=false)=>{
  const events=[];
  const control={name:"control_after_generate",value:mode,hidden:false,
    beforeQueued(){},afterQueued(){}};
  const seed={name:"sampling_mode.seed",value:initial,callback(v){events.push(v)},
    linkedWidgets:[control]};
  const node={
    widgets:[{name:"sampling_mode",value:"on"},seed,control],
    inputs:linked?[{name:"sampling_mode.seed",link:1}]:[],
    properties:{},dirty:false,
    setDirtyCanvas(){this.dirty=true;},
  };
  return {node,control,seed,events};
};

test("seed integer parsing is exact and rejects unsafe JS numeric values",()=>{
  assert.equal(parseSeed("0"),0);
  assert.equal(parseSeed(MAX_SEED.toString()),MAX_SEED);
  assert.equal(parseSeed("001"),1);
  for(const bad of ["-1","2.5","1e5","abc","",2**53,2n**53n,Infinity])
    assert.equal(parseSeed(bad),null,String(bad));
});

test("increment and decrement wrap at safe integer boundaries",()=>{
  assert.equal(nextSeed(MAX_SEED,"increment"),0);
  assert.equal(nextSeed(0,"decrement"),MAX_SEED);
  assert.equal(nextSeed(19,"fixed"),19);
  assert.equal(nextSeed(19,"increment"),20);
  assert.equal(nextSeed(19,"decrement"),18);
});

test("old workflows adopt native seed mode and pin native control to fixed",()=>{
  const {node,control}=native(5,"randomize");
  const controller=createLLMSeedController(node,()=>123);
  assert.equal(controller.initialize().mode,"randomize");
  assert.equal(node.properties[SEED_MODE_PROPERTY],"randomize");
  assert.equal(control.value,"fixed");
  assert.equal(control.hidden,true);
  assert.equal(controller.beforeEnhancement(),123);
  assert.equal(node.widgets[1].value,123);
  assert.equal(node.properties[LAST_SEED_PROPERTY],123);
});

test("fixed seed is repeatable and preserved across enhancement submissions",()=>{
  const {node,seed}=native(17,"fixed");
  const ctl=createLLMSeedController(node,()=>83);
  ctl.initialize();
  assert.equal(ctl.beforeEnhancement(),17);
  assert.equal(ctl.afterEnhancement(),false);
  assert.equal(ctl.beforeEnhancement(),17);
  assert.equal(seed.value,17);
});

test("increment advances after each batch submission, not before",()=>{
  const {node,seed}=native(41,"fixed");
  const ctl=createLLMSeedController(node,()=>222);
  ctl.initialize();
  ctl.setMode("increment");
  const used=[];
  for(let i=0;i<3;i++){
    used.push(ctl.beforeEnhancement());
    ctl.afterEnhancement();
  }
  assert.deepEqual(used,[41,42,43]);
  assert.equal(seed.value,44);
  assert.equal(node.properties[LAST_SEED_PROPERTY],43);
});

test("decrement wraps at zero and preserves last used for reproduction",()=>{
  const {node,seed}=native(0);
  const ctl=createLLMSeedController(node);
  ctl.initialize();
  ctl.setMode("decrement");
  assert.equal(ctl.beforeEnhancement(),0);
  ctl.afterEnhancement();
  assert.equal(seed.value,MAX_SEED);
  assert.equal(ctl.state().lastUsed,0);
});

test("randomize rolls before each queue and saves the concrete seed",()=>{
  const {node,seed}=native(17);
  let count=100;
  const ctl=createLLMSeedController(node,()=>++count);
  ctl.initialize();
  ctl.setMode("randomize");
  assert.deepEqual([ctl.beforeEnhancement(),ctl.beforeEnhancement()],[101,102]);
  assert.equal(seed.value,102);
  assert.equal(ctl.afterEnhancement(),false);
});

test("external seed or external entire sampling mode is never overwritten",()=>{
  const {node,seed,control}=native(19,"increment",true);
  const ctl=createLLMSeedController(node,()=>77);
  ctl.initialize();
  assert.equal(isSeedLinked(node),true);
  assert.equal(ctl.setSeed(8),false);
  assert.equal(ctl.setMode("randomize"),false);
  assert.equal(ctl.beforeEnhancement(),null);
  assert.equal(ctl.afterEnhancement(),false);
  assert.equal(seed.value,19);
  assert.equal(control.value,"fixed");
  node.inputs=[{name:"sampling_mode",link:5}];
  assert.equal(ctl.beforeEnhancement(),null);
  assert.equal(seed.value,19);
});

test("sampling off or missing native seed does not mutate the model",()=>{
  const {node,seed}=native(17);
  const ctl=createLLMSeedController(node);
  node.widgets[0].value="off";
  assert.equal(ctl.initialize().available,false);
  assert.equal(ctl.beforeEnhancement(),null);
  assert.equal(ctl.setSeed(5),false);
  node.widgets.splice(1,1);
  node.widgets[0].value="on";
  assert.equal(ctl.initialize().available,false);
  assert.equal(ctl.beforeEnhancement(),null);
  assert.equal(seed.value,17);
});

test("manual seed edit is validated and invalid seed does not leak into batch",()=>{
  const {node,seed}=native(17);
  const ctl=createLLMSeedController(node);
  ctl.initialize();
  assert.throws(()=>ctl.setSeed("-1"),/whole number/);
  assert.throws(()=>ctl.setSeed("9e99"),/whole number/);
  assert.equal(seed.value,17);
  assert.equal(ctl.setSeed("234"),true);
  assert.equal(seed.value,234);
  assert.equal(ctl.beforeEnhancement(),234);
  assert.equal(ctl.state().lastUsed,234);
});
