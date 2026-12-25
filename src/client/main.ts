import * as THREE from 'three';
import { UI } from './ui.ts';
import { RawInput } from './input.ts';
import { Sfx } from './audio.ts';
import { PostFX } from './postfx.ts';
import { SaveStore, defaultProgress, type GameProgress } from './save.ts';
import {
  getRuntimeContent,
  getRuntimeLore,
  getRuntimePuzzles,
  getRuntimeWorldLayout,
  isFromEditor,
} from './runtime.ts';
import { TitleScene } from './titleScene.ts';
import { WorldMode } from './worldMode.ts';
import { ArenaMode } from './arenaMode.ts';

function main(): void {
  const params = new URLSearchParams(location.search);
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  if (!canvas) throw new Error('Missing #view canvas');

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  let rendererName = '';
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    rendererName = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  } catch {
    rendererName = '';
  }
  const q = params.get('q');
  const low =
    q === 'low' ||
    (q !== 'high' &&
      (/HeadlessChrome/i.test(navigator.userAgent) || /SwiftShader|llvmpipe|Software/i.test(rendererName)));
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const ui = new UI();
  const raw = new RawInput(canvas);
  const audio = new Sfx();
  const postfx = new PostFX(renderer, { bloomLevels: low ? 2 : 4 });
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 420);

  let pixelRatio = 1;
  const resize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    pixelRatio = low ? 1 : Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    postfx.setSize(Math.max(2, Math.floor(w * pixelRatio)), Math.max(2, Math.floor(h * pixelRatio)));
  };
  window.addEventListener('resize', resize);
  resize();

  ui.boot(10, '读取数据与手稿…');
  const content = getRuntimeContent();
  const lore = getRuntimeLore();
  const puzzles = getRuntimePuzzles();
  const layout = getRuntimeWorldLayout();
  ui.boot(28, '搭建鉴律场…');

  const store = new SaveStore();
  const progress: GameProgress = store.load() ?? defaultProgress();
  const save = (): void => {
    store.save(progress);
  };

  const titleScene = new TitleScene({ low });
  ui.boot(56, '编译程序化边陲…');

  type Screen = 'title' | 'world' | 'arena';
  let screen: Screen = 'title';
  let worldMode: WorldMode | null = null;
  let arenaMode: ArenaMode | null = null;
  let arenaReturn: 'title' | 'world' = 'title';
  let historyGuarded = false;

  const armHistoryGuard = (active: boolean): void => {
    if (active) {
      if (!historyGuarded) {
        historyGuarded = true;
        try {
          history.pushState({ kcdGameGuard: true }, '', location.href);
        } catch {
          /* ignore */
        }
      }
    } else if (historyGuarded) {
      historyGuarded = false;
    }
  };

  window.addEventListener('popstate', () => {
    if (!historyGuarded || (screen !== 'world' && screen !== 'arena')) return;
    try {
      history.pushState({ kcdGameGuard: true }, '', location.href);
    } catch {
      /* ignore */
    }
    ui.toast('已拦截浏览器后退；要离开请用 Esc 暂停菜单返回标题', 2200);
  });

  const reloadSavedProgress = (): void => {
    const loaded = store.load();
    Object.assign(progress, loaded ?? defaultProgress());
  };

  const quitToken =
    (document.querySelector('meta[name="kcd-quit-token"]') as HTMLMetaElement | null)?.content ?? '';
  let quitting = false;

  const refreshTitle = (): void => {
    const saved = store.load();
    let meta = saved
      ? `存档：主线阶段 ${saved.questStage} / 4 · 金币 ${saved.gold} · 已解机关 ${saved.lore.solvedPuzzles.length} / 7 · 手稿 ${saved.lore.readDocs.length} 篇${saved.stats.trialsWon > 0 ? ` · 营地试炼 ${saved.stats.trialsWon} 次` : ''}`
      : '尚无存档 · 点击「开始旅程」进入边陲';
    if (isFromEditor()) meta += '\n已载入编辑器覆盖内容（?fromEditor）。';
    ui.showTitle(meta);
    ui.btnStartWorld.textContent = saved ? '继续旅程' : '开始旅程';
  };

  async function quitGame(): Promise<void> {
    if (quitting) return;
    quitting = true;
    raw.setAutoLock(false);
    raw.exitLock();
    ui.closeModal(true);
    if (worldMode) {
      worldMode.saveNow();
      worldMode.active = false;
    }
    if (arenaMode) arenaMode.prepareQuit();
    save();

    let serverStopped = false;
    if (quitToken) {
      try {
        const res = await fetch('/__kcd/quit', {
          method: 'POST',
          headers: { 'x-kcd-quit-token': quitToken },
          keepalive: true,
        });
        serverStopped = res.ok;
      } catch {
        /* 一键启动器可能已退出；进度已保存，继续尝试关闭页面 */
      }
    }

    try {
      window.close();
    } catch {
      /* 浏览器可能不允许脚本关闭页面 */
    }
    window.setTimeout(() => {
      if (document.hidden) return;
      ui.showExitScreen(serverStopped);
    }, serverStopped ? 320 : 200);
  }

  function backToTitle(): void {
    if (worldMode) worldMode.active = false;
    worldMode = null;
    if (arenaMode) arenaMode.active = false;
    screen = 'title';
    ui.closeModal(true);
    ui.hideArenaHub();
    ui.hideTrainingPanel();
    ui.setHudMode('none');
    ui.setRound(null);
    ui.clearCombatants();
    ui.hidePrompt();
    ui.setOnlineBanner(null);
    raw.setAutoLock(false);
    raw.exitLock();
    save();
    refreshTitle();
    camera.fov = 52;
    camera.updateProjectionMatrix();
  }

  function enterWorld(): void {
    ui.hideTitle();
    ui.hideArenaHub();
    ui.closeModal(true);
    ui.setOnlineBanner(null);
    const world = new WorldMode({
      ui,
      raw,
      audio,
      progress,
      save,
      content,
      lore,
      puzzles,
      layout,
      postfx,
      camera,
      low,
      onOpenArena: () => openArenaFromWorld(),
      onExitToTitle: () => backToTitle(),
      onQuitGame: () => void quitGame(),
    });
    worldMode = world;
    world.enter();
    screen = 'world';
    camera.fov = 52;
    camera.updateProjectionMatrix();
    canvas.focus();
  }

  function getArena(): ArenaMode {
    if (!arenaMode) {
      arenaMode = new ArenaMode({
        ui,
        raw,
        audio,
        postfx,
        camera,
        progress,
        save,
        content,
        low,
        onExit: () => onArenaExit(),
      });
    }
    return arenaMode;
  }

  function openArenaFromTitle(): void {
    ui.hideTitle();
    arenaReturn = 'title';
    screen = 'arena';
    getArena().enterHub();
    camera.fov = 52;
    camera.updateProjectionMatrix();
    canvas.focus();
  }

  function openArenaFromWorld(): void {
    if (worldMode) worldMode.active = false;
    arenaReturn = 'world';
    screen = 'arena';
    ui.hideTitle();
    getArena().enterHub();
    camera.fov = 52;
    camera.updateProjectionMatrix();
    canvas.focus();
  }

  function onArenaExit(): void {
    if (arenaReturn === 'world' && worldMode) {
      worldMode.resume();
      screen = 'world';
      canvas.focus();
      return;
    }
    arenaReturn = 'title';
    backToTitle();
  }

  const armAudio = (): void => {
    audio.unlock();
    audio.startAmbient();
  };
  window.addEventListener('pointerdown', () => {
    armAudio();
    window.removeEventListener('pointerdown', armAudio);
  }, { once: true });
  window.addEventListener('keydown', () => {
    armAudio();
    window.removeEventListener('keydown', armAudio);
  }, { once: true });

  ui.btnStartWorld.addEventListener('click', () => {
    armAudio();
    reloadSavedProgress();
    save();
    enterWorld();
    raw.requestLock();
  });

  ui.btnNewGame.addEventListener('click', () => {
    armAudio();
    const has = store.load() != null;
    const body = ui.openModal(`
      <div class="kicker">NEW JOURNEY</div>
      <h2>重新开始旅程？</h2>
      <p>${has ? '当前本地存档中的主线进度、金币、手稿、机关解法与装备将被覆盖。' : '将创建一份全新的本地存档。'}</p>
      <p class="muted">编辑器覆盖内容（若通过 ?fromEditor 打开）会继续生效。</p>
      <div class="action-row">
        <button class="btn primary" id="new-confirm">确认重新开始</button>
        <button class="btn" id="new-cancel">取消</button>
      </div>
    `);
    body.querySelector('#new-confirm')?.addEventListener('click', () => {
      ui.closeModal(true);
      store.reset();
      Object.assign(progress, defaultProgress());
      save();
      enterWorld();
      raw.requestLock();
    });
    body.querySelector('#new-cancel')?.addEventListener('click', () => ui.closeModal());
  });

  ui.btnOpenArena.addEventListener('click', () => {
    armAudio();
    openArenaFromTitle();
  });

  ui.btnOpenEditor.addEventListener('click', () => {
    window.open('./editor.html', '_blank', 'noopener');
  });

  ui.btnHelp.addEventListener('click', () => {
    audio.unlock();
    ui.openHelp();
  });

  ui.btnQuitGame.addEventListener('click', () => {
    armAudio();
    const body = ui.openModal(`
      <div class="kicker">QUIT GAME</div>
      <h2>退出游戏？</h2>
      <p>当前进度会先写入本地存档。通过一键启动器运行时，退出会同时停止本地后台服务，并尝试关闭当前页面。</p>
      <p class="muted">如果浏览器阻止网页关闭标签页，会显示“已保存并退出”提示，手动关闭该标签页即可。</p>
      <div class="action-row">
        <button class="btn primary" id="quit-confirm">保存并退出</button>
        <button class="btn" id="quit-cancel">取消</button>
      </div>
    `);
    body.querySelector('#quit-confirm')?.addEventListener('click', () => {
      void quitGame();
    });
    body.querySelector('#quit-cancel')?.addEventListener('click', () => ui.closeModal());
  });

  ui.exitStay.addEventListener('click', () => {
    quitting = false;
    ui.hideExitScreen();
    backToTitle();
  });

  const flushBeforeLeave = (): void => {
    if (worldMode) worldMode.saveNow();
    save();
  };
  window.addEventListener('pagehide', flushBeforeLeave);
  window.addEventListener('beforeunload', flushBeforeLeave);

  refreshTitle();

  let last = performance.now();
  let elapsed = 0;
  let frames = 0;
  let booted = false;
  let autoHandled = false;

  const handleAutoStart = (): void => {
    if (autoHandled) return;
    autoHandled = true;
    const auto = (params.get('autostart') ?? params.get('debug') ?? '').toLowerCase();
    if (!auto) return;
    if (auto === 'arena' || auto === 'hub') {
      openArenaFromTitle();
      return;
    }
    if (auto === 'training' || auto === 'dummy' || auto === 'training-dummy') {
      openArenaFromTitle();
      getArena().debugStart('dummy');
      return;
    }
    if (auto === 'training-ai' || auto === 'ai') {
      openArenaFromTitle();
      getArena().debugStart('ai');
      return;
    }
    if (auto === 'editor') {
      window.location.href = './editor.html';
      return;
    }
    reloadSavedProgress();
    save();
    enterWorld();
    if (auto !== 'world' && auto !== 'explore') {
      window.setTimeout(() => worldMode?.debugOpen(auto), 30);
    }
  };

  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;
    elapsed += dt;

    if (raw.pressed.has('Escape') && ui.isModalOpen()) {
      ui.closeModal();
      raw.pressed.delete('Escape');
    }
    if (ui.isModalOpen() && raw.pointerLocked) raw.exitLock();

    let scene: THREE.Scene = titleScene.scene;
    if (screen === 'title') {
      titleScene.update(elapsed, dt);
      titleScene.applyCamera(camera, elapsed);
      scene = titleScene.scene;
    } else if (screen === 'world' && worldMode) {
      worldMode.update(dt, elapsed);
      scene = worldMode.getScene();
    } else if (screen === 'arena' && arenaMode) {
      arenaMode.update(dt, elapsed);
      scene = arenaMode.getScene();
    }

    const inGameplay =
      screen === 'world'
        ? !!(worldMode && worldMode.active)
        : screen === 'arena'
          ? !!(arenaMode && arenaMode.isGameplay())
          : false;
    armHistoryGuard(inGameplay);

    postfx.u.uFlash.value = Math.max(0, postfx.u.uFlash.value - dt * 3.2);
    postfx.u.uDamage.value = Math.max(0, postfx.u.uDamage.value - dt * 0.52);
    postfx.render(scene, camera, elapsed);
    raw.endFrame();

    frames += 1;
    if (!booted && frames >= 2) {
      booted = true;
      ui.boot(100, '就绪');
      ui.bootDone();
      handleAutoStart();
      (window as unknown as Record<string, unknown>).__kcdReady = true;
    }
  };

  (window as unknown as Record<string, unknown>).__kcd = {
    getScreen: () => screen,
    getProgress: () => progress,
    getWorld: () => worldMode,
    getArena: () => arenaMode,
    openPuzzle: (kind: string) => worldMode?.debugOpen(kind),
  };

  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });
}

try {
  main();
} catch (err) {
  console.error(err);
  const sub = document.getElementById('boot-sub');
  if (sub) sub.textContent = `初始化失败：${err instanceof Error ? err.message : String(err)}`;
}
