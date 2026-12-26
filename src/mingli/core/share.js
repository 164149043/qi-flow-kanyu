// 旧链接缺少分钟、城市及版本。字段格式在此校验，日期范围交给 buildChart。
const fields = {y:'year',m:'month',d:'day',h:'hour',i:'minute',g:'gender',t:'tstOffsetMin'};
export function chartHash(A, B) {
  const q = new URLSearchParams({v:'2'});
  function put(prefix, input) {
    for (const [key, field] of Object.entries(fields)) q.set(prefix + key, input[field] ?? 0);
    if (input.city) q.set(prefix + 'c', input.city);
  }
  put('a', A);
  if (B) { q.set('m','he'); put('b', B); }
  if (A.calendar === 'lunar') q.set('cal','l');
  if (A.sect === 1) q.set('sect','1');
  return '#' + q.toString();
}

export function parseHash(hash) {
  if (!hash || hash === '#') return null;
  const q = new URLSearchParams(hash.slice(1));
  const invalid = () => { throw new RangeError('分享参数不完整或格式有误'); };
  const pair = q.get('m') === 'he';
  if ((q.has('v') && q.get('v') !== '2') || (q.has('m') && !pair) ||
      (q.has('cal') && q.get('cal') !== 'l') ||
      (q.has('sect') && !['1','2'].includes(q.get('sect')))) invalid();
  const calendar = q.has('cal') ? 'lunar' : 'solar';
  const sect = q.get('sect') === '1' ? 1 : 2;
  function person(prefix, gender) {
    const result = {calendar, sect, city:q.get(prefix+'c') || '', gender, minute:0, tstOffsetMin:0};
    for (const [key, field] of Object.entries(fields)) {
      const raw = q.get(prefix+key);
      if (raw === null && !q.has('v') && ['g','i','t'].includes(key)) continue;
      const pattern = key === 't' ? /^-?\d+(?:\.\d+)?$/ : /^-?\d+$/;
      if (!pattern.test(raw) || !Number.isFinite(Number(raw))) invalid();
      result[field] = Number(raw);
    }
    return result;
  }
  return {mode:pair?'he':'pan', calendar, sect, A:person('a',1), B:pair?person('b',0):null};
}
