// Brinefall — keyboard and pointer input, reported as plain intents.
// One `read()` per fixed simulation step; edges are cleared by `endStep()` so a
// tap is consumed exactly once even when several steps run in one frame.

const MOVE_LEFT = new Set(['KeyA', 'ArrowLeft']);
const MOVE_RIGHT = new Set(['KeyD', 'ArrowRight']);
const JUMP = new Set(['Space', 'KeyW', 'ArrowUp']);
const FLIP = new Set(['KeyF', 'ShiftLeft', 'ShiftRight']);
const DELIVER = new Set(['KeyE']);
const SLOTS = {
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Numpad1: 1,
  Numpad2: 2,
  Numpad3: 3,
};

const isTextTarget = (target) =>
  Boolean(target) && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.held = new Set();
    this.pressed = new Set();
    this.pointer = { x: 0, y: 0, inside: false };
    this.left = false;
    this.right = false;
    this.rightPressed = false;
    this.wheelDelta = 0;
    this.bind();
  }

  bind() {
    window.addEventListener('keydown', (event) => {
      if (isTextTarget(event.target)) return;
      const code = event.code;
      if (JUMP.has(code) || MOVE_LEFT.has(code) || MOVE_RIGHT.has(code) || FLIP.has(code)) {
        event.preventDefault();
      }
      if (event.repeat) return;
      this.held.add(code);
      if (JUMP.has(code)) this.pressed.add('jump');
      if (FLIP.has(code)) this.pressed.add('flip');
      if (DELIVER.has(code)) this.pressed.add('deliver');
      if (code === 'KeyR') this.pressed.add('restart');
      if (code === 'Enter' || code === 'NumpadEnter') this.pressed.add('start');
      if (SLOTS[code]) this.pressed.add('slot:' + SLOTS[code]);
    });

    window.addEventListener('keyup', (event) => {
      this.held.delete(event.code);
    });

    const track = (event) => {
      const rect = this.canvas.getBoundingClientRect();
      this.pointer.x = event.clientX - rect.left;
      this.pointer.y = event.clientY - rect.top;
      this.pointer.inside =
        this.pointer.x >= 0 &&
        this.pointer.y >= 0 &&
        this.pointer.x <= rect.width &&
        this.pointer.y <= rect.height;
    };

    this.canvas.addEventListener('pointermove', track);
    this.canvas.addEventListener('pointerenter', track);

    this.canvas.addEventListener('pointerdown', (event) => {
      track(event);
      event.preventDefault();
      this.pointer.inside = true;
      try {
        this.canvas.setPointerCapture(event.pointerId);
      } catch {
        // Capture is a convenience; pointerup on the window still releases.
      }
      if (event.button === 0) {
        this.left = true;
        this.pressed.add('start');
      } else if (event.button === 2) {
        this.right = true;
        this.rightPressed = true;
      }
    });

    window.addEventListener('pointerup', (event) => {
      if (event.button === 0) this.left = false;
      if (event.button === 2) this.right = false;
    });

    const release = () => {
      this.pointer.inside = false;
      this.left = false;
      this.right = false;
      this.rightPressed = false;
    };
    this.canvas.addEventListener('pointerleave', release);
    this.canvas.addEventListener('pointercancel', release);
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.wheelDelta += event.deltaY > 0 ? 1 : event.deltaY < 0 ? -1 : 0;
      },
      { passive: false },
    );

    window.addEventListener('blur', () => this.clearHeld());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clearHeld();
    });
  }

  clearHeld() {
    this.held.clear();
    this.pressed.clear();
    this.left = false;
    this.right = false;
    this.pointer.inside = false;
    this.rightPressed = false;
    this.wheelDelta = 0;
  }

  read() {
    let move = 0;
    for (const code of this.held) {
      if (MOVE_LEFT.has(code)) move -= 1;
      if (MOVE_RIGHT.has(code)) move += 1;
    }
    let slot = 0;
    for (const action of this.pressed) {
      if (action.startsWith('slot:')) slot = Number(action.slice(5));
    }
    return {
      move: move < 0 ? -1 : move > 0 ? 1 : 0,
      jump: this.pressed.has('jump'),
      flip: this.pressed.has('flip'),
      deliver: this.pressed.has('deliver'),
      restart: this.pressed.has('restart'),
      start: this.pressed.has('start'),
      slot,
      wheel: this.wheelDelta,
      mine: this.left,
      place: this.rightPressed,
      pointer: this.pointer.inside ? { x: this.pointer.x, y: this.pointer.y } : null,
    };
  }

  endStep() {
    this.pressed.clear();
    this.rightPressed = false;
    this.wheelDelta = 0;
  }
}
