import * as path from './pathUtils.js';
import { toPromiseFs } from './fsAdapter.js';
import { assignedVariables, ownNames, resolveNames } from './names.js';
import { parseFractch } from './parse.js';
import {
  buildBlocksFromCalls,
  mergeIntoManifest,
  mergeBlockComments,
  IdGen,
  synthesizeProccode,
  listMethodCall,
} from './buildBlocks.js';
import { checkFractch } from './lint.js';
import { cleanRelStem } from './fileMarkers.js';
import { commentSlotY, scriptsBottom } from './graph.js';
import { diagnostic } from './diagnostics.js';
import {
  MEMBERSHIP_COMMENT_ID,
  commentBeforeAnchors,
  commentText,
  membershipText,
  splitCommentText,
} from './membership.js';
import { STDLIB_MODULES, STDLIB_METHODS, resolveStdlibModules, resolvePackageMethod } from './stdlib/index.js';
import { md5hex } from './md5.js';

export const BLANK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="100%" height="100%" fill="white"/></svg>';
export const BLANK_SVG_ID = 'c3d7ff782edb43ba0e0a79849362613c';

export async function buildProjectFromBuildDir({ buildDir, fs: fsLike, prune = true }) {
  const vfs = toPromiseFs(fsLike);
  const diagnostics = [];
  const report = (code, message, extra = {}) => diagnostics.push(diagnostic(code, message, extra));
  const manifestPath = path.join(buildDir, 'manifest.json');
  const hasManifest = await vfs.exists(manifestPath);
  let manifest = hasManifest ? JSON.parse(await vfs.readFile(manifestPath, 'utf8')) : null;

  const { files: scriptFiles, fromIndex } = await collectScriptFiles(vfs, buildDir, manifest, report);
  // Older trees use the same Stage header in each generated Stage_N directory.
  // Keep a distinct internal name through every name-keyed compilation pass.
  const stages = new Map();
  const spriteAliases = new Set();
  if (!manifest && scriptFiles.some((f) => f.targetDir === 'Stage' && f.headerTarget === 'Stage')) {
    const names = new Set(scriptFiles.map((f) => f.headerTarget || f.targetDir));
    const dirs = new Set(
      scriptFiles
        .filter((f) => f.headerTarget === 'Stage' && /^Stage_[1-9]\d*$/.test(f.targetDir))
        .map((f) => f.targetDir)
    );
    for (const dir of [...dirs].sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)))) {
      let alias = dir;
      while (names.has(alias)) alias += '_';
      names.add(alias);
      stages.set(dir, alias);
    }
    for (const file of scriptFiles) {
      if ((!file.headerTarget || file.headerTarget === 'Stage') && stages.has(file.targetDir))
        file.headerTarget = stages.get(file.targetDir);
      if (stages.has(file.targetDir) && file.headerTarget === stages.get(file.targetDir)) {
        const parsed = parseFractch(await vfs.readFile(file.fPath, 'utf8'));
        if (parsed.spriteProps?.name === 'Stage') spriteAliases.add(file.headerTarget);
      }
    }
  }
  if (!manifest)
    manifest = synthesizeManifest(
      scriptFiles,
      new Set([...stages.values()].filter((alias) => !spriteAliases.has(alias)))
    );
  ensureTargetsForScripts(manifest, scriptFiles);
  if (fromIndex) pruneManifestToScriptTargets(manifest, scriptFiles);

  const targets = new Map();
  const assetFiles = new Map();
  const assetSeenForTarget = new Set();
  const procArgMaps = new Map();
  const identToProccode = new Map();
  const procMetaMaps = new Map();
  const cloudAliasMaps = new Map();
  const watchDecls = [];
  const nameCollections = [];
  const stdlibImports = new Map();
  const importNsMaps = new Map();
  const renamePlans = new Map();
  let commentSeq = 0;
  let fileSeq = 0;
  const commentAnchors = new Map();
  const commentSlots = new Map();
  const positionedComments = new Set();
  const aliases = new Set(stages.values());
  const markPositioned = (name, id) => positionedComments.add(`${aliases.has(name) ? 'Stage' : name}\u0000${id}`);
  const forComments = new Map();
  let totalScripts = 0;
  let parsedScripts = 0;

  for (const scriptFile of scriptFiles) {
    const { fPath, targetDir, hatDir, sourceRel } = scriptFile;
    const content = await vfs.readFile(fPath, 'utf8');
    const headerInfo = parseHeaderInfo(content);
    const manifestTarget =
      (scriptFile.headerTarget != null
        ? (manifest?.targets || []).find((t) => t.name === scriptFile.headerTarget)
        : null) || findManifestTargetForDir(manifest, targetDir);
    if (!manifestTarget) continue;
    const manifestName = manifestTarget.name;
    totalScripts++;

    const fileRel = path.relative(buildDir, fPath);
    try {
      const parsed = parseFractch(content);
      const errorLines = new Set();
      for (const err of parsed.errors || []) {
        errorLines.add(err.line);
        report(err.code || 'FR100', `skipped unparsable statement: ${err.message}`, {
          file: fileRel,
          hint: err.hint,
          line: err.line,
          column: err.col,
          endLine: err.endLine,
          endColumn: err.endColumn,
          from: err.from,
          to: err.to,
        });
      }
      for (const w of parsed.warnings || []) {
        report(w.code, w.message, {
          file: fileRel,
          hint: w.hint,
          line: w.line,
          column: w.col,
          endLine: w.endLine,
          endColumn: w.endColumn,
          from: w.from,
          to: w.to,
        });
      }
      for (const err of checkFractch(content)) {
        if (errorLines.has(err.line)) continue;
        report('FR119', err.message.replace(/ \(line \d+, col \d+\)$/, ''), {
          file: fileRel,
          line: err.line,
          column: err.col,
        });
      }
      for (const locked of parsed.lockedScripts || []) {
        report('FR121', `locked script "${locked.id}" can only be carried by the editor; it was left out of the pack`, {
          file: fileRel,
          line: locked.line,
          severity: 'warning',
        });
      }
      if (!targets.has(manifestName)) targets.set(manifestName, { name: manifestName, stacks: [] });
      await applyParsedAssets(
        vfs,
        buildDir,
        manifestTarget,
        parsed.assets,
        targetDir,
        assetFiles,
        assetSeenForTarget,
        (code, message, extra) => report(code, message, { file: fileRel, ...extra })
      );
      await applyUses(manifest, parsed.uses, vfs, buildDir);
      if (!cloudAliasMaps.has(manifestName)) cloudAliasMaps.set(manifestName, new Map());
      applyVarDecls(manifest, manifestTarget, parsed.varDecls, cloudAliasMaps.get(manifestName));
      applySpriteProps(manifestTarget, parsed.spriteProps);

      if (parsed.spriteProps?.name && !hasManifest && parsed.spriteProps.name !== manifestName) {
        renamePlans.set(manifestName, parsed.spriteProps.name);
      }
      for (const w of parsed.watches || []) watchDecls.push({ targetName: manifestName, decl: w });
      const fileIndex = ++fileSeq;
      const sourceStem = cleanRelStem(sourceRel);
      const fileRegion = sourceStem && sourceStem !== 'main' ? sourceStem : null;
      if (!commentAnchors.has(manifestName)) commentAnchors.set(manifestName, []);
      if (!commentSlots.has(manifestName)) commentSlots.set(manifestName, []);
      if (!forComments.has(manifestName)) forComments.set(manifestName, []);
      for (const c of parsed.comments || []) {
        if (!manifestTarget.comments) manifestTarget.comments = {};
        const cid = uniqueCommentId(manifestTarget.comments, `~c${++commentSeq}`);
        if (c.span) {
          commentAnchors.get(manifestName).push({
            kind: 'comment',
            at: c.span[0],
            file: fileIndex,
            region: c.region || fileRegion,
            commentId: cid,
          });
        }
        if (!c.positioned) commentSlots.get(manifestName).push({ cid, file: sourceRel, at: c.span?.[0] ?? 0 });
        if (c.forId) forComments.get(manifestName).push({ cid, positioned: !!c.positioned });
        manifestTarget.comments[cid] = {
          blockId: c.forId || null,
          x: c.x ?? 0,
          y: c.y ?? 0,
          width: c.width ?? 200,
          height: c.height ?? 200,
          minimized: !!c.minimized,
          ...splitCommentText(c.text),
        };
        if (c.positioned) markPositioned(manifestName, cid);
      }
      if (parsed.platform) {
        if (!manifest.meta || typeof manifest.meta !== 'object') manifest.meta = {};
        manifest.meta.platform = { name: parsed.platform.name, url: parsed.platform.url ?? null };
      }
      const inferredHat = hatDir && hatDir !== 'nohat' ? hatDir : null;
      const fileScripts = parsed.scripts?.length
        ? parsed.scripts
        : [{ kind: 'implicit', calls: parsed.calls, x: null, y: null }];
      fileScripts.forEach((s, i) => {
        targets.get(manifestName).stacks.push({
          hatOpcode: s.kind === 'implicit' && i === 0 ? headerInfo?.hatOpcode || inferredHat : null,
          calls: s.calls,
          topBlockId: i === 0 ? headerInfo?.topBlockId : null,
          x: s.x ?? (i === 0 ? (headerInfo?.x ?? null) : null),
          y: s.y ?? (i === 0 ? (headerInfo?.y ?? null) : null),
          membership: { region: s.region || fileRegion, module: null },
          anchor: s.span ? { at: s.span[0], file: fileIndex } : null,
        });
        registerProcDefs(procArgMaps, identToProccode, procMetaMaps, manifestName, s.calls);
      });
      nameCollections.push({
        target: manifestTarget,
        scripts: fileScripts.map((script) => script.calls),
        cloudAliases: cloudAliasMaps.get(manifestName),
      });
      for (const imp of parsed.imports || []) {
        if (!STDLIB_MODULES[imp]) continue;
        if (!stdlibImports.has(manifestName)) stdlibImports.set(manifestName, new Set());
        stdlibImports.get(manifestName).add(imp);
      }
      if (parsed.importNamespaces) {
        if (!importNsMaps.has(manifestName)) importNsMaps.set(manifestName, {});
        const nsMap = importNsMaps.get(manifestName);
        for (const [ns, id] of Object.entries(parsed.importNamespaces)) {
          if (STDLIB_MODULES[id]) nsMap[ns] = id;
        }
      }
      parsedScripts++;
    } catch (e) {
      report('FR311', `could not read ${fileRel}: ${e.message}`, { file: fileRel });
      continue;
    }
  }

  const stageTarget = (manifest.targets || []).find((t) => t.isStage);
  resolveBareNames(nameCollections, manifest, stageTarget, identToProccode, renamePlans);

  nameCollections.sort((a, b) => (b.target.isStage ? 1 : 0) - (a.target.isStage ? 1 : 0));
  for (const { target, scripts, cloudAliases } of hasManifest ? [] : nameCollections) {
    collectNamesIntoManifest(target, scripts, cloudAliases, stageTarget, manifest);
  }

  resolveMethodAmbiguity(targets, manifest, stageTarget, importNsMaps, report);
  injectStdlibModules({ targets, manifest, stdlibImports, procArgMaps, identToProccode, procMetaMaps, report });

  const globalIdentToProccode = new Map();
  const globalProcArgs = new Map();
  const globalProcMeta = new Map();
  for (const m of identToProccode.values())
    for (const [k, v] of m) if (!globalIdentToProccode.has(k)) globalIdentToProccode.set(k, v);
  for (const m of procArgMaps.values()) for (const [k, v] of m) if (!globalProcArgs.has(k)) globalProcArgs.set(k, v);
  for (const m of procMetaMaps.values()) for (const [k, v] of m) if (!globalProcMeta.has(k)) globalProcMeta.set(k, v);
  const withGlobalFallback = (global, own) => (own && own.size ? new Map([...global, ...own]) : global);

  const stageVarMap = buildNameIdMap(stageTarget?.variables);
  const stageListMap = buildNameIdMap(stageTarget?.lists);
  const broadcastNameToId = new Map();
  for (const t of manifest.targets || []) {
    for (const [name2, id2] of buildNameIdMap(t.broadcasts)) {
      if (!broadcastNameToId.has(name2)) broadcastNameToId.set(name2, id2);
    }
  }

  const builtTargets = [];
  for (const [name, data] of targets) {
    const scripts = [];
    const sharedIdGen = new IdGen();
    const manifestTarget = (manifest.targets || []).find((t) => t.name === name);
    const varMap = new Map([...stageVarMap, ...buildNameIdMap(manifestTarget?.variables)]);
    const listMap = new Map([...stageListMap, ...buildNameIdMap(manifestTarget?.lists)]);
    let stackIndex = 0;
    const procArgsForTarget = withGlobalFallback(globalProcArgs, procArgMaps.get(name));
    const identToProccodeForTarget = withGlobalFallback(globalIdentToProccode, identToProccode.get(name));
    const procMetaForTarget = withGlobalFallback(globalProcMeta, procMetaMaps.get(name));
    const localTags = computeLocalTags(data.stacks);
    const membershipEntries = new Map();
    const anchorItems = [...(commentAnchors.get(name) || [])];
    for (let stackI = 0; stackI < data.stacks.length; stackI++) {
      const s = data.stacks[stackI];

      const cloudAliases = cloudAliasMaps.get(name);
      let localVars = cloudAliases && cloudAliases.size ? new Map(cloudAliases) : null;
      const localNames = collectLocalDeclNames(s.calls);
      if (localNames.size) {
        localVars = localVars || new Map();
        for (const n of localNames) {
          const mangled = `!local_${localTags[stackI]}_${n}`;
          const id = ensureDictEntry(manifestTarget?.variables || {}, mangled, [mangled, 0], manifest);
          if (id) varMap.set(mangled, id);
          localVars.set(n, mangled);
        }
      }
      const commentsOut = [];
      const problemsOut = [];
      const built = buildBlocksFromCalls(s.calls, {
        problemsOut,
        hatOpcode: s.hatOpcode,
        proceduresMapForTarget: procArgsForTarget,
        identToProccode: identToProccodeForTarget,
        procMeta: procMetaForTarget,
        varMap,
        listMap,
        broadcastNameToId,
        localVars,
        idGen: sharedIdGen,
        commentsOut,
      });
      for (const p of problemsOut)
        if (p.code === 'FR122' || p.code === 'FR123') report(p.code, `${name}: ${p.message}`, { hint: p.hint });
      const { blocks, topId } = built;
      if (topId && blocks[topId] && blocks[topId].topLevel) {
        blocks[topId].x = s.x ?? (stackIndex % 5) * 500;
        blocks[topId].y = s.y ?? Math.floor(stackIndex / 5) * 700;
      }
      if (topId && blocks[topId] && blocks[topId].topLevel && s.membership) {
        membershipEntries.set(topId, s.membership);
        if (s.anchor) {
          anchorItems.push({ kind: 'script', ...s.anchor, region: s.membership.region || null, topId });
        }
      }
      if (commentsOut.length && manifestTarget) {
        if (!manifestTarget.comments) manifestTarget.comments = {};
        for (const c of mergeBlockComments(commentsOut)) {
          const cid = uniqueCommentId(manifestTarget.comments, `~c${++commentSeq}`);
          manifestTarget.comments[cid] = {
            blockId: c.blockId || null,
            x: c.positioned ? c.x : null,
            y: c.positioned ? c.y : null,
            width: c.width ?? 200,
            height: c.height ?? 200,
            minimized: !!c.minimized,
            ...splitCommentText(c.text),
          };
          if (c.positioned) markPositioned(name, cid);
          if (c.blockId && blocks[c.blockId]) blocks[c.blockId].comment = cid;
        }
      }
      stackIndex++;
      scripts.push({ oldTopId: s.topBlockId || null, blocks, newTopId: topId });
    }
    if (manifestTarget) {
      const onBlocks = attachForComments(manifestTarget, forComments.get(name) || [], scripts);
      const free = (cid) => !onBlocks.has(cid);
      const slots = (commentSlots.get(name) || []).filter((slot) => free(slot.cid));
      placeUnpositionedComments(manifestTarget, slots, scripts);
      for (let i = anchorItems.length - 1; i >= 0; i--) {
        if (anchorItems[i].kind === 'comment' && !free(anchorItems[i].commentId)) anchorItems.splice(i, 1);
      }
    }
    const commentEntries = commentBeforeAnchors(anchorItems);
    if (manifestTarget && (commentEntries.size || [...membershipEntries.values()].some((e) => e.region || e.module))) {
      if (!manifestTarget.comments) manifestTarget.comments = {};
      const cid = uniqueCommentId(manifestTarget.comments, MEMBERSHIP_COMMENT_ID);
      manifestTarget.comments[cid] = {
        blockId: null,
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        minimized: true,
        ...splitCommentText(membershipText(membershipEntries, commentEntries)),
      };
    }
    builtTargets.push({ name, scripts });
  }

  const newManifest = mergeIntoManifest(manifest, builtTargets);
  validateSb3InputPrimitives(newManifest);
  autoRegisterExtensions(newManifest);
  applyWatchDecls(newManifest, watchDecls, renamePlans, report);
  for (const [oldName, newName] of renamePlans) {
    const t = (newManifest.targets || []).find((x) => x.name === oldName);
    if (t && !(newManifest.targets || []).some((x) => x.name === newName)) t.name = newName;
  }

  for (const alias of stages.values()) {
    const stage = newManifest.targets.find((t) => t.name === alias);
    if (stage) {
      stage.name = 'Stage';
      if (spriteAliases.has(alias)) continue;
      newManifest.targets.splice(newManifest.targets.indexOf(stage), 1);
      newManifest.targets.push(stage);
    }
  }
  if (prune) pruneUnusedAssets(newManifest, report);
  for (const t of newManifest.targets || []) {
    if (!Array.isArray(t.costumes) || t.costumes.length === 0) {
      t.costumes = [defaultCostume(!!t.isStage)];
      t.currentCostume = 0;
    }
    for (const block of Object.values(t.blocks || {})) {
      if (block && typeof block === 'object' && !Array.isArray(block)) delete block.id;
    }
  }
  return {
    manifest: newManifest,
    hasManifest,
    totalScripts,
    parsedScripts,
    assetFiles,
    diagnostics,
    positionedComments,
  };
}

function validateSb3InputPrimitives(manifest) {
  for (const target of manifest.targets || []) {
    for (const [blockId, block] of Object.entries(target.blocks || {})) {
      if (!block || Array.isArray(block) || typeof block !== 'object') continue;
      for (const [inputKey, tuple] of Object.entries(block.inputs || {})) {
        validateInputTuple(tuple, target.name, blockId, block.opcode, inputKey);
      }
    }
  }
}

function validateInputTuple(tuple, targetName, blockId, opcode, inputKey) {
  if (!Array.isArray(tuple)) return;
  for (let i = 1; i < tuple.length; i++) {
    const value = tuple[i];
    if (!Array.isArray(value)) continue;
    const code = value[0];
    const fail = (message) => {
      throw new Error(
        `[fractch] invalid Scratch input primitive at target "${targetName}", block "${blockId}" (${opcode}), input "${inputKey}": ${message}. ` +
          'Use a declared variable/list/broadcast name, or a valid raw primitive tuple.'
      );
    };
    if (!Number.isInteger(code) || code < 4 || code > 13) {
      fail(`unknown primitive type ${JSON.stringify(code)} in ${JSON.stringify(value)}`);
    }
    const expectedLength = code >= 11 ? 3 : 2;
    if (value.length !== expectedLength) {
      fail(`type ${code} tuple must have ${expectedLength} items, got ${value.length}: ${JSON.stringify(value)}`);
    }
    if (typeof value[1] !== 'string') {
      fail(`type ${code} tuple value must be a string: ${JSON.stringify(value)}`);
    }
    if (code >= 11 && typeof value[2] !== 'string') {
      fail(`type ${code} tuple id must be a string, got ${JSON.stringify(value[2])}: ${JSON.stringify(value)}`);
    }
  }
}

function applyWatchDecls(manifest, watchDecls, renamePlans, report) {
  if (!watchDecls.length) return;
  if (!Array.isArray(manifest.monitors)) manifest.monitors = [];
  const stage = (manifest.targets || []).find((t) => t.isStage);
  const nameIdCache = new Map();
  const nameIds = (dict) => {
    if (!dict) return new Map();
    let m = nameIdCache.get(dict);
    if (!m) nameIdCache.set(dict, (m = buildNameIdMap(dict)));
    return m;
  };
  const targetsByName = new Map((manifest.targets || []).map((t) => [t.name, t]));
  for (const { targetName, decl } of watchDecls) {
    const target = targetsByName.get(targetName);
    if (!target) continue;
    if (decl.opcode) {
      const builtinId = decl.id || decl.opcode;
      const builtin = {
        id: builtinId,
        mode: decl.mode === 'large' ? 'large' : decl.mode === 'slider' ? 'slider' : 'default',
        opcode: decl.opcode,
        params: decl.params || {},
        spriteName: decl.sprite ?? null,
        value: 0,
        width: decl.width ?? 0,
        height: decl.height ?? 0,
        x: decl.x ?? 0,
        y: decl.y ?? 0,
        visible: !!decl.visible,
        sliderMin: decl.sliderMin ?? 0,
        sliderMax: decl.sliderMax ?? 100,
        isDiscrete: decl.isDiscrete !== false,
      };
      const at = manifest.monitors.findIndex((m) => m && m.id === builtinId);
      if (at >= 0) manifest.monitors[at] = builtin;
      else manifest.monitors.push(builtin);
      continue;
    }
    const dictKey = decl.isList ? 'lists' : 'variables';
    let id = decl.id || null;
    if (!id) {
      id =
        nameIds(target[dictKey]).get(decl.name) ||
        (stage && stage !== target ? nameIds(stage[dictKey]).get(decl.name) : null) ||
        null;
    }
    if (!id) {
      report(
        'FR303',
        `watch ${decl.isList ? 'list' : 'var'} ${JSON.stringify(decl.name)}: no such ${decl.isList ? 'list' : 'variable'}, skipped`,
        { line: decl.line }
      );
      continue;
    }
    const finalName = renamePlans.get(targetName) || targetName;
    const ownedByStage = !decl.sprite && (target.isStage || (stage && nameIds(stage[dictKey]).get(decl.name) === id));
    const monitor = {
      id,
      mode: decl.isList ? 'list' : decl.mode === 'large' ? 'large' : decl.mode === 'slider' ? 'slider' : 'default',
      opcode: decl.isList ? 'data_listcontents' : 'data_variable',
      params: decl.isList ? { LIST: decl.name } : { VARIABLE: decl.name },
      spriteName: decl.sprite || (ownedByStage ? null : finalName),
      value: decl.isList ? [] : 0,
      width: decl.width ?? 0,
      height: decl.height ?? 0,
      x: decl.x ?? 0,
      y: decl.y ?? 0,
      visible: !!decl.visible,
    };
    if (!decl.isList) {
      monitor.sliderMin = decl.sliderMin ?? 0;
      monitor.sliderMax = decl.sliderMax ?? 100;
      monitor.isDiscrete = decl.isDiscrete !== false;
    }
    const existing = manifest.monitors.findIndex((m) => m && m.id === id);
    if (existing >= 0) manifest.monitors[existing] = monitor;
    else manifest.monitors.push(monitor);
  }
}

function slotFileOrder(a, b) {
  const main = (f) => (f === 'main.fractch' ? 0 : 1);
  return main(a) - main(b) || (a < b ? -1 : a > b ? 1 : 0);
}

function attachForComments(manifestTarget, entries, scripts) {
  const onBlocks = new Set();
  if (!entries.length) return onBlocks;
  const blocks = Object.assign({}, ...scripts.map((s) => s.blocks));
  for (const { cid, positioned } of entries) {
    const c = manifestTarget.comments?.[cid];
    const block = c?.blockId ? blocks[c.blockId] : null;
    if (!block) continue;
    onBlocks.add(cid);
    const existing = block.comment && manifestTarget.comments[block.comment];
    if (existing && block.comment !== cid) {
      const merged = { ...existing };
      delete merged.extraText;
      manifestTarget.comments[block.comment] = Object.assign(
        merged,
        splitCommentText(`${commentText(existing)}\n${commentText(c)}`)
      );
      delete manifestTarget.comments[cid];
    } else {
      block.comment = cid;
      if (!positioned) {
        c.x = null;
        c.y = null;
      }
    }
  }
  return onBlocks;
}

function placeUnpositionedComments(manifestTarget, slots, scripts) {
  if (!slots.length) return;
  const bottom = scriptsBottom(Object.assign({}, ...scripts.map((s) => s.blocks)));
  const ordered = [...slots].sort((a, b) => slotFileOrder(a.file, b.file) || a.at - b.at);
  ordered.forEach(({ cid }, n) => {
    const c = manifestTarget.comments?.[cid];
    if (!c) return;
    c.x = 0;
    c.y = commentSlotY(bottom, n);
  });
}

function uniqueCommentId(dict, preferred) {
  let id = preferred;
  let n = 1;
  while (Object.prototype.hasOwnProperty.call(dict, id)) id = `${preferred}_${++n}`;
  return id;
}

async function applyUses(manifest, uses, vfs, buildDir) {
  for (const u of uses || []) {
    if (!Array.isArray(manifest.extensions)) manifest.extensions = [];
    if (!manifest.extensions.includes(u.id)) manifest.extensions.push(u.id);
    if (u.url) {
      if (!manifest.extensionURLs) manifest.extensionURLs = {};
      manifest.extensionURLs[u.id] = await resolveExtensionUrl(u.url, vfs, buildDir);
    }
  }
}

function encodeBase64(text) {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

async function resolveExtensionUrl(url, vfs, buildDir) {
  const s = String(url);
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return s;
  if (!vfs || !buildDir) return s;
  try {
    const src = await vfs.readFile(path.join(buildDir, s), 'utf8');
    return `data:application/javascript;base64,${encodeBase64(src)}`;
  } catch {
    return s;
  }
}

const BUILTIN_NAMESPACES = new Set([
  'motion',
  'looks',
  'sound',
  'event',
  'control',
  'sensing',
  'operator',
  'data',
  'procedures',
  'argument',
  'pen',
  'music',
  'videoSensing',
  'text2speech',
  'translate',
  'makeymakey',
  'microbit',
  'ev3',
  'boost',
  'wedo2',
  'gdxfor',
  'text',
  'math',
  'colour',
  'note',
]);

// Built-in but still separately loadable: Scratch lists these in project.json's
// extensions whenever their blocks are used, so an sb3 we emit should too.
const LOADABLE_BUILTINS = new Set([
  'pen',
  'music',
  'videoSensing',
  'text2speech',
  'translate',
  'makeymakey',
  'microbit',
  'ev3',
  'boost',
  'wedo2',
  'gdxfor',
]);

function autoRegisterExtensions(manifest) {
  const found = new Set();
  const declared = (manifest.extensions || []).slice().sort((a, b) => b.length - a.length);
  for (const t of manifest.targets || []) {
    for (const b of Object.values(t.blocks || {})) {
      if (!b || Array.isArray(b) || typeof b.opcode !== 'string') continue;
      const byDecl = declared.find((id) => b.opcode.startsWith(id + '_'));
      if (byDecl) continue;
      const m = /^([A-Za-z][A-Za-z0-9]*)_/.exec(b.opcode);
      if (m && (!BUILTIN_NAMESPACES.has(m[1]) || LOADABLE_BUILTINS.has(m[1]))) found.add(m[1]);
    }
  }
  if (!found.size) return;
  if (!Array.isArray(manifest.extensions)) manifest.extensions = [];
  for (const id of found) {
    if (!manifest.extensions.includes(id)) manifest.extensions.push(id);
  }
}

function applyVarDecls(manifest, target, decls, cloudAliases) {
  for (const d of decls || []) {
    const owner = d.cloud && !target.isStage ? (manifest.targets || []).find((t) => t.isStage) || target : target;
    if (!owner) continue;
    if (d.keep) {
      const has = (dict) =>
        Object.entries(dict || {}).some(([id, e]) => id === d.id || (Array.isArray(e) && e[0] === d.name));
      if (!has(owner.lists) && !has(owner.variables)) {
        if (!owner.lists) owner.lists = {};
        if (d.id) owner.lists[d.id] = [d.name, []];
        else ensureDictEntry(owner.lists, d.name, [d.name, []], manifest);
      }
      continue;
    }
    if (d.isList) {
      const id = d.id || ensureDictEntry(owner.lists, d.name, [d.name, d.value], manifest);
      if (id) owner.lists[id] = [d.name, d.value];
    } else {
      const name = d.cloud && !String(d.name).startsWith('\u2601 ') ? `\u2601 ${d.name}` : d.name;
      const entry = d.cloud ? [name, d.value, true] : [name, d.value];
      const id = d.id || ensureDictEntry(owner.variables, name, entry, manifest);
      if (id) owner.variables[id] = entry;
      if (d.cloud && cloudAliases) cloudAliases.set(d.name, name);
    }
  }
}

function applySpriteProps(target, props) {
  if (!target || !props) return;
  if (props.x != null) target.x = props.x;
  if (props.y != null) target.y = props.y;
  if (props.size != null) target.size = props.size;
  if (props.direction != null) target.direction = props.direction;
  if (props.visible != null) target.visible = props.visible;
  if (props.draggable != null) target.draggable = props.draggable;
  if (props.rotationStyle != null) target.rotationStyle = props.rotationStyle;
  if (props.volume != null) target.volume = props.volume;
  if (props.tempo != null) target.tempo = props.tempo;
  if (props.layer != null) target.layerOrder = props.layer;
  if (props.currentCostume != null) target.currentCostume = props.currentCostume;
  if (props.videoState != null) target.videoState = props.videoState;
  if (props.transparency != null) target.videoTransparency = props.transparency;
  if (props.tts != null) target.textToSpeechLanguage = props.tts;
}

const COSTUME_MENU_OPCODES = new Set(['looks_costume']);
const BACKDROP_MENU_OPCODES = new Set(['looks_backdrops']);
const SOUND_MENU_OPCODES = new Set(['sound_sounds_menu']);
const BACKDROP_SPECIALS = new Set(['next backdrop', 'previous backdrop', 'random backdrop']);

function pruneUnusedAssets(manifest, report) {
  const targets = manifest.targets || [];
  let stageAll = false;
  const stageRefs = new Set();
  const perTarget = new Map();

  for (const t of targets) {
    const st = { all: false, refs: new Set(), allSounds: false, soundRefs: new Set() };
    perTarget.set(t, st);
    const blocks = t.blocks || {};
    for (const b of Object.values(blocks)) {
      if (!b || Array.isArray(b) || typeof b.opcode !== 'string') continue;
      if (b.opcode === 'looks_nextcostume') st.all = true;
      if (b.opcode === 'looks_nextbackdrop') stageAll = true;
      if (b.opcode === 'event_whenbackdropswitchesto') {
        const n = b.fields?.BACKDROP?.[0];
        if (typeof n === 'string') stageRefs.add(n);
      }
      for (const tuple of Object.values(b.inputs || {})) {
        if (!Array.isArray(tuple)) continue;
        const activeId = typeof tuple[1] === 'string' ? tuple[1] : null;
        const ids = tuple.slice(1).filter((x) => typeof x === 'string');
        for (const id of ids) {
          const mb = blocks[id];
          if (!mb || typeof mb.opcode !== 'string') continue;
          const isCostumeMenu = COSTUME_MENU_OPCODES.has(mb.opcode);
          const isBackdropMenu = BACKDROP_MENU_OPCODES.has(mb.opcode);
          const isSoundMenu = SOUND_MENU_OPCODES.has(mb.opcode);
          if (!isCostumeMenu && !isBackdropMenu && !isSoundMenu) continue;
          const constant = activeId === id;
          const value = Object.values(mb.fields || {})[0]?.[0];
          if (isCostumeMenu) {
            if (constant && typeof value === 'string') st.refs.add(value);
            else st.all = true;
          } else if (isBackdropMenu) {
            if (constant && typeof value === 'string') {
              if (BACKDROP_SPECIALS.has(value)) stageAll = true;
              else stageRefs.add(value);
            } else stageAll = true;
          } else if (isSoundMenu) {
            if (constant && typeof value === 'string') st.soundRefs.add(value);
            else st.allSounds = true;
          }
        }

        if (b.opcode === 'looks_switchcostumeto' || b.opcode === 'looks_switchbackdropto') {
          const isBackdrop = b.opcode === 'looks_switchbackdropto';
          if (
            activeId &&
            !ids.some(
              (id) =>
                blocks[id] &&
                (COSTUME_MENU_OPCODES.has(blocks[id].opcode) || BACKDROP_MENU_OPCODES.has(blocks[id].opcode))
            )
          ) {
            if (isBackdrop) stageAll = true;
            else st.all = true;
          } else if (!activeId && Array.isArray(tuple[1]) && typeof tuple[1][1] === 'string') {
            if (isBackdrop) {
              if (BACKDROP_SPECIALS.has(tuple[1][1])) stageAll = true;
              else stageRefs.add(tuple[1][1]);
            } else st.refs.add(tuple[1][1]);
          }
        }
        if (
          (b.opcode === 'sound_play' || b.opcode === 'sound_playuntildone') &&
          !activeId &&
          Array.isArray(tuple[1]) &&
          typeof tuple[1][1] === 'string'
        ) {
          st.soundRefs.add(tuple[1][1]);
        }
        if (
          (b.opcode === 'sound_play' || b.opcode === 'sound_playuntildone') &&
          activeId &&
          !ids.some((id) => blocks[id] && SOUND_MENU_OPCODES.has(blocks[id].opcode))
        ) {
          st.allSounds = true;
        }
      }
    }
  }

  for (const t of targets) {
    const st = perTarget.get(t);
    if (!st) continue;
    const keepAllCostumes = st.all || (t.isStage && stageAll);
    const costumeRefs = t.isStage ? new Set([...st.refs, ...stageRefs]) : st.refs;
    const costumes = t.costumes || [];
    const currentIdx = Math.min(Math.max(t.currentCostume ?? 0, 0), Math.max(costumes.length - 1, 0));
    if (!keepAllCostumes && costumes.length) {
      const kept = costumes.filter((c, i) => i === currentIdx || costumeRefs.has(String(c.name)));
      if (kept.length !== costumes.length) {
        t.currentCostume = kept.indexOf(costumes[currentIdx]);
        report('FR304', `${t.name}: removed ${costumes.length - kept.length} unused costume(s)`);
        t.costumes = kept;
      }
    }
    const sounds = t.sounds || [];
    if (!st.allSounds && sounds.length) {
      const kept = sounds.filter((s) => st.soundRefs.has(String(s.name)));
      if (kept.length !== sounds.length) {
        report('FR304', `${t.name}: removed ${sounds.length - kept.length} unused sound(s)`);
        t.sounds = kept;
      }
    }
  }
}

async function collectScriptFiles(vfs, buildDir, manifest, report) {
  const fromIndex = await collectScriptFilesFromIndexes(vfs, buildDir);
  const usedIndex = fromIndex.length > 0;
  const files = usedIndex ? fromIndex : await scanScriptFiles(vfs, buildDir, manifest);
  const unique = [];
  const seen = new Set();
  for (const file of files) {
    const key = path.normalizePath(file.fPath);
    if (seen.has(key)) continue;
    seen.add(key);
    const head = await readScriptHead(vfs, buildDir, file.fPath);
    if (head.ignored) {
      report('FR308', `ignoring ${path.relative(buildDir, file.fPath)}`, { file: path.relative(buildDir, file.fPath) });
      continue;
    }
    unique.push({ ...file, headerTarget: head.target });
  }
  return { files: unique, fromIndex: usedIndex };
}

async function collectScriptFilesFromIndexes(vfs, buildDir) {
  const rootIndex = path.join(buildDir, 'index.fractch');
  if (await vfs.exists(rootIndex)) {
    const files = await collectImportsFromIndex(vfs, rootIndex, buildDir);
    if (files.length) return files;
  }

  const files = [];
  for (const dirName of await safeListDir(vfs, buildDir)) {
    const tPath = path.join(buildDir, dirName);
    if (!(await vfs.isDirectory(tPath)) || isReservedBuildDir(dirName)) continue;
    const targetIndex = path.join(tPath, 'index.fractch');
    if (await vfs.exists(targetIndex)) files.push(...(await collectImportsFromIndex(vfs, targetIndex, buildDir)));
  }
  return files;
}

async function collectImportsFromIndex(vfs, indexPath, buildDir, seenIndexes = new Set()) {
  const resolvedIndex = path.normalizePath(indexPath);
  if (seenIndexes.has(resolvedIndex)) return [];
  seenIndexes.add(resolvedIndex);

  const files = [];
  const text = await vfs.readFile(indexPath, 'utf8');
  for (const imported of extractImports(text)) {
    const abs = path.resolveFrom(path.dirname(indexPath), imported);
    if (!isInside(abs, buildDir) || !(await vfs.exists(abs)) || !abs.endsWith('.fractch')) continue;
    if (path.basename(abs) === 'index.fractch') {
      files.push(...(await collectImportsFromIndex(vfs, abs, buildDir, seenIndexes)));
      continue;
    }
    const info = scriptPathInfo(buildDir, abs);
    if (info) files.push(info);
  }
  return files;
}

function extractImports(text) {
  const imports = [];
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('import ')) continue;
    const m = /^import\s+["']([^"']+)["']\s*;?/.exec(line);
    if (m) imports.push(m[1]);
  }
  return imports;
}

async function scanScriptFiles(vfs, buildDir, manifest) {
  const files = [];
  for (const dirName of await safeListDir(vfs, buildDir)) {
    const tPath = path.join(buildDir, dirName);
    if (!(await vfs.isDirectory(tPath)) || isReservedBuildDir(dirName)) continue;
    if (manifest && !findManifestTargetForDir(manifest, dirName)) continue;
    files.push(...(await scanTargetScripts(vfs, buildDir, tPath)));
  }
  return files;
}

async function scanTargetScripts(vfs, buildDir, dir) {
  const files = [];
  for (const entry of await safeListDir(vfs, dir)) {
    const ePath = path.join(dir, entry);
    if (entry.startsWith('.')) continue;
    if (entry.endsWith('.fractch') && entry !== 'index.fractch') {
      const info = scriptPathInfo(buildDir, ePath);
      if (info) files.push(info);
      continue;
    }
    if (await vfs.isDirectory(ePath)) files.push(...(await scanTargetScripts(vfs, buildDir, ePath)));
  }
  return files;
}

function scriptPathInfo(buildDir, fPath) {
  const rel = path.relative(buildDir, fPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const parts = rel.split('/');
  if (parts.length < 2) return null;
  const [targetDir, maybeHatDir] = parts;
  if (!targetDir || isReservedBuildDir(targetDir)) return null;
  const hatDir = parts.length >= 3 ? maybeHatDir : null;
  const sourceRel = parts.slice(1).join('/');
  return { fPath, targetDir, hatDir, sourceRel };
}

async function readScriptHead(vfs, buildDir, fPath) {
  const base = path.basename(fPath);
  if (base.endsWith('.ignore.fractch')) return { ignored: true, target: null };
  const parts = path.relative(buildDir, fPath).split('/');
  if (parts.some((p) => p.startsWith('.'))) return { ignored: true, target: null };
  try {
    const head = String(await vfs.readFile(fPath, 'utf8')).slice(0, 1024);
    if (/\bfractch:ignore\b/.test(head.slice(0, 512))) return { ignored: true, target: null };
    return { ignored: false, target: parseHeaderInfo(head)?.target ?? null };
  } catch {
    return { ignored: false, target: null };
  }
}

function isReservedBuildDir(dirName) {
  return dirName === 'assets' || dirName === 'extensions' || dirName.startsWith('.');
}

function isInside(absPath, dir) {
  const rel = path.relative(dir, absPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function synthesizeManifest(scriptFiles, stages) {
  const targetNames = [];
  const seen = new Set();
  for (const f of scriptFiles) {
    const name = f.headerTarget || f.targetDir;
    if (seen.has(name)) continue;
    seen.add(name);
    targetNames.push(name);
  }
  if (seen.has('Stage')) {
    targetNames.sort((a, b) => (a === 'Stage' ? -1 : b === 'Stage' ? 1 : 0));
  } else {
    targetNames.unshift('Stage');
  }

  return {
    targets: targetNames.map((name, index) => makeTarget(name, stages.has(name) ? 0 : index)),
    monitors: [],
    extensions: [],
    meta: {
      semver: '3.0.0',
      vm: '0.2.0',
      agent: 'FRACTCH',
    },
  };
}

function ensureTargetsForScripts(manifest, scriptFiles) {
  if (!Array.isArray(manifest.targets)) manifest.targets = [];
  const existing = new Set();
  for (const t of manifest.targets) {
    existing.add(t.name);
    existing.add(sanitize(t.name));
  }
  for (const f of scriptFiles) {
    const name = f.headerTarget || f.targetDir;
    if (existing.has(name) || existing.has(f.targetDir)) continue;
    manifest.targets.push(makeTarget(name, manifest.targets.length));
    existing.add(name);
  }
  if (!manifest.targets.some((t) => t.isStage)) {
    const stage = manifest.targets.find((t) => t.name === 'Stage') || manifest.targets[0];
    if (stage) stage.isStage = true;
  }
}

function pruneManifestToScriptTargets(manifest, scriptFiles) {
  if (!Array.isArray(manifest.targets)) return;
  const imported = new Set();
  for (const f of scriptFiles) {
    imported.add(f.targetDir);
    if (f.headerTarget) imported.add(f.headerTarget);
  }
  manifest.targets = manifest.targets.filter((t) => {
    if (t.isStage) return true;
    return imported.has(t.name) || imported.has(sanitize(t.name));
  });
}

function makeTarget(name, index) {
  const isStage = name === 'Stage' || index === 0;
  const target = {
    isStage,
    name,
    variables: {},
    lists: {},
    broadcasts: {},
    blocks: {},
    comments: {},
    currentCostume: 0,
    costumes: [defaultCostume(isStage)],
    sounds: [],
    volume: 100,
    layerOrder: index,
  };
  if (isStage) {
    target.tempo = 60;
    target.videoTransparency = 50;
    target.videoState = 'on';
    target.textToSpeechLanguage = null;
  } else {
    Object.assign(target, {
      visible: true,
      x: 0,
      y: 0,
      size: 100,
      direction: 90,
      draggable: false,
      rotationStyle: 'all around',
    });
  }
  return target;
}

function defaultCostume(isStage) {
  return {
    name: isStage ? 'backdrop1' : 'costume1',
    bitmapResolution: 1,
    dataFormat: 'svg',
    assetId: BLANK_SVG_ID,
    md5ext: `${BLANK_SVG_ID}.svg`,
    rotationCenterX: isStage ? 240 : 0,
    rotationCenterY: isStage ? 180 : 0,
  };
}

async function applyParsedAssets(vfs, buildDir, target, assets, targetDir, assetFiles, seenTargets, report) {
  if (!target || !assets) return;
  const hasAssets = assets.costumes?.length || 0 || assets.sounds?.length || 0;
  if (!hasAssets) return;
  if (!seenTargets.has(target.name)) {
    target.costumes = [];
    target.sounds = [];
    seenTargets.add(target.name);
  }
  for (const decl of assets.costumes || []) {
    const resolved = await resolveAssetDecl(vfs, buildDir, targetDir, decl, 'costume', report);
    if (!resolved) continue;
    target.costumes.push({
      name: String(decl.name ?? ''),
      bitmapResolution: decl.bitmap ?? 1,
      dataFormat: resolved.ext,
      assetId: resolved.assetId,
      md5ext: resolved.md5ext,
      rotationCenterX: decl.centerX ?? 0,
      rotationCenterY: decl.centerY ?? 0,
    });
    if (decl.current) target.currentCostume = target.costumes.length - 1;
    assetFiles.set(resolved.md5ext, resolved.sourceRel);
  }
  for (const decl of assets.sounds || []) {
    const resolved = await resolveAssetDecl(vfs, buildDir, targetDir, decl, 'sound', report);
    if (!resolved) continue;
    const sound = {
      name: String(decl.name ?? ''),
      assetId: resolved.assetId,
      dataFormat: resolved.ext,
      format: decl.format ?? '',
    };
    if (decl.rate != null) sound.rate = decl.rate;
    if (decl.samples != null) sound.sampleCount = decl.samples;
    sound.md5ext = resolved.md5ext;
    target.sounds.push(sound);
    assetFiles.set(resolved.md5ext, resolved.sourceRel);
  }
}

async function resolveAssetDecl(vfs, buildDir, targetDir, decl, kind, report) {
  const file = String(decl.file || '');
  const ext = (file.split('.').pop() || '').toLowerCase();
  if (!file || !ext || file === `.${ext}`) {
    report('FR301', `${kind} "${decl.name}": missing or extension-less file path, skipped`, { line: decl.line });
    return null;
  }
  const sourceRel = assetSourceRel(targetDir, file);
  if (!sourceRel) {
    report('FR301', `${kind} "${decl.name}": invalid file path ${file}, skipped`, { line: decl.line });
    return null;
  }
  let bytes;
  try {
    bytes = await vfs.readFile(path.join(buildDir, sourceRel));
  } catch {
    report('FR301', `${kind} "${decl.name}": file not found: ${sourceRel}, skipped`, { line: decl.line });
    return null;
  }
  const assetId = md5hex(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  return { assetId, ext, md5ext: `${assetId}.${ext}`, sourceRel };
}

function assetSourceRel(targetDir, file) {
  const rel = String(file || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..' || p.startsWith('.'))) return null;
  return path.join(targetDir, ...parts);
}

export function collectNamesIntoManifest(target, scripts, cloudAliases, stage, manifest = null) {
  const vars = new Set();
  const lists = new Set();
  const broadcasts = new Set();
  const definiteVars = new Set();
  for (const scriptCalls of scripts) {
    const scriptVars = new Set();
    collectNames(scriptCalls, { vars: scriptVars, lists, broadcasts, definiteVars });
    for (const local of collectLocalDeclNames(scriptCalls)) scriptVars.delete(local);
    for (const name of scriptVars) vars.add(name);
  }
  const calls = scripts.flat();
  if (cloudAliases) for (const bare of cloudAliases.keys()) vars.delete(bare);
  const globals = stage && stage !== target ? stage : null;

  const listNames = new Set([
    ...lists,
    ...Object.values(target.lists || {}).map((e) => (Array.isArray(e) ? e[0] : null)),
    ...(stage ? Object.values(stage.lists || {}).map((e) => (Array.isArray(e) ? e[0] : null)) : []),
  ]);
  const iterationVars = new Set();
  for (const spec of collectListIterations(calls)) {
    if (!spec.forced && !listNames.has(spec.listName)) continue;
    lists.add(spec.listName);
    listNames.add(spec.listName);
    vars.add(spec.valueName);
    vars.add(spec.indexName);
    iterationVars.add(spec.valueName);
    iterationVars.add(spec.indexName);
  }
  const globalVarNames = globals ? buildNameIdMap(globals.variables) : null;
  const globalListNames = globals ? buildNameIdMap(globals.lists) : null;
  for (const name of vars) {
    if (listNames.has(name) && !iterationVars.has(name) && !definiteVars.has(name)) continue;
    if (globalVarNames && globalVarNames.has(name)) continue;
    ensureDictEntry(target.variables, name, [name, 0], manifest);
  }
  for (const name of lists) {
    if (globalListNames && globalListNames.has(name)) continue;
    ensureDictEntry(target.lists, name, [name, []], manifest);
  }

  const broadcastOwner = stage || target;
  for (const name of broadcasts) ensureDictEntry(broadcastOwner.broadcasts, name, name, manifest);
}

function resolveBareNames(collections, manifest, stage, identToProccode, renamePlans) {
  const names = (dict) => Object.values(dict || {}).map((entry) => (Array.isArray(entry) ? entry[0] : entry));
  const assetSet = (list) => new Set((list || []).map((asset) => String(asset?.name ?? '')));
  const sprites = new Set(
    (manifest.targets || []).filter((t) => !t.isStage).map((t) => renamePlans.get(t.name) ?? t.name)
  );
  const assignedBy = (target) =>
    assignedVariables(collections.filter((entry) => entry.target === target).flatMap((entry) => entry.scripts));
  const stageNames = new Set([...names(stage?.variables), ...names(stage?.lists), ...assignedBy(stage)]);
  const cloudNames = collections.flatMap((entry) => [...(entry.cloudAliases?.keys() || [])]);
  for (const target of new Set(collections.map((entry) => entry.target))) {
    const known = new Set([
      ...stageNames,
      ...cloudNames,
      ...names(target.variables),
      ...names(target.lists),
      ...assignedBy(target),
    ]);
    const assets = {
      sprites,
      costumes: assetSet(target.costumes),
      backdrops: assetSet(stage?.costumes),
      sounds: assetSet(target.sounds),
    };
    for (const calls of collections.filter((entry) => entry.target === target).flatMap((entry) => entry.scripts)) {
      const own = ownNames(calls);
      resolveNames(calls, {
        isDeclared: (name) => known.has(name) || own.has(name),
        isCustomBlock: (name) => !!identToProccode.get(target.name)?.has(name),
        assets,
      });
    }
  }
}

function collectListIterations(nodes, found = []) {
  for (const node of nodes || []) {
    if (node?.listIteration) found.push(node.listIteration);
    if (node?.type === 'procDef') collectListIterations(node.body, found);
    for (const arg of node?.args || []) if (arg.kind === 'branch') collectListIterations(arg.body, found);
  }
  return found;
}

function collectNames(nodes, out) {
  for (const node of nodes || []) collectNamesFromNode(node, out);
}

function collectNamesFromNode(node, out) {
  if (!node) return;
  if (node.type === 'procDef') {
    const bodyVars = new Set();
    collectNames(node.body, { vars: bodyVars, lists: out.lists, broadcasts: out.broadcasts });
    for (const p of node.params || []) bodyVars.delete(p.ident);
    for (const v of bodyVars) out.vars.add(v);
    return;
  }
  if (node.type === 'localDecl') {
    collectNamesFromValue(node.value, out);
    return;
  }
  if (node.type === 'danglingNext') return;
  if (node.type !== 'call') return;

  for (const arg of node.args || []) {
    if (arg.kind === 'branch') {
      collectNames(arg.body, out);
      continue;
    }
    if (arg.kind === 'positional') {
      collectNamesFromValue(arg.value, out);
      continue;
    }
    if (arg.kind !== 'keyed') continue;
    if (arg.sep === 'field') {
      if (arg.key === 'VARIABLE') {
        collectFieldName(arg.value, out.vars);
        if (out.definiteVars) collectFieldName(arg.value, out.definiteVars);
      }
      if (arg.key === 'LIST') collectFieldName(arg.value, out.lists);
      if (arg.key === 'BROADCAST_OPTION') collectFieldName(arg.value, out.broadcasts);
      continue;
    }
    if (arg.key === 'BROADCAST_INPUT') collectBroadcastInputName(arg.value, out.broadcasts);
    collectNamesFromValue(arg.value, out);
  }
}

function collectNamesFromValue(value, out) {
  if (!value) return;
  if (value.type === 'var') {
    out.vars.add(value.name);
    out.definiteVars?.add(value.name);
  } else if (value.type === 'list') out.lists.add(value.name);
  else if (value.type === 'broadcast') out.broadcasts.add(value.name);
  else if (value.type === 'ident') out.vars.add(value.name);
  else if (value.type === 'call') collectNamesFromNode(value.value, out);
  else if (value.type === 'obscured') {
    collectNamesFromValue(value.active, out);
    collectNamesFromValue(value.shadow, out);
  }
}

function collectFieldName(value, set) {
  if (!value) return;
  if (value.type === 'array' && typeof value.value?.[0] === 'string') set.add(value.value[0]);
  else if (value.type === 'string') set.add(value.value);
  else if (value.type === 'ident') set.add(value.name);
  else if (value.type === 'var' || value.type === 'list' || value.type === 'broadcast') set.add(value.name);
}

function collectBroadcastInputName(value, set) {
  if (!value) return;
  if (value.type === 'string') set.add(value.value);
  else if (value.type === 'broadcast') set.add(value.name);
  else if (value.type === 'obscured') collectBroadcastInputName(value.shadow, set);
}

function ensureDictEntry(dict, name, value, manifest = null) {
  if (!dict || name == null) return null;
  for (const [key, entry] of Object.entries(dict)) {
    const existing = Array.isArray(entry) ? entry[0] : entry;
    if (existing === name) return key;
  }
  const has = (d, id) => !!d && Object.prototype.hasOwnProperty.call(d, id);
  const taken = (id) =>
    has(dict, id) ||
    (manifest?.targets || []).some((t) => has(t.variables, id) || has(t.lists, id) || has(t.broadcasts, id));
  let id = sanitize(name) || 'item';
  if (!/^[A-Za-z_]/.test(id)) id = `_${id}`;
  let n = 1;
  let finalId = id;
  while (taken(finalId)) finalId = `${id}_${++n}`;
  dict[finalId] = value;
  return finalId;
}

export function stackBaseName(s) {
  const def = stackProcDef(s.calls);
  if (def) return def.ident;
  const c0 = s.calls?.find((c) => c?.type !== 'commentDecl');
  const hat = s.hatOpcode || (c0?.callee?.type === 'opcode' ? c0.callee.name : null);
  if (hat) return String(hat).replace(/^event_when|^control_/, '');
  return 'script';
}

function computeLocalTags(stacks) {
  const sanitized = stacks.map((s) => String(stackBaseName(s)).replace(/[^A-Za-z0-9]/g, '') || 'script');
  const prefixes = sanitized.map((name, i) => {
    for (let len = 1; len <= name.length; len++) {
      const pre = name.slice(0, len);
      if (sanitized.every((other, j) => j === i || !other.startsWith(pre))) return pre;
    }
    return name;
  });
  const used = new Set();
  return prefixes.map((t) => {
    let tag = t;
    for (let n = 2; used.has(tag); n++) tag = `${t}${n}`;
    used.add(tag);
    return tag;
  });
}

export function collectLocalDeclNames(calls, out = new Set()) {
  for (const node of calls || []) {
    if (!node) continue;
    if (node.type === 'localDecl') {
      out.add(node.name);
      continue;
    }
    if (node.type === 'procDef') {
      collectLocalDeclNames(node.body, out);
      continue;
    }
    if (node.type !== 'call') continue;
    for (const a of node.args || []) {
      if (a.kind === 'branch') collectLocalDeclNames(a.body, out);
    }
  }
  return out;
}

export function resolveMethodAmbiguity(targets, manifest, stageTarget, importNsMaps = new Map(), report = () => {}) {
  for (const [name, data] of targets) {
    const manifestTarget = (manifest.targets || []).find((t) => t.name === name);
    const nsMap = importNsMaps.get(name) || {};
    const globalNames = new Set([
      ...Object.values(manifestTarget?.variables || {}).map((e) => (Array.isArray(e) ? String(e[0]) : null)),
      ...Object.values(stageTarget?.variables || {}).map((e) => (Array.isArray(e) ? String(e[0]) : null)),
    ]);
    const listNames = new Set([
      ...Object.values(manifestTarget?.lists || {}).map((e) => (Array.isArray(e) ? String(e[0]) : null)),
      ...Object.values(stageTarget?.lists || {}).map((e) => (Array.isArray(e) ? String(e[0]) : null)),
    ]);
    for (const s of data.stacks) {
      const scopeNames = new Set(globalNames);
      for (const n of collectLocalDeclNames(s.calls)) scopeNames.add(n);
      for (const p of stackProcDef(s.calls)?.params || []) scopeNames.add(p.ident);
      rewriteIdentOrMethod(s.calls, scopeNames, listNames, nsMap, report);
    }
  }
}

export function rewriteIdentOrMethod(calls, scopeNames, listNames = new Set(), nsMap = {}, report = () => {}) {
  const visitValue = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.type === 'call') v.value = visitCall(v.value);
    if (v.type === 'obscured') {
      visitValue(v.active);
      visitValue(v.shadow);
    }
  };
  const visitCall = (call) => {
    if (!call || typeof call !== 'object') return call;
    if (call.type === 'procDef') {
      call.body = (call.body || []).map(visitCall);
      return call;
    }
    if (call.type === 'localDecl') {
      visitValue(call.value);
      return call;
    }
    for (const a of call.args || []) {
      if (a.kind === 'branch') a.body = (a.body || []).map(visitCall);
      else visitValue(a.value);
    }
    if (call.callee?.type === 'identOrMethod') {
      const { ident, method } = call.callee;
      const pkg = nsMap[ident] ? resolvePackageMethod(nsMap, ident, method) : null;
      const lm = !pkg && listNames.has(ident) ? listMethodCall(ident, method, call.args) : null;
      if (pkg) {
        if (pkg.ident) {
          call.callee = { type: 'procedureCall', name: pkg.ident, line: call.callee.line };
        } else {
          report(
            'FR312',
            `package '${ident}' has no function '.${method}(...)' - packed as extension opcode ${ident}_${method}; run 'fractch check' for details`,
            { line: call.callee.line }
          );
          call.callee = { type: 'opcode', name: `${ident}_${method}` };
        }
      } else if (lm) {
        call.callee = lm.callee;
        call.args = lm.args;
      } else if (scopeNames.has(ident) && STDLIB_METHODS[method]) {
        call.callee = { type: 'procedureCall', name: STDLIB_METHODS[method].ident, line: call.callee.line };
        call.args = [{ kind: 'positional', value: { type: 'ident', name: ident } }, ...call.args];
      } else if (
        scopeNames.has(ident) &&
        method === 'letter' &&
        (call.args || []).length === 1 &&
        call.args[0].kind === 'positional'
      ) {
        call.callee = { type: 'opcode', name: 'operator_letter_of' };
        call.args = [
          { kind: 'keyed', sep: 'input', key: 'LETTER', value: call.args[0].value },
          { kind: 'keyed', sep: 'input', key: 'STRING', value: { type: 'ident', name: ident } },
        ];
      } else {
        if (listNames.has(ident)) {
          report(
            'FR214',
            `list '${ident}' has no method '.${method}(...)' - packed as extension opcode ${ident}_${method}; run 'fractch check' for details`,
            { line: call.callee.line, severity: 'warning' }
          );
        } else if (scopeNames.has(ident)) {
          report(
            'FR216',
            `'${ident}' is a variable with no method '.${method}(...)' - packed as extension opcode ${ident}_${method}; run 'fractch check' for details`,
            { line: call.callee.line, severity: 'warning' }
          );
        }
        call.callee = { type: 'opcode', name: `${ident}_${method}` };
      }
    }
    return call;
  };
  for (let i = 0; i < calls.length; i++) calls[i] = visitCall(calls[i]);
}

function injectStdlibModules({ targets, manifest, stdlibImports, procArgMaps, identToProccode, procMetaMaps, report }) {
  for (const [name, data] of targets) {
    const modules = resolveStdlibModules([...(stdlibImports.get(name) || [])]);
    if (!modules.length) continue;

    const registry = stdlibRegistry(modules, report);
    const used = stdlibUsed(
      data.stacks.map((st) => st.calls),
      registry
    );

    const injectedScripts = [];
    for (const ident of used) {
      if (identToProccode.get(name)?.has(ident)) continue;
      const { calls, moduleId, x, y } = registry.get(ident);
      data.stacks.push({
        hatOpcode: null,
        calls,
        topBlockId: null,
        x: x ?? null,
        y: y ?? null,
        membership: { region: null, module: moduleId },
      });
      registerProcDefs(procArgMaps, identToProccode, procMetaMaps, name, calls);
      injectedScripts.push(calls);
    }
    if (injectedScripts.length) {
      const manifestTarget = (manifest.targets || []).find((t) => t.name === name);
      const stageTarget = (manifest.targets || []).find((t) => t.isStage);
      if (manifestTarget) collectNamesIntoManifest(manifestTarget, injectedScripts, null, stageTarget, manifest);
    }
  }
}

export function stdlibRegistry(modules, report = () => {}) {
  const registry = new Map();
  for (const moduleId of modules) {
    const parsed = parseFractch(STDLIB_MODULES[moduleId].source, { attachLineComments: false });
    for (const err of parsed.errors || []) {
      report('FR310', `stdlib ${moduleId}: skipped unparsable statement: ${err.message}`);
    }
    for (const sc of parsed.scripts || []) {
      const ident = stackProcDef(sc.calls)?.ident ?? null;
      if (ident && !registry.has(ident)) registry.set(ident, { calls: sc.calls, moduleId, x: sc.x, y: sc.y });
    }
  }
  return registry;
}

export function stdlibUsed(callLists, registry) {
  const known = new Set(registry.keys());
  const used = new Set();
  const queue = [];
  for (const calls of callLists) collectProcCallIdents(calls, known, queue);
  while (queue.length) {
    const ident = queue.shift();
    if (used.has(ident) || !registry.has(ident)) continue;
    used.add(ident);
    collectProcCallIdents(registry.get(ident).calls, known, queue);
  }
  return used;
}

function collectProcCallIdents(calls, known, out) {
  const visitValue = (v) => {
    if (!v || typeof v !== 'object') return;
    if (v.type === 'call') visitCall(v.value);
    if (v.type === 'obscured') {
      visitValue(v.active);
      visitValue(v.shadow);
    }
  };
  const visitCall = (call) => {
    if (!call || typeof call !== 'object') return;
    if (call.type === 'procDef') {
      for (const st of call.body || []) visitCall(st);
      return;
    }
    if (call.type === 'localDecl') {
      visitValue(call.value);
      return;
    }
    if (call.callee?.type === 'procedureCall' && known.has(call.callee.name)) out.push(call.callee.name);
    for (const a of call.args || []) {
      if (a.kind === 'branch') for (const st of a.body || []) visitCall(st);
      else visitValue(a.value);
    }
  };
  for (const c of calls || []) visitCall(c);
}

export function stackProcDef(calls) {
  const real = (calls || []).filter((c) => c?.type !== 'commentDecl');
  return real.length === 1 && real[0].type === 'procDef' ? real[0] : null;
}

export function registerProcDefs(procArgMaps, identToProccode, procMetaMaps, targetName, calls) {
  const procDef = stackProcDef(calls);
  if (!procDef) return;
  const proccode = procDef.proccode || synthesizeProccode(procDef.ident, procDef.params.length);
  if (!procArgMaps.has(targetName)) procArgMaps.set(targetName, new Map());
  if (!identToProccode.has(targetName)) identToProccode.set(targetName, new Map());
  if (!procMetaMaps.has(targetName)) procMetaMaps.set(targetName, new Map());
  const map = procArgMaps.get(targetName);
  const identMap = identToProccode.get(targetName);
  const metaMap = procMetaMaps.get(targetName);
  if (!identMap.has(procDef.ident)) identMap.set(procDef.ident, proccode);
  if (!map.has(proccode))
    map.set(
      proccode,
      procDef.params.map((p) => p.ident)
    );
  if (!metaMap.has(proccode))
    metaMap.set(proccode, { warp: procDef.warp, customcolor: procDef.customcolor, returns: procDef.returns });
}

export function buildNameIdMap(dict) {
  const map = new Map();
  for (const [id, entry] of Object.entries(dict || {})) {
    const name = Array.isArray(entry) ? entry[0] : entry;
    if (typeof name === 'string' && !map.has(name)) map.set(name, id);
  }
  return map;
}

async function safeListDir(vfs, dir) {
  try {
    return await vfs.readdir(dir);
  } catch {
    return [];
  }
}

function findManifestTargetForDir(manifest, dirName) {
  if (!manifest?.targets) return null;
  for (const t of manifest.targets) {
    if (t.name === dirName) return t;
    if (sanitize(t.name) === dirName) return t;
  }
  return null;
}

function sanitize(name) {
  return String(name).replace(/[^a-zA-Z0-9-_]/g, '_');
}

export function unescapeHeader(s) {
  return s.replace(/\\([\\*/nr])/g, (_, c) => ({ n: '\n', r: '\r' })[c] ?? c);
}

function parseHeaderInfo(text) {
  try {
    text = String(text || '').replace(/^\uFEFF/, '');
    if (!text.startsWith('/**')) return null;
    const headStart = text.indexOf('/**');
    const headEnd = text.indexOf('*/', headStart + 3);
    const head = headStart >= 0 && headEnd > headStart ? text.slice(headStart, headEnd) : text;
    const lines = head.split(/\r?\n/);
    const map = new Map();
    for (const line of lines) {
      const m = /\*\s*([^:]+):\s*(.*)$/.exec(line.trim());
      if (m) map.set(m[1].trim(), unescapeHeader(m[2].trim()));
    }
    const pos = /^(-?\d+),(-?\d+)$/.exec(map.get('pos') || '');
    return {
      target: map.get('target'),
      hatOpcode: map.get('hatOpcode'),
      topBlockId: map.get('topBlockId'),
      x: pos ? Number(pos[1]) : null,
      y: pos ? Number(pos[2]) : null,
    };
  } catch {
    return null;
  }
}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a == null || b == null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual(a[k], b[k])) return false;
  }
  return true;
}
