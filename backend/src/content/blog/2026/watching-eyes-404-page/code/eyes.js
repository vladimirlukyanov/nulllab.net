(() => {
  // All distances are in viewBox units, so they scale with the drawing
  const rows = 17;
  const columns = 4;
  const watched = { row: 10, column: 1 }; // the red pair when nobody is around
  const reach = { x: 13, y: 8.6 };        // how far a pupil moves from the centre
  const full_reach = 60;                  // distance at which an eye looks fully to the side
  const hover_area = { x: 48, y: 13 };    // half the width and height of a pair
  const easing = 90;                      // ms, higher = lazier

  const svg = document.querySelector('.eyes');
  const reduced_motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const position = (row, column) => ({ x: 62 + column * 111, y: 27 + row * 42 });
  const red = position(watched.row, watched.column);

  const add = (parent, name, attributes) => {
    const element = document.createElementNS('http://www.w3.org/2000/svg', name);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));
    return parent.appendChild(element);
  };

  // Where the pupils of a pair go when it looks at a point
  const look_at = (pair, point) => {
    const dx = point.x - pair.x;
    const dy = point.y - pair.y;
    const distance = Math.max(Math.hypot(dx, dy), full_reach);
    return { x: (dx / distance) * reach.x, y: (dy / distance) * reach.y };
  };

  const pairs = Array.from({ length: rows * columns }, (_, i) => {
    const { x, y } = position(Math.floor(i / columns), i % columns);
    const rest = look_at({ x, y }, red);
    const element = add(svg, 'g', { transform: `translate(${x} ${y})` });
    add(element, 'use', { class: 'whites', href: '#eyes-whites' });
    const pupils = add(element, 'use', { class: 'pupils', href: '#eyes-pupils' });

    return { x, y, rest, element, pupils, look: { ...rest } };
  });

  let mouse = null;
  let frame = 0;
  let last_time = 0;

  // Mouse position on the page → position in the drawing
  const get_target = () => {
    if (!mouse) return null;
    const box = svg.getBoundingClientRect();
    const scale = svg.viewBox.baseVal.width / box.width;
    return { x: (mouse.x - box.left) * scale, y: (mouse.y - box.top) * scale };
  };

  const draw = (time) => {
    const target = get_target();
    const elapsed = Math.min(Math.max(time - last_time, 0), 50);
    const step = 1 - Math.exp(-elapsed / easing); // same speed on 60 and 120 Hz screens
    let settled = true;
    last_time = time;

    pairs.forEach((pair) => {
      const { x, y, rest, element, pupils, look } = pair;
      const active = target
        ? Math.abs(target.x - x) <= hover_area.x && Math.abs(target.y - y) <= hover_area.y
        : x === red.x && y === red.y;

      let goal = rest;
      if (target && !reduced_motion.matches) {
        goal = active ? { x: 0, y: 0 } : look_at(pair, target); // the red pair looks at you
      }

      element.classList.toggle('active', active);

      look.x += (goal.x - look.x) * step;
      look.y += (goal.y - look.y) * step;

      if (reduced_motion.matches || Math.hypot(goal.x - look.x, goal.y - look.y) < .02) {
        Object.assign(look, goal);
      } else {
        settled = false;
      }

      pupils.setAttribute('transform', `translate(${look.x.toFixed(2)} ${look.y.toFixed(2)})`);
    });

    // Everybody has arrived: stop until something moves again
    frame = settled ? 0 : requestAnimationFrame(draw);
  };

  const wake = () => {
    if (frame) return;
    last_time = performance.now();
    frame = requestAnimationFrame(draw);
  };

  const watch = (event) => {
    mouse = { x: event.clientX, y: event.clientY };
    wake();
  };

  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') watch(event);
  }, { passive: true });

  // Touch screens: look at the spot that was tapped
  svg.addEventListener('click', watch);

  // The page moves under a still mouse
  window.addEventListener('scroll', () => { if (mouse) wake(); }, { passive: true });

  // The mouse left the window: back to the first red pair
  document.documentElement.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'touch') return;
    mouse = null;
    wake();
  });

  reduced_motion.addEventListener('change', wake);
  wake();
})();
