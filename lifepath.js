// "My path": a life timeline with floating milestone tiles and a tiny pixel-art me standing on the present tile.
// Ages only position things (10 -> 40 years); no ages are shown. Sprites come from sprites.js (tools/make_sprites.py).
(function () {
  var AGE0 = 10, AGE1 = 40, PX = 72, PAD = 60;          // px per year, side padding
  var PATH_Y = 160, WAVE = 11, SCALE = 3;                  // pixel size of the sprite
  var NOW = 22.8;
  var MILESTONES = [
    { age: 12.0, label: 'Started coding' },
    { age: 14.0, label: 'Published my first videogame' },
    { age: 18.1, label: 'Started my Bachelor\u2019s' },
    { age: 18.9, label: 'First hackathon' },
    { age: 20.1, label: 'Joined the CVC' },
    { age: 20.8, label: 'First paper accepted' },
    { age: 21.5, label: 'Presented my thesis' },
    { age: 22.1, label: 'Started my Master\u2019s' }
  ];
  var GHOSTS = [26, 30.5, 36];
  var LINES = ["What's gonna be next?", "Can't wait to take the next step!", "We've come a long way!", "Next step's gonna be crazy!"];
  var REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS = 'http://www.w3.org/2000/svg';

  function X(age) { return PAD + (age - AGE0) * PX; }
  function Y(x) { return PATH_Y + WAVE * Math.sin(x / 95); }

  function drawSprite(canvas, rows, pal) {
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (var y = 0; y < rows.length; y++) for (var x = 0; x < rows[y].length; x++) {
      var c = rows[y][x]; if (c === '.') continue;
      ctx.fillStyle = pal[c]; ctx.fillRect(x, y, 1, 1);
    }
  }

  window.renderLifePath = function (host) {
    if (!host || host.dataset.built) return; host.dataset.built = '1';
    var SP = window.SPRITES; if (!SP) return;
    var W = X(AGE1) + PAD, H = 322;
    host.innerHTML = '';
    var scroll = document.createElement('div'); scroll.className = 'lp-scroll';
    var track = document.createElement('div'); track.className = 'lp-track'; track.style.width = W + 'px'; track.style.height = H + 'px';
    scroll.appendChild(track); host.appendChild(scroll);

    // path (solid up to now, dashed + fading afterwards)
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'lp-svg'); svg.setAttribute('width', W); svg.setAttribute('height', H);
    var d = function (x0, x1) { var s = ''; for (var x = x0; x <= x1; x += 6) s += (s ? ' L' : 'M') + x + ' ' + Y(x).toFixed(1); return s; };
    var xn = X(NOW);
    svg.innerHTML =
      '<defs><linearGradient id="lp-fade" gradientUnits="userSpaceOnUse" x1="' + xn + '" x2="' + (W - PAD) + '" y1="0" y2="0">' +
      '<stop offset="0" stop-color="#0a7bdc" stop-opacity=".55"/><stop offset="1" stop-color="#0a7bdc" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + d(PAD - 30, xn) + '" class="lp-past"/>' +
      '<path d="' + d(xn, W - PAD) + '" class="lp-future" stroke="url(#lp-fade)"/>';
    track.appendChild(svg);

    function tile(age, cls, i) {
      var x = X(age), t = document.createElement('div');
      t.className = 'lp-tile ' + cls; t.style.left = x + 'px'; t.style.top = Y(x) + 'px';
      t.style.setProperty('--d', (i * 0.37) % 2.4 + 's');
      var o = document.createElement('div'); o.className = 'lp-tile-dot'; t.appendChild(o);
      track.appendChild(t); return t;
    }
    MILESTONES.forEach(function (m, i) {
      var x = X(m.age), row = i % 3, t = tile(m.age, 'lp-past-tile', i);
      var depth = 32 + row * 34;
      var stem = document.createElement('div'); stem.className = 'lp-stem';
      stem.style.left = x + 'px'; stem.style.top = (Y(x) + 14) + 'px'; stem.style.height = (depth - 12) + 'px';
      var lab = document.createElement('div'); lab.className = 'lp-label';
      lab.style.left = x + 'px'; lab.style.top = (Y(x) + depth) + 'px'; lab.textContent = m.label;
      track.appendChild(stem); track.appendChild(lab);
    });
    GHOSTS.forEach(function (a, i) { tile(a, 'lp-ghost', i + 3); });
    var now = tile(NOW, 'lp-now', 1);

    // the character, standing on the present tile
    var cw = SP.w * SCALE, ch = SP.h * SCALE;
    var me = document.createElement('button'); me.type = 'button'; me.className = 'lp-me'; me.setAttribute('aria-label', 'Say hi to the pixel me');
    me.style.left = X(NOW) + 'px'; me.style.top = (Y(X(NOW)) - ch - 3) + 'px'; me.style.width = cw + 'px'; me.style.height = ch + 'px';
    var cv = document.createElement('canvas'); cv.width = SP.w; cv.height = SP.h; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    me.appendChild(cv);
    var bubble = document.createElement('div'); bubble.className = 'lp-bubble'; bubble.setAttribute('aria-live', 'polite');
    me.appendChild(bubble);
    track.appendChild(me);

    var state = 'idle', frame = 0, timers = [], last = -1;
    function show(name, f) { drawSprite(cv, SP.frames[name][f], SP.palette); }
    show('side', 0);
    var idleTimer = REDUCED ? null : setInterval(function () { if (state === 'idle') { frame ^= 1; show('side', frame); } }, 520);
    var waveTimer = null, typeTimer = null, hideTimer = null;
    function toIdle() {
      state = 'idle'; clearInterval(waveTimer); clearInterval(typeTimer); clearTimeout(hideTimer);
      bubble.classList.remove('show'); frame = 0; show('side', 0);
    }
    function say() {
      var i; do { i = Math.floor(Math.random() * LINES.length); } while (i === last && LINES.length > 1); last = i;
      var text = LINES[i];
      clearInterval(waveTimer); clearInterval(typeTimer); clearTimeout(hideTimer);
      state = 'hello'; var wf = 0; show('wave', 0);
      if (!REDUCED) waveTimer = setInterval(function () { wf ^= 1; show('wave', wf); }, 260);
      bubble.textContent = ''; bubble.classList.add('show');
      var n = 0;
      if (REDUCED) { bubble.textContent = text; }
      else typeTimer = setInterval(function () {
        bubble.textContent = text.slice(0, ++n);
        if (n >= text.length) clearInterval(typeTimer);
      }, 32);
      hideTimer = setTimeout(toIdle, 3200 + text.length * 40);
    }
    me.addEventListener('click', say);

    // start centred on "now"; drag to scroll with the mouse
    function centre() { scroll.scrollLeft = Math.max(0, X(NOW) - scroll.clientWidth * 0.62); }
    centre(); requestAnimationFrame(centre);
    var down = false, sx = 0, sl = 0, moved = false;
    scroll.addEventListener('pointerdown', function (e) { if (e.pointerType !== 'mouse' || e.target.closest('.lp-me')) return; down = true; moved = false; sx = e.clientX; sl = scroll.scrollLeft; scroll.classList.add('drag'); });
    window.addEventListener('pointermove', function (e) { if (!down) return; scroll.scrollLeft = sl - (e.clientX - sx); });
    window.addEventListener('pointerup', function () { down = false; scroll.classList.remove('drag'); });
  };
})();
