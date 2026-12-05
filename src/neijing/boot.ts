// neijing.html 里零 JS 先画出的点火屏（楷体“内景”两个字）。等人身加载出来，或者确认加载失败，再淡出撤掉。
export function dropBoot() {
  const boot = document.getElementById('boot');
  if (boot) { boot.classList.add('hide'); setTimeout(() => boot.remove(), 700); }
}
