// Обёртка над Stockfish в Web Worker. Всегда выполняется только последний запрос.
import { LineCollector, parseInfo } from './uci.js';

const URL_ = new URL('../vendor/stockfish-18-lite-single.js', import.meta.url);

export class Engine {
  constructor({ onFail }) {
    this.onFail = onFail;
    this.boot();
  }

  boot() {
    this.ready = false;
    this.job = null;
    this.next = null;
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

  /** job: { fen, moves, count, movetime, nodes?, fresh?, onProgress(depth), onDone(lines) } */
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
    this.send(`setoption name MultiPV value ${job.count}`);
    this.send(`position fen ${job.fen}${job.moves.length ? ` moves ${job.moves.join(' ')}` : ''}`);
    this.send(`go movetime ${job.movetime}${job.nodes ? ` nodes ${job.nodes}` : ''}`); // что наступит раньше
    // Если движок замолчал, честно сообщаем об этом, а не ждём вечно.
    this.timer = setTimeout(() => this.fail(), job.movetime + 20000);
  }

  read(line) {
    if (line === 'uciok') {
      this.send('setoption name Hash value 32');
      this.send('isready');
    } else if (line === 'readyok') {
      this.ready = true;
      this.run();
    } else if (line.startsWith('info ') && this.job) {
      const info = parseInfo(line);
      if (info && this.job.lines.add(info) && !this.next && !this.job.cancelled) this.job.onProgress(info.depth);
    } else if (line.startsWith('bestmove') && this.job) {
      clearTimeout(this.timer);
      const job = this.job;
      this.job = null;
      if (this.next) this.run();
      else if (!job.cancelled) {
        if (job.lines.best) job.onDone(job.lines.best);
        else this.fail();
      }
    }
  }
}
