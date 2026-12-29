import { ALIAS_TABLES, closestMatch, makeCall, menuValueNode } from './parse.js';
import { KNOWN_OPCODES } from './knownOpcodes.js';

const { REPORTER_NULLARY, REPORTER_FIELD } = ALIAS_TABLES;

const KEY_WORDS = { up: 'up arrow', down: 'down arrow', left: 'left arrow', right: 'right arrow' };
const NAMED_KEYS = new Set(['space', 'enter', 'any', 'backspace', 'delete', 'shift', 'caps lock', 'control', 'escape']);

const MENU_SLOTS = {
  motion_goto: ['TO', 'motion_goto_menu', 'sprites', { mouse: '_mouse_', random: '_random_' }],
  motion_glideto: ['TO', 'motion_glideto_menu', 'sprites', { mouse: '_mouse_', random: '_random_' }],
  motion_pointtowards: ['TOWARDS', 'motion_pointtowards_menu', 'sprites', { mouse: '_mouse_', random: '_random_' }],
  sensing_touchingobject: [
    'TOUCHINGOBJECTMENU',
    'sensing_touchingobjectmenu',
    'sprites',
    { mouse: '_mouse_', edge: '_edge_' },
  ],
  sensing_distanceto: ['DISTANCETOMENU', 'sensing_distancetomenu', 'sprites', { mouse: '_mouse_' }],
  control_create_clone_of: ['CLONE_OPTION', 'control_create_clone_of_menu', 'sprites', { myself: '_myself_' }],
  sensing_keypressed: ['KEY_OPTION', 'sensing_keyoptions', 'keys', KEY_WORDS],
  looks_switchcostumeto: ['COSTUME', 'looks_costume', 'costumes', {}],
  looks_switchbackdropto: ['BACKDROP', 'looks_backdrops', 'backdrops', {}],
  looks_switchbackdroptoandwait: ['BACKDROP', 'looks_backdrops', 'backdrops', {}],
  sound_play: ['SOUND_MENU', 'sound_sounds_menu', 'sounds', {}],
  sound_playuntildone: ['SOUND_MENU', 'sound_sounds_menu', 'sounds', {}],
};

const SPRITE_PROPERTY_SETTERS = {
  x: { '=': 'setX', '+=': 'changeX' },
  y: { '=': 'setY', '+=': 'changeY' },
  size: { '=': 'setSize', '+=': 'changeSize' },
  volume: { '=': 'setVolume', '+=': 'changeVolume' },
  direction: { '=': 'point', '+=': 'turn' },
};

export const BLOCK_FUNCTION_NAMES = [
  ...Object.keys(REPORTER_NULLARY),
  ...Object.keys(REPORTER_FIELD),
  ...Object.keys(ALIAS_TABLES.REPORTER_MENU_SUGAR),
  ...Object.keys(ALIAS_TABLES.REPORTER_FUNC_SUGAR),
  ...Object.keys(ALIAS_TABLES.REPORTER_CASE_SUGAR),
  ...Object.keys(ALIAS_TABLES.FUNC_SUGAR),
];

const ASSIGNING_OPCODES = new Set(['data_setvariableto', 'data_changevariableby', 'control_for_each']);

function fieldNode(node, key) {
  return (node.args || []).find((a) => a.kind === 'keyed' && a.sep === 'field' && a.key === key)?.value ?? null;
}

function eachChild(node, onValue, onStatement) {
  if (node.type === 'localDecl') return onValue(node.value, (v) => (node.value = v));
  for (const st of node.body || []) onStatement(st);
  for (const arg of node.args || []) {
    if (arg.kind === 'branch') for (const st of arg.body || []) onStatement(st);
    else if (arg.sep !== 'field') onValue(arg.value, (v) => (arg.value = v), arg);
  }
}

function namesInScript(calls) {
  const own = new Set();
  const assigned = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'localDecl') own.add(node.name);
    for (const param of node.params || []) own.add(param.ident);
    if (node.listIteration) {
      assigned.add(node.listIteration.valueName);
      assigned.add(node.listIteration.indexName);
    }
    const variable = ASSIGNING_OPCODES.has(node.callee?.name) ? fieldNode(node, 'VARIABLE') : null;
    if (variable?.type === 'ident') assigned.add(variable.name);
    eachChild(node, () => {}, visit);
  };
  for (const node of calls || []) visit(node);
  return { own, assigned };
}

export function assignedVariables(scripts) {
  const out = new Set();
  for (const calls of scripts) {
    const { own, assigned } = namesInScript(calls);
    for (const name of assigned) if (!own.has(name)) out.add(name);
  }
  return out;
}

export function ownNames(calls) {
  return namesInScript(calls).own;
}

function reporterCall(name) {
  if (Object.hasOwn(REPORTER_NULLARY, name)) return makeCall(REPORTER_NULLARY[name], []);
  if (!Object.hasOwn(REPORTER_FIELD, name)) return null;
  const [opcode, field, value] = REPORTER_FIELD[name];
  return makeCall(opcode, [{ kind: 'keyed', sep: 'field', key: field, value: { type: 'array', value: [value] } }]);
}

function menuValue(name, kind, words, assets) {
  if (Object.hasOwn(words, name)) return words[name];
  if (kind === 'keys') return name.length === 1 || NAMED_KEYS.has(name) ? name : null;
  return assets?.[kind]?.has(name) ? name : null;
}

export function resolveNames(calls, { isDeclared, isCustomBlock, assets }) {
  const visitValue = (v, replace, slot = null) => {
    if (!v || typeof v !== 'object') return;
    if (v.type === 'obscured') {
      visitValue(v.active, (next) => (v.active = next), slot);
      return;
    }
    if (v.type === 'call') {
      visitCall(v.value);
      return;
    }
    if (v.type !== 'ident' || isDeclared(v.name)) return;
    const [, menuOpcode, kind, words] = slot || [];
    const option = slot ? menuValue(v.name, kind, words, assets) : null;
    if (option != null) {
      replace(menuValueNode(menuOpcode, option));
      return;
    }
    const reporter = reporterCall(v.name);
    if (!reporter) return;
    if (v.span) reporter.span = v.span;
    replace({ type: 'call', value: reporter });
  };
  const visitCall = (node) => {
    if (!node || typeof node !== 'object') return;
    const callee = node.callee;
    if (!node.isHat && callee?.type === 'opcode' && !KNOWN_OPCODES.has(callee.name) && isCustomBlock(callee.name)) {
      node.callee = { type: 'procedureCall', name: callee.name, line: callee.line };
    }
    const slot = Object.hasOwn(MENU_SLOTS, callee?.name ?? '') ? MENU_SLOTS[callee.name] : null;
    eachChild(node, (v, replace, arg) => visitValue(v, replace, slot && arg?.key === slot[0] ? slot : null), visitCall);
  };
  for (const node of calls || []) visitCall(node);
}

function isWordyText(v) {
  return v?.type === 'string' && v.value.trim() !== '' && Number.isNaN(Number(v.value));
}

function textInAddition(node) {
  const operators = [];
  let text = null;
  const spine = [];
  for (let at = node; at?.callee?.name === 'operator_add' && at.infix; ) {
    spine.unshift(at);
    const left = at.args[0].value;
    at = left?.type === 'call' && !left.value.inParens ? left.value : null;
  }
  for (const add of spine) {
    const wordy = add.args.map((a) => a.value).find(isWordyText);
    text = text ?? wordy?.value ?? null;
    if (text != null) operators.push(add.infix.at);
  }
  return { operators, text, spine };
}

function checkAddition(node, seen, report) {
  if (node.callee?.name !== 'operator_add' || !node.infix || seen.has(node)) return;
  const { operators, text, spine } = textInAddition(node);
  for (const add of spine) seen.add(add);
  if (text == null) return;
  report('FR231', `'+' only adds numbers, so the text ${JSON.stringify(text)} counts as 0 here`, {
    span: node.span,
    hint: 'use ++ to join text: "score: " ++ score',
    fixTitle: 'Join the text with ++',
    edits: operators.map((at) => [at, at + 1, '++']),
  });
}

export function assignsSpriteProperty(node) {
  return !!node.assignment && Object.hasOwn(SPRITE_PROPERTY_SETTERS, fieldNode(node, 'VARIABLE')?.name ?? '');
}

function checkAssignment(node, isDeclared, report) {
  const name = fieldNode(node, 'VARIABLE')?.name;
  if (!assignsSpriteProperty(node) || isDeclared(name)) return;
  const { op, nameFrom, valueFrom } = node.assignment;
  const setter = SPRITE_PROPERTY_SETTERS[name][op];
  report('FR232', `this makes a new variable called '${name}' and does not change the sprite`, {
    span: node.span,
    hint: `to change the sprite's ${name}, write ${setter} ...; to keep the variable, declare it with var ${name} = 0;`,
    fixTitle: `Change to ${setter}`,
    edits: [[nameFrom, valueFrom, `${setter} `]],
  });
}

function checkPropertyPhrase(node, isDeclared, report) {
  const name = node.propertyPhrase;
  if (!name || !isDeclared(name)) return;
  report('FR232', `this changes the sprite's ${name}, not your variable '${name}'`, {
    span: node.span,
    hint: `to change the variable, write ${name} = ...; or ${name} += ...;`,
  });
}

function checkSpriteMenu(node, { assets, checksSprites = true }, report) {
  const slot = Object.hasOwn(MENU_SLOTS, node.callee?.name ?? '') ? MENU_SLOTS[node.callee.name] : null;
  if (!slot || slot[2] !== 'sprites') return;
  const [key, menuOpcode, , words] = slot;
  const menu = node.args.find((a) => a.key === key)?.value;
  if (menu?.type !== 'call' || menu.value.callee?.name !== menuOpcode) return;
  const value = menu.value.args[0]?.value;
  const name = value?.type === 'string' ? value.value : null;
  if (name == null || assets?.sprites?.has(name) || Object.values(words).includes(name) || name === '_stage_') return;
  const { textSpan } = menu.value;
  if (Object.hasOwn(words, name)) {
    report('FR207', `${JSON.stringify(name)} in quotes means a sprite with that name`, {
      span: textSpan || node.span,
      severity: 'warning',
      hint: `write ${name} without quotes`,
      fixTitle: `Change to ${name}`,
      edits: textSpan && [[textSpan[0], textSpan[1], name]],
    });
    return;
  }
  if (!assets?.sprites || !checksSprites) return;
  const near = closestMatch(name, [...assets.sprites], 3);
  report(
    'FR207',
    `there is no sprite ${JSON.stringify(name)}${near ? ` - did you mean ${JSON.stringify(near)}?` : ''}`,
    {
      span: textSpan || node.span,
      severity: 'warning',
      hint: `sprites: ${[...assets.sprites]
        .slice(0, 20)
        .map((n) => JSON.stringify(n))
        .join(', ')}`,
      fixTitle: near && `Change to ${JSON.stringify(near)}`,
      edits: near && textSpan && [[textSpan[0], textSpan[1], JSON.stringify(near)]],
    }
  );
}

export function findMisreadCode(calls, env, report) {
  const { isDeclared } = env;
  const seen = new Set();
  const visitValue = (v) => {
    if (v?.type === 'call') visitCall(v.value);
    if (v?.type === 'obscured') visitValue(v.active);
  };
  const visitCall = (node) => {
    if (!node || typeof node !== 'object') return;
    checkAddition(node, seen, report);
    checkAssignment(node, isDeclared, report);
    checkPropertyPhrase(node, isDeclared, report);
    checkSpriteMenu(node, env, report);
    eachChild(node, visitValue, visitCall);
  };
  for (const node of calls || []) visitCall(node);
}
