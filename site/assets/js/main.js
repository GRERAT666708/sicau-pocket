/* 青禾小站官网 · 交互脚本（无第三方依赖） */
(function () {
  // 页脚年份
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();

  // 平台判断：仅 Android 显示安卓下载提示；iPhone / iPad 主按钮切到 TestFlight 内测引导
  var ua = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/i.test(ua);

  var iosHint = document.getElementById('ios-hint');
  var androidHint = document.getElementById('android-hint');
  if (isIOS && iosHint) iosHint.hidden = false;
  if (isAndroid && androidHint) androidHint.hidden = false;
  if (isIOS) {
    var h = document.getElementById('hero-dl');
    if (h) {
      var onDownloadPage = /\/download\.html$/.test(location.pathname);
      h.setAttribute('href', onDownloadPage ? '#ios-dl' : '/download.html#ios-dl');
      h.removeAttribute('download');
      h.removeAttribute('data-dl');
      h.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>' +
        '安装 iOS / iPad 版';
    }
  }
  var wxTip = document.getElementById('wx-tip');
  if (wxTip && /MicroMessenger|QQ\//i.test(ua)) wxTip.hidden = false;

  // 仅在存在下载按钮 / 版本占位 / 校验区时拉取 version.json，避免文档页产生无用 no-store 请求
  var dlLinks = document.querySelectorAll('[data-dl], a[href$="/apk/sicau-pocket-latest.apk"]');
  var verNodes = document.querySelectorAll('[data-app-version], [data-app-size]');
  var hasVerify = Boolean(document.getElementById('verify-sha256') || document.getElementById('verify-version'));
  if (dlLinks.length || verNodes.length || hasVerify) {
    fetch('/app/version.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.version) return;
        var url = '/apk/sicau-pocket-' + v.version + '.apk';
        if (dlLinks.length) {
          // 服务器可能只传了 latest（SKIP_APK=1 或还没跑新脚本），先探一下带版本号的文件在不在
          fetch(url, { method: 'HEAD', cache: 'no-store' })
            .then(function (r) {
              if (!r.ok) return;
              dlLinks.forEach(function (el) {
                el.setAttribute('href', url);
                el.setAttribute('download', 'sicau-pocket-' + v.version + '.apk');
              });
            })
            .catch(function () { /* 探测失败就保持 latest */ });
        }
        document.querySelectorAll('[data-app-version]').forEach(function (el) {
          el.textContent = 'v' + v.version;
        });
        var size = document.querySelectorAll('[data-app-size]');
        if (v.size) {
          size.forEach(function (el) {
            el.textContent = '约 ' + Math.round(v.size / 1048576) + ' MB';
          });
        }
        // 自动填充安装包 SHA-256 / MD5 校验值（download.html）
        var setChecksum = function (id, val) {
          var el = document.getElementById(id);
          if (el && val) el.textContent = val;
        };
        setChecksum('verify-version', 'v' + v.version + (v.versionCode ? ' (' + v.versionCode + ')' : ''));
        setChecksum('verify-size', v.size ? v.size.toLocaleString('en-US') + ' 字节（约 ' + Math.round(v.size / 1048576) + ' MB）' : '');
        setChecksum('verify-sha256', v.sha256);
        setChecksum('verify-md5', v.md5);
        setChecksum('verify-date', v.releasedAt);
      })
      .catch(function () { /* 拿不到版本号就用 latest 兜底 */ });
  }

  // 通用一键复制按钮（校验值等，含降级兜底与防连击锁死）
  var copyText = function (val) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(val);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = val;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('copy failed'));
      } catch (e) {
        reject(e);
      }
    });
  };
  document.querySelectorAll('[data-copy-target]').forEach(function (btn) {
    if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
    var timer = null;
    btn.addEventListener('click', function () {
      var target = document.getElementById(btn.getAttribute('data-copy-target'));
      var val = target ? target.textContent.trim() : '';
      if (!val || val === '加载中…') return;
      copyText(val).then(function () {
        btn.textContent = '已复制';
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = btn.dataset.origLabel || '复制'; timer = null; }, 1600);
      }).catch(function () {
        btn.textContent = '请手动复制';
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = btn.dataset.origLabel || '复制'; timer = null; }, 2000);
      });
    });
  });

  // 下载计数只在本地提示，不做任何埋点
  document.querySelectorAll('[data-dl]').forEach(function (el) {
    el.addEventListener('click', function () {
      if (isIOS) return;
      var tip = document.getElementById('dl-tip');
      if (tip) {
        tip.hidden = false;
        setTimeout(function () { tip.hidden = true; }, 4200);
      }
    });
  });

  // 目录高亮（文档页）
  var toc = document.querySelectorAll('.toc a');
  if (toc.length && 'IntersectionObserver' in window) {
    var heads = document.querySelectorAll('.doc h2[id]');
    var tocIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        toc.forEach(function (a) {
          a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id);
        });
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    heads.forEach(function (h) { tocIo.observe(h); });
  }

  // ---------- 动效：A 入场 / B 导航收窄（E 在 CSS 里） ----------
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // B：滚过 40px 后给导航加 is-scrolled（收窄 + 加深阴影）
  var nav = document.querySelector('.nav');
  if (nav) {
    var lastState = false;
    var onScroll = function () {
      var next = window.scrollY > 40;
      if (next !== lastState) {
        lastState = next;
        nav.classList.toggle('is-scrolled', next);
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // A：视口外的区块先藏起来，滚进来再淡入；同组元素按 60ms 递增
  if (!reduceMotion && 'IntersectionObserver' in window) {
    var groups = [
      '.section-head',
      '.card',
      '.shots',
      '.privacy-box > *',
      '.dl-card',
      '.steps li',
      '.doc h2',
      '.note',
      '.faq'
    ];
    var targets = [];
    groups.forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (el) {
        targets.push(el);
      });
    });

    var vh = window.innerHeight || document.documentElement.clientHeight;
    var watch = [];
    targets.forEach(function (el) {
      // 首屏内的元素不动，避免打开页面时闪一下
      if (el.getBoundingClientRect().top < vh * 0.86) return;
      var parent = el.parentElement;
      var idx = parent ? Array.prototype.indexOf.call(parent.children, el) : 0;
      el.style.setProperty('--rv-d', Math.min(idx, 5) * 60 + 'ms');
      el.classList.add('rv');
      watch.push(el);
    });

    if (watch.length) {
      var revealIo = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('rv-in');
          revealIo.unobserve(entry.target);
        });
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.1 });
      watch.forEach(function (el) { revealIo.observe(el); });
    }
  }

  // ---------- 截图放大预览（Lightbox，零依赖） ----------
  var lbTriggers = Array.prototype.slice.call(document.querySelectorAll('[data-lightbox]'));
  if (lbTriggers.length) {
    var lb = document.createElement('div');
    lb.className = 'lightbox';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', '截图放大预览');
    lb.hidden = true;
    lb.innerHTML =
      '<button type="button" class="lightbox-btn lightbox-close" aria-label="关闭预览">&times;</button>' +
      '<button type="button" class="lightbox-btn lightbox-prev" aria-label="上一张">&#8249;</button>' +
      '<div class="lightbox-stage">' +
        '<img class="lightbox-img" alt="">' +
        '<div class="lightbox-caption"></div>' +
      '</div>' +
      '<button type="button" class="lightbox-btn lightbox-next" aria-label="下一张">&#8250;</button>';
    document.body.appendChild(lb);

    var lbImg = lb.querySelector('.lightbox-img');
    var lbCap = lb.querySelector('.lightbox-caption');
    var lbClose = lb.querySelector('.lightbox-close');
    var lbPrev = lb.querySelector('.lightbox-prev');
    var lbNext = lb.querySelector('.lightbox-next');

    var activeList = [];
    var activeIdx = 0;
    var lastFocused = null;

    var getBestSrc = function (el) {
      if (el.currentSrc) return el.currentSrc;
      var pic = el.closest('picture');
      if (pic) {
        var srcEl = pic.querySelector('source[type="image/webp"]');
        if (srcEl && srcEl.srcset) return srcEl.srcset.split(',')[0].trim().split(' ')[0];
      }
      return el.getAttribute('src') || '';
    };

    var preloadAt = function (idx) {
      if (activeList.length <= 1) return;
      var el = activeList[(idx + activeList.length) % activeList.length];
      if (!el) return;
      var src = getBestSrc(el);
      if (src) {
        var pre = new Image();
        pre.src = src;
      }
    };

    var renderLb = function () {
      var el = activeList[activeIdx];
      if (!el) return;
      lbImg.src = getBestSrc(el);
      var fig = el.closest('figure');
      var capEl = fig ? fig.querySelector('figcaption') : null;
      var label = el.getAttribute('data-caption') || (capEl ? capEl.textContent : '') || el.alt || '';
      lbCap.textContent = activeList.length > 1 ? label + '  (' + (activeIdx + 1) + ' / ' + activeList.length + ')' : label;
      lbImg.alt = el.alt || label;
      var single = activeList.length <= 1;
      lbPrev.hidden = single;
      lbNext.hidden = single;
      preloadAt(activeIdx + 1);
      preloadAt(activeIdx - 1);
    };

    var closeTimer = null;

    var openLb = function (trigger) {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      var group = trigger.getAttribute('data-gallery') || '';
      activeList = group
        ? lbTriggers.filter(function (item) { return item.getAttribute('data-gallery') === group; })
        : [trigger];
      activeIdx = Math.max(0, activeList.indexOf(trigger));
      lastFocused = document.activeElement;
      renderLb();
      lb.hidden = false;
      document.body.classList.add('lb-lock');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () { lb.classList.add('is-open'); });
      });
      lbClose.focus();
    };

    var closeLb = function () {
      var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      lb.classList.remove('is-open');
      document.body.classList.remove('lb-lock');
      if (closeTimer) clearTimeout(closeTimer);
      var hide = function () {
        if (!lb.classList.contains('is-open')) {
          lb.hidden = true;
          lbImg.removeAttribute('src');
        }
        closeTimer = null;
      };
      if (reducedMotion) hide();
      else closeTimer = setTimeout(hide, 200);
      if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    var stepLb = function (delta) {
      if (activeList.length <= 1) return;
      activeIdx = (activeIdx + delta + activeList.length) % activeList.length;
      renderLb();
    };

    lbTriggers.forEach(function (el) {
      el.setAttribute('tabindex', '0');
      el.addEventListener('click', function () { openLb(el); });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openLb(el);
        }
      });
    });

    lbClose.addEventListener('click', closeLb);
    lbPrev.addEventListener('click', function (e) { e.stopPropagation(); stepLb(-1); });
    lbNext.addEventListener('click', function (e) { e.stopPropagation(); stepLb(1); });
    lb.addEventListener('click', function (e) {
      if (e.target === lb || e.target.classList.contains('lightbox-stage')) closeLb();
    });
    document.addEventListener('keydown', function (e) {
      if (lb.hidden) return;
      if (e.key === 'Escape') closeLb();
      else if (e.key === 'ArrowLeft') stepLb(-1);
      else if (e.key === 'ArrowRight') stepLb(1);
    });
    // 移动端左右滑动切图
    var touchStartX = 0;
    var touchStartY = 0;
    lb.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });
    lb.addEventListener('touchend', function (e) {
      if (activeList.length <= 1 || !e.changedTouches.length) return;
      var dx = e.changedTouches[0].clientX - touchStartX;
      var dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepLb(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
  }
})();

