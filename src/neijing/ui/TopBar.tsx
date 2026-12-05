// 顶栏：名号（点它回门户）、一句说明、“关于图谱”。
import { Info } from 'lucide-react';
import { useNeijing } from '../store';

export function TopBar() {
  const setAbout = useNeijing((s) => s.setAbout);
  return (
    <header className="topbar">
      <a className="brand" href="index.html" aria-label="内景，返回门户" title="返回门户">
        <span className="brand-mark">内</span>
        <span className="brand-text"><b>内景<em>NEIJING</em></b><small>人身五行 · 拆解图谱</small></span>
      </a>
      <div className="top-caption"><i className="dot" />五行生克图谱<span className="ver">01</span></div>
      <button type="button" className="quiet-button" onClick={() => setAbout(true)}><Info size={15} /><span>关于图谱</span></button>
    </header>
  );
}
