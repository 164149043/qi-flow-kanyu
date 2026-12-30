import { useGameStore } from '../store/gameStore';
import CliffQuest from './CliffQuest';
import { showConfirm } from '../utils/toastUtils';
import React, {
  useRef, useLayoutEffect,
  useEffect,
  useState,
  useMemo,
  useCallback,
} from 'react';
import { type LogEntry } from '../types';
import { ChevronsDown, Trash2, ScrollText } from 'lucide-react';

interface Props {
  logs: LogEntry[];
  playerName: string;
  className?: string;
  onClearLogs?: () => void;
}

// 限制日志数量，只显示最近200条，避免DOM过多导致卡顿
const MAX_LOGS = 201;

// 单个日志项组件，使用 memo 优化
const LogItem = React.memo<{ log: LogEntry }>(({ log }) => {
  const timeString = useMemo(
    () => new Date(log.timestamp).toLocaleTimeString(),
    [log.timestamp]
  );

  return (
    <article className={`dt-entry dt-${log.type}`}>
      <time>{timeString}</time><p>{log.text}</p>
    </article>
  );
});

LogItem.displayName = 'LogItem';

const LogPanel: React.FC<Props> = ({ logs, playerName, className, onClearLogs }) => {
  const paper = useGameStore(s => s.settings.paperJournal);
  const containerRef = useRef<HTMLDivElement>(null);
  const [showScrollButton, setShowScrollButton] = useState(false);

  const shouldAutoScrollRef = useRef(true); // 跟踪是否应该自动滚动

  // 限制日志数量，只显示最近的部分
  const displayedLogs = useMemo(() => {
    if (logs.length <= MAX_LOGS) return logs;
    return logs.slice(-MAX_LOGS + 1);
  }, [logs]);

  // 检查是否在底部
  const checkIfAtBottom = useCallback(() => {
    const container = containerRef.current;
    if (!container) return true;

    const { scrollTop, scrollHeight, clientHeight } = container;
    // 计算距离底部的距离
    const distanceFromBottom = scrollHeight - scrollTop - clientHeight;
    // 如果距离底部小于等于 50px，认为在底部（增加容差，避免频繁切换）
    return distanceFromBottom <= 50;
  }, []);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (container && (shouldAutoScrollRef.current || !logs.length)) {
      container.scrollTop = container.scrollHeight;
      shouldAutoScrollRef.current = true;
      setShowScrollButton(false);
    }
  }, [logs]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const isAtBottom = checkIfAtBottom();
      setShowScrollButton(!isAtBottom);
      // 更新自动滚动状态：如果用户手动滚动到底部，则允许自动滚动
      shouldAutoScrollRef.current = isAtBottom;
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    const observer = new ResizeObserver(() => {
      if (shouldAutoScrollRef.current) container.scrollTop = container.scrollHeight;
      handleScroll();
    });
    observer.observe(container);
    return () => {
      container.removeEventListener('scroll', handleScroll);
      observer.disconnect();
    };
  }, [checkIfAtBottom]);

  const scrollToBottom = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    container.scrollTo({
      top: container.scrollHeight,
      behavior: 'smooth',
    });

    // 更新自动滚动状态
    shouldAutoScrollRef.current = true;

    // 延迟隐藏按钮，等待滚动完成
    setTimeout(() => {
      setShowScrollButton(false);
    }, 300);
  }, []);

  return (
    <div
      className={`${paper ? "dt-paper" : ""} flex-1 bg-ink-900 relative min-h-[200px] md:min-h-[300px] ${className || ''}`}
    >
      <div className="dt-journal-head">
        <ScrollText size={18}/>修行手记
        <CliffQuest/>
        {onClearLogs && logs.length > 0 && (
          <button onClick={() => showConfirm('清空本角色的修行手记？', '清空日志', onClearLogs)} aria-label="清空日志" title="清空日志"><Trash2 size={16}/></button>
        )}
      </div>
      {/* 滚动容器 */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-y-auto relative"
      >
        {displayedLogs.length === 0 ? (
          // 空状态
          <div className="h-full flex items-center justify-center p-6">
            <div className="text-center text-stone-500">
              <div className="mb-4 opacity-50"><ScrollText size={48} className="inline" /></div>
              <p className="text-sm md:text-base font-serif">暂无日志</p>
              <p className="text-xs md:text-sm mt-2 opacity-70">游戏中的事件会显示在这里</p>
            </div>
          </div>
        ) : (
          <div className="dt-entries">
            {displayedLogs.map((log) => (
              <LogItem key={log.id} log={log} />
            ))}

          </div>
        )}
      </div>

      {/* 滚动到底部按钮 - 固定在日志窗口右下角，清除按钮左边 */}
      {showScrollButton && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-4 right-5 z-[10]
                     w-10 h-10 md:w-11 md:h-11
                     bg-stone-900/90 border border-stone-700 text-stone-400
                     hover:border-amber-500/50 hover:text-amber-500
                     rounded-full flex items-center justify-center
                     shadow-xl hover:shadow-2xl hover:scale-110 active:scale-95
                     transition-all duration-200
                     cursor-pointer pointer-events-auto"
          title="滚动到底部"
          aria-label="滚动到底部"
        >
          <ChevronsDown size={20} strokeWidth={2.5} />
        </button>
      )}

    </div>
  );
};

export default React.memo(LogPanel);
