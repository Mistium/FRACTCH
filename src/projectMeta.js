import { md5hex } from './md5.js';
import { MEMBERSHIP_MAGIC } from './membership.js';
import { diagnostic } from './diagnostics.js';

export const METADATA_FILE = 'fractch.json';
export const LEGACY_METADATA_FILES = ['mistwarp.json'];
export const FONTS_DIR = 'fonts';

const FONT_FILE = /^fonts\/[^/.][^/]*\.(?:ttf|otf|woff|woff2)$/i;
const FONT_FORMATS = new Set(['ttf', 'otf', 'woff', 'woff2']);
const STAGE_KEY = '_stage_';

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

export function extensionOf(p) {
  const base = p.substring(p.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.substring(dot + 1).toLowerCase() : 'bin';
}

const safeFileName = (name) => String(name).replace(/[^a-zA-Z0-9-_]/g, '_') || 'font';

const metadataKeys = (targets) => {
  let index = 0;
  const keys = new Map(
    targets.map((target) => [target, !target.isStage ? target.name : ++index === 1 ? STAGE_KEY : '\0stage' + index])
  );
  return (target) => keys.get(target);
};

const hashText = (text) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
};

const stackOf = (blocks, topId) => {
  const opcodes = [];
  const seen = new Set();
  let id = topId;
  while (id && !seen.has(id) && blocks[id] && !Array.isArray(blocks[id])) {
    seen.add(id);
    opcodes.push(blocks[id].opcode);
    id = blocks[id].next;
  }
  return `${hashText(opcodes.join(' '))}:${opcodes.length}`;
};

const topLevelScripts = (blocks) => {
  const scripts = [];
  for (const [id, block] of Object.entries(blocks || {})) {
    if (Array.isArray(block)) {
      if (block.length < 5) continue;
      const opcode = block[0] === 12 ? 'data_variable' : 'data_listcontents';
      scripts.push({ id, opcode, x: block[3], y: block[4], stack: `${hashText(opcode)}:1` });
    } else if (block && block.topLevel && !block.shadow) {
      scripts.push({ id, opcode: block.opcode, x: block.x, y: block.y, stack: stackOf(blocks, id) });
    }
  }
  return scripts;
};

const scriptKey = (script) => {
  const x = Math.round(Number(script.x) || 0);
  const y = Math.round(Number(script.y) || 0);
  return `${script.opcode}@${x},${y}`;
};

async function writeFonts({ projectJson, readAsset, vfs, dir, report }) {
  const fonts = Array.isArray(projectJson.customFonts) ? projectJson.customFonts : [];
  const used = new Set();
  const entries = [];
  for (const font of fonts) {
    if (!font || typeof font.family !== 'string') continue;
    const entry = { family: font.family, fallback: typeof font.fallback === 'string' ? font.fallback : '' };
    if (font.system) {
      entries.push({ ...entry, system: true });
      continue;
    }
    const data = typeof font.md5ext === 'string' ? await readAsset(font.md5ext) : null;
    if (!data) {
      report('FR301', `font ${JSON.stringify(font.family)} is missing its file ${font.md5ext}`);
      continue;
    }
    const ext = extensionOf(font.md5ext);
    if (!FONT_FORMATS.has(ext)) {
      report('FR301', `font ${JSON.stringify(font.family)} has an unknown format ${JSON.stringify(ext)}`);
      continue;
    }
    const base = safeFileName(font.family);
    let file = `${base}.${ext}`;
    let n = 2;
    while (used.has(file.toLowerCase())) file = `${base}_${n++}.${ext}`;
    used.add(file.toLowerCase());
    await vfs.mkdirp(`${dir}/${FONTS_DIR}`);
    await vfs.writeFile(`${dir}/${FONTS_DIR}/${file}`, data);
    entries.push({ ...entry, file: `${FONTS_DIR}/${file}` });
  }
  return entries;
}

async function readFonts({ entries, vfs, dir, assets, report }) {
  const fonts = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || typeof entry.family !== 'string') continue;
    const fallback = typeof entry.fallback === 'string' ? entry.fallback : '';
    if (entry.system) {
      fonts.push({ system: true, family: entry.family, fallback });
      continue;
    }
    if (typeof entry.file !== 'string' || !FONT_FILE.test(entry.file)) {
      report('FR313', `font ${JSON.stringify(entry.family)} points at an invalid file`);
      continue;
    }
    let data;
    try {
      data = await vfs.readFile(`${dir}/${entry.file}`);
    } catch {
      report('FR301', `font file ${entry.file} is missing`, { file: entry.file });
      continue;
    }
    const bytes = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data));
    const md5ext = `${md5hex(bytes)}.${extensionOf(entry.file)}`;
    assets.set(md5ext, bytes);
    fonts.push({ system: false, family: entry.family, fallback, md5ext });
  }
  return fonts;
}

const framesOf = (target) => {
  if (!isPlainObject(target.frames)) return null;
  const ids = Object.keys(target.frames);
  if (!ids.length) return null;
  const scripts = new Map(topLevelScripts(target.blocks).map((script) => [script.id, script]));
  const frames = Object.create(null);
  for (const id of ids) {
    const frame = target.frames[id];
    if (!isPlainObject(frame)) continue;
    const entry = {
      title: typeof frame.title === 'string' ? frame.title : '',
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      collapsed: Boolean(frame.collapsed),
    };
    if (entry.collapsed && Array.isArray(frame.blocks)) {
      entry.scripts = frame.blocks
        .map((blockId) => scripts.get(blockId))
        .filter(Boolean)
        .map((script) => ({ opcode: script.opcode, x: script.x, y: script.y, stack: script.stack }));
    }
    frames[id] = entry;
  }
  return Object.keys(frames).length ? frames : null;
};

const claimScripts = (target, wanted) => {
  const scripts = topLevelScripts(target.blocks);
  const claimed = new Set();
  const result = wanted.map(() => null);
  const pass = (matches) =>
    wanted.forEach((script, index) => {
      if (result[index] || !script) return;
      const found = scripts.find((candidate) => !claimed.has(candidate.id) && matches(candidate, script));
      if (!found) return;
      claimed.add(found.id);
      result[index] = found.id;
    });
  pass((candidate, script) => scriptKey(candidate) === scriptKey(script) && candidate.stack === script.stack);
  pass((candidate, script) => scriptKey(candidate) === scriptKey(script) && typeof script.stack !== 'string');
  return result;
};

const restoreFrames = (target, frames) => {
  if (!isPlainObject(frames)) return;
  const wanted = [];
  for (const id of Object.keys(frames)) {
    const frame = frames[id];
    if (isPlainObject(frame) && frame.collapsed && Array.isArray(frame.scripts)) {
      for (const script of frame.scripts) {
        wanted.push({ frameId: id, script: isPlainObject(script) ? script : null });
      }
    }
  }
  const claimed = claimScripts(
    target,
    wanted.map((item) => item.script)
  );
  const members = new Map();
  wanted.forEach((item, index) => {
    if (!claimed[index]) return;
    if (!members.has(item.frameId)) members.set(item.frameId, []);
    members.get(item.frameId).push(claimed[index]);
  });
  const restored = Object.create(null);
  for (const [id, frame] of Object.entries(frames)) {
    if (!isPlainObject(frame)) continue;
    const entry = {
      title: typeof frame.title === 'string' ? frame.title : '',
      x: Number(frame.x) || 0,
      y: Number(frame.y) || 0,
      width: Number(frame.width) || 0,
      height: Number(frame.height) || 0,
      collapsed: Boolean(frame.collapsed),
    };
    if (entry.collapsed && members.has(id)) entry.blocks = members.get(id);
    restored[id] = entry;
  }
  if (Object.keys(restored).length) target.frames = restored;
};

const commentTextOf = (comment) =>
  String(comment.text || '') + (typeof comment.extraText === 'string' ? comment.extraText : '');

const placedComments = (target) =>
  Object.entries(isPlainObject(target.comments) ? target.comments : {}).filter(
    ([, comment]) => isPlainObject(comment) && !commentTextOf(comment).startsWith(MEMBERSHIP_MAGIC)
  );

const isPlaced = (comment) => Number.isFinite(comment.x) && Number.isFinite(comment.y);

const topOf = (blocks, id) => {
  const seen = new Set();
  let current = id;
  while (blocks[current] && !Array.isArray(blocks[current]) && blocks[current].parent && !seen.has(current)) {
    seen.add(current);
    current = blocks[current].parent;
  }
  return current;
};

const childIds = (block) => {
  const ids = [];
  const inputs = isPlainObject(block.inputs) ? block.inputs : {};
  for (const name of Object.keys(inputs).sort()) {
    const input = inputs[name];
    if (Array.isArray(input) && typeof input[1] === 'string') ids.push(input[1]);
  }
  if (typeof block.next === 'string') ids.push(block.next);
  return ids;
};

const ordinalIn = (blocks, top, wanted) => {
  const seen = new Set();
  const pending = [top];
  let index = 0;
  while (pending.length) {
    const id = pending.pop();
    if (seen.has(id) || !isPlainObject(blocks[id])) continue;
    seen.add(id);
    if (id === wanted) return index;
    index++;
    pending.push(...childIds(blocks[id]).reverse());
  }
  return -1;
};

const anchorOf = (target, comment) => {
  const blocks = isPlainObject(target.blocks) ? target.blocks : {};
  const block = comment.blockId ? blocks[comment.blockId] : null;
  if (!isPlainObject(block)) return null;
  const top = topOf(blocks, comment.blockId);
  const head = isPlainObject(blocks[top]) ? blocks[top] : {};
  return {
    key: `${stackOf(blocks, top)}/${block.opcode}`,
    x: Math.round(Number(head.x) || 0),
    y: Math.round(Number(head.y) || 0),
    index: ordinalIn(blocks, top, comment.blockId),
  };
};

const layoutEntry = (target, comment) => {
  const entry = { text: hashText(commentTextOf(comment)) };
  if (comment.blockId) {
    const anchor = anchorOf(target, comment);
    entry.on = anchor ? anchor.key : '?';
    if (anchor) entry.order = [anchor.y, anchor.x, anchor.index];
  }
  return entry;
};

const entryKey = (entry) => (entry.on ? `${entry.text}@${entry.on}` : entry.text);

const tieBreak = (entry) => entry.order || [entry.y, entry.x, 0];

const compareOrder = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const byKeyThenPlace = (a, b) => {
  const keyA = entryKey(a);
  const keyB = entryKey(b);
  if (keyA !== keyB) return keyA < keyB ? -1 : 1;
  return compareOrder(tieBreak(a), tieBreak(b));
};

const commentLayoutOf = (target) => {
  const layout = placedComments(target)
    .filter(([, comment]) => isPlaced(comment))
    .map(([, comment]) => ({
      ...layoutEntry(target, comment),
      x: Math.round(comment.x),
      y: Math.round(comment.y),
    }))
    .sort(byKeyThenPlace)
    .map((entry) => {
      const { text, on, x, y } = entry;
      return on === undefined ? { text, x, y } : { text, on, x, y };
    });
  return layout.length ? layout : null;
};

const nextUnused = (queue) => (queue ? queue.find((item) => !item.used) || null : null);

const restoreCommentLayout = (target, layout, positioned) => {
  if (!Array.isArray(layout)) return;
  const exact = new Map();
  const byText = new Map();
  for (const entry of layout) {
    if (!isPlainObject(entry) || typeof entry.text !== 'string') continue;
    const x = Number(entry.x);
    const y = Number(entry.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const item = { x, y, used: false };
    const attached = typeof entry.on === 'string';
    const key = attached ? `${entry.text}@${entry.on}` : entry.text;
    const textKey = `${attached ? 'a' : 'f'}:${entry.text}`;
    if (!exact.has(key)) exact.set(key, []);
    exact.get(key).push(item);
    if (!byText.has(textKey)) byText.set(textKey, []);
    byText.get(textKey).push(item);
  }
  const pending = [];
  const order = placedComments(target)
    .map(([id, comment]) => ({ id, comment, entry: layoutEntry(target, comment) }))
    .sort((a, b) => compareOrder(a.entry.order || [0, 0, 0], b.entry.order || [0, 0, 0]));
  for (const { id, comment, entry } of order) {
    const attached = Boolean(comment.blockId);
    const item = nextUnused(exact.get(entryKey(entry)));
    if (positioned.has(`${target.name}\u0000${id}`)) {
      if (item) item.used = true;
      continue;
    }
    if (item) {
      item.used = true;
      comment.x = item.x;
      comment.y = item.y;
    } else {
      pending.push({ comment, textKey: `${attached ? 'a' : 'f'}:${entry.text}` });
    }
  }
  const pendingCounts = new Map();
  for (const { textKey } of pending) pendingCounts.set(textKey, (pendingCounts.get(textKey) || 0) + 1);
  for (const { comment, textKey } of pending) {
    const candidates = byText.get(textKey);
    if (textKey.startsWith('a:') && (pendingCounts.get(textKey) !== 1 || candidates?.length !== 1)) continue;
    const item = nextUnused(candidates);
    if (!item) continue;
    item.used = true;
    comment.x = item.x;
    comment.y = item.y;
  }
};

export async function writeProjectMetadata({ projectJson, readAsset, vfs, dir }) {
  const diagnostics = [];
  const report = (code, message, extra = {}) =>
    diagnostics.push(diagnostic(code, message, { file: METADATA_FILE, ...extra }));
  const targets = Array.isArray(projectJson.targets) ? projectJson.targets : [];
  const metadata = {};
  const targetKey = metadataKeys(targets);
  const stages = targets.flatMap((t, index) => (t.isStage ? [{ index, layerOrder: t.layerOrder }] : []));
  if (stages.length > 1) metadata.stages = stages;

  const sprites = targets.filter((target) => !target.isStage).map((target) => target.name);
  if (sprites.length > 1) metadata.spriteOrder = sprites;

  const frames = Object.create(null);
  for (const target of targets) {
    const targetFrames = framesOf(target);
    if (targetFrames) frames[targetKey(target)] = targetFrames;
  }
  if (Object.keys(frames).length) metadata.frames = frames;

  const comments = Object.create(null);
  for (const target of targets) {
    const layout = commentLayoutOf(target);
    if (layout) comments[targetKey(target)] = layout;
  }
  if (Object.keys(comments).length) metadata.comments = comments;

  const fonts = await writeFonts({ projectJson, readAsset, vfs, dir, report });
  if (fonts.length) metadata.fonts = fonts;

  const storageByTarget = Object.create(null);
  for (const target of targets) {
    if (isPlainObject(target.extensionStorage)) storageByTarget[targetKey(target)] = target.extensionStorage;
  }
  const extensionStorage = {};
  if (isPlainObject(projectJson.extensionStorage)) extensionStorage.project = projectJson.extensionStorage;
  if (Object.keys(storageByTarget).length) extensionStorage.targets = storageByTarget;
  if (Object.keys(extensionStorage).length) metadata.extensionStorage = extensionStorage;

  if (projectJson.meta && typeof projectJson.meta.origin === 'string') metadata.origin = projectJson.meta.origin;

  if (Object.keys(metadata).length) {
    await vfs.writeFile(`${dir}/${METADATA_FILE}`, `${JSON.stringify(metadata, null, 2)}\n`);
  }
  return { diagnostics, written: Object.keys(metadata).length > 0 };
}

async function readMetadataFile(vfs, dir, report) {
  for (const name of [METADATA_FILE, ...LEGACY_METADATA_FILES]) {
    let data;
    try {
      data = await vfs.readFile(`${dir}/${name}`, 'utf8');
    } catch {
      continue;
    }
    try {
      const json = JSON.parse(String(data));
      if (isPlainObject(json)) return json;
      report('FR313', `${name} is not a JSON object, so it was ignored`, { file: name });
    } catch (e) {
      report('FR313', `${name} could not be read, so it was ignored: ${e.message}`, { file: name });
    }
    return null;
  }
  return null;
}

const sortSprites = (manifest, order) => {
  if (!Array.isArray(order) || !Array.isArray(manifest.targets)) return;
  const rank = new Map(order.map((name, index) => [name, index]));
  const sprites = manifest.targets.filter((target) => !target.isStage);
  const ranked = sprites
    .map((target, index) => ({ target, index, rank: rank.has(target.name) ? rank.get(target.name) : Infinity }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.target);
  let next = 0;
  manifest.targets = manifest.targets.map((target) => (target.isStage ? target : ranked[next++]));
};

function applyMetadata(manifest, metadata, fonts, positioned) {
  const targets = Array.isArray(manifest.targets) ? manifest.targets : [];

  const targetKey = metadataKeys(targets);
  if (fonts.length) manifest.customFonts = fonts;
  else delete manifest.customFonts;

  if (isPlainObject(metadata.frames)) {
    for (const target of targets) {
      if (hasOwn(metadata.frames, targetKey(target))) restoreFrames(target, metadata.frames[targetKey(target)]);
    }
  }

  if (isPlainObject(metadata.comments)) {
    for (const target of targets) {
      if (hasOwn(metadata.comments, targetKey(target))) {
        restoreCommentLayout(target, metadata.comments[targetKey(target)], positioned);
      }
    }
  }

  const extensionStorage = isPlainObject(metadata.extensionStorage) ? metadata.extensionStorage : {};
  if (isPlainObject(extensionStorage.project)) manifest.extensionStorage = extensionStorage.project;
  if (isPlainObject(extensionStorage.targets)) {
    for (const target of targets) {
      const key = targetKey(target);
      const stored = hasOwn(extensionStorage.targets, key) ? extensionStorage.targets[key] : null;
      if (isPlainObject(stored)) target.extensionStorage = stored;
    }
  }

  if (typeof metadata.origin === 'string') {
    if (!isPlainObject(manifest.meta)) manifest.meta = {};
    manifest.meta.origin = metadata.origin;
  }

  sortSprites(manifest, metadata.spriteOrder);
  if (Array.isArray(metadata.stages)) {
    const stages = manifest.targets.filter((t) => t.isStage);
    const ordered = manifest.targets.filter((t) => !t.isStage);
    if (
      stages.length === metadata.stages.length &&
      metadata.stages.every(
        (s, i) =>
          Number.isInteger(s?.index) &&
          s.index >= 0 &&
          s.index < targets.length &&
          (!i || s.index > metadata.stages[i - 1].index)
      )
    ) {
      metadata.stages.forEach(({ index, layerOrder }, i) => {
        if (Number.isFinite(layerOrder)) stages[i].layerOrder = layerOrder;
        ordered.splice(index, 0, stages[i]);
      });
      manifest.targets = ordered;
    }
  }
}

export async function readProjectMetadata({ vfs, dir, manifest, assets, positionedComments = new Set() }) {
  const diagnostics = [];
  const report = (code, message, extra = {}) =>
    diagnostics.push(diagnostic(code, message, { file: METADATA_FILE, ...extra }));
  const metadata = (await readMetadataFile(vfs, dir, report)) || {};
  const fonts = await readFonts({ entries: metadata.fonts, vfs, dir, assets, report });
  applyMetadata(manifest, metadata, fonts, positionedComments);
  return { diagnostics };
}
