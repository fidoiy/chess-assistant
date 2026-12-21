// Обёртка над Stockfish в Web Worker. Всегда выполняется только последний запрос.
import { LineCollector, parseInfo } from './uci.js';

const URL_ = new URL('../vendor/stockfish-19-lite-single.js', import.meta.url);
/** Лёгкая сборка Stockfish 19 завышает сотые пешки: на 450 позициях те же шансы на победу дают баллы в 1,36 раза больше,
    чем у 18. На шкале 18 держатся проценты, оценки ходов и то, когда сдаётся бот, поэтому приводим к ней сразу при чтении. */
const CP_SCALE = 0.74;

export class Engine {
  constructor({ onFail, onReady, hash = 32 }) {
    Object.assign(this, { onFail, onReady, hash });
    this.boot();
  }

  boot() {
    this.ready = false;
    this.job = null;
    this.next = null;
    this.skill = 20;
    this.worker = new Worker(URL_);
    this.worker.onmessage = (e) => this.read(String(e.data));
    this.worker.onerror = (e) => { e.preventDefault?.(); this.fail(); };
    this.send('uci');
  }

  fail() {
    this.worker.terminate();
    clearTimeout(this.timer);
    this.ready = false;
    this.job = this.next = null;
    this.worker = null;
    this.onFail();
  }

  send(cmd) { this.worker.postMessage(cmd); }

  /** job: { fen, moves, count, movetime, nodes?, depth?, skill?, fresh?, onProgress(depth, lines), onDone(lines, move) }; move — ход с учётом силы skill */
  analyze(job) {
    if (!this.worker) this.boot();
    this.next = job;
    if (this.job) this.send('stop');
    else this.run();
  }

  cancel() {
    this.next = null;
    if (this.job) { this.job.cancelled = true; this.send('stop'); }
  }

  run() {
    if (!this.ready || this.job || !this.next) return;
    const job = (this.job = this.next);
    this.next = null;
    job.lines = new LineCollector(job.count);
    if (job.fresh) this.send('ucinewgame'); // забыть прошлые позиции
    const skill = job.skill ?? 20; // 20 — полная сила
    if (skill !== this.skill) this.send(`setoption name Skill Level value ${this.skill = skill}`);
    this.send(`setoption name MultiPV value ${job.count}`);
    this.send(`position fen ${job.fen}${job.moves.length ? ` moves ${job.moves.join(' ')}` : ''}`);
    this.send(`go movetime ${job.movetime}${job.nodes ? ` nodes ${job.nodes}` : ''}${job.depth ? ` depth ${job.depth}` : ''}`); // что наступит раньше
    // Если движок замолчал, честно сообщаем об этом, а не ждём вечно.
    this.timer = setTimeout(() => this.fail(), job.movetime + 20000);
  }

  read(line) {
    if (line === 'uciok') {
      this.send(`setoption name Hash value ${this.hash}`);
      this.send('isready');
    } else if (line === 'readyok') {
      this.ready = true;
      this.run();
      this.onReady?.();
    } else if (line.startsWith('info ') && this.job) {
      const info = parseInfo(line);
      if (info?.type === 'cp') info.value = Math.round(info.value * CP_SCALE);
      if (info && this.job.lines.add(info) && !this.next && !this.job.cancelled) this.job.onProgress(info.depth, this.job.lines.best);
    } else if (line.startsWith('bestmove') && this.job) {
      clearTimeout(this.timer);
      const job = this.job;
      this.job = null;
      if (this.next) this.run();
      else if (!job.cancelled) {
        if (job.lines.best) job.onDone(job.lines.best, line.split(' ')[1]);
        else this.fail();
      }
    }
  }
}

/**
 * Несколько движков для разбора партии: позиции считаются одновременно на разных ядрах.
 * Каждая позиция считается с чистой памятью (fresh), поэтому итог не зависит от числа движков.
 */
export class EnginePool {
  constructor({ onFail }) {
    this.onFail = onFail;
    this.engines = [];
    this.queue = [];
  }

  /** Запускает движки заранее, пока человек выбирает партию. */
  start() {
    if (this.engines.length) return;
    // Одно ядро оставляем странице; на телефоне движков меньше, чтобы хватило памяти.
    const most = matchMedia('(pointer: coarse)').matches ? 3 : 4;
    const size = Math.max(1, Math.min(most, (navigator.hardwareConcurrency || 2) - 1));
    this.engines = Array.from({ length: size }, () => {
      const engine = new Engine({ hash: 16, onReady: () => this.feed(engine), onFail: () => this.lost(engine) });
      return engine;
    });
  }

  run(jobs) {
    this.stop();
    this.start();
    this.queue = [...jobs];
    for (const engine of this.engines) this.feed(engine);
  }

  feed(engine) {
    if (!engine.ready || !this.queue.length) return;
    const job = this.queue.shift();
    engine.task = job;
    engine.analyze({ ...job, fresh: true, onProgress() {}, onDone: (raw) => { engine.task = null; job.onDone(raw); this.feed(engine); } });
  }

  /** Движок не запустился или замолчал: его позицию досчитают остальные. */
  lost(engine) {
    this.engines = this.engines.filter((e) => e !== engine);
    if (engine.task) this.queue.unshift(engine.task);
    if (!this.engines.length) { this.queue = []; this.onFail(); return; }
    const idle = this.engines.find((e) => !e.task);
    if (idle) this.feed(idle);
  }

  stop() {
    this.queue = [];
    for (const engine of this.engines) { engine.task = null; engine.cancel(); }
  }

  /** Освобождает память. */
  close() {
    this.stop();
    for (const engine of this.engines) { clearTimeout(engine.timer); engine.worker?.terminate(); }
    this.engines = [];
  }
}
