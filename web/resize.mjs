// Keep the DOM widget and its LiteGraph node in sync when a textarea's
// native resize grip is dragged. No polling, no dependency on canvas zoom.
export const TEXTAREA_HEIGHTS = Object.freeze({
  prompt: 96,
  enhanced: 116,
  instructions: 116,
  jailbreak: 88,
});
export const BASE_PANEL_HEIGHT = 640;
export const HEIGHT_PROPERTY = "enhancedLLMTextHeights";
export const PROMPT_COMPACT_PROPERTY = "enhancedLLMPromptCompact";
export const PROMPT_COMPACT_PIXELS_PROPERTY = "enhancedLLMPromptCompactPixels";
const PROMPT_LABEL_SPACE = 40; // prompt label plus two 6px panel gaps

function normalizeHeight(value, fallback) {
  const size = Number(value);
  return Number.isFinite(size) && size >= 62 && size <= 3000
    ? Math.round(size * 10) / 10
    : fallback;
}

export function createTextareaResizeController(node) {
  const sizes = {...TEXTAREA_HEIGHTS};
  const observed = new Set();
  let jailbreakVisible = false;
  let promptVisible = true;

  function restore(saved, showJailbreak = false) {
    observed.clear();
    jailbreakVisible = !!showJailbreak;
    for (const [key, fallback] of Object.entries(TEXTAREA_HEIGHTS)) {
      sizes[key] = normalizeHeight(saved?.[key], fallback);
    }
  }

  function minHeight() {
    const additional = Object.entries(TEXTAREA_HEIGHTS).reduce(
      (total, [key, baseline]) => total +
        (key === "prompt"
          ? (promptVisible ? sizes[key] - baseline : -baseline - PROMPT_LABEL_SPACE)
          : key === "jailbreak"
            ? (jailbreakVisible ? sizes[key] + 8 : 0)
            : sizes[key] - baseline),
      0
    );
    return Math.max(460, Math.ceil(BASE_PANEL_HEIGHT + additional));
  }

  // Only update the DOM widget's requested height. Do not resize the node
  // while ComfyUI is mounting or configuring its DOM widget.
  function setPromptVisible(visible) {
    const next=!!visible;
    if(promptVisible===next)return false;
    promptVisible=next;
    observed.delete("prompt");
    return true;
  }

  // Call only after the node's DOM widget exists and a rendering frame has
  // passed. The exact removed height is serialized, preventing repeated
  // shrinking of loaded connected workflows.
  function syncPromptConnection(connected) {
    const compact=Boolean(node.properties?.[PROMPT_COMPACT_PROPERTY]);
    if(compact===!!connected)return false;
    if(!node.properties)node.properties={};
    const width=Number(node.size?.[0])||565;
    const height=Number(node.size?.[1])||880;
    if(connected){
      const requested=sizes.prompt+PROMPT_LABEL_SPACE;
      const required=Number(node.computeSize?.()?.[1])||0;
      const target=Math.max(height>required?required:height,height-requested);
      const removed=Math.max(0,height-target);
      if(removed>=0.5)node.setSize?.([width,target]);
      node.properties[PROMPT_COMPACT_PIXELS_PROPERTY]=removed;
      node.properties[PROMPT_COMPACT_PROPERTY]=true;
    }else{
      const saved=Number(node.properties[PROMPT_COMPACT_PIXELS_PROPERTY]);
      const amount=Number.isFinite(saved)?Math.max(0,saved):0;
      if(amount>=0.5)node.setSize?.([width,height+amount]);
      node.properties[PROMPT_COMPACT_PIXELS_PROPERTY]=0;
      node.properties[PROMPT_COMPACT_PROPERTY]=false;
    }
    node.setDirtyCanvas?.(true,true);
    return true;
  }

  function setJailbreakVisible(visible) {
    visible = !!visible;
    if (jailbreakVisible === visible) return false;
    const previous = minHeight();
    jailbreakVisible = visible;
    observed.delete("jailbreak"); // fresh DOM measurement when reopened
    const delta = minHeight() - previous;
    const width = Number(node.size?.[0]) || 565;
    const height = Number(node.size?.[1]) || 880;
    const required = Number(node.computeSize?.()?.[1]) || 0;
    node.setSize?.([width, Math.max(required, height + delta)]);
    node.setDirtyCanvas?.(true, true);
    return true;
  }

  function observedHeight(key, height) {
    if (!(key in TEXTAREA_HEIGHTS) ||
        (key === "jailbreak" && !jailbreakVisible) ||
        (key === "prompt" && !promptVisible)) return false;
    const next = normalizeHeight(height, sizes[key]);
    const previous = sizes[key];
    sizes[key] = next;

    // Browser mount, workflow loading and restoring node dimensions are
    // baseline measurements, not user resize operations.
    if (!observed.has(key)) {
      observed.add(key);
      return false;
    }
    const delta = next - previous;
    if (Math.abs(delta) < 0.5) return false;

    // LiteGraph serializes node.properties in workflow JSON. The textarea
    // dimensions must survive reloads independently of the node bounding box.
    if (!node.properties) node.properties = {};
    node.properties[HEIGHT_PROPERTY] = {...sizes};

    // Preserve any extra height the user gave the node with its own resize
    // handle. Only apply the textarea's incremental change.
    const width = Number(node.size?.[0]) || 565;
    const before = Number(node.size?.[1]) || 880;
    const required = Number(node.computeSize?.()?.[1]) || 0;
    const nextNodeHeight = Math.max(required, before + delta);
    if (Number.isFinite(nextNodeHeight) && Math.abs(nextNodeHeight - before) >= 0.5) {
      node.setSize?.([width, nextNodeHeight]);
    }
    node.setDirtyCanvas?.(true, true);
    return true;
  }

  return {
    restore,
    minHeight,
    observedHeight,
    setJailbreakVisible,
    setPromptVisible,
    syncPromptConnection,
    size: key => sizes[key],
  };
}
