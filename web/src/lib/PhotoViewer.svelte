<script>
  import { fade } from 'svelte/transition';
  import { t } from './i18n.svelte.js';

  // Full-screen photo viewer. photos: [{ url, thumb_url }], start: index to show first.
  // Tap the photo to zoom in (scroll around to read a book page), tap again to fit;
  // the browser's own pinch-zoom works too. Swipe or ‹ › for the next photo.
  let { photos, start = 0, onclose } = $props();

  // svelte-ignore state_referenced_locally
  let index = $state(Math.min(start, photos.length - 1));
  let zoomed = $state(false);
  let photo = $derived(photos[index]);

  function go(step) {
    const next = index + step;
    if (next < 0 || next >= photos.length) return;
    index = next;
    zoomed = false;
  }

  function onkeydown(event) {
    if (event.key === 'Escape') onclose();
    else if (event.key === 'ArrowLeft') go(-1);
    else if (event.key === 'ArrowRight') go(1);
  }

  // Horizontal swipe changes the photo, but only when not zoomed (then it scrolls)
  let touchStart = null;
  function ontouchstart(event) {
    touchStart = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
  }
  function ontouchend(event) {
    if (!touchStart || zoomed) return;
    const dx = event.changedTouches[0].clientX - touchStart.x;
    const dy = event.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  }
</script>

<svelte:window {onkeydown} />

<div class="viewer" role="dialog" aria-modal="true" transition:fade={{ duration: 150 }}>
  <div class="stage" class:zoomed role="presentation" {ontouchstart} {ontouchend}>
    {#key photo.url}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <img
        src={photo.url}
        alt=""
        style:background-image="url({photo.thumb_url})"
        onclick={() => (zoomed = !zoomed)}
      />
    {/key}
  </div>

  <button type="button" class="close" onclick={onclose} aria-label={t('common.close')}>✕</button>
  {#if photos.length > 1}
    <button type="button" class="nav prev" onclick={() => go(-1)} disabled={index === 0} aria-label={t('photo.previous')}>‹</button>
    <button type="button" class="nav next" onclick={() => go(1)} disabled={index === photos.length - 1} aria-label={t('photo.next')}>›</button>
    <span class="count">{index + 1} / {photos.length}</span>
  {/if}
</div>

<style>
  /* Always black, also in light mode: it's a photo viewer */
  .viewer {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: #000;
    color: #fff;
  }

  .stage {
    position: absolute;
    inset: 0;
    overflow: auto;
    touch-action: pan-x pan-y pinch-zoom;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    /* The thumbnail shows (blurry) while the full photo loads */
    background-size: contain;
    background-position: center;
    background-repeat: no-repeat;
    cursor: zoom-in;
    user-select: none;
  }

  /* Zoomed: wider than the screen, scroll to read */
  .stage.zoomed { display: block; }
  .stage.zoomed img {
    max-width: none;
    max-height: none;
    width: 250%;
    cursor: zoom-out;
  }

  button {
    position: absolute;
    border: none;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    cursor: pointer;
    border-radius: 999px;
    font-size: 1.6rem;
    width: 52px;
    height: 52px;
    display: grid;
    place-items: center;
  }
  button:disabled { opacity: 0.25; cursor: default; }

  .close {
    top: calc(12px + env(safe-area-inset-top));
    right: 12px;
    font-size: 1.3rem;
  }
  .nav {
    top: 50%;
    transform: translateY(-50%);
    font-size: 2.2rem;
  }
  .prev { left: 8px; }
  .next { right: 8px; }

  .count {
    position: absolute;
    bottom: calc(16px + env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 12px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.55);
    font-size: 0.9rem;
  }
</style>
