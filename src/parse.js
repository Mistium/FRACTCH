import { isBooleanInput, isHiddenShadowOpcode } from './shadowDefaults.js';
import { HAT_OPCODES, KNOWN_OPCODES } from './knownOpcodes.js';
import { STDLIB_METHODS } from './stdlib/index.js';
import { PHRASE_WORDS, parsePhrase } from './phrases.js';

function snakeToCamel(s) {
  return s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}
const camelToSnakeCache = new Map();
function camelToSnake(s) {
  let v = camelToSnakeCache.get(s);
  if (v === undefined) {
    v = s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
    camelToSnakeCache.set(s, v);
  }
  return v;
}
function setWithCamel(list) {
  const out = new Set();
  for (const k of list) {
    out.add(k);
    const c = snakeToCamel(k);
    if (c !== k) out.add(c);
  }
  return out;
}

const STATEMENT_KEYWORDS = setWithCamel([
  'def',
  'if',
  'every',
  'forever',
  'switch',
  'case',
  'default',
  'repeat',
  'until',
  'while',
  'wait',
  'wait_until',
  'stop',
  'return',
  'broadcast',
  'broadcast_wait',
  'vars',
  'js',
  'dangling_next',
  'when',
  'script',
  'lists',
  'local',
  'sound',
  'use',
  'var',
  'cloud',
  'sprite',
  'stage',
  'watch',
  'comment',
  'platform',
  'say',
  'think',
  'ask',
  'show',
  'hide',
  'move',
  'turn',
  'turn_left',
  'goto',
  'glide',
  'gotoXY',
  'glideXY',
  'changeXY',
  'glide_to',
  'goto_mouse',
  'goto_random',
  'glide_to_mouse',
  'glide_to_random',
  'point',
  'point_towards',
  'point_towards_mouse',
  'point_towards_random',
  'point_towards_xy',
  'point_towards_xyfrom',
  'pointTowardsXY',
  'pointTowardsXYFrom',
  'set_x',
  'set_y',
  'change_x',
  'change_y',
  'set_size',
  'change_size',
  'break',
  'for',
  'set_effect',
  'change_effect',
  'clear_effects',
  'if_on_edge_bounce',
  'set_rotation_style',
  'costume',
  'next_costume',
  'backdrop',
  'next_backdrop',
  'clone',
  'clone_myself',
  'delete_clone',
  'go_front',
  'go_back',
  'go_forward',
  'go_backward',
  'play_sound',
  'play_sound_until_done',
  'stop_all_sounds',
  'clear_sound_effects',
  'change_sound_effect',
  'set_sound_effect',
  'change_volume',
  'set_volume',
  'set_drag_mode',
  'show_variable',
  'hide_variable',
  'reset_timer',
  'pen_up',
  'pen_down',
  'pen_clear',
  'stamp',
  'set_pen_color',
  'set_pen_size',
  'change_pen_size',
  'backdrop_and_wait',
]);

const SIMPLE_ALIASES = {
  show: 'looks_show',
  hide: 'looks_hide',
  next_costume: 'looks_nextcostume',
  next_backdrop: 'looks_nextbackdrop',
  clear_effects: 'looks_cleargraphiceffects',
  break: 'control_break',
  delete_clone: 'control_delete_this_clone',
  reset_timer: 'sensing_resettimer',
  if_on_edge_bounce: 'motion_ifonedgebounce',
  stop_all_sounds: 'sound_stopallsounds',
  clear_sound_effects: 'sound_cleareffects',
  pen_up: 'pen_penUp',
  pen_down: 'pen_penDown',
  pen_clear: 'pen_clear',
  stamp: 'pen_stamp',
};

const UNARY_ALIASES = {
  say: ['looks_say', 'MESSAGE'],
  think: ['looks_think', 'MESSAGE'],
  ask: ['sensing_askandwait', 'QUESTION'],
  move: ['motion_movesteps', 'STEPS'],
  turn: ['motion_turnright', 'DEGREES'],
  turn_left: ['motion_turnleft', 'DEGREES'],
  point: ['motion_pointindirection', 'DIRECTION'],
  set_x: ['motion_setx', 'X'],
  set_y: ['motion_sety', 'Y'],
  change_x: ['motion_changexby', 'DX'],
  change_y: ['motion_changeyby', 'DY'],
  set_size: ['looks_setsizeto', 'SIZE'],
  change_size: ['looks_changesizeby', 'CHANGE'],
  change_volume: ['sound_changevolumeby', 'VOLUME'],
  set_volume: ['sound_setvolumeto', 'VOLUME'],
  set_pen_color: ['pen_setPenColorToColor', 'COLOR'],
  set_pen_size: ['pen_setPenSizeTo', 'SIZE'],
  change_pen_size: ['pen_changePenSizeBy', 'SIZE'],
};

const FIELD_ALIASES = {
  go_front: ['looks_gotofrontback', 'FRONT_BACK', 'front'],
  go_back: ['looks_gotofrontback', 'FRONT_BACK', 'back'],
};

const UNARY_FIELD_ALIASES = {
  go_forward: ['looks_goforwardbackwardlayers', 'NUM', 'FORWARD_BACKWARD', 'forward'],
  go_backward: ['looks_goforwardbackwardlayers', 'NUM', 'FORWARD_BACKWARD', 'backward'],
};

const MENU_ALIASES = {
  costume: ['looks_switchcostumeto', 'COSTUME', 'looks_costume'],
  backdrop: ['looks_switchbackdropto', 'BACKDROP', 'looks_backdrops'],
  backdrop_and_wait: ['looks_switchbackdroptoandwait', 'BACKDROP', 'looks_backdrops'],
  clone: ['control_create_clone_of', 'CLONE_OPTION', 'control_create_clone_of_menu'],
  point_towards: ['motion_pointtowards', 'TOWARDS', 'motion_pointtowards_menu'],
  play_sound: ['sound_play', 'SOUND_MENU', 'sound_sounds_menu'],
  play_sound_until_done: ['sound_playuntildone', 'SOUND_MENU', 'sound_sounds_menu'],
};

const SPRITE_PROPS = {
  x: 'x position',
  y: 'y position',
  direction: 'direction',
  size: 'size',
  volume: 'volume',
  costume_number: 'costume #',
  costume_name: 'costume name',
  backdrop_number: 'backdrop #',
  backdrop_name: 'backdrop name',
};

const FUNC_SUGAR = {
  length: ['operator_length', ['STRING']],
  letter: ['operator_letter_of', ['LETTER', 'STRING']],
  random: ['operator_random', ['FROM', 'TO']],
  contains: ['operator_contains', ['STRING1', 'STRING2']],
  clamp: ['operator_clamp', ['NUM', 'MIN', 'MAX']],
};

const LIST_CMD_FN = {
  append: ['data_addtolist', ['ITEM']],
  delete: ['data_deleteoflist', ['INDEX']],
  insert: ['data_insertatlist', ['INDEX', 'ITEM']],
  replace: ['data_replaceitemoflist', ['INDEX', 'ITEM']],
  set: ['data_replaceitemoflist', ['INDEX', 'ITEM']],
  clear: ['data_deletealloflist', []],
  showList: ['data_showlist', []],
  hideList: ['data_hidelist', []],
};
const LIST_RPT_FN = {
  get: ['data_itemoflist', ['INDEX']],
  item: ['data_itemoflist', ['INDEX']],
  indexOf: ['data_itemnumoflist', ['ITEM']],
  hasItem: ['data_listcontainsitem', ['ITEM']],
};

const UNARY_SUGAR = new Set([
  'round',
  'not',
  'abs',
  'floor',
  'ceiling',
  'sqrt',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'ln',
  'log',
  'exp',
  'exp10',
]);
const MATHOP_NAME = { exp: 'e ^', exp10: '10 ^' };

const REPORTER_NULLARY = {
  pi: 'operator_pi',
  newline: 'operator_newline',
  xPosition: 'motion_xposition',
  yPosition: 'motion_yposition',
  direction: 'motion_direction',
  size: 'looks_size',
  volume: 'sound_volume',
  costumes: 'looks_costumes',
  answer: 'sensing_answer',
  timer: 'sensing_timer',
  loudness: 'sensing_loudness',
  mouseX: 'sensing_mousex',
  mouseY: 'sensing_mousey',
  mouseDown: 'sensing_mousedown',
  username: 'sensing_username',
  daysSince2000: 'sensing_dayssince2000',
  stageWidth: 'sensing_stagewidth',
  stageHeight: 'sensing_stageheight',
  online: 'sensing_online',
  userId: 'sensing_userid',
};
const REPORTER_FIELD = {
  costumeNumber: ['looks_costumenumbername', 'NUMBER_NAME', 'number'],
  costumeName: ['looks_costumenumbername', 'NUMBER_NAME', 'name'],
  backdropNumber: ['looks_backdropnumbername', 'NUMBER_NAME', 'number'],
  backdropName: ['looks_backdropnumbername', 'NUMBER_NAME', 'name'],
  currentYear: ['sensing_current', 'CURRENTMENU', 'YEAR'],
  currentMonth: ['sensing_current', 'CURRENTMENU', 'MONTH'],
  currentDate: ['sensing_current', 'CURRENTMENU', 'DATE'],
  currentDayOfWeek: ['sensing_current', 'CURRENTMENU', 'DAYOFWEEK'],
  currentHour: ['sensing_current', 'CURRENTMENU', 'HOUR'],
  currentMinute: ['sensing_current', 'CURRENTMENU', 'MINUTE'],
  currentSecond: ['sensing_current', 'CURRENTMENU', 'SECOND'],
};
const REPORTER_MENU_SUGAR = {
  touching: ['sensing_touchingobject', 'TOUCHINGOBJECTMENU', 'sensing_touchingobjectmenu', null],
  touchingMouse: ['sensing_touchingobject', 'TOUCHINGOBJECTMENU', 'sensing_touchingobjectmenu', '_mouse_'],
  touchingEdge: ['sensing_touchingobject', 'TOUCHINGOBJECTMENU', 'sensing_touchingobjectmenu', '_edge_'],
  distanceTo: ['sensing_distanceto', 'DISTANCETOMENU', 'sensing_distancetomenu', null],
  distanceToMouse: ['sensing_distanceto', 'DISTANCETOMENU', 'sensing_distancetomenu', '_mouse_'],
  keyPressed: ['sensing_keypressed', 'KEY_OPTION', 'sensing_keyoptions', null],
};
const REPORTER_FUNC_SUGAR = {
  touchingColor: ['sensing_touchingcolor', ['COLOR']],
  colorTouchingColor: ['sensing_coloristouchingcolor', ['COLOR', 'COLOR2']],
  trim: ['operator_trim', ['STRING']],
  letters: ['operator_letters_of', ['STRING', 'LETTER1', 'LETTER2']],
  replaceText: ['operator_replace', ['STRING', 'SUBSTRING', 'REPLACE']],
  positionOf: ['operator_index_of', ['STRING', 'SUBSTRING']],
  repeatText: ['operator_repeat', ['STRING', 'REPEAT']],
};
const REPORTER_CASE_SUGAR = { upper: 'uppercase', lower: 'lowercase' };

const HIDDEN_VALUE_TYPES = new Set(['string', 'number', 'json', 'broadcast', 'call']);
const VISIBLE_LITERAL_TYPES = new Set(['string', 'number', 'json', 'null', 'broadcast']);

function isShadowBlockCall(call) {
  const callee = call?.callee;
  if (callee?.type === 'identOrMethod') return isHiddenShadowOpcode(`${callee.ident}_${callee.method}`);
  return callee?.type === 'opcode' && isHiddenShadowOpcode(callee.name);
}

function findHiddenInBooleanSlot(node) {
  const visitValue = (v) => {
    if (!v || typeof v !== 'object') return null;
    if (v.type === 'call') return visitCall(v.value);
    if (v.type === 'obscured') return visitValue(v.active) || visitValue(v.shadow);
    return null;
  };
  const visitCall = (call) => {
    if (!call || typeof call !== 'object') return null;
    if (call.type === 'localDecl') return visitValue(call.value);
    for (const a of call.args || []) {
      if (a.kind === 'branch') continue;
      const slot = a.kind === 'keyed' && call.callee?.type === 'opcode' && isBooleanInput(call.callee.name, a.key);
      if (slot && a.value?.type === 'obscured') return a.value;
      const found = visitValue(a.value);
      if (found) return found;
    }
    return null;
  };
  return visitCall(node);
}

const BRANCH_LABEL = /^(SUBSTACK[A-Za-z0-9_]*)[ \t]*(?=\{)/;

const BRANCH_SUBSTACK_OPCODES = new Set([
  'control_forever',
  'control_switch',
  'control_case',
  'control_case_fallthrough',
  'control_default',
  'control_repeat',
  'control_repeat_until',
  'control_while',
]);

const BINARY_OPS = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 3,
  '>': 3,
  '<=': 3,
  '>=': 3,
  '..': 4,
  '++': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
  '%': 6,
};
const WORD_OPS = { and: '&&', or: '||' };
const COMPARISON_PREC = 3;
const TIME_UNITS = ['seconds', 'second', 'secs', 'sec'];
const TWO_CHAR_OPS = new Set(['==', '!=', '<=', '>=', '&&', '||', '..', '++']);
const ONE_CHAR_OPS = new Set(['+', '-', '*', '/', '%', '<', '>']);

const LEGACY_FIELD_KEYS = new Set([
  'AND_WAIT',
  'ATTRIBUTE',
  'AXIS',
  'BROADCAST_OPTION',
  'BUTTONS',
  'C',
  'CLONE_OPTION',
  'COMPRESSIONTYPES',
  'CONTROL',
  'DISTANCETOMENU',
  'DRAG_MODE',
  'EFFECT',
  'EFFECTGETMENU',
  'EFFECTMENU',
  'EFFECTS',
  'EXPORT',
  'FILETYPE',
  'FILE_INFO',
  'FILTER',
  'FROM',
  'IMG_ATTS',
  'INDICES',
  'INFO',
  'KEYS',
  'KEY_OPTION',
  'LIST',
  'LOOP',
  'METHODS',
  'MIPMAPPING',
  'ON_OFF',
  'OPERATOR',
  'PAUSE_UNPAUSE',
  'PROP',
  'PROPERTY',
  'REMOVE',
  'RENDERMODE',
  'RGBMenu',
  'SRCLIST',
  'STOP_OPTION',
  'Stype',
  'TO',
  'TOUCHINGOBJECTMENU',
  'TRANSFORM',
  'TYPE',
  'Time',
  'U',
  'V',
  'VALUE',
  'VARIABLE',
  'VIDEO_STATE',
  'WRAP',
  'W_H',
  'X',
  'Y',
  'Z',
  'blending',
  'clearLayers',
  'colorParam',
  'compressionLevel',
  'culling',
  'cursors',
  'depthTest',
  'enabled',
  'encoding',
  'fileType',
  'getFileType',
  'get_list',
  'keys',
  'matComponent',
  'mic',
  'mouseButton',
  'mouseButtons',
  'onOff',
  'powersOfTwo',
  'primitives',
  'props',
  'skinAttributes',
  'soundProperties',
  'state',
  'string_types',
  'targetMenu',
  'targets',
  'types',
  'uniformTypes',
  'wait',
  'writeFileType',
  'zipFileType',
  'mutation',
]);

const IMPLICIT_TOP_TYPES = new Set(['call', 'localDecl', 'danglingNext']);
const TOP_LEVEL_ONLY_TYPES = new Set([
  'useDecl',
  'importDecl',
  'varDecl',
  'watchDecl',
  'platformDecl',
  'spriteDecl',
  'assetDecl',
  'procDef',
  'whenScript',
  'chainScript',
  'lockedScript',
  'regionDecl',
]);
const RECOVERY_HAT_WORDS = new Set(['when', 'def', 'script', 'region', 'locked']);
const RECOVERY_STOP_WORDS = new Set([
  'when',
  'def',
  'script',
  'region',
  'locked',
  'var',
  'cloud',
  'import',
  'watch',
  'use',
  'sprite',
  'stage',
  'platform',
]);

const NON_ATTACHABLE_TOP = new Set([
  'useDecl',
  'importDecl',
  'varDecl',
  'watchDecl',
  'commentDecl',
  'platformDecl',
  'spriteDecl',
  'assetDecl',
  'regionDecl',
  'lockedScript',
]);

function mergeLeadingComments(stmts, blankLineBetween) {
  const out = [];
  for (let i = 0; i < stmts.length; i++) {
    const st = stmts[i];
    if (st.type === 'commentDecl' && st.fromLineComment) {
      if (st.anchor === 'next') {
        let j = i + 1;
        while (j < stmts.length && stmts[j].type === 'commentDecl') j++;
        const target = stmts[j];
        const detached = target?.span && st.span && blankLineBetween(st.span[1], target.span[0]);
        if (target && !detached && !NON_ATTACHABLE_TOP.has(target.type)) {
          (target.leadingComments || (target.leadingComments = [])).push(st);
          continue;
        }
      } else {
        let k = out.length - 1;
        while (k >= 0 && out[k].type === 'commentDecl') k--;
        const target = out[k];
        if (target && !NON_ATTACHABLE_TOP.has(target.type)) {
          (target.trailingComments || (target.trailingComments = [])).push(st);
          continue;
        }
      }
    }
    out.push(st);
  }
  return out;
}

function withComments(st, ...calls) {
  return [...(st.leadingComments || []), ...calls, ...(st.trailingComments || [])];
}

export function parseFractch(content, { attachLineComments = true } = {}) {
  const text = stripHeader(content);
  const parser = new Parser(text, { attachLineComments });
  const stmts = mergeLeadingComments(parser.parseStatementList(false), (a, b) => parser.blankLineBetween(a, b));
  const assets = { costumes: [], sounds: [] };

  const scripts = [];
  const lockedScripts = [];
  const regions = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.calls.length) scripts.push(cur);
    cur = null;
  };
  const uses = [];
  const imports = [];
  const importDecls = [];
  const importNamespaces = {};
  const varDecls = [];
  const watches = [];
  const comments = [];
  let platform = null;
  let spriteProps = null;
  const spriteDecls = [];
  const scriptSpan = (st) => {
    const lead = st.leadingComments?.[0]?.span;
    const own = st.span || [0, 0];
    return lead ? [Math.min(lead[0], own[0]), own[1]] : own;
  };
  const visit = (list, region) => {
    for (const st of list) {
      if (st.type === 'useDecl') {
        uses.push(st);
        spriteDecls.push(st);
      } else if (st.type === 'importDecl') {
        imports.push(st.id);
        importDecls.push(st);
        importNamespaces[st.alias || String(st.id).split('/').pop()] = st.id;
      } else if (st.type === 'varDecl') {
        varDecls.push(st);
      } else if (st.type === 'watchDecl') {
        watches.push(st);
      } else if (st.type === 'commentDecl') {
        comments.push(region ? { ...st, region } : st);
      } else if (st.type === 'platformDecl') {
        platform = st;
        spriteDecls.push(st);
      } else if (st.type === 'spriteDecl') {
        spriteProps = { ...(spriteProps || {}), ...st.props };
        spriteDecls.push(st);
      } else if (st.type === 'assetDecl') {
        if (st.kind === 'costume') assets.costumes.push(st.value);
        else if (st.kind === 'sound') assets.sounds.push(st.value);
        spriteDecls.push(st);
      } else if (st.type === 'regionDecl') {
        flush();
        regions.push({ name: st.name, span: st.span, line: st.line });
        visit(st.body, st.name);
        flush();
      } else if (st.type === 'lockedScript') {
        flush();
        lockedScripts.push({ id: st.id, region: region ?? null, span: st.span, line: st.line });
      } else if (st.type === 'procDef') {
        flush();
        scripts.push({
          kind: 'def',
          calls: withComments(st, st),
          x: st.x ?? null,
          y: st.y ?? null,
          region: region ?? null,
          span: scriptSpan(st),
        });
      } else if (st.type === 'whenScript') {
        flush();
        if (st.hat && !st.hat.span) st.hat.span = st.span;
        scripts.push({
          kind: 'explicit',
          calls: withComments(st, st.hat, ...st.body),
          x: st.x,
          y: st.y,
          region: region ?? null,
          span: scriptSpan(st),
        });
      } else if (st.type === 'chainScript') {
        flush();
        scripts.push({
          kind: 'explicit',
          calls: withComments(st, ...st.body),
          x: st.x,
          y: st.y,
          region: region ?? null,
          span: scriptSpan(st),
          chain: true,
        });
      } else if (region) {
        parser.errors.push(
          parser.makeError(
            'only whole scripts can go inside a region',
            'wrap the statements in a script: script { ... } or when flag { ... }',
            'FR120',
            st.span?.[0] ?? 0,
            st.span?.[1] ?? 0
          )
        );
      } else {
        const span = scriptSpan(st);
        if (!cur) cur = { kind: 'implicit', calls: [], x: null, y: null, region: null, span: [...span] };
        cur.calls.push(...withComments(st, st));
        cur.span[1] = Math.max(cur.span[1], span[1]);
      }
    }
  };
  visit(stmts, null);
  flush();

  const calls = scripts.length === 1 ? scripts[0].calls : scripts.flatMap((s) => s.calls);
  return {
    calls,
    scripts,
    lockedScripts,
    regions,
    assets,
    uses,
    imports,
    importDecls,
    importNamespaces,
    varDecls,
    watches,
    comments,
    platform,
    spriteProps,
    spriteDecls,
    errors: parser.errors,
    warnings: parser.warnings,
  };
}

export function preprocess(text) {
  return stripHeader(text);
}

const HEADER_KEYS = new Set([
  'target',
  'targetId',
  'topBlockId',
  'hatOpcode',
  'threadIndex',
  'pos',
  'count',
  'scripts',
  'dslBodyHash',
]);

function isFileHeader(body) {
  const lines = String(body)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*+/, '').trim())
    .filter(Boolean);
  if (!lines.length) return false;
  if (/^fractch index\b/.test(lines[0])) return lines.slice(1).every((l) => HEADER_KEYS.has(headerKey(l)));
  return lines.some((l) => headerKey(l) === 'target') && lines.every((l) => HEADER_KEYS.has(headerKey(l)));
}

function headerKey(line) {
  return /^([A-Za-z]+):(\s|$)/.exec(line)?.[1] ?? null;
}

function stripHeader(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  if (s.startsWith('/**')) {
    const end = s.indexOf('*/', 3);

    if (end >= 0 && isFileHeader(s.slice(3, end))) return s.slice(0, end + 2).replace(/[^\n]/g, ' ') + s.slice(end + 2);
  }
  return s;
}

function indentWidth(line) {
  return line.length - line.replace(/^[ \t]+/, '').length;
}

function lineCommentBodies(bodies) {
  const lines = bodies.map((b) => b.trimEnd());
  const widths = lines.filter((l) => l).map(indentWidth);
  const common = widths.length ? Math.min(...widths) : 0;
  return lines.map((l) => l.slice(common)).join('\n');
}

export function blockCommentText(body) {
  let raw = String(body ?? '');
  if (raw.startsWith('*')) raw = raw.slice(1);
  if (!/[\r\n]/.test(raw)) return raw.trim();
  const lines = raw.split(/\r?\n/);
  const blank = (l) => !l.trim();
  let first = null;
  if (blank(lines[0])) lines.shift();
  else first = lines.shift().trim();
  if (lines.length && blank(lines[lines.length - 1])) lines.pop();
  else if (lines.length) lines[lines.length - 1] = lines[lines.length - 1].trimEnd();
  if (lines.length && lines.every((l) => blank(l) || /^[ \t]*\*/.test(l))) {
    for (let i = 0; i < lines.length; i++) lines[i] = lines[i].replace(/^[ \t]*\*/, '');
  }
  const widths = lines.filter((l) => !blank(l)).map(indentWidth);
  const common = widths.length ? Math.min(...widths) : 0;
  const rest = lines.map((l) => l.slice(Math.min(common, indentWidth(l))));
  return (first != null ? [first, ...rest] : rest).join('\n');
}

class ParseError extends Error {
  constructor(message, hint = null, code = 'FR100') {
    super(message);
    this.hint = hint;
    this.code = code;
  }
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[m][n];
}

export function closestMatch(word, candidates, maxDistance = 2) {
  let best = null;
  let bestD = maxDistance + 1;
  for (const c of candidates) {
    const dd = levenshtein(String(word).toLowerCase(), String(c).toLowerCase());
    if (dd < bestD) {
      bestD = dd;
      best = c;
    }
  }
  return best;
}

class Parser {
  constructor(text, { attachLineComments = true } = {}) {
    this.s = text;
    this.i = 0;
    this.len = text.length;
    this.errors = [];
    this.warnings = [];
    this.attachLineComments = attachLineComments;
    this.pendingLineComments = [];
    this.seenComments = new Set();
    this.unclosedComments = new Set();
    this.listForDepth = 0;
    this.depth = 0;
    this.inRegion = false;
    this.excludedFrom = null;
  }

  fail(message, hint = null, code = 'FR100') {
    throw new ParseError(message, hint, code);
  }

  describeHere() {
    if (this.eof()) return 'the end of the file';
    const ch = this.peek();
    if (ch === '\n') return 'the end of the line';
    return `'${ch}'`;
  }

  colAt(pos) {
    let col = 1;
    for (let j = pos - 1; j >= 0 && this.s[j] !== '\n'; j--) col++;
    return col;
  }

  lineAt(pos) {
    if (!this.newlineOffsets) {
      const offsets = [];
      for (let j = 0; j < this.len; j++) if (this.s[j] === '\n') offsets.push(j);
      this.newlineOffsets = offsets;
    }
    const offsets = this.newlineOffsets;
    let lo = 0;
    let hi = offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (offsets[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  }

  lineIsBlankBefore(pos) {
    for (let j = pos - 1; j >= 0 && this.s[j] !== '\n'; j--) {
      if (this.s[j] !== ' ' && this.s[j] !== '\t' && this.s[j] !== '\r') return false;
    }
    return true;
  }

  nextLine(from, to) {
    let newlines = 0;
    for (let j = from; j < to; j++) {
      const ch = this.s[j];
      if (ch === '\n') newlines++;
      else if (ch !== ' ' && ch !== '\t' && ch !== '\r') return false;
    }
    return newlines === 1;
  }

  blankLineBetween(from, to) {
    let sawNewline = false;
    for (let j = from; j < to; j++) {
      const ch = this.s[j];
      if (ch === '\n') {
        if (sawNewline) return true;
        sawNewline = true;
      } else if (ch !== ' ' && ch !== '\t' && ch !== '\r') {
        sawNewline = false;
      }
    }
    return false;
  }

  drainLineComments(out, { havePrev, comments = null }) {
    const pending = comments ?? this.pendingLineComments;
    if (!pending.length) return;
    for (const c of pending) {
      const anchor = c.anchor === 'prev' && havePrev ? 'prev' : 'next';
      out.push({
        type: 'commentDecl',
        text: c.text,
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        minimized: false,
        forId: null,
        fromLineComment: true,
        anchor,
        span: [c.start, c.end],
        line: this.lineAt(c.start),
      });
    }
    if (!comments) this.pendingLineComments = [];
  }

  eof() {
    return this.i >= this.len;
  }
  peek(o = 0) {
    return this.s[this.i + o];
  }
  next() {
    return this.s[this.i++];
  }
  snapshot() {
    return this.i;
  }
  restore(pos) {
    this.i = pos;
  }

  skipWS() {
    for (;;) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        this.i++;
      } else if (ch === '/' && this.peek(1) === '/') {
        const start = this.i;
        this.i += 2;
        const textStart = this.i;
        while (!this.eof() && this.peek() !== '\n') this.i++;
        if (this.attachLineComments && !this.seenComments.has(start)) {
          this.seenComments.add(start);
          const body = this.s.slice(textStart, this.i);
          const ownLine = this.lineIsBlankBefore(start);
          const column = this.colAt(start);
          const prev = this.pendingLineComments[this.pendingLineComments.length - 1];
          if (
            ownLine &&
            prev?.lines &&
            prev.anchor === 'next' &&
            prev.column === column &&
            this.nextLine(prev.end, start)
          ) {
            prev.lines.push(body);
            prev.end = this.i;
            prev.text = lineCommentBodies(prev.lines);
          } else {
            this.pendingLineComments.push({
              start,
              end: this.i,
              text: lineCommentBodies([body]),
              anchor: ownLine ? 'next' : 'prev',
              lines: [body],
              column,
            });
          }
        }
      } else if (ch === '/' && this.peek(1) === '*') {
        const start = this.i;
        this.i += 2;
        const textStart = this.i;
        while (!this.eof() && !(this.peek() === '*' && this.peek(1) === '/')) this.i++;
        if (this.eof()) {
          if (!this.unclosedComments.has(start)) {
            this.unclosedComments.add(start);
            const err = this.makeError(
              'this /* comment is never closed',
              'add */ where the comment ends; everything after the /* is treated as part of the comment',
              'FR125',
              start,
              start + 2
            );
            err.region = { from: start, to: this.len };
            this.errors.push(err);
          }
          continue;
        }
        const textEnd = this.i;
        this.i += 2;
        if (this.attachLineComments && !this.seenComments.has(start)) {
          this.seenComments.add(start);
          this.pendingLineComments.push({
            start,
            end: this.i,
            text: blockCommentText(this.s.slice(textStart, textEnd)),
            anchor: this.lineIsBlankBefore(start) ? 'next' : 'prev',
          });
        }
      } else {
        break;
      }
    }
  }

  skipToEOL() {
    while (!this.eof() && this.peek() !== '\n') this.i++;
    if (!this.eof()) this.i++;
  }

  peekWord() {
    const save = this.i;
    this.skipWS();
    const w = this.tryIdentifier();
    this.i = save;
    return w || '';
  }

  tryIdentifier() {
    this.skipWS();
    const start = this.i;
    if (this.eof() || !isIdentStart(this.s.charCodeAt(this.i))) return null;
    while (this.i < this.len && isIdentPart(this.s.charCodeAt(this.i))) this.i++;
    return this.s.slice(start, this.i);
  }

  expectIdentifier(ctx = '') {
    const id = this.tryIdentifier();
    if (id == null) this.fail(`expected a name${ctx ? ` ${ctx}` : ''} but found ${this.describeHere()}`, null, 'FR100');
    return id;
  }

  expectChar(ch, ctx = '') {
    this.skipWS();
    if (this.peek() !== ch) {
      this.fail(`expected '${ch}'${ctx ? ` ${ctx}` : ''} but found ${this.describeHere()}`, null, 'FR100');
    }
    this.i++;
  }

  tryChar(ch) {
    this.skipWS();
    if (this.peek() === ch) {
      this.i++;
      return true;
    }
    return false;
  }

  parseStatementList(stopAtBrace, { scriptLevel = !stopAtBrace } = {}) {
    const stmts = [];
    let haveRealPrev = false;
    let hatRecovery = null;
    let implicitStart = -1;
    for (;;) {
      this.skipWS();
      this.drainLineComments(stmts, { havePrev: haveRealPrev });
      if (this.eof()) break;
      if (this.peek() === '}') {
        if (stopAtBrace) break;
        const at = this.i;
        this.i++;
        if (hatRecovery) {
          hatRecovery.region.to = this.i;
          hatRecovery = null;
          continue;
        }
        const err = this.makeError(
          "unmatched '}' at the top level",
          'usually caused by an error earlier in the block above, or one too many closing braces',
          'FR103',
          at,
          at + 1
        );
        if (implicitStart >= 0) {
          stmts.splice(implicitStart);
          err.region = { from: this.excludedFrom ?? at, to: this.i };
          err.hint =
            'the statements before this brace were left out of the build: they look like the body of a block whose opening line is missing or broken';
          this.excludedFrom = null;
          implicitStart = -1;
        }
        this.errors.push(err);
        continue;
      }
      const stmtStart = this.i;
      const word = this.peekWord();
      if (hatRecovery && scriptLevel) {
        if (RECOVERY_STOP_WORDS.has(word)) {
          hatRecovery = null;
        } else {
          const scan = this.scanRecovery(stmtStart, stmtStart);
          hatRecovery.region.to = scan.end;
          this.i = scan.end > stmtStart ? scan.end : stmtStart + 1;
          continue;
        }
      }
      if (word === 'import') {
        const save = this.snapshot();
        this.tryIdentifier();
        this.skipWS();
        if (this.peek() === '"') {
          const id = this.parseStringLiteral();
          this.skipWS();

          let alias = null;
          if (this.peekWord() === 'as') {
            this.tryIdentifier();
            alias = this.expectIdentifier('for the import namespace');
          }
          this.tryChar(';');
          stmts.push({ type: 'importDecl', id, alias, line: this.lineAt(stmtStart), span: [stmtStart, this.i] });
          haveRealPrev = true;
          implicitStart = -1;
          continue;
        }
        this.restore(save);
        this.skipToEOL();
        continue;
      }
      const save = this.snapshot();
      try {
        const stmt = this.parseStatement();
        const hiddenInBoolean = stmt && findHiddenInBooleanSlot(stmt);
        if (hiddenInBoolean) {
          this.i = Math.max(save, hiddenInBoolean.at ?? save);
          this.fail(
            'a condition slot cannot hide a value under its reporter',
            'remove the ?? part: Scratch keeps no value under a boolean',
            'FR122'
          );
        }
        if (stmt && stopAtBrace && !scriptLevel && TOP_LEVEL_ONLY_TYPES.has(stmt.type)) {
          this.errors.push(
            this.makeError(
              `'${word}' only works at the top level of a file, not inside a script`,
              'move it out of the { } block, or write local name = ...; for a variable only this script uses',
              'FR124',
              stmtStart,
              this.i
            )
          );
          continue;
        }
        if (stmt) {
          if (typeof stmt === 'object' && !stmt.span) stmt.span = [stmtStart, this.i];
          if (scriptLevel && IMPLICIT_TOP_TYPES.has(stmt.type)) {
            if (implicitStart < 0) {
              implicitStart = stmts.length;
              this.excludedFrom = stmtStart;
            }
          } else if (scriptLevel) {
            implicitStart = -1;
          }
          stmts.push(stmt);
          haveRealPrev = true;
          continue;
        }
      } catch (e) {
        if (e && e.resumeAt != null) {
          if (!scriptLevel) throw e;
          const scan = this.scanRecovery(save, e.resumeAt, e.resumeAt);
          const open = scan.suspect ?? scan.unclosed[scan.unclosed.length - 1] ?? save;
          let openEnd = this.s.indexOf('\n', open);
          if (openEnd < 0) openEnd = this.len;
          const err = this.makeError(
            "this '{' is never closed",
            `add a '}' to close it before line ${this.lineAt(e.resumeAt)}; this script was left out of the build`,
            'FR104',
            open,
            openEnd
          );
          err.region = { from: save, to: e.resumeAt };
          this.errors.push(err);
          this.pendingLineComments = [];
          this.i = e.resumeAt;
          continue;
        }
        const failPos = this.i > save ? this.i : save;
        const scan = this.scanRecovery(save, failPos);
        const err = this.recoveryError(e, save, failPos, scan);
        this.errors.push(err);
        if (scriptLevel && RECOVERY_HAT_WORDS.has(word) && !scan.closedPair && !scan.unclosed.length) {
          hatRecovery = err;
        }
        this.pendingLineComments = [];
        this.i = scan.end > save ? scan.end : save + 1;
        if (this.i > this.len) this.i = this.len;
        continue;
      }
      this.restore(save);
      this.skipToEOL();
    }
    return stmts;
  }

  makeError(message, hint, code, from, to) {
    const line = this.lineAt(from);
    const col = this.colAt(from);
    const endPos = Math.max(from, to ?? from);
    return {
      severity: 'error',
      code: code || 'FR100',
      line,
      col,
      column: col,
      endLine: this.lineAt(endPos),
      endColumn: this.colAt(endPos),
      from,
      to: endPos,
      message,
      hint: hint || null,
    };
  }

  recoveryError(e, save, failPos, scan) {
    const message = e && e.message ? e.message : String(e);
    const code = (e && e.code) || 'FR100';
    let lineEnd = this.s.indexOf('\n', failPos);
    if (lineEnd < 0) lineEnd = this.len;
    if (scan.unclosed.length && (failPos >= this.len || code === 'FR108')) {
      const open = scan.suspect ?? scan.unclosed[scan.unclosed.length - 1];
      let openEnd = this.s.indexOf('\n', open);
      if (openEnd < 0) openEnd = this.len;
      const err = this.makeError(
        "this '{' is never closed",
        "add a '}' to close it; everything after this line was left out of the build",
        'FR104',
        open,
        openEnd
      );
      err.region = { from: save, to: scan.end };
      return err;
    }
    let text = message;
    let hint = (e && e.hint) || null;
    if (code === 'FR100' || code === 'FR109' || code === 'FR108') {
      const first = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s+[^=+\-.(\s]/.exec(this.s.slice(save, lineEnd));
      if (first && !STATEMENT_KEYWORDS.has(first[1])) {
        const near = closestMatch(
          first[1],
          [...STATEMENT_KEYWORDS].filter((k) => !k.includes('_')),
          2
        );
        if (near) {
          text = `'${first[1]}' is not a statement - did you mean '${near}'?`;
          hint = hint || message;
        }
      }
    }
    const err = this.makeError(text, hint, code, failPos, Math.max(failPos, lineEnd));
    err.region = { from: save, to: scan.end };
    return err;
  }

  scanRecovery(start, failPos, limit = this.len) {
    const s = this.s;
    const len = limit;
    let failLineEnd = s.indexOf('\n', failPos);
    if (failLineEnd < 0) failLineEnd = len;
    const opens = [];
    let suspect = null;
    let closedPair = false;
    let i = start;
    const lineStart = (pos) => {
      let j = pos;
      while (j > 0 && s[j - 1] !== '\n') j--;
      return j;
    };
    const indentOf = (pos) => {
      let j = lineStart(pos);
      let n = 0;
      while (s[j] === ' ' || s[j] === '\t') {
        j++;
        n++;
      }
      return n;
    };
    const firstOnLine = (pos) => {
      for (let j = lineStart(pos); j < pos; j++) if (s[j] !== ' ' && s[j] !== '\t') return false;
      return true;
    };
    while (i < len) {
      const ch = s[i];
      if (ch === '"') {
        if (s.startsWith('"""', i)) {
          const e = s.indexOf('"""', i + 3);
          i = e < 0 ? len : e + 3;
          continue;
        }
        i++;
        while (i < len && s[i] !== '"' && s[i] !== '\n') {
          if (s[i] === '\\') i++;
          i++;
        }
        if (s[i] === '"') i++;
        continue;
      }
      if (ch === '`') {
        let j = i + 1;
        while (j < len && s[j] !== '`' && s[j] !== '\n') {
          if (s[j] === '\\') j++;
          j++;
        }
        i = s[j] === '`' ? j + 1 : j;
        continue;
      }
      if (ch === '/' && s[i + 1] === '/') {
        while (i < len && s[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && s[i + 1] === '*') {
        const e = s.indexOf('*/', i + 2);
        i = e < 0 ? len : e + 2;
        continue;
      }
      if (ch === '{') {
        opens.push(i);
        i++;
        continue;
      }
      if (ch === '}') {
        if (!opens.length) break;
        const open = opens.pop();
        if (suspect == null && firstOnLine(i) && indentOf(i) < indentOf(open)) suspect = open;
        closedPair = true;
        i++;
        continue;
      }
      if (ch === '\n' && !opens.length && i >= failLineEnd) {
        i++;
        break;
      }
      i++;
    }
    return { end: i, unclosed: opens, suspect: opens.length ? suspect : null, closedPair };
  }

  parseStatement() {
    this.skipWS();
    if (this.eof()) return null;

    const word = this.peekWord();

    if (PHRASE_WORDS.has(word)) {
      const save = this.snapshot();
      const line = this.lineAt(this.i);
      this.tryIdentifier();
      const node = parsePhrase(this, word);
      this.unitWords = null;
      if (node) {
        if (node.line == null) node.line = line;
        return node;
      }
      this.restore(save);
    }

    let isKeyword = STATEMENT_KEYWORDS.has(word);
    if (word === 'region') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      isKeyword = this.peek() === '"';
      this.restore(save);
    } else if (word === 'locked') {
      const save = this.snapshot();
      this.tryIdentifier();
      isKeyword = this.peekWord() === 'script';
      this.restore(save);
    } else if (word === 'sound' || word === 'use') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      isKeyword = this.peek() === '"';
      this.restore(save);
    } else if (word === 'var' || word === 'cloud') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      let named = false;
      if (this.peek() === '"') {
        try {
          this.parseStringLiteral();
          named = true;
        } catch {
          named = false;
        }
      } else {
        named = this.tryIdentifier() != null;
      }
      this.skipWS();
      isKeyword = named && this.peek() === '=' && this.peek(1) !== '=';
      this.restore(save);
    } else if (word === 'sprite' || word === 'stage') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      const attr = this.peekWord();
      isKeyword =
        this.peek() === '"' ||
        [
          'at',
          'size',
          'direction',
          'visible',
          'hidden',
          'draggable',
          'rotation',
          'volume',
          'tempo',
          'layer',
          'costume',
          'video',
          'transparency',
          'tts',
        ].includes(attr);
      this.restore(save);
    } else if (word === 'watch') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      const kind = this.peekWord();
      isKeyword = kind === 'var' || kind === 'list' || /^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+$/.test(kind || '');
      this.restore(save);
    } else if (word === 'comment') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      const next = this.peekWord();
      isKeyword = this.peek() === '"' || ['at', 'size', 'minimized', 'for'].includes(next);
      this.restore(save);
    } else if (word === 'platform') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      isKeyword = this.peek() === '"';
      this.restore(save);
    }
    if (isKeyword) {
      const line = this.lineAt(this.i);
      this.tryIdentifier();
      const node = this.parseKeywordStatement(word);

      if (node && typeof node === 'object' && node.line == null) node.line = line;
      return node;
    }

    if (word) {
      const save = this.snapshot();
      const nameFrom = this.i;
      this.tryIdentifier();
      if (this.peek() === '[') {
        const item = this.tryListItemAssignment(word);
        if (item) return item;
        this.restore(save);
        this.tryIdentifier();
      }
      this.skipWS();
      const step = this.tryStepOperator();
      if (step)
        return this.variableStatement('change', word, false, { type: 'number', value: step, raw: String(step) });
      if (this.peek() === '+' && this.peek(1) === '+' && this.peek(2) === '=') {
        this.i += 3;
        const v = this.parseInputValue();
        this.tryChar(';');
        return concatAssignment({ type: 'ident', name: word }, { type: 'ident', name: word }, v);
      }
      if (this.peek() === '+' && this.peek(1) === '=') {
        this.i += 2;
        this.skipWS();
        const valueFrom = this.i;
        const v = this.parseInputValue();
        this.tryChar(';');
        return { ...this.variableStatement('change', word, false, v), assignment: { op: '+=', nameFrom, valueFrom } };
      }

      if (this.peek() === '-' && this.peek(1) === '=') {
        this.i += 2;
        const v = this.parseInputValue();
        this.tryChar(';');
        const negated =
          v.type === 'number'
            ? { type: 'number', value: -v.value, raw: String(-v.value) }
            : {
                type: 'call',
                value: makeCall('operator_subtract', [
                  keyedInput('NUM1', { type: 'number', value: 0, raw: '0' }),
                  keyedInput('NUM2', v),
                ]),
              };
        return makeCall('data_changevariableby', [
          keyedField('VARIABLE', { type: 'ident', name: word }),
          keyedInput('VALUE', negated),
        ]);
      }
      if (this.peek() === '=' && this.peek(1) !== '=') {
        this.i++;
        this.skipWS();
        const valueFrom = this.i;
        const v = this.parseInputValue();
        this.tryChar(';');
        return { ...this.variableStatement('set', word, false, v), assignment: { op: '=', nameFrom, valueFrom } };
      }
      this.restore(save);
    }

    const expr = this.parseExprStatementHead();
    this.tryChar(';');
    return expr;
  }

  parseAssetDecl(kind, name) {
    const line = this.lineAt(this.i);
    this.tryIdentifier();
    const file = this.parseStringLiteral();
    const value = { name, file, line };
    for (;;) {
      this.skipWS();
      const w = this.peekWord();
      if (w === 'center') {
        this.tryIdentifier();
        this.skipWS();
        value.centerX = this.parseNumberLiteral().value;
        this.tryChar(',');
        this.skipWS();
        value.centerY = this.parseNumberLiteral().value;
      } else if (w === 'bitmap') {
        this.tryIdentifier();
        this.skipWS();
        value.bitmap = this.parseNumberLiteral().value;
      } else if (w === 'rate') {
        this.tryIdentifier();
        this.skipWS();
        value.rate = this.parseNumberLiteral().value;
      } else if (w === 'samples') {
        this.tryIdentifier();
        this.skipWS();
        value.samples = this.parseNumberLiteral().value;
      } else if (w === 'format') {
        this.tryIdentifier();
        this.skipWS();
        value.format = this.parseStringLiteral();
      } else if (w === 'current') {
        this.tryIdentifier();
        value.current = true;
      } else {
        break;
      }
    }
    this.tryChar(';');
    return { type: 'assetDecl', kind, value };
  }

  peekSameLine() {
    let j = this.i;
    while (this.s[j] === ' ' || this.s[j] === '\t') j++;
    return this.s[j];
  }

  atStatementEnd() {
    const ch = this.peekSameLine();
    if (ch === undefined || ch === ';' || ch === '\n' || ch === '\r' || ch === '}') return true;
    const at = this.s.indexOf(ch, this.i);
    return ch === '/' && (this.s[at + 1] === '/' || this.s[at + 1] === '*');
  }

  atValueStart() {
    const ch = this.peekSameLine();
    if (ch === undefined) return false;
    if (/[A-Za-z0-9_"`@(]/.test(ch)) return true;
    return (ch === '-' || ch === '.') && /[0-9.]/.test(this.s[this.s.indexOf(ch, this.i) + 1] ?? '');
  }

  takeWords(words, then = () => true) {
    const save = this.i;
    for (const word of words) {
      const ch = this.peekSameLine();
      if (ch === undefined || !isIdentStart(ch.charCodeAt(0)) || this.tryIdentifier() !== word) {
        this.i = save;
        return false;
      }
    }
    if (!then()) {
      this.i = save;
      return false;
    }
    return true;
  }

  takeAnyWord(words) {
    return words.some((word) => this.takeWords([word], () => !/[=+\-.([]/.test(this.peekSameLine() ?? '')));
  }

  takeUnit() {
    if (this.unitWords) this.takeAnyWord(this.unitWords);
    this.unitWords = null;
  }

  needWord(word, example) {
    if (!this.takeWords([word])) {
      this.fail(`expected '${word}' but found ${this.describeHere()}`, `example: ${example}`);
    }
  }

  takeLabel(name) {
    return this.takeWords([name], () => this.peek() === ':' && ++this.i);
  }

  tryStepOperator() {
    const op = this.s.slice(this.i, this.i + 2);
    if (op !== '++' && op !== '--') return 0;
    this.i += 2;
    if (this.atStatementEnd()) {
      this.tryChar(';');
      return op === '++' ? 1 : -1;
    }
    this.i -= 2;
    return 0;
  }

  tryListItemAssignment(name) {
    this.i++;
    const index = this.parseExpr();
    this.expectChar(']');
    this.skipWS();
    if (this.peek() !== '=' || this.peek(1) === '=') return null;
    this.i++;
    const item = this.parseInputValue();
    return this.listStatement('data_replaceitemoflist', { INDEX: index, ITEM: item }, name);
  }

  tryCallParens() {
    this.skipWS();
    if (this.peek() !== '(') return false;
    const save = this.i;
    const warningCount = this.warnings.length;
    this.i++;
    let isCall = false;
    try {
      this.parseInputValue();
      this.skipWS();
      isCall = this.peek() === ',';
    } catch {
      isCall = false;
    }
    this.warnings.length = warningCount;
    this.i = isCall ? save + 1 : save;
    return isCall;
  }

  isCallWithoutWord(word) {
    if (this.peekSameLine() !== '(') return false;
    const save = this.i;
    const warningCount = this.warnings.length;
    let isCall = true;
    try {
      this.parseInputValue();
      isCall = !this.takeWords([word]);
    } catch {
      isCall = true;
    }
    this.warnings.length = warningCount;
    this.i = save;
    return isCall;
  }

  parseCoordinates() {
    this.takeLabel('x');
    const x = this.parseInputValue();
    this.skipWS();
    if (this.peek() === ',') {
      this.i++;
      this.takeLabel('y');
      return { x, y: this.parseInputValue() };
    }
    return this.takeLabel('y') ? { x, y: this.parseInputValue() } : { x, y: null };
  }

  countOfRange(range) {
    if (range?.type !== 'call' || range.value.infix?.op !== '..') return range;
    const [from, to] = range.value.args.map((arg) => arg.value);
    if (from.type !== 'number' || from.value !== 1) {
      this.fail(
        "a 'for' loop always counts from 1",
        'write for i in 10 { ... } and add to i inside the loop to start somewhere else',
        'FR115'
      );
    }
    return to;
  }

  parseCondition() {
    const outer = this.inCondition;
    this.inCondition = true;
    try {
      return this.parseExpr();
    } finally {
      this.inCondition = outer;
    }
  }

  parseListName() {
    const ref = this.parsePrimary();
    if (ref.type !== 'ident' && ref.type !== 'list')
      this.fail('expected the name of a list', 'write the list name, or lists["my list"]', 'FR106');
    return ref.name;
  }

  listStatement(opcode, inputs, name = this.parseListName()) {
    this.tryChar(';');
    return makeCall(opcode, [
      ...Object.entries(inputs).map(([key, value]) => keyedInput(key, value)),
      keyedField('LIST', { type: 'list', name, id: null }),
    ]);
  }

  variableStatement(kind, name, quoted, value) {
    return makeCall(kind === 'set' ? 'data_setvariableto' : 'data_changevariableby', [
      keyedField('VARIABLE', quoted ? { type: 'array', value: [name] } : { type: 'ident', name }),
      keyedInput('VALUE', value),
    ]);
  }

  effectStatement(kind, name, value) {
    return makeCall(kind === 'set' ? 'looks_seteffectto' : 'looks_changeeffectby', [
      keyedInput(kind === 'set' ? 'VALUE' : 'CHANGE', value),
      keyedField('EFFECT', { type: 'array', value: [parseEffectName(name)] }),
    ]);
  }

  fieldStatement(opcode, field, value) {
    return makeCall(opcode, [keyedField(field, { type: 'array', value: [value] })]);
  }

  menuStatement(word, value) {
    const [opcode, inputKey, menuOpcode] = MENU_ALIASES[word];
    return makeCall(opcode, [keyedInput(inputKey, menuInputNode(menuOpcode, value))]);
  }

  parseNameToken() {
    this.skipWS();
    return this.peek() === '"' ? this.parseStringLiteral() : this.expectIdentifier();
  }

  parseEffectNameToken() {
    this.skipWS();
    return this.peek() === '"' ? this.parseStringLiteral() : parseEffectName(this.expectIdentifier());
  }

  tryAt() {
    this.skipWS();
    if (this.peekWord() !== 'at') return { x: null, y: null };
    this.tryIdentifier();
    this.skipWS();
    const x = this.parseNumberLiteral().value;
    this.tryChar(',');
    this.skipWS();
    const y = this.parseNumberLiteral().value;
    return { x, y };
  }

  parseHatSpec() {
    this.skipWS();
    const start = this.i;
    const word = this.tryIdentifier();
    if (word && this.tryChar('.')) {
      let opcode = `${word}_${this.expectIdentifier()}`;
      while (this.tryChar('.')) opcode += `_${this.expectIdentifier()}`;
      if (KNOWN_OPCODES.has(opcode) && !HAT_OPCODES.has(opcode)) {
        this.fail(
          `'${opcode.replace('_', '.')}' can't start a 'when' script`,
          "use a hat or event block after 'when'",
          'FR101'
        );
      }
      this.expectChar('(');
      const args = this.parseKeyedArgs();
      this.expectChar(')');
      return { ...makeCall(opcode, args, this.lineAt(start)), isHat: true, span: [start, this.i] };
    }
    this.restore(start);
    if (word === 'flag') {
      this.tryIdentifier();
      return makeCall('event_whenflagclicked', []);
    }
    if (word === 'clone' || word === 'cloned') {
      this.tryIdentifier();
      return makeCall('control_start_as_clone', []);
    }
    if (word === 'clicked') {
      this.tryIdentifier();
      return makeCall('event_whenthisspriteclicked', []);
    }
    if (word === 'broadcast' || word === 'receive') {
      this.tryIdentifier();
      const name = this.parseNameToken();
      return makeCall('event_whenbroadcastreceived', [
        keyedField('BROADCAST_OPTION', { type: 'broadcast', name, id: null }),
      ]);
    }
    if (word === 'key') {
      this.tryIdentifier();
      const name = this.parseNameToken();
      return makeCall('event_whenkeypressed', [keyedField('KEY_OPTION', { type: 'array', value: [name] })]);
    }
    if (word === 'backdrop') {
      this.tryIdentifier();
      const name = this.parseNameToken();
      return makeCall('event_whenbackdropswitchesto', [keyedField('BACKDROP', { type: 'array', value: [name] })]);
    }
    if (word === 'loudness' || word === 'timer') {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      if (this.peek() === '>') {
        this.i++;
        const v = this.parseInputValue();
        return makeCall('event_whengreaterthan', [
          keyedField('WHENGREATERTHANMENU', { type: 'array', value: [word.toUpperCase()] }),
          keyedInput('VALUE', v),
        ]);
      }
      this.restore(save);
    }
    if (word && /^[A-Za-z_]+$/.test(word)) {
      const save = this.snapshot();
      this.tryIdentifier();
      this.skipWS();
      if (this.peek() !== '.' && this.peek() !== '(') {
        const near = closestMatch(word, ['flag', 'clone', 'clicked', 'broadcast', 'receive', 'key', 'backdrop']);
        this.fail(
          `'when ${word}' is not a known hat${near ? ` - did you mean 'when ${near}'?` : ''}`,
          'valid hats: when flag / when clone / when clicked / when broadcast Name / when key space / when backdrop "name" / when some.extension_hat()',
          'FR101'
        );
      }
      this.restore(save);
    }
    const e = this.parsePrimary();
    if (e.type === 'call' && e.value.callee.type === 'opcode') return e.value;
    this.fail(
      `expected a hat after 'when' but found ${this.describeHere()}`,
      'valid hats: when flag / when clone / when clicked / when broadcast Name / when key space / when backdrop "name" / when some.extension_hat()',
      'FR101'
    );
  }

  parseKeywordStatement(word) {
    word = camelToSnake(word);
    switch (word) {
      case 'def':
        return this.parseDef();
      case 'if':
        return this.parseIf();
      case 'forever':
        return this.parseSingleBranch('control_forever');
      case 'every': {
        const duration = this.parseInputValue();
        this.takeAnyWord(TIME_UNITS);
        const body = this.parseBraceBody();
        return makeCall('control_forever', [
          branchArg('substack', [makeCall('control_wait', [keyedInput('DURATION', duration)]), ...body]),
        ]);
      }
      case 'switch': {
        const value = this.parseInputValue();
        const body = this.parseBraceBody();
        return makeCall('control_switch', [keyedInput('VALUE', value), branchArg('substack', body)]);
      }
      case 'case': {
        const value = this.parseInputValue();
        let fallthrough = false;
        this.skipWS();
        if (this.peekWord() === 'fallthrough') {
          this.tryIdentifier();
          fallthrough = true;
        }
        const body = this.parseBraceBody();
        return makeCall(fallthrough ? 'control_case_fallthrough' : 'control_case', [
          keyedInput('VALUE', value),
          branchArg('substack', body),
        ]);
      }
      case 'default': {
        const body = this.parseBraceBody();
        return makeCall('control_default', [branchArg('substack', body)]);
      }
      case 'repeat': {
        if (this.takeWords(['until'], () => this.atValueStart() || this.peekSameLine() === '!'))
          return this.parseKeywordStatement('until');
        const times = this.parseInputValue();
        this.takeWords(['times']);
        const body = this.parseBraceBody();
        return makeCall('control_repeat', [keyedInput('TIMES', times), branchArg('substack', body)]);
      }
      case 'for': {
        this.skipWS();
        const paired = this.peek() === '(';
        let indexName = null;
        if (paired) this.i++;
        if (paired && ['let', 'var', 'const', 'int'].includes(this.peekWord())) {
          this.fail(
            "a 'for' loop counts up from 1 on its own",
            'write for i in 10 { ... } to count from 1 to 10',
            'FR115'
          );
        }
        if (paired) indexName = this.expectIdentifier(`after 'for ('`);
        if (paired) this.expectChar(',');
        const name = this.expectIdentifier(`after 'for'`);
        if (paired) this.expectChar(')');
        this.skipWS();
        const stringIteration = this.peekWord() === 'of';
        if (stringIteration || this.peekWord() === 'in') this.tryIdentifier();
        let characters = null;
        if (stringIteration) {
          if (paired) this.fail("'for ... of ...' cannot use a paired loop variable", null, 'FR115');
          characters = this.parseInputValue();
          if (characters.type !== 'ident' && characters.type !== 'var')
            this.fail("'for ... of ...' requires a variable or procedure argument", null, 'FR115');
        } else if (this.peekWord() === 'chars') {
          const start = this.snapshot();
          this.tryIdentifier();
          this.skipWS();
          if (this.peek() === '(') {
            this.i++;
            characters = this.parseExpr();
            if (characters.type !== 'ident' && characters.type !== 'var')
              this.fail('chars(...) requires a variable or procedure argument', null, 'FR115');
            this.expectChar(')');
          } else {
            this.restore(start);
          }
        }
        const range = characters ? null : this.parseInputValue();
        const count = this.countOfRange(range);
        this.skipWS();
        if (this.peekWord() === 'using') {
          if (paired) this.fail("a paired 'for' loop already has an index name", null, 'FR115');
          this.tryIdentifier();
          indexName = this.parseNameToken();
          if (indexName === name) this.fail("the 'using' index must differ from the loop value", null, 'FR115');
        }
        this.listForDepth++;
        let body;
        try {
          body = this.parseBraceBody();
        } finally {
          this.listForDepth--;
        }
        if (characters) {
          if (paired) this.fail("chars(...) uses 'for value in chars(text)', not a paired 'for' loop", null, 'FR115');
          const counter = indexName || name;
          const letter = {
            type: 'call',
            value: makeCall('operator_letter_of', [
              keyedInput('LETTER', { type: 'ident', name: counter }),
              keyedInput('STRING', characters),
            ]),
          };
          const length = { type: 'call', value: makeCall('operator_length', [keyedInput('STRING', characters)]) };
          return makeCall('control_for_each', [
            keyedInput('VALUE', length),
            keyedField('VARIABLE', { type: 'ident', name: counter }),
            branchArg('substack', [
              makeCall('data_setvariableto', [
                keyedField('VARIABLE', { type: 'ident', name }),
                keyedInput('VALUE', letter),
              ]),
              ...body,
            ]),
          ]);
        }
        const call = makeCall('control_for_each', [
          keyedInput('VALUE', count),
          keyedField('VARIABLE', { type: 'ident', name }),
          branchArg('substack', body),
        ]);
        if (range === count && (count.type === 'ident' || count.type === 'list')) {
          call.listIteration = {
            valueName: name,
            listName: count.name,
            indexName: indexName || `!local_for${this.listForDepth}_${name}`,
            forced: indexName != null || count.type === 'list',
          };
        } else if (indexName) {
          this.fail("'using' requires a list name after 'in'", null, 'FR115');
        }
        return call;
      }
      case 'until': {
        const cond = this.parseCondition();
        const body = this.parseBraceBody();
        return makeCall('control_repeat_until', [keyedInput('CONDITION', cond), branchArg('substack', body)]);
      }
      case 'while': {
        const cond = this.parseCondition();
        const body = this.parseBraceBody();
        return makeCall('control_while', [keyedInput('CONDITION', cond), branchArg('substack', body)]);
      }
      case 'js': {
        const commandLine = this.lineAt(this.i);
        const values = [];
        for (;;) {
          while (this.peek() === ' ' || this.peek() === '\t') this.i++;
          if (this.eof() || this.peek() === ';' || this.peek() === '\n' || this.peek() === '\r' || this.peek() === '}')
            break;
          this.inScriptText = true;
          try {
            values.push(this.parseInputValue());
          } finally {
            this.inScriptText = false;
          }
          if (this.lineAt(this.i) > commandLine) break;
        }
        this.tryChar(';');
        return values.length ? makeVariadicCall('patching_jscommand', values, 'ARG') : null;
      }
      case 'wait': {
        if (this.takeWords(['until'], () => this.atValueStart() || this.peekSameLine() === '!'))
          return this.parseKeywordStatement('wait_until');
        const v = this.parseInputValue();
        this.takeAnyWord(TIME_UNITS);
        this.tryChar(';');
        return makeCall('control_wait', [keyedInput('DURATION', v)]);
      }
      case 'wait_until': {
        const v = this.parseCondition();
        this.tryChar(';');
        return makeCall('control_wait_until', [keyedInput('CONDITION', v)]);
      }
      case 'stop': {
        const v = this.parseExpr();
        this.tryChar(';');

        const opt =
          v.type === 'string'
            ? v.value
            : v.type === 'ident'
              ? camelToSnake(v.name).replace(/_/g, ' ')
              : String(v.value ?? 'all');
        return makeCall('control_stop', [keyedField('STOP_OPTION', { type: 'array', value: [opt] })]);
      }
      case 'return': {
        this.skipWS();
        let v = null;
        if (this.peek() !== ';' && this.peek() !== '\n' && this.peek() !== '}' && !this.eof()) {
          v = this.parseInputValue();
        }
        this.tryChar(';');

        if (!v) return makeCall('control_stop', [keyedField('STOP_OPTION', { type: 'array', value: ['this script'] })]);
        return makeCall('procedures_return', [keyedInput('VALUE', v)]);
      }
      case 'broadcast': {
        const v = broadcastName(this.parseInputValue());
        const waits = this.takeWords(['and', 'wait']);
        this.tryChar(';');
        return makeCall(waits ? 'event_broadcastandwait' : 'event_broadcast', [keyedInput('BROADCAST_INPUT', v)]);
      }
      case 'broadcast_wait': {
        const v = broadcastName(this.parseInputValue());
        this.tryChar(';');
        return makeCall('event_broadcastandwait', [keyedInput('BROADCAST_INPUT', v)]);
      }
      case 'vars': {
        this.expectChar('[');
        const name = this.parseStringLiteral();
        this.expectChar(']');
        this.skipWS();
        let op = null;
        if (this.peek() === '+' && this.peek(1) === '+' && this.peek(2) === '=') {
          this.i += 3;
          op = '++=';
        } else if (this.peek() === '+' && this.peek(1) === '=') {
          this.i += 2;
          op = '+=';
        } else if (this.peek() === '=' && this.peek(1) !== '=') {
          this.i++;
          op = '=';
        }
        if (op) {
          const v = this.parseInputValue();
          this.tryChar(';');
          if (op === '++=')
            return concatAssignment({ type: 'array', value: [name] }, { type: 'var', name, id: null }, v);
          return makeCall(op === '+=' ? 'data_changevariableby' : 'data_setvariableto', [
            keyedField('VARIABLE', { type: 'array', value: [name] }),
            keyedInput('VALUE', v),
          ]);
        }
        const expr = this.parseBinaryFrom(this.parsePostfixMethods({ type: 'var', name, id: null }), 1);
        this.tryChar(';');
        if (expr.type === 'call') return expr.value;
        return makeCall('__bare_value', [keyedField('VALUE', toFieldValueNode(expr))], this.lineAt(this.i));
      }
      case 'region': {
        if (this.depth > 0 || this.inRegion) {
          this.fail(
            'a region can only be written at the top level of the file, around whole scripts',
            'regions group scripts: region "Enemies" { when flag { ... } }',
            'FR120'
          );
        }
        const name = this.parseStringLiteral();
        this.expectChar('{', `after region ${JSON.stringify(name)}`);
        this.inRegion = true;
        let body;
        try {
          body = mergeLeadingComments(this.parseStatementList(true, { scriptLevel: true }), (a, b) =>
            this.blankLineBetween(a, b)
          );
        } finally {
          this.inRegion = false;
        }
        this.expectChar('}', `to close region ${JSON.stringify(name)}`);
        return { type: 'regionDecl', name, body };
      }
      case 'locked': {
        this.expectIdentifier("after 'locked'");
        this.skipWS();
        if (this.peek() !== '"') {
          this.fail(`expected the script id after 'locked script'`, 'locked script "<top block id>";', 'FR121');
        }
        const id = this.parseStringLiteral();
        this.tryChar(';');
        return { type: 'lockedScript', id };
      }
      case 'when': {
        if (this.depth > 0) this.scriptInsideBlock();
        const hat = this.parseHatSpec();
        const { x, y } = this.tryAt();
        const body = this.parseBraceBody();
        return { type: 'whenScript', hat, x, y, body };
      }
      case 'script': {
        if (this.depth > 0) this.scriptInsideBlock();
        const { x, y } = this.tryAt();
        const body = this.parseBraceBody();
        return { type: 'chainScript', x, y, body };
      }
      case 'local': {
        const name = this.expectIdentifier();
        this.skipWS();
        this.expectChar('=');
        const v = this.parseInputValue();
        this.tryChar(';');
        return { type: 'localDecl', name, value: v };
      }
      case 'sound': {
        this.skipWS();
        if (this.peek() !== '"')
          this.fail(
            `expected a "quoted name" after 'sound' but found ${this.describeHere()}`,
            'example: sound "pop" file "assets/pop.wav";',
            'FR113'
          );
        const name = this.parseStringLiteral();
        if (this.peekWord() !== 'file')
          this.fail(
            `a sound declaration needs 'file' after its name`,
            'example: sound "pop" file "assets/pop.wav";',
            'FR113'
          );
        return this.parseAssetDecl('sound', name);
      }
      case 'lists': {
        this.expectChar('[');
        const name = this.parseStringLiteral();
        this.expectChar(']');
        const listF = keyedField('LIST', { type: 'list', name, id: null });
        this.skipWS();
        if (this.peek() === '[') {
          this.i++;
          const idx = this.parseExpr();
          this.expectChar(']');
          this.skipWS();
          if (this.peek() === '=' && this.peek(1) !== '=') {
            this.i++;
            const v = this.parseInputValue();
            this.tryChar(';');
            return makeCall('data_replaceitemoflist', [keyedInput('INDEX', idx), keyedInput('ITEM', v), listF]);
          }

          this.tryChar(';');
          return makeCall('data_itemoflist', [keyedInput('INDEX', idx), listF]);
        }
        this.expectChar('.');
        const method = this.expectIdentifier();
        this.expectChar('(');
        const args = [];
        this.skipWS();
        while (this.peek() !== ')') {
          args.push(this.parseInputValue());
          this.skipWS();
          if (!this.tryChar(',')) break;
          this.skipWS();
        }
        this.expectChar(')');
        this.tryChar(';');
        switch (method) {
          case 'add':
          case 'push':
            return makeCall('data_addtolist', [keyedInput('ITEM', args[0]), listF]);
          case 'delete':
            return makeCall('data_deleteoflist', [keyedInput('INDEX', args[0]), listF]);
          case 'clear':
            return makeCall('data_deletealloflist', [listF]);
          case 'insert':
            return makeCall('data_insertatlist', [keyedInput('INDEX', args[0]), keyedInput('ITEM', args[1]), listF]);
          case 'replace':
            return makeCall('data_replaceitemoflist', [
              keyedInput('INDEX', args[0]),
              keyedInput('ITEM', args[1]),
              listF,
            ]);
          case 'show':
            return makeCall('data_showlist', [listF]);
          case 'hide':
            return makeCall('data_hidelist', [listF]);
          default: {
            const near = closestMatch(method, ['add', 'push', 'delete', 'clear', 'insert', 'replace', 'show', 'hide']);
            return this.fail(
              `lists have no '.${method}(...)' statement${near ? ` - did you mean '.${near}'?` : ''}`,
              'use function calls instead: append(list, v), delete(list, i), insert(list, i, v), replace(list, i, v), set(list, i, v), clear(list), showList(list), hideList(list); or lists["x"][i] = v;',
              'FR106'
            );
          }
        }
      }
      case 'say':
      case 'think': {
        const v = this.parseInputValue();
        this.skipWS();
        if (this.peekWord() === 'for') {
          this.tryIdentifier();
          const secs = this.parseInputValue();
          this.takeAnyWord(TIME_UNITS);
          this.tryChar(';');
          return makeCall(word === 'say' ? 'looks_sayforsecs' : 'looks_thinkforsecs', [
            keyedInput('MESSAGE', v),
            keyedInput('SECS', secs),
          ]);
        }
        this.tryChar(';');
        return makeCall(word === 'say' ? 'looks_say' : 'looks_think', [keyedInput('MESSAGE', v)]);
      }
      case 'goto_mouse':
      case 'goto_random': {
        this.tryChar(';');
        const sentinel = word === 'goto_mouse' ? '_mouse_' : '_random_';
        return makeCall('motion_goto', [keyedInput('TO', menuValueNode('motion_goto_menu', sentinel))]);
      }
      case 'goto_xy': {
        const parens = this.tryCallParens();
        const x = this.parseInputValue();
        this.tryChar(',');
        const y = this.parseInputValue();
        if (parens) this.expectChar(')');
        this.tryChar(';');
        return makeCall('motion_gotoxy', [keyedInput('X', x), keyedInput('Y', y)]);
      }
      case 'change_xy': {
        const dx = this.parseInputValue();
        this.tryChar(',');
        const dy = this.parseInputValue();
        this.tryChar(';');
        const rel = (posOpcode, delta) => ({
          type: 'call',
          value: makeCall('operator_add', [
            keyedInput('NUM1', { type: 'call', value: makeCall(posOpcode, []) }),
            keyedInput('NUM2', delta),
          ]),
        });
        return makeCall('motion_gotoxy', [
          keyedInput('X', rel('motion_xposition', dx)),
          keyedInput('Y', rel('motion_yposition', dy)),
        ]);
      }
      case 'goto': {
        const parens = this.tryCallParens();
        const { x: first, y } = this.parseCoordinates();
        if (parens) this.expectChar(')');
        if (y) {
          this.tryChar(';');
          return makeCall('motion_gotoxy', [keyedInput('X', first), keyedInput('Y', y)]);
        }
        this.tryChar(';');
        return makeCall('motion_goto', [keyedInput('TO', menuInputNode('motion_goto_menu', first))]);
      }
      case 'glide_to_mouse':
      case 'glide_to_random': {
        const secs = this.parseInputValue();
        this.tryChar(';');
        const sentinel = word === 'glide_to_mouse' ? '_mouse_' : '_random_';
        return makeCall('motion_glideto', [
          keyedInput('SECS', secs),
          keyedInput('TO', menuValueNode('motion_glideto_menu', sentinel)),
        ]);
      }
      case 'glide_xy': {
        const secs = this.parseInputValue();
        this.tryChar(',');
        const x = this.parseInputValue();
        this.tryChar(',');
        const y = this.parseInputValue();
        this.tryChar(';');
        return makeCall('motion_glidesecstoxy', [keyedInput('SECS', secs), keyedInput('X', x), keyedInput('Y', y)]);
      }
      case 'glide_to':
      case 'glide': {
        const secs = this.parseInputValue();
        this.takeAnyWord(TIME_UNITS);
        this.skipWS();
        if (word === 'glide_to') this.tryChar(',');
        else if (this.peekWord() === 'to') this.tryIdentifier();
        const { x: first, y } = this.parseCoordinates();
        if (y) {
          this.tryChar(';');
          return makeCall('motion_glidesecstoxy', [
            keyedInput('SECS', secs),
            keyedInput('X', first),
            keyedInput('Y', y),
          ]);
        }
        this.tryChar(';');
        return makeCall('motion_glideto', [
          keyedInput('SECS', secs),
          keyedInput('TO', menuInputNode('motion_glideto_menu', first)),
        ]);
      }
      case 'change_effect':
      case 'set_effect': {
        const effect = this.parseEffectNameToken();
        this.skipWS();
        const connector = this.peekWord();
        const expected = word === 'change_effect' ? 'by' : 'to';
        if (connector === expected) this.tryIdentifier();
        const v = this.parseInputValue();
        this.tryChar(';');
        return makeCall(word === 'change_effect' ? 'looks_changeeffectby' : 'looks_seteffectto', [
          keyedInput(word === 'change_effect' ? 'CHANGE' : 'VALUE', v),
          keyedField('EFFECT', { type: 'array', value: [effect] }),
        ]);
      }
      case 'costume':
      case 'backdrop':
      case 'backdrop_and_wait':
      case 'clone':
      case 'point_towards':
      case 'play_sound':
      case 'play_sound_until_done': {
        if (word === 'costume' || word === 'backdrop') {
          const save = this.snapshot();
          this.skipWS();
          if (this.peek() === '"') {
            const name = this.parseStringLiteral();
            if (this.peekWord() === 'file') {
              return this.parseAssetDecl('costume', name);
            }
          }
          this.restore(save);
        }
        const [opcode, inputKey, menuOpcode] = MENU_ALIASES[word];
        this.skipWS();
        let v = null;
        if (this.peek() !== ';' && this.peek() !== '}' && !this.eof() && this.peek() !== '\n') {
          v = this.parseInputValue();
        }
        this.tryChar(';');
        if (v == null && word === 'clone') v = { type: 'string', value: '_myself_' };
        if (v == null) this.fail(`'${word}' needs a value`, `example: ${word} "name";`, 'FR111');
        return makeCall(opcode, [keyedInput(inputKey, menuInputNode(menuOpcode, v))]);
      }
      case 'point_towards_mouse':
      case 'point_towards_random': {
        this.tryChar(';');
        const sentinel = word === 'point_towards_mouse' ? '_mouse_' : '_random_';
        return makeCall('motion_pointtowards', [
          keyedInput('TOWARDS', menuValueNode('motion_pointtowards_menu', sentinel)),
        ]);
      }
      case 'point_towards_xy': {
        const x = this.parseInputValue();
        this.tryChar(',');
        const y = this.parseInputValue();
        this.tryChar(';');
        return makeCall('motion_pointtowards_xy', [keyedInput('X', x), keyedInput('Y', y)]);
      }
      case 'point_towards_xyfrom': {
        const x = this.parseInputValue();
        this.tryChar(',');
        const y = this.parseInputValue();
        this.tryChar(',');
        const fromx = this.parseInputValue();
        this.tryChar(',');
        const fromy = this.parseInputValue();
        this.tryChar(';');
        return makeCall('motion_pointtowards_xyfrom', [
          keyedInput('X', x),
          keyedInput('Y', y),
          keyedInput('FROMX', fromx),
          keyedInput('FROMY', fromy),
        ]);
      }
      case 'clone_myself': {
        this.tryChar(';');
        return makeCall('control_create_clone_of', [
          keyedInput('CLONE_OPTION', menuValueNode('control_create_clone_of_menu', '_myself_')),
        ]);
      }
      case 'change_sound_effect':
      case 'set_sound_effect': {
        const effect = this.parseEffectNameToken();
        this.skipWS();
        const expected = word === 'change_sound_effect' ? 'by' : 'to';
        if (this.peekWord() === expected) this.tryIdentifier();
        const v = this.parseInputValue();
        this.tryChar(';');
        return makeCall(word === 'change_sound_effect' ? 'sound_changeeffectby' : 'sound_seteffectto', [
          keyedInput('VALUE', v),
          keyedField('EFFECT', { type: 'array', value: [effect] }),
        ]);
      }
      case 'set_rotation_style': {
        const v = this.parseInputValue();
        this.tryChar(';');
        const style = v.type === 'string' ? v.value : String(v.value ?? '');
        return makeCall('motion_setrotationstyle', [keyedField('STYLE', { type: 'array', value: [style] })]);
      }
      case 'set_drag_mode': {
        const v = this.parseInputValue();
        this.tryChar(';');
        const mode = v.type === 'string' ? v.value : String(v.value ?? '');
        return makeCall('sensing_setdragmode', [keyedField('DRAG_MODE', { type: 'array', value: [mode] })]);
      }
      case 'show_variable':
      case 'hide_variable': {
        this.skipWS();
        const name = this.peek() === '"' ? this.parseStringLiteral() : this.expectIdentifier(`after '${word}'`);
        this.tryChar(';');
        return makeCall(word === 'show_variable' ? 'data_showvariable' : 'data_hidevariable', [
          keyedField('VARIABLE', { type: 'array', value: [name] }),
        ]);
      }
      case 'use': {
        const id = this.parseStringLiteral();
        let url = null;
        this.skipWS();
        if (this.peekWord() === 'from') {
          this.tryIdentifier();
          url = this.parseStringLiteral();
        }
        this.tryChar(';');
        return { type: 'useDecl', id, url };
      }
      case 'var':
      case 'cloud': {
        this.skipWS();

        const name = this.peek() === '"' ? this.parseStringLiteral() : this.expectIdentifier(`after '${word}'`);
        this.skipWS();
        this.expectChar('=', `in '${word} ${name} = ...'`);
        this.skipWS();
        let value;
        let isList = false;
        let keep = false;
        if (this.peekWord() === 'keep') {
          this.tryIdentifier();
          keep = true;
          value = null;
          isList = null;
        } else if (this.peek() === '[') {
          value = this.readJSONValue();
          isList = true;
        } else if (this.peekWord() === 'json') {
          this.tryIdentifier();
          this.skipWS();
          this.expectChar('(');
          this.skipWS();
          value = this.readJSONValue();
          this.skipWS();
          this.expectChar(')');
        } else if (this.peek() === '"') {
          value = this.parseStringLiteral();
        } else if (this.peekWord() === 'true' || this.peekWord() === 'false') {
          value = this.tryIdentifier() === 'true';
        } else {
          value = this.parseNumberLiteral().value;
        }
        if (word === 'cloud' && isList) {
          this.fail('cloud lists do not exist in Scratch - only cloud variables', 'use: cloud name = 0;', 'FR112');
        }

        this.skipWS();
        let id = null;
        if (this.peekWord() === 'id') {
          this.tryIdentifier();
          id = this.parseStringLiteral();
        }
        this.tryChar(';');
        return { type: 'varDecl', name, value, isList, cloud: word === 'cloud', id, keep };
      }
      case 'sprite':
      case 'stage': {
        const props = { kind: word };
        this.skipWS();

        if (this.peek() === '"') props.name = this.parseStringLiteral();
        for (;;) {
          this.skipWS();
          const attr = this.peekWord();
          if (attr === 'at') {
            const pos = this.tryAt();
            props.x = pos.x;
            props.y = pos.y;
          } else if (
            attr === 'size' ||
            attr === 'direction' ||
            attr === 'volume' ||
            attr === 'tempo' ||
            attr === 'layer' ||
            attr === 'transparency'
          ) {
            this.tryIdentifier();
            this.skipWS();
            props[attr] = this.parseNumberLiteral().value;
          } else if (attr === 'costume') {
            this.tryIdentifier();
            this.skipWS();
            props.currentCostume = this.parseNumberLiteral().value;
          } else if (attr === 'video') {
            this.tryIdentifier();
            this.skipWS();
            props.videoState = this.peek() === '"' ? this.parseStringLiteral() : this.expectIdentifier(`after 'video'`);
          } else if (attr === 'tts') {
            this.tryIdentifier();
            this.skipWS();
            props.tts = this.parseStringLiteral();
          } else if (attr === 'visible' || attr === 'hidden') {
            this.tryIdentifier();
            props.visible = attr === 'visible';
          } else if (attr === 'draggable') {
            this.tryIdentifier();
            props.draggable = true;
          } else if (attr === 'rotation') {
            this.tryIdentifier();
            props.rotationStyle = this.parseStringLiteral();
          } else {
            break;
          }
        }
        this.tryChar(';');
        return { type: 'spriteDecl', props };
      }
      case 'watch': {
        this.skipWS();
        const kindWord = this.expectIdentifier(`after 'watch'`);
        const isBuiltin = kindWord !== 'var' && kindWord !== 'list';
        let builtinParams = null;
        let name = null;
        if (isBuiltin) {
          builtinParams = {};
          this.skipWS();
          if (this.tryChar('(')) {
            for (;;) {
              this.skipWS();
              if (this.tryChar(')')) break;
              const key = this.expectIdentifier(`in watch ${kindWord} parameters`);
              this.skipWS();
              this.expectChar(':');
              this.skipWS();
              builtinParams[key] = this.parseStringLiteral();
              this.skipWS();
              if (this.tryChar(',')) continue;
              this.skipWS();
              this.expectChar(')');
              break;
            }
          }
        } else {
          this.skipWS();
          name = this.parseStringLiteral();
        }
        const decl = {
          type: 'watchDecl',
          opcode: isBuiltin ? kindWord : null,
          params: builtinParams,
          isList: kindWord === 'list',
          name,
          mode: null,
          x: null,
          y: null,
          width: null,
          height: null,
          visible: true,
          sliderMin: null,
          sliderMax: null,
          isDiscrete: true,
          sprite: null,
          id: null,
        };
        for (;;) {
          this.skipWS();
          const w = this.peekWord();
          if (w === 'at') {
            const pos = this.tryAt();
            decl.x = pos.x;
            decl.y = pos.y;
          } else if (w === 'size') {
            this.tryIdentifier();
            this.skipWS();
            decl.width = this.parseNumberLiteral().value;
            this.expectChar('x');
            decl.height = this.parseNumberLiteral().value;
          } else if (w === 'large' || w === 'slider') {
            this.tryIdentifier();
            decl.mode = w;
          } else if (w === 'range') {
            this.tryIdentifier();
            this.skipWS();
            decl.sliderMin = this.parseNumberLiteral().value;
            this.tryChar(',');
            this.skipWS();
            decl.sliderMax = this.parseNumberLiteral().value;
          } else if (w === 'continuous') {
            this.tryIdentifier();
            decl.isDiscrete = false;
          } else if (w === 'hidden' || w === 'visible') {
            this.tryIdentifier();
            decl.visible = w === 'visible';
          } else if (w === 'sprite') {
            this.tryIdentifier();
            this.skipWS();
            decl.sprite = this.parseStringLiteral();
          } else if (w === 'id') {
            this.tryIdentifier();
            this.skipWS();
            decl.id = this.parseStringLiteral();
          } else {
            break;
          }
        }
        this.tryChar(';');
        return decl;
      }
      case 'comment': {
        const decl = {
          type: 'commentDecl',
          text: '',
          x: 0,
          y: 0,
          width: 200,
          height: 200,
          minimized: false,
          forId: null,
          anchor: 'prev',
        };
        this.skipWS();
        if (this.peek() === '"') decl.text = this.parseStringLiteral();
        for (;;) {
          this.skipWS();
          const w = this.peekWord();
          if (w === 'at') {
            const pos = this.tryAt();
            decl.x = pos.x;
            decl.y = pos.y;
            decl.positioned = true;
          } else if (w === 'size') {
            this.tryIdentifier();
            this.skipWS();
            decl.width = this.parseNumberLiteral().value;
            this.expectChar('x');
            decl.height = this.parseNumberLiteral().value;
          } else if (w === 'minimized') {
            this.tryIdentifier();
            decl.minimized = true;
          } else if (w === 'for') {
            this.tryIdentifier();
            this.skipWS();
            decl.forId = this.parseStringLiteral();
          } else {
            break;
          }
        }
        this.skipWS();
        if (!decl.text && this.peek() === '"') decl.text = this.parseStringLiteral();
        this.tryChar(';');
        return decl;
      }
      case 'platform': {
        const name = this.parseStringLiteral();
        let url = null;
        this.skipWS();
        if (this.peekWord() === 'from') {
          this.tryIdentifier();
          url = this.parseStringLiteral();
        }
        this.tryChar(';');
        return { type: 'platformDecl', name, url };
      }
      case 'dangling_next': {
        this.expectChar('(');
        this.skipWS();
        const id = this.parseStringLiteral();
        this.skipWS();
        this.expectChar(')');
        this.tryChar(';');
        return { type: 'danglingNext', id };
      }
      default: {
        if (SIMPLE_ALIASES[word]) {
          this.tryChar(';');
          return makeCall(SIMPLE_ALIASES[word], []);
        }
        if (UNARY_ALIASES[word]) {
          const [opcode, inputKey] = UNARY_ALIASES[word];
          const v = this.parseInputValue();
          this.takeUnit();
          if (word === 'ask') this.takeWords(['and', 'wait']);
          this.tryChar(';');
          return makeCall(opcode, [keyedInput(inputKey, v)]);
        }
        if (FIELD_ALIASES[word]) {
          const [opcode, fieldKey, fieldValue] = FIELD_ALIASES[word];
          this.tryChar(';');
          return makeCall(opcode, [keyedField(fieldKey, { type: 'array', value: [fieldValue] })]);
        }
        if (UNARY_FIELD_ALIASES[word]) {
          const [opcode, inputKey, fieldKey, fieldValue] = UNARY_FIELD_ALIASES[word];
          const v = this.parseInputValue();
          this.takeUnit();
          this.tryChar(';');
          return makeCall(opcode, [
            keyedInput(inputKey, v),
            keyedField(fieldKey, { type: 'array', value: [fieldValue] }),
          ]);
        }
        this.fail(`'${word}' is a reserved word that can't start a statement here`, null, 'FR114');
      }
    }
  }

  scriptInsideBlock() {
    let wordStart = this.i;
    while (wordStart > 0 && /[A-Za-z0-9_]/.test(this.s[wordStart - 1])) wordStart--;
    const err = new ParseError("this '{' is never closed", null, 'FR104');
    err.resumeAt = wordStart;
    throw err;
  }

  parseDef() {
    if (this.depth > 0) this.scriptInsideBlock();
    this.skipWS();
    this.expectChar('@');
    const ident = this.expectIdentifier();
    this.expectChar('(');
    const params = [];
    this.skipWS();
    if (this.peek() !== ')') {
      for (;;) {
        this.skipWS();

        let isListRef = false;
        const beforeList = this.snapshot();
        if (this.peekWord() === 'list') {
          this.tryIdentifier();
          this.skipWS();
          if (/[A-Za-z_]/.test(this.peek() || '')) isListRef = true;
          else this.restore(beforeList);
        }
        const paramIdent = this.expectIdentifier();
        this.skipWS();

        let name = paramIdent;
        if (this.peek() === '(') {
          this.i++;
          this.skipWS();
          name = this.parseStringLiteral();
          this.skipWS();
          this.expectChar(')');
        }
        params.push({ ident: paramIdent, name, isListRef });
        this.skipWS();
        if (this.tryChar(',')) continue;
        break;
      }
    }
    this.expectChar(')');

    let proccode = null;
    this.skipWS();
    if (this.peek() === '"') {
      proccode = this.parseStringLiteral();
    }

    let warp = false;
    let customcolor = null;
    let returns = null;
    let returnsListRef = false;
    let x = null;
    let y = null;
    for (;;) {
      this.skipWS();
      const word = this.peekWord();
      if (word === 'warp') {
        this.tryIdentifier();
        this.skipWS();
        if (this.peek() === '=') {
          this.i++;
          const w = this.tryIdentifier();
          warp = w === 'true';
        } else {
          warp = true;
        }
      } else if (word === 'color') {
        this.tryIdentifier();
        this.skipWS();
        if (this.peek() === '=') this.i++;
        customcolor = this.parseStringLiteral();
      } else if (word === 'returns') {
        this.tryIdentifier();
        this.skipWS();
        if (this.peekWord() === 'list') {
          this.tryIdentifier();
          returnsListRef = true;
        } else {
          if (this.peek() === '=') this.i++;
          this.skipWS();
          returns = this.peek() === '"' ? this.parseStringLiteral() : String(this.parseNumberLiteral().value);
        }
      } else if (word === 'at') {
        const pos = this.tryAt();
        x = pos.x;
        y = pos.y;
      } else {
        break;
      }
    }

    const body = this.parseBraceBody();
    return { type: 'procDef', ident, proccode, warp, customcolor, returns, returnsListRef, x, y, params, body };
  }

  parseIf() {
    const cond = this.parseCondition();
    this.takeWords(['then']);
    const thenBody = this.parseBraceBody();
    this.skipWS();
    const save = this.snapshot();
    if (this.peekWord() === 'else') {
      this.tryIdentifier();
      this.skipWS();

      let elseBody;
      if (this.peekWord() === 'if') {
        this.tryIdentifier();
        elseBody = [this.parseIf()];
      } else {
        elseBody = this.parseBraceBody();
      }
      return makeCall('control_if_else', [
        keyedInput('CONDITION', cond),
        branchArg('then', thenBody, 'SUBSTACK'),
        branchArg('else', elseBody, 'SUBSTACK2'),
      ]);
    }
    this.restore(save);
    return makeCall('control_if', [keyedInput('CONDITION', cond), branchArg('then', thenBody, 'SUBSTACK')]);
  }

  parseSingleBranch(opcode) {
    const body = this.parseBraceBody();
    return makeCall(opcode, [branchArg('substack', body)]);
  }

  parseBraceBody() {
    this.expectChar('{');
    const braceLine = this.lineAt(this.i - 1);
    this.skipWS();
    const enclosing = [];
    this.pendingLineComments = this.pendingLineComments.filter((c) => {
      if (c.anchor !== 'prev' || this.lineAt(c.start) !== braceLine) return true;
      enclosing.push(c);
      return false;
    });
    this.depth++;
    let stmts;
    try {
      stmts = this.parseStatementList(true);
    } finally {
      this.depth--;
    }
    this.expectChar('}');
    if (!enclosing.length) return stmts;
    const comments = [];
    this.drainLineComments(comments, { havePrev: true, comments: enclosing });
    for (const c of comments) c.anchor = 'enclosing';
    return [...comments, ...stmts];
  }

  parseLooseReporterCall() {
    const save = this.i;
    this.i++;
    const inner = this.parseExpr();
    this.skipWS();
    if (this.tryChar(')') && inner.type === 'call' && inner.value.callee.type === 'procedureCall') {
      this.skipWS();
      if (this.eof() || this.peek() === ';' || this.peek() === '}' || this.lineAt(save) !== this.lineAt(this.i)) {
        inner.value.asExpression = true;
        return inner.value;
      }
    }
    this.restore(save);
    return null;
  }

  parseExprStatementHead() {
    this.skipWS();
    const loose = this.peek() === '(' ? this.parseLooseReporterCall() : null;
    if (loose) return loose;
    const e = this.parseExpr();
    if (e.type === 'call') {
      const call = e.value;

      if (call.callee.type === 'opcode' || call.callee.type === 'identOrMethod') {
        const used = new Set();
        for (let si = 0; ; si++) {
          this.skipWS();
          const at = this.i;
          const label = BRANCH_LABEL.exec(this.s.slice(this.i, this.i + 200));
          if (label) this.i += label[0].length;
          else if (this.peek() !== '{') break;
          const key = label ? label[1] : si === 0 ? 'SUBSTACK' : `SUBSTACK${si + 1}`;
          if (used.has(key)) {
            this.warnings.push(
              this.makeError(
                `the branch ${key} is given twice, so only the last one is kept`,
                'give each branch its own input name',
                'FR123',
                at,
                this.i
              )
            );
          }
          used.add(key);
          const body = this.parseBraceBody();
          call.args.push(branchArg('substack', body, key));
        }
      }
      return call;
    }

    if (e.type === 'arg') {
      const opcode = e.bool ? 'argument_reporter_boolean' : 'argument_reporter_string_number';
      return makeCall(opcode, [keyedField('VALUE', { type: 'array', value: [e.name] })]);
    }
    return makeCall('__bare_value', [keyedField('VALUE', toFieldValueNode(e))], this.lineAt(this.i));
  }

  parseExpr() {
    return this.parseBinaryExpr(1);
  }

  parseBinaryExpr(minPrec) {
    this.skipWS();
    const start = this.i;
    return this.parseBinaryFrom(this.parseUnaryExpr(), minPrec, start);
  }

  parseBinaryFrom(left, minPrec, start = null) {
    for (;;) {
      const found = this.peekBinaryOp();
      if (!found || BINARY_OPS[found.op] < minPrec) break;
      const { op, length } = found;
      const at = this.i;
      this.i += length;
      const right = this.parseBinaryExpr(BINARY_OPS[op] + 1);
      left = combineBinary(left, op, right);
      if (op === '+' || op === '..') annotate(left.value, 'infix', { op, at });
      if (start != null) markSpan(left, start, this.i);
    }
    return left;
  }

  peekBinaryOp() {
    this.skipWS();
    const two = this.s.slice(this.i, this.i + 2);
    if (TWO_CHAR_OPS.has(two)) return { op: two, length: 2 };
    const one = this.peek();
    if (one && ONE_CHAR_OPS.has(one)) return { op: one, length: 1 };
    if (one === '=' && this.inCondition) return { op: '==', length: 1 };
    return this.peekWordOp();
  }

  peekWordOp() {
    if (this.inScriptText) return null;
    const word = this.peekWord();
    const op = Object.hasOwn(WORD_OPS, word) ? WORD_OPS[word] : null;
    if (!op) return null;
    const save = this.i;
    this.i += word.length;
    const waits = this.takeWords(['wait'], () => this.atStatementEnd());
    const isName = /^[ \t]*(=(?!=)|[+-]=|\+\+|--|\.[A-Za-z]|\[)/.test(this.s.slice(this.i, this.i + 40));
    this.i = save;
    return waits || isName ? null : { op, length: word.length };
  }

  atWordNot() {
    if (this.inScriptText || this.peekWord() !== 'not') return false;
    return /^not[ \t]+[A-Za-z0-9_"`@!]/.test(this.s.slice(this.i, this.i + 40));
  }

  parseUnaryExpr() {
    this.skipWS();
    const start = this.i;
    if (this.peek() === '!' && this.peek(1) !== '=') {
      this.i++;
      const operand = this.parseUnaryExpr();
      return markSpan(
        { type: 'call', value: makeCall('operator_not', [keyedInput('OPERAND', operand)]) },
        start,
        this.i
      );
    }
    if (this.atWordNot()) {
      this.tryIdentifier();
      const operand = this.parseBinaryExpr(COMPARISON_PREC);
      return markSpan(
        { type: 'call', value: makeCall('operator_not', [keyedInput('OPERAND', operand)]) },
        start,
        this.i
      );
    }
    return markSpan(this.parsePostfixMethods(this.parsePrimary()), start, this.i);
  }

  parsePostfixMethods(expr) {
    return this.outsideScriptText(() => this.readPostfixMethods(expr));
  }

  readPostfixMethods(expr) {
    for (;;) {
      this.skipWS();
      if (this.peek() !== '.' || this.peek(1) === '.') return expr;
      const save = this.snapshot();
      this.i++;
      const name = this.tryIdentifier();
      this.skipWS();
      if (name === 'letter' && this.peek() === '(') {
        this.i++;
        const index = this.parseExpr();
        this.skipWS();
        this.expectChar(')');
        expr = {
          type: 'call',
          value: makeCall('operator_letter_of', [keyedInput('LETTER', index), keyedInput('STRING', expr)]),
        };
        continue;
      }
      const m = name && STDLIB_METHODS[name];
      if (!m || this.peek() !== '(') {
        this.restore(save);
        return expr;
      }
      this.i++;
      const args = [{ kind: 'positional', value: expr }];
      this.skipWS();
      if (this.peek() !== ')') {
        for (;;) {
          args.push({ kind: 'positional', value: this.parseInputValue() });
          this.skipWS();
          if (this.tryChar(',')) continue;
          break;
        }
      }
      this.expectChar(')');
      if (args.length !== m.argc) {
        this.fail(
          `.${name}(...) takes ${m.argc - 1} argument${m.argc === 2 ? '' : 's'} after the receiver`,
          `stdlib method from import "${m.module}"`,
          'FR116'
        );
      }
      expr = {
        type: 'call',
        value: { type: 'call', callee: { type: 'procedureCall', name: m.ident, line: this.lineAt(save) }, args },
      };
    }
  }

  parseInputValue() {
    this.skipWS();
    const start = this.i;
    const v = this.parseExpr();
    this.skipWS();
    if (this.peek() === '?' && this.peek(1) === '?') {
      const at = this.i;
      this.i += 2;
      this.skipWS();
      if (this.peekWord() === 'shadow') this.tryIdentifier();
      const sh = this.parseExpr();
      if (!HIDDEN_VALUE_TYPES.has(sh.type) || (sh.type === 'call' && !isShadowBlockCall(sh.value))) {
        this.fail(
          'the hidden value after ?? has to be a plain value or a shadow block',
          'a variable, list, reporter or expression cannot sit under another reporter; use a string or a number',
          'FR122'
        );
      }
      if (VISIBLE_LITERAL_TYPES.has(v.type)) {
        this.warnings.push(
          this.makeError(
            'nothing is hidden under a plain value, so the part after ?? is ignored',
            'only a reporter or variable can hide a value under it',
            'FR123',
            start,
            this.i
          )
        );
        return v;
      }
      return { type: 'obscured', active: v, shadow: sh, at };
    }
    return v;
  }

  parsePrimary() {
    const inScriptText = this.inScriptText;
    return this.outsideScriptText(() => this.readPrimary(inScriptText));
  }

  readPrimary(inScriptText) {
    this.skipWS();
    if (this.eof())
      this.fail(
        'expected a value but reached the end of the file',
        'a block above is probably missing its closing }',
        'FR108'
      );
    const ch = this.peek();

    if (ch === '(') return this.parseParenExpr();
    if (ch === '"') {
      const from = this.i;
      const value = this.parseStringLiteral();
      return { type: 'string', value, span: [from, this.i] };
    }
    if (ch === '`') return this.parseTemplateLiteral();
    if (ch === '@') return this.parseProcCallExpr();
    if (ch === '[' || ch === '{') return { type: 'json', value: this.readJSONValue() };
    if (ch === '-' || /[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(this.peek(1)))) return this.parseNumberLiteral();

    const wordStart = this.i;
    const word = this.tryIdentifier();
    if (word == null)
      this.fail(
        `expected a value but found ${this.describeHere()}`,
        'values are numbers, "strings", variable names, vars["..."], lists["..."], or block calls like sensing.timer()',
        'FR108'
      );

    if (this.peek() === '[' && !inScriptText && !['sprites', 'lists', 'vars'].includes(word))
      return this.parseListPostfix(word);
    const phrase = inScriptText ? null : this.tryReporterPhrase(word);
    if (phrase) return phrase;

    if (word === 'true') return { type: 'boolean', value: true };
    if (word === 'false') return { type: 'boolean', value: false };
    if (word === 'null') return { type: 'null' };

    if (word === 'shadow') {
      this.skipWS();
      const nx = this.peek();
      if (nx === '@' || (nx && /[A-Za-z_]/.test(nx))) {
        const inner = this.parsePrimary();
        if (inner.type === 'call') return { ...inner, shadow: true };
        return inner;
      }
    }

    if (word === 'raw' && this.peek() === '(') {
      const rawSave = this.snapshot();
      this.i++;
      this.skipWS();
      if (this.peek() === '"') {
        const opcode = this.parseStringLiteral();
        this.skipWS();
        this.tryChar(',');
        const args = this.parseKeyedArgs();
        this.expectChar(')');
        return { type: 'call', value: makeCall(opcode, args, this.lineAt(wordStart)) };
      }
      this.restore(rawSave);
    }

    if (word === 'var' || word === 'list' || word === 'broadcast' || word === 'arg') {
      return this.parseNamedRefCall(word);
    }
    if (word === 'js' && this.peek() === '(') {
      this.i++;
      const values = this.parseKeyedArgs().map((arg) => arg.value);
      this.expectChar(')');
      return { type: 'call', value: makeVariadicCall('patching_jsreporter', values, 'ARG') };
    }
    if (word === 'js' && this.peek() === '.') {
      const save = this.snapshot();
      this.i++;
      if (this.tryIdentifier() === 'bool' && this.tryChar('(')) {
        const values = this.parseKeyedArgs().map((arg) => arg.value);
        this.expectChar(')');
        return { type: 'call', value: makeVariadicCall('patching_jsboolean', values, 'ARG') };
      }
      this.restore(save);
    }
    if (word === 'sprites' && this.peek() === '[') {
      this.i++;
      const name = this.parseStringLiteral();
      this.skipWS();
      this.expectChar(']');
      this.expectChar('.');
      let prop;
      if (this.peekWord() === 'vars') {
        this.tryIdentifier();
        this.expectChar('[');
        prop = this.parseStringLiteral();
        this.skipWS();
        this.expectChar(']');
      } else {
        const ident = this.expectIdentifier();
        prop = SPRITE_PROPS[ident] || SPRITE_PROPS[camelToSnake(ident)];
        if (!prop) {
          const near = closestMatch(ident, Object.keys(SPRITE_PROPS).map(snakeToCamel));
          this.fail(
            `sprites have no '.${ident}' property${near ? ` - did you mean '.${near}'?` : ''}`,
            'properties: .x .y .direction .size .volume .costumeNumber .costumeName .backdropNumber .backdropName, or .vars["name"] for that sprite\'s variables',
            'FR107'
          );
        }
      }
      const menu = {
        type: 'call',
        value: makeCall('sensing_of_object_menu', [{ kind: 'positional', value: { type: 'string', value: name } }]),
      };
      return {
        type: 'call',
        value: makeCall('sensing_of', [
          keyedInput('OBJECT', menu),
          keyedField('PROPERTY', { type: 'array', value: [prop] }),
        ]),
      };
    }
    if (word === 'lists' && this.peek() === '[') {
      this.i++;
      const name = this.parseStringLiteral();
      this.skipWS();
      this.expectChar(']');
      return this.parseListPostfix(name);
    }
    if (word === 'vars' && this.peek() === '[') {
      this.i++;
      const name = this.parseStringLiteral();
      this.skipWS();
      this.expectChar(']');
      return { type: 'var', name, id: null };
    }

    this.skipWS();
    if ((LIST_CMD_FN[word] || LIST_RPT_FN[word]) && this.peek() === '(') {
      const [opcode, keys] = LIST_CMD_FN[word] || LIST_RPT_FN[word];
      this.i++;
      const listRef = this.parseExpr();
      if (listRef.type !== 'ident' && listRef.type !== 'list') {
        this.fail(`${word}(...) needs a list as its first argument (a name or lists["..."])`, null, 'FR106');
      }
      const inputs = [];
      for (const k of keys) {
        this.expectChar(',');
        inputs.push(keyedInput(k, this.parseExpr()));
      }
      this.skipWS();
      this.expectChar(')');
      return {
        type: 'call',
        value: makeCall(opcode, [...inputs, keyedField('LIST', { type: 'list', name: listRef.name, id: null })]),
      };
    }
    if ((word === 'min' || word === 'max') && this.peek() === '(') {
      this.i++;
      const values = this.parseKeyedArgs().map((arg) => arg.value);
      this.expectChar(')');
      return { type: 'call', value: makeVariadicCall(`operator_${word}`, values, 'NUM') };
    }
    if (FUNC_SUGAR[word] && this.peek() === '(') {
      const [opcode, keys] = FUNC_SUGAR[word];
      this.i++;
      const args = [];
      for (let k = 0; k < keys.length; k++) {
        if (k) this.tryChar(',');
        args.push(keyedInput(keys[k], this.parseExpr()));
      }
      this.skipWS();
      this.expectChar(')');
      return { type: 'call', value: makeCall(opcode, args) };
    }
    if (UNARY_SUGAR.has(word) && this.peek() === '(') {
      this.i++;
      const arg = this.parseExpr();
      this.skipWS();
      this.tryChar(',');
      this.skipWS();
      this.expectChar(')');
      if (word === 'round') return { type: 'call', value: makeCall('operator_round', [keyedInput('NUM', arg)]) };
      if (word === 'not') return { type: 'call', value: makeCall('operator_not', [keyedInput('OPERAND', arg)]) };
      const opName = MATHOP_NAME[word] || word;
      return {
        type: 'call',
        value: makeCall('operator_mathop', [
          keyedField('OPERATOR', { type: 'array', value: [opName] }),
          keyedInput('NUM', arg),
        ]),
      };
    }
    if (REPORTER_NULLARY[word] && this.peek() === '(') {
      this.i++;
      this.skipWS();
      this.expectChar(')');
      return { type: 'call', value: makeCall(REPORTER_NULLARY[word], []) };
    }
    if (REPORTER_FIELD[word] && this.peek() === '(') {
      this.i++;
      this.skipWS();
      this.expectChar(')');
      const [opcode, fk, fv] = REPORTER_FIELD[word];
      return { type: 'call', value: makeCall(opcode, [keyedField(fk, { type: 'array', value: [fv] })]) };
    }
    if (REPORTER_MENU_SUGAR[word] && this.peek() === '(') {
      const [opcode, key, menuOpcode, sentinel] = REPORTER_MENU_SUGAR[word];
      this.i++;
      this.skipWS();
      let v;
      if (sentinel != null) {
        v = menuValueNode(menuOpcode, sentinel);
      } else {
        v = menuInputNode(menuOpcode, this.parseExpr());
      }
      this.skipWS();
      this.expectChar(')');
      return { type: 'call', value: makeCall(opcode, [keyedInput(key, v)]) };
    }
    const hasArguments = this.peek() === '(' && !/^\(\s*\)/.test(this.s.slice(this.i, this.i + 200));
    if (Object.hasOwn(REPORTER_CASE_SUGAR, word) && hasArguments) {
      this.i++;
      const text = this.parseInputValue();
      this.expectChar(')');
      return {
        type: 'call',
        value: makeCall('operator_change_case', [
          keyedInput('STRING', text),
          keyedField('CASE', { type: 'array', value: [REPORTER_CASE_SUGAR[word]] }),
        ]),
      };
    }
    if (Object.hasOwn(REPORTER_FUNC_SUGAR, word) && hasArguments) {
      const [opcode, keys] = REPORTER_FUNC_SUGAR[word];
      this.i++;
      const args = [];
      for (let k = 0; k < keys.length; k++) {
        if (k) this.tryChar(',');
        args.push(keyedInput(keys[k], this.parseExpr()));
      }
      this.skipWS();
      this.expectChar(')');
      return { type: 'call', value: makeCall(opcode, args) };
    }

    if (this.peek() === '.' && this.peek(1) !== '.') {
      const dotSave = this.snapshot();
      this.i++;
      if (this.tryIdentifier() === 'length') {
        this.skipWS();
        if (this.peek() !== '(') {
          return {
            type: 'call',
            value: makeCall('data_lengthoflist', [keyedField('LIST', { type: 'list', name: word, id: null })]),
          };
        }
      }
      this.restore(dotSave);
    }

    let callee = word;
    while (this.peek() === '.' && this.peek(1) !== '.') {
      const dotSave = this.snapshot();
      this.i++;
      const part = this.expectIdentifier();

      if (callee === word) {
        this.skipWS();
        if (this.peek() === '(') {
          this.i++;
          const args = this.parseKeyedArgs();
          this.expectChar(')');
          if (args.some((a) => a.kind !== 'positional')) {
            return { type: 'call', value: makeCall(`${word}_${part}`, args, this.lineAt(wordStart)) };
          }
          return {
            type: 'call',
            value: {
              type: 'call',
              callee: { type: 'identOrMethod', ident: word, method: part, line: this.lineAt(dotSave) },
              args,
            },
          };
        }
      }
      callee += `_${part}`;
      this.skipWS();
    }

    if (this.peek() === '(') {
      this.i++;
      const args = this.parseKeyedArgs();
      this.expectChar(')');
      return { type: 'call', value: makeCall(callee, args, this.lineAt(wordStart)) };
    }

    if (callee !== word) this.failPropertyRead(word, callee.slice(word.length + 1));
    if (callee !== word)
      this.fail(
        `'${callee.replace(/_/g, '.')}' looks like a block but has no (arguments)`,
        `write ${callee.replace(/_/g, '.')}(...) - use () even when there are no arguments`,
        'FR105'
      );

    return { type: 'ident', name: word };
  }

  failPropertyRead(owner, property) {
    if (owner === 'mouse' && (property === 'x' || property === 'y')) {
      this.fail(`'mouse.${property}' is not a value`, `write mouse${property.toUpperCase()}`, 'FR105');
    }
    if (SPRITE_PROPS[camelToSnake(property)]) {
      this.fail(
        `'${owner}.${property}' is not a value`,
        `to read another sprite, write sprites["${owner}"].${property}`,
        'FR105'
      );
    }
  }

  tryReporterPhrase(word) {
    if (word === 'mouse' && this.takeWords(['down'])) {
      return { type: 'call', value: makeCall(REPORTER_NULLARY.mouseDown, []) };
    }
    if (word === 'key') return this.tryKeyPhrase();
    if (word !== 'touching') return null;
    const [opcode, key, menuOpcode] = REPORTER_MENU_SUGAR.touching;
    let target = null;
    if (this.takeWords(['edge'])) target = menuValueNode(menuOpcode, '_edge_');
    else if (this.takeWords(['mouse', 'pointer']) || this.takeWords(['mouse']))
      target = menuValueNode(menuOpcode, '_mouse_');
    else if (this.peekSameLine() === '"') target = menuInputNode(menuOpcode, this.parsePrimary());
    return target && { type: 'call', value: makeCall(opcode, [keyedInput(key, target)]) };
  }

  tryKeyPhrase() {
    const save = this.i;
    const [opcode, key, menuOpcode] = REPORTER_MENU_SUGAR.keyPressed;
    const words = [];
    if (this.peekSameLine() === '"') words.push(this.parseStringLiteral());
    else
      while (words.length < 2 && this.atValueStart() && this.peekWord() !== 'pressed') words.push(this.tryIdentifier());
    if (words.length && !words.includes(null) && this.takeWords(['pressed'])) {
      return {
        type: 'call',
        value: makeCall(opcode, [keyedInput(key, menuValueNode(menuOpcode, words.join(' ')))]),
      };
    }
    this.i = save;
    return null;
  }

  parseListPostfix(name) {
    const listF = keyedField('LIST', { type: 'list', name, id: null });
    this.skipWS();
    if (this.peek() === '[') {
      this.i++;
      const idx = this.parseExpr();
      this.expectChar(']');
      return { type: 'call', value: makeCall('data_itemoflist', [keyedInput('INDEX', idx), listF]) };
    }
    if (this.peek() === '.' && this.peek(1) !== '.') {
      this.i++;
      const method = this.expectIdentifier();
      if (method === 'length') {
        this.skipWS();
        if (this.peek() === '(') {
          this.i++;
          this.skipWS();
          this.expectChar(')');
        }
        return { type: 'call', value: makeCall('data_lengthoflist', [listF]) };
      }
      this.expectChar('(');
      const arg = this.parseExpr();
      this.skipWS();
      this.expectChar(')');
      if (method === 'contains') {
        return { type: 'call', value: makeCall('data_listcontainsitem', [keyedInput('ITEM', arg), listF]) };
      }
      if (method === 'indexof') {
        return { type: 'call', value: makeCall('data_itemnumoflist', [keyedInput('ITEM', arg), listF]) };
      }
      if (method === 'item') {
        return { type: 'call', value: makeCall('data_itemoflist', [keyedInput('INDEX', arg), listF]) };
      }
      {
        const near = closestMatch(method, ['length', 'contains', 'indexof', 'item']);
        this.fail(
          `lists have no '.${method}(...)' reporter${near ? ` - did you mean '.${near}'?` : ''}`,
          'use function calls instead: get(list, i), item(list, i), hasItem(list, v), indexOf(list, v); lists["x"][i] also reads an item',
          'FR106'
        );
      }
    }
    return { type: 'list', name, id: null };
  }

  parseNamedRefCall(kind) {
    this.expectChar('(');
    this.skipWS();
    const name = this.parseStringLiteral();
    this.skipWS();
    let id = null;
    if (this.tryChar(',')) {
      this.skipWS();
      id = this.parseStringLiteral();
    }
    this.skipWS();
    this.expectChar(')');
    if (kind === 'arg' && id === 'boolean') return { type: kind, name, id: null, bool: true };
    return { type: kind, name, id };
  }

  parseProcCallExpr() {
    const startPos = this.i;
    this.expectChar('@');
    const ident = this.expectIdentifier();
    let args = [];
    if (this.peekSameLine() === '(' || !this.atStatementEnd()) {
      this.expectChar('(');
      args = this.parseKeyedArgs();
      this.expectChar(')');
    }
    return {
      type: 'call',
      value: { type: 'call', callee: { type: 'procedureCall', name: ident, line: this.lineAt(startPos) }, args },
    };
  }

  parseParenExpr() {
    this.expectChar('(');
    const e = this.parseInputValue();
    this.skipWS();
    this.expectChar(')');
    if (e.type === 'call') annotate(e.value, 'inParens', true);
    return e;
  }

  parseNumberLiteral() {
    const start = this.i;
    if (this.peek() === '-') this.i++;
    while (!this.eof() && /[0-9]/.test(this.peek())) this.i++;
    if (this.peek() === '.' && /[0-9]/.test(this.peek(1))) {
      this.i++;
      while (!this.eof() && /[0-9]/.test(this.peek())) this.i++;
    }
    if ((this.peek() === 'e' || this.peek() === 'E') && /[0-9+-]/.test(this.peek(1) || '')) {
      this.i++;
      if (this.peek() === '+' || this.peek() === '-') this.i++;
      while (!this.eof() && /[0-9]/.test(this.peek())) this.i++;
    }
    const text = this.s.slice(start, this.i);
    if (!text || text === '-') this.fail(`expected a number but found ${this.describeHere()}`, null, 'FR108');
    return { type: 'number', value: Number(text), raw: text };
  }

  parseStringLiteral() {
    this.skipWS();
    if (this.peek() !== '"') this.fail(`expected a "quoted string" but found ${this.describeHere()}`, null, 'FR100');

    if (this.s.startsWith('"""', this.i)) {
      this.i += 3;
      const end = this.s.indexOf('"""', this.i);
      if (end < 0) {
        this.fail(
          'this """ string never closes - missing the ending \'"""\'',
          'triple-quoted strings are raw: no escapes, closed by """',
          'FR102'
        );
      }
      const result = this.s.slice(this.i, end).replace(/\r\n/g, '\n');
      this.i = end + 3;
      return result;
    }
    this.i++;
    let result = '';
    while (!this.eof() && this.peek() !== '"') {
      if (this.peek() === '\n') {
        this.fail(
          "this string never closes - missing the ending '\"' before the end of the line",
          'strings cannot contain raw line breaks; use \\n for a newline character',
          'FR102'
        );
      }
      const ch = this.next();
      if (ch === '\\') {
        result += this.readEscape();
      } else {
        result += ch;
      }
    }
    if (this.peek() !== '"')
      this.fail(
        "this string never closes - missing the ending '\"'",
        'strings use double quotes: "like this"; escape inner quotes as \\"',
        'FR102'
      );
    this.i++;
    return result;
  }

  readEscape() {
    const nx = this.next();
    const simple = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[nx];
    if (simple) return simple;
    if (nx === 'u' && /^[0-9a-fA-F]{4}$/.test(this.s.slice(this.i, this.i + 4))) {
      const code = parseInt(this.s.slice(this.i, this.i + 4), 16);
      this.i += 4;
      return String.fromCharCode(code);
    }
    return nx ?? '';
  }

  parseTemplateLiteral() {
    this.expectChar('`');
    let literal = '';
    let result = null;
    const append = (value) => {
      result =
        result === null
          ? value
          : {
              type: 'call',
              value: makeCall('operator_join', [keyedInput('STRING1', result), keyedInput('STRING2', value)]),
            };
    };
    while (!this.eof()) {
      const ch = this.next();
      if (ch === '`') {
        if (literal || result === null) append({ type: 'string', value: literal });
        return result;
      }
      if (ch === '\\') {
        if (this.eof()) this.fail('unterminated template string', null, 'FR118');
        literal += this.readEscape();
        continue;
      }
      if (ch === '$' && this.peek() === '{') {
        this.i++;
        if (literal) append({ type: 'string', value: literal });
        literal = '';
        append(this.parseExpr());
        this.expectChar('}');
        continue;
      }
      literal += ch;
    }
    this.fail('unterminated template string', null, 'FR118');
  }

  outsideScriptText(parse) {
    const outer = this.inScriptText;
    this.inScriptText = false;
    try {
      return parse();
    } finally {
      this.inScriptText = outer;
    }
  }

  parseKeyedArgs() {
    const args = [];
    this.skipWS();
    if (this.peek() === ')') return args;
    for (;;) {
      const argStart = this.snapshot();
      let arg = null;
      if (this.looksKeyedArg()) {
        try {
          arg = this.parseKeyedArg();
        } catch {
          this.restore(argStart);
        }
      }
      if (!arg) {
        const value = this.parseInputValue();
        arg = { kind: 'positional', value };
      }
      args.push(arg);
      this.skipWS();
      if (this.tryChar(',')) continue;
      if (this.peek() !== ')') {
        this.fail(
          `expected ',' or ')' after an argument but found ${this.describeHere()}`,
          "arguments look like name: value, separated by commas - did you forget the ':' or a comma?",
          'FR109'
        );
      }
      break;
    }
    return args;
  }

  looksKeyedArg() {
    const save = this.snapshot();
    this.skipWS();
    let ok = false;
    if (this.peek() === '[') {
      ok = true;
    } else {
      const start = this.i;
      while (!this.eof() && /[A-Za-z0-9_]/.test(this.peek())) this.i++;
      if (this.i > start) {
        const word = this.s.slice(start, this.i);
        this.skipWS();
        const ch = this.peek();
        if (ch === ':' || (ch === '=' && this.peek(1) !== '=')) ok = true;
        else if (word === 'field' && ch !== ',' && ch !== ')') ok = true;
      }
    }
    this.restore(save);
    return ok;
  }

  parseKeyedArg() {
    this.skipWS();
    let forceField = false;
    const maybeField = this.snapshot();
    const maybeKeyword = this.tryIdentifier();
    if (maybeKeyword === 'field') {
      this.skipWS();
      if (this.peek() !== ':' && this.peek() !== '=' && this.peek() !== ',' && this.peek() !== ')') {
        forceField = true;
      } else {
        this.restore(maybeField);
      }
    } else {
      this.restore(maybeField);
    }

    const key = this.parseArgKey();
    this.skipWS();
    let token;
    if (forceField) {
      this.expectChar(':');
      token = ':';
    } else if (this.tryChar('=')) token = '=';
    else if (this.tryChar(':')) token = ':';
    else
      this.fail(
        `expected ':' after the argument name '${key}' but found ${this.describeHere()}`,
        `arguments look like ${key}: value`,
        'FR110'
      );
    const value = this.parseInputValue();
    const sep = forceField || (token === ':' && isLegacyFieldArg(key, value)) ? 'field' : 'input';
    return { kind: 'keyed', sep, key, value };
  }

  parseArgKey() {
    this.skipWS();
    if (this.peek() === '[') {
      this.i++;
      const s = this.parseStringLiteral();
      this.skipWS();
      this.expectChar(']');
      return s;
    }

    const start = this.i;
    while (!this.eof() && /[A-Za-z0-9_]/.test(this.peek())) this.i++;
    if (this.i === start) this.fail(`expected an argument name but found ${this.describeHere()}`, null, 'FR100');
    return this.s.slice(start, this.i);
  }

  readJSONValue() {
    const start = this.i;
    this.skipBalancedJSON();
    const text = this.s.slice(start, this.i);
    return JSON.parse(text);
  }

  skipBalancedJSON() {
    const open = this.peek();
    const close = open === '[' ? ']' : '}';
    let depth = 0;
    while (!this.eof()) {
      const ch = this.next();
      if (ch === '"') {
        while (!this.eof() && this.peek() !== '"') {
          if (this.next() === '\\') this.next();
        }
        if (!this.eof()) this.next();
        continue;
      }
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) return;
      }
    }
    this.fail(`this ${open === '[' ? 'JSON array' : 'JSON object'} never closes - missing '${close}'`, null, 'FR117');
  }
}

const BINARY_OPCODES = {
  '+': ['operator_add', 'NUM1', 'NUM2'],
  '-': ['operator_subtract', 'NUM1', 'NUM2'],
  '*': ['operator_multiply', 'NUM1', 'NUM2'],
  '/': ['operator_divide', 'NUM1', 'NUM2'],
  '%': ['operator_mod', 'NUM1', 'NUM2'],
  '..': ['operator_join', 'STRING1', 'STRING2'],
  '++': ['operator_join', 'STRING1', 'STRING2'],
  '==': ['operator_equals', 'OPERAND1', 'OPERAND2'],
  '<': ['operator_lt', 'OPERAND1', 'OPERAND2'],
  '>': ['operator_gt', 'OPERAND1', 'OPERAND2'],
  '&&': ['operator_and', 'OPERAND1', 'OPERAND2'],
  '||': ['operator_or', 'OPERAND1', 'OPERAND2'],
};
const NEGATED_OPCODES = { '!=': '==', '<=': '>', '>=': '<' };

function isIdentStart(c) {
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
}

function isIdentPart(c) {
  return isIdentStart(c) || (c >= 48 && c <= 57);
}

function annotate(node, key, value) {
  Object.defineProperty(node, key, { value, configurable: true });
}

function markSpan(node, start, end) {
  if (node && node.type === 'call' && node.value && !node.value.span) node.value.span = [start, end];
  return node;
}

function combineBinary(left, op, right) {
  const negated = NEGATED_OPCODES[op];
  if (negated) {
    const inner = combineBinary(left, negated, right);
    return { type: 'call', value: makeCall('operator_not', [keyedInput('OPERAND', inner)]) };
  }
  const [opcode, k1, k2] = BINARY_OPCODES[op];
  return { type: 'call', value: makeCall(opcode, [keyedInput(k1, left), keyedInput(k2, right)]) };
}

function isLegacyFieldArg(key, value) {
  if (!LEGACY_FIELD_KEYS.has(key)) return false;
  if (value?.type === 'json' || value?.type === 'array') return true;
  if (key === 'VARIABLE') return value?.type === 'var';
  if (key === 'LIST') return value?.type === 'list';
  if (key === 'BROADCAST_OPTION') return value?.type === 'broadcast';
  return false;
}

function broadcastName(v) {
  if (v && v.type === 'ident') return { type: 'string', value: v.name };
  return v;
}

function parseEffectName(name) {
  return String(name).replace(/_/g, ' ').toUpperCase();
}

function concatAssignment(fieldValue, receiver, value) {
  return makeCall('data_setvariableto', [
    keyedField('VARIABLE', fieldValue),
    keyedInput('VALUE', {
      type: 'call',
      value: makeCall('operator_join', [keyedInput('STRING1', receiver), keyedInput('STRING2', value)]),
    }),
  ]);
}

function makeCall(opcode, args, line) {
  return {
    type: 'call',
    callee: line ? { type: 'opcode', name: opcode, line } : { type: 'opcode', name: opcode },
    args,
  };
}

function makeVariadicCall(opcode, values, prefix) {
  const args = values.map((value, i) => keyedInput(`${prefix}${i + 1}`, value));
  args.push({
    kind: 'keyed',
    sep: 'field',
    key: 'mutation',
    value: { type: 'json', value: { tagName: 'mutation', children: [], itemcount: String(values.length) } },
  });
  return makeCall(opcode, args);
}
function menuValueNode(menuOpcode, value) {
  return { type: 'call', value: makeCall(menuOpcode, [{ kind: 'positional', value: { type: 'string', value } }]) };
}
function menuInputNode(menuOpcode, node) {
  if (node && node.type === 'string') {
    const menu = menuValueNode(menuOpcode, node.value);
    menu.value.textSpan = node.span;
    return menu;
  }
  return node;
}
function keyedInput(key, value) {
  return { kind: 'keyed', sep: 'input', key, value };
}
function keyedField(key, value) {
  return { kind: 'keyed', sep: 'field', key, value };
}
function branchArg(key, body, wireKey) {
  return { kind: 'branch', key, body, wireKey: wireKey || null };
}

function toFieldValueNode(e) {
  switch (e.type) {
    case 'string':
      return { type: 'array', value: [e.value] };
    case 'ident':
      return { type: 'array', value: [e.name] };
    case 'number':
      return { type: 'array', value: [String(e.value)] };
    case 'boolean':
      return { type: 'array', value: [String(e.value)] };
    case 'var':
    case 'list':
    case 'broadcast':
      return { type: 'array', value: [e.name, e.id] };
    case 'json':
      return { type: 'array', value: Array.isArray(e.value) ? e.value : [e.value] };
    default:
      return { type: 'array', value: [''] };
  }
}

export { BRANCH_SUBSTACK_OPCODES, LEGACY_FIELD_KEYS, STATEMENT_KEYWORDS };

export const ALIAS_TABLES = {
  SIMPLE_ALIASES,
  UNARY_ALIASES,
  FIELD_ALIASES,
  UNARY_FIELD_ALIASES,
  MENU_ALIASES,
  FUNC_SUGAR,
  LIST_CMD_FN,
  LIST_RPT_FN,
  UNARY_SUGAR,
  REPORTER_NULLARY,
  REPORTER_FIELD,
  REPORTER_MENU_SUGAR,
  REPORTER_FUNC_SUGAR,
  REPORTER_CASE_SUGAR,
  SPRITE_PROPS,
};

export { makeCall, menuValueNode, snakeToCamel };
