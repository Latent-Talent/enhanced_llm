import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Extract and actually execute the production methods with a minimal fake DOM.
// These checks catch early-abort initialization failures that static regex tests missed.
const ui=readFileSync(new URL("../../web/main.js",import.meta.url),"utf8");

function between(startText,endText){
  const start=ui.indexOf(startText);
  const end=ui.indexOf(endText,start+startText.length);
  assert.ok(start>=0&&end>start, "production method must exist");
  return ui.slice(start,end);
}

test("the prompt connection handler works with a stale resize controller",()=>{
  const code=between("  function refreshPromptSource(){","  function restoreTextareaHeights() {");
  const fields={
    "prompt-source":{hidden:false},
    prompt:{hidden:false},
  };
  const node={dirty:false,setDirtyCanvas(){this.dirty=true;}};
  const handler=runInNewContext(
    "(()=>{"+code+"return refreshPromptSource;})()",
    {node,resize:{},at:key=>fields[key],usesPromptInput:()=>true},
  );
  assert.doesNotThrow(handler);
  assert.equal(fields["prompt-source"].hidden,true);
  assert.equal(fields.prompt.hidden,true);
  assert.equal(node.dirty,true);
});

test("a stale resize controller must not break the delayed size callback",()=>{
  assert.match(ui,/resize\.syncPromptConnection\?\.\(usesPromptInput\(node\)\)/);
  assert.match(ui,/\.\/resize\.mjs\?rev=20261130-preset-bootstrap/);
});

test("preset selectors initialize before unrelated workflow restoration errors",()=>{
  const source=between("    hydrate(){","    executed(result){");
  const called=[];
  const fields={
    prompt:{value:""},
    cycle:{value:""},
    "run-each":{checked:false},
  };
  const ctx={
    renderSamplingPresets:()=>called.push("sampling"),
    renderPresets:()=>called.push("enhancement"),
    parseState:()=>({sets:[]}),
    get:()=>"",
    node:{},
    at:key=>fields[key],
    refreshPromptSource:()=>{throw new Error("stale resize controller");},
  };
  const hydrate=runInNewContext("({"+source+"}).hydrate",ctx);
  assert.throws(()=>hydrate(),/stale resize controller/);
  assert.deepEqual(called,["sampling","enhancement"]);
});

test("both preset selectors render real options and do not depend on each other",()=>{
  const source=between("  function renderPresets(){","  at(\"sampling-preset\").onpointerdown=");
  assert.match(source,/at\("presets"\)\.appendChild\(group\)/);
  assert.match(source,/select\.add\(mkOption\("Custom \/ Current Values","custom"\)\)/);
  assert.match(source,/for\(const preset of SAMPLING_PRESETS\)/);
  assert.match(source,/select\.add\(option\)/);
});


test("actual enhancement and sampling renderers populate their select elements",()=>{
  const presetMethod=between("  function renderPresets(){","  function syncSamplingPreset(){");
  const samplingMethod=between("  function renderSamplingPresets(){",'  at("sampling-preset").onpointerdown=');
  const createSelect=()=>({
    groups:[],items:[],value:"",
    replaceChildren(){this.groups=[];this.items=[];},
    appendChild(group){this.groups.push(group);this.items.push(...group.items);},
    add(option){this.items.push(option);},
  });
  const presetSelect=createSelect();
  const samplingSelect=createSelect();
  const fakeDefault=[
    {id:"default:krea2",name:"Krea 2"},
    {id:"default:h3",name:"MiniMax H3"},
    {id:"default:moss",name:"MOSS"},
  ];
  const fakeSampling=[
    {id:"faithful",name:"Faithful",description:"Low temperature"},
    {id:"balanced",name:"Balanced",description:"Normal sampling"},
  ];
  const chosen=[];
  const context={
    node:{},DEFAULT_PRESETS:fakeDefault,
    SAMPLING_PRESETS:fakeSampling,
    userPresets:[{id:"user:test",name:"My Saved Preset"}],
    get:()=>null,
    at:id=>id==="presets"?presetSelect:samplingSelect,
    mkOption:(name,value)=>({name,value,title:""}),
    document:{createElement:()=>({
      label:"",items:[],
      appendChild(option){this.items.push(option);},
    })},
    selectPreset:id=>chosen.push(id),
    syncSamplingPreset:()=>{samplingSelect.value="custom";},
  };
  const methods=runInNewContext(
    "(()=>{"+presetMethod+"\n"+samplingMethod+"return {renderPresets,renderSamplingPresets};})()",
    context
  );
  methods.renderPresets();
  methods.renderSamplingPresets();
  assert.deepEqual(
    presetSelect.items.map(i=>i.value),
    ["default:krea2","default:h3","default:moss","user:test"],
  );
  assert.deepEqual(
    samplingSelect.items.map(i=>i.value),
    ["custom","faithful","balanced"],
  );
  assert.equal(samplingSelect.value,"custom");
  assert.deepEqual(chosen,["default:krea2"]);
});
