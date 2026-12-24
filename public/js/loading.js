// The game page when a file it needs does not come (a dropped connection): the loading
// card says so with a way to try again, and the stylesheet is asked for once more. The
// client says what fails after it has started (src/main.js fail).
(function () {
  function tell() {
    var card = document.querySelector("[data-test=loading]");
    if (!card || card.querySelector("button")) return;
    card.setAttribute("role", "alert");
    card.querySelector(".loading-text").textContent = "The pitch did not load";
    var again = document.createElement("button");
    again.type = "button";
    again.className = "btn go";
    again.textContent = "RELOAD";
    again.onclick = function () {
      location.reload();
    };
    card.appendChild(again);
  }
  // (a file's error does not bubble: heard on its way down)
  addEventListener(
    "error",
    function (e) {
      var el = e.target;
      if (el.tagName === "SCRIPT" && el.type === "module") {
        // the card is further down the page than the script
        if (document.readyState === "loading")
          document.addEventListener("DOMContentLoaded", tell);
        else tell();
      } else if (
        el.tagName === "LINK" &&
        el.rel === "stylesheet" &&
        !el.dataset.again
      ) {
        var link = el.cloneNode();
        link.dataset.again = "1";
        setTimeout(function () {
          el.replaceWith(link);
        }, 1000);
      }
    },
    true,
  );
})();
