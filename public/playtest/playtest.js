/*
 * ZZT Game Creator - playtest page.
 *
 * Runs the real ZZT.EXE (Reconstruction of ZZT, MIT) in the Zeta HTML5
 * emulator (MIT) inside a same-origin iframe of the editor. Plain browser
 * JavaScript served as a static file: no modules, no bundling.
 *
 * The message shapes mirror src/playtest/protocol.ts, which is the source of
 * truth; docs/PLAYTEST.md describes the protocol. Keep them in sync.
 *
 * Open index.html?demo=1 to boot public/samples/DEMO.ZZT without the editor
 * (add &autoplay=0 to stay on the title screen, &pdelay=<ms> to change the
 * delay before P).
 */
(function (root) {
  'use strict';

  // -------------------------------------------------------------------------
  // Constants (engine facts are cited; see docs/research/05 B.3)
  // -------------------------------------------------------------------------

  /** Same rule as PLAYTEST_STEM_PATTERN in protocol.ts (DOS 8.3 stem). */
  var STEM_PATTERN = /^[A-Za-z0-9_-]{1,8}$/;
  var MAX_P_DELAY_MS = 60000;

  /** 'p' with Zeta's scan code for P (keymap: "qwertyuiop" starts at 16, so p = 25). 05 B.4.1. */
  var KEY_P = { charCode: 112, scanCode: 0x19 };

  /** Key release follows the press after this delay (as in the proven smoke test). */
  var KEYUP_DELAY_MS = 50;
  /**
   * Emulated time after a key release before the next injected key. ZZT's
   * InputUpdate drains the whole BIOS buffer but keeps only one of several
   * buffered keys, so keys must arrive one at a time (INPUT.PAS › InputUpdate;
   * 05 B.3.2). During play ZZT polls once per game cycle: TickSpeed * 2
   * hundredths of a second, at most 160 ms at the slowest speed
   * (GAME.PAS › GamePlayLoop, ZZT.PAS TickSpeed).
   */
  var KEY_GAP_MS = 200;

  /**
   * Text-mode video memory inside Zeta's emulated RAM (zeta.min.js `_frame`
   * reads the screen at `_zzt_get_ram() + 0xB8000`, two bytes per cell).
   */
  var VRAM_OFFSET = 0xB8000;
  /**
   * BIOS data area 0040:006C, the timer tick count (18.2 Hz) that the
   * emulated BIOS advances. Zeta only runs while the page is rendered (its
   * main loop waits on requestAnimationFrame), so waits below count emulated
   * time: they do not run out, and keys do not pile up, while it is paused.
   */
  var BIOS_TICKS_OFFSET = 0x46C;
  var PIT_TICK_MS = 1000 / 18.2065;
  var TICKS_PER_DAY = 0x1800B0;
  /** Hard wall-clock limit for any screen wait, so a frozen emulator cannot keep a wait alive forever. */
  var MAX_WALL_WAIT_MS = 120000;
  var KEY_POLL_MS = 25;
  /** GAME.PAS › GamePlayLoop writes this at (62, 5) when the title screen waits for a command. */
  var TITLE_MARKER = { x: 62, y: 5, text: 'Pick a command:' };
  /** GAME.PAS › GamePlayLoop writes this at (64, 5) while play is paused; play always starts paused. */
  var PAUSE_MARKER = { x: 64, y: 5, text: 'Pausing...' };
  /**
   * GAME.PAS › GamePlayLoop › GameDrawSidebar writes this at (64, 7) for the
   * player's sidebar only (GameStateElement = E_PLAYER); the title screen's
   * sidebar (E_MONITOR) has " W " / " World:" there. Nothing overwrites it
   * during play.
   */
  var PLAYER_SIDEBAR_MARKER = { x: 64, y: 7, text: ' Health:' };
  /**
   * GAME.PAS › SidebarClearLine(y) writes #179 at column 60 and 19 spaces at
   * columns 61-79. During unpaused play sidebar rows 4 and 5 hold nothing
   * else: the unpause branch of GamePlayLoop and every sidebar prompt end
   * with SidebarClearLine(5) (SidebarPromptYesNo, SidebarPromptString,
   * GameDebugPrompt).
   */
  var SIDEBAR_TEXT_X = 61;
  var SIDEBAR_BLANK = '                   ';
  /**
   * GAME.PAS › PromptString draws this arrow (#31) on the row above its input.
   * The '?' prompt (GameDebugPrompt, PromptString at (63, 5)) leaves sidebar
   * row 5 blank while its input is empty; the arrow at (63, 4) gives it away.
   */
  var PROMPT_ARROW = '\x1F';
  /**
   * TXTWIND.PAS › TextWindowInit(5, 3, 50, 18) (ZZT.PAS): the frame lines
   * #198#209 + 45 x #205 + #209#181 (top) and #198#207 ... #207#181 (bottom).
   */
  var WINDOW_LINE = new Array(46).join('\xCD');
  var WINDOW_TOP = '\xC6\xD1' + WINDOW_LINE + '\xD1\xB5';
  var WINDOW_BOTTOM = '\xC6\xCF' + WINDOW_LINE + '\xCF\xB5';
  /**
   * Modal frames that take every key while they are open:
   * - an open text window (TXTWIND.PAS › TextWindowDrawOpen: top at
   *   TextWindowY = 3, bottom at TextWindowY + TextWindowHeight = 21):
   *   scrolls, object messages, help, the about screen, high scores, file lists;
   * - GAME.PAS › PopupPromptString (the high-score name prompt), rows 18-23 at x = 3.
   */
  var MODAL_FRAMES = [
    [{ x: 5, y: 3, text: WINDOW_TOP }, { x: 5, y: 21, text: WINDOW_BOTTOM }],
    [{ x: 3, y: 18, text: WINDOW_TOP }, { x: 3, y: 23, text: WINDOW_BOTTOM }]
  ];
  var PROBE_INTERVAL_MS = 100;
  /** Wall-clock interval of the game-state watcher (zgc:paused). */
  var PAUSE_WATCH_MS = 250;
  /**
   * Unpaused play is reported once the screen has shown it for this much
   * emulated time. GamePlayLoop draws the player's sidebar with a clear row 5
   * and runs the board transition before its first pass writes "Pausing...",
   * and a game that ends shows the same until the title sidebar is drawn;
   * those moments are not play. Every other state is reported at once.
   */
  var PLAYING_SETTLE_MS = 200;
  /** Emulated time to wait for the title screen, then for "Pausing..." after P. */
  var TITLE_WAIT_MS = 10000;
  var PLAY_WAIT_MS = 10000;
  /**
   * Extra emulated time after the title screen appears and before P, so a
   * stray key still in the BIOS buffer is consumed first and never shares the
   * buffer with P (05 B.3.2).
   */
  var TITLE_SETTLE_MS = 300;
  /** "Pick a command:" still intact for this much emulated time after P means ZZT never saw it; press P again. */
  var P_RETRY_AFTER_MS = 1500;
  /** At most this many automatic P presses per run. */
  var MAX_P_PRESSES = 3;
  /** Fail the run if Zeta has not called back by then (e.g. a 404 on its own scripts). */
  var BOOT_WATCHDOG_MS = 25000;

  var DEMO_WORLD_URL = '../samples/DEMO.ZZT';
  var DEMO_STEM = 'DEMO';
  var DEFAULT_P_DELAY_MS = 2000;

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function isUint8Array(value) {
    return Object.prototype.toString.call(value) === '[object Uint8Array]';
  }

  function isByte(value) {
    return typeof value === 'number' && Math.floor(value) === value && value >= 0 && value <= 255;
  }

  function isRequestId(value) {
    return typeof value === 'number' && Math.floor(value) === value && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
  }

  function isFiniteNumber(value) {
    return typeof value === 'number' && isFinite(value);
  }

  function isVolume(value) {
    return isFiniteNumber(value) && value >= 0 && value <= 1;
  }

  /** Mirrors the 'zgc:start' branch of isHostToPageMessage in protocol.ts (without `type`). */
  function isStartOptions(m) {
    return (
      m !== null &&
      typeof m === 'object' &&
      isUint8Array(m.worldBytes) &&
      typeof m.stem === 'string' &&
      STEM_PATTERN.test(m.stem) &&
      isUint8Array(m.cfgBytes) &&
      typeof m.autoPlay === 'boolean' &&
      isFiniteNumber(m.pDelayMs) &&
      m.pDelayMs >= 0 &&
      m.pDelayMs <= MAX_P_DELAY_MS &&
      (m.volume === undefined || isVolume(m.volume)) &&
      (m.blink === undefined || isFiniteNumber(m.blink))
    );
  }

  function describeError(err) {
    if (err === undefined || err === null) return 'unknown error';
    if (typeof err === 'string') return err;
    if (typeof err === 'object' && typeof err.message === 'string') return err.message;
    return String(err);
  }

  /** Zeta's VFS returns Uint8Array copies (RAM) or number arrays (localStorage). */
  function toBytes(data) {
    if (data === null || data === undefined) return null;
    if (isUint8Array(data)) return data;
    if (Array.isArray(data)) return Uint8Array.from(data);
    return null;
  }

  function asciiBytes(text) {
    var out = new Uint8Array(text.length);
    for (var i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
    return out;
  }

  /**
   * Editor shortcuts that must not reach ZZT while the game has the keyboard
   * (UI-SPEC §17.2, §20.4): Ctrl+Enter or Alt+T return to the editor, F5
   * restarts. Cmd counts as Ctrl on macOS. Returns null for every other key,
   * including Esc, which belongs to ZZT.
   */
  function hotkeyAction(event) {
    if (!event || event.isComposing) return null;
    if (event.key === 'F5') return 'restart';
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey) return 'return';
    if (event.altKey && !event.ctrlKey && !event.metaKey && (event.code === 'KeyT' || event.key === 't' || event.key === 'T')) {
      return 'return';
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Emulator console chatter
  // -------------------------------------------------------------------------

  /**
   * Known-harmless lines the emulator prints on every run. They are moved to
   * console.debug (devtools "Verbose"), so real errors stay visible in the
   * editor's console (this same-origin iframe shares the tab's devtools).
   */
  var EMULATOR_NOISE = [
    // Zeta's trace of every video BIOS call, about 25 per boot
    // ("int 0x10 AX=0F00 AH=0F AL=00 BX=0000 BL=00").
    /^int 0x10 AX=[0-9A-F]{4}\b/i,
    // ZZT looking for the world's high-score file before one exists.
    /^open: file not found: [^\s]+\.HI$/i,
    // The boot banners (ZetaInitialize's ASCII-art "zeta" logo with its
    // version; the native "zeta 1.2.0 (emsdk …)") and the command line.
    /^ *_ *\n _______\| \|_ __ _/,
    /^zeta \d+\.\d+/i,
    /^executing /i
  ];

  function isEmulatorNoise(args) {
    var first = args[0];
    if (typeof first !== 'string') return false;
    for (var i = 0; i < EMULATOR_NOISE.length; i++) {
      if (EMULATOR_NOISE[i].test(first)) return true;
    }
    return false;
  }

  /**
   * Wraps `con.log` and `con.error` so EMULATOR_NOISE goes to `con.debug`;
   * everything else (including Zeta's real errors, such as unimplemented
   * DOS calls) is passed through unchanged. Zeta's native code prints its
   * stdout and stderr through `console.log.bind(console)` and
   * `console.error.bind(console)`, bound when ZetaInitialize instantiates it,
   * and zeta.min.js calls console.log directly, so wrapping this window's
   * console before boot reroutes them without touching the vendored files.
   * The iframe has its own console object; the editor's is unaffected.
   * Idempotent.
   */
  function routeEmulatorChatter(con) {
    if (!con || typeof con.debug !== 'function') return;
    var debug = con.debug.bind(con);
    ['log', 'error'].forEach(function (level) {
      var original = con[level];
      if (typeof original !== 'function' || original.zgcRouted) return;
      var pass = original.bind(con);
      var routed = function () {
        if (isEmulatorNoise(arguments)) return debug.apply(null, arguments);
        return pass.apply(null, arguments);
      };
      routed.zgcRouted = true;
      con[level] = routed;
    });
  }

  // -------------------------------------------------------------------------
  // Page controller (DOM-free; the bootstrap below wires it to the document)
  // -------------------------------------------------------------------------

  /**
   * env = {
   *   self, parent,          // this window and the host window (same object when top-level)
   *   origin,                // location.origin; also the postMessage target origin
   *   canvas,                // the 640x350 canvas handed to Zeta
   *   zetaLoad,              // window.ZetaLoad from zeta_loader.js (may be undefined)
   *   zetaPath, enginePath,  // './zeta/', './engine/'
   *   setTimeout, clearTimeout,
   *   focusCanvas(), isFocused(),
   *   ui: { status(textOrNull), error(text) }
   * }
   */
  function createPlaytestPage(env) {
    var state = 'waiting'; // waiting -> booting -> running | failed
    var emulator = null;
    var options = null;
    var keyQueue = [];
    var keyBusy = false;
    var lastFocused = null;
    /** Last game state reported with zgc:paused (null = none reported yet). */
    var lastGameState = null;
    /** Emulated-time stopwatch of a 'playing' screen not reported yet (see PLAYING_SETTLE_MS), or null. */
    var playingLap = null;
    var playingFor = 0;
    /** zgc:started has been posted (auto play): game-state reports follow it, never precede it. */
    var startedPosted = false;
    var watchdog = null;
    var keyInjectionReported = false;

    function post(message) {
      if (message.type === 'zgc:started') startedPosted = true;
      if (!env.parent || env.parent === env.self) return; // top-level (demo) page: no host
      env.parent.postMessage(message, env.origin);
    }

    function fail(message) {
      state = 'failed';
      if (watchdog !== null) {
        env.clearTimeout(watchdog);
        watchdog = null;
      }
      env.ui.error(message);
      post({ type: 'zgc:error', message: message });
    }

    function canInjectKeys() {
      var native = emulator && emulator.emu;
      return !!native && typeof native._zzt_key === 'function' && typeof native._zzt_keyup === 'function';
    }

    function reportNoKeyInjection() {
      if (keyInjectionReported) return;
      keyInjectionReported = true;
      post({
        type: 'zgc:error',
        message: 'This Zeta build cannot inject keys; click the game and press the keys yourself (P to play).'
      });
    }

    // --- Screen probe ------------------------------------------------------

    /** Reads `length` characters of the emulated text screen at (x, y), 0-based, or null. */
    function readScreenText(x, y, length) {
      try {
        var native = emulator && emulator.emu;
        if (!native || typeof native._zzt_get_ram !== 'function' || !native.HEAPU8) return null;
        var width = typeof native._zzt_get_screen_width === 'function' ? native._zzt_get_screen_width() : 80;
        if (!(width > 0)) width = 80;
        var heap = native.HEAPU8;
        var base = native._zzt_get_ram() + VRAM_OFFSET + (y * width + x) * 2;
        if (!(base >= 0) || base + length * 2 > heap.length) return null;
        var text = '';
        for (var i = 0; i < length; i++) text += String.fromCharCode(heap[base + i * 2]);
        return text;
      } catch (err) {
        return null;
      }
    }

    function screenShows(marker) {
      return readScreenText(marker.x, marker.y, marker.text.length) === marker.text;
    }

    /** The emulated BIOS timer tick count, or null when it cannot be read. */
    function readBiosTicks() {
      try {
        var native = emulator && emulator.emu;
        if (!native || typeof native._zzt_get_ram !== 'function' || !native.HEAPU8) return null;
        var heap = native.HEAPU8;
        var b = native._zzt_get_ram() + BIOS_TICKS_OFFSET;
        if (!(b >= 0) || b + 4 > heap.length) return null;
        return (heap[b] | (heap[b + 1] << 8) | (heap[b + 2] << 16) | (heap[b + 3] << 24)) >>> 0;
      } catch (err) {
        return null;
      }
    }

    /**
     * Returns lap(wallMs): the emulated milliseconds since the previous lap,
     * from the BIOS tick count; `wallMs` when the count cannot be read.
     */
    function emulatedStopwatch() {
      var last = readBiosTicks();
      return function lap(wallMs) {
        var now = readBiosTicks();
        if (now === null || last === null) {
          last = now;
          return wallMs;
        }
        var ticks = now - last;
        if (ticks < 0) ticks += TICKS_PER_DAY; // midnight rollover
        last = now;
        return ticks * PIT_TICK_MS;
      };
    }

    /** Calls done() after `ms` of emulated time (wall-clock time when the timer cannot be read). */
    function afterEmulated(ms, done) {
      var lap = emulatedStopwatch();
      var elapsed = 0;
      function check() {
        if (state !== 'running') return;
        elapsed += lap(KEY_POLL_MS);
        if (elapsed >= ms) {
          done();
          return;
        }
        env.setTimeout(check, KEY_POLL_MS);
      }
      env.setTimeout(check, KEY_POLL_MS);
    }

    /**
     * Calls done(true) once `marker` is on screen; done(false) after
     * `timeoutMs` of emulated time (or MAX_WALL_WAIT_MS of real time), or at
     * once when the screen cannot be read.
     */
    function waitForMarker(marker, timeoutMs, done) {
      if (readScreenText(marker.x, marker.y, marker.text.length) === null) {
        done(false);
        return;
      }
      var lap = emulatedStopwatch();
      var waited = 0;
      var wall = 0;
      function poll() {
        if (state !== 'running') return;
        if (screenShows(marker)) {
          done(true);
          return;
        }
        waited += lap(PROBE_INTERVAL_MS);
        if (waited >= timeoutMs || wall >= MAX_WALL_WAIT_MS) {
          done(false);
          return;
        }
        wall += PROBE_INTERVAL_MS;
        env.setTimeout(poll, PROBE_INTERVAL_MS);
      }
      poll();
    }

    // --- Key injection -------------------------------------------------------

    function enqueueKey(charCode, scanCode, done, requestId) {
      keyQueue.push({ charCode: charCode, scanCode: scanCode, done: done || null, requestId: requestId });
      pumpKeys();
    }

    function pumpKeys() {
      if (keyBusy || keyQueue.length === 0 || state !== 'running') return;
      if (!canInjectKeys()) {
        keyQueue = [];
        reportNoKeyInjection();
        return;
      }
      var key = keyQueue.shift();
      var native = emulator.emu;
      keyBusy = true;
      try {
        native._zzt_key(key.charCode, key.scanCode);
      } catch (err) {
        post({ type: 'zgc:error', message: 'Key injection failed: ' + describeError(err) });
      }
      env.setTimeout(function () {
        try {
          native._zzt_keyup(key.scanCode);
        } catch (err) {
          /* the press was delivered; a failed release is harmless */
        }
        afterEmulated(KEY_GAP_MS, function () {
          keyBusy = false;
          if (key.requestId !== undefined) post({ type: 'zgc:keyDone', requestId: key.requestId });
          if (key.done) key.done();
          pumpKeys();
        });
      }, KEYUP_DELAY_MS);
    }

    // --- Boot ----------------------------------------------------------------

    /**
     * Injects P and watches the screen. ZZT reloads the world by its header
     * Name and starts paused on CurrentBoard (GAME.PAS › GameTitleLoop 'P';
     * 05 B.3.3), so "Pausing..." confirms play. Processing P replaces
     * "Pick a command:" at once (WorldLoad writes 'Loading.....' at (62, 5)),
     * so a title marker that stays intact for P_RETRY_AFTER_MS means ZZT never
     * saw the key: press P again, at most MAX_P_PRESSES times in all.
     */
    function pressPAndConfirm() {
      var presses = 0;

      function press() {
        if (state !== 'running') return;
        if (!canInjectKeys()) {
          reportNoKeyInjection();
          return;
        }
        presses++;
        enqueueKey(KEY_P.charCode, KEY_P.scanCode, watch);
      }

      function watch() {
        if (readScreenText(PAUSE_MARKER.x, PAUSE_MARKER.y, PAUSE_MARKER.text.length) === null) {
          post({ type: 'zgc:started', confirmed: false });
          return;
        }
        var lap = emulatedStopwatch();
        var waited = 0;
        var wall = 0;
        var titleFor = 0;
        function poll() {
          if (state !== 'running') return;
          if (screenShows(PAUSE_MARKER)) {
            post({ type: 'zgc:started', confirmed: true });
            return;
          }
          var dt = lap(PROBE_INTERVAL_MS);
          waited += dt;
          titleFor = screenShows(TITLE_MARKER) ? titleFor + dt : 0;
          if (titleFor >= P_RETRY_AFTER_MS && presses < MAX_P_PRESSES) {
            press();
            return;
          }
          if (waited >= PLAY_WAIT_MS || wall >= MAX_WALL_WAIT_MS) {
            post({ type: 'zgc:started', confirmed: false });
            return;
          }
          wall += PROBE_INTERVAL_MS;
          env.setTimeout(poll, PROBE_INTERVAL_MS);
        }
        poll();
      }

      press();
    }

    /**
     * Play: wait pDelayMs, then for the title screen ("Pick a command:"), then
     * press P. Without a readable screen this degrades to "P after pDelayMs"
     * with confirmed: false.
     */
    function scheduleAutoPlay(delayMs) {
      env.setTimeout(function () {
        if (state !== 'running') return;
        waitForMarker(TITLE_MARKER, TITLE_WAIT_MS, function (titleSeen) {
          if (titleSeen) afterEmulated(TITLE_SETTLE_MS, pressPAndConfirm);
          else pressPAndConfirm();
        });
      }, delayMs);
    }

    function onZetaLoaded(emu, err) {
      if (state !== 'booting') return;
      if (watchdog !== null) {
        env.clearTimeout(watchdog);
        watchdog = null;
      }
      if (!emu) {
        fail('Zeta could not start ZZT: ' + describeError(err));
        return;
      }
      emulator = emu;
      state = 'running';
      // Zeta treats audio.volume 0 as "use the default", so apply the volume explicitly.
      if (options.volume !== undefined && typeof emu.setVolume === 'function') {
        try {
          emu.setVolume(options.volume);
        } catch (e) {
          /* ignore */
        }
      }
      env.ui.status(null);
      env.focusCanvas();
      post({
        type: 'zgc:ready',
        canInjectKeys: canInjectKeys(),
        canReadScreen: readScreenText(0, 0, 1) !== null
      });
      notifyFocusChange();
      pumpKeys();
      watchGameState();
      if (options.autoPlay) scheduleAutoPlay(options.pDelayMs);
    }

    /** Boots Zeta once. `opts` has the fields of a zgc:start message (type optional). */
    function boot(opts) {
      if (state !== 'waiting') {
        post({ type: 'zgc:error', message: 'This playtest page already started a run; reload it to start another.' });
        return;
      }
      if (!isStartOptions(opts)) {
        post({ type: 'zgc:error', message: 'Invalid zgc:start message.' });
        return;
      }
      var zetaLoad = env.zetaLoad;
      if (typeof zetaLoad !== 'function') {
        state = 'booting';
        fail('The Zeta emulator did not load (zeta/zeta_loader.js is missing).');
        return;
      }
      options = opts;
      state = 'booting';
      env.ui.status('Loading ZZT…');

      var worldFile = opts.stem.toUpperCase() + '.ZZT';
      var zetaOptions = {
        render: { canvas: env.canvas },
        path: env.zetaPath,
        // ZZT.PAS › ParseArguments strips ".ZZT"; the title load reads <stem>.ZZT
        // and P later reloads <header Name>.ZZT, so Name must equal the stem.
        arg: worldFile,
        // Presses K, C, Enter: controller and video prompts, then the about screen (05 B.3.1).
        engine: { skip_kc: true },
        // No `storage`: saves and high scores stay in RAM for this run only.
        files: [
          { type: 'file', url: env.enginePath + 'ZZT.EXE', filename: 'ZZT.EXE' },
          { type: 'file', url: env.enginePath + 'ZZT.DAT', filename: 'ZZT.DAT' },
          { type: 'array', filename: 'ZZT.CFG', data: opts.cfgBytes },
          { type: 'array', filename: worldFile, data: opts.worldBytes }
        ]
      };
      if (opts.blink !== undefined) zetaOptions.render.blink_cycle_duration = opts.blink;
      if (opts.volume !== undefined) zetaOptions.audio = { volume: opts.volume };

      watchdog = env.setTimeout(function () {
        watchdog = null;
        if (state === 'booting') fail('The Zeta emulator did not finish loading within ' + BOOT_WATCHDOG_MS / 1000 + ' s.');
      }, BOOT_WATCHDOG_MS);

      try {
        zetaLoad(zetaOptions, onZetaLoaded);
      } catch (err) {
        fail('Zeta could not start ZZT: ' + describeError(err));
      }
    }

    // --- Game state ----------------------------------------------------------------

    /**
     * What ZZT is doing, read from the emulated screen; null when it cannot be read.
     * - 'busy': a text window or the high-score name prompt is open (MODAL_FRAMES).
     * - 'paused': "Pausing..." at (64, 5): GamePlayLoop writes it on every pass
     *   while GamePaused is set, so it also catches what host-side key events
     *   cannot see (P during play, a passage, the zap restart).
     * - 'title': "Pick a command:" at (62, 5), also after a game ends.
     * - 'playing': the player's sidebar is up (PLAYER_SIDEBAR_MARKER), sidebar
     *   row 5 is clear (the unpause branch and every prompt leave it so) and no
     *   prompt arrow is on row 4.
     * - 'busy' for anything else: a sidebar prompt ("End this game?" and
     *   "Quit ZZT?" at (63, 5), the save-game name, the '?' prompt),
     *   "Loading....." / "Saving...", the title screen's game-speed slider.
     */
    function readGameState() {
      var row5 = readScreenText(SIDEBAR_TEXT_X, 5, SIDEBAR_BLANK.length);
      var row4 = readScreenText(SIDEBAR_TEXT_X, 4, SIDEBAR_BLANK.length);
      if (row5 === null || row4 === null) return null;
      for (var i = 0; i < MODAL_FRAMES.length; i++) {
        if (screenShows(MODAL_FRAMES[i][0]) && screenShows(MODAL_FRAMES[i][1])) return 'busy';
      }
      if (screenShows(PAUSE_MARKER)) return 'paused';
      if (screenShows(TITLE_MARKER)) return 'title';
      if (screenShows(PLAYER_SIDEBAR_MARKER) && row5 === SIDEBAR_BLANK && row4.indexOf(PROMPT_ARROW) < 0) {
        return 'playing';
      }
      return 'busy';
    }

    function reportGameState(gameState) {
      if (gameState === lastGameState) return;
      // Nothing to report until play has started: GameTitleLoop starts play paused (P and R set GamePaused).
      if (lastGameState === null && gameState !== 'paused') return;
      lastGameState = gameState;
      post({ type: 'zgc:paused', paused: gameState !== 'playing', state: gameState });
    }

    /**
     * Reports what ZZT is doing whenever it changes (zgc:paused; see
     * readGameState). `paused` is true unless ZZT is in unpaused play with
     * no prompt or window open, so keys typed for the game (cheats) are only
     * sent when ElementPlayerTick reads them. Runs only while the screen can
     * be read.
     */
    function watchGameState() {
      if (state !== 'running') return;
      var gameState = readGameState();
      if (gameState === null) return;
      // Auto play confirms the start itself (zgc:started); report the game state after it.
      if (!options.autoPlay || startedPosted) {
        if (gameState !== 'playing') {
          playingLap = null;
          reportGameState(gameState);
        } else if (lastGameState !== 'playing') {
          if (playingLap === null) {
            playingLap = emulatedStopwatch();
            playingFor = 0;
          } else {
            playingFor += playingLap(PAUSE_WATCH_MS);
          }
          if (playingFor >= PLAYING_SETTLE_MS) {
            playingLap = null;
            reportGameState(gameState);
          }
        }
      }
      env.setTimeout(watchGameState, PAUSE_WATCH_MS);
    }

    // --- Focus -----------------------------------------------------------------

    /** Posts focus-lost / focus-gained when the canvas focus state changes (after boot). */
    function notifyFocusChange() {
      if (state !== 'running') return;
      var focused = !!env.isFocused();
      if (focused === lastFocused) return;
      lastFocused = focused;
      post({ type: focused ? 'zgc:focus-gained' : 'zgc:focus-lost' });
    }

    // --- Messages from the host -------------------------------------------------

    function handleMessage(event) {
      var data = event.data;
      // Zeta drives its own main loop with window.postMessage("zzt_tick"); skip non-objects first.
      if (data === null || typeof data !== 'object') return;
      if (event.origin !== env.origin || event.source !== env.parent) return;
      switch (data.type) {
        case 'zgc:start':
          boot(data);
          return;
        case 'zgc:getFile': {
          if (!isRequestId(data.requestId) || typeof data.name !== 'string' || data.name.length === 0) return;
          var bytes = null;
          if (emulator && typeof emulator.getFile === 'function') {
            try {
              bytes = toBytes(emulator.getFile(data.name));
            } catch (err) {
              bytes = null;
            }
          }
          post({ type: 'zgc:file', requestId: data.requestId, data: bytes });
          return;
        }
        case 'zgc:listFiles': {
          if (!isRequestId(data.requestId)) return;
          var names = [];
          if (emulator && typeof emulator.listFiles === 'function') {
            try {
              var listed = emulator.listFiles();
              if (Array.isArray(listed)) {
                names = listed.filter(function (n) {
                  return typeof n === 'string';
                });
              }
            } catch (err) {
              names = [];
            }
          }
          post({ type: 'zgc:fileList', requestId: data.requestId, names: names });
          return;
        }
        case 'zgc:key':
          if (!isByte(data.charCode) || !isByte(data.scanCode) || (data.charCode === 0 && data.scanCode === 0)) return;
          if (data.requestId !== undefined && !isRequestId(data.requestId)) return;
          enqueueKey(data.charCode, data.scanCode, null, data.requestId);
          return;
        case 'zgc:setVolume':
          if (!isVolume(data.volume) || !emulator || typeof emulator.setVolume !== 'function') return;
          try {
            emulator.setVolume(data.volume);
          } catch (err) {
            /* ignore */
          }
          return;
        case 'zgc:focus':
          env.focusCanvas();
          return;
        default:
          return;
      }
    }

    return {
      handleMessage: handleMessage,
      boot: boot,
      fail: fail,
      notifyFocusChange: notifyFocusChange,
      /** Tells the host that this page is listening (send once, after wiring the listener). */
      announce: function () {
        post({ type: 'zgc:hello' });
      },
      /** Forwards an editor shortcut caught by the keydown capture listener. */
      hotkey: function (action) {
        post({ type: 'zgc:hotkey', action: action });
      },
      getState: function () {
        return state;
      },
      /** The Zeta emulator object, for debugging from the console. */
      getEmulator: function () {
        return emulator;
      }
    };
  }

  // -------------------------------------------------------------------------
  // Bootstrap (real document only)
  // -------------------------------------------------------------------------

  function bootstrap(win, doc) {
    var canvas = doc.getElementById('screen');
    var statusEl = doc.getElementById('status');
    var errorEl = doc.getElementById('error');

    // Before boot: Zeta binds the console when it starts.
    routeEmulatorChatter(win.console);

    // Zeta requests pointer lock on every mousedown on the canvas. ZZT runs in
    // keyboard mode here (skip_kc answers K), so the mouse is unused, and a
    // locked pointer would need Esc to release, which ZZT also receives.
    canvas.requestPointerLock = function () {
      return Promise.resolve();
    };

    function focusCanvas() {
      try {
        canvas.focus({ preventScroll: true });
      } catch (err) {
        canvas.focus();
      }
    }

    var ui = {
      status: function (text) {
        statusEl.textContent = text || '';
        statusEl.hidden = !text;
      },
      error: function (text) {
        statusEl.hidden = true;
        errorEl.textContent = text;
        errorEl.hidden = false;
      }
    };

    var page = createPlaytestPage({
      self: win,
      parent: win.parent,
      origin: win.location.origin,
      canvas: canvas,
      zetaLoad: win.ZetaLoad,
      zetaPath: './zeta/',
      enginePath: './engine/',
      setTimeout: function (fn, ms) {
        return win.setTimeout(fn, ms);
      },
      clearTimeout: function (id) {
        win.clearTimeout(id);
      },
      focusCanvas: focusCanvas,
      isFocused: function () {
        return doc.hasFocus() && doc.activeElement === canvas;
      },
      ui: ui
    });
    root.ZgcPlaytest.page = page;

    win.addEventListener('message', page.handleMessage);

    // Editor shortcuts: capture phase on window runs before Zeta's document
    // keydown listener, so these keys never reach ZZT (or reload the page on F5).
    if (win.parent !== win) {
      win.addEventListener(
        'keydown',
        function (event) {
          var action = hotkeyAction(event);
          if (action === null) return;
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) page.hotkey(action);
        },
        true
      );
    }

    // Focus changes settle asynchronously (blur fires before the new focus).
    function queueFocusCheck() {
      win.setTimeout(page.notifyFocusChange, 0);
    }
    canvas.addEventListener('focus', queueFocusCheck);
    canvas.addEventListener('blur', queueFocusCheck);
    win.addEventListener('focus', queueFocusCheck);
    win.addEventListener('blur', queueFocusCheck);

    // Clicking anywhere in the page gives the game the keyboard (Zeta only
    // reads keys whose event target is its canvas).
    doc.addEventListener('mousedown', function (event) {
      if (errorEl.contains(event.target)) return;
      event.preventDefault();
      focusCanvas();
    });

    // Integer scaling in device pixels, centred by the page's flex layout.
    function fitCanvas() {
      var vw = doc.documentElement.clientWidth;
      var vh = doc.documentElement.clientHeight;
      if (!(vw > 0) || !(vh > 0)) return;
      var dpr = win.devicePixelRatio || 1;
      var fit = Math.min((vw * dpr) / 640, (vh * dpr) / 350);
      var scale = fit >= 1 ? Math.floor(fit) : fit;
      canvas.style.width = (640 * scale) / dpr + 'px';
      canvas.style.height = (350 * scale) / dpr + 'px';
    }
    fitCanvas();
    win.addEventListener('resize', fitCanvas);

    var params = new URLSearchParams(win.location.search);
    if (params.get('demo') === '1') {
      startDemo(win, page, ui, params);
    } else {
      ui.status(win.parent === win ? 'Open this page from the editor, or add ?demo=1 to the URL.' : 'Waiting for the editor…');
      page.announce();
    }
  }

  function startDemo(win, page, ui, params) {
    var rawDelay = params.get('pdelay');
    var pDelay = rawDelay === null ? DEFAULT_P_DELAY_MS : Number(rawDelay);
    if (!(pDelay >= 0 && pDelay <= MAX_P_DELAY_MS)) pDelay = DEFAULT_P_DELAY_MS;
    ui.status('Loading the demo world…');
    win
      .fetch(DEMO_WORLD_URL)
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + DEMO_WORLD_URL);
        return response.arrayBuffer();
      })
      .then(function (buffer) {
        page.boot({
          worldBytes: new Uint8Array(buffer),
          stem: DEMO_STEM,
          cfgBytes: asciiBytes('*' + DEMO_STEM + '\r\nREGISTERED\r\n'),
          autoPlay: params.get('autoplay') !== '0',
          pDelayMs: pDelay
        });
      })
      .catch(function (err) {
        page.fail('Could not load the demo world: ' + describeError(err));
      });
  }

  root.ZgcPlaytest = {
    createPlaytestPage: createPlaytestPage,
    hotkeyAction: hotkeyAction,
    routeEmulatorChatter: routeEmulatorChatter,
    constants: {
      KEY_P: KEY_P,
      KEYUP_DELAY_MS: KEYUP_DELAY_MS,
      KEY_GAP_MS: KEY_GAP_MS,
      VRAM_OFFSET: VRAM_OFFSET,
      BIOS_TICKS_OFFSET: BIOS_TICKS_OFFSET,
      PIT_TICK_MS: PIT_TICK_MS,
      MAX_WALL_WAIT_MS: MAX_WALL_WAIT_MS,
      TITLE_MARKER: TITLE_MARKER,
      PAUSE_MARKER: PAUSE_MARKER,
      PLAYER_SIDEBAR_MARKER: PLAYER_SIDEBAR_MARKER,
      MODAL_FRAMES: MODAL_FRAMES,
      PROBE_INTERVAL_MS: PROBE_INTERVAL_MS,
      PAUSE_WATCH_MS: PAUSE_WATCH_MS,
      PLAYING_SETTLE_MS: PLAYING_SETTLE_MS,
      TITLE_WAIT_MS: TITLE_WAIT_MS,
      PLAY_WAIT_MS: PLAY_WAIT_MS,
      TITLE_SETTLE_MS: TITLE_SETTLE_MS,
      P_RETRY_AFTER_MS: P_RETRY_AFTER_MS,
      MAX_P_PRESSES: MAX_P_PRESSES,
      BOOT_WATCHDOG_MS: BOOT_WATCHDOG_MS
    }
  };

  if (root.document && typeof root.document.getElementById === 'function') {
    bootstrap(root, root.document);
  }
})(this);
