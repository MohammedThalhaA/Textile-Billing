/*
 * Freelance Factory movement, without any framework.
 * It only measures and marks. The looks are in motion.css.
 *
 *   FactoryUI.start()            starts everything, gives back a function that stops it
 *   FactoryUI.start({ smooth })  smooth = the Lenis class, for long pages that are read. Not for work screens.
 *   FactoryUI.isOn() / setOn(b)  movement on or off, remembered on this computer
 *   FactoryUI.split(el)          puts each word in its own box (plain HTML only, in React use <Heading>)
 *   FactoryUI.menu(btn, menu)    the phone menu (plain HTML only, in React use <TopBar>)
 *   FactoryUI.slides(track)      lights the card in the middle and turns its neighbours away
 *   FactoryUI.bump(el, text)     writes a new amount at once and lets it hop in
 *   FactoryUI.toast(text)        "Bill 1042 saved." at the bottom for a few seconds
 *
 * What it sets on elements:
 *   data-seen  on [data-in], when it comes into view
 *   --rx --ry  on [data-tilt], how far the pointer is from the middle, -1 to 1
 *   --mx --my  on [data-tilt] and .btn, where the pointer is
 *   --px --py  on .hero, where the pointer is on the screen, -1 to 1
 *   --p        on [data-scrub="read" | "through" | "leave"], how far it has scrolled, 0 to 1
 */
(function (w) {
  "use strict";
  if (!w) return; // on a server there is nothing to move
  const root = document.documentElement;
  const EVENT = "motionchange";
  const clamp = (n) => Math.max(0, Math.min(1, n));
  /** Phones, tablets and narrow windows get lighter effects. motion.css uses the same line. */
  const isLight = () => w.matchMedia("(pointer: coarse), (max-width: 49.99rem)").matches;
  const isOn = () => root.dataset.motion === "on";

  function setOn(on) {
    root.dataset.motion = on ? "on" : "off";
    try {
      localStorage.setItem("movement", root.dataset.motion);
    } catch {
      // Private windows may block storage. It still works until the page is closed.
    }
    w.dispatchEvent(new Event(EVENT));
  }

  function progress(el) {
    const { top, height } = el.getBoundingClientRect();
    const screen = w.innerHeight;
    if (el.dataset.scrub === "leave") return clamp(-top / height);
    if (el.dataset.scrub === "through") return clamp((screen - top) / (screen + height));
    // "read": starts low on the screen and is done when the end reaches the middle
    return clamp((screen * 0.85 - top) / (height + screen * 0.35));
  }

  /** Marks things as seen when they come into view, and the styles bring them in */
  function watch() {
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
          e.target.dataset.seen = "";
          seen.unobserve(e.target);
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -7% 0px" },
    );
    // The moving strip only runs while it is on the screen
    const strip = new IntersectionObserver((entries) => {
      for (const e of entries) e.target.toggleAttribute("data-run", e.isIntersecting);
    });
    const look = () => {
      document.querySelectorAll("[data-in]:not([data-seen]):not([data-now])").forEach((el) => seen.observe(el));
      document.querySelectorAll(".strip").forEach((el) => strip.observe(el));
    };
    look();
    const added = new MutationObserver(look);
    added.observe(document.body, { childList: true, subtree: true });
    return () => {
      added.disconnect();
      seen.disconnect();
      strip.disconnect();
    };
  }

  /** Leaning cards, buttons that fill from the pointer, scroll progress */
  function follow(Smooth) {
    const light = isLight();
    let lenis;
    const smoothWheel = () => {
      lenis ??= new Smooth({
        lerp: light ? 0.14 : 0.09,
        autoRaf: true,
        smoothKeyboard: true,
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
        // The person's choice is the movement button
        respectReducedMotion: false,
      });
    };
    // Fingers scroll with the browser's own scrolling, which nothing can make smoother
    if (Smooth && light) w.addEventListener("wheel", smoothWheel, { once: true, passive: true });
    else if (Smooth) smoothWheel();

    const leaning = new Map();
    const pointer = { x: 0, y: 0, toX: 0, toY: 0 };
    const sent = new WeakMap();
    let over = null,
      last = 0,
      drawn = -1,
      speed = 1,
      until = 0,
      id = 0;

    const letGo = () => {
      const lean = over && leaning.get(over);
      if (lean) lean.toX = lean.toY = 0;
      over = null;
      wake();
    };
    const onMove = (e) => {
      if (light || e.pointerType !== "mouse" || !(e.target instanceof Element)) return;
      wake();
      pointer.toX = (e.clientX / w.innerWidth) * 2 - 1;
      pointer.toY = (e.clientY / w.innerHeight) * 2 - 1;
      const el = e.target.closest("[data-tilt], .btn");
      if (el !== over) letGo();
      // React has to have taken this element over first, else it finds a style that it did not write
      if (!el || !Object.keys(el).some((k) => k.startsWith("__react"))) return;
      over = el;
      const box = el.getBoundingClientRect();
      const x = clamp((e.clientX - box.left) / box.width);
      const y = clamp((e.clientY - box.top) / box.height);
      el.style.setProperty("--mx", `${x * 100}%`);
      el.style.setProperty("--my", `${y * 100}%`);
      if (el.dataset.tilt === undefined || el.closest('[data-pace="work"]')) return;
      const lean = leaning.get(el) ?? { x: 0, y: 0 };
      lean.toX = x * 2 - 1;
      lean.toY = y * 2 - 1;
      leaning.set(el, lean);
    };

    const frame = (ms) => {
      const dt = Math.max(0.001, Math.min((ms - last) / 1000, 0.05));
      last = ms;
      const ease = 1 - Math.exp(-dt * 9);
      for (const [el, l] of leaning) {
        l.x += (l.toX - l.x) * ease;
        l.y += (l.toY - l.y) * ease;
        if (!el.isConnected || (el !== over && Math.abs(l.x) + Math.abs(l.y) < 0.004)) {
          el.style.removeProperty("--rx");
          el.style.removeProperty("--ry");
          leaning.delete(el);
          continue;
        }
        el.style.setProperty("--rx", l.y.toFixed(3));
        el.style.setProperty("--ry", l.x.toFixed(3));
      }

      const y = w.scrollY;
      const moved = drawn < 0 ? 0 : Math.abs(y - drawn);
      if (y !== drawn) {
        drawn = y;
        // Measures everything first and writes after, and only what changed
        const news = [];
        for (const el of document.querySelectorAll("[data-scrub]")) {
          if (light && el.dataset.scrub === "leave") continue;
          const p = progress(el).toFixed(light ? 2 : 4);
          if (sent.get(el) !== p) news.push([el, p]);
        }
        for (const [el, p] of news) {
          sent.set(el, p);
          el.style.setProperty("--p", p);
        }
      }

      // The first screen has depth: its parts shift a little with the pointer
      const hero = !light && y < w.innerHeight ? document.querySelector(".hero") : null;
      if (hero && Math.abs(pointer.toX - pointer.x) + Math.abs(pointer.toY - pointer.y) > 0.002) {
        pointer.x += (pointer.toX - pointer.x) * ease * 0.5;
        pointer.y += (pointer.toY - pointer.y) * ease * 0.5;
        hero.style.setProperty("--px", pointer.x.toFixed(3));
        hero.style.setProperty("--py", pointer.y.toFixed(3));
        until = Math.max(until, ms + 50);
      }

      // The moving strip runs faster while the page is scrolling
      const wanted = light ? 1 : 1 + Math.min((moved / dt / 60) * 0.15, 6);
      if (Math.abs(wanted - speed) > 0.02) {
        speed += (wanted - speed) * ease;
        for (const list of document.querySelectorAll(".strip[data-run] ul"))
          for (const run of list.getAnimations()) run.playbackRate = speed;
        until = Math.max(until, ms + 50);
      }
      // Rests when nothing moves, so an open screen costs nothing
      id = ms < until || leaning.size ? requestAnimationFrame(frame) : 0;
    };
    const wake = () => {
      if (light && !document.querySelector('[data-scrub]:not([data-scrub="leave"])')) return;
      const now = performance.now();
      until = light ? 0 : now + 200;
      if (id) return;
      last = now;
      id = requestAnimationFrame(frame);
    };
    const resized = new ResizeObserver(() => {
      drawn = -1;
      wake();
    });
    resized.observe(document.body);
    w.addEventListener("pointermove", onMove, { passive: true });
    w.addEventListener("scroll", wake, { passive: true });
    root.addEventListener("pointerleave", letGo);
    return () => {
      cancelAnimationFrame(id);
      w.removeEventListener("pointermove", onMove);
      w.removeEventListener("scroll", wake);
      w.removeEventListener("wheel", smoothWheel);
      root.removeEventListener("pointerleave", letGo);
      resized.disconnect();
      lenis?.destroy();
      for (const el of document.querySelectorAll("[data-scrub], [data-tilt], .hero"))
        for (const name of ["--p", "--rx", "--ry", "--px", "--py"]) el.style.removeProperty(name);
    };
  }

  let stopAll = null;
  function start({ smooth } = {}) {
    stopAll?.();
    root.dataset.ready = "true";
    root.dataset.motion ??= "on";
    // The top bar gets smaller after the first bit of scrolling
    const onScroll = () => root.toggleAttribute("data-scrolled", w.scrollY > 40);
    onScroll();
    w.addEventListener("scroll", onScroll, { passive: true });

    let stops = [];
    const change = () => {
      stops.forEach((stop) => stop());
      stops = isOn() ? [watch(), follow(smooth)] : [];
    };
    change();
    w.addEventListener(EVENT, change);
    const stop = () => {
      if (stopAll === stop) stopAll = null;
      w.removeEventListener("scroll", onScroll);
      w.removeEventListener(EVENT, change);
      stops.forEach((s) => s());
      stops = [];
    };
    stopAll = stop;
    return stop;
  }

  function split(el) {
    let n = 0;
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === Node.ELEMENT_NODE) walk(child);
        if (child.nodeType !== Node.TEXT_NODE) continue;
        const parts = child.data.split(/(\s+)/).map((part) => {
          if (!part.trim()) return part;
          const box = document.createElement("span");
          const word = document.createElement("span");
          box.className = "w";
          word.style.setProperty("--i", n++);
          word.textContent = part;
          box.append(word);
          return box;
        });
        child.replaceWith(...parts);
      }
    };
    if (!el.querySelector(".w")) walk(el);
  }

  function menu(button, panel) {
    const set = (open) => {
      button.setAttribute("aria-expanded", open);
      button.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      panel.toggleAttribute("data-open", open);
      panel.inert = !open;
      root.toggleAttribute("data-menu", open);
    };
    set(false);
    button.addEventListener("click", () => set(button.getAttribute("aria-expanded") !== "true"));
    panel.addEventListener("click", (e) => e.target.closest("a, button") && set(false));
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !panel.hasAttribute("data-open")) return;
      set(false);
      button.focus();
    });
    w.matchMedia("(min-width: 50rem)").addEventListener("change", () => set(false));
  }

  function slides(track) {
    const cards = [...track.children];
    let now = -1;
    const middle = (card) => card.offsetLeft - track.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
    const mark = () => {
      const at = track.scrollLeft;
      const near = cards.reduce((a, b) => (Math.abs(middle(b) - at) < Math.abs(middle(a) - at) ? b : a));
      const index = cards.indexOf(near);
      if (index === now) return;
      now = index;
      cards.forEach((card, i) => {
        card.dataset.on = i === index;
        if (i === index) delete card.dataset.side;
        else card.dataset.side = i < index ? "left" : "right";
      });
    };
    const go = (to, behavior = isOn() ? "smooth" : "instant") =>
      track.scrollTo({ left: middle(cards[(to + cards.length) % cards.length]), behavior });
    track.addEventListener("scroll", mark, { passive: true });
    go(cards.length > 2 ? 1 : 0, "instant");
    mark();
    return { next: () => go(now + 1), previous: () => go(now - 1) };
  }

  function bump(el, text) {
    if (el.textContent === text) return;
    el.textContent = text;
    el.classList.remove("bumped");
    void el.offsetWidth; // so that the movement starts again
    el.classList.add("bumped");
  }

  let note, timer;
  function toast(text) {
    note ??= Object.assign(document.createElement("div"), { role: "status" });
    if (!note.isConnected) document.body.append(note);
    const box = document.createElement("p");
    box.className = "toast";
    box.dataset.float = "";
    box.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13l5 6L20 5"/></svg>';
    box.append(text);
    note.replaceChildren(box);
    // In the top layer, so that an open window does not cover it
    if (box.showPopover) { box.popover = "manual"; box.showPopover(); }
    clearTimeout(timer);
    timer = setTimeout(() => note.replaceChildren(), 4000);
  }

  w.FactoryUI = { start, isOn, setOn, split, menu, slides, bump, toast };
})(typeof window === "undefined" ? null : window);
