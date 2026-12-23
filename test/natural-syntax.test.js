import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseFractch } from '../src/parse.js';
import { checkProject } from '../src/check.js';
import { buildProjectFromBuildDir } from '../src/pack.js';
import { emitTarget, buildTarget } from '../src/target.js';
import { liveContext } from './helpers/live-context.js';
import { packFiles } from './helpers/project.js';

const CAT = 'var score = 0;\nvar inv = [];\ndef @reset() {\n  hide;\n}\nwhen flag {\n  show;\n}\n';

async function editor(cat = CAT) {
  const ctx = liveContext(
    await packFiles({
      'Stage/main.fractch': 'var g = 0;\n',
      'Player/main.fractch': 'when flag {\n  hide;\n}\n',
      'Cat/main.fractch': cat,
    })
  );
  const target = ctx.targets.find((t) => t.name === 'Cat');
  return { ctx, target, previous: emitTarget(ctx, target.id) };
}

function rebuild({ ctx, target, previous }, text) {
  const built = buildTarget(ctx, target.id, text, { previous, verifyRoundTrip: true });
  const errors = built.diagnostics.filter((d) => d.severity === 'error');
  const warnings = built.diagnostics.filter((d) => d.severity === 'warning');
  if (errors.length) return { errors, warnings, body: null };
  const after = { ...ctx, targets: ctx.targets.map((t) => (t.id === target.id ? built.target : t)) };
  const out = emitTarget(after, target.id).text;
  const lines = out.slice(out.indexOf('when flag')).trim().split('\n').slice(1, -1);
  return { errors, warnings, body: lines.map((l) => l.trim()).join(' ') };
}

const write = (env, line) => rebuild(env, env.previous.text.replace('show;', line));

function firstFix(env, line) {
  const text = env.previous.text.replace('show;', line);
  const { warnings } = rebuild(env, text);
  const edits = [...warnings[0].fix.edits].sort((a, b) => b.from - a.from);
  const fixed = edits.reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), text);
  return rebuild(env, fixed);
}

const SAME = [
  ['if score = 10 { hide; }', 'if score == 10 { hide; }'],
  ['if (score = 10) { hide; }', 'if score == 10 { hide; }'],
  ['if score > 1 and score < 5 or true { hide; }', 'if score > 1 && score < 5 || true { hide; }'],
  ['if not score = 5 and not touchingEdge() { hide; }', 'if score != 5 && !touchingEdge() { hide; }'],
  ['if touching edge { hide; }', 'if touchingEdge() { hide; }'],
  ['if touching(Player) or touching mouse pointer { hide; }', 'if touching("Player") || touchingMouse() { hide; }'],
  ['if key space pressed then { hide; }', 'if keyPressed("space") { hide; }'],
  ['if key up arrow pressed { hide; }', 'if keyPressed("up arrow") { hide; }'],
  ['if keyPressed(up) and mouse down { hide; }', 'if keyPressed("up arrow") && mouseDown() { hide; }'],
  ['score++;', 'score += 1;'],
  ['score--;', 'score += -1;'],
  ['inv[2] = inv[1];', 'replace(inv, 2, item(inv, 1));'],
  ['add "a" to inv;', 'append(inv, "a");'],
  ['add (score + 1) to inv;', 'append(inv, score + 1);'],
  ['delete 1 of inv;', 'delete(inv, 1);'],
  ['delete all of inv;', 'clear(inv);'],
  ['insert "a" at 1 of inv;', 'insert(inv, 1, "a");'],
  ['replace item 1 of inv with "b";', 'replace(inv, 1, "b");'],
  ['repeat 10 times { hide; }', 'repeat 10 { hide; }'],
  ['repeat until score = 3 { hide; }', 'until score == 3 { hide; }'],
  ['wait 1 seconds;', 'wait 1;'],
  ['wait until score = 3;', 'waitUntil score == 3;'],
  ['say "hi" for 2 seconds;', 'say "hi" for 2;'],
  ['ask "name?" and wait;', 'ask "name?";'],
  ['broadcast hit and wait;', 'broadcastWait hit;'],
  ['go to x: 10 y: -20;', 'gotoXY 10, -20;'],
  ['goto(1, 2);', 'gotoXY 1, 2;'],
  ['goto (1 + 2) * 3, 4;', 'gotoXY (1 + 2) * 3, 4;'],
  ['go to mouse pointer;', 'gotoMouse;'],
  ['goto random;', 'gotoRandom;'],
  ['goto Player;', 'goto "Player";'],
  ['go to front layer;', 'goFront;'],
  ['go forward 2 layers;', 'goForward 2;'],
  ['glide 1 secs to x: 0 y: 5;', 'glideXY 1, 0, 5;'],
  ['turn right 15 degrees;', 'turn 15;'],
  ['turn left 15;', 'turnLeft 15;'],
  ['turn right -5;', 'turn -5;'],
  ['turn left -90 degrees;', 'turnLeft -90;'],
  ['turn right -.5;', 'turn -.5;'],
  ['point in direction 90;', 'point 90;'],
  ['point towards mouse;', 'pointTowardsMouse;'],
  ['set x to 5;', 'setX 5;'],
  ['change y by -5;', 'changeY -5;'],
  ['set size to 50;', 'setSize 50;'],
  ['set score to 5;', 'score = 5;'],
  ['change score by 2;', 'score += 2;'],
  ['set ghost effect to 50;', 'setEffect ghost to 50;'],
  ['next costume;', 'nextCostume;'],
  ['play sound "pop" until done;', 'playSoundUntilDone "pop";'],
  ['create clone of myself;', 'cloneMyself;'],
  ['delete this clone;', 'deleteClone;'],
  ['stop this script;', 'return;'],
  ['stop other scripts in sprite;', 'stop otherScriptsInSprite;'],
  ['let hp = 3;', 'local hp = 3;'],
  ['@reset;', '@reset();'],
  ['reset();', '@reset();'],
  ['say answer;', 'say answer();'],
  ['say mouseX + costumeNumber;', 'say mouseX() + costumeNumber();'],
  ['say upper(trim(" a "));', 'say upper(trim(" a "));'],
  ['say replaceText("abc", "b", "x");', 'say replaceText("abc", "b", "x");'],
  ['say letters("hello", 1, 3);', 'say letters("hello", 1, 3);'],
];

test('natural spellings build the same blocks as the usual ones', async () => {
  const env = await editor();
  for (const [natural, usual] of SAME) {
    const result = write(env, natural);
    assert.deepEqual(result.errors, [], natural);
    assert.equal(result.body, usual, natural);
  }
});

test('words used in phrases still work as variable and list names', async () => {
  const names = [
    'add',
    'next',
    'set',
    'change',
    'play',
    'start',
    'go',
    'delete',
    'let',
    'key',
    'touching',
    'right',
    'x',
  ];
  const env = await editor(names.map((n) => `var ${n} = 0;\n`).join('') + CAT);
  for (const name of names) {
    for (const line of [`${name} = 5;`, `${name} += 1;`, `say ${name} + 1;`, `say ${name} for 2;`]) {
      const result = write(env, line);
      assert.deepEqual(result.errors, [], line);
      assert.equal(result.body, line, line);
    }
  }
  assert.equal(write(env, 'turn right * 2;').body, 'turn right * 2;');
});

test('list functions keep working next to list phrases', async () => {
  const env = await editor();
  for (const line of ['delete(inv, 1);', 'insert(inv, 1, "a");', 'replace(inv, 1, "a");', 'clear(inv);']) {
    assert.equal(write(env, line).body, line);
    assert.equal(write(env, line.replace('(', ' (')).body, line);
  }
  assert.equal(write(env, 'set(inv, 1, "a");').body, 'replace(inv, 1, "a");');
});

test('variables named and, or and not survive a round trip', async () => {
  const env = await editor(
    'var and = 1;\nvar or = 2;\nvar not = 3;\n' +
      CAT.replace('show;', 'say vars["and"] + vars["or"];\n  wait 1\n  and = 5\n  or += 1\n  not = 2')
  );
  assert.deepEqual(rebuild(env, env.previous.text + '\n').errors, []);
  assert.match(env.previous.text, /say vars\["and"\] \+ vars\["or"\];/);
  assert.match(env.previous.text, /vars\["and"\] = 5;\n {2}vars\["or"\] \+= 1;\n {2}vars\["not"\] = 2;/);
});

test('js statements keep reading their values one after another', () => {
  const [call] = parseFractch('js "a" touching "b" or "c";').calls;
  const values = call.args.filter((a) => a.key.startsWith('ARG')).map((a) => a.value.value ?? a.value.name);
  assert.deepEqual(values, ['a', 'touching', 'b', 'or', 'c']);
});

test('a declared variable wins over a block with the same name', async () => {
  const env = await editor('var answer = 0;\nvar timer = 0;\nvar Player = 0;\n' + CAT);
  assert.equal(write(env, 'say answer + timer;').body, 'say answer + timer;');
  assert.equal(write(env, 'goto Player;').body, 'goto Player;');
  assert.equal(write(env, 'local volume = 1; say volume;').body, 'local volume = 1; say volume;');
});

test('packing resolves the same names as the editor', async () => {
  const manifest = await packFiles({
    'Stage/main.fractch': 'when flag {\n  timer = 5;\n}\n',
    'Player/main.fractch': 'when flag {\n  hide;\n}\n',
    'Cat/main.fractch':
      'when flag {\n  say answer;\n  say timer;\n  goto Player;\n  reset();\n}\ndef @reset() {\n  hide;\n}\n',
  });
  const cat = manifest.targets.find((t) => t.name === 'Cat');
  const opcodes = Object.values(cat.blocks).map((b) => b.opcode);
  assert.ok(opcodes.includes('sensing_answer'));
  assert.ok(!opcodes.includes('sensing_timer'));
  assert.ok(opcodes.includes('procedures_call'));
  assert.ok(Object.values(cat.blocks).some((b) => b.fields?.TO?.[0] === 'Player'));
  assert.deepEqual(cat.variables, {});
});

test('text added with + is a warning that fixes itself', async () => {
  const env = await editor();
  for (const [line, fixed] of [
    ['say "score: " + score;', 'say `score: ${score}`;'],
    ['say "a" + score + "b";', 'say `a${score}b`;'],
    ['say score + 1 + " pts";', 'say score + 1 ++ " pts";'],
  ]) {
    const { warnings } = write(env, line);
    assert.deepEqual(
      warnings.map((d) => d.code),
      ['FR231'],
      line
    );
    const after = firstFix(env, line);
    assert.deepEqual([...after.errors, ...after.warnings], [], line);
    assert.equal(after.body.replace('`${score + 1} pts`', 'score + 1 ++ " pts"'), fixed, line);
  }
  assert.deepEqual(write(env, 'say "5" + score + "";').warnings, []);
});

test('assigning x or size without declaring it points at the sprite block', async () => {
  const env = await editor();
  for (const [line, fixed] of [
    ['y = 10;', 'setY 10;'],
    ['x += score * 2;', 'changeX score * 2;'],
    ['direction = 90;', 'point 90;'],
  ]) {
    const result = write(env, line);
    assert.deepEqual(
      result.warnings.map((d) => d.code),
      ['FR232'],
      line
    );
    assert.equal(firstFix(env, line).body, fixed, line);
  }
  const declared = await editor('var x = 0;\n' + CAT);
  assert.deepEqual(write(declared, 'x = 10;').warnings, []);
  assert.deepEqual(
    write(declared, 'set x to 10;').warnings.map((d) => d.code),
    ['FR232']
  );
});

test('quoted mouse and edge and misspelled sprites are warnings with a fix', async () => {
  const env = await editor();
  assert.equal(firstFix(env, 'if touching("edge") { hide; }').body, 'if touchingEdge() { hide; }');
  assert.equal(firstFix(env, 'pointTowards "mouse";').body, 'pointTowardsMouse;');
  assert.equal(firstFix(env, 'goto "Plyer";').body, 'goto "Player";');
  assert.deepEqual(write(env, 'goto "Player";').warnings, []);
});

test('counting ranges start at 1 or say why not', async () => {
  const env = await editor('var i = 0;\n' + CAT);
  assert.equal(write(env, 'for i in 1..score { hide; }').body, 'for i in score { hide; }');
  assert.equal(write(env, 'for i in 5..10 { hide; }').errors[0].code, 'FR115');
  assert.equal(write(env, 'for (let i = 0; i < 5; i++) { hide; }').errors[0].code, 'FR115');
});

test('mistakes get a message that says what to write', async () => {
  const env = await editor();
  for (const [line, code, hint] of [
    ['const hp = 3;', 'FR100', /local hp/],
    ['var hp = 3;', 'FR124', /local/],
    ['stop;', 'FR100', /stop all/],
    ['reset;', 'FR203', /reset\(\)/],
    ['say Player.x;', 'FR105', /sprites\["Player"\]\.x/],
    ['say mouse.x;', 'FR105', /mouseX/],
    ['add "a";', 'FR100', /add "sword" to inventory/],
  ]) {
    const [error] = write(env, line).errors;
    assert.equal(error.code, code, line);
    assert.match(error.hint, hint, line);
  }
  assert.match(write(env, 'rest();').errors[0].message, /did you mean 'reset'/);
});

test('fractch check reports the same mistakes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fractch-check-'));
  try {
    fs.mkdirSync(path.join(dir, 'Cat'));
    fs.writeFileSync(
      path.join(dir, 'Cat', 'main.fractch'),
      'when flag {\n  say "a" + answer;\n  y = 5;\n  reset();\n  goto "mouse";\n}\ndef @reset() {\n  hide;\n}\n'
    );
    const { problems } = await checkProject({ buildDir: dir, fs });
    assert.deepEqual(
      problems.map((p) => [p.code, p.severity, p.line]),
      [
        ['FR231', 'warning', 2],
        ['FR232', 'warning', 3],
        ['FR207', 'warning', 5],
      ]
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('folders with a manifest.json resolve the same names', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fractch-manifest-'));
  try {
    const target = (name, isStage) => ({
      isStage,
      name,
      variables: {},
      lists: {},
      broadcasts: {},
      blocks: {},
      comments: {},
      currentCostume: 0,
      costumes: [{ name: 'idle', assetId: 'a', md5ext: 'a.svg', dataFormat: 'svg' }],
      sounds: [],
    });
    const manifest = { targets: [target('Stage', true), target('Cat', false)], monitors: [], extensions: [], meta: {} };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    fs.mkdirSync(path.join(dir, 'Cat'));
    fs.writeFileSync(
      path.join(dir, 'Cat', 'main.fractch'),
      'when flag {\n  reset();\n  say timer;\n  switch costume to idle;\n  if keyPressed(space) { hide; }\n}\ndef @reset() {\n  hide;\n}\n'
    );
    const built = await buildProjectFromBuildDir({ buildDir: dir, fs, prune: false });
    const blocks = Object.values(built.manifest.targets.find((t) => t.name === 'Cat').blocks);
    const opcodes = blocks.map((b) => b.opcode);
    for (const opcode of ['procedures_call', 'sensing_timer']) assert.ok(opcodes.includes(opcode), opcode);
    assert.ok(!opcodes.includes('reset'));
    assert.ok(blocks.some((b) => b.fields?.COSTUME?.[0] === 'idle'));
    assert.ok(blocks.some((b) => b.fields?.KEY_OPTION?.[0] === 'space'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('custom blocks named like phrases and functions can be called without @', async () => {
  const env = await editor('def @add(x) {\n  hide;\n}\ndef @trim() {\n  hide;\n}\n' + CAT);
  assert.equal(write(env, 'add(1);').body, '@add(1);');
  assert.equal(write(env, 'add("x");').body, '@add("x");');
  assert.equal(write(env, 'add (1 + 2) to inv;').body, 'append(inv, 1 + 2);');
  assert.equal(write(env, 'trim();').body, '@trim();');
});

test('js statements do not read not or [ as operators', () => {
  const kinds = (text) =>
    parseFractch(text)
      .calls[0].args.filter((a) => a.key.startsWith('ARG'))
      .map((a) => a.value.type);
  assert.deepEqual(kinds('js echo not found;'), ['ident', 'ident', 'ident']);
  assert.deepEqual(kinds('js inv[1];'), ['ident', 'json']);
  for (const nested of [
    'abs(inv[1])',
    'abs(not score)',
    'item(inv, inv[1])',
    'upper(not found)',
    'trim(a[1])',
    '(a and b)',
    'foo.bar(a or inv[1])',
    '"ab".letter(inv[1])',
    '`x${inv[1]}`',
    '`x${not a}`',
  ]) {
    const { errors } = parseFractch(`js ${nested};`);
    assert.deepEqual(errors, [], nested);
    assert.deepEqual(kinds(`js ${nested};`), ['call'], nested);
  }
});

test('unit words and phrase words do not swallow the next statement or a variable', async () => {
  const env = await editor('var right = 1;\nvar seconds = 1;\n' + CAT);
  assert.equal(write(env, 'wait 1 seconds = 5;').body, 'wait 1; seconds = 5;');
  assert.equal(write(env, 'turn right - 5;').body, 'turn right - 5;');
});

test('fractch check accepts a sprite that is really called mouse', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fractch-check-'));
  try {
    for (const name of ['Cat', 'mouse']) {
      fs.mkdirSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, name, 'main.fractch'), 'when flag {\n  go to "mouse";\n}\n');
    }
    assert.deepEqual((await checkProject({ buildDir: dir, fs })).problems, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
