import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const ui=readFileSync(new URL("../../web/main.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../../web/styles.css",import.meta.url),"utf8");

test("queue switch is in the UI, not hidden behind native widgets",()=>{
  assert.match(ui, /Queue Run for Each/);
  assert.match(ui, /data-eml="run-each" type="checkbox" role="switch"/);
  assert.match(ui, /at\("run-each"\)\.checked=Boolean\(get\(node,"queue_run_for_each"\)\)/);
  assert.match(css, /\.eml-toggle-control/);
  assert.match(css, /input:checked \+ \.eml-switch-track/);
});
test("cycle uses an automatic random seed rather than a visible seed input",()=>{
  assert.doesNotMatch(ui, /data-eml="cycle-seed"/);
  assert.match(ui, /function automaticSeed\(/);
  assert.match(ui, /automaticSeed\(\)/);
  assert.match(ui, /set\.shuffleSeed=automaticSeed\(\)/);
  assert.match(ui, /nextIndex\("random",state\.index,n,automaticSeed\(\),0\)/);
});
test("resizing a textarea drives its node's layout, and is cleaned up",()=>{
  assert.match(ui, /createTextareaResizeController\(node\)/);
  assert.match(ui, /new ResizeObserver\(entries/);
  assert.match(ui, /resize\.observedHeight\(key,entry\.target\.offsetHeight\)/);
  assert.match(ui, /getMinHeight:\(\)=>resize\.minHeight\(\)\+116/);
  assert.match(ui, /textareaObserver\?\.disconnect\(\)/);
  assert.match(css, /resize:\s*vertical/);
});
test("buttons are scoped, evenly sized, and content does not shrink",()=>{
  assert.match(css, /\.eml-row button \{/);
  assert.match(css, /min-height:\s*30px/);
  assert.match(css, /\.eml-panel > \* \{\s*flex-shrink: 0/);
});

test("enhancement progress is in the button and the permanent footer is removed",()=>{
  assert.match(ui, /buttonLabel\(done,total,running\)/);
  assert.match(ui, /summarizeBatch\(data\.jobs\)/);
  assert.ok(ui.includes('"/enhanced_llm/batch/"+encodeURIComponent(id)+"/cancel"'));
  assert.doesNotMatch(ui, /full runs queued /);
  assert.match(ui, /data-eml="status" role="alert" aria-live="polite" hidden/);
  assert.match(css, /\.eml-status\[hidden\] \{ display: none !important; \}/);
});
test("optional jailbreak textarea is workflow-backed and collapsible",()=>{
  assert.match(ui, /Jailbreak \(optional\)/);
  assert.match(ui, /data-eml="jailbreak" rows="3"/);
  assert.match(ui, /set\(node,"jailbreak_text",at\("jailbreak"\)\.value\)/);
  assert.match(ui, /at\("jailbreak"\)\.value=String\(get\(node,"jailbreak_text"\)\|\|""\)/);
  assert.match(ui, /resize\.setJailbreakVisible\(open\)/);
  assert.match(css, /\.eml-jailbreak summary/);
});

test("enhancement batching uses ComfyUI lifecycle hooks for upstream seed nodes",()=>{
  assert.match(ui, /app\.queuePrompt\(0,count,\{queueNodeIds:\[String\(node\.id\)\]\}\)/);
  assert.match(ui, /dom\.beforeQueued=\(\{isPartialExecution\}=\{\}\)=>/);
  assert.match(ui, /dom\.afterQueued=\(\{isPartialExecution\}=\{\}\)=>/);
  assert.match(ui, /submittingBatch\.submitted\.push\(submittingBatch\.current\)/);
  assert.match(ui, /if\(!isPartialExecution\)advanceCycle\(\)/);
  assert.match(ui, /enhanced_llm\/batch\/reserve/);
  assert.match(ui, /submitted_job_ids:submitted/);
  assert.doesNotMatch(ui, /enhanced_llm\/queue/);
});

test("idle button label is Enhance with no stale completion count",()=>{
  assert.match(ui, /data-eml="enhance"[^>]*>Enhance<\/button>/);
  assert.match(ui, /showButton\(progress\.completed,progress\.total,false\)/);
  assert.match(ui, /buttonLabel\(done,total,running\)/);
});

test("LLM sampling presets modify native widgets and show descriptive help",()=>{
  assert.match(ui,/sampling\.mjs/);
  assert.match(ui,/data-eml="sampling-preset" aria-label="LLM Sampling Preset"/);
  assert.match(ui,/data-eml="sampler-help" aria-live="polite"/);
  assert.match(ui,/applySamplingPreset\(node,id\)/);
  assert.match(ui,/matchingSamplingPreset\(node\)/);
  assert.match(ui,/renderSamplingPresets\(\)/);
  assert.match(ui,/outcome\.skipped\.join/);
  assert.match(css,/\.eml-sampler-help/);
});


test("prompt field hides only when the dedicated native socket is connected",()=>{
  assert.match(ui,/data-eml="prompt-source"/);
  assert.doesNotMatch(ui,/data-eml="prompt-mode"/);
  assert.doesNotMatch(ui,/data-eml="prompt-input-hint"/);
  assert.match(ui,/at\("prompt-source"\)\.hidden=connected/);
  assert.match(ui,/at\("prompt"\)\.hidden=connected/);
  assert.match(ui,/canEnhancePrompt\(node,at\("prompt"\)\.value\)/);
  assert.match(ui,/node\.onConnectionsChange=function/);
  assert.match(css,/\.eml-panel textarea\[data-eml="prompt"\]\[hidden\]/);
  assert.doesNotMatch(ui,/node\.arrange\s*=/);
  assert.doesNotMatch(ui,/slot\.pos\s*=/);
});


test("native ComfyUI status events trigger queue-aware enhancement refreshes",()=>{
  assert.match(ui,/api\.addEventListener\?\.\("status",nativeQueueChanged\)/);
  assert.match(ui,/api\.removeEventListener\?\.\("status",nativeQueueChanged\)/);
  assert.match(ui,/activeStatusRefresh=refresh/);
  assert.match(ui,/activeStatusRefresh\?\.\(\)/);
  assert.match(ui,/progress\.active>0/);
});


test("Save and Save As open a name popup instead of an inline name widget",()=>{
  assert.match(ui,/import \{ openNameDialog \} from "\.\/name_dialog\.mjs"/);
  assert.match(ui,/nameDialog=openNameDialog\(\{/);
  assert.match(ui,/Save Prompt Set/);
  assert.match(ui,/Save Enhancement Preset/);
  assert.match(ui,/at\("save-set"\)\.onclick=\(\)=>showRename\("set"\)/);
  assert.match(ui,/at\("save-as"\)\.onclick=\(\)=>showRename\("preset"\)/);
  assert.doesNotMatch(ui,/data-eml="rename"/);
  assert.doesNotMatch(ui,/data-eml="name-save"/);
  assert.doesNotMatch(ui,/window\.prompt\(/);
  assert.match(css,/\.eml-name-dialog::backdrop/);
  assert.match(css,/\.eml-name-actions/);
});


test("connected prompt height adjustment is deferred until the DOM widget is mounted",()=>{
  assert.match(ui,/resize\.setPromptVisible\?\.\(!connected\)/);
  assert.match(ui,/schedulePromptSize\(\)/);
  assert.match(ui,/requestAnimationFrame\(\(\)=>/);
  assert.match(ui,/resize\.syncPromptConnection\?\.\(usesPromptInput\(node\)\)/);
  assert.match(ui,/cancelAnimationFrame\(promptSizeFrame\)/);
  assert.match(ui,/Math\.max\(node\.size\?\.\[1\]\|\|0,requiredHeight\+12,920\)/);
  assert.doesNotMatch(ui,/node\.arrange\s*=/);
  assert.doesNotMatch(ui,/slot\.pos\s*=/);
});

test("textareas are bounded without clipping dropdown menus",()=>{
  assert.match(css,/overflow:\s*visible/);
  assert.match(css,/\.eml-panel details \{ box-sizing: border-box; width: 100%; \}/);
  assert.match(css,/max-width:\s*100%/);
  assert.match(css,/resize:\s*vertical/);
  assert.doesNotMatch(css,/resize:\s*vertical !important/);
});


test("enhancement and sampling preset selectors remain accessible outside the panel bounds",()=>{
  assert.match(ui,/data-eml="presets" aria-label="Enhancement Preset"/);
  assert.match(ui,/data-eml="sampling-preset" aria-label="LLM Sampling Preset"/);
  assert.match(ui,/at\("presets"\)\.onchange=\(\)=>selectPreset/);
  assert.match(ui,/at\("sampling-preset"\)\.onchange=\(\)=>/);
  assert.match(ui,/renderSamplingPresets\(\);\s*renderPresets\(\);/);
  assert.match(ui,/renderSets\(\);/);
  assert.match(css,/overflow:\s*visible/);
  assert.doesNotMatch(css,/overflow-x:\s*clip/);
  assert.doesNotMatch(css,/overflow:\s*hidden/);
  assert.match(css,/\.eml-panel textarea,\s*\.eml-panel details \{ max-width: 100%; \}/);
});


test("a single native seed has fixed, increment, decrement, randomize UI controls",()=>{
  assert.match(ui,/createLLMSeedController\(node\)/);
  assert.match(ui,/data-eml="seed-value"/);
  assert.match(ui,/data-eml="seed-mode"/);
  assert.match(ui,/data-eml="seed-random"/);
  for(const mode of ["fixed","increment","decrement","randomize"])
    assert.match(ui,new RegExp('<option value="'+mode+'">'));
  assert.match(ui,/llmSeed\.setSeed\(at\("seed-value"\)\.value\)/);
  assert.match(ui,/llmSeed\.setMode\(at\("seed-mode"\)\.value\)/);
  assert.match(ui,/llmSeed\.newRandomSeed\(\)/);
  assert.match(ui,/at\("seed-value"\)\.disabled=!available/);
  assert.match(ui,/at\("seed-mode"\)\.disabled=!available/);
  assert.match(ui,/at\("seed-random"\)\.disabled=!available/);
  assert.match(css,/\.eml-seed-row/);
});

test("partial enhancements advance the native seed without LiteGraph layout hooks",()=>{
  assert.match(ui,/llmSeed\.beforeEnhancement\(\)/);
  assert.match(ui,/llmSeed\.afterEnhancement\(\)/);
  assert.match(ui,/dom\.beforeQueued=\(\{isPartialExecution\}=\{\}\)=>\{/);
  assert.match(ui,/dom\.afterQueued=\(\{isPartialExecution\}=\{\}\)=>\{/);
  assert.doesNotMatch(ui,/node\.arrange\s*=/);
  assert.doesNotMatch(ui,/slot\.pos\s*=/);
});
