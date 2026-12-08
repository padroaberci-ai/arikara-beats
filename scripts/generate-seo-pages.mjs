import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const frontendDir = path.join(root, 'frontend');
const siteUrl = 'https://arikarabeats.com';
const dataCode = fs.readFileSync(path.join(frontendDir, 'data.js'), 'utf8');
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(dataCode, sandbox);
const data = sandbox.window.ARIKARA || { beats: [], licenses: [] };
const beats = [...(data.beats || [])];
const licenses = data.licenses || [];
const services = data.services || [];

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[char]));
const slugify = (value = '') => String(value)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/&/g, ' y ')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');
const stripAsset = (value = '') => String(value).replace(/^\.\//, '');
const relAsset = (value, prefix = '../../') => `${prefix}${stripAsset(value || './assets/placeholder.svg')}`;
const absAsset = (value) => `${siteUrl}/${stripAsset(value || './assets/placeholder.svg')}`;
const beatHref = (beat, prefix = '../../') => `${prefix}beats/${beat.slug}/`;
const genreHref = (genre, prefix = '../../') => `${prefix}generos/${slugify(genre)}/`;
const artistHref = (artist, prefix = '../../') => `${prefix}type-beats/${slugify(artist)}/`;
const fmtEUR = (value) => Number(value || 0).toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const titleParts = (title = '') => {
  const normalized = String(title).replace(/–/g, '-').trim();
  const [beforeType] = normalized.split(/type beat/i);
  const artist = (beforeType || normalized.split(' - ')[0] || 'ARIKARA').replace(/[-–]+$/g, '').trim();
  const quote = normalized.match(/["“”](.*?)["“”]/);
  const song = quote?.[1] || normalized.split(' - ').slice(1).join(' - ').replace(/^['"“”]+|['"“”]+$/g, '').trim();
  return { artist: artist || 'ARIKARA', song: song || normalized };
};
const latestFirst = (items) => [...items].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
const uniqueBy = (items, getKey) => {
  const map = new Map();
  items.forEach((item) => {
    const key = getKey(item);
    if(key && !map.has(key)) map.set(key, item);
  });
  return [...map.values()];
};
const cleanDir = (dir) => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
};
const write = (file, content) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content.trimStart() + '\n');
};
const jsonLd = (value) => `<script type="application/ld+json" data-seo>${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`;
const contactLink = (label = 'Contacto directo', subject = 'Contacto directo - ARIKARA BEATS', className = '') => (
  `<a${className ? ` class="${className}"` : ''} href="#contacto" data-direct-email data-email-subject="${escapeHtml(subject)}">${escapeHtml(label)}</a>`
);
const emailDisplay = () => '<a class="footer-email" href="#contacto" data-direct-email data-email-subject="Contacto directo - ARIKARA BEATS"><span data-email-text><span>arikarabeats</span><span>@</span><span>gmail.com</span></span></a>';
const socialLinks = () => {
  const socials = data.socials || {};
  const links = [
    { id: 'instagram', label: 'Instagram', short: 'IG' },
    { id: 'tiktok', label: 'TikTok', short: 'TT' }
  ].filter((social) => socials[social.id]);
  return links.map((social) => `<a class="social-link" href="${escapeHtml(socials[social.id])}" target="_blank" rel="noopener noreferrer" aria-label="Abrir ARIKARA BEATS en ${social.label}"><span class="social-link__icon" aria-hidden="true">${social.short}</span><span>${social.label}</span></a>`).join('');
};
const offerList = (beat, canonical) => {
  const purchasable = licenses.filter((license) => !license.disabled && license.id !== 'exclusive');
  return ({
  '@type': 'AggregateOffer',
  priceCurrency: 'EUR',
  lowPrice: beat.prices?.basic ?? licenses.find((license) => license.id === 'basic')?.price,
  highPrice: beat.prices?.premium ?? licenses.find((license) => license.id === 'premium')?.price,
  offerCount: purchasable.length,
  availability: beat.status === 'available' ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
  offers: purchasable.map((license) => ({
    '@type': 'Offer',
    name: `${beat.title} - Licencia ${license.name}`,
    priceCurrency: 'EUR',
    price: beat.prices?.[license.id] || license.price,
    availability: beat.status === 'available' && !license.disabled ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
    url: canonical
  }))
  });
};

const header = (prefix = '../../') => `
<header class="header">
  <div class="container header__inner">
    <div class="header-left">
      ${contactLink('Contacto directo', 'Contacto directo - ARIKARA BEATS', 'btn btn--ghost btn--sm header-contact')}
    </div>
    <a class="logo" href="${prefix}index.html" aria-label="ARIKARA BEATS">
      <img class="logo-image" src="${prefix}assets/logo-white.png" alt="ARIKARA BEATS" />
      <span class="sr-only">ARIKARA BEATS</span>
    </a>
    <nav class="nav" aria-label="Primary">
      <a class="nav-link" href="${prefix}index.html">Beats</a>
      <a class="nav-link" href="${prefix}licencias.html">Licencias</a>
      <a class="nav-link" href="${prefix}servicios/">Servicios</a>
      <a class="btn btn--ghost btn--sm" href="${prefix}cart.html">Carrito <span id="cartBadge" class="badge badge--accent hidden" style="margin-left:6px;">0</span></a>
    </nav>
  </div>
</header>`;
const footer = (prefix = '../../') => `
<footer class="footer footer--expanded">
  <div class="container footer__inner">
    <div class="footer__brand">
      <a class="footer-logo" href="${prefix}index.html" aria-label="ARIKARA BEATS">
        <img src="${prefix}assets/logo-white.png" alt="ARIKARA BEATS" />
      </a>
      <p>Beats premium con raíces españolas, licencias claras y entrega cuidada por email.</p>
      <div class="footer__legal">(c) <span data-year></span> ARIKARA BEATS</div>
    </div>
    <nav class="footer__column" aria-label="Explorar beats">
      <div class="footer__title">Explora</div>
      <a href="${prefix}index.html#catalogo">Todos los beats</a>
      <a href="${prefix}type-beats/morad/">Morad type beats</a>
      <a href="${prefix}type-beats/maka/">Maka type beats</a>
      <a href="${prefix}type-beats/jc-reyes/">JC Reyes type beats</a>
      <a href="${prefix}servicios/">Servicios de producción</a>
    </nav>
    <nav class="footer__column" aria-label="Géneros">
      <div class="footer__title">Géneros</div>
      <a href="${prefix}generos/flamenco-trap/">Flamenco Trap</a>
      <a href="${prefix}generos/drill-flamenco/">Drill Flamenco</a>
      <a href="${prefix}generos/afrotrap/">Afrotrap</a>
      <a href="${prefix}generos/reggaeton/">Reggaeton</a>
    </nav>
    <div class="footer__column">
      <div class="footer__title">Contacto</div>
      ${emailDisplay()}
      <a href="${prefix}licencias.html">Licencias</a>
      <a href="${prefix}cart.html">Carrito</a>
      <div class="footer-socials">${socialLinks()}</div>
    </div>
  </div>
</footer>`;
const player = (prefix = '../../') => `
<div class="player">
  <div class="container player__inner">
    <div class="player-left">
      <div class="player-cover card" id="playerCover">
        <img id="playerCoverImg" src="${prefix}assets/placeholder.svg" alt="" />
        <button class="cover-play cover-play--player" id="playerCoverPlay" type="button" aria-label="Play/Pause"><span class="cover-play__icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></span></button>
      </div>
      <div class="player-info">
        <div class="player-title-row"><div class="player-title" id="playerTitle">Nada reproduciendo</div><span class="wave player-wave" aria-hidden="true"><span></span><span></span><span></span></span></div>
        <div class="player-subtitle" id="playerSubtitle"></div>
        <div class="player-meta" id="playerMeta">Reproduce un beat para escuchar la vista previa</div>
      </div>
    </div>
    <div class="player-center">
      <div class="player-progress"><div class="player-time" id="playerTime">0:00</div><input id="playerSeek" class="player-seek" type="range" min="0" max="100" value="0" aria-label="Progreso del reproductor" /><div class="player-time" id="playerDuration">0:00</div></div>
      <div class="player-buttons">
        <button class="icon-btn" id="playerShuffle" type="button" aria-label="Reproducción aleatoria" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l10 10h3M17 7h3v3M20 7l-4 4M4 17h3l3-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn" id="playerPrev" type="button" aria-label="Anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6l-8 6 8 6V6zM8 6H6v12h2V6z" fill="currentColor"/></svg></button>
        <button class="icon-btn icon-btn--accent icon-btn--main" id="playerToggle" type="button" aria-label="Play/Pause"><svg id="playerToggleIcon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg></button>
        <button class="icon-btn" id="playerNext" type="button" aria-label="Siguiente"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l8 6-8 6V6zm10 0h2v12h-2V6z" fill="currentColor"/></svg></button>
        <button class="icon-btn" id="playerLoop" type="button" aria-label="Repetir beat" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 17H7a4 4 0 0 1 0-8h11M15 20l3-3-3-3M7 7h10a4 4 0 1 1 0 8H6M9 4L6 7l3 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      </div>
    </div>
    <div class="player-controls"><div class="player-volume"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4z" fill="currentColor"/></svg><input id="playerVolume" type="range" min="0" max="1" step="0.01" value="0.8" aria-label="Volumen" /></div></div>
  </div>
</div>`;

const head = ({ title, description, canonical, image, prefix = '../../', robots = '' }) => `
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
${robots ? `  <meta name="robots" content="${escapeHtml(robots)}" />` : ''}
  <link rel="canonical" href="${canonical}" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(description)}" />
  <meta property="og:url" content="${canonical}" />
  <meta property="og:image" content="${image}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(description)}" />
  <meta name="twitter:image" content="${image}" />
  <link rel="icon" type="image/png" href="${prefix}assets/favicon.png" />
  <link rel="apple-touch-icon" href="${prefix}assets/favicon.png" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Spectral:wght@400;500;600&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="${prefix}style.css?v=20261208-consultas" />
  <script src="${prefix}data.js?v=20261208-precios" defer></script>
  <script src="${prefix}app.js?v=20261208-consultas" defer></script>
</head>`;

const licenseHint = (id) => ({
  basic: 'Archivos esenciales para empezar y publicar con claridad.',
  premium: 'STEMS y más margen para un lanzamiento profesional.',
  exclusive: 'Exclusividad y retirada del beat de futuras ventas.'
}[id] || 'Licencia para tu lanzamiento.');

const trustStrip = `<div class="trust-strip" aria-label="Confianza">
  <span>Pago por transferencia bancaria</span>
  <span>Entrega manual por email</span>
  <span>Licencias claras</span>
  <span>Contacto directo</span>
</div>`;

const licensePreview = () => licenses.map((license) => {
  const priceLabel = license.priceLabel || fmtEUR(license.price);
  const flag = license.highlight ? '<div class="license-flag">Recomendada</div>' : '';
  const active = license.id === 'basic' ? ' active' : '';
  const features = (license.includes || []).slice(0, 4).map((item) => `<span class="license-card__feature">${escapeHtml(item)}</span>`).join('');
  return `<article class="license-card license-card--beat${license.highlight ? ' highlight' : ''}${active}" data-license="${escapeHtml(license.id)}" role="button" tabindex="0" aria-pressed="${license.id === 'basic' ? 'true' : 'false'}"><div class="license-card__top"><div><div class="license-title">${escapeHtml(license.name)}</div><p class="license-card__hint">${escapeHtml(licenseHint(license.id))}</p></div>${flag}</div><div class="license-card__features">${features}</div><div class="license-price">${escapeHtml(priceLabel)}</div></article>`;
}).join('');

const beatCard = (beat, prefix = '../../') => {
  const isSold = beat.status === 'sold';
  const status = beat.status === 'sold' ? 'Licencia Exclusive vendida' : beat.status === 'available' ? 'Disponible' : 'No disponible';
  const statusClass = beat.status === 'sold' ? 'badge--status-sold' : beat.status === 'available' ? 'badge--status-available' : 'badge--status-unavailable';
  const availability = isSold
    ? '<div class="seo-card__availability seo-card__availability--sold"><span class="badge badge--status-sold">Vendido</span><span class="seo-card__availability-note">Licencia Exclusive vendida</span></div>'
    : `<span class="badge ${statusClass}">${status}</span>`;
  const price = beat.prices?.basic ?? licenses.find((license) => license.id === 'basic')?.price;
  const href = beatHref(beat, prefix);
  const similarHref = `${prefix}?q=${encodeURIComponent(titleParts(beat.title).artist)}&exclude=${encodeURIComponent(beat.slug)}`;
  const freeDownload = beat.status === 'available' && beat.freeDownload !== false && beat.freeDownloadUrl
    ? `<button class="btn btn--quiet btn--sm" type="button" data-free-download data-beat-id="${escapeHtml(beat.id)}" data-free-source="seo-listing">Descargar gratis</button>`
    : '';
  const actions = isSold
    ? `<a class="btn btn--ghost btn--sm" href="${href}">Ver beat</a><a class="btn btn--ghost btn--sm" href="${similarHref}">Ver similares</a>`
    : `<a class="btn btn--primary btn--sm" href="${href}">Ver beat</a>${freeDownload ? freeDownload : '<span class="seo-card__action-spacer" aria-hidden="true"></span>'}`;
  return `<article class="seo-card ${beat.status !== 'available' ? 'is-unavailable' : ''}${isSold ? ' is-sold' : ''}">
    <a class="seo-card__hit" href="${href}" aria-label="Abrir página de ${escapeHtml(beat.title)}"></a>
    <a class="seo-card__media" href="${href}"><img src="${relAsset(beat.cover, prefix)}" alt="Cover ${escapeHtml(beat.title)}" loading="lazy" /></a>
    <div class="seo-card__body">
      ${availability}
      <h3><a href="${href}">${escapeHtml(beat.title)}</a></h3>
      <p>${escapeHtml(beat.genre)} · ${beat.bpm} BPM · ${escapeHtml(beat.key)}</p>
      ${isSold ? '<div class="seo-card__price seo-card__price--placeholder" aria-hidden="true"></div>' : `<div class="seo-card__price">Desde ${fmtEUR(price)}</div>`}
      <div class="seo-card__actions">${actions}</div>
    </div>
  </article>`;
};

cleanDir(path.join(frontendDir, 'beats'));
cleanDir(path.join(frontendDir, 'type-beats'));
cleanDir(path.join(frontendDir, 'generos'));

for (const beat of beats) {
  const parts = titleParts(beat.title);
  const canonical = `${siteUrl}/beats/${beat.slug}/`;
  const description = `${beat.title}: ${beat.genre}, ${beat.bpm} BPM, ${beat.key}. Escucha preview y compra licencia Basic o Premium con pago por transferencia bancaria. Entrega manual por email.`;
  const youtubeAction = beat.status === 'available' && beat.youtubeUrl
    ? `<a id="youtubeBtn" class="btn btn--ghost" href="${escapeHtml(beat.youtubeUrl)}" target="_blank" rel="noopener noreferrer">Ver vídeo en YouTube</a>`
    : '';
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'MusicRecording',
        '@id': `${canonical}#music`,
        name: beat.title,
        byArtist: { '@type': 'MusicGroup', name: 'ARIKARA BEATS' },
        genre: beat.genre,
        image: absAsset(beat.cover),
        url: canonical,
        duration: beat.duration || undefined
      },
      {
        '@type': 'Product',
        '@id': `${canonical}#product`,
        name: beat.title,
        image: absAsset(beat.cover),
        description,
        brand: { '@type': 'Brand', name: 'ARIKARA BEATS' },
        offers: offerList(beat, canonical)
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Beats', item: siteUrl },
          { '@type': 'ListItem', position: 2, name: beat.genre, item: `${siteUrl}/generos/${slugify(beat.genre)}/` },
          { '@type': 'ListItem', position: 3, name: beat.title, item: canonical }
        ]
      }
    ].filter(Boolean)
  };
  write(path.join(frontendDir, 'beats', beat.slug, 'index.html'), `<!doctype html>
<html lang="es">
${head({ title: `${beat.title} | ${beat.genre} | ARIKARA BEATS`, description, canonical, image: absAsset(beat.cover) })}
<body data-page="beat" data-beat-slug="${escapeHtml(beat.slug)}">
${header('../../')}
<main class="main">
  <section class="section section--tight">
    <div class="container breadcrumb-actions">
      <div class="breadcrumb"><a href="../../index.html">Beats</a><span>/</span><a href="${genreHref(beat.genre)}">${escapeHtml(beat.genre)}</a><span>/</span><span>${escapeHtml(parts.song)}</span></div>
      <a class="btn btn--ghost btn--sm" href="../../licencias.html">Comparar licencias</a>
    </div>
  </section>
  <section class="section">
    <div class="container product-detail">
      <article class="card product-media-card">
        <div class="product-media-card__image">
          <img id="coverImg" src="${relAsset(beat.cover)}" alt="Cover ${escapeHtml(beat.title)}" />
          <div class="product-media-card__overlay">
            <div class="eyebrow">Beat listo para licenciar</div>
            <h1 id="beatTitle">${escapeHtml(beat.title)}</h1>
            <p id="beatMeta" class="beat-hero__meta">${beat.bpm} BPM · ${escapeHtml(beat.key)} · ${escapeHtml(beat.genre)}</p>
            <div id="tagRow" class="beat-tags">${[...(beat.tags || []), ...(beat.moods || [])].map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div>
          </div>
        </div>
        <div class="product-media-card__actions">
          <button id="previewBtn" class="btn btn--primary btn--preview" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"></svg>Reproducir preview</button>${youtubeAction}<button id="freeDownloadBtn" class="btn btn--quiet" type="button" hidden>Descargar gratis</button>
        </div>
      </article>
      <aside class="card product-buy-card">
        <div class="eyebrow">Compra directa</div>
        <h2>Escucha, elige licencia y añade al carrito</h2>
        <p class="lead">Licencias Basic, Premium y Exclusive para ${escapeHtml(parts.song)}. Pago por transferencia bancaria y entrega manual por email tras confirmar el pedido.</p>
        ${trustStrip}
        <div id="licenseOptions" class="license-grid license-grid--beat" style="margin-top:18px;">${licensePreview()}</div>
        <div class="product-actions"><button id="addToCartBtn" class="btn btn--primary" type="button">Añadir licencia seleccionada</button><a class="btn btn--ghost" href="../../cart.html">Ver carrito</a></div>
        <div class="product-proof"><span>Sin descargas instantáneas confusas.</span><span>El equipo revisa el pago y envía el material correcto.</span>${beat.status === 'available' ? `<span><a data-beat-inquiry href="mailto:arikarabeats@gmail.com?subject=${encodeURIComponent(`Consulta de licencia - ${beat.title}`)}">Consultar por este beat</a></span>` : ''}</div>
      </aside>
    </div>
  </section>
  <section class="section">
    <div class="container conversion-panel">
      <div class="section-head"><div class="eyebrow">Después de pagar</div><h2>Confirmación clara y entrega manual por email</h2><p>El checkout confirma tu pedido, mostramos el resumen y nuestro equipo envía archivos y licencia al email de compra.</p></div>
      <div class="fulfillment-steps">
        <article><h3>1. Transferencia bancaria</h3><p>Registra el pedido y usa su referencia como concepto de la transferencia.</p></article>
        <article><h3>2. Pedido confirmado</h3><p>La web muestra estado y resumen real de tu compra.</p></article>
        <article><h3>3. Entrega cuidada</h3><p>Recibes el material por email, preparado manualmente.</p></article>
      </div>
    </div>
  </section>
  <section class="section"><div class="container seo-links"><h2>También encaja con</h2><a href="${artistHref(parts.artist)}">${escapeHtml(parts.artist)} type beats</a><a href="${genreHref(beat.genre)}">${escapeHtml(beat.genre)} beats</a><a href="../../licencias.html">Comparar licencias</a>${contactLink('Contacto directo', `Consulta ${beat.title}`)}</div></section>
</main>
${footer('../../')}
${player('../../')}
${jsonLd(graph)}
</body>
</html>`);
}

const artistGroups = new Map();
for (const beat of beats) {
  const artist = titleParts(beat.title).artist;
  const key = slugify(artist);
  if(!artistGroups.has(key)) artistGroups.set(key, { artist, beats: [] });
  artistGroups.get(key).beats.push(beat);
}
for (const [artistSlug, group] of artistGroups) {
  const items = latestFirst(group.beats);
  const canonical = `${siteUrl}/type-beats/${artistSlug}/`;
  const description = `${group.artist} type beats de ARIKARA BEATS: instrumentales urbanas con guitarras españolas, licencias claras y pago por transferencia bancaria.`;
  write(path.join(frontendDir, 'type-beats', artistSlug, 'index.html'), `<!doctype html>
<html lang="es">
${head({ title: `${group.artist} Type Beats | ARIKARA BEATS`, description, canonical, image: absAsset(items[0]?.cover) })}
<body data-page="seo-listing">
${header('../../')}
<main class="main">
  <section class="section">
    <div class="container seo-hero seo-hero--conversion">
      <div class="eyebrow">Type beats</div>
      <h1>${escapeHtml(group.artist)} Type Beats con licencias claras</h1>
      <p class="lead">Escucha previews, entra en el beat exacto y compra la licencia que encaja con tu lanzamiento. Entrega manual por email y pago por transferencia bancaria.</p>
      ${trustStrip}
      <div class="catalog-shortcuts"><a href="../../index.html#catalogo">Ver catálogo completo</a><a href="../../licencias.html">Comparar Basic, Premium y Exclusive</a>${contactLink('Contacto directo', `${group.artist} type beats`)}</div>
    </div>
  </section>
  <section class="section">
    <div class="container section-head"><div class="eyebrow">Comprar ${escapeHtml(group.artist)} type beats</div><h2>Elige un beat y revisa sus licencias</h2><p>Cada tarjeta te lleva a una página propia con preview, BPM, tonalidad, licencias y carrito.</p></div>
    <div class="container seo-grid">${items.map((beat) => beatCard(beat)).join('')}</div>
  </section>
</main>
${footer('../../')}
${player('../../')}
${jsonLd({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${group.artist} Type Beats`, url: canonical, hasPart: items.map((beat) => ({ '@type': 'MusicRecording', name: beat.title, url: `${siteUrl}/beats/${beat.slug}/` })) })}
</body></html>`);
}

const genreGroups = new Map();
for (const beat of beats) {
  const genre = String(beat.genre || '').trim();
  if(!genre) continue;
  const key = slugify(genre);
  if(!genreGroups.has(key)) genreGroups.set(key, { genre, beats: [] });
  genreGroups.get(key).beats.push(beat);
}
for (const [genreSlug, group] of genreGroups) {
  const items = latestFirst(group.beats);
  const canonical = `${siteUrl}/generos/${genreSlug}/`;
  const description = `${group.genre} beats de ARIKARA BEATS: previews, BPM, tonalidad y licencias claras con entrega manual por email.`;
  write(path.join(frontendDir, 'generos', genreSlug, 'index.html'), `<!doctype html>
<html lang="es">
${head({ title: `${group.genre} Beats | ARIKARA BEATS`, description, canonical, image: absAsset(items[0]?.cover) })}
<body data-page="seo-listing">
${header('../../')}
<main class="main">
  <section class="section">
    <div class="container seo-hero seo-hero--conversion">
      <div class="eyebrow">Género</div>
      <h1>${escapeHtml(group.genre)} Beats listos para licenciar</h1>
      <p class="lead">Catálogo curado por género con preview, BPM, tonalidad y compra directa de licencia. Todo preparado para artistas que quieren un sonido propio.</p>
      ${trustStrip}
      <div class="catalog-shortcuts"><a href="../../index.html#catalogo">Ver todos los beats</a><a href="../../licencias.html">Comparar licencias</a>${contactLink('Contacto directo', `${group.genre} beats`)}</div>
    </div>
  </section>
  <section class="section">
    <div class="container section-head"><div class="eyebrow">Comprar ${escapeHtml(group.genre)} beats</div><h2>Entra al beat, escucha y elige licencia</h2><p>La venta ocurre en la página del beat: preview, licencia, carrito, transferencia bancaria y entrega manual por email.</p></div>
    <div class="container seo-grid">${items.map((beat) => beatCard(beat)).join('')}</div>
  </section>
</main>
${footer('../../')}
${player('../../')}
${jsonLd({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: `${group.genre} Beats`, url: canonical, hasPart: items.map((beat) => ({ '@type': 'MusicRecording', name: beat.title, url: `${siteUrl}/beats/${beat.slug}/` })) })}
</body></html>`);
}

const serviceCard = (service, prefix = '../') => {
  const detailHref = `${prefix}servicios/${service.slug}/`;
  const flag = service.highlight ? '<div class="license-flag">Servicio recomendado</div>' : '';
  return `<article class="service-card${service.highlight ? ' highlight' : ''}">
    <div class="service-card__top"><h2>${escapeHtml(service.name)}</h2>${flag}</div>
    <p>${escapeHtml(service.summary)}</p>
    <div class="license-price">${escapeHtml(service.priceLabel)}</div>
    <a class="btn btn--ghost btn--sm" href="${detailHref}">Conocer servicio</a>
  </article>`;
};

const servicesCanonical = `${siteUrl}/servicios/`;
const servicesDescription = 'Servicios de producción musical, mezcla y mastering de ARIKARA BEATS para artistas que buscan cerrar su canción con una dirección sonora cuidada.';
write(path.join(frontendDir, 'servicios', 'index.html'), `<!doctype html>
<html lang="es">
${head({ title: 'Servicios de producción musical, mezcla y mastering | ARIKARA BEATS', description: servicesDescription, canonical: servicesCanonical, image: absAsset('./assets/covers/motores.jpg'), prefix: '../' })}
<body data-page="services">
${header('../')}
<main class="main">
  <section class="section">
    <div class="container services-hero">
      <div class="eyebrow">Servicios de estudio</div>
      <h1>Producción, mezcla y mastering para canciones con identidad</h1>
      <p class="lead">Trabajamos contigo para desarrollar, ordenar y cerrar una canción. Cada servicio se gestiona por consulta directa para entender el punto de partida de tu proyecto.</p>
      <div class="hero-cta"><a class="btn btn--primary" href="#contacto" data-direct-email data-email-subject="Consulta de servicios - ARIKARA BEATS">Consultar mi proyecto</a><a class="btn btn--ghost" href="../index.html#catalogo">Explorar beats</a></div>
    </div>
  </section>
  <section class="section section--tight">
    <div class="container services-grid">${services.map((service) => serviceCard(service)).join('')}</div>
  </section>
  <section class="section">
    <div class="container services-process">
      <div class="section-head"><div class="eyebrow">Trabajo bajo consulta</div><h2>Primero entendemos la canción</h2><p>Cuéntanos qué tienes, qué buscas y en qué fase está el tema. Te orientaremos sobre el servicio que mejor encaja antes de empezar.</p></div>
      <div class="fulfillment-steps"><article><h3>1. Comparte tu idea</h3><p>Explícanos el punto de partida de la canción y lo que necesitas trabajar.</p></article><article><h3>2. Definimos el enfoque</h3><p>Revisamos el servicio más adecuado para tu proyecto y resolvemos las dudas necesarias.</p></article><article><h3>3. Trabajamos el tema</h3><p>El proceso se desarrolla de forma directa con el equipo ARIKARA.</p></article></div>
    </div>
  </section>
</main>
${footer('../')}
${player('../')}
${jsonLd({ '@context': 'https://schema.org', '@type': 'Service', name: 'Servicios de producción musical ARIKARA BEATS', description: servicesDescription, provider: { '@type': 'Organization', name: 'ARIKARA BEATS', url: siteUrl }, url: servicesCanonical, hasOfferCatalog: { '@type': 'OfferCatalog', name: 'Servicios de estudio', itemListElement: services.map((service) => ({ '@type': 'Offer', name: service.name, priceCurrency: 'EUR', price: service.price, url: `${siteUrl}/servicios/${service.slug}/` })) } })}
</body></html>`);

for (const service of services) {
  const canonical = `${siteUrl}/servicios/${service.slug}/`;
  const description = `${service.name} de ARIKARA BEATS. ${service.summary}`;
  write(path.join(frontendDir, 'servicios', service.slug, 'index.html'), `<!doctype html>
<html lang="es">
${head({ title: `${service.name} | Servicios de estudio | ARIKARA BEATS`, description, canonical, image: absAsset('./assets/covers/motores.jpg') })}
<body data-page="service-detail">
${header('../../')}
<main class="main">
  <section class="section section--tight"><div class="container breadcrumb"><a href="../../index.html">Inicio</a><span>/</span><a href="../">Servicios</a><span>/</span><span>${escapeHtml(service.name)}</span></div></section>
  <section class="section">
    <div class="container service-detail">
      <div class="service-detail__copy"><div class="eyebrow">Servicio de estudio</div><h1>${escapeHtml(service.name)}</h1><p class="lead">${escapeHtml(service.summary)}</p><p>${escapeHtml(service.idealFor)}</p><div class="hero-cta"><a class="btn btn--primary" href="#contacto" data-direct-email data-email-subject="Consulta ${escapeHtml(service.name)} - ARIKARA BEATS">Consultar este servicio</a><a class="btn btn--ghost" href="../">Ver todos los servicios</a></div></div>
      <aside class="service-detail__card"><div class="eyebrow">Desde</div><div class="service-detail__price">${escapeHtml(service.priceLabel)}</div><h2>Incluye</h2><ul>${service.includes.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul><p>El alcance se concreta por consulta directa según el estado del proyecto.</p></aside>
    </div>
  </section>
  <section class="section"><div class="container banner"><div>¿Buscas también una instrumental para tu proyecto?</div><a class="btn btn--ghost btn--sm" href="../../index.html#catalogo">Explorar beats</a></div></section>
</main>
${footer('../../')}
${player('../../')}
${jsonLd({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Service', name: service.name, description, provider: { '@type': 'Organization', name: 'ARIKARA BEATS', url: siteUrl }, offers: { '@type': 'Offer', priceCurrency: 'EUR', price: service.price, url: canonical } }, { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Inicio', item: siteUrl }, { '@type': 'ListItem', position: 2, name: 'Servicios', item: servicesCanonical }, { '@type': 'ListItem', position: 3, name: service.name, item: canonical }] }] })}
</body></html>`);
}

const sitemapUrls = [
  { loc: siteUrl + '/', priority: '1.0' },
  { loc: siteUrl + '/licencias.html', priority: '0.8' },
  { loc: servicesCanonical, priority: '0.8' },
  ...services.map((service) => ({ loc: `${siteUrl}/servicios/${service.slug}/`, priority: '0.7' })),
  ...beats.map((beat) => ({ loc: `${siteUrl}/beats/${beat.slug}/`, lastmod: beat.createdAt ? new Date(beat.createdAt).toISOString().slice(0, 10) : undefined, priority: '0.9' })),
  ...[...artistGroups.keys()].map((slug) => ({ loc: `${siteUrl}/type-beats/${slug}/`, priority: '0.7' })),
  ...[...genreGroups.keys()].map((slug) => ({ loc: `${siteUrl}/generos/${slug}/`, priority: '0.7' }))
];
write(path.join(frontendDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map((entry) => `  <url><loc>${entry.loc}</loc>${entry.lastmod ? `<lastmod>${entry.lastmod}</lastmod>` : ''}<priority>${entry.priority}</priority></url>`).join('\n')}
</urlset>`);
write(path.join(frontendDir, 'robots.txt'), `User-agent: *
Allow: /
Disallow: /success.html
Disallow: /cancel.html
Sitemap: ${siteUrl}/sitemap.xml`);
write(path.join(frontendDir, '_redirects'), `/beats/:slug /beats/:slug/index.html 200
/type-beats/:slug /type-beats/:slug/index.html 200
/generos/:slug /generos/:slug/index.html 200
/servicios/:slug /servicios/:slug/index.html 200`);

console.log(`[seo] Generated ${beats.length} beat pages, ${artistGroups.size} artist pages and ${genreGroups.size} genre pages.`);
