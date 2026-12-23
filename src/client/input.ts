export class RawInput {
  readonly keys = new Set<string>();
  readonly pressed = new Set<string>();
  readonly mouseDown = new Set<number>();
  readonly mousePressed = new Set<number>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  pointerLocked = false;
  lastMouseX = 0;
  lastMouseY = 0;
  private autoLock = false;
  private lastLockAttempt = 0;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const block = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
    const gameKeys = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'KeyF', 'KeyQ', 'Space', 'Tab',
      'Digit1', 'Digit2', 'Digit3', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    ]);
    const isEditable = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el || !el.tagName) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (this.autoLock && !isEditable(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (gameKeys.has(e.code)) e.preventDefault();
        if (!this.pointerLocked) this.requestLock();
      } else if (block.has(e.code) && this.pointerLocked) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown.clear();
    });
    // 阻止整个游戏页面的右键菜单（输入框除外，便于房间码等复制粘贴）。
    window.addEventListener(
      'contextmenu',
      (e) => {
        if (isEditable(e.target)) return;
        e.preventDefault();
      },
      { capture: true },
    );
    // 鼠标侧键（后退/前进）在页面内直接吞掉，避免误按侧键直接退出游戏。
    window.addEventListener(
      'mousedown',
      (e) => {
        if (e.button === 3 || e.button === 4) e.preventDefault();
      },
      { capture: true },
    );
    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        return;
      }
      this.mouseDown.add(e.button);
      this.mousePressed.add(e.button);
      if (!this.pointerLocked) this.requestLock();
    });
    window.addEventListener(
      'mouseup',
      (e) => {
        this.mouseDown.delete(e.button);
        if (e.button === 3 || e.button === 4) e.preventDefault();
      },
      { capture: true },
    );
    window.addEventListener('mousemove', (e) => {
      if (this.pointerLocked) {
        this.mouseDX += e.movementX || 0;
        this.mouseDY += e.movementY || 0;
      } else {
        this.mouseDX += e.movementX || 0;
        this.mouseDY += e.movementY || 0;
      }
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        this.wheel += e.deltaY;
        if (this.pointerLocked) e.preventDefault();
      },
      { passive: false },
    );
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });
    window.addEventListener('pointerlockerror', () => {
      this.pointerLocked = false;
    });
  }

  requestLock(): void {
    if (this.pointerLocked) return;
    const now = performance.now();
    if (now - this.lastLockAttempt < 350) return;
    this.lastLockAttempt = now;
    try {
      this.canvas.focus({ preventScroll: true });
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* ignore */
    }
  }

  /** 由游戏模式设置：在战斗/探索中，首次按键或点击画面自动锁定鼠标，减少浏览器右键手势触发。 */
  setAutoLock(enabled: boolean): void {
    if (enabled && !this.autoLock) this.lastLockAttempt = 0;
    this.autoLock = enabled;
  }

  exitLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.pointerLocked = false;
  }

  consumeMouseDelta(): { dx: number; dy: number } {
    const out = { dx: this.mouseDX, dy: this.mouseDY };
    this.mouseDX = 0;
    this.mouseDY = 0;
    return out;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mousePressed.clear();
    this.wheel = 0;
  }
}
