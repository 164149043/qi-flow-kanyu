// 内景的整体布局：顶上一条栏，下面三列——左边“探索人身”，中间是舞台，右边“五行操作台”。
// 窗口不够宽的时候，右栏（1120 以下）和左栏（700 以下）收成侧面抽屉，舞台上的按钮把它们拉出来，拉出来的时候盖一层遮罩。
// 对照模式（?lab=）只有人身，不画界面。
import { useEffect, useState } from 'react';
import { useNeijing } from './store';
import { Stage } from './ui/Stage';
import { TopBar } from './ui/TopBar';
import { Explorer } from './ui/Explorer';
import { OpsPanel } from './ui/OpsPanel';
import { About } from './ui/About';
import { Lab } from './ui/Lab';
import { dropBoot } from './boot';

export default function App() {
  const lab = useNeijing((s) => s.lab);
  const drawer = useNeijing((s) => s.drawer);
  const touring = useNeijing((s) => s.tour !== null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    // 当令的时辰跟着当前时间走，半分钟看一次表
    const t = setInterval(() => useNeijing.getState().setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  if (lab) return <Lab />;
  return (
    <div className={`studio${drawer ? ` drawer-${drawer}` : ''}${touring ? ' touring' : ''}`}>
      <TopBar />
      <div className="workspace">
        <Explorer tick={tick} />
        <Stage onReady={() => { dropBoot(); setTick((n) => n + 1); }} onError={dropBoot} />
        <OpsPanel />
      </div>
      {drawer && <div className="drawer-mask" onClick={() => useNeijing.getState().setDrawer(null)} />}
      <About />
    </div>
  );
}
