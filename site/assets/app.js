/* The page on the dashboard app: its bar as a control that shows each area, and one picture in four themes.
   Without this script every area stands under the other, and the four themes stand side by side. */
(() => {
  const tour = document.querySelector("[data-tour]");
  if (tour) {
    const tabs = [...tour.querySelectorAll("[role=tab]")];
    const areas = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
    const show = (at, focus) => {
      tabs.forEach((tab, i) => {
        tab.setAttribute("aria-selected", String(i === at));
        tab.tabIndex = i === at ? 0 : -1;
        areas[i].hidden = i !== at;
      });
      if (!focus) return;
      tabs[at].focus({ preventScroll: true });
      const bar = tabs[at].parentElement;
      bar.scrollLeft = tabs[at].offsetLeft - (bar.clientWidth - tabs[at].offsetWidth) / 2;
    };
    tour.classList.add("is-on");
    show(tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true"));
    tabs.forEach((tab, i) => tab.addEventListener("click", () => show(i, true)));
    tour.querySelector("[role=tablist]").addEventListener("keydown", (e) => {
      const at = tabs.indexOf(document.activeElement);
      const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (at < 0 || to === undefined) return;
      e.preventDefault();
      show((to + tabs.length) % tabs.length, true);
    });
    // The other pictures are fetched once somebody points at the bar, so a press shows its area at once.
    tour.querySelector("[role=tablist]").addEventListener("pointerenter", () => {
      for (const img of tour.querySelectorAll("img")) if (getComputedStyle(img).display !== "none") img.loading = "eager";
    }, { once: true });
  }

  const looks = document.querySelector("[data-looks]");
  if (looks) {
    const keys = [...looks.querySelectorAll("[data-look]")];
    for (const key of keys) {
      key.addEventListener("click", () => {
        const on = looks.dataset.on === key.dataset.look ? "" : key.dataset.look;
        looks.dataset.on = on;
        for (const one of keys) one.setAttribute("aria-pressed", String(one.dataset.look === on));
      });
    }
  }
})();
