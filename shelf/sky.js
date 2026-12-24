// The backdrop: a fixed field of stars with a few constellations, drawn once per size and theme.
export function startSky(canvas) {
  let width = 0;
  const draw = () => {
    const w = innerWidth, h = Math.max(innerHeight, screen.height), ratio = Math.min(devicePixelRatio || 1, 2);
    width = w;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    canvas.style.height = `${h}px`;
    const g = canvas.getContext('2d');
    g.scale(ratio, ratio);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const ink = getComputedStyle(canvas).color;
    g.fillStyle = g.strokeStyle = ink;
    for (let i = 0; i < w * h / 4200; i++) {
      g.globalAlpha = .15 + random() * .55;
      g.beginPath();
      g.arc(random() * w, random() * h, random() < .97 ? .4 + random() * .7 : 1.6, 0, 7);
      g.fill();
    }
    for (let c = 0; c < Math.max(2, w / 360); c++) {
      let x = random() * w, y = random() * h;
      const points = Array.from({ length: 5 }, () => [x += (random() - .5) * 150, y += (random() - .5) * 110]);
      g.globalAlpha = .14;
      g.beginPath();
      points.forEach(([px, py]) => g.lineTo(px, py));
      g.stroke();
      g.globalAlpha = .6;
      for (const [px, py] of points) { g.beginPath(); g.arc(px, py, 1.8, 0, 7); g.fill(); }
    }
  };
  // Phone toolbars change the height while scrolling, so only a new width redraws.
  addEventListener('resize', () => { if (innerWidth !== width) draw(); });
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', draw);
  draw();
  return draw;
}
