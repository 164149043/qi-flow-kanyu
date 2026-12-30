// 顶栏：名号（点它回门户）、一句说明、“关于图谱”。
import { QUALITY, type Quality } from '../core/quality';
import { ArrowLeft, Gauge, Info } from 'lucide-react';
import { useNeijing } from '../store';

export function TopBar() {
  const quality = useNeijing(s => s.quality);
  const setAbout = useNeijing((s) => s.setAbout);
  return (
    <header className="topbar">
      <div className="top-start">
        <a className="quiet-button home-link" href="index.html" aria-label="返回首页" title="返回首页">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>返回<span className="home-suffix">首页</span></span>
        </a>
        <a className="brand" href="index.html" aria-label="内景，返回门户" title="返回门户">
          <span className="brand-mark">内</span>
          <span className="brand-text"><b>内景<em>NEIJING</em></b><small>人身五行 · 拆解图谱</small></span>
        </a>
      </div>
      <div className="top-caption"><i className="dot" />五行生克图谱<span className="ver">01</span></div>
      <div className="top-actions">
        <label className="quality-control" title="自动模式在连续慢帧时降低画质，静止后恢复">
          <Gauge size={15} aria-hidden="true" />
          <select aria-label="渲染画质" value={quality}
            onChange={e => useNeijing.getState().setQuality(e.target.value as Quality)}>
            {Object.entries(QUALITY).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button type="button" className="quiet-button" aria-label="关于图谱" onClick={() => setAbout(true)}><Info size={15} /><span>关于图谱</span></button>
      </div>
    </header>
  );
}
