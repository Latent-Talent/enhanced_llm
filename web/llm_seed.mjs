// LLM enhancement seed policy. The native sampling_mode.seed widget remains
// the only backend seed. ComfyUI partial execution skips native automatic
// seed advancement, so enhancements need a local queue lifecycle controller.
export const SEED_WIDGET="sampling_mode.seed";
export const SEED_MODES=Object.freeze(["fixed","increment","decrement","randomize"]);
export const SEED_MODE_PROPERTY="enhancedLLMSeedMode";
export const LAST_SEED_PROPERTY="enhancedLLMLastUsedSeed";
export const MAX_SEED=Number.MAX_SAFE_INTEGER;

export function parseSeed(value){
  const text=typeof value==="number" && Number.isSafeInteger(value)
    ? String(value) : String(value??"").trim();
  if(!/^\d+$/.test(text))return null;
  const n=Number(text);
  return Number.isSafeInteger(n)&&n>=0&&n<=MAX_SEED?n:null;
}

export function nextSeed(seed,mode){
  const n=parseSeed(seed);
  if(n===null)throw new RangeError("Seed must be an integer from 0 to "+MAX_SEED+".");
  if(mode==="increment")return n===MAX_SEED?0:n+1;
  if(mode==="decrement")return n===0?MAX_SEED:n-1;
  return n;
}

export function randomSeed(){
  // Uniform 53-bit integer, exactly representable by JavaScript and JSON.
  // crypto.getRandomValues is normally available over HTTPS and localhost.
  // On LAN HTTP (no secure context), a Math.random fallback is used.
  if(globalThis.crypto?.getRandomValues){
    const words=new Uint32Array(2);
    globalThis.crypto.getRandomValues(words);
    return (words[0] & 0x1fffff)*0x100000000+words[1];
  }
  return Math.floor(Math.random()*(MAX_SEED+1));
}

export function isSeedLinked(node){
  return (node.inputs??[]).some(input=>
    input?.link!=null && (
      input.name===SEED_WIDGET ||
      input.name==="sampling_mode" ||
      input.widget?.name===SEED_WIDGET
    )
  );
}
const nativeWidget=(node,name)=>node.widgets?.find(w=>w.name===name);

export function createLLMSeedController(node,roll=randomSeed){
  let lastUsed=null;
  const getWidget=()=>nativeWidget(node,SEED_WIDGET);
  const getNativeControl=()=>{
    const widget=getWidget();
    return widget?.linkedWidgets?.find(w=>
      SEED_MODES.includes(w?.value) &&
      (typeof w?.beforeQueued==="function"||typeof w?.afterQueued==="function")
    )??null;
  };

  function mode(){
    const stored=node.properties?.[SEED_MODE_PROPERTY];
    if(SEED_MODES.includes(stored))return stored;
    // Adopt existing native control mode instead of silently changing old
    // workflows. Native controls are subsequently pinned to "fixed" to avoid
    // double advancement during full workflow queue submissions.
    return getNativeControl()?.value??"fixed";
  }

  function syncNativeControl(){
    const control=getNativeControl();
    if(!control)return;
    if(!node.properties)node.properties={};
    if(!SEED_MODES.includes(node.properties[SEED_MODE_PROPERTY]))
      node.properties[SEED_MODE_PROPERTY]=SEED_MODES.includes(control.value)?control.value:"fixed";
    control.value="fixed";
    // Hide only the native control linked to this exact seed widget. Do not
    // hide similarly named controls belonging to other native fields.
    control.hidden=true;
  }

  function state(){
    const samplingOn=nativeWidget(node,"sampling_mode")?.value==="on";
    const linked=isSeedLinked(node);
    const widget=getWidget();
    const value=parseSeed(widget?.value);
    return {
      available:!!samplingOn&&!!widget,
      linked,
      mode:mode(),
      value,
      lastUsed:lastUsed??parseSeed(node.properties?.[LAST_SEED_PROPERTY]),
    };
  }

  function initialize(){
    if(!getWidget())return state();
    syncNativeControl();
    // Retain one backend seed but show it through the custom panel.
    // Hiding the widget doesn't remove a converted input socket.
    getWidget().hidden=true;
    return state();
  }

  function setMode(next){
    if(!SEED_MODES.includes(next))throw new Error("Unknown LLM seed mode.");
    if(!state().available||isSeedLinked(node))return false;
    if(!node.properties)node.properties={};
    node.properties[SEED_MODE_PROPERTY]=next;
    syncNativeControl();
    node.setDirtyCanvas?.(true,true);
    return true;
  }

  function setSeed(value){
    const n=parseSeed(value);
    if(n===null)throw new RangeError("Seed must be a whole number from 0 to "+MAX_SEED+".");
    if(!state().available||isSeedLinked(node))return false;
    const widget=getWidget();
    widget.value=n;
    widget.callback?.call(widget,n);
    if(node.properties)delete node.properties[LAST_SEED_PROPERTY];
    lastUsed=null;
    node.setDirtyCanvas?.(true,true);
    return true;
  }

  function newRandomSeed(){
    if(!state().available||isSeedLinked(node))return false;
    return setSeed(roll());
  }

  // Called by the enhancer DOM widget *before* app.graphToPrompt serializes
  // the partial run. Thus the concrete sampled seed is in the queued prompt.
  function beforeEnhancement(){
    initialize();
    const current=state();
    if(!current.available||current.linked)return null;
    if(current.mode==="randomize")setSeed(roll());
    const used=state().value;
    if(used===null)throw new RangeError("Invalid LLM seed; use a whole number between 0 and "+MAX_SEED+".");
    lastUsed=used;
    if(!node.properties)node.properties={};
    node.properties[LAST_SEED_PROPERTY]=used;
    return used;
  }

  // Only advance after the enhancement prompt has been serialized, and only
  // for the enhancement batch. Full downstream pass-through runs are untouched.
  function afterEnhancement(){
    const current=state();
    if(!current.available||current.linked||lastUsed===null)return false;
    if(current.mode!=="increment"&&current.mode!=="decrement")return false;
    const next=nextSeed(lastUsed,current.mode);
    const widget=getWidget();
    widget.value=next;
    widget.callback?.call(widget,next);
    // Keep last-used seed available for repeatability even though the seed
    // input now shows the *next* queued seed.
    if(!node.properties)node.properties={};
    node.properties[LAST_SEED_PROPERTY]=lastUsed;
    node.setDirtyCanvas?.(true,true);
    return true;
  }

  return {
    initialize,state,setMode,setSeed,newRandomSeed,
    beforeEnhancement,afterEnhancement,
  };
}
