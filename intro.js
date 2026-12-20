// Splash animation: a pen draws the edge trace of the portrait, which then settles into the real photo.
// Runs on every full page load (including refreshes). Edge data: intro-edges.js (see tools/make_intro_edges.py).
(function () {
  var root = document.documentElement;
  var E = window.INTRO_EDGES;
  if (!E || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;

  var link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = 'intro.css';
  document.head.appendChild(link);
  root.classList.add('intro-active');

  var NS = 'http://www.w3.org/2000/svg';
  var el = document.createElement('div');
  el.id = 'intro';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="intro-bg"></div><div class="intro-sketch"><svg viewBox="0 0 ' + E.w + ' ' + E.h +
    '">' + E.strokes.map(function (d) { return '<path class="intro-trace" d="' + d + '"></path>'; }).join('') + '</svg></div>';
  // White before intro.css arrives. Only the .intro-bg layer is white, so fading it reveals the page.
  el.style.cssText = 'position:fixed;inset:0;z-index:10000;';
  el.firstChild.style.cssText = 'position:absolute;top:0;right:0;bottom:0;left:0;background:#fff;';
  document.body.insertBefore(el, document.body.firstChild);

  var sketch = el.querySelector('.intro-sketch');
  var traces = el.querySelectorAll('.intro-trace');
  var bg = el.querySelector('.intro-bg');

  // Big, centred starting size (same aspect ratio as the photo).
  var aspect = E.w / E.h;
  var bw = Math.min(innerWidth * 0.8, innerHeight * 0.82 * aspect, 640);
  var bh = bw / aspect;
  sketch.style.width = bw + 'px'; sketch.style.height = bh + 'px';
  var bx = (innerWidth - bw) / 2, by = (innerHeight - bh) / 2;
  sketch.style.transform = 'translate(' + bx + 'px,' + by + 'px)';

  var done = false;
  function finish() {
    if (done) return; done = true;
    el.remove(); root.classList.remove('intro-active', 'intro-settling');
  }
  el.addEventListener('click', finish); // click to skip

  var WRITE = 2000, HOLD = 250, MOVE = 1300;
  var ease = 'cubic-bezier(.45,.05,.35,1)';

  function targetRect() {
    var img = document.querySelector('.intro-figure img');
    if (!img) return null;
    var r = img.getBoundingClientRect();
    return r.width ? r : null;
  }

  var started = false, lastDraw = null;
  function start() {
    if (started) return; started = true;
    // Each stroke is its own path, drawn one after another (strokes are already in pen order).
    var lens = [], total = 0;
    traces.forEach(function (p) { var l = p.getTotalLength() + 1; lens.push(l); total += l; });
    var acc = 0;
    traces.forEach(function (p, i) {
      var l = lens[i];
      p.style.strokeDasharray = l + ' ' + l;
      p.style.strokeDashoffset = l;
      var a = p.animate([{ strokeDashoffset: l }, { strokeDashoffset: 0 }],
        { duration: Math.max(8, WRITE * l / total), delay: 300 + WRITE * acc / total, easing: 'linear', fill: 'forwards' });
      acc += l; lastDraw = a;
    });
    lastDraw.onfinish = function () { setTimeout(settle, HOLD); };
  }

  function settle() {
    if (done) return;
    root.classList.add('intro-settling');
    var r = targetRect(), opts;
    if (r) {
      var sx = r.width / bw, sy = r.height / bh;
      sketch.animate([
        { transform: 'translate(' + bx + 'px,' + by + 'px) scale(1)', opacity: 1 },
        { transform: 'translate(' + r.left + 'px,' + r.top + 'px) scale(' + sx + ',' + sy + ')', opacity: 0.0 }
      ], { duration: MOVE, easing: ease, fill: 'forwards' });
    } else { // pages without the portrait: gentle fade
      sketch.animate([{ opacity: 1, transform: sketch.style.transform + ' scale(1)' },
                      { opacity: 0, transform: sketch.style.transform + ' scale(1.06)' }],
        { duration: MOVE, easing: ease, fill: 'forwards' });
    }
    // sketch fades slightly later than it travels so the colour photo takes over smoothly
    sketch.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }],
      { duration: MOVE, easing: 'linear', fill: 'forwards', composite: 'replace' });
    var fade = bg.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MOVE, easing: 'ease-in-out', fill: 'forwards' });
    fade.onfinish = finish;
  }

  function whenReady() {
    var img = document.querySelector('.intro-figure img');
    if (img && !img.complete) {
      var go = function () { start(); };
      img.addEventListener('load', go, { once: true });
      img.addEventListener('error', go, { once: true });
      setTimeout(go, 2500);
    } else start();
  }
  // The portrait <img> sits after this script in the DOM, so wait for it to exist.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', whenReady);
  else whenReady();
})();
