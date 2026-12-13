<script>
  import { t } from './i18n.svelte.js';
  import { pickPhoto } from './photos.js';

  // One photo place: empty -> "add photo" button, filled -> thumbnail (tap = view)
  // with Replace and 🗑️. upload(file) and remove() do the requests and throw on failure.
  let { label = '', photo = null, upload, remove, onview } = $props();

  let busy = $state(false);
  let error = $state('');

  async function choose() {
    const file = await pickPhoto();
    if (!file) return;
    busy = true;
    error = '';
    try {
      await upload(file);
    } catch {
      error = t('photo.uploadFailed');
    } finally {
      busy = false;
    }
  }

  async function del() {
    if (!confirm(t('photo.confirmDelete'))) return;
    busy = true;
    error = '';
    try {
      await remove();
    } catch {
      error = t('photo.deleteFailed');
    } finally {
      busy = false;
    }
  }
</script>

<div class="slot">
  {#if label}<span class="slot-label">{label}</span>{/if}
  {#if busy}
    <div class="box busy">{t('photo.uploading')}</div>
  {:else if photo}
    <button type="button" class="box thumb" onclick={onview} aria-label={label}>
      <img src={photo.thumb_url} alt="" loading="lazy" />
    </button>
    <div class="actions">
      <button type="button" class="small" onclick={choose}>{t('photo.replace')}</button>
      <button type="button" class="small" onclick={del} aria-label={t('photo.delete')}>🗑️</button>
    </div>
  {:else}
    <button type="button" class="box add" onclick={choose}>{t('photo.add')}</button>
  {/if}
  {#if error}<span class="error">{error}</span>{/if}
</div>

<style>
  .slot {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .slot-label {
    font-size: 0.85rem;
    color: var(--muted);
  }

  .box {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 14px;
    border: 2px dashed var(--tag);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    display: grid;
    place-items: center;
    text-align: center;
    padding: 8px;
  }
  .add { cursor: pointer; }
  .add:hover { border-color: var(--accent); }
  .busy { color: var(--muted); }

  .thumb {
    padding: 0;
    border-style: solid;
    overflow: hidden;
    cursor: zoom-in;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .actions {
    display: flex;
    gap: 6px;
  }
  .small {
    flex: 1;
    min-height: 44px;
    border: none;
    border-radius: 10px;
    background: var(--tag);
    color: var(--text);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .actions .small:last-child { flex: 0 0 48px; }

  .error {
    font-size: 0.8rem;
    color: var(--error);
  }
</style>
