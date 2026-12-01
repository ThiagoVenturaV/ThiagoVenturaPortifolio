import { useEffect, useRef, useState } from 'react';

const SIZE = 304;
const GLYPHS = ' .:;-=+*#%@';
const INK = ['#534326', '#826534', '#ad8946', '#c6a259', '#dfc484', '#f0e1b5'];
const SWEEP = Math.PI * 1.85;
const START = Math.PI * 0.71;
const EXIT_MS = 220;
const LOAD_TIMEOUT_MS = 8000;

function brushCells() {
  const cells = [];
  for (let y = 5; y < SIZE; y += 5) {
    for (let x = 4; x < SIZE; x += 4) {
      const dx = x - SIZE / 2;
      const dy = (y - SIZE / 2 + dx * 0.10) / 0.89;
      const angle = Math.atan2(dy, dx);
      const phase = ((angle - START + Math.PI * 2) % (Math.PI * 2)) / SWEEP;
      if (phase > 1) continue;

      const grain = ((Math.imul(x + y * 619, 0x45d9f3b) >>> 16) & 255) / 255;
      const radius = 106 + 3.8 * Math.sin(angle * 3 + 1) + 1.8 * Math.cos(angle * 7);
      const width = (12 + 7 * Math.sin(phase * Math.PI) + 2.3 * Math.sin(angle * 5))
        * (1 - 0.73 * Math.pow(phase, 5));
      const offset = (Math.hypot(dx, dy) - radius) / width;
      if (Math.abs(offset) > 1 + grain * 0.20) continue;
      // A rounded cross-section gives the inside of the tilted stroke a lit edge.
      const crown = Math.sqrt(Math.max(0, 1 - offset * offset));
      const light = crown * 0.51 + Math.max(0, -offset * Math.sin(angle + 0.9)) * 0.35 + grain * 0.23;
      if (light < 0.17) continue;
      cells.push({ x, y, phase, light, grain });
    }
  }
  return cells;
}

const BRUSH = brushCells();

export default function LoadingScreen({ ready, onComplete }: { ready: boolean; onComplete: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const readyRef = useRef(ready);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let exitTimer = 0;
    let finishing: number | undefined;
    let progress = 0;
    let finishFrom = 0;
    const started = performance.now();

    if (canvas && ctx) {
      const ratio = Math.min(devicePixelRatio || 1, 2);
      canvas.width = SIZE * ratio;
      canvas.height = SIZE * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.font = '7px ui-monospace, monospace';
      ctx.textBaseline = 'middle';
    }

    function draw(value: number) {
      if (!ctx) return;
      ctx.clearRect(0, 0, SIZE, SIZE);
      for (const { x, y, phase, light, grain } of BRUSH) {
        if (phase > value) continue;
        const edge = value < 1 ? Math.max(0, 1 - (value - phase) * 18) : 0;
        const pigment = Math.min(1, light + edge * 0.27);
        ctx.fillStyle = INK[Math.min(INK.length - 1, Math.floor(pigment * INK.length))];
        ctx.fillText(GLYPHS[Math.min(GLYPHS.length - 1, Math.floor((pigment + grain * 0.09) * GLYPHS.length))], x, y);
      }
    }

    function tick(now: number) {
      const elapsed = now - started;
      if (finishing === undefined && (readyRef.current || elapsed >= LOAD_TIMEOUT_MS)) {
        finishing = now;
        finishFrom = progress;
      }
      if (finishing === undefined) {
        // Readiness is a binary signal. Leave the final part of the stroke for that signal.
        progress = 0.82 * (1 - Math.exp(-elapsed / 1350));
      } else {
        const fraction = reduced.matches ? 1 : Math.min(1, (now - finishing) / 240);
        progress = finishFrom + (1 - finishFrom) * (1 - (1 - fraction) ** 2);
      }

      draw(reduced.matches ? 1 : progress);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        setExiting(true);
        exitTimer = window.setTimeout(onComplete, reduced.matches ? 0 : EXIT_MS);
      }
    }

    draw(reduced.matches ? 1 : 0);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(exitTimer);
    };
  }, [onComplete]);

  return (
    <div className={`loading-screen${exiting ? ' loading-screen--exiting' : ''}`} role="status">
      <div className="loading-emblem" aria-hidden="true">
        <canvas ref={canvasRef} width={SIZE} height={SIZE} />
        <span className="loading-kanji">斬</span>
      </div>
      <p className="loading-label">Carregando</p>
    </div>
  );
}
