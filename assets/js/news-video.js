/* ==========================================================================
   NTPU AI4X | Video news
   Video cards are plain YouTube links with a local cover image. Selecting one
   swaps in the player, so nothing is loaded from YouTube before that; without
   JavaScript (or with a modifier key) the link simply opens YouTube.
   ========================================================================== */
document.addEventListener('click', event => {
  const link = event.target.closest('a[data-youtube]');
  if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const id = link.dataset.youtube;
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  event.preventDefault();
  const frame = document.createElement('iframe');
  frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`;
  frame.title = link.dataset.title || 'YouTube';
  frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.allowFullscreen = true;
  const box = document.createElement('div');
  box.className = 'news-video__player';
  box.append(frame);
  link.replaceWith(box);
  frame.focus();
});
