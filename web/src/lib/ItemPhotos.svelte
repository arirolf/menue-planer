<script>
  import { t } from './i18n.svelte.js';
  import PhotoSlot from './PhotoSlot.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import { uploadPhoto } from './photos.js';
  import { normalizeItemName } from '../../../shared/names.js';

  // Front + back photo of an item name in a household (list items and Basics share them).
  // Saved right away, not with the Save button of the form around it;
  // onphotos(key, { front, back }) reports changes.
  let { householdId, name, photos = null, onphotos } = $props();

  const SIDES = ['front', 'back'];
  let key = $derived(normalizeItemName(name));
  let current = $derived({ front: photos?.front ?? null, back: photos?.back ?? null });
  let viewing = $state(null);
  let viewerPhotos = $derived(SIDES.map((s) => current[s]).filter(Boolean));

  function photoUrl(side) {
    return `/api/households/${householdId}/item-photos/${side}?name=${encodeURIComponent(name)}`;
  }

  async function uploadSide(side, file) {
    const photo = await uploadPhoto(photoUrl(side), file, 'PUT');
    onphotos?.(key, { ...current, [side]: photo });
  }

  async function removeSide(side) {
    const res = await fetch(photoUrl(side), { method: 'DELETE' });
    if (!res.ok && res.status !== 404) throw new Error();
    onphotos?.(key, { ...current, [side]: null });
  }
</script>

<span class="label">{t('item.photos')}</span>
<div class="photos">
  {#each SIDES as side (side)}
    <PhotoSlot
      label={t(`item.${side}`)}
      photo={current[side]}
      upload={(file) => uploadSide(side, file)}
      remove={() => removeSide(side)}
      onview={() => (viewing = viewerPhotos.indexOf(current[side]))}
    />
  {/each}
</div>
<p class="hint">{t('item.photosHint', { name })}</p>

{#if viewing !== null && viewerPhotos.length}
  <PhotoViewer photos={viewerPhotos} start={Math.max(0, viewing)} onclose={() => (viewing = null)} />
{/if}

<style>
  .photos {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .hint {
    margin: 8px 0 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
