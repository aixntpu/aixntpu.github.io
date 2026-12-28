/* Resource center: copy an acknowledgement sentence. The buttons stay hidden
   without JavaScript or clipboard access; the text can still be selected. */
if (navigator.clipboard) {
  document.querySelectorAll('[data-copy]').forEach(button => {
    const label = button.textContent;
    const text = document.getElementById(button.dataset.copy);
    let timer;
    button.hidden = false;
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text.textContent.trim().replace(/\s+/g, ' '));
        button.textContent = button.dataset.copied;
      } catch {
        getSelection().selectAllChildren(text);
        button.textContent = button.dataset.failed;
      }
      clearTimeout(timer);
      timer = setTimeout(() => { button.textContent = label; }, 2500);
    });
  });
}
