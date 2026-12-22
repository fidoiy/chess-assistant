// Разбор вывода движка по протоколу UCI.

export function parseInfo(line) {
  if (!line.startsWith('info ') || /\b(lowerbound|upperbound)\b/.test(line)) return null;
  const m = line.match(/\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (.+)$/);
  if (!m) return null;
  return { depth: +m[1], rank: +m[2], type: m[3], value: +m[4], pv: m[5].trim().split(/\s+/) };
}

/**
 * Собирает варианты по глубинам и отдаёт самую глубокую итерацию,
 * в которой посчитаны все нужные ходы (и все они разные).
 */
export class LineCollector {
  constructor(wanted) {
    this.wanted = wanted;
    this.byDepth = new Map();
    this.best = null;
  }

  /** Все нужные ходы на глубине depth; null — движок её пропустил или не досчитал. */
  at(depth) {
    const row = this.byDepth.get(depth)?.filter(Boolean) || [];
    return row.length === this.wanted && new Set(row.map((i) => i.pv[0])).size === this.wanted ? row : null;
  }

  add(info) {
    if (info.rank > this.wanted) return false;
    const row = this.byDepth.get(info.depth) || [];
    row[info.rank - 1] = info;
    this.byDepth.set(info.depth, row);
    const full = row.filter(Boolean).length === this.wanted
      && new Set(row.map((i) => i.pv[0])).size === this.wanted;
    if (full && (!this.best || info.depth >= this.best[0].depth)) {
      this.best = [...row];
      return true;
    }
    return false;
  }
}

/** Оценка с точки зрения белых. turn — кто ходит в анализируемой позиции. */
export function whiteScore(info, turn) {
  const s = turn === 'w' ? 1 : -1;
  return { type: info.type, value: info.value * s || 0 };
}

export function formatScore({ type, value }) {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  if (type === 'mate') return `${sign}M${Math.abs(value)}`;
  const text = (Math.abs(value) / 100).toFixed(2);
  return text === '0.00' ? text : sign + text;
}

/** Доля белых на шкале оценки, 0..1 */
export function whiteShare({ type, value }) {
  if (type === 'mate') return value > 0 ? 1 : 0;
  return 1 / (1 + Math.exp(-0.00368208 * value));
}
