#!/usr/bin/env node
/* ==========================================================================
   NTPU AI4X | Static news pages, sitemap.xml and llms.txt
   --------------------------------------------------------------------------
   The news detail page (news-detail.html?id=…) renders in the browser, so
   search engines saw an empty, noindex page and AI crawlers (which mostly do
   not run JavaScript) saw nothing at all. This script pre-renders one real
   HTML page per news item from the same JSON files:

     news/<id>.html       English
     zh/news/<id>.html    繁體中文

   Each page carries its own <title>, description, canonical URL, hreflang
   pair, Open Graph / Twitter tags and NewsArticle structured data, with the
   full article already in the HTML: section headings, photos, key figures and
   videos included. news-detail.js only adds the date-based status badge.

   It also regenerates, from the same data:
   - /sitemap.xml and /llms.txt (pages, news, faculty directory, projects);
   - one profile page per faculty member: members/<id>.html, zh/members/<id>.html;
   - one page per AI Aquila team member (aquila.json): members/aquila/<id>.html;
   - one page per center staff member (center-team.json): members/<id>.html; the
     center roles of faculty (director, division heads) are added to their
     faculty profile pages instead of a second page;
   - the initial list inside news.html / zh/news.html, the faculty cards in
     members.html / zh/members.html and the project cards in projects.html /
     zh/projects.html, so those pages have real content before (and without)
     JavaScript. Rerun after editing faculty.json or projects.*.json.

   Usage:
     node scripts/build-news-pages.mjs          write generated files whose content changed
     node scripts/build-news-pages.mjs --check  exit 1 if anything is stale
   ========================================================================== */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://ai4x.ntpu.edu.tw';
const CHECK = process.argv.includes('--check');

/** Top-level pages, in the order they appear in the sitemap and llms.txt. */
const PAGES = [
  'index.html', 'objectives.html', 'positioning.html', 'organization.html',
  'members.html', 'services.html', 'aiservices.html', 'projects.html',
  'facilities.html', 'roadmap.html', 'news.html', 'contact.html',
  'resources.html', 'brand.html'
];

const LANGS = {
  zh: {
    dir: 'zh/',
    data: 'assets/data/news.zh.json',
    template: 'zh/news-detail.html',
    htmlLang: 'zh-Hant',
    hreflang: 'zh-Hant-TW',
    ogLocale: 'zh_TW',
    siteName: '國立臺北大學跨域人工智慧前瞻研究中心',
    titleSuffix: '新聞與活動 | NTPU AI4X',
    categories: {
      announcement: '中心公告', academic: '學術活動', competition: '競賽與徵件',
      collaboration: '合作機會', resource: '外部資源'
    },
    sources: { internal: '中心資訊', external: '外部資訊' },
    facts: {
      publish_date: '發布日期', event_date: '活動日期', deadline: '報名截止',
      location: '地點', eligibility: '參加資格', organizers: '主辦單位'
    },
    listSeparator: '、',
    keywords: '關鍵字',
    sourceHead: '資訊來源',
    relatedHead: '相關連結',
    disclaimerTitle: '外部資訊說明',
    disclaimerBody: '外部資訊由 NTPU AI4X 彙整轉知，詳細資訊請以主辦單位官方網站公告為準。',
    back: '← 返回新聞與活動',
    crumbDetail: '新聞詳情'
  },
  en: {
    dir: '',
    data: 'assets/data/news.en.json',
    template: 'news-detail.html',
    htmlLang: 'en',
    hreflang: 'en',
    ogLocale: 'en_US',
    siteName: 'NTPU AI4X Research Center',
    titleSuffix: 'News & Events | NTPU AI4X',
    categories: {
      announcement: 'Center Announcements', academic: 'Academic Events',
      competition: 'Competitions & Calls', collaboration: 'Collaboration',
      resource: 'External Resources'
    },
    sources: { internal: 'Center information', external: 'External' },
    facts: {
      publish_date: 'Published', event_date: 'Event date', deadline: 'Deadline',
      location: 'Location', eligibility: 'Eligibility', organizers: 'Organizers'
    },
    listSeparator: ', ',
    keywords: 'Keywords',
    sourceHead: 'Information source',
    relatedHead: 'Related link',
    disclaimerTitle: 'About this external information',
    disclaimerBody:
      'External information compiled and shared by NTPU AI4X. Please refer to the organizer’s ' +
      'official website for the latest information.',
    back: '← Back to news & events',
    crumbDetail: 'Detail'
  }
};

const ORG = {
  '@type': 'ResearchOrganization',
  '@id': `${SITE}/#organization`,
  name: 'NTPU AI4X Research Center',
  alternateName: ['國立臺北大學跨域人工智慧前瞻研究中心', 'Advanced Research Center for Cross-Disciplinary AI'],
  url: `${SITE}/`,
  logo: `${SITE}/assets/ai4xntpu_logo.png`
};

const DEFAULT_IMAGE = `${SITE}/assets/og-cover.png`; // 1200 × 630
const DEFAULT_IMAGE_ALT = '國立臺北大學跨域人工智慧前瞻研究中心 Advanced Research Center for Cross-Disciplinary AI (AI4X)';

/** Changes whenever news-detail.js or news-core.js changes. */
const SCRIPT_VERSION = createHash('sha256')
  .update(readFileSync(join(ROOT, 'assets/js/news-detail.js')))
  .update(readFileSync(join(ROOT, 'assets/js/news-core.js')))
  .digest('hex').slice(0, 10);
const LIST_VERSION = createHash('sha256')
  .update(readFileSync(join(ROOT, 'assets/js/news-list.js')))
  .update(readFileSync(join(ROOT, 'assets/js/news-core.js')))
  .digest('hex').slice(0, 10);
const VIDEO_VERSION = createHash('sha256')
  .update(readFileSync(join(ROOT, 'assets/js/news-video.js'))).digest('hex').slice(0, 10);
const CSS_VERSION = createHash('sha256')
  .update(readFileSync(join(ROOT, 'assets/css/news-hub.css'))).digest('hex').slice(0, 10);

/** Versioned asset URLs, so a cached older script or stylesheet never meets newer HTML. */
const versionAssets = html => html
  .replace(/(assets\/js\/news-detail\.js)(\?v=[^"]*)?"/g, `$1?v=${SCRIPT_VERSION}"`)
  .replace(/(assets\/js\/news-list\.js)(\?v=[^"]*)?"/g, `$1?v=${LIST_VERSION}"`)
  .replace(/(assets\/js\/news-video\.js)(\?v=[^"]*)?"/g, `$1?v=${VIDEO_VERSION}"`)
  .replace(/(assets\/css\/news-hub\.css)(\?v=[^"]*)?"/g, `$1?v=${CSS_VERSION}"`);

/* -------------------------------------------------------------------------
   Helpers
   ------------------------------------------------------------------------- */

const read = path => readFileSync(join(ROOT, path), 'utf8');

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** JSON for a <script> block: `<` escaped so text can never close the tag. */
const jsonLd = data => JSON.stringify(data, null, 2).replace(/</g, '\\u003c');

const pageUrl = (lang, id) => `${SITE}/${LANGS[lang].dir}news/${id}.html`;

function loadItems(lang) {
  const items = JSON.parse(read(LANGS[lang].data)).items;
  for (const item of items) {
    if (!/^[a-z0-9-]+$/.test(item.id)) {
      throw new Error(`${LANGS[lang].data}: id "${item.id}" must be lowercase letters, digits and hyphens`);
    }
  }
  return items;
}

/** One-line meta description: the summary, trimmed to ~160 characters. */
function metaDescription(text) {
  const clean = String(text).replace(/\s+/g, ' ').trim();
  return clean.length > 160 ? `${clean.slice(0, 157)}…` : clean;
}

function absoluteImage(item) {
  return item.image?.src ? `${SITE}/${item.image.src.replace(/^\/+/, '')}` : DEFAULT_IMAGE;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

/* -------------------------------------------------------------------------
   News page
   ------------------------------------------------------------------------- */

function headBlock(lang, item, otherItem) {
  const L = LANGS[lang];
  const url = pageUrl(lang, item.id);
  const zhUrl = lang === 'zh' ? url : otherItem && pageUrl('zh', item.id);
  const enUrl = lang === 'en' ? url : otherItem && pageUrl('en', item.id);
  const title = `${item.title} | ${L.titleSuffix}`;
  const description = metaDescription(item.summary);
  const image = absoluteImage(item);

  const article = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: item.title,
    description: item.summary,
    datePublished: item.publish_date,
    inLanguage: L.hreflang,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    image: [...new Set([image, ...(item.photos || []).map(p => `${SITE}/${p.src}`)])],
    author: { '@id': ORG['@id'] },
    publisher: ORG,
    articleSection: L.categories[item.category] || item.category_label || item.category,
    ...(item.tags?.length ? { keywords: item.tags.join(', ') } : {}),
    ...(item.content?.length ? { articleBody: item.content.join('\n\n') } : {})
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: lang === 'zh' ? '首頁' : 'Home', item: `${SITE}/${L.dir}index.html` },
      { '@type': 'ListItem', position: 2, name: lang === 'zh' ? '新聞與活動' : 'News & Events', item: `${SITE}/${L.dir}news.html` },
      { '@type': 'ListItem', position: 3, name: item.title, item: url }
    ]
  };

  const lines = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<link rel="canonical" href="${url}" />`,
    zhUrl && `<link rel="alternate" hreflang="zh-Hant-TW" href="${zhUrl}" />`,
    enUrl && `<link rel="alternate" hreflang="en" href="${enUrl}" />`,
    `<link rel="alternate" hreflang="x-default" href="${enUrl || url}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="NTPU AI4X" />`,
    `<meta property="og:locale" content="${L.ogLocale}" />`,
    `<meta property="og:title" content="${esc(item.title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    ...(item.image?.src ? [] : [`<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`]),
    `<meta property="og:image:alt" content="${esc(item.image?.alt || DEFAULT_IMAGE_ALT)}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'zh' ? 'en_US' : 'zh_TW'}" />`,
    `<meta property="article:published_time" content="${esc(item.publish_date)}" />`,
    ...(item.tags || []).map(tag => `<meta property="article:tag" content="${esc(tag)}" />`),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(item.title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">\n${jsonLd(article)}\n  </script>`,
    `<script type="application/ld+json">\n${jsonLd(breadcrumb)}\n  </script>`,
    ...(item.videos || []).map(v => `<script type="application/ld+json">\n${jsonLd({
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: v.title,
      description: v.source ? v.title : item.summary,
      thumbnailUrl: [v.poster ? `${SITE}/${v.poster}` : image],
      uploadDate: v.published,
      duration: `PT${Number(v.duration.split(':')[0])}M${Number(v.duration.split(':')[1])}S`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${v.youtube_id}`,
      inLanguage: { zh: 'zh-Hant-TW', en: 'en', bilingual: ['zh-Hant-TW', 'en'] }[v.lang],
      publisher: v.source ? { '@type': 'Organization', name: v.source.name, url: v.source.url } : ORG
    })}\n  </script>`)
  ].filter(Boolean);
  return lines.join('\n  ');
}

/* -------------------------------------------------------------------------
   Newsroom pieces shared by the article pages and news.html
   ------------------------------------------------------------------------- */

const NEWSROOM = {
  zh: {
    types: { press_release: '新聞稿', report: '活動報導', coverage: '媒體報導' },
    jumpLabel: '新聞中心段落', top: '焦點新聞', latest: '全部新聞', press: '新聞稿', video: '影音新聞', coverage: '媒體報導', media: '媒體資源',
    read: '閱讀全文', original: '閱讀原文', gallery: '照片集', files: '下載', pages: n => `${n} 頁`, videos: '影音版本', relatedVideos: '相關影片', storyVideo: '影片', videoSource: '影片來源：', figures: '重點數字',
    videoLang: { zh: '中文', en: '英文', bilingual: '中英文標示' }, videoFormat: { landscape: '橫式', short: '直式 Shorts' },
    play: (t, d) => `播放影片：${t}（${d}，YouTube）`, videoNote: '點選後由 YouTube 播放。',
    story: '相關新聞', other: 'English', otherLang: 'en',
    contactHead: '新聞聯絡', contact: `國立臺北大學跨域人工智慧前瞻研究中心（NTPU AI4X）`, email: 'Email：', phone: '電話：02-8674-1111 分機 66977', sep: '｜',
    aboutHead: '關於 NTPU AI4X',
    about: '國立臺北大學跨域人工智慧前瞻研究中心（NTPU AI4X）於 2026 年 8 月 1 日正式營運，為校級研究中心。中心串聯全校七大學院及全校性單位教師，設置產業技術組、跨域應用組及教育創新組，推動人工智慧前瞻研究、跨院整合、產學合作、技術轉化與教育創新。'
  },
  en: {
    types: { press_release: 'Press release', report: 'Event report', coverage: 'Media coverage' },
    jumpLabel: 'Newsroom sections', top: 'Top stories', latest: 'All news', press: 'Press releases', video: 'Video news', coverage: 'Media coverage', media: 'Media resources',
    read: 'Read the story', original: 'Read the original', gallery: 'Photo gallery', files: 'Download', pages: n => `${n} pages`, videos: 'Watch the video', relatedVideos: 'Related video', storyVideo: 'Video', videoSource: 'Video: ', figures: 'Key figures',
    videoLang: { zh: 'Chinese', en: 'English', bilingual: 'Chinese and English labels' }, videoFormat: { landscape: 'landscape', short: 'vertical Short' },
    play: (t, d) => `Play video: ${t} (${d}, YouTube)`, videoNote: 'Videos play from YouTube once you select them.',
    story: 'Related story', other: '中文', otherLang: 'zh-Hant',
    contactHead: 'Press contact', contact: 'NTPU AI4X, Advanced Research Center for Cross-Disciplinary AI, National Taipei University', email: 'Email: ', phone: 'Phone: +886-2-8674-1111 ext. 66977', sep: ' | ',
    aboutHead: 'About NTPU AI4X',
    about: 'The Advanced Research Center for Cross-Disciplinary AI (NTPU AI4X) is a university-level research center at National Taipei University that began operations on August 1, 2026. It connects faculty members from seven colleges and university-wide units. Its three divisions, Industry Technology, Cross-domain Applications and Educational Innovation, advance AI research, cross-college integration, industry collaboration, technology transfer and educational innovation.'
  }
};
const PRESS_EMAIL = 'ai4x@gm.ntpu.edu.tw';
const HEADING_RE = /^(?:【([^】]+)】|\[([^\]]+)\])$/;

const label = (lang, item) => NEWSROOM[lang].types[item.news_type] || LANGS[lang].categories[item.category] || item.category_label || '';

/** Pixel size of a local JPEG or PNG, for width/height attributes (no layout jump). */
const sizeCache = new Map();
function imageSize(src) {
  if (sizeCache.has(src)) return sizeCache.get(src);
  const buf = readFileSync(join(ROOT, src));
  let size = null;
  if (buf[0] === 0x89) size = { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  else for (let i = 2; buf[0] === 0xff && i < buf.length;) {
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      size = { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
      break;
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  sizeCache.set(src, size);
  return size;
}

function imgTag(base, src, alt, { thumb, sizes, eager } = {}) {
  const size = imageSize(src);
  const set = thumb && size
    ? ` srcset="${esc(base + thumb)} ${imageSize(thumb).w}w, ${esc(base + src)} ${size.w}w" sizes="${sizes || '100vw'}"` : '';
  return `<img src="${esc(base + src)}"${set} alt="${esc(alt)}"${size ? ` width="${size.w}" height="${size.h}"` : ''}` +
    `${eager ? '' : ' loading="lazy"'} decoding="async" />`;
}

const figureHtml = (base, p, cls) => {
  const size = imageSize(p.src);
  // With a thumb, the story shows the smaller copy and the picture opens the full-size one.
  const img = p.thumb
    ? `<a href="${esc(base + p.src)}" target="_blank" rel="noopener">${imgTag(base, p.thumb, p.alt)}</a>`
    : imgTag(base, p.src, p.alt);
  return `<figure class="${cls}${size && size.h > size.w ? ' is-portrait' : ''}">${img}` +
    `${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}</figure>`;
};

/** Click-to-play card: nothing is requested from YouTube until it is selected (news-video.js). */
function videoCard(lang, base, item, v, storyHref) {
  const N = NEWSROOM[lang];
  const cover = v.poster || item.image?.src;
  const short = v.format === 'short';
  const href = short ? `https://www.youtube.com/shorts/${v.youtube_id}` : `https://www.youtube.com/watch?v=${v.youtube_id}`;
  return `<figure class="news-video${short ? ' is-short' : ''}"><a class="news-video__player" href="${href}" target="_blank" rel="noopener noreferrer"` +
    ` data-youtube="${esc(v.youtube_id)}" data-title="${esc(v.title)}" aria-label="${esc(N.play(v.title, v.duration))}">` +
    `${cover ? imgTag(base, cover, '') : ''}<span class="news-video__play" aria-hidden="true"></span><span class="news-video__time" aria-hidden="true">${esc(v.duration)}</span></a>` +
    `<figcaption><strong>${esc(v.title)}</strong><span>${N.videoLang[v.lang]}${N.sep}${N.videoFormat[v.format]}</span>` +
    `${v.source ? `<span>${N.videoSource}<a href="${esc(safeHttpUrl(v.source.url))}" target="_blank" rel="noopener noreferrer">${esc(v.source.name)}&nbsp;↗</a></span>` : ''}` +
    `${storyHref ? `<a class="card-link" href="${storyHref}">${N.story} <span class="arrow" aria-hidden="true">→</span></a>` : ''}</figcaption></figure>`;
}

const pressContact = lang => {
  const N = NEWSROOM[lang];
  return `${esc(N.contact)}<br />${N.email}<a href="mailto:${PRESS_EMAIL}">${PRESS_EMAIL}</a>${N.sep}${esc(N.phone)}`;
};

/** Escaped text with full URLs and e-mail addresses made clickable (same rule as linkText in news-detail.js). */
const LINK_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+,;=%]*[A-Za-z0-9/=_-]|[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
function linkText(text) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const own = m[0].startsWith(`${SITE}/`);
    const attrs = !m[0].startsWith('http') ? `href="mailto:${esc(m[0])}"`
      : `href="${esc(m[0])}"${own ? '' : ' target="_blank" rel="noopener noreferrer"'}`;
    out += `${esc(text.slice(last, m.index))}<a ${attrs}>${esc(m[0])}</a>`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

/** Text sections with their photos; `【…】` / `[…]` paragraphs become headings.
    Everything reads top to bottom: a section's photos always follow its text. */
function bodyHtml(item, assetBase) {
  const out = [];
  let section = 0;
  const photosOf = n => {
    const list = (item.photos || []).filter(p => p.after === n);
    if (list.length) out.push(`    <div class="news-photos">${list.map(p => figureHtml(assetBase, p, 'news-photo')).join('')}</div>`);
  };
  for (const text of (item.content || []).filter(Boolean)) {
    const heading = text.match(HEADING_RE);
    if (heading) {
      if (section) photosOf(section);
      section += 1;
      out.push(`    <h2 class="news-detail__heading">${esc(heading[1] || heading[2])}</h2>`);
    } else out.push(`    <p>${linkText(text)}</p>`);
  }
  if (section) photosOf(section);
  return out;
}

/** The article itself; news-detail.js adds only the date-based status badge. */
function articleHtml(lang, item, assetBase) {
  const L = LANGS[lang];
  const out = [];
  const N = NEWSROOM[lang];
  const category = label(lang, item);
  out.push('<article class="news-detail">');
  out.push(`  <div class="news-detail__meta"><span class="status-tag st-soon">${esc(category)}</span>` +
    `<span class="news-badge news-badge--${esc(item.source_type)}">${esc(L.sources[item.source_type] || '')}</span></div>`);
  out.push(`  <h1 class="news-detail__title">${esc(item.title)}</h1>`);
  // A story about a video uses the video's cover as its image: show the player only, not the same picture twice.
  const isVideoStory = !!item.image?.src && !!item.videos?.some(v => v.poster === item.image.src);
  const videos = item.videos?.length ? `  <section class="news-detail__videos"><h2 class="news-detail__subhead">${isVideoStory ? N.storyVideo : item.videos.every(v => v.source) ? N.relatedVideos : N.videos}</h2><div class="news-videos">` +
    item.videos.map(v => videoCard(lang, assetBase, item, v)).join('') + `</div><p class="news-videos__note">${N.videoNote}</p></section>` : '';
  const hasPicture = !!(item.image?.src && item.image?.alt);
  // Picture (or player) first, then the summary and facts below it.
  out.push(`  <div class="news-detail__lead${hasPicture ? ' has-media' : ''}">`);
  if (isVideoStory) out.push(videos);
  else if (hasPicture) {
    out.push(`  <figure class="news-detail__image">${imgTag(assetBase, item.image.src, item.image.alt, { thumb: item.image.thumb, sizes: '(min-width: 1000px) 900px, 100vw', eager: true })}` +
      `${item.image.caption ? `<figcaption>${esc(item.image.caption)}</figcaption>` : ''}</figure>`);
  }
  out.push('  <div class="news-detail__intro">');
  out.push(`  <p class="news-detail__summary">${esc(item.summary)}</p>`);
  if (item.stats?.length) {
    out.push(`  <dl class="news-stats" aria-label="${N.figures}">` +
      item.stats.map(s => `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join('') + '</dl>');
  }

  const facts = [
    ['publish_date', item.publish_date, true],
    ['event_date', item.event_date, true],
    ['deadline', item.deadline, true],
    ['location', item.location, false],
    ['eligibility', item.eligibility, false],
    ['organizers', (item.organizers || []).filter(Boolean).join(L.listSeparator), false]
  ].filter(([, value]) => !!value);
  if (facts.length) {
    out.push('  <dl class="news-detail__facts">');
    for (const [key, value, isDate] of facts) {
      const dd = isDate ? `<time datetime="${esc(value)}">${esc(value)}</time>` : esc(value);
      out.push(`    <dt>${esc(L.facts[key])}</dt><dd>${dd}</dd>`);
    }
    out.push('  </dl>');
  }

  out.push('  </div>', '  </div>');
  if (videos && !isVideoStory) out.push(videos);

  const body = bodyHtml(item, assetBase);
  if (body.length) out.push('  <div class="news-detail__content">', ...body, '  </div>');
  if (item.files?.length) {
    out.push(`  <section class="news-detail__files"><h2 class="news-detail__subhead">${N.files}</h2><ul class="news-files">` +
      item.files.map(f => {
        const mb = `${(statSync(join(ROOT, f.src)).size / 1e6).toFixed(1)} MB`;
        const info = [f.format, f.pages && N.pages(f.pages), mb].filter(Boolean).join(L.listSeparator);
        return `<li><a href="${esc(assetBase + f.src)}" target="_blank" rel="noopener">${esc(f.title)}</a> <span>${lang === 'zh' ? `（${info}）` : `(${info})`}</span></li>`;
      }).join('') + '</ul></section>');
  }
  const gallery = (item.photos || []).filter(p => !p.after);
  if (gallery.length) {
    out.push(`  <section class="news-detail__gallery"><h2 class="news-detail__subhead">${N.gallery}</h2>` +
      `<div class="news-photos">${gallery.map(p => figureHtml(assetBase, p, 'news-photo')).join('')}</div></section>`);
  }

  const tags = (item.tags || []).filter(Boolean);
  if (tags.length) {
    out.push(`  <div class="news-detail__tags"><h2 class="news-detail__subhead">${esc(L.keywords)}</h2><ul class="news-tags">` +
      tags.map(tag => `<li class="news-tag">${esc(tag)}</li>`).join('') + '</ul></div>');
  }

  const href = safeHttpUrl(item.external_url);
  const external = item.source_type === 'external';
  if (href) {
    out.push(`  <section class="news-detail__source"><h2 class="news-detail__subhead">${esc(external ? L.sourceHead : L.relatedHead)}</h2>` +
      `<p><a class="news-extlink" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(item.source_name || href)}` +
      '<span class="news-extlink__icon" aria-hidden="true">↗</span></a></p></section>');
  }
  if (external) {
    out.push(`  <aside class="news-disclaimer" aria-label="${esc(L.disclaimerTitle)}"><h2 class="news-disclaimer__title">${esc(L.disclaimerTitle)}</h2>` +
      `<p class="news-disclaimer__body">${esc(L.disclaimerBody)}</p></aside>`);
  }
  if (item.news_type === 'press_release') {
    out.push(`  <section class="news-detail__source"><h2 class="news-detail__subhead">${N.contactHead}</h2><p>${pressContact(lang)}</p></section>`);
  }
  out.push(`  <p class="news-detail__back"><a href="../news.html">${esc(L.back)}</a></p>`);
  out.push('</article>');
  return out.join('\n        ');
}

/** Relative URLs in the template are one directory too shallow for news/. */
function deepenRelativeUrls(html) {
  return html.replace(/\b(href|src|data-news-src|data-news-src-dev)="([^"]*)"/g, (match, attr, value) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/)/i.test(value) || value === '') return match;
    return `${attr}="../${value}"`;
  });
}

function buildNewsPage(lang, item, otherItem) {
  const L = LANGS[lang];
  let html = read(L.template);

  // <head>: everything from <title> to the last og: tag is page-specific.
  const headStart = html.indexOf('<title>');
  const ogImage = html.indexOf('<meta property="og:image"');
  const headEnd = html.indexOf('\n', ogImage);
  if (headStart < 0 || ogImage < 0) throw new Error(`${L.template}: <title> / og:image not found`);
  html = html.slice(0, headStart) + headBlock(lang, item, otherItem) + html.slice(headEnd);

  html = deepenRelativeUrls(html);

  // Language switches (header, footer) go to the same article in the other language.
  html = html.replace(/(<a href=")[^"]*(" class="(?:lang-switch|footer-lang)")/g, (m, a, b) => {
    const target = otherItem
      ? (lang === 'zh' ? `../../news/${item.id}.html` : `../zh/news/${item.id}.html`)
      : (lang === 'zh' ? '../../news.html' : '../zh/news.html');
    return `${a}${target}${b}`;
  });

  // Breadcrumb ends on the article title instead of a generic "Detail".
  html = html.replace(
    new RegExp(`(<span class="sep">/</span>)${L.crumbDetail}(</p>)`),
    `$1${esc(item.title)}$2`
  );

  // The detail container: pre-rendered article + what the script needs.
  const assetBase = lang === 'zh' ? '../../' : '../';
  html = html.replace(
    /<div data-news-detail([\s\S]*?)>\s*<p class="news-message">[^<]*<\/p>\s*<\/div>/,
    (m, attrs) => `<div data-news-detail${attrs}\n           data-news-id="${item.id}"\n           data-asset-base="${assetBase}">\n        ${articleHtml(lang, item, assetBase)}\n      </div>`
  );
  if (!html.includes(`data-news-id="${item.id}"`)) throw new Error(`${L.template}: detail container not found`);

  html = versionAssets(html);

  const note = `<!-- Generated by scripts/build-news-pages.mjs from ${L.data}. Do not edit by hand. -->`;
  return html.replace(/^(<!DOCTYPE html>\n)/i, `$1${note}\n`);
}

/* -------------------------------------------------------------------------
   sitemap.xml & llms.txt
   ------------------------------------------------------------------------- */

function pageMeta(path) {
  const html = read(path);
  const pick = re => (html.match(re) || [])[1] || '';
  return {
    url: pick(/<link rel="canonical" href="([^"]+)"/) || `${SITE}/${path}`,
    title: pick(/<title>([^<]*)<\/title>/).replace(/&amp;/g, '&'),
    description: pick(/<meta name="description" content="([^"]*)"/).replace(/&amp;/g, '&')
  };
}

function buildSitemap(news) {
  const urls = [];
  for (const lang of ['en', 'zh']) {
    for (const page of PAGES) urls.push({ loc: pageMeta(LANGS[lang].dir + page).url });
  }
  for (const lang of ['en', 'zh']) {
    for (const item of news[lang]) urls.push({ loc: pageUrl(lang, item.id), lastmod: item.publish_date });
  }
  for (const lang of ['en', 'zh']) {
    for (const f of FACULTY.faculty) urls.push({ loc: profileUrl(lang, f.id), lastmod: f.verification?.checked_on || FACULTY.updated });
    for (const m of AQUILA.members) urls.push({ loc: aquilaUrl(lang, m.id), lastmod: AQUILA.updated });
    for (const m of CENTER.staff) urls.push({ loc: staffUrl(lang, m.id), lastmod: CENTER.updated });
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(u => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n') +
    '\n</urlset>\n';
}

/** Plain list of every item, replaced by news-list.js once it has loaded. */
function prerenderNewsList(lang, items) {
  const L = LANGS[lang];
  const path = `${L.dir}news.html`;
  const html = read(path);
  const start = '<!-- news-list:start (generated by scripts/build-news-pages.mjs) -->';
  const end = '<!-- news-list:end -->';
  const sorted = [...items].sort((a, b) => (b.priority - a.priority) || String(b.publish_date).localeCompare(String(a.publish_date)));
  const list = [
    start,
    '          <ul class="news-prerender">',
    ...sorted.map(i => `            <li><a href="news/${i.id}.html">${esc(i.title)}</a> <time datetime="${esc(i.publish_date)}">${esc(i.publish_date)}</time></li>`),
    '          </ul>',
    `          ${end}`
  ].join('\n');
  let out;
  if (html.includes(start)) {
    out = html.replace(new RegExp(`${start.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${end}`), list);
  } else {
    out = html.replace(/(<div class="news-hub__results" data-news-results>\s*)<p class="news-message">[^<]*<\/p>/, `$1${list}`);
  }
  if (!out.includes(start)) throw new Error(`${path}: news results container not found`);
  return [path, versionAssets(newsroomSections(lang, items, out, path))];
}

/** Top stories, press releases, video, media coverage and the fact sheet on news.html.
    A section with nothing in it is left out, together with its jump link. */
function newsroomSections(lang, items, html, path) {
  const N = NEWSROOM[lang];
  const base = lang === 'zh' ? '../' : '';
  const byDate = [...items].sort((a, b) => String(b.publish_date).localeCompare(String(a.publish_date)) || b.priority - a.priority);
  const href = i => `news/${i.id}.html`;
  const time = d => `<time datetime="${esc(d)}">${esc(d)}</time>`;
  const arrow = '<span class="arrow" aria-hidden="true">→</span>';
  const meta = i => `<p class="news-story__meta"><span class="status-tag st-soon">${esc(label(lang, i))}</span>${time(i.event_date || i.publish_date)}</p>`;

  const stories = byDate.filter(i => i.news_type && i.source_type === 'internal' && i.image).slice(0, 4);
  const press = byDate.filter(i => i.news_type === 'press_release');
  const coverage = byDate.filter(i => i.news_type === 'coverage');
  // The lead story's video comes first, then the rest by date.
  const videos = [...byDate].sort((a, b) => (b === stories[0]) - (a === stories[0]))
    .flatMap(i => (i.videos || []).map(v => ({ i, v })));

  const jump = [[stories.length, 'top'], [true, 'latest'], [press.length, 'press'], [videos.length, 'video'], [coverage.length, 'coverage'], [true, 'media']]
    .filter(([on]) => on).map(([, id]) => `<a href="#${id}">${N[id]}</a>`).join('');
  const top = [`  <nav class="news-jump" aria-label="${N.jumpLabel}"><div class="wrap">${jump}</div></nav>`];
  if (stories.length) {
    const [lead, ...side] = stories;
    top.push(
      '  <section id="top" class="news-top">', '    <div class="wrap">',
      `      <h2 class="news-top__title">${N.top}</h2>`,
      `      <div class="news-top__grid${side.length ? '' : ' is-single'}">`,
      '        <article class="news-story news-story--lead">',
      `          <a class="news-story__image" href="${href(lead)}" tabindex="-1" aria-hidden="true">${imgTag(base, lead.image.src, '', { thumb: lead.image.thumb, sizes: '(min-width: 900px) 780px, 100vw', eager: true })}</a>`,
      `          <div class="news-story__body">${meta(lead)}<h3><a href="${href(lead)}">${esc(lead.title)}</a></h3><p>${esc(lead.summary)}</p>` +
        `<a class="card-link" href="${href(lead)}" aria-label="${esc(`${N.read}${lang === 'zh' ? '：' : ': '}${lead.title}`)}">${N.read} ${arrow}</a></div>`,
      '        </article>');
    if (side.length) {
      top.push('        <div class="news-top__side">', ...side.map(i =>
        `          <article class="news-story"><a class="news-story__image" href="${href(i)}" tabindex="-1" aria-hidden="true">${imgTag(base, i.image.thumb || i.image.src, '')}</a>` +
        `<div class="news-story__body">${meta(i)}<h3><a href="${href(i)}">${esc(i.title)}</a></h3></div></article>`), '        </div>');
    }
    top.push('      </div>', '    </div>', '  </section>');
  }
  html = fillMarkers(path, html, 'newsroom-top', top.join('\n'), /$^/, '  ');

  const head = (id) => `      <h2 class="news-section__title">${N[id]}</h2>`;
  const rows = [];
  if (press.length) {
    const otherDir = lang === 'zh' ? '../news/' : 'zh/news/';
    rows.push('  <section id="press" class="section-soft">', '    <div class="wrap">', head('press'), '      <ul class="news-rows">',
      ...press.map(i => `        <li>${time(i.publish_date)}<a class="news-rows__title" href="${href(i)}">${esc(i.title)}</a>` +
        `<a class="news-rows__lang" href="${otherDir}${i.id}.html" lang="${N.otherLang}" hreflang="${N.otherLang}">${N.other}</a></li>`),
      '      </ul>', '    </div>', '  </section>');
  }
  if (videos.length) {
    rows.push('  <section id="video">', '    <div class="wrap">', head('video'), `      <p class="news-videos__note">${N.videoNote}</p>`, '      <div class="news-videos">',
      ...videos.map(({ i, v }) => `        ${videoCard(lang, base, i, v, href(i))}`), '      </div>', '    </div>', '  </section>');
  }
  if (coverage.length) {
    rows.push('  <section id="coverage">', '    <div class="wrap">', head('coverage'), '      <ul class="news-rows">',
      ...coverage.map(i => `        <li>${time(i.publish_date)}<a class="news-rows__title" href="${href(i)}">${esc(i.title)}</a>` +
        `<a class="news-rows__lang" href="${esc(safeHttpUrl(i.external_url))}" target="_blank" rel="noopener noreferrer">${N.original} ↗</a></li>`),
      '      </ul>', '    </div>', '  </section>');
  }
  html = fillMarkers(path, html, 'newsroom-sections', rows.join('\n'), /$^/, '  ');

  return fillMarkers(path, html, 'newsroom-facts', [
    '      <div class="news-kit">',
    `        <div><h3>${N.aboutHead}</h3><p>${esc(N.about)}</p></div>`,
    `        <div><h3>${N.contactHead}</h3><p>${pressContact(lang)}</p></div>`,
    '      </div>'
  ].join('\n'), /$^/, '      ');
}

/* -------------------------------------------------------------------------
   Members (faculty directory) and projects: the same cards the browser
   scripts draw, written into the HTML so crawlers and no-JS readers get the
   content. faculty-directory.js / projects.js replace them once loaded.
   ------------------------------------------------------------------------- */

const GEN = name => [`<!-- ${name}:start (generated by scripts/build-news-pages.mjs) -->`, `<!-- ${name}:end -->`];
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Puts `body` between the named markers; on first run `fallback` locates the spot. */
function fillMarkers(path, html, name, body, fallback, indent) {
  const [start, end] = GEN(name);
  const block = `\n${indent}${start}\n${body}\n${indent}${end}\n${indent.slice(2)}`;
  let out;
  if (html.includes(start)) {
    out = html.replace(new RegExp(`\\s*${reEsc(start)}[\\s\\S]*?${reEsc(end)}\\s*`), () => block);
  } else {
    out = html.replace(fallback, (m, before = '', after = '') => `${before}${block}${after}`);
  }
  if (!out.includes(start)) throw new Error(`${path}: container for ${name} not found`);
  return out;
}

const FACULTY_I18N = {
  zh: { count: n => `共 ${n} 位 AI 教師`, expertise: '研究專長', degree: '最高學歷', courses: '開設 AI 課程',
    domains: '研究領域', email: 'Email：', web: '個人網頁：', profile: '查看個人頁面',
    byDomain: n => `以研究領域篩選：${n}`, byCollege: n => `以學院篩選：${n}` },
  en: { count: n => `${n} AI faculty members`, expertise: 'Expertise', degree: 'Highest degree', courses: 'AI courses taught',
    domains: 'Research domains', email: 'Email: ', web: 'Web: ', profile: 'View profile',
    byDomain: n => `Filter by research domain: ${n}`, byCollege: n => `Filter by college: ${n}` }
};

function facultyCard(f, i, lang, data) {
  const S = FACULTY_I18N[lang];
  const t = f[lang] || f.zh;
  const pad = '            ';
  const accent = ['', ' a2', ' a3', ' a4'][i % 4];
  const prefix = lang === 'zh' ? '../' : '';
  const college = data.colleges.find(c => c.key === f.college);
  const domains = f.domains.map(k => data.domains.find(d => d.key === k)).filter(Boolean);
  const altLang = lang === 'zh' ? 'en' : 'zh-Hant';
  const out = [`${pad}<article class="member-card card-accent${accent} faculty-card">`];
  out.push(f.photo
    ? `${pad}  ${photoLink(`members/${esc(f.id)}.html`, `<img class="member-photo" src="${esc(prefix + f.photo)}" alt="${esc(t.name)}" width="118" height="118" loading="lazy" decoding="async">`)}`
    : `${pad}  ${photoLink(`members/${esc(f.id)}.html`, `<span class="member-avatar">${esc(f.initials || '')}</span>`)}`);
  out.push(`${pad}  <div class="member-body">`);
  out.push(`${pad}    <div class="faculty-card__labels"><span class="member-role">${esc(t.role)}</span>` +
    (college ? `<button type="button" class="faculty-college" data-college-filter="${esc(f.college)}" aria-label="${esc(S.byCollege(college[lang]))}">${esc(college[lang])}</button>` : '') + '</div>');
  out.push(`${pad}    <h3 class="member-name"><a class="member-name__link" href="members/${esc(f.id)}.html">${esc(t.name)}</a>${t.alt_name ? `<span class="latin" lang="${altLang}">${esc(t.alt_name)}</span>` : ''}</h3>`);
  out.push(`${pad}    <p class="member-affil">${esc(t.affiliation)}</p>`);
  if (t.degree) out.push(`${pad}    <div class="member-facts"><div><strong>${S.degree}</strong>${esc(t.degree)}</div></div>`);
  if (t.expertise?.length) out.push(`${pad}    <div class="member-areas"><strong>${S.expertise}</strong><ul class="member-tags">${t.expertise.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>`);
  if (domains.length) out.push(`${pad}    <div class="member-areas"><strong>${S.domains}</strong><ul class="faculty-domains">${domains.map(d =>
    `<li><button type="button" class="faculty-domain" data-domain-filter="${esc(d.key)}" aria-label="${esc(S.byDomain(d[lang]))}">${esc(d[lang])}</button></li>`).join('')}</ul></div>`);
  if (t.courses) out.push(`${pad}    <div class="member-facts"><div><strong>${S.courses}</strong>${esc(t.courses)}</div></div>`);
  const meta = [];
  if (f.email) meta.push(`<li><strong>${S.email}</strong><a href="mailto:${esc(f.email)}">${esc(f.email)}</a></li>`);
  if (f.web) meta.push(`<li><strong>${S.web}</strong><a href="${esc(f.web)}" target="_blank" rel="noopener noreferrer">${esc(f.web.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></li>`);
  if (meta.length) out.push(`${pad}    <ul class="member-meta">${meta.join('')}</ul>`);
  out.push(`${pad}    <a class="card-link faculty-profile-link" href="members/${esc(f.id)}.html">${S.profile} <span class="arrow" aria-hidden="true">→</span></a>`);
  out.push(`${pad}  </div>`, `${pad}</article>`);
  return out.join('\n');
}

function prerenderMembers(lang) {
  const path = `${LANGS[lang].dir}members.html`;
  const data = JSON.parse(read('assets/data/faculty.json'));
  let html = read(path);
  html = fillMarkers(path, html, 'faculty-list',
    data.faculty.map((f, i) => facultyCard(f, i, lang, data)).join('\n'),
    /(<div class="member-grid" data-faculty-results>)\s*<p class="faculty-message">[^<]*<\/p>\s*(<\/div>)/, '          ');
  html = fillCenterCards(path, html, lang);
  html = fillMarkers(path, html, 'aquila-team', aquilaCards(lang),
    /(<p class="num-label mt-3 reveal">(?:Team members|團隊成員)<\/p>\s*<div class="member-grid mt-1">)[\s\S]*?(<\/div>\s*<\/div>\s*<\/section>)/, '        ');
  html = html.replace(/(src="[^"]*assets\/js\/faculty-directory\.js)(\?v=[^"]*)?"/, `$1?v=${DIRECTORY_VERSION}"`);
  html = html.replace(/(<p class="faculty-count" data-faculty-count aria-live="polite">)[^<]*(<\/p>)/,
    (m, a, b) => `${a}${FACULTY_I18N[lang].count(data.faculty.length)}${b}`);
  return [path, html];
}

const PROJECT_I18N = {
  zh: { projects: '合作計畫', partners: '合作單位', total: y => `${y} 學年度合作經費總額`,
    types: { industry: '企業合作', institute: '法人研究機構', government: '政府計畫' },
    projectNo: '計畫編號', period: '執行期間', pi: '計畫主持人', copi: '共同主持人', collabpi: '協同主持人', amount: '計畫經費',
    months: n => `${n} 個月`, sep: '、', to: ' 至 ', updated: '資料更新',
    date: (y, m, d) => `${y} 年 ${m} 月 ${d} 日`,
    tags: { hr: '人力資源', assessment: '智慧評量', transformation: '數位轉型', training: '教育訓練',
      esg: 'ESG 永續', materials: '循環材料', education: '課程教學', manufacturing: '智慧製造',
      agentic: 'Agentic AI', network: '開放網路',
      multimodal: '多模態 AI', healthcare: '醫療健康' } },
  en: { projects: 'Projects', partners: 'Partners', total: y => `Total funding, academic year ${y}`,
    types: { industry: 'Industry partners', institute: 'Research institutes', government: 'Government programs' },
    projectNo: 'Project No.', period: 'Period', pi: 'Principal investigator', copi: 'Co-investigator', collabpi: 'Collaborating investigators', amount: 'Funding',
    months: n => `${n} months`, sep: ', ', to: ' to ', updated: 'Updated',
    date: (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    tags: { hr: 'Human resources', assessment: 'AI assessment', transformation: 'Digital transformation',
      training: 'Training', esg: 'ESG', materials: 'Circular materials', education: 'Education',
      manufacturing: 'Smart manufacturing', agentic: 'Agentic AI', network: 'Open networks',
      multimodal: 'Multimodal AI', healthcare: 'Healthcare' } }
};
const PROJECT_TYPES = ['industry', 'institute', 'government'];
const money = n => `NT$ ${n.toLocaleString('en-US')}`;

/* No status tag here: it depends on today's date, so projects.js adds it. */
function projectCard(p, S) {
  const fmt = s => { const [y, m, d] = s.split('-').map(Number); return S.date(y, m, d); };
  const pad = '            ';
  const rows = [[S.period, `${fmt(p.start)}${S.to}${fmt(p.end)} (${S.months(p.duration_months)})`], [S.pi, p.pi]];
  if (p.co_pi?.length) rows.push([S.copi, p.co_pi.join(S.sep)]);
  if (p.collab_pi?.length) rows.push([S.collabpi, p.collab_pi.join(S.sep)]);
  if (typeof p.amount_ntd === 'number') rows.push([S.amount, money(p.amount_ntd)]);
  if (p.project_no) rows.push([S.projectNo, p.project_no]);
  return [
    `${pad}<article class="feature card-accent collab-card" id="${esc(p.id)}">`,
    `${pad}  <p class="collab-partner">${esc(p.partner)}</p>`,
    `${pad}  <h3>${esc(p.title)}</h3>`,
    `${pad}  <dl class="collab-meta">${rows.map(([k, v]) => `<div class="collab-row"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`,
    ...(p.tags?.length ? [`${pad}  <ul class="collab-tags">${p.tags.map(t => `<li>${esc(S.tags[t] || t)}</li>`).join('')}</ul>`] : []),
    `${pad}</article>`
  ].join('\n');
}

/* One tile per distinct partner in projects.*.json, in partners.json order
   (partners not listed there go last). Logo and website come from
   partners.json (matched by name); without a logo the tile shows the name only. */
function partnerTiles(lang, items) {
  const known = new Map(JSON.parse(read('assets/data/partners.json')).items.map(p => [p[lang], p]));
  const base = LANGS[lang].dir ? '../' : '';
  const names = new Set(PROJECT_TYPES.flatMap(type => items.filter(i => i.type === type).map(i => i.partner)));
  const order = [...known.keys()];
  const rank = name => (known.has(name) ? order.indexOf(name) : order.length);
  return [...names].sort((a, b) => rank(a) - rank(b)).map(name => {
    const p = known.get(name) || {};
    const logo = p.logo ? `<span class="collab-partner-logo"><img src="${base}${esc(p.logo)}" alt="" width="${p.width}" height="${p.height}" loading="lazy" decoding="async" /></span>` : '';
    const inner = `${logo}<span class="collab-partner-name">${esc(name)}${p.url ? ' <span aria-hidden="true">↗</span>' : ''}</span>`;
    return `        <li>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${inner}</a>` : `<div>${inner}</div>`}</li>`;
  }).join('\n');
}

function prerenderProjects(lang) {
  const path = `${LANGS[lang].dir}projects.html`;
  const S = PROJECT_I18N[lang];
  const { meta, items } = JSON.parse(read(`assets/data/projects.${lang}.json`));
  const groups = PROJECT_TYPES.map(type => [type, items.filter(i => i.type === type)]).filter(([, g]) => g.length);
  const stat = (v, l) => `        <div class="stat"><span class="n collab-n">${esc(v)}</span><span class="stat-label">${esc(l)}</span></div>`;
  let html = read(path);
  html = fillMarkers(path, html, 'collab-summary', [
    stat(String(items.length), S.projects),
    stat(String(new Set(items.map(i => i.partner)).size), S.partners),
    stat(money(meta.total_ntd), S.total(meta.academic_year))
  ].join('\n'), /(<div class="stat-grid collab-summary reveal" data-collab-summary>)(<\/div>)/, '        ');
  html = fillMarkers(path, html, 'collab-partners', partnerTiles(lang, items),
    /(<ul class="collab-partners" data-collab-partners>)(<\/ul>)/, '        ');
  html = fillMarkers(path, html, 'collab-nav',
    groups.map(([type, g]) => `        <a class="collab-nav__link" href="#collab-${type}">${esc(S.types[type])}<span class="collab-nav__count">${g.length}</span></a>`).join('\n'),
    /(<nav class="collab-nav reveal" data-collab-nav aria-label="[^"]*">)(<\/nav>)/, '        ');
  html = fillMarkers(path, html, 'collab-list', groups.map(([type, g]) => [
    `        <section class="collab-group" id="collab-${type}">`,
    `          <h2 class="collab-group__title">${esc(S.types[type])}</h2>`,
    '          <div class="feature-grid cols-2">',
    ...g.map(p => projectCard(p, S)),
    '          </div>',
    '        </section>'
  ].join('\n')).join('\n'),
    /(<div data-collab-src="[^"]*">)<p class="contact-note">[^<]*<\/p>(<\/div>)/, '        ');
  if (meta.updated) html = html.replace(/(<span data-collab-updated>)[^<]*(<\/span>)/, (m, a, b) => `${a}${S.updated}: ${esc(meta.updated)}${b}`);
  return [path, html];
}

/* -------------------------------------------------------------------------
   Faculty profile pages: members/<id>.html and zh/members/<id>.html, one per
   person in faculty.json. The page shell (header, nav, footer) comes from
   members.html so every profile matches the rest of the site.
   ------------------------------------------------------------------------- */

const FACULTY = JSON.parse(read('assets/data/faculty.json'));
const profileUrl = (lang, id) => `${SITE}/${LANGS[lang].dir}members/${id}.html`;
const DIRECTORY_VERSION = createHash('sha256').update(read('assets/js/faculty-directory.js')).digest('hex').slice(0, 10);

const PROFILE_I18N = {
  zh: {
    home: '首頁', members: '中心成員', directory: 'AI 教師名錄', titleSuffix: '中心成員 | NTPU AI4X',
    expertise: '研究專長', domains: '跨領域 AI 研究領域', degree: '學歷', courses: '開設 AI 課程',
    admin: '行政職務', distinctions: '榮譽與特殊職稱', contact: '聯絡方式', email: '寄送 Email', web: '個人網頁',
    college: '學院', related: '研究領域相近的教師', relatedLede: '與這位老師有共同 AI 研究領域的臺北大學教師。',
    sources: '資料來源', viewProfile: '查看個人頁面', back: '← 返回 AI 教師名錄',
    sharedDomains: n => `${n} 個共同領域`,
    domainLink: d => `瀏覽「${d}」領域的所有教師`,
    note: (date, mail) => `本頁資料彙整自國立臺北大學公開資訊，最後查核日期 ${date}。如需更正，請來信 ${mail}。`,
    collab: '想與這位老師合作？', collabBody: 'AI4X 中心協助媒合產學合作、研究計畫與 AI 教育訓練。', collabCta: '合作聯絡',
    desc: (t, rank, ex) => `${t.name}${t.alt_name ? `（${t.alt_name}）` : ''}，${t.affiliation}${rank}。研究專長：${ex}。國立臺北大學跨域人工智慧前瞻研究中心（AI4X）AI 教師名錄。`,
    sep: '、'
  },
  en: {
    home: 'Home', members: 'Members', directory: 'AI faculty directory', titleSuffix: 'Members | NTPU AI4X',
    expertise: 'Expertise', domains: 'Cross-disciplinary AI domains', degree: 'Education', courses: 'AI courses taught',
    admin: null, distinctions: null, contact: 'Contact', email: 'Send email', web: 'Personal website',
    college: 'College', related: 'Faculty in related fields', relatedLede: 'NTPU faculty who share AI research domains with this profile.',
    sources: 'Sources', viewProfile: 'View profile', back: '← Back to the AI faculty directory',
    sharedDomains: n => `${n} shared ${n === 1 ? 'domain' : 'domains'}`,
    domainLink: d => `Browse all faculty in ${d}`,
    note: (date, mail) => `Compiled from National Taipei University public information, last checked ${date}. For corrections, email ${mail}.`,
    collab: 'Interested in working together?', collabBody: 'AI4X connects NTPU faculty with industry partners, research projects and AI training.', collabCta: 'Contact AI4X',
    desc: (t, rank, ex) => `${t.name}${t.alt_name ? ` (${t.alt_name})` : ''}, ${rank}, ${t.affiliation}. Expertise: ${ex}. NTPU AI4X faculty directory.`,
    sep: ', '
  }
};
const CONTACT_MAIL = 'ai4x@gm.ntpu.edu.tw';

const CENTER = JSON.parse(read('assets/data/center-team.json'));
const centerRole = (f, lang) => CENTER.roles.find(r => r.faculty_id === f.id)?.[lang] || null;
const CENTER_I18N = {
  zh: { head: 'AI4X 中心職務', tel: '電話', office: '辦公室', fax: '傳真', lab: '實驗室', prefix: 'AI4X ' },
  en: { head: 'Role at AI4X', tel: 'Phone', office: 'Office', fax: 'Fax', lab: 'Laboratory', prefix: 'AI4X ' }
};
(function validateCenter() {
  for (const r of CENTER.roles) {
    if (!FACULTY.faculty.some(f => f.id === r.faculty_id)) throw new Error(`center-team.json: "${r.faculty_id}" is not in faculty.json`);
  }
  for (const m of CENTER.staff) {
    if (FACULTY.faculty.some(f => f.id === m.id)) throw new Error(`center-team.json: staff id "${m.id}" clashes with a faculty id`);
    if (m.photo && !existsSync(join(ROOT, m.photo))) throw new Error(`center-team.json: photo not found for ${m.id}`);
  }
})();

function factRows(role, C) {
  return ['tel', 'office', 'lab', 'fax'].filter(k => role[k]).map(k => `<div><dt>${esc(C[k])}</dt><dd>${esc(role[k])}</dd></div>`).join('');
}

function relatedFaculty(person, limit = 4) {
  return FACULTY.faculty
    .filter(o => o.id !== person.id)
    .map(o => ({ o, shared: o.domains.filter(d => person.domains.includes(d)).length, sameCollege: o.college === person.college }))
    .filter(x => x.shared > 0)
    .sort((a, b) => (b.shared - a.shared) || (b.sameCollege - a.sameCollege) || a.o.id.localeCompare(b.o.id))
    .slice(0, limit);
}

/* The portrait links to the same page as the name. It is skipped by keyboard
   and screen readers (tabindex -1, aria-hidden) so each card has one link
   stop per destination; the name link is the accessible one. */
const photoLink = (href, inner) => `<a class="member-photo-link" href="${href}" tabindex="-1" aria-hidden="true">${inner}</a>`;

function avatarHtml(f, t, root, size, cls = 'member-photo') {
  return f.photo
    ? `<img class="${cls}" src="${esc(root + f.photo)}" alt="${esc(t.name)}" width="${size}" height="${size}" decoding="async">`
    : `<span class="member-avatar ${cls === 'member-photo' ? '' : cls}" aria-hidden="true">${esc(f.initials || '')}</span>`;
}

function profileHead(lang, f) {
  const L = LANGS[lang];
  const S = PROFILE_I18N[lang];
  const t = f[lang] || f.zh;
  const rank = FACULTY.ranks.find(r => r.key === f.rank)?.[lang] || '';
  const url = profileUrl(lang, f.id);
  const title = `${t.name}${rank ? (lang === 'zh' ? ` ${rank}` : `, ${rank}`) : ''} | ${S.titleSuffix}`;
  const role = centerRole(f, lang);
  const lead = role ? (lang === 'zh' ? `AI4X ${role.title}。` : `AI4X ${role.title}. `) : '';
  const description = metaDescription(lead + S.desc(t, rank, (t.expertise || []).slice(0, 5).join(S.sep)));
  const image = f.photo ? `${SITE}/${f.photo}` : DEFAULT_IMAGE;
  const college = FACULTY.colleges.find(c => c.key === f.college);
  const checked = f.verification?.checked_on || FACULTY.updated;

  const person = {
    '@type': 'Person',
    '@id': `${profileUrl('en', f.id)}#person`,
    name: t.name,
    ...(t.alt_name ? { alternateName: t.alt_name } : {}),
    jobTitle: t.role,
    ...(f.photo ? { image } : {}),
    ...(f.email ? { email: `mailto:${f.email}` } : {}),
    url,
    ...(f.web ? { sameAs: [f.web] } : {}),
    ...(t.expertise?.length ? { knowsAbout: t.expertise } : {}),
    worksFor: {
      '@type': 'CollegeOrUniversity',
      name: lang === 'zh' ? '國立臺北大學' : 'National Taipei University',
      url: 'https://www.ntpu.edu.tw/',
      ...(college ? { department: { '@type': 'Organization', name: t.affiliation } } : {})
    },
    affiliation: { '@id': ORG['@id'], '@type': 'ResearchOrganization', name: ORG.name },
    ...(role ? {
      memberOf: { '@type': 'OrganizationRole', roleName: role.title, memberOf: { '@id': ORG['@id'] } },
      ...(role.tel ? { telephone: role.tel } : {})
    } : {})
  };
  const page = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    name: title,
    inLanguage: L.hreflang,
    dateModified: checked,
    isPartOf: { '@id': `${SITE}/#website` },
    mainEntity: person
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: S.home, item: `${SITE}/${L.dir}index.html` },
      { '@type': 'ListItem', position: 2, name: S.members, item: `${SITE}/${L.dir}members.html` },
      { '@type': 'ListItem', position: 3, name: t.name, item: url }
    ]
  };
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${profileUrl('en', f.id)}" />`,
    `<link rel="alternate" hreflang="zh-Hant-TW" href="${profileUrl('zh', f.id)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${profileUrl('en', f.id)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="NTPU AI4X" />`,
    `<meta property="og:locale" content="${L.ogLocale}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'zh' ? 'en_US' : 'zh_TW'}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    ...(f.photo
      ? [`<meta property="og:image:width" content="440" />`, `<meta property="og:image:height" content="440" />`, `<meta property="og:image:alt" content="${esc(t.name)}" />`]
      : [`<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`, `<meta property="og:image:alt" content="${esc(DEFAULT_IMAGE_ALT)}" />`]),
    `<meta name="twitter:card" content="${f.photo ? 'summary' : 'summary_large_image'}" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">\n${jsonLd(page)}\n  </script>`,
    `<script type="application/ld+json">\n${jsonLd(breadcrumb)}\n  </script>`
  ].join('\n  ');
}

/* Written with paths relative to the language root (members.html, assets/…
   via `root`); deepenRelativeUrls then moves them one directory down. */
function profileMain(lang, f) {
  const S = PROFILE_I18N[lang];
  const t = f[lang] || f.zh;
  const root = lang === 'zh' ? '../' : '';
  const altLang = lang === 'zh' ? 'en' : 'zh-Hant';
  const rank = FACULTY.ranks.find(r => r.key === f.rank)?.[lang] || '';
  const college = FACULTY.colleges.find(c => c.key === f.college);
  const domains = f.domains.map(k => FACULTY.domains.find(d => d.key === k)).filter(Boolean);
  const education = f.education?.[lang]?.length ? f.education[lang] : (t.degree ? [t.degree] : []);
  const checked = f.verification?.checked_on || FACULTY.updated;
  const sources = (f.verification?.sources || []).map(safeHttpUrl).filter(Boolean);
  const pretty = u => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const block = (title, body, id) => `          <section class="profile-block"${id ? ` id="${id}"` : ''}>\n            <h2 class="profile-block__title">${esc(title)}</h2>\n            ${body}\n          </section>`;

  const blocks = [];
  const role = centerRole(f, lang);
  const C = CENTER_I18N[lang];
  if (role) blocks.push(block(C.head, `<p class="profile-center__title">${esc(role.title)}</p>\n            <p class="profile-center__bio">${esc(role.bio)}</p>` +
    (factRows(role, C) ? `\n            <dl class="profile-facts">${factRows(role, C)}</dl>` : ''), 'center-role'));
  if (t.expertise?.length) blocks.push(block(S.expertise, `<ul class="member-tags profile-tags">${t.expertise.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, 'expertise'));
  if (domains.length) blocks.push(block(S.domains, `<ul class="profile-domains">${domains.map(d =>
    `<li><a class="faculty-domain" href="members.html?domain=${esc(d.key)}#ai-professors" title="${esc(S.domainLink(d[lang]))}">${esc(d[lang])}</a></li>`).join('')}</ul>`, 'domains'));
  if (education.length) blocks.push(block(S.degree, `<ul class="profile-list">${education.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, 'education'));
  if (t.courses) blocks.push(block(S.courses, `<ul class="profile-list">${t.courses.split(lang === 'zh' ? /、/ : /;\s*/).filter(Boolean).map(c => `<li>${esc(c.trim())}</li>`).join('')}</ul>`, 'courses'));
  if (S.admin && f.administrative_roles_zh?.length) blocks.push(block(S.admin, `<ul class="profile-list">${f.administrative_roles_zh.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`));
  if (S.distinctions && f.distinctions_zh?.length) blocks.push(block(S.distinctions, `<ul class="profile-list">${f.distinctions_zh.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`));
  blocks.push(block(S.sources, [
    sources.length ? `<ul class="profile-list profile-sources">${sources.map(u => `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(pretty(u))}</a></li>`).join('')}</ul>` : '',
    `<p class="profile-note">${esc(S.note(checked, CONTACT_MAIL)).replace(esc(CONTACT_MAIL), `<a href="mailto:${CONTACT_MAIL}">${CONTACT_MAIL}</a>`)}</p>`
  ].filter(Boolean).join('\n            '), 'sources'));

  const actions = [];
  if (f.email) actions.push(`<a class="btn btn-primary" href="mailto:${esc(f.email)}">${esc(S.email)}</a>`);
  if (f.web) actions.push(`<a class="btn btn-ghost" href="${esc(f.web)}" target="_blank" rel="noopener noreferrer">${esc(S.web)} <span aria-hidden="true">↗</span></a>`);
  const contact = [];
  if (f.email) contact.push(`<li><strong>Email</strong><a href="mailto:${esc(f.email)}">${esc(f.email)}</a></li>`);
  if (f.web) contact.push(`<li><strong>${esc(S.web)}</strong><a href="${esc(f.web)}" target="_blank" rel="noopener noreferrer">${esc(pretty(f.web))}</a></li>`);

  const related = relatedFaculty(f);
  const relatedHtml = related.length ? [
    '  <section class="section-soft profile-related" aria-labelledby="related-title">',
    '    <div class="wrap">',
    `      <h2 id="related-title">${esc(S.related)}</h2>`,
    `      <p class="lede">${esc(S.relatedLede)}</p>`,
    '      <ul class="profile-related__grid">',
    ...related.map(({ o, shared }) => {
      const ot = o[lang] || o.zh;
      return `        <li><a class="profile-mini" href="members/${o.id}.html">${avatarHtml(o, ot, root, 64, 'profile-mini__photo')}` +
        `<span class="profile-mini__text"><span class="profile-mini__name">${esc(ot.name)}</span>` +
        `<span class="profile-mini__affil">${esc(ot.affiliation)}</span>` +
        `<span class="profile-mini__shared">${esc(S.sharedDomains(shared))}</span></span></a></li>`;
    }),
    '      </ul>',
    '    </div>',
    '  </section>'
  ].join('\n') : '';

  return `
  <section id="main-content" class="page-hero profile-hero" tabindex="-1">
    <div class="wrap">
      <p class="breadcrumb"><a href="index.html">${esc(S.home)}</a><span class="sep">/</span><a href="members.html${role ? '' : '#ai-professors'}">${esc(S.members)}</a><span class="sep">/</span><span aria-current="page">${esc(t.name)}</span></p>
    </div>
  </section>

  <section class="profile">
    <div class="wrap profile-layout">
      <aside class="profile-card member-card card-accent">
        ${avatarHtml(f, t, root, 220).replace('class="member-photo"', 'class="member-photo profile-photo"').replace('class="member-avatar "', 'class="member-avatar profile-photo"')}
        <div class="profile-card__body">
          <div class="faculty-card__labels">${role ? `<span class="member-role profile-center-chip">${esc(C.prefix + role.title)}</span>` : ''}${rank ? `<span class="member-role">${esc(rank)}</span>` : ''}${college ? `<a class="faculty-college" href="members.html?college=${esc(f.college)}#ai-professors">${esc(college[lang])}</a>` : ''}</div>
          <h1 class="profile-name">${esc(t.name)}${t.alt_name ? `<span class="latin" lang="${altLang}">${esc(t.alt_name)}</span>` : ''}</h1>
          ${t.role && t.role !== rank ? `<p class="profile-role">${esc(t.role)}</p>` : ''}
          <p class="member-affil">${esc(t.affiliation)}</p>
          ${actions.length ? `<div class="profile-actions">${actions.join('')}</div>` : ''}
          ${contact.length ? `<ul class="member-meta profile-contact" aria-label="${esc(S.contact)}">${contact.join('')}</ul>` : ''}
        </div>
      </aside>
      <div class="profile-content">
${blocks.join('\n')}
          <p class="profile-back"><a href="members.html#ai-professors">${esc(S.back)}</a></p>
      </div>
    </div>
  </section>
${relatedHtml}
  <section class="section-tint">
    <div class="wrap tc">
      <h2 class="mt-1" style="margin-inline:auto;max-width:24ch">${esc(S.collab)}</h2>
      <p class="lede" style="margin-inline:auto">${esc(S.collabBody)}</p>
      <div class="cta-actions" style="justify-content:center">
        <a href="contact.html" class="btn btn-primary">${esc(S.collabCta)} <span class="arrow">→</span></a>
        <a href="members.html#ai-professors" class="btn btn-ghost">${esc(S.directory)}</a>
      </div>
    </div>
  </section>
  `;
}

/** Wraps `head` + `main` in the members.html header and footer. `main` uses
    paths relative to the language root; `depth` is how many folders below it
    the page lives. `switchTo` is the other-language page, from the root too. */
function renderInMembersShell(lang, head, main, switchTo, depth, source) {
  const shellPath = `${LANGS[lang].dir}members.html`;
  const shell = read(shellPath);
  const headStart = shell.indexOf('<title>');
  const iconAt = shell.indexOf('<link rel="icon"');
  const headClose = shell.indexOf('</head>');
  const mainOpen = shell.indexOf('<main id="main">');
  const mainClose = shell.indexOf('</main>');
  if ([headStart, iconAt, headClose, mainOpen, mainClose].some(i => i < 0)) throw new Error(`${shellPath}: page shell markers not found`);
  const headTail = shell.slice(iconAt, headClose).replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  let html = shell.slice(0, headStart) + head + '\n  ' + headTail.trimEnd() + '\n' +
    shell.slice(headClose, mainOpen) + '<main id="main">' + main + shell.slice(mainClose);
  html = html.replace(/\s*<script type="module" src="[^"]*faculty-directory\.js[^"]*"><\/script>/, '');
  // Language switch and the footer's other-edition link go to the same person.
  const counterpart = lang === 'zh' ? '../members.html' : 'zh/members.html';
  html = html.split(`href="${counterpart}"`).join(`href="${switchTo}"`);
  for (let i = 0; i < depth; i++) html = deepenRelativeUrls(html);
  const note = `<!-- Generated by scripts/build-news-pages.mjs from ${source}. Do not edit by hand. -->`;
  return html.replace(/^(<!DOCTYPE html>\n)/i, `$1${note}\n`);
}

function buildProfilePage(lang, f) {
  const switchTo = lang === 'zh' ? `../members/${f.id}.html` : `zh/members/${f.id}.html`;
  return renderInMembersShell(lang, profileHead(lang, f), profileMain(lang, f), switchTo, 1, 'assets/data/faculty.json');
}

/* -------------------------------------------------------------------------
   AI Aquila R&D team: cards on members.html and one page per student at
   members/aquila/<id>.html (zh/members/aquila/<id>.html), from aquila.json.
   The two faculty advisors already have faculty profile pages.
   ------------------------------------------------------------------------- */

const AQUILA = JSON.parse(read('assets/data/aquila.json'));
const aquilaUrl = (lang, id) => `${SITE}/${LANGS[lang].dir}members/aquila/${id}.html`;

(function validateAquila() {
  const ids = new Set();
  for (const m of AQUILA.members) {
    if (!/^[a-z0-9-]+$/.test(m.id) || ids.has(m.id)) throw new Error(`aquila.json: bad or duplicate id "${m.id}"`);
    ids.add(m.id);
    for (const lang of ['zh', 'en']) {
      const t = m[lang];
      if (!t?.name || !t.program || !Array.isArray(t.focus) || !t.focus.length) throw new Error(`aquila.json: ${m.id}.${lang} needs name, program and focus`);
    }
    if (m.photo && !existsSync(join(ROOT, m.photo))) throw new Error(`aquila.json: photo not found for ${m.id}: ${m.photo}`);
    if (m.web && !safeHttpUrl(m.web)) throw new Error(`aquila.json: ${m.id}.web must be an http(s) URL`);
  }
  for (const id of AQUILA.advisors) {
    if (!FACULTY.faculty.some(f => f.id === id)) throw new Error(`aquila.json: advisor "${id}" is not in faculty.json`);
  }
})();

const AQUILA_I18N = {
  zh: {
    home: '首頁', members: '中心成員', team: 'AI Aquila 研發團隊', role: '團隊成員', titleSuffix: 'AI Aquila 研發團隊 | NTPU AI4X',
    focus: '研究方向', program: '就讀系所', teamHead: '所屬團隊', advisors: '指導教授', others: '其他團隊成員',
    web: '個人網頁', teamSite: '團隊網站', profile: '查看個人頁面', back: '← 返回 AI Aquila 研發團隊',
    note: mail => `本頁資料由 AI4X 中心彙整。如需更正，請來信 ${mail}。`,
    desc: (t, team) => `${t.name}${t.alt_name ? `（${t.alt_name}）` : ''}，國立臺北大學${t.program}，${team}成員。研究方向：${t.focus.join('、')}。`,
    sep: '、'
  },
  en: {
    home: 'Home', members: 'Members', team: 'AI Aquila R&D team', role: 'Team member', titleSuffix: 'AI Aquila R&D Team | NTPU AI4X',
    focus: 'Focus', program: 'Program', teamHead: 'Team', advisors: 'Faculty advisors', others: 'Other team members',
    web: 'Personal website', teamSite: 'Team website', profile: 'View profile', back: '← Back to the AI Aquila R&D team',
    note: mail => `Compiled by the AI4X center. For corrections, email ${mail}.`,
    desc: (t, team) => `${t.name}${t.alt_name ? ` (${t.alt_name})` : ''}, ${t.program}, National Taipei University; member of the ${team}. Focus: ${t.focus.join(', ')}.`,
    sep: ', '
  }
};

function miniCard(href, photoHtml, name, affil, extra) {
  return `        <li><a class="profile-mini" href="${href}">${photoHtml}<span class="profile-mini__text">` +
    `<span class="profile-mini__name">${esc(name)}</span><span class="profile-mini__affil">${esc(affil)}</span>` +
    (extra ? `<span class="profile-mini__shared">${esc(extra)}</span>` : '') + '</span></a></li>';
}

function aquilaHead(lang, m) {
  const L = LANGS[lang];
  const S = AQUILA_I18N[lang];
  const t = m[lang];
  const team = AQUILA.team[lang];
  const url = aquilaUrl(lang, m.id);
  const title = `${t.name} | ${S.titleSuffix}`;
  const description = metaDescription(S.desc(t, team.name));
  const image = m.photo ? `${SITE}/${m.photo}` : DEFAULT_IMAGE;
  const page = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url,
    name: title,
    inLanguage: L.hreflang,
    dateModified: AQUILA.updated,
    isPartOf: { '@id': `${SITE}/#website` },
    mainEntity: {
      '@type': 'Person',
      '@id': `${aquilaUrl('en', m.id)}#person`,
      name: t.name,
      ...(t.alt_name ? { alternateName: t.alt_name } : {}),
      description: t.program,
      ...(m.photo ? { image } : {}),
      url,
      ...(m.web ? { sameAs: [m.web] } : {}),
      knowsAbout: t.focus,
      affiliation: { '@type': 'CollegeOrUniversity', name: lang === 'zh' ? '國立臺北大學' : 'National Taipei University', url: 'https://www.ntpu.edu.tw/' },
      memberOf: { '@type': 'Organization', name: AQUILA.team.en.name, url: AQUILA.team.url, parentOrganization: { '@id': ORG['@id'] } }
    }
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: S.home, item: `${SITE}/${L.dir}index.html` },
      { '@type': 'ListItem', position: 2, name: S.members, item: `${SITE}/${L.dir}members.html` },
      { '@type': 'ListItem', position: 3, name: S.team, item: `${SITE}/${L.dir}members.html#rd-team` },
      { '@type': 'ListItem', position: 4, name: t.name, item: url }
    ]
  };
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${aquilaUrl('en', m.id)}" />`,
    `<link rel="alternate" hreflang="zh-Hant-TW" href="${aquilaUrl('zh', m.id)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${aquilaUrl('en', m.id)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="NTPU AI4X" />`,
    `<meta property="og:locale" content="${L.ogLocale}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'zh' ? 'en_US' : 'zh_TW'}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    ...(m.photo
      ? [`<meta property="og:image:width" content="440" />`, `<meta property="og:image:height" content="440" />`, `<meta property="og:image:alt" content="${esc(t.name)}" />`]
      : [`<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`, `<meta property="og:image:alt" content="${esc(DEFAULT_IMAGE_ALT)}" />`]),
    `<meta name="twitter:card" content="${m.photo ? 'summary' : 'summary_large_image'}" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">\n${jsonLd(page)}\n  </script>`,
    `<script type="application/ld+json">\n${jsonLd(breadcrumb)}\n  </script>`
  ].join('\n  ');
}

function aquilaMain(lang, m) {
  const S = AQUILA_I18N[lang];
  const P = PROFILE_I18N[lang];
  const t = m[lang];
  const team = AQUILA.team[lang];
  const root = lang === 'zh' ? '../' : '';
  const altLang = lang === 'zh' ? 'en' : 'zh-Hant';
  const photo = m.photo
    ? `<img class="member-photo profile-photo" src="${esc(root + m.photo)}" alt="${esc(t.name)}" width="220" height="220" decoding="async">`
    : `<span class="member-avatar profile-photo" aria-hidden="true">${esc(t.alt_name?.[0] || t.name[0])}</span>`;
  const block = (title, body, id) => `          <section class="profile-block" id="${id}">\n            <h2 class="profile-block__title">${esc(title)}</h2>\n            ${body}\n          </section>`;
  const actions = [];
  if (m.web) actions.push(`<a class="btn btn-primary" href="${esc(m.web)}" target="_blank" rel="noopener noreferrer">${esc(S.web)} <span aria-hidden="true">↗</span></a>`);
  actions.push(`<a class="btn btn-ghost" href="${esc(AQUILA.team.url)}" target="_blank" rel="noopener noreferrer">${esc(S.teamSite)} <span aria-hidden="true">↗</span></a>`);

  const advisors = AQUILA.advisors.map(id => FACULTY.faculty.find(f => f.id === id));
  const advisorList = `<ul class="profile-related__grid profile-related__grid--inline">\n${advisors.map(f => {
    const ft = f[lang] || f.zh;
    return miniCard(`members/${f.id}.html`, avatarHtml(f, ft, root, 64, 'profile-mini__photo'), ft.name, ft.affiliation);
  }).join('\n')}\n            </ul>`;
  const others = AQUILA.members.filter(o => o.id !== m.id);
  const blocks = [
    block(S.focus, `<ul class="member-tags profile-tags">${t.focus.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, 'focus'),
    block(S.teamHead, `<p class="profile-team"><strong>${esc(team.name)}</strong><br>${esc(team.description)}</p>\n            <p class="profile-sources"><a href="${esc(AQUILA.team.url)}" target="_blank" rel="noopener noreferrer">${esc(AQUILA.team.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></p>`, 'team'),
    block(S.advisors, advisorList, 'advisors'),
    `          <p class="profile-note">${esc(S.note(CONTACT_MAIL)).replace(esc(CONTACT_MAIL), `<a href="mailto:${CONTACT_MAIL}">${CONTACT_MAIL}</a>`)}</p>`
  ];
  return `
  <section id="main-content" class="page-hero profile-hero" tabindex="-1">
    <div class="wrap">
      <p class="breadcrumb"><a href="index.html">${esc(S.home)}</a><span class="sep">/</span><a href="members.html">${esc(S.members)}</a><span class="sep">/</span><a href="members.html#rd-team">${esc(S.team)}</a><span class="sep">/</span><span aria-current="page">${esc(t.name)}</span></p>
    </div>
  </section>

  <section class="profile">
    <div class="wrap profile-layout">
      <aside class="profile-card member-card card-accent">
        ${photo}
        <div class="profile-card__body">
          <div class="faculty-card__labels"><span class="member-role">${esc(S.role)}</span><a class="faculty-college" href="members.html#rd-team">AI Aquila</a></div>
          <h1 class="profile-name">${esc(t.name)}${t.alt_name ? `<span class="latin" lang="${altLang}">${esc(t.alt_name)}</span>` : ''}</h1>
          <p class="member-affil">${esc(t.program)}</p>
          <div class="profile-actions">${actions.join('')}</div>
        </div>
      </aside>
      <div class="profile-content">
${blocks.join('\n')}
          <p class="profile-back"><a href="members.html#rd-team">${esc(S.back)}</a></p>
      </div>
    </div>
  </section>

  <section class="section-soft profile-related" aria-labelledby="related-title">
    <div class="wrap">
      <h2 id="related-title">${esc(S.others)}</h2>
      <ul class="profile-related__grid">
${others.map(o => {
  const ot = o[lang];
  const ph = o.photo ? `<img class="profile-mini__photo" src="${esc(root + o.photo)}" alt="${esc(ot.name)}" width="64" height="64" decoding="async">` : '';
  return miniCard(`members/aquila/${o.id}.html`, ph, ot.name, ot.program, ot.focus.join(S.sep));
}).join('\n')}
      </ul>
    </div>
  </section>

  <section class="section-tint">
    <div class="wrap tc">
      <h2 class="mt-1" style="margin-inline:auto;max-width:24ch">${esc(P.collab)}</h2>
      <p class="lede" style="margin-inline:auto">${esc(P.collabBody)}</p>
      <div class="cta-actions" style="justify-content:center">
        <a href="contact.html" class="btn btn-primary">${esc(P.collabCta)} <span class="arrow">→</span></a>
        <a href="members.html#rd-team" class="btn btn-ghost">${esc(S.team)}</a>
      </div>
    </div>
  </section>
  `;
}

function buildAquilaPage(lang, m) {
  const switchTo = lang === 'zh' ? `../members/aquila/${m.id}.html` : `zh/members/aquila/${m.id}.html`;
  return renderInMembersShell(lang, aquilaHead(lang, m), aquilaMain(lang, m), switchTo, 2, 'assets/data/aquila.json');
}

const staffUrl = (lang, id) => `${SITE}/${LANGS[lang].dir}members/${id}.html`;
const STAFF_I18N = {
  zh: { home: '首頁', members: '中心成員', duties: '職責', services: '可協助事項', contact: '聯絡方式', email: '寄送 Email', inquiry: '線上洽詢表單',
    titleSuffix: '中心成員 | NTPU AI4X', back: '← 返回中心成員', team: '中心團隊',
    desc: t => `${t.name}（${t.alt_name}），${t.affiliation}${t.title}，${t.role}。${t.bio}` },
  en: { home: 'Home', members: 'Members', duties: 'Responsibilities', services: 'Can help with', contact: 'Contact', email: 'Send email', inquiry: 'Online inquiry form',
    titleSuffix: 'Members | NTPU AI4X', back: '← Back to members', team: 'Center leadership',
    desc: t => `${t.name} (${t.alt_name}), ${t.title}, ${t.affiliation}. ${t.role}: ${t.bio}` }
};

function staffHead(lang, m) {
  const L = LANGS[lang];
  const S = STAFF_I18N[lang];
  const t = m[lang];
  const url = staffUrl(lang, m.id);
  const title = `${t.name} ${lang === 'zh' ? t.title : `, ${t.title}`} | ${S.titleSuffix}`.replace(' ,', ',');
  const description = metaDescription(S.desc(t));
  const image = m.photo ? `${SITE}/${m.photo}` : DEFAULT_IMAGE;
  const page = {
    '@context': 'https://schema.org', '@type': 'ProfilePage', url, name: title, inLanguage: L.hreflang,
    dateModified: CENTER.updated, isPartOf: { '@id': `${SITE}/#website` },
    mainEntity: {
      '@type': 'Person', '@id': `${staffUrl('en', m.id)}#person`, name: t.name, alternateName: t.alt_name,
      jobTitle: t.title, ...(m.photo ? { image } : {}), email: `mailto:${m.email}`, ...(t.tel ? { telephone: t.tel } : {}), url,
      worksFor: { '@id': ORG['@id'], '@type': 'ResearchOrganization', name: ORG.name }
    }
  };
  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: S.home, item: `${SITE}/${L.dir}index.html` },
      { '@type': 'ListItem', position: 2, name: S.members, item: `${SITE}/${L.dir}members.html` },
      { '@type': 'ListItem', position: 3, name: t.name, item: url }
    ]
  };
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large" />`,
    `<link rel="canonical" href="${url}" />`,
    `<link rel="alternate" hreflang="en" href="${staffUrl('en', m.id)}" />`,
    `<link rel="alternate" hreflang="zh-Hant-TW" href="${staffUrl('zh', m.id)}" />`,
    `<link rel="alternate" hreflang="x-default" href="${staffUrl('en', m.id)}" />`,
    `<meta property="og:type" content="profile" />`,
    `<meta property="og:site_name" content="NTPU AI4X" />`,
    `<meta property="og:locale" content="${L.ogLocale}" />`,
    `<meta property="og:locale:alternate" content="${lang === 'zh' ? 'en_US' : 'zh_TW'}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${image}" />`,
    `<meta property="og:image:alt" content="${esc(t.name)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${image}" />`,
    `<script type="application/ld+json">\n${jsonLd(page)}\n  </script>`,
    `<script type="application/ld+json">\n${jsonLd(breadcrumb)}\n  </script>`
  ].join('\n  ');
}

function staffMain(lang, m) {
  const S = STAFF_I18N[lang];
  const P = PROFILE_I18N[lang];
  const C = CENTER_I18N[lang];
  const t = m[lang];
  const root = lang === 'zh' ? '../' : '';
  const altLang = lang === 'zh' ? 'en' : 'zh-Hant';
  const block = (title, body, id) => `          <section class="profile-block" id="${id}">\n            <h2 class="profile-block__title">${esc(title)}</h2>\n            ${body}\n          </section>`;
  const leaders = CENTER.roles.map(r => ({ r, f: FACULTY.faculty.find(x => x.id === r.faculty_id) }));
  return `
  <section id="main-content" class="page-hero profile-hero" tabindex="-1">
    <div class="wrap">
      <p class="breadcrumb"><a href="index.html">${esc(S.home)}</a><span class="sep">/</span><a href="members.html#administration">${esc(S.members)}</a><span class="sep">/</span><span aria-current="page">${esc(t.name)}</span></p>
    </div>
  </section>

  <section class="profile">
    <div class="wrap profile-layout">
      <aside class="profile-card member-card card-accent">
        ${m.photo ? `<img class="member-photo profile-photo" src="${esc(root + m.photo)}" alt="${esc(t.name)}" width="220" height="220" decoding="async">` : ''}
        <div class="profile-card__body">
          <div class="faculty-card__labels"><span class="member-role profile-center-chip">${esc(C.prefix + t.role)}</span><span class="member-role">${esc(t.title)}</span></div>
          <h1 class="profile-name">${esc(t.name)}<span class="latin" lang="${altLang}">${esc(t.alt_name)}</span></h1>
          <p class="member-affil">${esc(t.affiliation)}</p>
          <div class="profile-actions"><a class="btn btn-primary" href="mailto:${esc(m.email)}">${esc(S.email)}</a><a class="btn btn-ghost" href="contact.html">${esc(S.inquiry)}</a></div>
          <ul class="member-meta profile-contact" aria-label="${esc(S.contact)}"><li><strong>Email</strong><a href="mailto:${esc(m.email)}">${esc(m.email)}</a></li>${t.tel ? `<li><strong>${esc(C.tel)}</strong>${esc(t.tel)}</li>` : ''}${t.office ? `<li><strong>${esc(C.office)}</strong>${esc(t.office)}</li>` : ''}</ul>
        </div>
      </aside>
      <div class="profile-content">
${block(S.duties, `<p class="profile-center__bio">${esc(t.bio)}</p>`, 'duties')}
${block(S.services, `<ul class="member-tags profile-tags">${t.services.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`, 'services')}
          <p class="profile-back"><a href="members.html#administration">${esc(S.back)}</a></p>
      </div>
    </div>
  </section>

  <section class="section-soft profile-related" aria-labelledby="related-title">
    <div class="wrap">
      <h2 id="related-title">${esc(S.team)}</h2>
      <ul class="profile-related__grid">
${leaders.map(({ r, f }) => { const ft = f[lang] || f.zh; return miniCard(`members/${f.id}.html`, avatarHtml(f, ft, root, 64, 'profile-mini__photo'), ft.name, r[lang].title); }).join('\n')}
      </ul>
    </div>
  </section>

  <section class="section-tint">
    <div class="wrap tc">
      <h2 class="mt-1" style="margin-inline:auto;max-width:24ch">${esc(P.collab)}</h2>
      <p class="lede" style="margin-inline:auto">${esc(P.collabBody)}</p>
      <div class="cta-actions" style="justify-content:center">
        <a href="contact.html" class="btn btn-primary">${esc(P.collabCta)} <span class="arrow">→</span></a>
      </div>
    </div>
  </section>
  `;
}

function buildStaffPage(lang, m) {
  const switchTo = lang === 'zh' ? `../members/${m.id}.html` : `zh/members/${m.id}.html`;
  return renderInMembersShell(lang, staffHead(lang, m), staffMain(lang, m), switchTo, 1, 'assets/data/center-team.json');
}

/* Director, division-head and administration cards on members.html, from
   center-team.json (`card` plus the role's bio, phone, office, lab, fax). */
const CARD_I18N = {
  zh: { degree: '最高學歷', lab: '實驗室', areas: '專長領域', email: 'Email:', tel: '電話：', fax: '傳真：', office: '辦公室：', web: 'Web:', profile: '查看完整個人頁面' },
  en: { degree: 'Highest degree', lab: 'Laboratory', areas: 'Research areas', email: 'Email:', tel: 'Tel:', fax: 'Fax:', office: 'Office:', web: 'Web:', profile: 'View full profile' }
};

function centerCard(lang, { cls, photo, size, c, bio, facts, areasLabel, tags, rows, profileHref }) {
  const K = CARD_I18N[lang];
  const root = lang === 'zh' ? '../' : '';
  const pad = '        ';
  return [
    `${pad}<article class="${cls}">`,
    `${pad}  ${photoLink(profileHref, `<img src="${esc(root + photo)}" alt="${esc(c.alt)}" class="member-photo" width="${size}" height="${size}" loading="lazy" decoding="async" />`)}`,
    `${pad}  <div class="member-body">`,
    `${pad}    <span class="member-role">${esc(c.chip)}</span>`,
    `${pad}    <h3 class="member-name"><a class="member-name__link" href="${profileHref}">${esc(c.name)}</a><span class="latin">${esc(c.latin)}</span></h3>`,
    `${pad}    <p class="member-affil">${esc(c.affiliation)}</p>`,
    `${pad}    <p class="member-bio">${esc(bio)}</p>`,
    ...(facts.length ? [`${pad}    <div class="member-facts">`, ...facts.map(([k, v]) => `${pad}      <div><strong>${esc(k)}</strong>${esc(v)}</div>`), `${pad}    </div>`] : []),
    ...(tags?.length ? [`${pad}    <div class="member-areas">`, `${pad}      <strong>${esc(areasLabel)}</strong>`, `${pad}      <ul class="member-tags">`,
      ...tags.map(x => `${pad}        <li>${esc(x)}</li>`), `${pad}      </ul>`, `${pad}    </div>`] : []),
    `${pad}    <ul class="member-meta">`,
    ...rows.map(r => `${pad}      <li><strong>${esc(r.label)}</strong> ${r.href ? `<a href="${esc(r.href)}"${r.external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(r.text)}</a>` : esc(r.text)}</li>`),
    `${pad}    </ul>`,
    `${pad}    <a class="card-link" href="${profileHref}">${esc(K.profile)} <span class="arrow" aria-hidden="true">→</span></a>`,
    `${pad}  </div>`,
    `${pad}</article>`
  ].join('\n');
}

function roleCard(lang, r, cls, size) {
  const K = CARD_I18N[lang];
  const f = FACULTY.faculty.find(x => x.id === r.faculty_id);
  const c = r.card[lang];
  const role = r[lang];
  const rows = [{ label: K.email, text: f.email, href: `mailto:${f.email}` }];
  if (role.tel) rows.push({ label: K.tel, text: role.tel });
  if (role.fax) rows.push({ label: K.fax, text: role.fax });
  if (role.office) rows.push({ label: c.office_label ? `${c.office_label}${lang === 'zh' ? '：' : ':'}` : K.office, text: role.office });
  if (c.web) rows.push({ label: K.web, text: c.web_label, href: c.web, external: true });
  const facts = [[K.degree, c.degree], [K.lab, role.lab]].filter(([, v]) => v);
  return centerCard(lang, { cls, photo: r.card.photo, size, c, bio: role.bio, facts, areasLabel: K.areas, tags: c.expertise, rows, profileHref: `members/${f.id}.html` });
}

function staffCard(lang, m, cls) {
  const K = CARD_I18N[lang];
  const t = m[lang];
  const rows = [{ label: K.email, text: m.email, href: `mailto:${m.email}` }];
  if (t.tel) rows.push({ label: K.tel, text: t.tel });
  if (t.office) rows.push({ label: K.office, text: t.office });
  return centerCard(lang, { cls, photo: m.photo, size: 148, c: t.card, bio: t.bio, facts: [], areasLabel: t.card.services_label, tags: t.services, rows, profileHref: `members/${m.id}.html` });
}

function fillCenterCards(path, html, lang) {
  const accents = ['', ' a2', ' a3', ' a4'];
  const bySection = sec => CENTER.roles.filter(r => r.section === sec);
  const grid = id => new RegExp(`(<section id="${id}"[^>]*>[\\s\\S]*?<div class="member-grid[^"]*">)\\s*(?:<article[\\s\\S]*?<\\/article>\\s*)+(<\\/div>)`);
  html = fillMarkers(path, html, 'center-director',
    bySection('director').map(r => roleCard(lang, r, 'member-card lead card-accent reveal', 148)).join('\n\n'), grid('director'), '        ');
  html = fillMarkers(path, html, 'center-heads',
    bySection('division-heads').map((r, i) => roleCard(lang, r, `member-card card-accent${accents[i % 4]} reveal`, 118)).join('\n\n'), grid('division-heads'), '        ');
  html = fillMarkers(path, html, 'center-admin',
    CENTER.staff.filter(m => m.section === 'administration').map(m => staffCard(lang, m, 'member-card lead card-accent a4 reveal')).join('\n\n'), grid('administration'), '        ');
  return html;
}

/** Team member cards on members.html, between the aquila-team markers. */
function aquilaCards(lang) {
  const S = AQUILA_I18N[lang];
  const root = lang === 'zh' ? '../' : '';
  const altLang = lang === 'zh' ? 'en' : 'zh-Hant';
  const pad = '        ';
  return AQUILA.members.map((m, i) => {
    const t = m[lang];
    const href = `members/aquila/${esc(m.id)}.html`;
    return [
      `${pad}<article class="member-card card-accent${['', ' a2', ' a3', ' a4'][i % 4]} reveal">`,
      m.photo ? `${pad}  ${photoLink(href, `<img src="${esc(root + m.photo)}" alt="${esc(t.name)}" class="member-photo" width="118" height="118" loading="lazy" decoding="async" />`)}` : '',
      `${pad}  <div class="member-body">`,
      `${pad}    <span class="member-role">${esc(S.role)}</span>`,
      `${pad}    <h3 class="member-name"><a class="member-name__link" href="${href}">${esc(t.name)}</a>${t.alt_name ? `<span class="latin" lang="${altLang}">${esc(t.alt_name)}</span>` : ''}</h3>`,
      `${pad}    <p class="member-affil">${esc(t.program)}</p>`,
      `${pad}    <div class="member-facts">`,
      `${pad}      <div><strong>${esc(S.focus)}</strong>${esc(t.focus.join(S.sep))}</div>`,
      `${pad}    </div>`,
      m.web ? `${pad}    <a class="card-link" href="${esc(m.web)}" target="_blank" rel="noopener noreferrer">${esc(m.web)}</a>` : '',
      `${pad}    <a class="card-link" href="${href}">${esc(S.profile)} <span class="arrow" aria-hidden="true">→</span></a>`,
      `${pad}  </div>`,
      `${pad}</article>`
    ].filter(Boolean).join('\n');
  }).join('\n');
}

function facultyLines(lang) {
  const data = JSON.parse(read('assets/data/faculty.json'));
  const ranks = Object.fromEntries(data.ranks.map(r => [r.key, r]));
  return data.faculty.map(f => {
    const t = f[lang] || f.en;
    const other = t.alt_name ? (lang === 'zh' ? `（${t.alt_name}）` : ` (${t.alt_name})`) : '';
    const expertise = (t.expertise || []).join(lang === 'zh' ? '、' : '; ');
    const link = f.web ? (lang === 'zh' ? `。個人網頁：${f.web}` : `. Website: ${f.web}`) : '';
    return lang === 'zh'
      ? `- [${t.name}${other}](${profileUrl('zh', f.id)})：${t.affiliation}${t.role ? ' ' + t.role : ''}。專長：${expertise}${link}`
      : `- [${t.name}${other}](${profileUrl('en', f.id)}): ${t.role || ranks[f.rank]?.en || ''}, ${t.affiliation}. Expertise: ${expertise}${link}`;
  });
}

function projectLines(lang) {
  const data = JSON.parse(read(`assets/data/projects.${lang}.json`));
  return data.items.map(p => lang === 'zh'
    ? `- ${p.title}（合作單位：${p.partner}；${p.start} 至 ${p.end}；計畫主持人：${p.pi}）`
    : `- ${p.title} (partner: ${p.partner}; ${p.start} to ${p.end}; PI: ${p.pi})`);
}

function buildLlmsTxt(news) {
  const byDate = items => [...items].sort((a, b) => String(b.publish_date).localeCompare(String(a.publish_date)));
  const lines = [
    '# NTPU AI4X Research Center（國立臺北大學跨域人工智慧前瞻研究中心）',
    '',
    '> The Advanced Research Center for Cross-Disciplinary AI (AI4X) at National Taipei University (NTPU), Taiwan, ' +
      'officially operating since August 1, 2026. It connects AI faculty across NTPU’s seven colleges to advance ' +
      'cross-disciplinary AI research, industry-academia collaboration, technology transfer and AI education.',
    '',
    'The site is bilingual: English pages are at the root, Traditional Chinese (繁體中文) pages under /zh/. ' +
      'Every news item has a static page in both languages.',
    '',
    '## Center (English)',
    ...PAGES.map(p => { const m = pageMeta(p); return `- [${m.title}](${m.url}): ${m.description}`; }),
    '',
    '## 中心介紹（繁體中文）',
    ...PAGES.map(p => { const m = pageMeta(`zh/${p}`); return `- [${m.title}](${m.url}): ${m.description}`; }),
    '',
    '## News & Events (English)',
    ...byDate(news.en).map(i => `- [${i.title}](${pageUrl('en', i.id)}) (${i.publish_date}): ${i.summary}`),
    '',
    '## 新聞與活動（繁體中文）',
    ...byDate(news.zh).map(i => `- [${i.title}](${pageUrl('zh', i.id)})（${i.publish_date}）：${i.summary}`),
    '',
    '## Center leadership and staff (English)',
    ...CENTER.roles.map(r => { const f = FACULTY.faculty.find(x => x.id === r.faculty_id); return `- [${f.en.name} (${f.en.alt_name})](${profileUrl('en', f.id)}): ${r.en.title}. ${r.en.bio}`; }),
    ...CENTER.staff.map(m => `- [${m.en.name} (${m.en.alt_name})](${staffUrl('en', m.id)}): ${m.en.title}, ${m.en.role}. ${m.en.bio} Email: ${m.email}`),
    '',
    '## 中心主管與行政人員（繁體中文）',
    ...CENTER.roles.map(r => { const f = FACULTY.faculty.find(x => x.id === r.faculty_id); return `- [${f.zh.name}（${f.zh.alt_name}）](${profileUrl('zh', f.id)})：${r.zh.title}。${r.zh.bio}`; }),
    ...CENTER.staff.map(m => `- [${m.zh.name}（${m.zh.alt_name}）](${staffUrl('zh', m.id)})：${m.zh.title}，${m.zh.role}。${m.zh.bio}Email：${m.email}`),
    '',
    '## AI faculty directory (English)',
    `Public profiles of the NTPU faculty in the AI4X network. Each name links to a profile page; the searchable directory is at ${SITE}/members.html.`,
    ...facultyLines('en'),
    '',
    '## AI 教師名錄（繁體中文）',
    `AI4X 串聯的臺北大學 AI 教師公開資料，每位教師都有個人頁面；可搜尋的名錄：${SITE}/zh/members.html`,
    ...facultyLines('zh'),
    '',
    '## AI Aquila R&D team (English)',
    `${AQUILA.team.en.name}: ${AQUILA.team.en.description} Team website: ${AQUILA.team.url}`,
    ...AQUILA.members.map(m => `- [${m.en.name} (${m.en.alt_name})](${aquilaUrl('en', m.id)}): ${m.en.program}. Focus: ${m.en.focus.join(', ')}`),
    '',
    '## AI Aquila 技術研發團隊（繁體中文）',
    `${AQUILA.team.zh.name}：${AQUILA.team.zh.description}團隊網站：${AQUILA.team.url}`,
    ...AQUILA.members.map(m => `- [${m.zh.name}（${m.zh.alt_name}）](${aquilaUrl('zh', m.id)})：${m.zh.program}。研究方向：${m.zh.focus.join('、')}`),
    '',
    '## Industry collaboration projects (English)',
    ...projectLines('en'),
    '',
    '## 產學合作計畫（繁體中文）',
    ...projectLines('zh'),
    '',
    '## Optional',
    `- [News data, English (JSON)](${SITE}/assets/data/news.en.json)`,
    `- [新聞資料，繁體中文（JSON）](${SITE}/assets/data/news.zh.json)`,
    `- [Sitemap](${SITE}/sitemap.xml)`,
    ''
  ];
  return lines.join('\n');
}

/* -------------------------------------------------------------------------
   Main
   ------------------------------------------------------------------------- */

const news = { zh: loadItems('zh'), en: loadItems('en') };
const outputs = new Map();

for (const lang of ['zh', 'en']) {
  const other = lang === 'zh' ? 'en' : 'zh';
  const otherById = new Map(news[other].map(i => [i.id, i]));
  for (const item of news[lang]) {
    outputs.set(`${LANGS[lang].dir}news/${item.id}.html`, buildNewsPage(lang, item, otherById.get(item.id)));
  }
}
for (const lang of ['zh', 'en']) {
  for (const f of FACULTY.faculty) outputs.set(`${LANGS[lang].dir}members/${f.id}.html`, buildProfilePage(lang, f));
  for (const m of AQUILA.members) outputs.set(`${LANGS[lang].dir}members/aquila/${m.id}.html`, buildAquilaPage(lang, m));
  for (const m of CENTER.staff) outputs.set(`${LANGS[lang].dir}members/${m.id}.html`, buildStaffPage(lang, m));
}
outputs.set('sitemap.xml', buildSitemap(news));
outputs.set('llms.txt', buildLlmsTxt(news));
for (const lang of ['zh', 'en']) {
  for (const [path, html] of [prerenderNewsList(lang, news[lang]), prerenderMembers(lang), prerenderProjects(lang)]) {
    outputs.set(path, html);
  }
}

// Pages for items that no longer exist in the data.
const stale = [];
for (const lang of ['zh', 'en']) {
  for (const dir of [`${LANGS[lang].dir}news`, `${LANGS[lang].dir}members`, `${LANGS[lang].dir}members/aquila`]) {
    if (!existsSync(join(ROOT, dir))) continue;
    for (const file of readdirSync(join(ROOT, dir))) {
      const path = `${dir}/${file}`;
      if (file.endsWith('.html') && !outputs.has(path)) stale.push(path);
    }
  }
}

if (CHECK) {
  const problems = [];
  for (const [path, content] of outputs) {
    const full = join(ROOT, path);
    if (!existsSync(full)) problems.push(`missing  ${path}`);
    else if (readFileSync(full, 'utf8') !== content) problems.push(`outdated ${path}`);
  }
  stale.forEach(path => problems.push(`stale    ${path}`));
  if (problems.length) {
    console.error('✗ 靜態消息頁 / sitemap.xml / llms.txt 與資料不一致，請執行 npm run build:news：');
    problems.forEach(p => console.error(`  ${p}`));
    process.exit(1);
  }
  console.log(`✓ 靜態消息頁、sitemap.xml、llms.txt 與資料一致（${outputs.size} 個檔案）`);
} else {
  // Write only what changed, so a file's modified time shows what to upload.
  const written = [];
  for (const [path, content] of outputs) {
    const full = join(ROOT, path);
    if (existsSync(full) && readFileSync(full, 'utf8') === content) continue;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
    written.push(path);
  }
  stale.forEach(path => rmSync(join(ROOT, path)));
  written.forEach(path => console.log(`  更新 ${path}`));
  console.log(`✓ 共 ${outputs.size} 個檔案，更新 ${written.length} 個，其餘內容未變${stale.length ? `，移除 ${stale.length} 個過期頁面` : ''}`);
}
