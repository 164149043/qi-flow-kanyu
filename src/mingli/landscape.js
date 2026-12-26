// 以等高线叠出远山。固定相位，切换人物时画面保持不变。
function ridge(points, ink, opacity) {
  const heights = [];
  for (let x = 0; x <= 900; x += 3) {
    const i = Math.min(Math.floor(x / 75), points.length - 2);
    const k = x / 75 - i;
    const noise = 2 * Math.sin(x / 9) + Math.sin(x / 4) + 0.9 * Math.sin(x * 1.7);
    heights.push(points[i] * (1 - k) + points[i + 1] * k + noise);
  }
  const path = n => heights.map((y,i) =>
    (i ? 'L' : 'M') + i*3 + ',' + (y + n*(2.4+Math.sin(i/12+n*.1)*.5)).toFixed(1)).join('');
  return `<path d="${path(0)}V128H0Z" fill="#f6f2e7"/>
    <g stroke="${ink}" fill="none" stroke-width=".85" opacity="${opacity}">
      ${Array.from({length:30},(_,n)=>`<path d="${path(n)}" opacity="${1-n/30}"/>`).join('')}
    </g>`;
}

export const landscape = `<svg class="landscape" aria-hidden="true" viewBox="0 0 900 128" preserveAspectRatio="none">
  <circle cx="571" cy="60" r="32" fill="#bc5036"/>
  ${ridge([126,110,94,83,56,78,48,74,54,79,26,64,29],'#867c68',.45)}
  ${ridge([123,119,112,91,106,90,94,85,98,69,83,58,44],'#61766c',.75)}
  ${ridge([130,124,123,115,121,118,103,115,108,104,82,96,71],'#304c43',.98)}
  <path d="M431 31q6-1 10 4q2-7 10-9M403 40q5-1 8 3q2-5 7-6M465 21q4 0 7 3q1-5 6-6" fill="none" stroke="#505444" stroke-width="1.5"/>
</svg>`;