(function () {
  'use strict';

  var doc = document;
  var root = doc.documentElement;
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* =====================================================
     一、全屏 3D 粒子流动背景
     说明：用 Canvas 2D 做真正的三维投影——四条粒子流带在
     三维空间里沿波动曲面流动，带透视、景深、相机视差与发光叠加。
     ===================================================== */
  (function initParticleField() {
    var canvas = doc.getElementById('particleField');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    var TAU = Math.PI * 2;
    var W = 0, H = 0, DPR = 1, S = 1;
    var CAM = 3.45;                 // 相机到原点的距离
    var rotX = 0, rotY = 0;
    var time = 0;
    var CX = 0, CY = 0;
    var mX = 0, mY = 0, tmX = 0, tmY = 0;
    var running = true;
    var rafId = null;
    var lastTs = 0;

    var SPRITE_RGB = {
      cyan: [103, 232, 249],
      blue: [59, 130, 246],
      violet: [139, 92, 246],
      teal: [45, 212, 191],
      gold: [255, 190, 94],
      white: [220, 242, 255]
    };

    var sprites = {};

    function rand(a, b) {
      return a + Math.random() * (b - a);
    }

    function frac(x) {
      return x - Math.floor(x);
    }

    function clamp(v, a, b) {
      return v < a ? a : (v > b ? b : v);
    }

    function buildSprites() {
      Object.keys(SPRITE_RGB).forEach(function (key) {
        var rgb = SPRITE_RGB[key];
        var c = doc.createElement('canvas');
        c.width = 64;
        c.height = 64;
        var g = c.getContext('2d');
        var grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grd.addColorStop(0, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.95)');
        grd.addColorStop(0.22, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.5)');
        grd.addColorStop(0.55, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0.12)');
        grd.addColorStop(1, 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 64, 64);
        sprites[key] = c;
      });
    }

    /* 四条三维粒子流带的参数 */
    var RIBBON_DEFS = [
      {
        count: 520, yBase: -0.03, amp: 0.34, freq: 1.5, waveSpeed: 0.6, phase: 0.3,
        zBase: -0.05, zAmp: 0.42, width: 0.19, speed: 0.05, alpha: 0.95, size: 1.65,
        tail: 0.05, spread: 1.72, keys: ['blue', 'cyan', 'cyan', 'teal'], spark: 0.07, trails: 0.55
      },
      {
        count: 400, yBase: 0.42, amp: 0.27, freq: 1.15, waveSpeed: 0.44, phase: 2.1,
        zBase: -0.55, zAmp: 0.36, width: 0.4, speed: 0.033, alpha: 0.58, size: 1.3,
        tail: 0.025, spread: 1.86, keys: ['violet', 'violet', 'blue'], spark: 0.02, trails: 0
      },
      {
        count: 390, yBase: -0.5, amp: 0.26, freq: 1.85, waveSpeed: 0.54, phase: 4.1,
        zBase: -0.28, zAmp: 0.34, width: 0.31, speed: 0.044, alpha: 0.64, size: 1.3,
        tail: 0.035, spread: 1.76, keys: ['blue', 'blue', 'cyan', 'teal'], spark: 0.03, trails: 0.35
      },
      {
        count: 340, yBase: 0.12, amp: 0.54, freq: 0.9, waveSpeed: 0.3, phase: 1.1,
        zBase: 0.72, zAmp: 0.42, width: 0.6, speed: 0.024, alpha: 0.32, size: 1.05,
        tail: 0.02, spread: 2.0, keys: ['teal', 'blue', 'cyan'], spark: 0, trails: 0
      }
    ];

    var ribbons = [];
    var dust = [];

    function createParticles() {
      var q = clamp(Math.min(W, H * 1.4) / 1280, 0.52, 1);
      ribbons = [];
      dust = [];

      RIBBON_DEFS.forEach(function (def) {
        var list = [];
        var n = Math.max(70, Math.round(def.count * q));
        var thin = def.width < 0.25;
        for (var i = 0; i < n; i++) {
          var u0 = (i + Math.random()) / n;
          // 细流带用三角分布，让粒子向中心聚拢；宽流带均匀铺开
          var lane = thin ? (Math.random() + Math.random() - 1) : (Math.random() * 2 - 1);
          var key = def.keys[Math.floor(Math.random() * def.keys.length)];
          var spark = Math.random() < def.spark;
          if (spark) key = 'gold';
          list.push({
            u0: u0,
            q: lane,
            spMul: rand(0.88, 1.12),
            sizeMul: rand(0.62, 1.42),
            tw: rand(0, TAU),
            ph: rand(0, TAU),
            trail: spark || Math.random() < def.trails,
            key: key,
            rgb: SPRITE_RGB[key]
          });
        }
        ribbons.push({ def: def, particles: list });
      });

      var dustCount = Math.round(175 * q);
      var dustKeys = ['white', 'cyan', 'blue', 'cyan', 'white', 'gold', 'teal'];
      for (var d = 0; d < dustCount; d++) {
        var dKey = dustKeys[Math.floor(Math.random() * dustKeys.length)];
        dust.push({
          x: rand(-2.5, 2.5),
          y: rand(-1.4, 1.4),
          z: rand(-1.0, 1.4),
          size: rand(0.45, 1.5),
          a: rand(0.18, 0.55),
          tw: rand(0, TAU),
          ph: rand(0, TAU),
          key: dKey,
          rgb: SPRITE_RGB[dKey]
        });
      }
    }

    function resize() {
      W = window.innerWidth;
      H = window.innerHeight;
      DPR = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      S = Math.max(W * 0.95, H * 0.58, 520);
    }

    function project(x, y, z) {
      var cy = Math.cos(rotY), sy = Math.sin(rotY);
      var x1 = x * cy - z * sy;
      var z1 = x * sy + z * cy;
      var cx = Math.cos(rotX), sx = Math.sin(rotX);
      var y1 = y * cx - z1 * sx;
      var z2 = y * sx + z1 * cx;
      var camZ = z2 + CAM;
      if (camZ < 0.65) return null;
      var k = 1 / camZ;
      return { x: CX + x1 * k * S, y: CY + y1 * k * S, k: k, camZ: camZ };
    }

    /* 三维流带上的某一点（u 为沿流带方向，q 为带宽方向） */
    function ribbonPoint(def, p, u, t) {
      var w1 = Math.sin(u * Math.PI * def.freq + t * def.waveSpeed + def.phase);
      var w2 = Math.sin(u * Math.PI * def.freq * 0.55 - t * def.waveSpeed * 0.72 + def.phase * 1.6);
      var x = u * def.spread + Math.sin(p.q * 2.4 + t * 0.55 + p.ph) * 0.03;
      var y = def.yBase + w1 * def.amp + w2 * def.amp * 0.36 + Math.sin(u * 3.1 + t * 0.5 + def.phase) * 0.07;
      var z = def.zBase + Math.cos(u * 2.2 + t * 0.36 + def.phase) * def.zAmp + Math.sin(u * 1.3 - t * 0.12) * 0.1;
      var twist = Math.sin(u * 2.6 + t * 0.38 + def.phase);
      var band = def.width * p.q;
      y += band * (0.72 + 0.28 * twist) + Math.sin(u * 8 + p.q * 4 + t * 0.6 + p.ph) * 0.02;
      z += band * 0.5 * Math.cos(u * 2.2 + t * 0.3 + def.phase) + Math.cos(p.q * 3 + t * 0.2 + u * 5) * 0.016;
      return { x: x, y: y, z: z };
    }

    function draw() {
      CX = W * 0.5 + mX * 16;
      CY = H * 0.5 + mY * 9;

      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';

      /* ---- 远景星尘 ---- */
      for (var i = 0; i < dust.length; i++) {
        var d = dust[i];
        var dy = d.y + Math.sin(time * 0.11 + d.ph) * 0.16;
        var pr = project(d.x, dy, d.z);
        if (!pr) continue;
        if (pr.x < -24 || pr.x > W + 24 || pr.y < -24 || pr.y > H + 24) continue;
        var prox = clamp(pr.k / 0.29, 0.42, 1.25);
        var tw1 = 0.55 + 0.45 * Math.sin(time * 0.85 + d.tw);
        var da = d.a * tw1 * prox;
        var ds = d.size * clamp(prox, 0.6, 1.4);
        if (d.size > 1.0) {
          var dh = ds * 13;
          ctx.globalAlpha = Math.min(1, da * 0.85);
          ctx.drawImage(sprites[d.key], pr.x - dh / 2, pr.y - dh / 2, dh, dh);
        } else {
          ctx.globalAlpha = Math.min(1, da * 1.3);
          ctx.fillStyle = 'rgb(' + d.rgb[0] + ',' + d.rgb[1] + ',' + d.rgb[2] + ')';
          ctx.beginPath();
          ctx.arc(pr.x, pr.y, Math.max(0.4, ds * 0.5), 0, TAU);
          ctx.fill();
        }
      }

      /* ---- 三维粒子流带 ---- */
      for (var r = 0; r < ribbons.length; r++) {
        var rb = ribbons[r];
        var def = rb.def;
        var list = rb.particles;

        for (var j = 0; j < list.length; j++) {
          var p = list[j];
          var u = frac(p.u0 + time * def.speed * p.spMul) * 2 - 1;
          var edge = 1 - Math.pow(Math.abs(u), 8);
          if (edge <= 0.004) continue;

          var pt = ribbonPoint(def, p, u, time);
          var pp = project(pt.x, pt.y, pt.z);
          if (!pp) continue;
          if (pp.x < -70 || pp.x > W + 70 || pp.y < -70 || pp.y > H + 70) continue;

          var depth = clamp(pp.k / 0.3, 0.45, 1.45);
          var tw2 = 0.72 + 0.28 * Math.sin(time * (1.05 + p.tw * 0.22) + p.tw);
          var alpha = def.alpha * edge * tw2 * clamp(depth, 0.45, 1.12);
          var size = def.size * p.sizeMul * depth;
          var rgb = p.rgb;

          /* 运动拖尾：体现“流动感” */
          if (p.trail && def.trails > 0) {
            var up = u - def.tail * p.spMul;
            if (up > -1) {
              var ptPrev = ribbonPoint(def, p, up, time);
              var prev = project(ptPrev.x, ptPrev.y, ptPrev.z);
              if (prev) {
                ctx.globalAlpha = Math.min(1, alpha * 0.34);
                ctx.strokeStyle = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
                ctx.lineWidth = Math.max(0.5, size * 0.55);
                ctx.beginPath();
                ctx.moveTo(prev.x, prev.y);
                ctx.lineTo(pp.x, pp.y);
                ctx.stroke();
              }
            }
          }

          /* 柔光晕 */
          var halo = size * 10 + 4;
          ctx.globalAlpha = Math.min(1, alpha * 0.62);
          ctx.drawImage(sprites[p.key], pp.x - halo / 2, pp.y - halo / 2, halo, halo);

          /* 亮核 */
          ctx.globalAlpha = Math.min(1, alpha * 1.08);
          ctx.fillStyle = 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
          ctx.beginPath();
          ctx.arc(pp.x, pp.y, Math.max(0.45, size * 0.62), 0, TAU);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }

    function frame(now) {
      if (!running) {
        rafId = null;
        return;
      }
      if (!lastTs) lastTs = now;
      var dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      time += dt;
      mX += (tmX - mX) * 0.045;
      mY += (tmY - mY) * 0.045;

      rotY = Math.sin(time * 0.06) * 0.085 + mX * 0.11;
      rotX = Math.cos(time * 0.045) * 0.028 + mY * 0.07;

      draw();
      rafId = window.requestAnimationFrame(frame);
    }

    buildSprites();
    resize();
    createParticles();

    if (reduceMotion) {
      time = 2.4;
      rotY = 0.05;
      rotX = 0.02;
      draw();
    } else {
      rafId = window.requestAnimationFrame(frame);
    }

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        resize();
        if (reduceMotion) draw();
      }, 120);
    });

    if (window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
      window.addEventListener('pointermove', function (e) {
        tmX = (e.clientX / window.innerWidth - 0.5) * 2;
        tmY = (e.clientY / window.innerHeight - 0.5) * 2;
      }, { passive: true });
    }

    doc.addEventListener('visibilitychange', function () {
      if (doc.hidden) {
        running = false;
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      } else if (!reduceMotion && !running) {
        running = true;
        lastTs = 0;
        if (!rafId) rafId = window.requestAnimationFrame(frame);
      }
    });
  })();

  /* =====================================================
     二、顶部导航：滚动态 / 移动端菜单 / 当前区块高亮
     ===================================================== */
  var header = doc.getElementById('siteHeader');
  var navToggle = doc.getElementById('navToggle');
  var navMenu = doc.getElementById('navMenu');

  function closeNav() {
    if (!navToggle || !navMenu) return;
    navToggle.classList.remove('open');
    navMenu.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
    navToggle.setAttribute('aria-label', '打开导航菜单');
  }

  if (navToggle && navMenu) {
    navToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = !navMenu.classList.contains('open');
      navToggle.classList.toggle('open', willOpen);
      navMenu.classList.toggle('open', willOpen);
      navToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      navToggle.setAttribute('aria-label', willOpen ? '收起导航菜单' : '打开导航菜单');
    });

    navMenu.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', closeNav);
    });

    doc.addEventListener('click', function (e) {
      if (!navMenu.classList.contains('open')) return;
      if (!header.contains(e.target)) closeNav();
    });

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNav();
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) closeNav();
    });
  }

  /* =====================================================
     三、滚动淡入
     ===================================================== */
  var reveals = doc.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window && !reduceMotion) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('show');
          revealObserver.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -40px 0px'
    });

    reveals.forEach(function (el) {
      revealObserver.observe(el);
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add('show');
    });
  }

  /* =====================================================
     四、数字滚动
     ===================================================== */
  var statNums = doc.querySelectorAll('.stat-num');
  var statsSection = doc.getElementById('stats');
  var counted = false;

  function animateNumber(el, target, duration) {
    if (reduceMotion) {
      el.textContent = target;
      return;
    }
    var startTime = null;

    function step(timestamp) {
      if (!startTime) startTime = timestamp;
      var progress = Math.min((timestamp - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.floor(eased * target);
      if (progress < 1) {
        window.requestAnimationFrame(step);
      } else {
        el.textContent = target;
      }
    }

    window.requestAnimationFrame(step);
  }

  function startCounting() {
    if (counted) return;
    counted = true;
    statNums.forEach(function (el) {
      var target = parseInt(el.getAttribute('data-target'), 10) || 0;
      animateNumber(el, target, 1600);
    });
  }

  if (statsSection && 'IntersectionObserver' in window && !reduceMotion) {
    var statsObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          startCounting();
          statsObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.2 });
    statsObserver.observe(statsSection);
  } else {
    startCounting();
  }

  /* =====================================================
     五、返回顶部 / 导航高亮 / 顶栏滚动态
     ===================================================== */
  var toTop = doc.getElementById('toTop');
  var navLinks = Array.prototype.slice.call(doc.querySelectorAll('.nav-links a'));
  var sections = navLinks
    .map(function (link) { return doc.querySelector(link.getAttribute('href')); })
    .filter(Boolean);

  function onScroll() {
    var scrollY = window.pageYOffset || root.scrollTop;

    if (header) {
      header.classList.toggle('scrolled', scrollY > 20);
    }

    if (toTop) {
      toTop.classList.toggle('show', scrollY > 420);
    }

    var pos = scrollY + 170;
    var currentId = '';
    sections.forEach(function (sec) {
      if (sec.offsetTop <= pos) currentId = sec.id;
    });

    if (window.innerHeight + scrollY >= root.scrollHeight - 4) {
      currentId = sections.length ? sections[sections.length - 1].id : currentId;
    }

    navLinks.forEach(function (link) {
      link.classList.toggle('active', link.getAttribute('href') === '#' + currentId);
    });
  }

  var ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () {
      onScroll();
      ticking = false;
    });
  }, { passive: true });

  window.addEventListener('resize', onScroll);
  onScroll();

  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* =====================================================
     六、首屏人像 3D 倾斜（轻微视差）
     ===================================================== */
  var tiltEl = doc.querySelector('.tilt');
  if (tiltEl && !reduceMotion && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
    var tiltArea = tiltEl.closest('.hero-visual') || tiltEl;

    var resetTilt = function () {
      tiltEl.style.setProperty('--rx', '0deg');
      tiltEl.style.setProperty('--ry', '0deg');
    };

    tiltArea.addEventListener('pointermove', function (e) {
      var rect = tiltArea.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var nx = (e.clientX - rect.left) / rect.width - 0.5;
      var ny = (e.clientY - rect.top) / rect.height - 0.5;
      tiltEl.style.setProperty('--ry', (nx * 14).toFixed(2) + 'deg');
      tiltEl.style.setProperty('--rx', (-ny * 10).toFixed(2) + 'deg');
    });

    tiltArea.addEventListener('pointerleave', resetTilt);
  }

  /* =====================================================
     七、复制邮箱
     ===================================================== */
  var copyBtn = doc.getElementById('copyEmail');
  if (copyBtn) {
    var copyLabel = copyBtn.querySelector('span');
    var copyResetTimer = null;

    var showCopyState = function (text, ok) {
      if (!copyLabel) return;
      copyLabel.textContent = text;
      copyBtn.classList.toggle('copied', !!ok);
      if (copyResetTimer) clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(function () {
        copyLabel.textContent = '复制邮箱';
        copyBtn.classList.remove('copied');
      }, 2200);
    };

    copyBtn.addEventListener('click', function () {
      var email = copyBtn.getAttribute('data-email') || '';
      if (!email) return;

      var fallbackCopy = function () {
        try {
          var ta = doc.createElement('textarea');
          ta.value = email;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.left = '-9999px';
          doc.body.appendChild(ta);
          ta.select();
          var ok = doc.execCommand('copy');
          doc.body.removeChild(ta);
          showCopyState(ok ? '已复制 ✓' : '请手动复制', ok);
        } catch (err) {
          showCopyState('请手动复制', false);
        }
      };

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(email).then(function () {
          showCopyState('已复制 ✓', true);
        }).catch(fallbackCopy);
      } else {
        fallbackCopy();
      }
    });
  }
})();