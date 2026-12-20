// Gentle scroll reveals: cards fade/rise in, news slides in, "At a glance" numbers count up.
// Each element animates once. Disabled for prefers-reduced-motion. Re-run via window.initReveal() after content changes.
(function () {
  var root = document.documentElement;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { window.initReveal = function () {}; return; }

  var SEL = '.glance-tile, .news-item, .project-card, .experience-item, .hack-card, .honor-item';
  var io = null, queue = [], timer = null;

  // Wait for the intro splash (if any) to start settling before revealing anything.
  function introBlocking() { return root.classList.contains('intro-active') && !root.classList.contains('intro-settling'); }
  function whenFree(fn) {
    if (!introBlocking()) return fn();
    var mo = new MutationObserver(function () { if (!introBlocking()) { mo.disconnect(); fn(); } });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  function countUp(el) {
    var m = /^(\D*)(\d+)(.*)$/.exec(el.textContent.trim());
    if (!m) return;
    var pre = m[1], end = +m[2], post = m[3], t0 = null, D = 1100;
    el.textContent = pre + '0' + post;
    function step(t) {
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - p, 3);
      el.textContent = pre + Math.round(end * e) + post;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function flush() {
    timer = null;
    var batch = queue; queue = [];
    batch.forEach(function (el, i) {
      el.style.transitionDelay = Math.min(i, 6) * 70 + 'ms';
      requestAnimationFrame(function () {
        el.classList.add('in');
        var num = el.querySelector('.glance-num');
        if (num) setTimeout(function () { countUp(num); }, Math.min(i, 6) * 70);
      });
      setTimeout(function () { el.classList.remove('rv', 'rv-left', 'in'); el.style.transitionDelay = ''; }, 900 + i * 70);
    });
  }

  window.initReveal = function () {
    whenFree(function () {
      if (!io) io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          io.unobserve(en.target); queue.push(en.target);
        });
        if (queue.length && !timer) timer = setTimeout(flush, 30);
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      document.querySelectorAll(SEL).forEach(function (el) {
        if (el.dataset.rv) return; el.dataset.rv = '1';
        el.classList.add('rv'); if (el.classList.contains('news-item')) el.classList.add('rv-left');
        io.observe(el);
      });
    });
  };
})();
