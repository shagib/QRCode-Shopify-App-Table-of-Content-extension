// Resolves a "<number><unit>" string (e.g. "20px", "2rem", "5vh", "50%") to a
// real pixel number, so scroll-math in JS works correctly no matter which
// unit the merchant picked in the customizer.
function resolveLengthToPx(raw, referenceEl) {
  if (!raw) return 0;
  const match = String(raw).trim().match(/^(-?[\d.]+)\s*([a-z%]*)$/i);
  if (!match) return parseFloat(raw) || 0;

  const num = parseFloat(match[1]);
  const unit = (match[2] || "px").toLowerCase();

  switch (unit) {
    case "px":
      return num;
    case "%":
    case "vh":
      return (num / 100) * window.innerHeight;
    case "vw":
      return (num / 100) * window.innerWidth;
    case "rem": {
      const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      return num * rootSize;
    }
    case "em": {
      const base = referenceEl || document.body;
      const emSize = parseFloat(getComputedStyle(base).fontSize) || 16;
      return num * emSize;
    }
    default:
      return num;
  }
}

function initTOC() {
  const tocContainers = document.querySelectorAll(".custom-toc-container");

  tocContainers.forEach(tocContainer => {
    if (tocContainer.dataset.initialized === "true") return;

    const tocBox = tocContainer.closest(".custom-toc-box");
    if (!tocBox) return;

    function hideOrShowPlaceholder(message) {
      if (window.Shopify && window.Shopify.DesignMode) {
        tocBox.style.display = "block";
        tocContainer.innerHTML = `<p style="opacity:0.7;font-style:italic;">TOC Placeholder: ${message}</p>`;
      } else {
        tocBox.style.display = "none";
      }
    }

    const customSelector = tocBox.getAttribute("data-content-selector");
    const contentSelectors = [];
    if (customSelector) contentSelectors.push(customSelector);
    contentSelectors.push(".rte", ".article-template__content", ".product__description", "main", "body");

    // Order stays h1 -> h6; each level's index in this array IS its nesting rank.
    const enabledLevels = ["h1", "h2", "h3", "h4", "h5", "h6"].filter(
      (level) => tocBox.getAttribute(`data-enable-${level}`) === "true"
    );

    if (enabledLevels.length === 0) {
      hideOrShowPlaceholder("No heading levels enabled in settings.");
      return;
    }

    const levelRank = Object.fromEntries(enabledLevels.map((lvl, i) => [lvl, i]));

    let contentArea = null;
    let headings = [];

    for (const selector of contentSelectors) {
      try {
        const elements = document.querySelectorAll(selector);
        for (const el of elements) {
          const found = Array.from(el.querySelectorAll(enabledLevels.join(", "))).filter(
            (heading) => !tocBox.contains(heading) && heading.textContent.trim()
          );
          if (found.length > 0) {
            contentArea = el;
            headings = found;
            break;
          }
        }
        if (contentArea) break;
      } catch (e) {
        console.warn("TOC: Invalid custom selector -", selector);
      }
    }

    // --- Minimum headings check (fixed: was previously fine in logic, but a
    // trailing-comma JSON bug in the schema could silently stop this setting
    // - and others - from ever reaching the page. Schema is now valid JSON.) ---
    const minHeadings = parseInt(tocBox.getAttribute("data-min-headings"), 10) || 2;

    if (!contentArea || headings.length < minHeadings) {
      hideOrShowPlaceholder(
        `Needs at least ${minHeadings} ${enabledLevels.join("/")} heading(s) - found ${headings.length}.`
      );
      return;
    }

    // --- Build a nested outline so sub-headings render inside their parent heading ---
    function buildTree(list) {
      const root = [];
      const stack = []; // { rank, node }

      list.forEach((heading, index) => {
        const id = heading.id || `toc-heading-${index}-${Math.random().toString(36).substr(2, 9)}`;
        heading.id = id;

        const rank = levelRank[heading.tagName.toLowerCase()];
        const node = { heading, id, rank, children: [] };

        while (stack.length && stack[stack.length - 1].rank >= rank) stack.pop();

        if (stack.length === 0) {
          root.push(node);
        } else {
          stack[stack.length - 1].node.children.push(node);
        }
        stack.push({ rank, node });
      });

      return root;
    }

    const tree = buildTree(headings);
    const links = [];

    function renderList(nodes) {
      const ul = document.createElement("ul");
      ul.className = "toc-list";

      nodes.forEach(node => {
        const li = document.createElement("li");
        li.className = `toc-item toc-${node.heading.tagName.toLowerCase()}`;

        const a = document.createElement("a");
        a.href = `#${node.id}`;
        a.textContent = node.heading.textContent;
        a.dataset.targetId = node.id;

        li.appendChild(a);
        if (node.children.length) {
          li.appendChild(renderList(node.children));
        }
        ul.appendChild(li);
        links.push(a);
      });

      return ul;
    }

    tocContainer.innerHTML = "";
    tocContainer.appendChild(renderList(tree));
    tocBox.style.display = "block";
    tocContainer.dataset.initialized = "true";

    // --- Resolve the offset once, in real pixels, regardless of chosen unit ---
    const scrollOffsetPx = resolveLengthToPx(tocBox.getAttribute("data-scroll-offset"), tocBox);

    // --- Smooth scroll with offset (identical on every preset) ---
    const smoothScroll = tocBox.getAttribute("data-smooth-scroll") === "true";

    links.forEach(link => {
      link.addEventListener("click", (e) => {
        const target = document.getElementById(link.dataset.targetId);
        if (!target) return;
        e.preventDefault();
        const top = target.getBoundingClientRect().top + window.pageYOffset - scrollOffsetPx;
        window.scrollTo({ top, behavior: smoothScroll ? "smooth" : "auto" });
        history.pushState(null, "", `#${link.dataset.targetId}`);
      });
    });

    // --- Collapsible toggle (whole header is clickable, identical on every preset) ---
    const collapsible = tocBox.getAttribute("data-collapsible") === "true";
    const collapsedDefault = tocBox.getAttribute("data-collapsed-default") === "true";
    const toggleBtn = tocBox.querySelector(".toc-toggle");
    const header = tocBox.querySelector(".toc-header");

    if (collapsible) {
      tocBox.dataset.collapsed = collapsedDefault ? "true" : "false";
      if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(!collapsedDefault));
      if (header) {
        header.style.cursor = "pointer";
        header.addEventListener("click", () => {
          const isCollapsed = tocBox.dataset.collapsed === "true";
          tocBox.dataset.collapsed = String(!isCollapsed);
          if (toggleBtn) toggleBtn.setAttribute("aria-expanded", String(isCollapsed));
        });
      }
    } else if (toggleBtn) {
      toggleBtn.style.display = "none";
    }

    // --- Active heading highlight + auto-scroll TOC to follow it ---
    // Rebuilt to be scroll-position based (not IntersectionObserver rootMargin
    // guessing), which is the accurate approach: the "active" heading is
    // always the last one whose top has passed the offset trigger line.
    const highlightActive = tocBox.getAttribute("data-highlight-active") === "true";
    const autoScrollToc = tocBox.getAttribute("data-auto-scroll") === "true";

    function setActive(link) {
      links.forEach(l => {
        l.classList.remove("is-active");
        l.parentElement.classList.remove("is-active");
      });
      link.classList.add("is-active");
      link.parentElement.classList.add("is-active");

      if (!autoScrollToc) return;
      const container = tocContainer;
      if (container.scrollHeight <= container.clientHeight) return;

      const linkTop = link.offsetTop;
      const linkBottom = linkTop + link.offsetHeight;
      const viewTop = container.scrollTop;
      const viewBottom = viewTop + container.clientHeight;

      if (linkTop < viewTop || linkBottom > viewBottom) {
        container.scrollTo({
          top: linkTop - container.clientHeight / 2 + link.offsetHeight / 2,
          behavior: "smooth"
        });
      }
    }

    function clearActive() {
      links.forEach(l => {
        l.classList.remove("is-active");
        l.parentElement.classList.remove("is-active");
      });
    }

    if (highlightActive) {
      const targets = links
        .map(link => ({ link, el: document.getElementById(link.dataset.targetId) }))
        .filter(t => t.el);

      if (targets.length) {
        let ticking = false;
        const triggerLine = scrollOffsetPx + 4;

        const updateActive = () => {
          ticking = false;

          let currentIndex = -1;
          for (let i = 0; i < targets.length; i++) {
            const rect = targets[i].el.getBoundingClientRect();
            if (rect.top <= triggerLine) {
              currentIndex = i;
            } else {
              break;
            }
          }

          // Near the bottom of the page, force the last heading active even
          // if its top never crosses the trigger line (e.g. short final section).
          const atBottom = window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 2;
          if (atBottom) currentIndex = targets.length - 1;

          if (currentIndex === -1) {
            clearActive();
            return;
          }

          setActive(targets[currentIndex].link);
        };

        const onScroll = () => {
          if (!ticking) {
            window.requestAnimationFrame(updateActive);
            ticking = true;
          }
        };

        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        updateActive();
      }
    }

    // --- Sticky / floating positioning ---
    const stickyEnabled = tocBox.getAttribute("data-sticky") === "true";
    const stickyPosition = tocBox.getAttribute("data-sticky-position");
    const autoExpandSticky = tocBox.getAttribute("data-auto-expand-sticky") === "true";

    function setStickyActive(isActive) {
      if (autoExpandSticky || tocBox.dataset.stickyActive !== undefined) {
        tocBox.dataset.stickyActive = isActive ? "true" : "false";
      }
    }

    if (stickyEnabled) {
      if (stickyPosition === "left" || stickyPosition === "right") {
        // CSS handles the fixed floating position; it's "active" as soon as enabled.
        setStickyActive(true);
      } else if (stickyPosition === "top") {
        const stickyTopPx = resolveLengthToPx(tocBox.getAttribute("data-sticky-top-offset"), tocBox);

        const placeholder = document.createElement("div");
        placeholder.style.display = "none";
        tocBox.parentNode.insertBefore(placeholder, tocBox);

        let originalTop = null;

        const measureOriginalTop = () => {
          if (tocBox.style.position !== "fixed") {
            originalTop = tocBox.getBoundingClientRect().top + window.pageYOffset;
          }
        };
        measureOriginalTop();

        const updateStickyTop = () => {
          if (originalTop === null) return;
          const triggerPoint = originalTop - stickyTopPx;
          const shouldStick = window.pageYOffset >= triggerPoint;

          if (shouldStick && tocBox.style.position !== "fixed") {
            const rect = tocBox.getBoundingClientRect();
            placeholder.style.width = `${rect.width}px`;
            placeholder.style.height = `${rect.height}px`;
            placeholder.style.display = "block";

            tocBox.style.position = "fixed";
            tocBox.style.top = `${stickyTopPx}px`;
            tocBox.style.left = `${rect.left}px`;
            tocBox.style.width = `${rect.width}px`;
            tocBox.style.zIndex = "10";
            setStickyActive(true);
          } else if (!shouldStick && tocBox.style.position === "fixed") {
            tocBox.style.position = "";
            tocBox.style.top = "";
            tocBox.style.left = "";
            tocBox.style.width = "";
            tocBox.style.zIndex = "";
            placeholder.style.display = "none";
            setStickyActive(false);
          }
        };

        window.addEventListener("scroll", updateStickyTop, { passive: true });
        window.addEventListener("resize", () => {
          if (tocBox.style.position !== "fixed") measureOriginalTop();
          updateStickyTop();
        });
        updateStickyTop();
      }
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initTOC);
} else {
  initTOC();
}

document.addEventListener("shopify:section:load", function () {
  document.querySelectorAll(".custom-toc-container").forEach(el => el.dataset.initialized = "false");
  initTOC();
});
document.addEventListener("shopify:block:select", initTOC);
document.addEventListener("shopify:block:deselect", initTOC);
