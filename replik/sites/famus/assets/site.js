/* Réplik — maquette : animations + configurateur */
(function () {
  var C = window.CONF || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- Configurateur ---------- */
  var sel = {}; // id -> quantité
  var photo = $('#cfg-photo'), photoB = $('#cfg-photo-b'), photoLabel = $('#cfg-photo-label');
  var items = C.items || [];
  function byId(id) { for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i]; }
  var front = true;
  function showPhoto(it) {
    if (!photo || !it) return;
    var a = front ? photoB : photo, b = front ? photo : photoB;
    a.style.backgroundImage = 'url(' + it.img + ')';
    a.classList.add('on'); b.classList.remove('on');
    front = !front;
    if (photoLabel) photoLabel.textContent = it.name;
  }
  function minutes(t) { var m = /(\d+)\s*h\s*(\d+)?/.exec(t || ''); if (m) return (+m[1]) * 60 + (+(m[2] || 0)); m = /(\d+)\s*min/.exec(t || ''); return m ? +m[1] : 0; }
  function fmt(min) { var h = Math.floor(min / 60), m = min % 60; return h ? h + ' h' + (m ? ' ' + (m < 10 ? '0' : '') + m : '') : m + ' min'; }
  function render() {
    var list = $('#cfg-list'), ids = Object.keys(sel).filter(function (k) { return sel[k] > 0; });
    $$('.opt').forEach(function (o) {
      var q = sel[o.dataset.id] || 0;
      o.classList.toggle('pris', q > 0);
      var qe = $('.q', o); if (qe) qe.textContent = q;
    });
    if (!list) return;
    if (!ids.length) { list.innerHTML = '<p class="vide">' + (C.vide || 'Rien pour l’instant.') + '</p>'; }
    else {
      list.innerHTML = ids.map(function (id) {
        var it = byId(id), q = sel[id];
        var u = it.unit && q > 1 && it.unit !== 'kg' ? it.unit + 's' : it.unit;
        return '<div class="ligne"><span>' + it.name + '</span><b>' + (C.mode === 'qty' ? q + ' ' + u : it.meta) + '</b></div>';
      }).join('');
    }
    var tot = $('#cfg-total');
    if (tot) {
      if (C.mode === 'rdv' || C.mode === 'devis') {
        var m = ids.reduce(function (s, id) { return s + minutes(byId(id).meta); }, 0);
        tot.textContent = ids.length ? (C.mode === 'rdv' ? 'Durée estimée : ' : 'Temps estimé : ') + fmt(m) : '';
      } else if (C.mode === 'qty') {
        var n = ids.reduce(function (s, id) { return s + sel[id]; }, 0);
        tot.textContent = n ? n + ' article' + (n > 1 ? 's' : '') + ' réservé' + (n > 1 ? 's' : '') : '';
      } else if (C.mode === 'bouquet') {
        var bu = $('#cfg-budget'); tot.textContent = ids.length ? 'Bouquet de ' + ids.length + ' variété' + (ids.length > 1 ? 's' : '') + ' · ' + (bu ? bu.value : '') + ' €' : '';
      } else if (C.mode === 'plateau') {
        var p = $('#cfg-pers'); tot.textContent = ids.length ? 'Plateau ' + ids.length + ' spécialité' + (ids.length > 1 ? 's' : '') + ' · ' + (p ? p.value : '') + ' personnes' : '';
      }
    }
    var cnt = $('#cfg-count'); if (cnt) { var c = ids.length; cnt.textContent = c; cnt.parentNode.classList.toggle('on', c > 0); }
    var go = $('#cfg-go'); if (go) go.classList.toggle('off', !ids.length);
  }
  $$('.opt').forEach(function (o) {
    o.addEventListener('mouseenter', function () { showPhoto(byId(o.dataset.id)); });
    o.addEventListener('click', function (e) {
      var id = o.dataset.id, it = byId(id);
      var minus = e.target.closest('.moins');
      if (C.mode === 'qty') sel[id] = Math.max(0, (sel[id] || 0) + (minus ? -1 : 1));
      else sel[id] = sel[id] ? 0 : 1;
      showPhoto(it); render();
      if (window.gsap && !minus) gsap.fromTo(o, { scale: .985 }, { scale: 1, duration: .35, ease: 'back.out(3)' });
    });
  });
  var pers = $('#cfg-pers'), persv = $('#cfg-pers-v');
  if (pers) pers.addEventListener('input', function () { persv.textContent = pers.value; render(); });
  var bud = $('#cfg-budget'), budv = $('#cfg-budget-v');
  if (bud) bud.addEventListener('input', function () { budv.textContent = bud.value; render(); });
  if (items.length) showPhoto(items[0]);
  render();

  var modal = $('#modal');
  var go = $('#cfg-go');
  if (go) go.addEventListener('click', function (e) {
    if (go.classList.contains('off')) { e.preventDefault(); return; }
    if (go.getAttribute('href') && go.getAttribute('href').indexOf('http') === 0) return;
    e.preventDefault();
    if (modal) { modal.classList.add('on'); }
  });
  $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { modal.classList.remove('on'); }); });

  /* ---------- Menu mobile ---------- */
  var burger = $('.burger');
  if (burger) burger.addEventListener('click', function () { document.body.classList.toggle('menu'); });
  $$('.menu-mobile a').forEach(function (a) { a.addEventListener('click', function () { document.body.classList.remove('menu'); }); });

  /* ---------- Animations ---------- */
  if (!window.gsap) return;
  if (window.ScrollTrigger) gsap.registerPlugin(ScrollTrigger);
  var mm = gsap.matchMedia();
  mm.add('(prefers-reduced-motion: no-preference)', function () {
    document.documentElement.classList.add('anim');
    // Titre lettre par lettre
    $$('.split').forEach(function (el) {
      if (el.dataset.done) return; el.dataset.done = 1;
      var html = '';
      var sp = function (t) { return t.split(' ').map(function (w) { return w ? '<span class="mot">' + w.split('').map(function (ch) { return '<span class="ch"><span>' + ch + '</span></span>'; }).join('') + '</span>' : ''; }).join(' '); };
      el.childNodes.forEach(function (n) {
        if (n.nodeType === 3) html += sp(n.textContent);
        else if (n.tagName === 'BR') html += n.outerHTML;
        else { var c = n.cloneNode(false); c.innerHTML = sp(n.textContent); html += c.outerHTML; }
      });
      el.innerHTML = html;
    });
    var tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
    tl.from('.split .ch > span', { yPercent: 110, duration: 1.1, stagger: .035 })
      .from('[data-hero]', { y: 28, opacity: 0, duration: .9, stagger: .08 }, '-=.8')
      .from('[data-hero-img]', { clipPath: 'inset(100% 0 0 0)', duration: 1.3, ease: 'expo.out', stagger: .12 }, '-=1.1')
      .from('[data-pop]', { scale: .6, opacity: 0, duration: .7, ease: 'back.out(2)', stagger: .1 }, '-=.6');
    if (!window.ScrollTrigger) return;
    ScrollTrigger.batch('.rv', { start: 'top 88%', once: true, onEnter: function (b) { gsap.fromTo(b, { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: .9, stagger: .08, ease: 'power3.out', overwrite: true }); } });
    $$('[data-par]').forEach(function (el) {
      gsap.fromTo(el, { yPercent: -5 }, { yPercent: 5, ease: 'none', scrollTrigger: { trigger: el.parentNode, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    $$('.etape').forEach(function (el) {
      var n = $('.num', el), img = $('.eimg', el);
      gsap.from(n, { xPercent: -20, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 80%' } });
      if (img) gsap.fromTo(img, { clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)', duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 75%' } });
    });
    $$('[data-count]').forEach(function (el) {
      var to = parseFloat(el.dataset.count), dec = (el.dataset.count.split('.')[1] || '').length, o = { v: 0 };
      gsap.to(o, { v: to, duration: 1.8, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 85%', once: true }, onUpdate: function () { el.textContent = o.v.toFixed(dec).replace('.', ','); } });
    });
    $$('.geant').forEach(function (el) {
      gsap.from(el, { yPercent: 40, opacity: 0, duration: 1.2, ease: 'power4.out', scrollTrigger: { trigger: el, start: 'top 95%' } });
    });
  });
})();
