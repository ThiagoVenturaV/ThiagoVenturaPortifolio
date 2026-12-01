import { useEffect, useRef } from 'react';

type Point = { x: number; y: number; z: number; light: number; trim: boolean };

const GLYPHS = '.:-=+*#%';
const STEP = 0.045;

function buildTorii() {
  const points: Point[] = [];

  function beam(width: number, height: number, depth: number, y: number, bow = 0, trim = false) {
    const end = width / 2;
    for (let x = -end; x <= end + STEP / 2; x += STEP) {
      const rise = bow * Math.pow(Math.abs(x / end), 3);
      for (let dy = 0; dy <= height + STEP / 2; dy += STEP) {
        points.push({ x, y: y + rise + dy, z: depth / 2, light: 0.63, trim });
        points.push({ x, y: y + rise + dy, z: -depth / 2, light: 0.42, trim });
      }
      for (let z = -depth / 2; z <= depth / 2; z += STEP) {
        points.push({ x, y: y + rise + height, z, light: 0.92, trim });
        points.push({ x, y: y + rise, z, light: 0.34, trim });
        if (Math.abs(x) > end - STEP) {
          for (let dy = STEP; dy < height; dy += STEP) {
            points.push({ x, y: y + rise + dy, z, light: x > 0 ? 0.44 : 0.76, trim });
          }
        }
      }
    }
  }

  function post(side: number, bottom: number, top: number, radius: number) {
    for (let y = bottom; y <= top; y += STEP) {
      const x = side * (1.61 - (y + 1.55) * 0.076);
      for (let i = 0; i < 38; i++) {
        const angle = i * Math.PI / 19;
        const normalX = Math.cos(angle);
        const normalZ = Math.sin(angle);
        const light = 0.37 + 0.44 * Math.max(0, -normalX * 0.56 + normalZ * 0.82);
        points.push({ x: x + normalX * radius, y, z: normalZ * radius, light, trim: false });
      }
    }
  }

  for (const side of [-1, 1]) {
    post(side, -1.52, 1.2, 0.205);
    post(side, -1.62, -1.28, 0.25);
  }
  beam(4.1, 0.2, 0.39, 0.63);
  beam(0.37, 0.49, 0.38, 0.74, 0, true);
  beam(4.66, 0.18, 0.5, 1.13, 0.23);
  beam(5.06, 0.13, 0.62, 1.31, 0.3, true);
  return points;
}

const TORII = buildTorii();
const PALETTE = [
  ['#343e29', '#414d2e', '#4c5733', '#5a6138', '#646a41', '#707549'],
  ['#4a4128', '#5b4f2d', '#6a5b32', '#786637', '#8c7440', '#9d844a'],
];

export default function ToriiAscii() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let frame = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    let cellWidth = 5;
    let cellHeight = 7;
    let columns = 0;
    let rows = 0;
    let depths = new Float32Array(0);
    let samples = new Int32Array(0);

    function draw(time: number) {
      if (!width || !height) return;
      const compact = width < 530;
      const yaw = -0.32 + Math.sin(time / 5600) * 0.07;
      const cosine = Math.cos(yaw);
      const sine = Math.sin(yaw);
      const scale = Math.min(width * (compact ? 0.163 : 0.094), height * 0.151, 121);
      const centerX = width * (compact ? 0.65 : 0.745);
      const centerY = height * (compact ? 0.39 : 0.46);
      depths.fill(-Infinity);
      for (let i = 0; i < TORII.length; i++) {
        const { x, y, z } = TORII[i];
        const across = x * cosine - z * sine;
        const depth = x * sine + z * cosine;
        const perspective = 1 / (1 - depth * 0.105);
        const col = Math.round((centerX + across * scale * perspective) / cellWidth);
        const row = Math.round((centerY - (y - depth * 0.12) * scale * perspective) / cellHeight);
        if (col < 0 || col >= columns || row < 0 || row >= rows) continue;
        const index = row * columns + col;
        if (depth <= depths[index]) continue;
        depths[index] = depth;
        samples[index] = i;
      }

      ctx!.clearRect(0, 0, width, height);
      let previous = '';
      for (let i = 0; i < depths.length; i++) {
        if (depths[i] === -Infinity) continue;
        const { light, trim, y } = TORII[samples[i]];
        const grain = ((Math.imul(i + 17, 0x45d9f3b) >>> 16) & 31) / 31;
        const weathering = light * (0.70 + grain * 0.30) * (0.82 + 0.18 * Math.max(0, y));
        const shade = Math.min(5, Math.floor(weathering * 6));
        const color = PALETTE[Number(trim)][shade];
        if (color !== previous) ctx!.fillStyle = previous = color;
        const glyph = GLYPHS[Math.min(GLYPHS.length - 1, Math.floor(weathering * GLYPHS.length))];
        ctx!.fillText(glyph, i % columns * cellWidth, Math.floor(i / columns) * cellHeight);
      }
    }

    function resize() {
      const bounds = canvas!.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const ratio = Math.min(devicePixelRatio || 1, 2);
      cellWidth = width < 530 ? 4 : 5;
      cellHeight = width < 530 ? 6 : 7;
      columns = Math.ceil(width / cellWidth);
      rows = Math.ceil(height / cellHeight);
      depths = new Float32Array(columns * rows);
      samples = new Int32Array(columns * rows);
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx!.font = `${cellHeight + 2}px ui-monospace, monospace`;
      ctx!.textBaseline = 'middle';
      draw(motion.matches ? 0 : last);
    }

    function animate(time: number) {
      if (time - last >= 50) {
        last = time;
        draw(time);
      }
      frame = requestAnimationFrame(animate);
    }

    function update() {
      cancelAnimationFrame(frame);
      if (motion.matches) draw(0);
      else if (visible && !document.hidden) frame = requestAnimationFrame(animate);
    }

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    intersection.observe(canvas);
    motion.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      intersection.disconnect();
      motion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  return <canvas ref={ref} className="hero-torii" aria-hidden="true" />;
}
