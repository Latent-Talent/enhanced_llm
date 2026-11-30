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
