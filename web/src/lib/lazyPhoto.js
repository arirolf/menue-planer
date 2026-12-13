// Svelte action: use:lazyPhoto={url}. Sets the CSS variable --photo to url(...) once the
// element scrolls into view, so long recipe lists don't load every dish photo at once.
// Pair it with class="photo-bg" (app.css), which shows --photo behind a dark fade.
export function lazyPhoto(node, url) {
  let observer = null;

  function apply(value) {
    observer?.disconnect();
    observer = null;
    node.style.removeProperty('--photo');
    if (!value) return;
    if (!('IntersectionObserver' in window)) {
      node.style.setProperty('--photo', `url("${value}")`);
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        node.style.setProperty('--photo', `url("${value}")`);
        observer.disconnect();
        observer = null;
      },
      { rootMargin: '200px' }
    );
    observer.observe(node);
  }

  apply(url);
  return {
    update: apply,
    destroy: () => observer?.disconnect(),
  };
}
