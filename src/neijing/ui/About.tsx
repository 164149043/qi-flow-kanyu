// “关于图谱”：从右边拉出来的抽屉。是什么、怎么用、依据和数据从哪来，底下是渲染选项。
import { useNeijing } from '../store';
import { Range, Switch } from './controls';

function RenderOptions() {
  const e = useNeijing((s) => s.effects);
  const set = (p: Partial<typeof e>) => useNeijing.getState().setEffects(p);
  return (
    <section className="ab-sec">
      <h3>渲染</h3>
      <p>复刻 Z-Anatomy 工作台的观感：方向光、凹陷加暗、黑色轮廓线。关掉可以看差别。</p>
      <label className="ab-row"><span>光照贴图</span><Switch on={e.matcap} label="光照贴图" onChange={(v) => set({ matcap: v })} /></label>
      <label className="ab-row"><span>凹陷加暗</span><Range value={Math.round(e.cavity * 100)} max={150} label="凹陷加暗" onChange={(v) => set({ cavity: v / 100 })} /></label>
      <label className="ab-row"><span>结构间遮蔽</span><Range value={Math.round(e.ao * 100)} max={150} label="结构间遮蔽" onChange={(v) => set({ ao: v / 100 })} /></label>
      <label className="ab-row"><span>轮廓线</span><Range value={Math.round(e.outline * 100)} label="轮廓线" onChange={(v) => set({ outline: v / 100 })} /></label>
    </section>
  );
}

export function About() {
  const open = useNeijing((s) => s.about);
  if (!open) return null;
  return (
    <div className="about-wrap" role="dialog" aria-modal="false" aria-label="关于内景">
      <div className="about-scrim" onClick={() => useNeijing.getState().setAbout(false)} />
      <aside className="about">
        <button type="button" className="icon-button about-close" aria-label="关闭" onClick={() => useNeijing.getState().setAbout(false)}>✕</button>
        <h2>关于内景</h2>
        <p className="about-sub">NEIJING · 人身五行</p>
        <p className="about-lead">把人身当成一件精密的作品拆开来看：脏腑在哪一层，经络怎么走，五行生克怎么在身体上传导。</p>
        <section className="ab-sec"><h3>如何探索</h3>
          <p>拖动画面旋转，滚轮缩放。左栏开关七层、搜索结构、穴位和经；右栏拖五行滑块，看其余四行怎么跟着变。</p>
          <p>点模型、目录或五行环选中一样东西，镜头不动，右边浮出详情。五行环上圆是脏，圆底下的腑名也能点：点「胆」选胆，它的肝描上一圈虚线。挡在它前面的别的器官会自动让开——选肾，肠子和胃先隐去。详情里可以拉近观察，或者单独查看——画面只留它一个，再点它的部件看细节。脏腑详情里「在体」一项能打开这一脏所主的那一层，比如肝合筋。</p>
          <p>全身视图下胸腹部穴位很密，点脏腑容易被穴位截走：左栏关掉「穴位」就好点了。</p>
          <p>滑动底部拆解条，逐步展开人体。快捷键：F、B、L、R 正面、背面、左侧、右侧，H 周身，Esc 取消选中。</p>
        </section>
        <section className="ab-sec"><h3>五行与生克</h3>
          <p>环上五个圆点是五脏，腑随其脏。相生相克的方向是古来的定式；生克结论里“乘”“侮”的规则出自《素问·五运行大论》：“气有余，则制己所胜而侮所不胜；其不及，则己所不胜侮而乘之，己所胜轻而侮之。”母子相及用的是母病及子、子盗母气、子盛及母。什么算旺、什么算衰，以及拖动一行时其余各行跟着变多少，是定下的数值，没有典籍可对。</p>
        </section>
        <section className="ab-sec"><h3>模型与数据</h3>
          <p>人体模型和穴位来自 Acu361（Z-Anatomy、BodyParts3D）；脏腑另从 Z-Anatomy 导出了未减面的一版，面数是原来的三倍。结构的中文说明来自开放解剖图谱。心包没有实体，图中用心脏代替；三焦没有单独的器官。</p>
          <p className="about-note">用于结构探索与学习，不用于诊断。</p>
        </section>
        <RenderOptions />
      </aside>
    </div>
  );
}
