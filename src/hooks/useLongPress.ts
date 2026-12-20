import { useEffect, useRef } from 'react';

interface UseLongPressOptions {
  onLongPress: () => void;
  onClick: () => void;
  longPressDelay?: number;
  moveThreshold?: number;
}

const isAction = (target: EventTarget) =>
  target instanceof Element &&
  !!target.closest('a, button, [data-card-action]');

export const useLongPress = ({
  onLongPress,
  onClick,
  longPressDelay = 500,
  moveThreshold = 8,
}: UseLongPressOptions) => {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number; scrollTop: number } | null>(
    null
  );
  const ignoreClickUntil = useRef(0);

  function clearTimer() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }

  useEffect(() => clearTimer, []);

  function cancel() {
    clearTimer();
    start.current = null;
    ignoreClickUntil.current = Date.now() + 700;
  }

  function moved(touch?: React.Touch) {
    const origin = start.current;
    return (
      !origin ||
      !touch ||
      document.body.scrollTop !== origin.scrollTop ||
      Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) >=
        moveThreshold
    );
  }

  return {
    onTouchStart(e: React.TouchEvent) {
      if (e.touches.length !== 1 || isAction(e.target)) return cancel();
      clearTimer();
      ignoreClickUntil.current = 0;
      const touch = e.touches[0];
      start.current = {
        x: touch.clientX,
        y: touch.clientY,
        scrollTop: document.body.scrollTop,
      };
      timer.current = setTimeout(() => {
        const scrolled = start.current?.scrollTop !== document.body.scrollTop;
        cancel();
        if (scrolled) return;
        navigator.vibrate?.(50);
        onLongPress();
      }, longPressDelay);
    },
    onTouchMove(e: React.TouchEvent) {
      if (e.touches.length !== 1 || moved(e.touches[0])) cancel();
    },
    onTouchCancel: cancel,
    onTouchEnd(e: React.TouchEvent) {
      // 短滑可能只有起止坐标。抬手只校验手势，播放统一由浏览器 click 触发。
      if (e.touches.length || moved(e.changedTouches[0])) return cancel();
      clearTimer();
      start.current = null;
    },
    onClick(e: React.MouseEvent) {
      if (isAction(e.target)) return;
      if (e.detail !== 0 && Date.now() < ignoreClickUntil.current) return;
      onClick();
    },
  };
};
