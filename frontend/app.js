(function(){
  const state = window.ARIKARA || { beats: [], licenses: [], services: [], genres: [] };
  const STORAGE_KEY = 'arikara_cart_v2';
  const LAST_ORDER_KEY = 'arikara_last_order_v1';
  const PLAYER_STATE_KEY = 'arikara_player_state_v1';
  const PLAYER_SESSION_KEY = 'arikara_player_session_v1';
  const PLAYER_HIDDEN_KEY = 'arikara_player_hidden_v1';
  const PLAYER_VOLUME_KEY = 'arikara_player_volume_v1';
  const PLAYER_PREFS_KEY = 'arikara_player_prefs_v1';
  const API_BASE = (() => {
    const hostname = window.location.hostname;
    const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
    return window.ARIKARA_API_BASE || (isLocal ? '' : 'https://arikara-beats-api.onrender.com');
  })();

  const qs = (sel, scope=document) => scope.querySelector(sel);
  const qsa = (sel, scope=document) => Array.from(scope.querySelectorAll(sel));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const CONTACT_EMAIL_USER = 'arikarabeats';
  const CONTACT_EMAIL_DOMAIN = 'gmail.com';
  const contactEmail = () => `${CONTACT_EMAIL_USER}@${CONTACT_EMAIL_DOMAIN}`;
  const contactMailto = (subject = 'Contacto directo - ARIKARA BEATS') => (
    `mailto:${contactEmail()}?subject=${encodeURIComponent(subject)}`
  );
  const apiUrl = (path) => `${API_BASE}${path}`;
  const APP_BASE_PATH = (() => {
    const script = document.currentScript || qsa('script[src$="app.js"]').at(-1);
    const src = script?.getAttribute('src') || './app.js';
    return new URL('.', new URL(src, window.location.href)).pathname;
  })();
  const pagePath = (path = '') => `${APP_BASE_PATH}${String(path).replace(/^\.?\//, '')}`.replace(/\/{2,}/g, '/');
  const assetUrl = (path, fallback = '') => {
    const value = String(path || fallback || '').trim();
    if(!value) return '';
    if(/^(https?:|data:|blob:|mailto:|tel:)/i.test(value)) return value;
    if(value.startsWith('/')) return value;
    return pagePath(value);
  };
  const beatUrl = (beatOrSlug) => pagePath(`beats/${encodeURIComponent(typeof beatOrSlug === 'string' ? beatOrSlug : beatOrSlug?.slug || '')}/`);
  const placeholderUrl = () => assetUrl('./assets/placeholder.svg');
  const allowsFreeDownload = (beat) => Boolean(
    beat && beat.status === 'available' && beat.freeDownload !== false && beat.freeDownloadUrl
  );
  const isCompactViewport = () => window.matchMedia('(max-width: 980px)').matches;
  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const fetchWithTimeout = (resource, options = {}, timeoutMs = 12000) => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    return fetch(resource, { ...options, signal: controller.signal }).finally(() => window.clearTimeout(timer));
  };
  const withRetry = async (task, retries = 0, baseDelay = 1200) => {
    let lastError;
    for(let attempt = 0; attempt <= retries; attempt += 1){
      try{
        return await task();
      }catch(err){
        lastError = err;
        if(attempt === retries) break;
        await wait(baseDelay * (attempt + 1));
      }
    }
    throw lastError;
  };

  const trackEvent = (name, payload = {}) => {
    try{
      const safePayload = Object.fromEntries(
        Object.entries(payload).filter(([, value]) => value !== undefined && value !== null)
      );
      if(Array.isArray(window.dataLayer)){
        window.dataLayer.push({ event: name, ...safePayload });
      }
      window.ARIKARA_EVENTS = window.ARIKARA_EVENTS || [];
      window.ARIKARA_EVENTS.push({ name, payload: safePayload, ts: Date.now() });
    }catch{}
  };

  let toastTimer = null;
  const showToast = (message) => {
    let toast = qs('#siteToast');
    if(!toast){
      toast = document.createElement('div');
      toast.id = 'siteToast';
      toast.className = 'site-toast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 3200);
  };

  const fmtEUR = (n) => Number(n || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
  const roundMoney = (value) => Number((Math.round(Number(value || 0) * 100) / 100).toFixed(2));
  const compareCartDiscountOrder = (a, b, indexA = 0, indexB = 0) => {
    const priceDiff = Number(b.price || 0) - Number(a.price || 0);
    if(priceDiff !== 0) return priceDiff;
    const refA = String(a.slug || a.beatId || a.title || indexA).toLowerCase();
    const refB = String(b.slug || b.beatId || b.title || indexB).toLowerCase();
    const refDiff = refA.localeCompare(refB);
    if(refDiff !== 0) return refDiff;
    return indexA - indexB;
  };
  const getCartPricing = (cart = []) => {
    const items = cart.map((item, index) => ({
      ...item,
      qty: Math.max(1, Number(item.qty || 1)),
      basePrice: roundMoney(item.price || 0),
      finalPrice: roundMoney(item.price || 0),
      discountAmount: 0,
      _index: index
    }));

    const ranked = [...items].sort((a, b) => compareCartDiscountOrder(a, b, a._index, b._index));
    ranked.slice(1).forEach((item) => {
      item.discountAmount = roundMoney(item.basePrice * 0.25);
      item.finalPrice = roundMoney(item.basePrice - item.discountAmount);
    });

    const ordered = ranked
      .sort((a, b) => a._index - b._index)
      .map(({ _index, ...item }) => item);

    const subtotal = roundMoney(ordered.reduce((sum, item) => sum + item.basePrice * item.qty, 0));
    const discount = roundMoney(ordered.reduce((sum, item) => sum + item.discountAmount * item.qty, 0));
    const total = roundMoney(ordered.reduce((sum, item) => sum + item.finalPrice * item.qty, 0));

    return { items: ordered, subtotal, discount, total };
  };
  const customerOrderStatus = (order) => {
    if(!order) return 'Pedido recibido';
    if(order.status === 'paid_pending_delivery') return 'Pago confirmado';
    return 'Pago recibido';
  };

  const sanitizeCartItems = (rawCart) => {
    if(!Array.isArray(rawCart)) return [];

    const beatsById = new Map(state.beats.map((beat) => [String(beat.id || ''), beat]));
    const beatsBySlug = new Map(state.beats.map((beat) => [String(beat.slug || ''), beat]));
    const validLicenses = new Set(
      (state.licenses || [])
        .filter((license) => license && license.id !== 'exclusive' && !license.disabled)
        .map((license) => String(license.id || '').toLowerCase())
    );
    const normalized = new Map();

    rawCart.forEach((entry) => {
      if(!entry || typeof entry !== 'object') return;

      const rawBeatId = String(entry.beatId || '').trim();
      const rawSlug = String(entry.slug || '').trim();
      const beat = beatsById.get(rawBeatId) || beatsBySlug.get(rawSlug);
      if(!beat || beat.status !== 'available') return;

      const license = String(entry.license || '').trim().toLowerCase();
      if(!validLicenses.has(license)) return;

      const price = Number(beat.prices?.[license]);
      if(!Number.isFinite(price) || price <= 0) return;

      normalized.set(beat.id, {
        beatId: beat.id,
        slug: beat.slug,
        title: beat.title,
        license,
        price,
        qty: 1
      });
    });

    return Array.from(normalized.values());
  };

  const loadCart = () => {
    try{
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
      const sanitized = sanitizeCartItems(raw);
      if(JSON.stringify(raw) !== JSON.stringify(sanitized)){
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
      }
      return sanitized;
    }catch{
      try{ localStorage.removeItem(STORAGE_KEY); }catch{}
      return [];
    }
  };
  const saveCart = (cart) => localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeCartItems(cart)));
  const saveLastOrderId = (orderId) => {
    try {
      if (orderId) localStorage.setItem(LAST_ORDER_KEY, orderId);
    } catch {}
  };

  const Cart = {
    get: () => loadCart(),
    add: (item) => {
      const cart = loadCart().filter((entry) => entry.beatId !== item.beatId);
      cart.push({ ...item, qty: 1 });
      saveCart(cart);
      trackEvent('add_to_cart', { beatId: item.beatId, slug: item.slug, licencia: item.license, precio: item.price, source: document.body.dataset.page || 'site' });
      showToast(`${item.title} - ${item.license} añadido al carrito.`);
      document.dispatchEvent(new Event('cart:update'));
    },
    remove: (idx) => {
      const cart = loadCart();
      cart.splice(idx, 1);
      saveCart(cart);
      document.dispatchEvent(new Event('cart:update'));
    },
    clear: () => {
      saveCart([]);
      document.dispatchEvent(new Event('cart:update'));
    },
    total: () => getCartPricing(loadCart()).total
  };

  const syncYear = () => {
    const year = new Date().getFullYear();
    qsa('[data-year]').forEach(el => el.textContent = year);
  };
  const syncContactEmail = () => {
    qsa('[data-email-text]').forEach(el => {
      el.textContent = contactEmail();
    });
    qsa('[data-direct-email]').forEach(el => {
      el.setAttribute('aria-label', `Enviar email a ${contactEmail()}`);
    });
  };
  const syncSocialLinks = () => {
    const socials = state.socials || {};
    const links = [
      { id: 'instagram', label: 'Instagram', short: 'IG' },
      { id: 'tiktok', label: 'TikTok', short: 'TT' }
    ].filter((social) => socials[social.id]);
    qsa('[data-social-links]').forEach((container) => {
      container.innerHTML = links.map((social) => (
        `<a class="social-link" href="${esc(socials[social.id])}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ARIKARA BEATS en ${social.label}"><span class="social-link__icon" aria-hidden="true">${social.short}</span><span>${social.label}</span></a>`
      )).join('');
    });
  };
  const updateBadge = () => {
    const badge = qs('#cartBadge');
    if(!badge) return;
    const count = loadCart().length;
    badge.textContent = count;
    badge.classList.toggle('hidden', count === 0);
  };
  const upgradeLegacyFooter = () => {
    const footer = qs('.footer');
    if(!footer || footer.classList.contains('footer--expanded')) return;
    footer.classList.add('footer--expanded');
    footer.innerHTML = `
      <div class="container footer__inner">
        <div class="footer__brand">
          <a class="footer-logo" href="./index.html" aria-label="ARIKARA BEATS"><img src="./assets/logo-white.png" alt="ARIKARA BEATS" /></a>
          <p>Beats premium con raíces españolas, licencias claras y entrega cuidada por email.</p>
          <div class="footer__legal">(c) <span data-year></span> ARIKARA BEATS</div>
        </div>
        <nav class="footer__column" aria-label="Explorar beats">
          <div class="footer__title">Explora</div>
          <a href="./index.html#catalogo">Todos los beats</a>
          <a href="./type-beats/morad/">Morad type beats</a>
          <a href="./type-beats/maka/">Maka type beats</a>
          <a href="./type-beats/jc-reyes/">JC Reyes type beats</a>
          <a href="./servicios/">Servicios de producción</a>
        </nav>
        <nav class="footer__column" aria-label="Géneros">
          <div class="footer__title">Géneros</div>
          <a href="./generos/flamenco-trap/">Flamenco Trap</a>
          <a href="./generos/drill-flamenco/">Drill Flamenco</a>
          <a href="./generos/afrotrap/">Afrotrap</a>
          <a href="./generos/reggaeton/">Reggaeton</a>
        </nav>
        <div class="footer__column">
          <div class="footer__title">Contacto</div>
          <a class="footer-email" href="#contacto" data-direct-email data-email-subject="Contacto directo - ARIKARA BEATS"><span data-email-text>arikarabeats@gmail.com</span></a>
          <a href="./licencias.html">Licencias</a>
          <a href="./cart.html">Carrito</a>
          <div class="footer-socials" data-social-links></div>
        </div>
      </div>`;
  };
  const syncShellUi = () => {
    upgradeLegacyFooter();
    syncYear();
    syncContactEmail();
    syncSocialLinks();
    updateBadge();
  };
  const initMobileMenu = () => {
    const header = qs('.header');
    const nav = qs('.header .nav');
    if(!header || !nav || qs('#mobileMenuButton')) return;

    const menuButton = document.createElement('button');
    menuButton.id = 'mobileMenuButton';
    menuButton.className = 'header-menu';
    menuButton.type = 'button';
    menuButton.setAttribute('aria-label', 'Abrir menú');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-controls', 'mobileNavDrawer');
    menuButton.innerHTML = '<span></span><span></span><span></span>';
    header.querySelector('.header__inner')?.appendChild(menuButton);

    const drawer = document.createElement('aside');
    drawer.id = 'mobileNavDrawer';
    drawer.className = 'mobile-nav-drawer';
    drawer.setAttribute('aria-hidden', 'true');
    drawer.innerHTML = '<div class="mobile-nav-drawer__backdrop" data-menu-close></div><div class="mobile-nav-drawer__panel" role="dialog" aria-modal="true" aria-label="Navegación"><div class="mobile-nav-drawer__top"><span>ARIKARA BEATS</span><button class="icon-btn" type="button" data-menu-close aria-label="Cerrar menú">×</button></div><nav class="mobile-nav-drawer__links" aria-label="Navegación móvil"></nav></div>';
    document.body.appendChild(drawer);
    const links = qs('.mobile-nav-drawer__links', drawer);
    qsa('a', nav).forEach((link) => {
      const item = link.cloneNode(true);
      const badge = qs('#cartBadge', item);
      if(badge) badge.removeAttribute('id');
      links?.appendChild(item);
    });

    let previousFocus = null;
    const close = () => {
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
      menuButton.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('menu-open');
      previousFocus?.focus();
    };
    const open = () => {
      previousFocus = document.activeElement;
      drawer.classList.add('is-open');
      drawer.setAttribute('aria-hidden', 'false');
      menuButton.setAttribute('aria-expanded', 'true');
      document.body.classList.add('menu-open');
      qs('a,button', drawer)?.focus();
    };
    menuButton.addEventListener('click', () => drawer.classList.contains('is-open') ? close() : open());
    qsa('[data-menu-close], a', drawer).forEach((element) => element.addEventListener('click', close));
    document.addEventListener('keydown', (event) => { if(event.key === 'Escape' && drawer.classList.contains('is-open')) close(); });
  };
  syncShellUi();
  initMobileMenu();
  document.addEventListener('cart:update', updateBadge);
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-direct-email]');
    if(!trigger) return;
    event.preventDefault();
    const subject = trigger.getAttribute('data-email-subject') || 'Contacto directo - ARIKARA BEATS';
    window.location.href = contactMailto(subject);
  });

  // Player
  const audio = new Audio();
  audio.preload = 'metadata';
  let current = null;
  let currentBeatIndex = -1;
  let playing = false;
  let pendingResume = false;
  let pendingSeek = null;
  let lastSavedSecond = -1;

  const playerTitle = qs('#playerTitle');
  const playerSubtitle = qs('#playerSubtitle');
  const playerMeta = qs('#playerMeta');
  const playerCoverImg = qs('#playerCoverImg');
  const playerCoverPlay = qs('#playerCoverPlay');
  const playerRoot = qs('.player');
  const playerTime = qs('#playerTime');
  const playerDuration = qs('#playerDuration');
  const playerSeek = qs('#playerSeek');
  const playerToggle = qs('#playerToggle');
  const playerToggleIcon = qs('#playerToggleIcon');
  const playerShuffle = qs('#playerShuffle');
  const playerPrev = qs('#playerPrev');
  const playerNext = qs('#playerNext');
  const playerLoop = qs('#playerLoop');
  const playerVolume = qs('#playerVolume');

  let previewButton = null;
  let previewButtonTarget = null;
  let pageCleanups = [];
  let pageRequestToken = 0;
  let navigationInFlight = null;
  let loopEnabled = false;
  let shuffleEnabled = false;
  let playerSheetOpen = false;
  let playerDismissed = false;

  const PLAY_ICON = '<polygon points="8,5 19,12 8,19" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>';
  const PAUSE_ICON = '<line x1="9" y1="5" x2="9" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><line x1="15" y1="5" x2="15" y2="19" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>';
  const CART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h2l2.1 9.2a1 1 0 0 0 1 .8h8.7a1 1 0 0 0 1-.77L20 8H7.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="10" cy="19" r="1.4" fill="currentColor"/><circle cx="17" cy="19" r="1.4" fill="currentColor"/></svg>';
  const CHEVRON_DOWN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CHEVRON_UP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const COVER_PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true">' + PLAY_ICON + '</svg>';
  const COVER_PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true">' + PAUSE_ICON + '</svg>';
  const COVER_NO_SVG = '<span>!</span>';

  if(playerRoot){
    document.body.insertAdjacentHTML('beforeend', `
      <div class="player-mobile" id="playerMobile" aria-hidden="true">
        <button class="player-mobile__surface" id="playerMobileOpen" type="button" aria-label="Abrir reproductor">
          <div class="player-mobile__cover">
            <img id="playerMobileCover" src="${placeholderUrl()}" alt="" />
          </div>
          <div class="player-mobile__copy">
            <div class="player-mobile__title-row">
              <div class="player-mobile__title" id="playerMobileTitle">Nada reproduciendo</div>
              <span class="wave player-wave player-wave--mobile" aria-hidden="true"><span></span><span></span><span></span></span>
            </div>
            <div class="player-mobile__meta" id="playerMobileMeta">Reproduce un beat para escuchar la vista previa</div>
          </div>
        </button>
        <button class="player-mobile__toggle" id="playerMobileToggle" type="button" aria-label="Play/Pause">
          <span class="player-mobile__toggle-icon" id="playerMobileToggleIcon">
            <svg viewBox="0 0 24 24" aria-hidden="true">${PLAY_ICON}</svg>
          </span>
        </button>
        <button class="player-mobile__dismiss" id="playerMobileDismiss" type="button" aria-label="Cerrar reproductor">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>
        </button>
      </div>
      <div class="player-sheet" id="playerSheet" aria-hidden="true">
        <div class="player-sheet__backdrop" id="playerSheetBackdrop"></div>
        <div class="player-sheet__panel" role="dialog" aria-modal="true" aria-label="Reproductor">
          <div class="player-sheet__bg">
            <img id="playerSheetBg" src="${placeholderUrl()}" alt="" />
          </div>
          <div class="player-sheet__scrim"></div>
          <div class="player-sheet__header">
            <button class="player-sheet__close" id="playerSheetClose" type="button" aria-label="Cerrar reproductor">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
            <div class="player-sheet__brand">ARIKARA BEATS</div>
            <button class="player-sheet__cart" id="playerSheetCart" type="button" aria-label="Ver licencias del beat">
              ${CART_ICON}
            </button>
          </div>
          <div class="player-sheet__body">
            <div class="player-sheet__artwork">
              <img id="playerSheetCover" src="${placeholderUrl()}" alt="" />
            </div>
            <div class="player-sheet__title" id="playerSheetTitle">Nada reproduciendo</div>
            <div class="player-sheet__meta" id="playerSheetMeta">Reproduce un beat para escuchar la vista previa</div>
            <div class="player-sheet__progress">
              <input id="playerSheetSeek" class="player-seek player-sheet__seek" type="range" min="0" max="100" value="0" />
              <div class="player-sheet__times">
                <span id="playerSheetTime">0:00</span>
                <span id="playerSheetDuration">0:00</span>
              </div>
            </div>
            <div class="player-sheet__controls">
              <button class="icon-btn" id="playerSheetShuffle" type="button" aria-label="Reproducción aleatoria" aria-pressed="false">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h3l10 10h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M17 7h3v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M20 7l-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M4 17h3l3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
              <button class="icon-btn" id="playerSheetPrev" type="button" aria-label="Anterior">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M18 6l-8 6 8 6V6zM8 6H6v12h2V6z" fill="currentColor"/>
                </svg>
              </button>
              <button class="icon-btn icon-btn--accent icon-btn--main" id="playerSheetToggle" type="button" aria-label="Play/Pause">
                <svg id="playerSheetToggleIcon" viewBox="0 0 24 24" aria-hidden="true">${PLAY_ICON}</svg>
              </button>
              <button class="icon-btn" id="playerSheetNext" type="button" aria-label="Siguiente">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l8 6-8 6V6zm10 0h2v12h-2V6z" fill="currentColor"/>
                </svg>
              </button>
              <button class="icon-btn" id="playerSheetLoop" type="button" aria-label="Repetir beat" aria-pressed="false">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M17 17H7a4 4 0 0 1 0-8h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                  <path d="M15 20l3-3-3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                  <path d="M7 7h10a4 4 0 1 1 0 8H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                  <path d="M9 4L6 7l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
            <div class="player-sheet__actions">
              <button class="player-sheet__cta player-sheet__cta--ghost" id="playerSheetLicenses" type="button">
                <span>Ver licencias</span>
              </button>
              <button class="player-sheet__cta" id="playerSheetCartCta" type="button">
                ${CART_ICON}
                <span>Añadir Basic al carrito</span>
              </button>
              <button class="player-sheet__cta player-sheet__cta--ghost player-sheet__cta--download" id="playerSheetDownload" type="button">
                <span>Descargar gratis</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `);
  }

  const playerMobile = qs('#playerMobile');
  const playerMobileOpen = qs('#playerMobileOpen');
  const playerMobileCover = qs('#playerMobileCover');
  const playerMobileTitle = qs('#playerMobileTitle');
  const playerMobileMeta = qs('#playerMobileMeta');
  const playerMobileToggle = qs('#playerMobileToggle');
  const playerMobileToggleIcon = qs('#playerMobileToggleIcon');
  const playerMobileDismiss = qs('#playerMobileDismiss');
  const playerSheet = qs('#playerSheet');
  const playerSheetBackdrop = qs('#playerSheetBackdrop');
  const playerSheetClose = qs('#playerSheetClose');
  const playerSheetBg = qs('#playerSheetBg');
  const playerSheetCover = qs('#playerSheetCover');
  const playerSheetTitle = qs('#playerSheetTitle');
  const playerSheetMeta = qs('#playerSheetMeta');
  const playerSheetSeek = qs('#playerSheetSeek');
  const playerSheetTime = qs('#playerSheetTime');
  const playerSheetDuration = qs('#playerSheetDuration');
  const playerSheetToggle = qs('#playerSheetToggle');
  const playerSheetToggleIcon = qs('#playerSheetToggleIcon');
  const playerSheetShuffle = qs('#playerSheetShuffle');
  const playerSheetPrev = qs('#playerSheetPrev');
  const playerSheetNext = qs('#playerSheetNext');
  const playerSheetLoop = qs('#playerSheetLoop');
  const playerSheetCart = qs('#playerSheetCart');
  const playerSheetLicenses = qs('#playerSheetLicenses');
  const playerSheetCartCta = qs('#playerSheetCartCta');
  const playerSheetDownload = qs('#playerSheetDownload');

  const formatTime = (t) => {
    if(!Number.isFinite(t)) return '0:00';
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };
  const currentBeat = () => state.beats[currentBeatIndex] || null;
  const currentTrackHeading = () => {
    const main = String(playerTitle?.textContent || '').trim() || 'Nada reproduciendo';
    const secondary = String(playerSubtitle?.textContent || '').trim();
    return secondary ? `${main} - "${secondary}"` : main;
  };
  const currentTrackMeta = () => {
    const beat = currentBeat();
    const secondary = String(playerSubtitle?.textContent || '').trim();
    const meta = String(playerMeta?.textContent || '').trim();
    const genre = String(beat?.genre || '').trim();
    if(genre){
      if(meta && meta.toLowerCase().includes(genre.toLowerCase())) return meta;
      return [genre, meta].filter(Boolean).join(' · ');
    }
    return [secondary, meta].filter(Boolean).join(' · ') || 'Reproduce un beat para escuchar la vista previa';
  };
  const preservePlaybackSession = () => {
    if(!current) return;
    try{ sessionStorage.setItem(PLAYER_SESSION_KEY, '1'); }catch{}
    savePlayerState();
  };
  const openCurrentBeatLicenses = () => {
    const beat = currentBeat();
    if(!beat) return;
    preservePlaybackSession();
    window.location.href = beatUrl(beat);
  };
  const updateMobilePlayerContent = () => {
    const heading = currentTrackHeading();
    const meta = currentTrackMeta();
    const cover = playerCoverImg?.src || placeholderUrl();
    if(playerMobileTitle) playerMobileTitle.textContent = heading;
    if(playerMobileMeta) playerMobileMeta.textContent = meta;
    if(playerMobileCover){
      playerMobileCover.src = cover;
      playerMobileCover.alt = heading ? `Cover ${heading}` : '';
    }
    if(playerSheetTitle) playerSheetTitle.textContent = heading;
    if(playerSheetMeta) playerSheetMeta.textContent = meta;
    if(playerSheetBg) playerSheetBg.src = cover;
    if(playerSheetCover){
      playerSheetCover.src = cover;
      playerSheetCover.alt = heading ? `Cover ${heading}` : '';
    }
  };
  const updateSheetCartButtons = () => {
    const beat = currentBeat();
    const isAvailable = Boolean(beat) && beat.status === 'available';
    if(playerSheetCart){
      playerSheetCart.disabled = !beat;
      playerSheetCart.classList.toggle('is-disabled', !beat);
    }
    if(playerSheetLicenses){
      playerSheetLicenses.disabled = !beat;
      playerSheetLicenses.classList.toggle('is-disabled', !beat);
    }
    if(playerSheetCartCta){
      playerSheetCartCta.disabled = !isAvailable;
      playerSheetCartCta.classList.toggle('is-disabled', !isAvailable);
    }
    if(playerSheetCartCta){
      playerSheetCartCta.innerHTML = `${CART_ICON}<span>${isAvailable ? 'Añadir Basic al carrito' : 'Beat no disponible'}</span>`;
    }
    if(playerSheetDownload){
      const enabled = isAvailable && allowsFreeDownload(beat);
      playerSheetDownload.disabled = !enabled;
      playerSheetDownload.classList.toggle('is-disabled', !enabled);
    }
  };
  const setPlayerSheetOpen = (open) => {
    playerSheetOpen = Boolean(open && playerSheet);
    if(playerSheet) playerSheet.classList.toggle('is-open', playerSheetOpen);
    document.body.classList.toggle('player-sheet-open', playerSheetOpen);
  };
  const addCurrentBeatToCart = () => {
    const beat = currentBeat();
    if(!beat || beat.status !== 'available') return;
    Cart.add({
      beatId: beat.id,
      slug: beat.slug,
      title: beat.title,
      license: 'basic',
      price: beat.prices.basic,
      qty: 1
    });
  };

  const updateToggleIcon = () => {
    if(!playerToggleIcon) return;
    playerToggleIcon.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
    if(playerMobileToggleIcon) playerMobileToggleIcon.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${playing ? PAUSE_ICON : PLAY_ICON}</svg>`;
    if(playerSheetToggleIcon) playerSheetToggleIcon.innerHTML = playing ? PAUSE_ICON : PLAY_ICON;
  };
  const updateCoverIcons = () => {
    qsa('.cover-play').forEach(btn => {
      const icon = btn.querySelector('.cover-play__icon');
      if(!icon) return;
      if(btn.disabled || !btn.dataset.preview){
        icon.innerHTML = COVER_NO_SVG;
        btn.classList.remove('is-playing');
        return;
      }
      const isActive = playing && current === btn.dataset.preview;
      btn.classList.toggle('is-playing', isActive);
      icon.innerHTML = isActive ? COVER_PAUSE_SVG : COVER_PLAY_SVG;
    });
    qsa('[data-mobile-play]').forEach(btn => {
      const icon = btn.querySelector('.beat-row__mini-action-icon');
      if(!icon) return;
      const beat = state.beats[Number(btn.dataset.mobilePlay)];
      const isActive = Boolean(beat?.preview) && playing && current === assetUrl(beat.preview);
      btn.classList.toggle('is-playing', isActive);
      icon.innerHTML = isActive ? COVER_PAUSE_SVG : COVER_PLAY_SVG;
    });
  };
  const updatePreviewButton = () => {
    if(!previewButton || !previewButtonTarget) return;
    const svg = previewButton.querySelector('svg');
    if(!svg) return;
    svg.innerHTML = (playing && current === previewButtonTarget) ? PAUSE_ICON : PLAY_ICON;
  };
  const splitTitle = (fullTitle) => {
    const raw = String(fullTitle || '').trim();
    if(!raw) return { artist: '-', song: '' };
    let artist = raw;
    let song = '';
    if(raw.includes(' - ')){
      const parts = raw.split(' - ');
      artist = parts.shift() || '';
      song = parts.join(' - ');
    }
    song = song.trim().replace(/^["“”«»']+|["“”«»']+$/g, '');
    return { artist: artist.trim(), song: song.trim() };
  };
  const setPlayerVisible = (visible) => {
    if(playerRoot) playerRoot.classList.toggle('is-visible', visible);
    if(playerMobile) playerMobile.classList.toggle('is-visible', visible);
    document.body.classList.toggle('player-active', visible);
    if(!visible) setPlayerSheetOpen(false);
  };
  const dismissPlayer = () => {
    pause();
    playerDismissed = true;
    try{ sessionStorage.setItem(PLAYER_HIDDEN_KEY, '1'); }catch{}
    setPlayerVisible(false);
  };
  const setRangeProgress = (input, value) => {
    if(!input) return;
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const safeValue = Math.min(max, Math.max(min, Number(value || 0)));
    const progress = max > min ? ((safeValue - min) / (max - min)) * 100 : 0;
    input.style.setProperty('--range-progress', `${progress}%`);
  };
  const getStoredVolume = () => {
    try{
      const stored = Number(localStorage.getItem(PLAYER_VOLUME_KEY));
      return Number.isFinite(stored) ? Math.min(1, Math.max(0, stored)) : 0.8;
    }catch{
      return 0.8;
    }
  };
  const getStoredPlayerPrefs = () => {
    try{
      return JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY)) || {};
    }catch{
      return {};
    }
  };
  const savePlayerPrefs = () => {
    try{
      localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({
        loop: loopEnabled,
        shuffle: shuffleEnabled
      }));
    }catch{}
  };
  const applyVolume = (value) => {
    const safeVolume = isCompactViewport() ? 1 : Math.min(1, Math.max(0, Number(value || 0)));
    audio.volume = safeVolume;
    audio.muted = safeVolume === 0;
    if(playerVolume) {
      playerVolume.value = String(safeVolume);
      setRangeProgress(playerVolume, safeVolume);
    }
    try{ localStorage.setItem(PLAYER_VOLUME_KEY, String(safeVolume)); }catch{}
  };
  const updateModeButtons = () => {
    if(playerLoop){
      playerLoop.classList.toggle('is-active', loopEnabled);
      playerLoop.setAttribute('aria-pressed', String(loopEnabled));
    }
    if(playerSheetLoop){
      playerSheetLoop.classList.toggle('is-active', loopEnabled);
      playerSheetLoop.setAttribute('aria-pressed', String(loopEnabled));
    }
    if(playerShuffle){
      playerShuffle.classList.toggle('is-active', shuffleEnabled);
      playerShuffle.setAttribute('aria-pressed', String(shuffleEnabled));
    }
    if(playerSheetShuffle){
      playerSheetShuffle.classList.toggle('is-active', shuffleEnabled);
      playerSheetShuffle.setAttribute('aria-pressed', String(shuffleEnabled));
    }
  };

  const syncPlayUI = () => {
    updateToggleIcon();
    updateCoverIcons();
    updatePreviewButton();
    updateModeButtons();
    if(playerRoot) playerRoot.classList.toggle('is-playing', playing);
    if(playerMobile) playerMobile.classList.toggle('is-playing', playing);
    updateMobilePlayerContent();
    updateSheetCartButtons();
  };
  syncPlayUI();

  const savePlayerState = () => {
    if(!current) return;
    const snapshot = {
      src: current,
      time: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      playing,
      title: playerTitle ? playerTitle.textContent : '',
      subtitle: playerSubtitle ? playerSubtitle.textContent : '',
      meta: playerMeta ? playerMeta.textContent : '',
      cover: playerCoverImg ? playerCoverImg.src : '',
      beatIndex: currentBeatIndex,
      volume: audio.volume
    };
    try{ localStorage.setItem(PLAYER_STATE_KEY, JSON.stringify(snapshot)); }catch{}
  };
  const loadPlayerState = () => {
    try{ return JSON.parse(localStorage.getItem(PLAYER_STATE_KEY)); }catch{ return null; }
  };
  const tryResumePlayback = () => {
    if(!current) return;
    playing = true;
    syncPlayUI();
    playerDismissed = false;
    try{ sessionStorage.removeItem(PLAYER_HIDDEN_KEY); }catch{}
    setPlayerVisible(true);
    const attempt = audio.play();
    if(attempt && typeof attempt.then === 'function'){
      attempt.then(() => {
        playing = true;
        pendingResume = false;
        syncPlayUI();
        savePlayerState();
      }).catch(() => {
        playing = false;
        pendingResume = true;
        syncPlayUI();
      });
    }else{
      playing = true;
      pendingResume = false;
      syncPlayUI();
    }
  };
  const resumeOnInteraction = () => {
    if(!pendingResume) return;
    tryResumePlayback();
    if(!pendingResume) document.removeEventListener('click', resumeOnInteraction);
  };

  function play(src){
    if(!src) return;
    if(current !== src){
      audio.src = src;
      current = src;
    }
    tryResumePlayback();
  }
  function pause(){
    audio.pause();
    playing = false;
    syncPlayUI();
    savePlayerState();
  }
  function toggle(src){
    if(playing && current === src){ pause(); }
    else{ play(src); }
  }

  const playableIndices = () => state.beats.map((b,i) => b.status === 'available' && b.preview ? i : null).filter(i => i !== null);
  const setPlayerCoverFallback = () => {
    if(!playerCoverPlay) return;
    if(playerCoverPlay.dataset.preview) return;
    const list = playableIndices();
    if(list.length > 0){
      playerCoverPlay.dataset.preview = assetUrl(state.beats[list[0]].preview);
    }
  };
  setPlayerCoverFallback();
  syncPlayUI();

  const stored = loadPlayerState();
  const storedBeat = Number.isFinite(stored?.beatIndex)
    ? state.beats[stored.beatIndex]
    : state.beats.find((beat) => assetUrl(beat.preview) === stored?.src);
  playerDismissed = sessionStorage.getItem(PLAYER_HIDDEN_KEY) === '1';
  const storedPrefs = getStoredPlayerPrefs();
  loopEnabled = Boolean(storedPrefs.loop);
  shuffleEnabled = Boolean(storedPrefs.shuffle);
  updateModeButtons();
  if(stored && stored.src && storedBeat?.status === 'available' && sessionStorage.getItem(PLAYER_SESSION_KEY) === '1'){
    current = stored.src;
    currentBeatIndex = state.beats.indexOf(storedBeat);
    if(playerTitle && stored.title) playerTitle.textContent = stored.title;
    if(playerSubtitle){
      if(stored.subtitle){
        playerSubtitle.textContent = stored.subtitle;
      }else if(stored.title){
        const parsed = splitTitle(stored.title);
        playerTitle.textContent = parsed.artist || stored.title;
        playerSubtitle.textContent = parsed.song || '';
      }
    }
    if(playerMeta && stored.meta) playerMeta.textContent = stored.meta;
    if(playerCoverImg && stored.cover) playerCoverImg.src = stored.cover;
    if(playerCoverPlay) playerCoverPlay.dataset.preview = stored.src;
    audio.src = stored.src;
    if(Number.isFinite(stored.volume)) applyVolume(stored.volume);
    if(Number.isFinite(stored.time)) pendingSeek = stored.time;
    if(stored.playing){
      pendingResume = true;
      tryResumePlayback();
    }else{
      setPlayerVisible(!playerDismissed);
    }
    syncPlayUI();
  }else{
    setPlayerVisible(false);
  }

  const playBeatByIndex = (idx) => {
    const beat = state.beats[idx];
    if(!beat || beat.status !== 'available' || !beat.preview) return;
    sessionStorage.setItem(PLAYER_SESSION_KEY, '1');
    currentBeatIndex = idx;
    if(playerSeek) playerSeek.value = 0;
    if(playerTime) playerTime.textContent = '0:00';
    play(assetUrl(beat.preview));
    const parsed = splitTitle(beat.title);
    document.dispatchEvent(new CustomEvent('player:change', { detail: {
      title: beat.title,
      artist: parsed.artist,
      song: parsed.song,
      meta: [beat.bpm ? `${beat.bpm} BPM` : '', beat.key || ''].filter(Boolean).join(' · '),
      cover: assetUrl(beat.cover)
    }}));
    savePlayerState();
  };

  const playNext = (dir) => {
    const list = playableIndices();
    if(list.length === 0) return;
    if(shuffleEnabled && list.length > 1){
      const pool = list.filter((idx) => idx !== currentBeatIndex);
      const randomIndex = pool[Math.floor(Math.random() * pool.length)] ?? list[0];
      playBeatByIndex(randomIndex);
      return;
    }
    let pos = list.indexOf(currentBeatIndex);
    if(pos === -1) pos = 0;
    pos = (pos + dir + list.length) % list.length;
    playBeatByIndex(list[pos]);
  };

  document.addEventListener('player:change', (e) => {
    const d = e.detail || {};
    if(playerTitle) playerTitle.textContent = d.artist || d.title || '-';
    if(playerSubtitle) playerSubtitle.textContent = d.song || '';
    if(playerMeta) playerMeta.textContent = d.meta || '';
    if(playerCoverImg && d.cover){
      playerCoverImg.src = d.cover;
      playerCoverImg.alt = d.title ? 'Cover ' + d.title : '';
    }
    if(playerCoverPlay){
      playerCoverPlay.dataset.preview = current || '';
      if(!current) setPlayerCoverFallback();
    }
    syncPlayUI();
  });

  if(playerToggle){
    playerToggle.addEventListener('click', () => {
      sessionStorage.setItem(PLAYER_SESSION_KEY, '1');
      if(!current){
        const list = playableIndices();
        if(list.length > 0) playBeatByIndex(list[0]);
        return;
      }
      toggle(current);
    });
  }
  if(playerCoverPlay){
    playerCoverPlay.addEventListener('click', () => {
      sessionStorage.setItem(PLAYER_SESSION_KEY, '1');
      if(!current){
        const list = playableIndices();
        if(list.length > 0) playBeatByIndex(list[0]);
        return;
      }
      toggle(current);
    });
  }
  if(playerMobileToggle){
    playerMobileToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      sessionStorage.setItem(PLAYER_SESSION_KEY, '1');
      if(!current){
        const list = playableIndices();
        if(list.length > 0) playBeatByIndex(list[0]);
        return;
      }
      toggle(current);
    });
  }
  if(playerMobileDismiss){
    playerMobileDismiss.addEventListener('click', (event) => {
      event.stopPropagation();
      dismissPlayer();
    });
  }
  if(playerMobileOpen){
    playerMobileOpen.addEventListener('click', () => {
      if(!current) return;
      setPlayerSheetOpen(true);
    });
  }
  if(playerSheetClose) playerSheetClose.addEventListener('click', () => setPlayerSheetOpen(false));
  if(playerSheetBackdrop) playerSheetBackdrop.addEventListener('click', () => setPlayerSheetOpen(false));
  if(playerSheetToggle){
    playerSheetToggle.addEventListener('click', () => {
      sessionStorage.setItem(PLAYER_SESSION_KEY, '1');
      if(!current){
        const list = playableIndices();
        if(list.length > 0) playBeatByIndex(list[0]);
        return;
      }
      toggle(current);
    });
  }
  document.addEventListener('click', resumeOnInteraction);
  if(playerShuffle){
    playerShuffle.addEventListener('click', () => {
      shuffleEnabled = !shuffleEnabled;
      savePlayerPrefs();
      updateModeButtons();
    });
  }
  if(playerSheetShuffle){
    playerSheetShuffle.addEventListener('click', () => {
      shuffleEnabled = !shuffleEnabled;
      savePlayerPrefs();
      updateModeButtons();
    });
  }
  if(playerPrev) playerPrev.addEventListener('click', () => playNext(-1));
  if(playerNext) playerNext.addEventListener('click', () => playNext(1));
  if(playerSheetPrev) playerSheetPrev.addEventListener('click', () => playNext(-1));
  if(playerSheetNext) playerSheetNext.addEventListener('click', () => playNext(1));
  if(playerLoop){
    playerLoop.addEventListener('click', () => {
      loopEnabled = !loopEnabled;
      savePlayerPrefs();
      updateModeButtons();
    });
  }
  if(playerSheetLoop){
    playerSheetLoop.addEventListener('click', () => {
      loopEnabled = !loopEnabled;
      savePlayerPrefs();
      updateModeButtons();
    });
  }
  if(playerSheetCart){
    playerSheetCart.addEventListener('click', () => {
      openCurrentBeatLicenses();
    });
  }
  if(playerSheetLicenses){
    playerSheetLicenses.addEventListener('click', () => {
      openCurrentBeatLicenses();
    });
  }
  if(playerSheetCartCta){
    playerSheetCartCta.addEventListener('click', () => addCurrentBeatToCart());
  }
  if(playerSheetDownload){
    playerSheetDownload.addEventListener('click', () => {
      const beat = currentBeat();
      if(beat) openFreeDownload(beat, 'player-sheet', playerSheetDownload);
    });
  }
  if(playerVolume) {
    applyVolume(isCompactViewport() ? 1 : (playerVolume.value || getStoredVolume()));
    ['input', 'change'].forEach((eventName) => {
      playerVolume.addEventListener(eventName, () => applyVolume(playerVolume.value));
    });
  }

  audio.addEventListener('loadedmetadata', () => {
    if(playerDuration) playerDuration.textContent = formatTime(audio.duration);
    if(playerSeek) setRangeProgress(playerSeek, audio.currentTime);
    if(playerSheetDuration) playerSheetDuration.textContent = formatTime(audio.duration);
    if(playerSheetSeek) setRangeProgress(playerSheetSeek, audio.currentTime);
    if(pendingSeek !== null && Number.isFinite(pendingSeek)){
      audio.currentTime = Math.min(pendingSeek, audio.duration || pendingSeek);
      pendingSeek = null;
    }
  });
  audio.addEventListener('timeupdate', () => {
    if(playerTime) playerTime.textContent = formatTime(audio.currentTime);
    if(playerSeek && audio.duration){
      const progress = ((audio.currentTime / audio.duration) * 100).toFixed(2);
      playerSeek.value = progress;
      setRangeProgress(playerSeek, progress);
    }
    if(playerSheetTime) playerSheetTime.textContent = formatTime(audio.currentTime);
    if(playerSheetSeek && audio.duration){
      const progress = ((audio.currentTime / audio.duration) * 100).toFixed(2);
      playerSheetSeek.value = progress;
      setRangeProgress(playerSheetSeek, progress);
    }
    if(playing && Number.isFinite(audio.currentTime)){
      const sec = Math.floor(audio.currentTime);
      if(sec !== lastSavedSecond && sec % 2 === 0){
        lastSavedSecond = sec;
        savePlayerState();
      }
    }
  });
  audio.addEventListener('ended', () => {
    if(loopEnabled){
      audio.currentTime = 0;
      tryResumePlayback();
      return;
    }
    playNext(1);
  });
  window.addEventListener('beforeunload', savePlayerState);
  window.addEventListener('pagehide', savePlayerState);
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden') savePlayerState();
  });
  if(!playerVolume) applyVolume(getStoredVolume());
  if(playerSeek) setRangeProgress(playerSeek, playerSeek.value || 0);

  if(playerSeek){
    playerSeek.addEventListener('input', () => {
      if(!audio.duration) return;
      setRangeProgress(playerSeek, playerSeek.value);
      audio.currentTime = (Number(playerSeek.value) / 100) * audio.duration;
    });
  }
  if(playerSheetSeek){
    playerSheetSeek.addEventListener('input', () => {
      if(!audio.duration) return;
      setRangeProgress(playerSheetSeek, playerSheetSeek.value);
      audio.currentTime = (Number(playerSheetSeek.value) / 100) * audio.duration;
    });
  }
  document.addEventListener('keydown', (event) => {
    if(event.key === 'Escape' && playerSheetOpen){
      setPlayerSheetOpen(false);
    }
  });
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if(!link || !current) return;
    if(event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = link.getAttribute('href') || '';
    if(!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
    try{
      const nextUrl = new URL(link.href, window.location.href);
      if(nextUrl.origin !== window.location.origin) return;
      preservePlaybackSession();
    }catch{}
  }, true);
  window.addEventListener('resize', () => {
    if(isCompactViewport()){
      applyVolume(1);
    }else{
      applyVolume(getStoredVolume());
    }
  });

  const licenseName = (id) => {
    const lic = state.licenses.find(l => l.id === id);
    return lic ? lic.name : id;
  };

  const licenseHint = (id) => ({
    basic: 'Archivos esenciales para empezar y publicar con claridad.',
    premium: 'STEMS y más margen para un lanzamiento profesional.',
    exclusive: 'Exclusividad y retirada del beat de futuras ventas.'
  }[id] || 'Licencia para tu lanzamiento.');

  const licenseShortIncludes = (license, limit = 4) => (license?.includes || []).slice(0, limit);

  const FREE_DOWNLOAD_CONSENT_VERSION = 'free-download-v1';
  let freeDownloadModal = null;
  let freeDownloadOpener = null;
  let freeDownloadBeat = null;

  const getFocusable = (scope) => qsa('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', scope)
    .filter((element) => !element.hidden && element.offsetParent !== null);
  const freeDownloadError = (message = '') => {
    const error = qs('[data-free-error]', freeDownloadModal);
    if(error) error.textContent = message;
  };
  const setFreeDownloadState = (stateName) => {
    if(!freeDownloadModal) return;
    freeDownloadModal.dataset.state = stateName;
    const form = qs('[data-free-form]', freeDownloadModal);
    const success = qs('[data-free-success]', freeDownloadModal);
    if(form) form.hidden = stateName === 'success';
    if(success) success.hidden = stateName !== 'success';
  };
  const closeFreeDownload = () => {
    if(!freeDownloadModal || freeDownloadModal.hidden) return;
    freeDownloadModal.hidden = true;
    document.body.classList.remove('free-download-open');
    const opener = freeDownloadOpener;
    freeDownloadOpener = null;
    window.setTimeout(() => opener?.focus?.(), 0);
  };
  const startFreeDownload = (url) => {
    const frame = document.createElement('iframe');
    frame.className = 'free-download-frame';
    frame.title = 'Descarga MP3 con tag';
    frame.src = apiUrl(url);
    document.body.appendChild(frame);
    window.setTimeout(() => frame.remove(), 60_000);
  };
  const messageForFreeDownloadError = (code) => ({
    INVALID_EMAIL: 'Introduce un email válido para continuar.',
    INVALID_CONSENT: 'Acepta las condiciones de descarga y privacidad para continuar.',
    BEAT_NOT_FOUND: 'Este beat ya no está disponible para descargar.',
    BEAT_UNAVAILABLE: 'La descarga gratuita no está disponible para este beat.',
    DOWNLOAD_UNAVAILABLE: 'No hemos podido preparar el MP3 ahora mismo. Inténtalo más tarde.',
    RATE_LIMITED: 'Has realizado varios intentos. Espera unos minutos antes de volver a probar.',
    NOTIFICATION_UNAVAILABLE: 'No hemos podido confirmar la descarga ahora. Inténtalo de nuevo en unos minutos.',
    SERVICE_UNAVAILABLE: 'La descarga gratuita está temporalmente no disponible.',
    STORAGE_UNAVAILABLE: 'No hemos podido registrar la descarga. Inténtalo de nuevo más tarde.'
  }[code] || 'No hemos podido completar la descarga. Revisa tu conexión e inténtalo de nuevo.');
  const openFreeDownload = (beat, source = 'site', opener = document.activeElement) => {
    if(!allowsFreeDownload(beat)) return;
    if(!freeDownloadModal) return;
    const changedBeat = freeDownloadBeat?.id !== beat.id;
    freeDownloadBeat = beat;
    freeDownloadOpener = opener;
    const title = qs('[data-free-title]', freeDownloadModal);
    const cover = qs('[data-free-cover]', freeDownloadModal);
    const form = qs('[data-free-form]', freeDownloadModal);
    if(title) title.textContent = `Descarga “${beat.title}” gratis`;
    if(cover){
      cover.src = assetUrl(beat.cover, './assets/placeholder.svg');
      cover.alt = `Cover ${beat.title}`;
    }
    if(changedBeat && form) form.reset();
    if(form) form.dataset.source = source;
    freeDownloadError('');
    setFreeDownloadState('form');
    freeDownloadModal.hidden = false;
    document.body.classList.add('free-download-open');
    trackEvent('free_download_open', { beatId: beat.id, slug: beat.slug, source });
    window.setTimeout(() => qs('[data-free-email]', freeDownloadModal)?.focus(), 0);
  };
  const initFreeDownloadModal = () => {
    if(freeDownloadModal) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="free-download-modal" id="freeDownloadModal" hidden>
        <div class="free-download-modal__backdrop" data-free-close aria-hidden="true"></div>
        <section class="free-download-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="freeDownloadTitle" aria-describedby="freeDownloadDescription">
          <button class="free-download-modal__close" type="button" data-free-close aria-label="Cerrar descarga gratuita">×</button>
          <div class="free-download-modal__beat"><img data-free-cover src="${placeholderUrl()}" alt="" /><div><span class="eyebrow">MP3 con tag</span><h2 id="freeDownloadTitle" data-free-title>Descarga gratis</h2></div></div>
          <div data-free-form>
            <p id="freeDownloadDescription" class="free-download-modal__lead">Recibe el MP3 con tag para escribir, grabar una demo o probar tu tema.</p>
            <form novalidate>
              <label class="free-download-modal__label" for="freeDownloadEmail">Tu email</label>
              <input id="freeDownloadEmail" data-free-email class="input" type="email" name="email" autocomplete="email" inputmode="email" maxlength="254" required aria-describedby="freeDownloadEmailError" />
              <p id="freeDownloadEmailError" class="free-download-modal__error" data-free-error role="alert"></p>
              <label class="free-download-modal__check"><input type="checkbox" name="downloadConsent" required /> <span>He leído y acepto las condiciones de la descarga y el <a href="${pagePath('privacidad.html')}">aviso de privacidad</a>.</span></label>
              <input class="free-download-modal__honeypot" type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" />
              <button class="btn btn--ghost free-download-modal__submit" type="submit">Descargar MP3 con tag</button>
            </form>
            <p class="free-download-modal__terms">La descarga entrega un extracto MP3 con tag de hasta 30 segundos para escribir, grabar una demo o probar una canción. No concede una licencia comercial ni transfiere la propiedad del beat. Para publicar, distribuir o monetizar necesitarás una licencia.</p>
            <a class="free-download-modal__licenses" data-free-licenses href="#">Ver licencias para publicar</a>
          </div>
          <div data-free-success hidden>
            <p class="free-download-modal__success" role="status">Extracto MP3 con tag descargado</p>
            <p class="free-download-modal__lead">Para publicar, distribuir o monetizar tu canción necesitarás una licencia.</p>
            <a class="btn btn--primary" data-free-licenses href="#">Ver licencias para publicar</a>
          </div>
        </section>
      </div>`);
    freeDownloadModal = qs('#freeDownloadModal');
    freeDownloadModal.addEventListener('click', (event) => {
      if(event.target.closest('[data-free-close]')) closeFreeDownload();
    });
    qsa('[data-free-licenses]', freeDownloadModal).forEach((link) => link.addEventListener('click', (event) => {
      if(!freeDownloadBeat) return;
      event.preventDefault();
      closeFreeDownload();
      preservePlaybackSession();
      navigateToPage(beatUrl(freeDownloadBeat));
    }));
    qs('form', freeDownloadModal)?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if(!freeDownloadBeat || !allowsFreeDownload(freeDownloadBeat)) return;
      const form = event.currentTarget;
      const emailInput = qs('[data-free-email]', form);
      const downloadConsent = qs('[name="downloadConsent"]', form);
      const submit = qs('[type="submit"]', form);
      const email = String(emailInput?.value || '').trim();
      if(!email || !emailInput?.checkValidity()) {
        freeDownloadError('Introduce un email válido para continuar.');
        emailInput?.focus();
        return;
      }
      if(!downloadConsent?.checked) {
        freeDownloadError('Acepta las condiciones de descarga y privacidad para continuar.');
        downloadConsent?.focus();
        return;
      }
      freeDownloadError('');
      submit.disabled = true;
      submit.textContent = 'Preparando descarga...';
      const source = form.dataset.source || 'site';
      trackEvent('free_download_submit', { beatId: freeDownloadBeat.id, slug: freeDownloadBeat.slug, source });
      try {
        const response = await fetchWithTimeout(apiUrl('/api/free-downloads'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            beatId: freeDownloadBeat.id,
            downloadConsent: true,
            consentVersion: FREE_DOWNLOAD_CONSENT_VERSION,
            source,
            website: String(qs('[name="website"]', form)?.value || '')
          })
        }, 15_000);
        const payload = await response.json().catch(() => ({}));
        if(!response.ok || !payload?.downloadUrl) throw new Error(payload?.code || 'REQUEST_FAILED');
        startFreeDownload(payload.downloadUrl);
        setFreeDownloadState('success');
        trackEvent('free_download_success', { beatId: freeDownloadBeat.id, slug: freeDownloadBeat.slug, source });
      }catch(error){
        const code = String(error?.name === 'AbortError' ? 'NETWORK_ERROR' : error?.message || 'REQUEST_FAILED');
        freeDownloadError(messageForFreeDownloadError(code));
        trackEvent('free_download_error', { beatId: freeDownloadBeat.id, slug: freeDownloadBeat.slug, source, errorCode: code });
      }finally{
        submit.disabled = false;
        submit.textContent = 'Descargar MP3 con tag';
      }
    });
    document.addEventListener('keydown', (event) => {
      if(!freeDownloadModal || freeDownloadModal.hidden) return;
      if(event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeFreeDownload();
        return;
      }
      if(event.key !== 'Tab') return;
      const focusable = getFocusable(freeDownloadModal);
      if(!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if(event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if(!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }, true);
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-free-download]');
      if(!trigger) return;
      const beat = state.beats.find((entry) => entry.id === trigger.dataset.beatId || entry.slug === trigger.dataset.beatSlug);
      if(!beat || !allowsFreeDownload(beat)) return;
      event.preventDefault();
      event.stopPropagation();
      openFreeDownload(beat, trigger.dataset.freeSource || document.body.dataset.page || 'site', trigger);
    });
  };

  // Page routing
  const registerCleanup = (fn) => {
    if(typeof fn === 'function') pageCleanups.push(fn);
  };

  const cleanupPage = () => {
    pageCleanups.forEach((fn) => {
      try{ fn(); }catch(err){ console.error(err); }
    });
    pageCleanups = [];
    previewButton = null;
    previewButtonTarget = null;
    updatePreviewButton();
  };

  const initCatalogPage = () => {
    const heroCarousel = qs('#heroCoverCarousel');
    if(heroCarousel && !heroCarousel.childElementCount){
      const covers = state.beats.filter((beat) => beat.cover);
      const rowConfigs = window.matchMedia('(max-width: 720px)').matches
        ? [
          { top: -8, size: 92, direction: 'left', speed: 14, gapMin: 70, gapMax: 110 },
          { top: 13, size: 132, direction: 'right', speed: 18, gapMin: 92, gapMax: 138 },
          { top: 38, size: 104, direction: 'left', speed: 16, gapMin: 78, gapMax: 120 },
          { top: 59, size: 148, direction: 'right', speed: 14, gapMin: 105, gapMax: 150 },
          { top: 84, size: 94, direction: 'left', speed: 17, gapMin: 72, gapMax: 112 }
        ]
        : [
          { top: -10, size: 156, direction: 'left', speed: 22, gapMin: 280, gapMax: 360 },
          { top: 8, size: 360, direction: 'right', speed: 36, gapMin: 540, gapMax: 680 },
          { top: 42, size: 204, direction: 'left', speed: 28, gapMin: 360, gapMax: 470 },
          { top: 64, size: 280, direction: 'right', speed: 17, gapMin: 470, gapMax: 600 }
        ];
      const shuffleCovers = () => {
        const shuffled = [...covers];
        for(let index = shuffled.length - 1; index > 0; index -= 1){
          const randomIndex = Math.floor(Math.random() * (index + 1));
          [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
        }
        return shuffled;
      };
      const random = (min, max) => Math.round(min + Math.random() * (max - min));

      rowConfigs.forEach((config, rowIndex) => {
        const row = document.createElement('div');
        row.className = `hero-cover-carousel__row hero-cover-carousel__row--${config.direction}`;
        row.style.setProperty('--row-top', `${config.top}%`);

        const track = document.createElement('div');
        track.className = 'hero-cover-carousel__track';
        const rowCovers = shuffleCovers();
        const rowTiles = rowCovers.map((beat) => ({
          beat,
          gap: random(config.gapMin, config.gapMax)
        }));
        // Keep a constant perceived speed even as the beat catalog grows.
        const travelDistance = rowTiles.reduce((total, tile) => total + config.size + tile.gap, 0);
        const duration = Math.round(travelDistance / config.speed);
        row.style.setProperty('--row-duration', `${duration}s`);
        row.style.setProperty('--row-delay', `-${random(0, duration)}s`);
        [...rowTiles, ...rowTiles].forEach(({ beat, gap }, tileIndex) => {
          const tile = document.createElement('div');
          tile.className = 'hero-cover-carousel__tile';
          tile.style.setProperty('--cover-size', `${config.size}px`);
          tile.style.setProperty('--cover-gap', `${gap}px`);
          const image = document.createElement('img');
          image.src = beat.cover;
          image.alt = '';
          image.loading = rowIndex < 2 && tileIndex < rowCovers.length ? 'eager' : 'lazy';
          image.decoding = 'async';
          tile.appendChild(image);
          track.appendChild(tile);
        });
        row.appendChild(track);
        heroCarousel.appendChild(row);
      });
    }

    const list = qs('#catalogList');
    const empty = qs('#emptyState');
    if(!list || !empty) return;

    const heroHighlightImg = qs('#heroHighlightImg');
    const heroHighlightTitle = qs('#heroHighlightTitle');
    const heroHighlightMeta = qs('#heroHighlightMeta');
    const heroHighlightLink = qs('#heroHighlightLink');

    const search = qs('#searchInput');
    const bpmMinEl = qs('#bpmMin');
    const bpmMaxEl = qs('#bpmMax');
    const genreEl = qs('#genreSelect');
    const sortEl = qs('#sortSelect');
    const universalResults = qs('#universalResults');
    const searchClear = qs('#searchClear');
    const searchStatus = qs('#searchStatus');
    const resultCount = qs('#resultCount');

    const genres = [...new Set(
      state.beats
        .map((beat) => String(beat.genre || '').trim())
        .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b));

    if(genreEl && genreEl.options.length <= 1){
      genres.forEach(g => {
        const o = document.createElement('option');
        o.value = g;
        o.textContent = g;
        genreEl.appendChild(o);
      });
    }

    const normalizeSearch = (value = '') => String(value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[“”"']/g, ' ')
      .replace(/[#♯]/g, '#')
      .replace(/\bminor\b|\bmenor\b/g, 'min')
      .replace(/\bmajor\b|\bmayor\b/g, 'maj')
      .replace(/\s+/g, ' ')
      .trim();

    const youtubeIdFrom = (value = '') => {
      const raw = String(value || '').trim();
      if(!raw) return '';
      const validId = (candidate = '') => /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : '';
      const getIdFromUrl = (input, depth = 0) => {
        if(depth > 2 || !input) return '';
        let url;
        try{
          url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
        }catch{
          return '';
        }
        const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
        const isShort = hostname === 'youtu.be';
        const isYoutube = /(^|\.)youtube\.com$/.test(hostname) || hostname === 'youtube-nocookie.com';
        if(!isShort && !isYoutube) return '';
        if(isShort) return validId(url.pathname.split('/').filter(Boolean)[0]);
        const queryId = validId(url.searchParams.get('v') || '');
        if(queryId) return queryId;
        const nestedUrl = url.searchParams.get('u') || url.searchParams.get('q') || url.searchParams.get('url');
        if(nestedUrl){
          try{ return getIdFromUrl(decodeURIComponent(nestedUrl), depth + 1); }catch{ return getIdFromUrl(nestedUrl, depth + 1); }
        }
        const segments = url.pathname.split('/').filter(Boolean);
        const videoRoute = segments.findIndex((segment) => ['embed', 'shorts', 'live', 'v'].includes(segment.toLowerCase()));
        return videoRoute >= 0 ? validId(segments[videoRoute + 1]) : '';
      };
      const urlId = getIdFromUrl(raw);
      if(urlId) return urlId;
      if(validId(raw)) return raw;
      const match = raw.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/|\/v\/)([a-zA-Z0-9_-]{11})/i);
      return validId(match?.[1]);
    };

    const beatSearchText = (beat) => normalizeSearch([
      beat.title,
      String(beat.title || '').split(/type beat/i)[0],
      beat.slug,
      beat.genre,
      beat.key,
      beat.youtubeId,
      beat.youtubeUrl,
      ...(beat.tags || []),
      ...(beat.moods || []),
      ...(beat.aliases || [])
    ].join(' '));

    const parseSearch = (query = '') => {
      const normalized = normalizeSearch(query);
      const youtubeId = youtubeIdFrom(query);
      const bpmRange = normalized.match(/(\d{2,3})\s*[-–]\s*(\d{2,3})\s*bpm/);
      const bpmExact = normalized.match(/(\d{2,3})\s*bpm/);
      const key = normalized.match(/([a-g](?:#|b)?)\s*(min|maj)/)?.[0] || '';
      const cleaned = normalized
        .replace(/\d{2,3}\s*[-–]\s*\d{2,3}\s*bpm/g, ' ')
        .replace(/\d{2,3}\s*bpm/g, ' ')
        .replace(/[a-g](?:#|b)?\s*(?:min|maj)/g, ' ')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        raw: query,
        normalized,
        youtubeId,
        terms: cleaned ? cleaned.split(' ').filter(Boolean) : [],
        bpmMin: bpmRange ? Number(bpmRange[1]) : (bpmExact ? Number(bpmExact[1]) : NaN),
        bpmMax: bpmRange ? Number(bpmRange[2]) : (bpmExact ? Number(bpmExact[1]) : NaN),
        key
      };
    };

    const scoreBeat = (beat, parsed) => {
      if(!parsed.normalized) return 1;
      const hay = beatSearchText(beat);
      const title = normalizeSearch(beat.title);
      const slug = normalizeSearch(beat.slug);
      const genre = normalizeSearch(beat.genre);
      const key = normalizeSearch(beat.key);
      const youtube = normalizeSearch([beat.youtubeId, beat.youtubeUrl].join(' '));
      let score = 0;
      if(parsed.youtubeId){
        if(youtube.includes(normalizeSearch(parsed.youtubeId))) score += 1000;
        else return 0;
      }
      if(parsed.key && !key.includes(parsed.key)) return 0;
      if(Number.isFinite(parsed.bpmMin) && Number(beat.bpm || 0) < parsed.bpmMin) return 0;
      if(Number.isFinite(parsed.bpmMax) && Number(beat.bpm || 0) > parsed.bpmMax) return 0;
      if(parsed.terms.length && !parsed.terms.every((term) => hay.includes(term))) return 0;
      if(title === parsed.normalized || slug === parsed.normalized) score += 500;
      else if(title.includes(parsed.normalized)) score += 320;
      if(genre.includes(parsed.normalized)) score += 140;
      if(key.includes(parsed.normalized)) score += 110;
      if(Number.isFinite(parsed.bpmMin)) score += Number(beat.bpm) === parsed.bpmMin ? 120 : 40;
      score += parsed.terms.reduce((sum, term) => sum + (title.includes(term) ? 60 : hay.includes(term) ? 20 : 0), 0);
      return score || 1;
    };

    const matchesText = (beat, q) => {
      const parsed = parseSearch(q);
      return scoreBeat(beat, parsed) > 0;
    };
    const matchesBpm = (beat, min, max) => {
      const bpm = Number(beat.bpm || 0);
      if(Number.isFinite(min) && bpm < min) return false;
      if(Number.isFinite(max) && bpm > max) return false;
      return true;
    };
    const matchesGenre = (beat, genre) => !genre || String(beat.genre || '').toLowerCase() === String(genre).toLowerCase();
    const artistFromBeat = (beat) => String(beat.title || '')
      .split(/type beat/i)[0]
      .replace(/[–-]+$/g, '')
      .trim();
    const similarBeatsHref = (beat) => {
      const params = new URLSearchParams({ q: artistFromBeat(beat) || String(beat.title || '') });
      params.set('exclude', beat.slug);
      return `${pagePath('')}?${params.toString()}`;
    };
    const applyMarketingSlots = (beats) => {
      const next = [...beats];
      const placeBeat = (slug, targetIndex) => {
        const idx = next.findIndex((b) => b.slug === slug);
        if(idx < 0) return;
        const [beat] = next.splice(idx, 1);
        const safeIndex = Math.max(0, Math.min(targetIndex, next.length));
        next.splice(safeIndex, 0, beat);
      };
      const batch = ['soft-damage', 'bazar-040', 'casablanca', 'desvelo', 'polarizado', 'brujulas-cojas', 'static-season'];
      const batchStart = next.findIndex(beat => batch.includes(beat.slug));
      if(batchStart >= 0){
        batch.filter(slug => next.some(beat => beat.slug === slug))
          .forEach((slug, index) => placeBeat(slug, batchStart + index));
      }
      placeBeat('grilletes', 1);
      placeBeat('alma-gris', 4);
      placeBeat('costa-del-sol', 8);
      placeBeat('soniquete', 11);
      placeBeat('costumbres', 14);
      placeBeat('digital-drama', 19);
      placeBeat('pechera', 24);
      return next;
    };

    const sortBeats = (beats, sort, curated) => {
      const next = [...beats];
      if(sort === 'price') next.sort((a,b) => (a.prices?.basic ?? 0) - (b.prices?.basic ?? 0));
      else if(sort === 'bpm') next.sort((a,b) => (a.bpm ?? 0) - (b.bpm ?? 0));
      else if(sort === 'az') next.sort((a,b) => String(a.title).localeCompare(String(b.title)));
      else {
        next.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        return curated ? applyMarketingSlots(next) : next;
      }
      return next;
    };

    const renderRow = (beat) => {
      const isSold = beat.status === 'sold';
      const isUnavailable = beat.status && beat.status !== 'available';
      const statusLabel = isSold ? 'Licencia Exclusive vendida' : (isUnavailable ? 'No disponible' : 'Disponible');
      const statusClass = isSold ? 'badge--status-sold' : (isUnavailable ? 'badge--status-unavailable' : 'badge--status-available');
      const hasPreview = Boolean(beat.preview);
      const detailHref = beatUrl(beat);
      const similarHref = similarBeatsHref(beat);
      const beatIndex = state.beats.findIndex(b => b.id === beat.id);
      const detailMeta = `${beat.bpm} BPM · ${esc(beat.key)}${beat.genre ? ` · ${esc(beat.genre)}` : ''}`;
      const tags = [...(beat.tags||[]), ...(beat.moods||[])].slice(0,5)
        .map(t => '<span class="tag">' + esc(t) + '</span>').join('');
      const coverOverlay = (!isUnavailable && hasPreview) ? `
            <button class="cover-play" type="button" data-index="${beatIndex}" data-preview="${assetUrl(beat.preview)}" data-title="${esc(beat.title)}" data-meta="${beat.bpm} BPM - ${esc(beat.key)}" data-cover="${assetUrl(beat.cover)}" aria-label="Reproducir ${esc(beat.title)}">
              <span class="cover-play__icon">${COVER_PLAY_SVG}</span>
              <span class="wave wave--cover" aria-hidden="true"><span></span><span></span><span></span></span>
            </button>
          ` : '';
      const availability = isSold
        ? '<div class="beat-availability beat-availability--sold"><span class="badge badge--status-sold">Vendido</span><span class="beat-availability__note">Licencia Exclusive vendida</span></div>'
        : `<div class="badge ${statusClass}">${statusLabel}</div>`;
      const mobilePlay = hasPreview && !isUnavailable ? `
        <button class="beat-row__mini-action beat-row__mini-action--play" type="button" data-mobile-play="${beatIndex}" aria-label="Reproducir ${esc(beat.title)}">
          <span class="beat-row__mini-action-icon">${COVER_PLAY_SVG}</span>
        </button>
      ` : '';
      const mobileLicense = !isUnavailable ? `
        <a class="beat-row__mini-action beat-row__mini-action--license" href="${detailHref}" aria-label="Ver licencias de ${esc(beat.title)}">
          <span class="beat-row__mini-action-icon">${CART_ICON}</span>
        </a>
      ` : '';
      const freeDownload = allowsFreeDownload(beat) ? `<button class="btn btn--quiet btn--sm" type="button" data-free-download data-beat-id="${beat.id}" data-free-source="catalog">Descargar gratis</button>` : '';
      const mobileFreeDownload = freeDownload ? `<div class="beat-row__mobile-download">${freeDownload}</div>` : '';
      const mobileFooter = isSold
        ? `<div class="beat-row__mobile-footer beat-row__mobile-footer--sold"><div class="beat-row__mobile-buttons"><a class="btn btn--ghost btn--sm" href="${detailHref}">Ver beat</a><a class="btn btn--ghost btn--sm" href="${similarHref}">Ver similares</a></div></div>`
        : `<div class="beat-row__mobile-footer"><div class="beat-price">Desde ${fmtEUR(beat.prices.basic)}</div><div class="beat-row__mobile-buttons"><a class="btn btn--primary btn--sm" href="${detailHref}">Ver beat</a><button class="btn btn--ghost btn--sm" data-add data-beat-id="${beat.id}" data-slug="${beat.slug}" data-title="${esc(beat.title)}" data-license="basic" data-price="${beat.prices.basic}" ${isUnavailable ? 'disabled' : ''}>Basic · ${fmtEUR(beat.prices.basic)}</button></div>${mobileFreeDownload}</div>`;
      const desktopActions = isSold
        ? `<a class="btn btn--ghost btn--sm" href="${detailHref}">Ver beat</a><a class="btn btn--ghost btn--sm" href="${similarHref}">Ver similares</a><span class="beat-action-spacer" aria-hidden="true"></span>`
        : `<a class="btn btn--ghost btn--sm" href="${detailHref}">Ver beat</a>${!isUnavailable ? `<details class="quick-license"><summary class="btn btn--primary btn--sm">Licencias</summary><div class="quick-license__menu"><button type="button" data-add data-beat-id="${beat.id}" data-slug="${beat.slug}" data-title="${esc(beat.title)}" data-license="basic" data-price="${beat.prices.basic}">Basic · ${fmtEUR(beat.prices.basic)}</button><button type="button" data-add data-beat-id="${beat.id}" data-slug="${beat.slug}" data-title="${esc(beat.title)}" data-license="premium" data-price="${beat.prices.premium}">Premium · ${fmtEUR(beat.prices.premium)}</button><a href="#contacto" data-direct-email data-email-subject="Consulta Exclusive - ${esc(beat.title)}">Exclusive · consultar</a></div></details>` : `<a class="btn btn--ghost btn--sm" href="${similarHref}">Ver similares</a>`}${freeDownload || '<span class="beat-action-spacer" aria-hidden="true"></span>'}`;
      return `
        <article class="beat-row ${isUnavailable ? 'is-unavailable' : ''}${isSold ? ' is-sold' : ''}">
          <div class="beat-row__mobile-summary">
            <button class="beat-row__mobile-toggle" type="button" data-mobile-toggle="${beatIndex}" aria-expanded="false" aria-controls="beatMobilePanel-${beat.id}">
              <div class="beat-row__mobile-cover">
                <img src="${assetUrl(beat.cover)}" alt="Cover ${esc(beat.title)}" />
              </div>
              <div class="beat-row__mobile-copy">
                <div class="beat-row__mobile-status">${availability}</div>
                <div class="beat-row__mobile-title">${esc(beat.title)}</div>
                <div class="beat-row__mobile-meta">${beat.bpm} BPM · ${esc(beat.key)}</div>
              </div>
              <span class="beat-row__mobile-chevron" aria-hidden="true">${CHEVRON_DOWN_ICON}</span>
            </button>
            <div class="beat-row__mobile-actions">
              ${mobilePlay}
              ${mobileLicense}
            </div>
          </div>
          <div class="beat-row__mobile-panel" id="beatMobilePanel-${beat.id}" hidden>
            <div class="beat-row__mobile-card">
              <div class="beat-row__mobile-hero">
                <img src="${assetUrl(beat.cover)}" alt="Cover ${esc(beat.title)}" />
              </div>
              <div class="beat-row__mobile-body">
                ${availability}
                <div class="beat-title">${esc(beat.title)}</div>
                <div class="beat-meta">
                  <span>${beat.bpm} BPM</span>
                  <span>${esc(beat.key)}</span>
                  <span>${esc(beat.genre)}</span>
                </div>
                <div class="beat-tags">${tags}</div>
                ${mobileFooter}
              </div>
            </div>
          </div>
          <div class="beat-row__desktop">
            <div class="beat-cover">
              <img src="${assetUrl(beat.cover)}" alt="Cover ${esc(beat.title)}" />
              ${coverOverlay}
            </div>
            <div class="beat-info">
              ${availability}
              <div class="beat-title">${esc(beat.title)}</div>
              <div class="beat-meta">
                <span>${detailMeta}</span>
              </div>
              <div class="beat-tags">${tags}</div>
            </div>
            <div class="beat-actions">
              ${isSold ? '<div class="beat-price beat-price--placeholder" aria-hidden="true"></div>' : `<div class="beat-price">Desde ${fmtEUR(beat.prices.basic)}</div>`}
              <div class="beat-buttons">
                ${desktopActions}
              </div>
            </div>
          </div>
          <a class="beat-row__hit" href="${detailHref}" aria-label="Abrir página de ${esc(beat.title)}"></a>
        </article>
      `;
    };

    const render = () => {
      const q = search ? search.value : '';
      const min = !bpmMinEl || bpmMinEl.value === '' ? NaN : Number(bpmMinEl.value);
      const max = !bpmMaxEl || bpmMaxEl.value === '' ? NaN : Number(bpmMaxEl.value);
      const genre = genreEl ? genreEl.value : '';
      const sort = sortEl ? sortEl.value : 'latest';

      const parsed = parseSearch(q);
      const excludedSlug = new URLSearchParams(window.location.search).get('exclude');
      const filtered = state.beats
        .map((beat) => ({ beat, score: scoreBeat(beat, parsed) }))
        .filter((entry) => entry.beat.slug !== excludedSlug && entry.score > 0 && matchesBpm(entry.beat, min, max) && matchesGenre(entry.beat, genre));

      const sorted = parsed.normalized
        ? filtered.sort((a, b) => (a.beat.status === 'available' ? 0 : 1) - (b.beat.status === 'available' ? 0 : 1) || b.score - a.score || new Date(b.beat.createdAt || 0) - new Date(a.beat.createdAt || 0)).map((entry) => entry.beat)
        : sortBeats(filtered.map((entry) => entry.beat), sort, !genre && !excludedSlug && !Number.isFinite(min) && !Number.isFinite(max));
      list.innerHTML = sorted.map(renderRow).join('');
      empty.classList.toggle('hidden', sorted.length !== 0);
      if(resultCount) resultCount.textContent = `${sorted.length} beat${sorted.length === 1 ? '' : 's'}`;
      if(searchStatus) searchStatus.textContent = parsed.normalized ? `${sorted.length} resultados para ${q}` : `${sorted.length} beats en catálogo`;
      if(search) search.setAttribute('aria-expanded', parsed.normalized && sorted.length ? 'true' : 'false');
      if(searchClear) searchClear.hidden = !parsed.normalized;
      if(universalResults){
        const artistHits = sorted
          .map(artistFromBeat)
          .filter((artist) => artist && (normalizeSearch(artist).includes(parsed.normalized) || parsed.terms.some((term) => normalizeSearch(artist).includes(term))));
        const artists = [...new Set(artistHits)].slice(0, 4);
        const genreHits = genres.filter((candidate) => normalizeSearch(candidate).includes(parsed.normalized) || parsed.terms.some((term) => normalizeSearch(candidate).includes(term))).slice(0, 4);
        const beatHits = sorted.slice(0, 5);
        universalResults.hidden = !parsed.normalized;
        universalResults.innerHTML = parsed.normalized ? `
          <div class="universal-results__group"><div class="universal-results__label">Beats</div>${beatHits.length ? beatHits.map((beat) => `
            <a class="universal-results__item" role="option" href="${beatUrl(beat)}">
              <img src="${assetUrl(beat.cover)}" alt="" loading="lazy" />
              <span><strong>${esc(beat.title)}</strong><small>${beat.bpm} BPM · ${esc(beat.key)} · ${esc(beat.genre)}</small></span>
            </a>`).join('') : '<p class="universal-results__empty">No encontramos ese beat. Prueba por artista, BPM o género.</p>'}</div>
          ${genreHits.length ? `<div class="universal-results__group"><div class="universal-results__label">Géneros</div>${genreHits.map((g) => `<a class="universal-results__pill" href="./generos/${normalizeSearch(g).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}/">${esc(g)}</a>`).join('')}</div>` : ''}
          ${artists.length ? `<div class="universal-results__group"><div class="universal-results__label">Artistas / type beats</div>${artists.map((artist) => `<a class="universal-results__pill" href="./type-beats/${normalizeSearch(artist).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}/">${esc(artist)}</a>`).join('')}</div>` : ''}
        ` : '';
        qsa('.universal-results__item', universalResults).forEach((item, index, items) => {
          item.addEventListener('keydown', (event) => {
            if(event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
          });
        });
      }

      const collapseMobileRows = (exceptId = '') => {
        qsa('.beat-row__mobile-toggle', list).forEach((toggleBtn) => {
          const panelId = toggleBtn.getAttribute('aria-controls') || '';
          if(panelId === exceptId) return;
          toggleBtn.setAttribute('aria-expanded', 'false');
          const row = toggleBtn.closest('.beat-row');
          if(row) row.classList.remove('is-expanded');
          const panel = panelId ? qs(`#${panelId}`) : null;
          if(panel) panel.hidden = true;
          const chevron = qs('.beat-row__mobile-chevron', toggleBtn);
          if(chevron) chevron.innerHTML = CHEVRON_DOWN_ICON;
        });
      };

      qsa('.beat-row__mobile-toggle', list).forEach((toggleBtn) => {
        toggleBtn.addEventListener('click', () => {
          const panelId = toggleBtn.getAttribute('aria-controls') || '';
          const panel = panelId ? qs(`#${panelId}`) : null;
          if(!panel) return;
          const nextExpanded = toggleBtn.getAttribute('aria-expanded') !== 'true';
          collapseMobileRows(nextExpanded ? panelId : '');
          toggleBtn.setAttribute('aria-expanded', String(nextExpanded));
          panel.hidden = !nextExpanded;
          const row = toggleBtn.closest('.beat-row');
          if(row) row.classList.toggle('is-expanded', nextExpanded);
          const chevron = qs('.beat-row__mobile-chevron', toggleBtn);
          if(chevron) chevron.innerHTML = nextExpanded ? CHEVRON_UP_ICON : CHEVRON_DOWN_ICON;
        });
      });

      qsa('.cover-play[data-index]', list).forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          const idx = Number(btn.dataset.index);
          const beat = state.beats[idx];
          if(!beat || beat.status !== 'available' || !beat.preview) return;
          if(current === assetUrl(beat.preview)){
            toggle(assetUrl(beat.preview));
            return;
          }
          playBeatByIndex(idx);
        });
      });
      qsa('[data-mobile-play]', list).forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const idx = Number(btn.dataset.mobilePlay);
          const beat = state.beats[idx];
          if(!beat || beat.status !== 'available' || !beat.preview) return;
          if(current === assetUrl(beat.preview)){
            toggle(assetUrl(beat.preview));
            return;
          }
          playBeatByIndex(idx);
        });
      });

      qsa('[data-add]', list).forEach(btn => {
        btn.addEventListener('click', () => {
          Cart.add({
            beatId: btn.dataset.beatId,
            slug: btn.dataset.slug,
            title: btn.dataset.title,
            license: btn.dataset.license,
            price: Number(btn.dataset.price),
            qty: 1
          });
        });
      });
      updateCoverIcons();
    };

    const latestBeat = state.beats.reduce((acc, beat) => {
      if(!acc) return beat;
      const accDate = new Date(acc.createdAt || 0).getTime();
      const beatDate = new Date(beat.createdAt || 0).getTime();
      return beatDate > accDate ? beat : acc;
    }, null);
    if(latestBeat && heroHighlightImg){
      heroHighlightImg.src = assetUrl(latestBeat.cover, './assets/placeholder.svg');
      heroHighlightImg.alt = latestBeat.title ? 'Cover ' + latestBeat.title : 'Cover';
      if(heroHighlightTitle) heroHighlightTitle.textContent = latestBeat.title || 'Último lanzamiento';
      if(heroHighlightMeta) heroHighlightMeta.textContent = `${latestBeat.genre || 'Beat'} · ${latestBeat.bpm || '-'} BPM`;
      if(heroHighlightLink){
        heroHighlightLink.href = beatUrl(latestBeat);
        heroHighlightLink.setAttribute('aria-label', `Ver licencias de ${latestBeat.title || 'beat destacado'}`);
      }
    }

    const initialQ = new URLSearchParams(window.location.search).get('q');
    if(search && initialQ) search.value = initialQ;
    render();
    [search, bpmMinEl, bpmMaxEl, genreEl, sortEl].filter(Boolean).forEach(el => {
      el.addEventListener('input', () => {
        render();
        if(el === search){
          const url = new URL(window.location.href);
          if(search.value.trim()) url.searchParams.set('q', search.value.trim());
          else url.searchParams.delete('q');
          window.history.replaceState({}, '', url);
        }
      });
      el.addEventListener('change', render);
    });
    if(searchClear && search){
      searchClear.addEventListener('click', () => {
        search.value = '';
        const url = new URL(window.location.href);
        url.searchParams.delete('q');
        window.history.replaceState({}, '', url);
        render();
        search.focus();
      });
    }
    if(search){
      search.addEventListener('keydown', (event) => {
        if(event.key === 'Escape'){
          search.value = '';
          if(universalResults) universalResults.hidden = true;
          render();
        }
        if(event.key === 'Enter'){
          const parsed = parseSearch(search.value);
          const hits = state.beats.map((beat) => ({ beat, score: scoreBeat(beat, parsed) })).filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
          if(hits.length === 1 || hits[0]?.score >= 500){
            event.preventDefault();
            window.location.href = beatUrl(hits[0].beat);
          }
        }
        if(event.key === 'ArrowDown'){
          const firstResult = qs('.universal-results__item', universalResults);
          if(firstResult){ event.preventDefault(); firstResult.focus(); }
        }
      });
    }

    const servicesHome = qs('#servicesGridHome');
    if(servicesHome){
      servicesHome.innerHTML = state.services.map(s => {
        const highlight = s.highlight ? ' highlight' : '';
        const flag = s.highlight ? '<div class="license-flag">Servicio recomendado</div>' : '';
        return `
          <article class="service-card${highlight}">
            <div class="service-card__top"><div class="beat-title">${esc(s.name)}</div>${flag}</div>
            <p>${esc(s.summary || '')}</p>
            <div class="license-price">${esc(s.priceLabel)}</div>
            <a class="btn btn--ghost btn--sm" href="./servicios/${esc(s.slug)}/">Conocer servicio</a>
          </article>
        `;
      }).join('');
    }
  };

  const serviceCard = (s) => {
    const highlight = s.highlight ? ' highlight' : '';
    const flag = s.highlight ? '<div class="license-flag">Servicio recomendado</div>' : '';
    return `
      <article class="service-card${highlight}">
        <div class="service-card__top"><div class="beat-title">${esc(s.name)}</div>${flag}</div>
        <p>${esc(s.summary || '')}</p>
        <div class="license-price">${esc(s.priceLabel)}</div>
        <a class="btn btn--ghost btn--sm" href="./servicios/${esc(s.slug)}/">Conocer servicio</a>
      </article>
    `;
  };

  const openLicenseInquiry = (beat, selected, trigger) => {
    const subject = `Consulta de licencia - ${beat.title}`;
    const dialog = document.createElement('dialog');
    if(typeof dialog.showModal !== 'function'){
      window.location.href = contactMailto(subject);
      return;
    }
    dialog.className = 'card license-inquiry';
    dialog.setAttribute('aria-labelledby', 'licenseInquiryTitle');
    dialog.innerHTML = `
      <button class="btn btn--ghost btn--sm license-inquiry__close" type="button" aria-label="Cerrar consulta">Cerrar</button>
      <h2 id="licenseInquiryTitle">Consultar licencia</h2>
      <p>${esc(beat.title)}</p>
      <form method="post">
        <label for="inquiryLicense">Licencia</label>
        <select id="inquiryLicense" name="licenseId">${state.licenses.map((license) =>
          `<option value="${esc(license.id)}"${license.id === selected ? ' selected' : ''}>${esc(license.name)}</option>`
        ).join('')}</select>
        <label for="inquiryEmail">Tu correo electrónico</label>
        <input id="inquiryEmail" class="input" type="email" name="email" autocomplete="email" maxlength="254" required />
        <label for="inquiryMessage">Mensaje (opcional)</label>
        <textarea id="inquiryMessage" class="input" name="message" maxlength="1000"></textarea>
        <div hidden><input type="text" name="website" tabindex="-1" autocomplete="off" /></div>
        <button class="btn btn--primary" type="submit">Enviar consulta</button>
      </form>
      <p role="status" tabindex="-1"></p>
      <a href="${esc(contactMailto(subject))}">Escribir directamente por email</a>`;
    const form = qs('form', dialog);
    const feedback = qs('[role="status"]', dialog);
    const send = qs('[type="submit"]', form);
    qs('.license-inquiry__close', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => {
      dialog.remove();
      if(trigger.isConnected) trigger.focus();
    }, { once: true });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if(send.disabled) return;
      send.disabled = true;
      send.textContent = 'Enviando…';
      feedback.textContent = '';
      try {
        const response = await fetchWithTimeout(apiUrl('/api/license-inquiries'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ beatId: beat.id, ...Object.fromEntries(new FormData(form)) })
        }, 80000);
        const result = await response.json();
        if(!response.ok || !result.ok) throw new Error(result.error || '');
        form.hidden = true;
        feedback.textContent = 'Consulta enviada. Te responderemos por email.';
        feedback.focus();
      } catch(error) {
        feedback.textContent = error.message && error.name === 'Error' ? error.message :
          'No se pudo enviar la consulta. Inténtalo otra vez o escríbenos directamente.';
      } finally {
        send.disabled = false;
        send.textContent = 'Enviar consulta';
      }
    });
    document.body.append(dialog);
    dialog.showModal();
  };

  const initBeatPage = () => {
    const urlSlug = new URLSearchParams(window.location.search).get('beat');
    const pathSlug = decodeURIComponent((window.location.pathname.match(/\/beats\/([^/]+)/) || [])[1] || '');
    const slug = urlSlug || document.body.dataset.beatSlug || pathSlug;
    const beatIndex = state.beats.findIndex(b => b.slug === slug);
    const beat = state.beats[beatIndex];
    if(!beat) return;
    const beatUnavailable = beat.status && beat.status !== 'available';

    const beatTitle = qs('#beatTitle');
    const beatMeta = qs('#beatMeta');
    const coverImg = qs('#coverImg');
    const tagRow = qs('#tagRow');
    const previewBtn = qs('#previewBtn');
    const coverPlayBtn = qs('#beatCoverPlay');
    const youtubeBtn = qs('#youtubeBtn');
    const licenseWrap = qs('#licenseOptions');
    const addBtn = qs('#addToCartBtn');
    const freeDownloadBtn = qs('#freeDownloadBtn');
    if(!beatTitle || !beatMeta || !coverImg || !tagRow || !licenseWrap || !addBtn) return;

    trackEvent('view_beat', { beatId: beat.id, slug: beat.slug, artista: (beat.tags || [])[0], genero: beat.genre, source: 'product' });
    beatTitle.textContent = beat.title;
    beatMeta.textContent = beat.bpm + ' BPM - ' + beat.key + ' - ' + beat.genre;
    coverImg.src = assetUrl(beat.cover);
    coverImg.alt = 'Cover ' + beat.title;
    if(previewBtn) previewBtn.setAttribute('aria-label', 'Reproducir ' + beat.title);
    if(youtubeBtn && beat.status === 'available' && beat.youtubeUrl){
      youtubeBtn.href = beat.youtubeUrl;
      youtubeBtn.hidden = false;
      youtubeBtn.setAttribute('aria-label', `Ver ${beat.title} en YouTube`);
    }else if(youtubeBtn){
      youtubeBtn.hidden = true;
    }
    if(freeDownloadBtn){
      const canDownload = allowsFreeDownload(beat);
      freeDownloadBtn.hidden = !canDownload;
      if(canDownload){
        freeDownloadBtn.dataset.freeDownload = '';
        freeDownloadBtn.dataset.beatId = beat.id;
        freeDownloadBtn.dataset.freeSource = 'product';
      }else{
        delete freeDownloadBtn.dataset.freeDownload;
        delete freeDownloadBtn.dataset.beatId;
        delete freeDownloadBtn.dataset.freeSource;
      }
    }

    const tags = [...(beat.tags||[]), ...(beat.moods||[])];
    tagRow.innerHTML = tags.map(t => '<span class="tag">' + esc(t) + '</span>').join('');

    if(beat.status === 'available' && beat.preview){
      if(previewBtn){
        previewButton = previewBtn;
        previewButtonTarget = assetUrl(beat.preview);
        updatePreviewButton();
        previewBtn.addEventListener('click', () => {
          if(current === assetUrl(beat.preview)){
            toggle(assetUrl(beat.preview));
            return;
          }
          playBeatByIndex(beatIndex);
        });
      }
      if(coverPlayBtn){
        coverPlayBtn.dataset.preview = assetUrl(beat.preview);
        coverPlayBtn.addEventListener('click', () => {
          if(current === assetUrl(beat.preview)){
            toggle(assetUrl(beat.preview));
            return;
          }
          playBeatByIndex(beatIndex);
        });
      }
      updateCoverIcons();
    }else{
      if(previewBtn){
        previewBtn.setAttribute('disabled', 'true');
        previewBtn.textContent = 'Preview no disponible';
      }
      if(coverPlayBtn){
        coverPlayBtn.setAttribute('disabled', 'true');
        coverPlayBtn.removeAttribute('data-preview');
      }
      previewButton = null;
      previewButtonTarget = null;
    }

    licenseWrap.innerHTML = state.licenses.map(l => {
      const highlight = l.highlight ? ' highlight' : '';
      const isActive = l.id === 'basic';
      const active = isActive ? ' active' : '';
      const priceLabel = l.priceLabel || fmtEUR(l.price);
      const features = licenseShortIncludes(l, 4).map(item => `<span class="license-card__feature">${esc(item)}</span>`).join('');
      const flag = l.highlight ? '<div class="license-flag">Recomendada</div>' : '';
      return `
        <article class="license-card license-card--beat${highlight}${active}" data-license="${l.id}" role="button" tabindex="0" aria-pressed="${isActive ? 'true' : 'false'}">
          <div class="license-card__top">
            <div>
              <div class="license-title">${esc(l.name)}</div>
              <p class="license-card__hint">${esc(licenseHint(l.id))}</p>
            </div>
            ${flag}
          </div>
          <div class="license-card__features">${features}</div>
          <div class="license-price">${esc(priceLabel)}</div>
        </article>
      `;
    }).join('');

    let selected = 'basic';
    const updateAdd = () => {
      if(beatUnavailable){
        addBtn.disabled = true;
        addBtn.textContent = beat.status === 'sold' ? 'Licencia Exclusive vendida' : 'No disponible';
        return;
      }
      const lic = state.licenses.find(l => l.id === selected);
      if(!lic) return;
      const priceLabel = lic.priceLabel || fmtEUR(beat.prices[selected]);
      if(lic.id === 'exclusive'){
        addBtn.textContent = `Consultar Exclusive · ${lic.priceLabel || `Desde ${fmtEUR(lic.price)}`}`;
      }else{
        addBtn.textContent = `Añadir ${lic.name} · ${fmtEUR(beat.prices[selected])}`;
      }
    };
    updateAdd();

    const selectLicenseCard = (card) => {
      qsa('#licenseOptions .license-card').forEach(c => {
        c.classList.remove('active');
        c.setAttribute('aria-pressed', 'false');
      });
      card.classList.add('active');
      card.setAttribute('aria-pressed', 'true');
      selected = card.dataset.license;
      trackEvent('select_license', { beatId: beat.id, slug: beat.slug, licencia: selected, precio: beat.prices?.[selected], source: 'product' });
      updateAdd();
    };

    qsa('#licenseOptions .license-card').forEach(card => {
      card.addEventListener('click', () => selectLicenseCard(card));
      card.addEventListener('keydown', (event) => {
        if(event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        selectLicenseCard(card);
      });
    });

    const inquiryLink = qs('[data-beat-inquiry]');
    if(inquiryLink) inquiryLink.href = contactMailto(`Consulta de licencia - ${beat.title}`);
    if(inquiryLink && !beatUnavailable){
      inquiryLink.addEventListener('click', (event) => {
        event.preventDefault();
        openLicenseInquiry(beat, selected, inquiryLink);
      });
    }
    addBtn.addEventListener('click', () => {
      if(beatUnavailable) return;
      if(selected === 'exclusive'){
        openLicenseInquiry(beat, selected, addBtn);
        return;
      }
      Cart.add({
        beatId: beat.id,
        slug: beat.slug,
        title: beat.title,
        license: selected,
        price: beat.prices[selected],
        qty: 1
      });
    });
  };

  const initLicensesPage = () => {
    const licGrid = qs('#licensesGrid');
    const servGrid = qs('#servicesGrid');
    if(!licGrid || !servGrid) return;

    licGrid.innerHTML = state.licenses.map(l => {
      const highlight = l.highlight ? ' highlight' : '';
      const priceLabel = l.priceLabel || fmtEUR(l.price);
      const flag = l.highlight ? '<div class="license-flag">Recomendada</div>' : '';
      const features = licenseShortIncludes(l, 6).map(i => `<li><span class="comparison-mark" aria-hidden="true">✓</span><span>${esc(i)}</span></li>`).join('');
      const action = l.id === 'exclusive'
        ? '<a class="btn btn--ghost btn--sm" href="#contacto" data-direct-email data-email-subject="Licencia Exclusive">Consultar</a>'
        : `<a class="btn btn--primary btn--sm" href="./index.html#catalogo">Elegir ${esc(l.name)}</a>`;
      return `
        <article class="license-card license-card--choice${highlight}">
          <div class="license-card__top">
            <div>
              <div class="beat-title">${esc(l.name)}</div>
              <p class="license-card__hint">${esc(licenseHint(l.id))}</p>
            </div>
            ${flag}
          </div>
          <div class="license-price">${esc(priceLabel)}</div>
          <ul class="license-choice-list">${features}</ul>
          ${action}
        </article>
      `;
    }).join('');

    servGrid.innerHTML = state.services.map(serviceCard).join('');

  };

  const renderCartItem = (item, idx) => {
    const hasDiscount = Number(item.discountAmount || 0) > 0;
    const beat = state.beats.find((candidate) => (
      candidate.id === item.beatId ||
      candidate.slug === item.slug ||
      candidate.title === item.title
    ));
    const coverSrc = beat ? assetUrl(beat.cover, './assets/placeholder.svg') : './assets/placeholder.svg';
    const license = state.licenses.find((candidate) => candidate.id === item.license);
    const includes = licenseShortIncludes(license, 4).map((include) => `<span>${esc(include)}</span>`).join('');
    const priceMeta = hasDiscount
      ? `<div class="cart-item__notes">Antes ${fmtEUR(item.basePrice)} · Ahorro ${fmtEUR(item.discountAmount)}</div>`
      : `<div class="cart-item__notes">Precio ${fmtEUR(item.basePrice)}</div>`;

    return `
      <article class="cart-item">
        <div class="cart-item__thumb">
          <img src="${coverSrc}" alt="Cover ${esc(item.title)}" loading="lazy" />
        </div>
        <div class="cart-item__main">
          <div class="cart-item__title">${esc(item.title)}</div>
          <div class="cart-item__meta">${esc(licenseName(item.license))}</div>
          ${includes ? `<div class="cart-item__includes">${includes}</div>` : ''}
          ${priceMeta}
        </div>
        <div class="cart-item__side">
          <div class="cart-item__price">${fmtEUR(item.finalPrice)}</div>
          <button class="cart-item__remove" type="button" data-remove="${idx}">Eliminar</button>
        </div>
      </article>
    `;
  };

  const initCartPage = () => {
    const listEl = qs('#cartList');
    const emptyEl = qs('#cartEmpty');
    const subtotalEl = qs('#cartSubtotal');
    const discountEl = qs('#cartDiscount');
    const totalEl = qs('#cartTotal');
    const clearBtn = qs('#clearBtn');
    const checkoutBtn = qs('#checkoutBtn');
    const form = qs('#bankCheckoutForm');
    const receipt = qs('#bankCheckoutReceipt');
    const errorEl = qs('#checkoutError');
    if(!listEl || !emptyEl || !subtotalEl || !discountEl || !totalEl || !clearBtn || !checkoutBtn || !form || !receipt || !errorEl) return;
    const supportLinks = qsa('[data-support-link]');
    supportLinks.forEach(link => { link.href = contactMailto('Ayuda con mi compra'); });
    qsa('[data-payment-help]').forEach((paymentHelp) => {
      const copySupport = qs('[data-copy-support]', paymentHelp);
      qs('[data-bizum-link]', paymentHelp).href = contactMailto('Consulta sobre Bizum');
      copySupport.hidden = false;
      copySupport.addEventListener('click', async () => {
        const status = qs('[role="status"]', paymentHelp);
        try {
          await navigator.clipboard.writeText(contactEmail());
          status.textContent = 'Correo copiado.';
        } catch {
          status.textContent = contactEmail();
        }
      });
    });
    let submitting = false;
    let completed = false;
    const checkoutRequests = new Map();

    const render = () => {
      const cart = Cart.get();
      const pricing = getCartPricing(cart);
      form.classList.toggle('hidden', completed || cart.length === 0);
      emptyEl.classList.toggle('hidden', completed || cart.length !== 0);
      if(cart.length === 0){
        listEl.innerHTML = '';
        subtotalEl.textContent = '-';
        discountEl.textContent = '-';
        totalEl.textContent = '-';
        return;
      }

      listEl.innerHTML = pricing.items.map((item, idx) => renderCartItem(item, idx)).join('');
      subtotalEl.textContent = fmtEUR(pricing.subtotal);
      discountEl.textContent = pricing.discount > 0 ? `- ${fmtEUR(pricing.discount)}` : fmtEUR(0);
      totalEl.textContent = fmtEUR(pricing.total);
      checkoutBtn.textContent = 'Comprar por transferencia';
      qsa('[data-remove]', listEl).forEach(btn => btn.addEventListener('click', () => Cart.remove(Number(btn.dataset.remove))));
    };

    render();
    document.addEventListener('cart:update', render);
    registerCleanup(() => document.removeEventListener('cart:update', render));

    clearBtn.addEventListener('click', () => Cart.clear());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const cart = Cart.get();
      if(submitting || completed || cart.length === 0 || !form.reportValidity()) return;
      submitting = true;
      checkoutBtn.disabled = true;
      clearBtn.disabled = true;
      errorEl.textContent = '';
      try{
        const fields = new FormData(form);
        const payload = {
          name: fields.get('name').trim(),
          email: fields.get('email').trim(),
          artistName: fields.get('artistName').trim(),
          instagram: fields.get('instagram').trim(),
          notes: fields.get('notes').trim(),
          items: cart.map(({ beatId, slug, license }) => ({ beatId, slug, license }))
        };
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
        const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
        const storageKey = `arikara_bank_checkout_${fingerprint}`;
        try {
          const previous = sessionStorage.getItem(storageKey);
          if(previous) checkoutRequests.set(fingerprint, previous);
        } catch {}
        if(!checkoutRequests.has(fingerprint)){
          const bytes = crypto.getRandomValues(new Uint8Array(16));
          checkoutRequests.set(fingerprint, Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(''));
          try { sessionStorage.setItem(storageKey, checkoutRequests.get(fingerprint)); } catch {}
        }
        const pricing = getCartPricing(cart);
        trackEvent('begin_checkout', { total: pricing.total, currency: 'EUR', items: cart.length, source: 'cart' });
        const res = await withRetry(() => fetchWithTimeout(apiUrl('/api/checkout'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, requestId: checkoutRequests.get(fingerprint) })
        }, 95000), 1, 1500);
        const data = await res.json();
        if(res.ok && data?.orderId && data.iban){
          completed = true;
          receipt.innerHTML = `
            <h2 id="bankReceiptTitle">Pedido recibido</h2>
            <p>Pendiente de transferencia bancaria</p>
            <p><strong>Beneficiario</strong><br>${esc(data.beneficiary)}</p>
            <p><strong>IBAN</strong><br>${esc(data.iban)}</p>
            ${data.bic ? `<p><strong>BIC/SWIFT</strong><br>${esc(data.bic)}</p>` : ''}
            <p><strong>Importe exacto</strong><br>${fmtEUR(data.total)}</p>
            <p><strong>Concepto obligatorio</strong><br>${esc(data.orderId)}</p>
            <p>Si tu banco te da la opción, elige transferencia inmediata.</p>
            <p>${data.emailSent ? 'Te hemos enviado las instrucciones por correo.' : 'Guarda estas instrucciones. El correo de confirmación no se ha podido enviar.'}</p>
            <p>Puedes enviar el justificante de tu banco a <a href="mailto:arikarabeats@gmail.com">arikarabeats@gmail.com</a>. Enviaremos el material cuando comprobemos el abono.</p>`;
          receipt.classList.remove('hidden');
          supportLinks.forEach(link => { link.href = contactMailto(`Ayuda con mi compra · ${data.orderId}`); });
          if(JSON.stringify(Cart.get()) === JSON.stringify(cart)) Cart.clear();
          try { sessionStorage.removeItem(storageKey); } catch {}
          render();
          receipt.focus();
          return;
        }
        if(data?.error === 'Uno de los beats del carrito ya no existe.' || data?.error === 'Carrito inválido'){
          Cart.get();
          document.dispatchEvent(new Event('cart:update'));
          return;
        }
        errorEl.textContent = data?.error || 'No se pudo registrar el pedido.';
      }catch(err){
        errorEl.textContent = 'No se ha podido conectar. Inténtalo de nuevo desde este formulario.';
      }finally{
        submitting = false;
        checkoutBtn.disabled = false;
        clearBtn.disabled = false;
      }
    });
  };

  const initSuccessPage = (token) => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id') || '';
    const orderIdFromUrl = params.get('order_id') || '';
    const storedOrderId = orderIdFromUrl || localStorage.getItem(LAST_ORDER_KEY) || '';
    let orderId = sessionId ? orderIdFromUrl : storedOrderId;
    const MAX_SUCCESS_RETRIES = 8;

    const titleEl = qs('#successTitle');
    const leadEl = qs('#successLead');
    const statusEl = qs('#successStatus');
    const orderIdEl = qs('#successOrderId');
    const orderDateEl = qs('#successOrderDate');
    const customerEl = qs('#successCustomer');
    const totalEl = qs('#successTotal');
    const itemsEl = qs('#successItems');
    if(!titleEl || !leadEl || !statusEl || !orderIdEl || !orderDateEl || !customerEl || !totalEl || !itemsEl) return;

    const isActiveToken = () => token === pageRequestToken;
    const trackPurchaseOnce = (order) => {
      if(order?.status !== 'paid_pending_delivery' || !order.id) return;
      const key = `arikara_purchase_${order.id}`;
      if(sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
      trackEvent('purchase', { orderId: order.id, total: order.total, currency: 'EUR', items: (order.items || []).length, source: 'success' });
    };
    const renderSummary = (order) => {
      if(!order || !isActiveToken()) return;
      const paid = order.status === 'paid_pending_delivery';
      titleEl.textContent = paid ? 'Pago confirmado' : 'Pago recibido';
      if(paid){
        leadEl.textContent = 'Nuestro equipo enviará todo el material y la licencia por email una vez revise tu pedido.';
      }else{
        leadEl.textContent = 'Hemos recibido tu compra y estamos terminando de preparar el pedido para enviártelo por email.';
      }
      statusEl.textContent = customerOrderStatus(order);
      orderIdEl.textContent = order.id || '-';
      orderDateEl.textContent = order.createdAt ? new Date(order.createdAt).toLocaleString('es-ES') : '-';
      customerEl.textContent = order.customer?.email || '-';
      totalEl.textContent = fmtEUR(order.total || 0);
      itemsEl.innerHTML = (order.items || []).map(item => `
        <div class="card" style="padding:16px;border-radius:20px;">
          <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;">
            <div>
              <div class="beat-title">${esc(item.beatTitleSnapshot)}</div>
              <div class="beat-meta">${esc(licenseName(item.licenseType))}</div>
            </div>
            <div class="beat-title">${fmtEUR(item.unitPriceSnapshot)}</div>
          </div>
        </div>
      `).join('');
      trackPurchaseOnce(order);
    };

    const chooseBestOrder = (primary, secondary) => {
      if(!primary) return secondary || null;
      if(!secondary) return primary;
      if(primary.status === 'paid_pending_delivery' && secondary.status !== 'paid_pending_delivery') return primary;
      if(secondary.status === 'paid_pending_delivery' && primary.status !== 'paid_pending_delivery') return secondary;
      const primaryScore = Number(Boolean(primary.customer?.email)) + Number((primary.items || []).length > 0);
      const secondaryScore = Number(Boolean(secondary.customer?.email)) + Number((secondary.items || []).length > 0);
      return secondaryScore > primaryScore ? secondary : primary;
    };

    const loadSummary = async (attempt = 0) => {
      if(!isActiveToken()) return;
      if(!sessionId && !orderId){
        leadEl.textContent = 'No hemos podido recuperar tu pedido todavía. Si ya se ha realizado el cargo, recarga la página o contacta con nuestro equipo.';
        return;
      }
      try{
        let confirmedOrder = null;
        if(sessionId){
          const confirmRes = await withRetry(() => fetchWithTimeout(apiUrl('/api/orders/confirm'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orderId, sessionId })
          }, 9000), 4, 1400);
          if(!isActiveToken()) return;
          const confirmData = await confirmRes.json();
          if(confirmData?.order?.id){
            orderId = confirmData.order.id;
            saveLastOrderId(orderId);
            renderSummary(confirmData.order);
          }
          if(confirmData?.order){
            confirmedOrder = confirmData.order;
          }
        }

        if(!orderId){
          throw new Error('No se pudo resolver el pedido desde la sesión de pago');
        }

        const summaryRes = await withRetry(
          () => fetchWithTimeout(
            apiUrl(`/api/orders/${encodeURIComponent(orderId)}/summary?session_id=${encodeURIComponent(sessionId)}`),
            {},
            9000
          ),
          4,
          1400
        );
        if(!isActiveToken()) return;
        const summaryData = await summaryRes.json();
        if(!summaryRes.ok){
          if(confirmedOrder){
            renderSummary(confirmedOrder);
            if(confirmedOrder?.status === 'paid_pending_delivery'){
              Cart.clear();
              return;
            }
          }
          throw new Error(summaryData?.error || 'No se pudo cargar el pedido');
        }

        const finalOrder = chooseBestOrder(confirmedOrder, summaryData.order);
        if(!finalOrder){
          throw new Error('No se recibieron datos del pedido');
        }
        renderSummary(finalOrder);
        if(finalOrder?.status === 'paid_pending_delivery'){
          Cart.clear();
          return;
        }
        if(finalOrder?.status === 'pending_checkout' && attempt < MAX_SUCCESS_RETRIES){
          await wait(1400 * (attempt + 1));
          return loadSummary(attempt + 1);
        }
      }catch(err){
        console.error(err);
        if(!isActiveToken()) return;
        if(attempt < MAX_SUCCESS_RETRIES){
          await wait(1600 * (attempt + 1));
          return loadSummary(attempt + 1);
        }
        leadEl.textContent = 'Estamos terminando de preparar tu pedido. Si este mensaje persiste, recarga la página dentro de unos segundos o contacta con nuestro equipo.';
      }
    };

    loadSummary();
  };

  const initPage = () => {
    cleanupPage();
    syncShellUi();
    const token = ++pageRequestToken;
    const page = document.body.dataset.page;

    if(page === 'catalog') initCatalogPage();
    if(page === 'beat') initBeatPage();
    if(page === 'licenses') initLicensesPage();
    if(page === 'cart') initCartPage();
    if(page === 'success') initSuccessPage(token);
  };

  const updateDocumentMeta = (nextDoc) => {
    if(nextDoc.title) document.title = nextDoc.title;
    const nextDescription = nextDoc.querySelector('meta[name="description"]')?.getAttribute('content') || '';
    const currentDescription = qs('meta[name="description"]');
    if(currentDescription && nextDescription){
      currentDescription.setAttribute('content', nextDescription);
    }

    ['link[rel="canonical"]', 'meta[property^="og:"]', 'meta[name^="twitter:"]', 'script[type="application/ld+json"][data-seo]'].forEach((selector) => {
      qsa(selector, document.head).forEach((node) => node.remove());
      qsa(selector, nextDoc.head).forEach((node) => document.head.appendChild(node.cloneNode(true)));
    });
  };

  const replacePageShell = (nextDoc) => {
    const nextHeader = nextDoc.querySelector('.header');
    const nextMain = nextDoc.querySelector('.main');
    const nextFooter = nextDoc.querySelector('.footer');
    const currentHeader = qs('.header');
    const currentMain = qs('.main');
    const currentFooter = qs('.footer');

    if(nextHeader && currentHeader) currentHeader.replaceWith(nextHeader);
    if(nextMain && currentMain) currentMain.replaceWith(nextMain);
    if(nextFooter && currentFooter) currentFooter.replaceWith(nextFooter);
    Object.keys(document.body.dataset).forEach((key) => delete document.body.dataset[key]);
    Object.entries(nextDoc.body?.dataset || {}).forEach(([key, value]) => {
      document.body.dataset[key] = value;
    });
  };

  const isInternalPageLink = (href) => {
    const url = new URL(href, window.location.href);
    if(url.origin !== window.location.origin) return false;
    if(url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return false;
    const pathname = url.pathname || '/';
    const cleanPath = pathname.startsWith(APP_BASE_PATH) ? `/${pathname.slice(APP_BASE_PATH.length)}` : pathname;
    return pathname.endsWith('.html') || pathname === '/' || pathname === '/index.html' || /^\/(beats|type-beats|generos)(\/|$)/.test(cleanPath);
  };

  const navigateToPage = async (href, { replaceHistory = false } = {}) => {
    const url = new URL(href, window.location.href);
    if(!isInternalPageLink(url.href)){
      window.location.href = url.href;
      return;
    }

    if(navigationInFlight) {
      try{ navigationInFlight.abort(); }catch{}
    }
    const controller = new AbortController();
    navigationInFlight = controller;

    try{
      const response = await fetch(url.href, {
        headers: { 'X-Requested-With': 'arikara-shell' },
        signal: controller.signal
      });
      if(!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if(controller !== navigationInFlight) return;

      const parser = new DOMParser();
      const nextDoc = parser.parseFromString(html, 'text/html');
      if(!nextDoc.querySelector('.main')) throw new Error('Documento HTML incompleto');

      replacePageShell(nextDoc);
      updateDocumentMeta(nextDoc);
      if(replaceHistory){
        history.replaceState({}, '', url.href);
      }else if(url.href !== window.location.href){
        history.pushState({}, '', url.href);
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      initPage();
    }catch(err){
      if(err.name === 'AbortError') return;
      console.error('[navigation]', err);
      window.location.href = url.href;
    }finally{
      if(navigationInFlight === controller){
        navigationInFlight = null;
      }
    }
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href]');
    if(!link) return;
    if(event.defaultPrevented || event.button !== 0) return;
    if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if(link.target && link.target !== '_self') return;
    const href = link.getAttribute('href');
    if(!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
    if(link.hasAttribute('download')) return;
    if(!isInternalPageLink(link.href)) return;
    event.preventDefault();
    navigateToPage(link.href);
  });

  window.addEventListener('popstate', () => {
    navigateToPage(window.location.href, { replaceHistory: true });
  });

  initFreeDownloadModal();
  initPage();
})();
