import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectToFiles, filesToProject } from '../src/project.js';
import { compareProjects } from '../src/projectDiff.js';
import { md5hex } from '../src/md5.js';
import { flag, stageTarget, spriteTarget } from './helpers/regressions.js';

test('separate Stage directories retain scripts, assets, storage and target order', async () => {
  const assets = new Map();
  function stage(n) {
    const data = Buffer.from('<svg>' + n + '</svg>');
    const assetId = md5hex(data);
    const md5ext = assetId + '.svg';
    assets.set(md5ext, data);
    return stageTarget(
      { hat: { ...flag(null), x: n * 10, opcode: n === 1 ? 'event_whenflagclicked' : 'event_whenstageclicked' } },
      {
        layerOrder: n - 1,
        extensionStorage: { demo: { n } },
        tempo: 60 + n,
        variables: { ['v' + n]: ['☁ score' + n, n, true] },
        costumes: [
          {
            assetId,
            md5ext,
            name: 'backdrop' + n,
            dataFormat: 'svg',
            bitmapResolution: 1,
            rotationCenterX: 0,
            rotationCenterY: 0,
          },
        ],
      }
    );
  }
  const projectJson = {
    targets: [
      stage(1),
      spriteTarget('Stage_2'),
      spriteTarget('Stage', {}, { x: 42 }),
      stage(2),
      spriteTarget('Anima1', {}, { layerOrder: 3 }),
      stage(3),
    ],
  };
  const { files } = await projectToFiles({ projectJson, readAsset: (key) => assets.get(key) });
  const result = await filesToProject(files);
  const rebuilt = result.projectJson;
  assert.deepEqual(
    rebuilt.targets.map((t) => [t.name, t.layerOrder]),
    projectJson.targets.map((t) => [t.name, t.layerOrder])
  );
  assert.equal(rebuilt.targets[2].x, 42);
  assert.deepEqual(await compareProjects(projectJson, rebuilt), []);
  for (const [i, t] of projectJson.targets.entries()) {
    if (!t.isStage) continue;
    const other = rebuilt.targets[i];
    assert.deepEqual(other.extensionStorage, t.extensionStorage);
    assert.deepEqual(other.costumes, t.costumes);
    assert.equal(Object.values(other.blocks)[0].opcode, t.blocks.hat.opcode);
    assert.deepEqual([...result.assets.get(t.costumes[0].md5ext)], [...assets.get(t.costumes[0].md5ext)]);
  }
  rebuilt.targets.pop();
  assert.ok((await compareProjects(projectJson, rebuilt)).some((d) => d.message === 'The stage would be lost.'));
});

test('previously saved Stage_2 headers build as separate stages', async () => {
  const source = '/**\n * target: Stage\n * targetId: \n */\n';
  const files = new Map([
    ['Stage/main.fractch', source + 'stage tempo 65;'],
    ['Stage_2/main.fractch', source + 'stage tempo 77;'],
  ]);
  const { projectJson } = await filesToProject(files);
  assert.deepEqual(
    projectJson.targets.map((t) => [t.isStage, t.name, t.tempo]),
    [
      [true, 'Stage', 65],
      [true, 'Stage', 77],
    ]
  );
});

test('indexed stage aliases and explicit comment positions survive restoration', async () => {
  const targets = [
    stageTarget({ hat: flag(null) }),
    spriteTarget('Stage', { hat: flag(null) }),
    spriteTarget('Stage_2', { hat: flag(null) }),
    stageTarget(
      { hat: flag(null) },
      {
        comments: { note: { blockId: null, text: 'move', x: 30, y: 40, width: 200, height: 200, minimized: false } },
      }
    ),
  ];
  const { files } = await projectToFiles({ projectJson: { targets } });
  const imports = [...files.keys()].filter((name) => name.endsWith('.fractch')).map((name) => `import "./${name}";`);
  files.set('index.fractch', imports.join('\n'));
  const file = 'Stage_3/main.fractch';
  const text = new TextDecoder().decode(files.get(file));
  files.set(file, text.replace('// move', 'comment "move" at 999,888;'));
  const { projectJson } = await filesToProject(files);
  assert.deepEqual(
    projectJson.targets.map((t) => [t.isStage, t.name, Object.keys(t.blocks).length]),
    targets.map((t) => [t.isStage, t.name, 1])
  );
  assert.equal(Object.values(projectJson.targets[3].comments)[0].x, 999);
});
