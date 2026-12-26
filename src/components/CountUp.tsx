import React, { useEffect, useRef, useState } from 'react';

const DURATION = 700;

/** Counts from the last shown value to the new one. Jumps straight to it when the device asks for less motion. */
export const CountUp: React.FC<{ value: number; format?: (n: number) => string }> = ({
  value,
  format = (n) => String(Math.round(n)),
}) => {
  const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(still ? value : 0);
  const from = useRef(shown);

  useEffect(() => {
    if (still) {
      setShown(value);
      return;
    }
    const start = performance.now();
    const base = from.current;
    let frame = 0;
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, (now - start) / DURATION));
      const next = base + (value - base) * (1 - (1 - part) ** 3);
      from.current = next;
      setShown(part === 1 ? value : next);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, still]);

  return <>{format(shown)}</>;
};
