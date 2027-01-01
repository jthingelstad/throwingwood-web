// /share/'s Copy buttons: each copies the words of the block its data-copy names, as plain
// text with a blank line between paragraphs. Without this script, or without a clipboard,
// the buttons stay hidden and the words can still be selected.
if (navigator.clipboard?.writeText)
  for (const button of document.querySelectorAll("button[data-copy]")) {
    const from = document.getElementById(button.dataset.copy);
    const label = button.textContent;
    let timer;
    button.hidden = false;
    button.addEventListener("click", async () => {
      const words = [...from.querySelectorAll("p, h3")]
        .map((e) => e.textContent.trim())
        .join("\n\n");
      try {
        await navigator.clipboard.writeText(words);
        button.textContent = "Copied";
      } catch {
        // the browser said no: select the words, so they can be copied by hand
        getSelection().selectAllChildren(from);
        button.textContent = "Selected";
      }
      clearTimeout(timer);
      timer = setTimeout(() => (button.textContent = label), 2000);
    });
  }
