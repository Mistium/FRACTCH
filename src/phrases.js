const SIMPLE_PHRASES = [
  ['go to front layer', 'go_front'],
  ['go to back layer', 'go_back'],
  ['go to random position', 'goto_random'],
  ['go to mouse pointer', 'goto_mouse'],
  ['next costume', 'next_costume'],
  ['next backdrop', 'next_backdrop'],
  ['clear graphic effects', 'clear_effects'],
  ['clear sound effects', 'clear_sound_effects'],
  ['stop all sounds', 'stop_all_sounds'],
  ['delete this clone', 'delete_clone'],
  ['create clone of myself', 'clone_myself'],
  ['reset timer', 'reset_timer'],
  ['erase all', 'pen_clear'],
  ['pen up', 'pen_up'],
  ['pen down', 'pen_down'],
];

const VALUE_PHRASES = [
  ['go to', 'goto'],
  ['go forward', 'go_forward', 'layers'],
  ['go backward', 'go_backward', 'layers'],
  ['turn right', 'turn', 'degrees'],
  ['turn left', 'turn_left', 'degrees'],
  ['point in direction', 'point'],
  ['point towards', 'point_towards'],
  ['switch costume to', 'costume'],
  ['switch backdrop to', 'backdrop'],
  ['start sound', 'play_sound'],
  ['create clone of', 'clone'],
  ['set x to', 'set_x'],
  ['set y to', 'set_y'],
  ['set size to', 'set_size'],
  ['set volume to', 'set_volume'],
  ['set pen color to', 'set_pen_color'],
  ['set pen size to', 'set_pen_size'],
  ['change x by', 'change_x'],
  ['change y by', 'change_y'],
  ['change size by', 'change_size'],
  ['change volume by', 'change_volume'],
  ['change pen size by', 'change_pen_size'],
  ['show variable', 'show_variable'],
  ['hide variable', 'hide_variable'],
];

const LIST_OPCODES = {
  add: 'data_addtolist',
  delete: 'data_deleteoflist',
  clear: 'data_deletealloflist',
  insert: 'data_insertatlist',
  replace: 'data_replaceitemoflist',
};

const STOP_PHRASES = [
  ['other scripts in this sprite', 'other scripts in sprite'],
  ['other scripts in sprite', 'other scripts in sprite'],
  ['this script', 'this script'],
];

const byFirstWord = (phrases) => {
  const out = new Map();
  for (const [text, ...rest] of phrases) {
    const [first, ...words] = text.split(' ');
    if (!out.has(first)) out.set(first, []);
    out.get(first).push([words, ...rest]);
  }
  return out;
};

const SIMPLE_BY_WORD = byFirstWord(SIMPLE_PHRASES);
const VALUE_BY_WORD = byFirstWord(VALUE_PHRASES);

export const PHRASE_WORDS = new Set([
  ...SIMPLE_BY_WORD.keys(),
  ...VALUE_BY_WORD.keys(),
  ...Object.keys(LIST_OPCODES),
  'play',
  'stop',
  'set',
  'change',
  'let',
  'const',
]);

const PROPERTY_PHRASES = new Set(['set_x', 'set_y', 'set_size', 'set_volume']);
PROPERTY_PHRASES.add('change_x').add('change_y').add('change_size').add('change_volume');

function simplePhrase(p, word) {
  for (const [words, keyword] of SIMPLE_BY_WORD.get(word) || []) {
    if (p.takeWords(words, () => p.atStatementEnd())) return p.parseKeywordStatement(keyword);
  }
  return null;
}

function valuePhrase(p, word) {
  for (const [words, keyword, unit] of VALUE_BY_WORD.get(word) || []) {
    if (!p.takeWords(words, () => p.atValueStart() && !(keyword.startsWith('turn') && p.peekSameLine() === '-')))
      continue;
    if (unit) p.unitWords = [unit, unit.replace(/s$/, '')];
    const node = p.parseKeywordStatement(keyword);
    if (PROPERTY_PHRASES.has(keyword)) node.propertyPhrase = words[0];
    return node;
  }
  return null;
}

function playPhrase(p) {
  if (!p.takeWords(['sound'], () => p.atValueStart())) return null;
  const sound = p.parseInputValue();
  const untilDone = p.takeWords(['until', 'done']);
  p.tryChar(';');
  return p.menuStatement(untilDone ? 'play_sound_until_done' : 'play_sound', sound);
}

function stopPhrase(p) {
  for (const [text, option] of STOP_PHRASES) {
    if (!p.takeWords(text.split(' '))) continue;
    p.tryChar(';');
    return p.fieldStatement('control_stop', 'STOP_OPTION', option);
  }
  if (p.atStatementEnd()) {
    p.fail(
      "'stop' needs to know what to stop",
      'write stop all; or stop this script; or stop other scripts in sprite;'
    );
  }
  return null;
}

function variableOrEffectPhrase(p, word) {
  const start = p.snapshot();
  const joiner = word === 'set' ? 'to' : 'by';
  if (!p.atValueStart()) return null;
  const quoted = p.peekSameLine() === '"';
  const name = quoted ? p.parseStringLiteral() : p.tryIdentifier();
  if (name == null) return null;
  if (!quoted && p.takeWords(['effect', joiner])) {
    const value = p.parseInputValue();
    p.tryChar(';');
    return p.effectStatement(word, name, value);
  }
  if (!p.takeWords([joiner])) {
    p.restore(start);
    return null;
  }
  const value = p.parseInputValue();
  p.tryChar(';');
  return p.variableStatement(word, name, quoted, value);
}

function listPhrase(p, word) {
  if (!p.atValueStart() || p.isCallWithoutWord({ add: 'to', delete: 'of', insert: 'at' }[word])) return null;
  const opcode = LIST_OPCODES[word];
  if (word === 'add') {
    const item = p.parseInputValue();
    p.needWord('to', 'add "sword" to inventory;');
    return p.listStatement(opcode, { ITEM: item });
  }
  if (word === 'delete') {
    if (p.takeWords(['all', 'of'])) return p.listStatement(LIST_OPCODES.clear, {});
    const index = p.parseInputValue();
    p.needWord('of', 'delete 1 of inventory;');
    return p.listStatement(opcode, { INDEX: index });
  }
  if (word === 'insert') {
    const item = p.parseInputValue();
    p.needWord('at', 'insert "sword" at 1 of inventory;');
    const index = p.parseInputValue();
    p.needWord('of', 'insert "sword" at 1 of inventory;');
    return p.listStatement(opcode, { INDEX: index, ITEM: item });
  }
  if (word === 'replace' && p.takeWords(['item'])) {
    const index = p.parseInputValue();
    p.needWord('of', 'replace item 1 of inventory with "shield";');
    const list = p.parseListName();
    p.needWord('with', 'replace item 1 of inventory with "shield";');
    const item = p.parseInputValue();
    return p.listStatement(opcode, { INDEX: index, ITEM: item }, list);
  }
  return null;
}

function localPhrase(p, word) {
  const start = p.snapshot();
  if (!p.atValueStart()) return null;
  const name = p.tryIdentifier();
  p.skipWS();
  if (name == null || p.peek() !== '=' || p.peek(1) === '=') {
    p.restore(start);
    return null;
  }
  if (word === 'const') p.fail("'const' does not exist in fractch", `write local ${name} = ...;`);
  p.i++;
  const value = p.parseInputValue();
  p.tryChar(';');
  return { type: 'localDecl', name, value };
}

export function parsePhrase(p, word) {
  if (word === 'let' || word === 'const') return localPhrase(p, word);
  const known = simplePhrase(p, word) || valuePhrase(p, word);
  if (known) return known;
  if (word === 'play') return playPhrase(p);
  if (word === 'stop') return stopPhrase(p);
  if (word === 'set' || word === 'change') return variableOrEffectPhrase(p, word);
  if (LIST_OPCODES[word] && word !== 'clear') return listPhrase(p, word);
  return null;
}
