// Плотные округлые фигуры с мягким боковым объёмом. Собственный рисунок.
import { writeFileSync } from 'node:fs';
const out = process.argv[2];
const X = 22.5;
const r2 = (n) => +n.toFixed(2);
function lathe(start, segs) {
  let d = `M${r2(X + start[0])} ${start[1]}`;
  const pts = [start];
  for (const s of segs) {
    d += s.length === 2 ? `L${r2(X + s[0])} ${s[1]}` : `C${r2(X + s[0])} ${s[1]} ${r2(X + s[2])} ${s[3]} ${r2(X + s[4])} ${s[5]}`;
    pts.push(s.slice(-2));
  }
  const last = pts[pts.length - 1];
  d += `L${r2(X - last[0])} ${last[1]}`;
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i]; const p = pts[i];
    d += s.length === 2 ? `L${r2(X - p[0])} ${p[1]}` : `C${r2(X - s[2])} ${s[3]} ${r2(X - s[0])} ${s[1]} ${r2(X - p[0])} ${p[1]}`;
  }
  return `<path d="${d}Z"/>`;
}
const bar = (w, y, h, r = h / 2) => `<rect x="${r2(X - w)}" y="${y}" width="${w * 2}" height="${h}" rx="${r}"/>`;
const ball = (y, r, x = 0) => `<circle cx="${r2(X + x)}" cy="${y}" r="${r}"/>`;
const foot = (w) => bar(w, 34.6, 5.8, 2.6);
const seam = (w, y) => `<path d="M${r2(X - w)} ${y}H${r2(X + w)}"/>`;

const shapes = {
  P: [lathe([0, 19], [[4, 19], [4.4, 26, 7, 30, 9.4, 35.5]]) + ball(13.6, 6.3) + bar(7, 19.4, 3.4) + foot(11), seam(4.4, 23.3) + seam(8.6, 34.3)],
  R: [lathe([0, 16], [[7.6, 16], [7.6, 25, 8.2, 30, 10.2, 35.5]])
    + '<path d="M12 8.6H15.400Q16.400 8.600 16.400 9.600V11.600H20V9.600Q20 8.600 21 8.600H24Q25 8.600 25 9.600V11.600H28.600V9.600Q28.600 8.600 29.600 8.600H33Q34 8.600 34 9.600V15.400Q34 18.600 30.800 18.600H14.200Q11 18.600 11 15.400V9.600Q11 8.600 12 8.600Z"/>' + foot(12.2), seam(7, 19.2) + seam(9.4, 34.3)],
  B: [lathe([0, 24], [[4.4, 24], [4.8, 28.5, 7, 31, 9.6, 35.5]])
    + lathe([0, 8], [[5.4, 11, 9, 15, 8.2, 19.4], [7.8, 21.6, 6.4, 23, 5, 24]]) + ball(7, 2.7) + bar(7.6, 23, 3.4) + foot(11.6), '<path d="M27 13.200L22.600 18.800" stroke-width="1.700"/>' + seam(4.8, 26.9) + seam(8.8, 34.3)],
  Q: [lathe([0, 23], [[6, 23], [6.2, 28.5, 7.8, 31, 10.2, 35.5]])
    + lathe([0, 8.6], [[3.6, 17.2], [7, 9.8], [8.8, 17.8], [13.4, 12.4], [11.6, 18.5, 9, 21.5, 7, 25.4]])
    + ball(7.4, 2.5) + ball(8.9, 2.2, 7.1) + ball(8.9, 2.2, -7.1) + ball(12, 2.2, 13.6) + ball(12, 2.2, -13.6) + bar(8.6, 23.8, 3.4) + foot(12.6), seam(6.2, 27.7) + seam(9.6, 34.3)],
  K: [lathe([0, 23], [[6, 23], [6.2, 28.5, 7.8, 31, 10.2, 35.5]])
    + '<path d="M21.300 3H23.700Q24.200 3 24.200 3.500V5.600H26.500Q27 5.600 27 6.100V8.300Q27 8.800 26.500 8.800H24.200V13H20.800V8.800H18.500Q18 8.800 18 8.300V6.100Q18 5.600 18.500 5.600H20.800V3.500Q20.800 3 21.300 3Z"/>'
    + lathe([0, 12.4], [[2, 11, 12.4, 9.2, 12.4, 15.6], [12.4, 19.4, 8.6, 21.4, 7, 25.4]]) + bar(8.6, 23.8, 3.4) + foot(12.6), seam(6.2, 27.7) + seam(9.6, 34.3)],
  N: ['<path d="M12.600 35.500C12.600 29.400 20 27.400 20.800 22.400C18.800 23.800 16.800 24 15 25.300C13.600 26.400 12.200 27.800 10.200 27C7.800 26.200 7 23.700 7.900 21.500C9.200 18.300 11.500 16.800 12.400 13.800C13 11.700 13.900 10.300 15.400 9.200L15.200 5.200Q15.200 4 16.300 4.500L20.200 6.600C29.800 7 35 14.600 35 24.400C35 29.200 33.200 32.200 33 35.500Z"/>' + foot(12.2),
    '<path d="M22.600 10.600C28 12.400 30.600 17.600 30.400 24.400C30.300 27.400 29.700 29.400 29 31.400" stroke-width="1.500"/>' + seam(9.4, 34.3)],
};
const themes = [
  ['w', { light: '#ffffff', shade: '#cfcfca', line: '#62615d', mark: '#a3a29c', eye: '#55544f' }],
  ['b', { light: '#4b4947', shade: '#312f2e', line: '#1f1e1c', mark: '#232120', eye: '#e9e8e4' }],
];
for (const [c, t] of themes) {
  for (const [p, [body, marks]] of Object.entries(shapes)) {
    const eye = p === 'N' ? `<circle cx="16.800" cy="14.200" r="1.500" fill="${t.eye}"/>` : '';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 45 45" stroke-linecap="round" stroke-linejoin="round">'
      + `<clipPath id="b">${body}</clipPath><g fill="${t.shade}" stroke="${t.line}" stroke-width="1.7">${body}</g>`
      // Заливка — по форме фигуры, а не квадратом на всю клетку под обрезкой: на скриншоте iPhone обрезка
      // иногда теряется, и квадрат заливал клетку целиком.
      + `<g fill="${t.shade}">${body}</g><g clip-path="url(#b)"><g fill="${t.light}" transform="translate(-2 -.9)">${body}</g>`
      + `<g fill="none" stroke="${t.mark}" stroke-width="1.1">${marks}</g></g>${eye}</svg>\n`;
    writeFileSync(`${out}/${c}${p}.svg`, svg.replace(/(\d\.\d*?)0+(?=[^\d.])/g, '$1'));
  }
}
