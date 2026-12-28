/* Brand resources page: "Preview" opens the artwork in a dialog on a white
   stage. Without JavaScript the same links simply open the file. PDF links are
   left alone, since browsers show PDFs in their own viewer. */
const dialog = document.querySelector('[data-brand-dialog]');

if (dialog && typeof dialog.showModal === 'function') {
  const image = dialog.querySelector('img');
  const title = dialog.querySelector('[data-brand-title]');
  const note = dialog.querySelector('[data-brand-note]');
  const download = dialog.querySelector('[data-brand-download]');

  document.querySelectorAll('a[data-brand-preview]').forEach(link => {
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      const file = link.closest('li').querySelector('a[download]');
      image.src = link.href;
      image.alt = link.dataset.brandPreview;
      title.textContent = file.closest('li').querySelector('strong').textContent;
      note.textContent = link.dataset.note || '';
      note.hidden = !link.dataset.note;
      download.href = file.href;
      download.download = file.download;
      dialog.showModal();
    });
  });

  // A click on the backdrop lands on the dialog element itself.
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
}
