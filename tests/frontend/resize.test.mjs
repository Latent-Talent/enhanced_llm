import test from "node:test";
import assert from "node:assert/strict";
import {
  createTextareaResizeController,
  HEIGHT_PROPERTY,
  BASE_PANEL_HEIGHT,
  TEXTAREA_HEIGHTS,
} from "../../web/resize.mjs";

function makeNode() {
  return {
    size: [565, 880],
    properties: {},
    changes: [],
    computeSize() {
      return [565, 200 + controller.minHeight()];
    },
    setSize(size) {this.size = size;this.changes.push([...size]);},
    setDirtyCanvas() {this.dirty = true;},
  };
}
let controller;

test("expanding a textarea grows the node by the same amount", () => {
  const node = makeNode();
  controller = createTextareaResizeController(node);
  controller.observedHeight("prompt", TEXTAREA_HEIGHTS.prompt);
  assert.equal(controller.observedHeight("prompt", 176), true);
  assert.equal(node.size[1], 960);
  assert.equal(node.properties[HEIGHT_PROPERTY].prompt, 176);
  assert.equal(controller.minHeight(), BASE_PANEL_HEIGHT + 80);
  assert.equal(node.dirty, true);
});

test("shrinking a textarea shrinks the node without discarding other allocated space", () => {
  const node = makeNode();
  controller = createTextareaResizeController(node);
  controller.observedHeight("enhanced", 116);
  controller.observedHeight("enhanced", 296);
  assert.equal(node.size[1], 1060);
  controller.observedHeight("enhanced", 146);
  assert.equal(node.size[1], 910);
});

test("restoring stored textarea heights doesn't re-expand the restored node", () => {
  const node = makeNode();
  node.size[1] = 1050;
  controller = createTextareaResizeController(node);
  controller.restore({prompt: 236, enhanced: 150, instructions: 116});
  assert.equal(controller.minHeight(), BASE_PANEL_HEIGHT + 174);
  assert.equal(controller.observedHeight("prompt", 236), false);
  assert.equal(controller.observedHeight("enhanced", 150), false);
  assert.equal(node.size[1], 1050);
  assert.equal(node.changes.length, 0);
  controller.observedHeight("prompt", 256);
  assert.equal(node.size[1], 1070);
});

test("invalid dimensions and initial observers do not resize", () => {
  const node = makeNode();
  controller = createTextareaResizeController(node);
  controller.restore({prompt: 999999, enhanced: "oops", instructions: 0});
  assert.equal(controller.size("prompt"), TEXTAREA_HEIGHTS.prompt);
  assert.equal(controller.size("enhanced"), TEXTAREA_HEIGHTS.enhanced);
  assert.equal(controller.observedHeight("prompt", 96), false);
  assert.equal(controller.observedHeight("prompt", 96), false);
  assert.equal(controller.observedHeight("not_a_field", 200), false);
  assert.equal(node.changes.length, 0);
});

test("revealing optional jailbreak textarea grows node; hiding restores it",()=>{
  const node=makeNode();
  controller=createTextareaResizeController(node);
  assert.equal(controller.observedHeight("jailbreak",88),false);
  assert.equal(controller.setJailbreakVisible(true),true);
  assert.equal(node.size[1],976);
  assert.equal(controller.observedHeight("jailbreak",88),false);
  assert.equal(controller.observedHeight("jailbreak",128),true);
  assert.equal(node.size[1],1016);
  assert.equal(node.properties[HEIGHT_PROPERTY].jailbreak,128);
  assert.equal(controller.setJailbreakVisible(false),true);
  assert.equal(node.size[1],880);
  assert.equal(controller.observedHeight("jailbreak",170),false);
});


test("connected prompt removes its label and textarea height; disconnect restores it",()=>{
  const node=makeNode();
  controller=createTextareaResizeController(node);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT);
  assert.equal(controller.setPromptVisible(false),true);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT-96-42);
  assert.equal(node.size[1],880-96-42);
  assert.equal(node.properties.enhancedLLMPromptCompact,true);
  assert.equal(controller.setPromptVisible(false),false);
  assert.equal(node.size[1],742);
  assert.equal(controller.setPromptVisible(true),true);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT);
  assert.equal(node.size[1],880);
  assert.equal(node.properties.enhancedLLMPromptCompact,false);
});

test("saved compact prompt layout isn't shrunk repeatedly on graph reload",()=>{
  const node=makeNode();
  node.size[1]=742;
  controller=createTextareaResizeController(node);
  controller.restore({},false,true);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT-138);
  assert.equal(controller.setPromptVisible(false),false);
  assert.equal(node.size[1],742);
  assert.equal(node.changes.length,0);
  controller.setPromptVisible(true);
  assert.equal(node.size[1],880);
  assert.equal(node.properties.enhancedLLMPromptCompact,false);
});

test("hidden prompt keeps its persisted textarea height without counting it",()=>{
  const node=makeNode();
  controller=createTextareaResizeController(node);
  controller.restore({prompt:240,enhanced:130},false,false);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT+144+14);
  controller.setPromptVisible(false);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT-138+14);
  assert.equal(controller.observedHeight("prompt",0),false);
  assert.equal(controller.size("prompt"),240);
  controller.setPromptVisible(true);
  assert.equal(controller.size("prompt"),240);
  assert.equal(controller.minHeight(),BASE_PANEL_HEIGHT+144+14);
});
