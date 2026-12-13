<script>
  import { fly, fade } from 'svelte/transition';
  import { t } from './i18n.svelte.js';
  import QuantityStepper from './QuantityStepper.svelte';
  import PhotoSlot from './PhotoSlot.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import { uploadPhoto } from './photos.js';
  import { normalizeItemName } from '../../../shared/names.js';

  // Count and note of one list item. onsaved(changes) gets the fields that were saved.
  // Photos (front + back) belong to the item name in householdId and are saved right
  // away, not with the Save button; onphotos(key, { front, back }) reports changes.
  let { listId, item, householdId = null, photos = null, onphotos, onclose, onsaved } = $props();

  const SIDES = ['front', 'back'];
  let key = $derived(normalizeItemName(item.name));
  let current = $derived({ front: photos?.front ?? null, back: photos?.back ?? null });
  let viewing = $state(null);
  let viewerPhotos = $derived(SIDES.map((s) => current[s]).filter(Boolean));

  function photoUrl(side) {
    return `/api/households/${householdId}/item-photos/${side}?name=${encodeURIComponent(item.name)}`;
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

  // Start values only: the sheet is created fresh for every item
  // svelte-ignore state_referenced_locally
  let quantity = $state(item.quantity ?? 1);
  // svelte-ignore state_referenced_locally
  let note = $state(item.note ?? '');
  let saving = $state(false);
  let error = $state('');

  async function save(event) {
    event.preventDefault();
    const changes = {};
    if (quantity !== (item.quantity ?? 1)) changes.quantity = quantity;
    const cleanNote = note.trim();
    if (cleanNote !== (item.note ?? '')) changes.note = cleanNote;
    if (Object.keys(changes).length === 0) return onclose();

    saving = true;
    error = '';
    try {
      const res = await fetch(`/api/lists/${listId}/items/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new Error();
      onsaved({ ...changes, ...(changes.note !== undefined ? { note: cleanNote || null } : {}) });
    } catch {
      error = t('common.notSaved');
    } finally {
      saving = false;
    }
  }
</script>

<button class="backdrop" aria-label={t('common.close')} onclick={onclose} transition:fade={{ duration: 150 }}></button>

<form class="sheet" onsubmit={save} transition:fly={{ y: 300, duration: 250 }}>
  <h2>
    {#if item.amount}<span class="amount">{item.amount}</span>{/if}
    {item.name}
  </h2>
  {#if item.recipe_name}<p class="sub">🍽️ {item.recipe_name}</p>{/if}

  <div class="field">
    <span class="label">{t('item.count')}</span>
    <QuantityStepper bind:value={quantity} />
  </div>

  <div class="field">
    <label class="label" for="item-note">{t('item.note')}</label>
    <textarea id="item-note" bind:value={note} maxlength="300" rows="3" placeholder={t('item.notePlaceholder')}></textarea>
  </div>

  {#if householdId}
    <div class="field">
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
      <p class="hint">{t('item.photosHint', { name: item.name })}</p>
    </div>
  {/if}

  {#if error}<p class="error">{error}</p>{/if}

  <div class="sheet-actions">
    <button type="button" class="ghost" onclick={onclose}>{t('common.cancel')}</button>
    <button type="submit" class="btn-primary" disabled={saving}>
      {saving ? t('common.saving') : t('common.save')}
    </button>
  </div>
</form>

{#if viewing !== null && viewerPhotos.length}
  <PhotoViewer photos={viewerPhotos} start={Math.max(0, viewing)} onclose={() => (viewing = null)} />
{/if}

<style>
  .amount {
    color: var(--muted);
    font-weight: 400;
    margin-right: 6px;
  }

  textarea { width: 100%; }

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
  .ghost,
  .btn-primary { min-height: 52px; }
  .error { text-align: center; }
</style>
