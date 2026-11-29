// Presentation-only adapter. Source IDs, evidence and analysis output are never mutated.
export const CALL_TYPES = new Set(['calls', 'calls_override', 'calls_implicit']);
export const FUNCTION_TYPES = new Set(['function', 'method', 'lambda']);
export const PALETTE = ['#90a7df', '#8ac5b5', '#c6a0cc', '#d4b58b', '#8bb7ca', '#b6bb88', '#cf9b9d', '#a5a2d6'];
export function hash(text) {
  let value = 2166136261;
  for (const char of String(text)) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}
export const shortName = n => String(n.name || n.id).split('.').slice(n.type === 'method' ? -2 : -1).join('.');
export const moduleOf = file => String(file || '').split('/').slice(0, -1).join('/') || 'Project root';
export function buildModel(data) {
  const nodes = new Map(), outgoing = new Map(), incoming = new Map(), modules = new Map(), edges = [], seen = new Set();
  for (const node of data.nodes || []) {
    if (!FUNCTION_TYPES.has(node.type) || nodes.has(node.id)) continue;
    const module = moduleOf(node.file), color = PALETTE[hash(module) % PALETTE.length];
    nodes.set(node.id, {...node, module, color, label: shortName(node)});
    outgoing.set(node.id, new Set()); incoming.set(node.id, new Set());
    if (!modules.has(module)) modules.set(module, []);
    modules.get(module).push(node.id);
  }
  for (const edge of data.edges || []) {
    if (!CALL_TYPES.has(edge.type) || !nodes.has(edge.source) || !nodes.has(edge.target)) continue;
    const key = JSON.stringify([edge.source, edge.target, edge.type]);
    if (seen.has(key)) continue;
    seen.add(key); edges.push({...edge, key});
    outgoing.get(edge.source).add(edge.target); incoming.get(edge.target).add(edge.source);
  }
  // Reproducible module-biased seed, including disconnected functions; layout is not run on selection.
  const groups = [...modules.keys()].sort();
  for (const [group, ids] of modules) {
    const gi = groups.indexOf(group), angle = (gi / Math.max(groups.length, 1)) * Math.PI * 2;
    const radius = groups.length === 1 ? 0 : 35 + 8 * Math.sqrt(nodes.size);
    ids.sort();
    ids.forEach((id, i) => {
      const a = (hash(id) / 0xffffffff) * Math.PI * 2, r = 5 + Math.sqrt(i + 1) * 8;
      Object.assign(nodes.get(id), {x: Math.cos(angle) * radius + Math.cos(a) * r, y: Math.sin(angle) * radius + Math.sin(a) * r});
    });
  }
  const files = new Map();
  for (const n of nodes.values()) {
    if (!files.has(n.file)) files.set(n.file, []);
    files.get(n.file).push(n);
  }
  for (const list of files.values()) list.sort((a,b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
  return {nodes, outgoing, incoming, modules, edges, files};
}
export function focusSets(model, id) {
  return {callers: new Set(model.incoming.get(id) || []), callees: new Set(model.outgoing.get(id) || [])};
}
export function flattenExplorer(model, query, collapsed) {
  const q = query.trim().toLocaleLowerCase(), rows = [];
  for (const module of [...model.modules.keys()].sort()) {
    const files = [...model.files.keys()].filter(f => moduleOf(f) === module).sort();
    const matched = files.map(file => ({file, nodes: model.files.get(file).filter(n => !q || `${n.name} ${n.file}`.toLocaleLowerCase().includes(q))})).filter(f => f.nodes.length);
    if (!matched.length) continue;
    const mk = `module:${module}`;
    rows.push({kind:'module', key:mk, label:module, count:matched.reduce((s,f) => s + f.nodes.length, 0), level:1, open:!!q || !collapsed.has(mk)});
    if (!q && collapsed.has(mk)) continue;
    for (const f of matched) {
      const fk = `file:${f.file}`;
      rows.push({kind:'file', key:fk, label:f.file.split('/').pop(), file:f.file, count:f.nodes.length, level:2, open:!!q || !collapsed.has(fk)});
      if (!q && collapsed.has(fk)) continue;
      for (const n of f.nodes) rows.push({kind:'function', key:n.id, node:n, level:3});
    }
  }
  return rows;
}
export function zoomLevel(ratio) { return ratio > .72 ? 'overview' : ratio > .3 ? 'names' : 'details'; }
export const easeCamera = t => t < .5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
export const cameraDuration = (from,to) => Math.min(900,600+Math.hypot(to.x-from.x,to.y-from.y)*180);
// Sigma's WebGL programs blend with ONE, ONE_MINUS_SRC_ALPHA.
// Premultiply translucent RGB so light themes do not turn dim edges white.
export function gpuColor(hex) {
  if(hex.length!==9)return hex;
  const alpha=parseInt(hex.slice(7,9),16)/255;
  return '#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*alpha).toString(16).padStart(2,'0')).join('')+hex.slice(7,9);
}
