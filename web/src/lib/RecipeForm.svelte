<script>
  import { TIME_LABELS, DIFFICULTIES, effortLabel } from './constants.js';
  import { t, numberFormat } from './i18n.svelte.js';
  import { BASE_SERVINGS, PRESET_SERVINGS, suggestedAmount } from '../../../shared/scale.js';
  import { categoryName } from './categories.js';
  import { features } from './features.svelte.js';
  import PhotoSlot from './PhotoSlot.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import { uploadPhoto } from './photos.js';

  // Props: what the parent component passes in.
  // onedit(id): open a just created recipe for editing (to add photos)
  let { recipe = null, onsaved = () => {}, oncancel = null, onedit = null } = $props();

  const isEdit = recipe !== null;

  let name = $state(recipe?.name ?? '');
  let timeRange = $state(recipe?.time_range ?? 3);
  let difficulty = $state(recipe?.difficulty ?? 1);
  let notes = $state(recipe?.notes ?? '');
  let book = $state(recipe?.book ?? '');
  let page = $state(recipe?.page ?? '');
  // Photos are saved right away (they need the recipe's id), not with the Save button
  const MAX_PAGES = 4;
  let photos = $state(recipe?.photos ?? { dish: null, pages: [] });
  let photoError = $state('');
  let pageBusy = $state(false);
  // { photos, start } while the full-screen viewer is open
  let viewer = $state(null);
  // Id of the recipe saved last (new recipes), for "add photos"
  let savedId = $state(null);
  let checked = $state(recipe?.checked ?? false);
  // amount = for 4 people. amount_6 / amount_8 are only filled when typed by hand,
  // otherwise they're calculated (shown greyed out as a suggestion).
  // category_id: undefined = use what's remembered for that name, a number or null = picked here.
  const emptyIngredient = () => ({ amount: '', name: '', amount_6: '', amount_8: '', category_id: undefined });

  let ingredients = $state(
    recipe?.ingredients?.length
      ? recipe.ingredients.map((ing) => ({
          amount: ing.amount ?? '',
          name: ing.name,
          amount_6: ing.amount_6 ?? '',
          amount_8: ing.amount_8 ?? '',
          category_id: undefined,
        }))
      : [emptyIngredient()]
  );

  // Open straight away if someone already typed amounts for 6 / 8
  let showPresets = $state(
    ingredients.some((ing) => PRESET_SERVINGS.some((n) => ing[`amount_${n}`]))
  );

  // Categories (shared with shopping lists) and the remembered category per item name
  let shop = $state({ categories: [], tags: {} });
  let byId = $derived(new Map(shop.categories.map((c) => [c.id, c])));
  // Ingredient whose category picker is open
  let tagging = $state(null);

  fetch('/api/shop')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data) shop = data;
    })
    .catch(() => {});

  function categoryOf(ing) {
    if (ing.category_id !== undefined) return byId.get(ing.category_id) ?? null;
    return byId.get(shop.tags[ing.name.trim().toLocaleLowerCase('de')]) ?? null;
  }

  function pickCategory(ing, id) {
    ing.category_id = id;
    tagging = null;
  }

  let saving = $state(false);
  let message = $state('');
  let error = $state('');

  function addIngredient() {
    ingredients.push(emptyIngredient());
  }

  function removeIngredient(index) {
    ingredients.splice(index, 1);
    tagging = null;
  }

  async function save(event) {
    event.preventDefault();
    error = '';
    message = '';

    if (!name.trim()) {
      error = t('recipeForm.nameRequired');
      return;
    }

    const cleaned = ingredients
      .filter((ing) => ing.name.trim())
      .map((ing) => ({
        name: ing.name.trim(),
        amount: ing.amount.trim() || null,
        amount_6: ing.amount_6.trim() || null,
        amount_8: ing.amount_8.trim() || null,
        // Only send it when picked here, so saving doesn't overwrite tags set elsewhere
        ...(ing.category_id !== undefined && { category_id: ing.category_id }),
      }));

    saving = true;
    try {
      const res = await fetch(isEdit ? `/api/recipes/${recipe.id}` : '/api/recipes', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          time_range: timeRange,
          difficulty,
          notes: notes.trim() || null,
          book: book.trim() || null,
          page: page.trim() || null,
          // Left out when the feature is off, so the stored value isn't touched
          ...(features.recipeChecks && { checked }),
          ingredients: cleaned,
        }),
      });
      if (!res.ok) throw new Error(t('common.saveFailed'));
      const saved = await res.json();

      if (isEdit) {
        onsaved();
        return;
      }

      message = t('recipeForm.saved', { name: name.trim() });
      savedId = saved.id;
      name = '';
      timeRange = 3;
      difficulty = 1;
      notes = '';
      book = '';
      page = '';
      checked = false;
      ingredients = [emptyIngredient()];
      tagging = null;
      // Fresh tags, so the next recipe already knows the new ones
      const res2 = await fetch('/api/shop');
      if (res2.ok) shop = await res2.json();
    } catch (e) {
      error = e.message;
    } finally {
      saving = false;
    }
  }

  // ---------- Photos ----------

  async function photoRequest(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error);
    photos = data;
  }

  async function uploadDish(file) {
    photos = await uploadPhoto(`/api/recipes/${recipe.id}/photos?kind=dish`, file);
  }

  async function addPage(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    pageBusy = true;
    photoError = '';
    try {
      photos = await uploadPhoto(`/api/recipes/${recipe.id}/photos?kind=page`, file);
    } catch {
      photoError = t('photo.uploadFailed');
    } finally {
      pageBusy = false;
    }
  }

  async function removePage(photo) {
    if (!confirm(t('photo.confirmDelete'))) return;
    photoError = '';
    try {
      await photoRequest(`/api/recipe-photos/${photo.id}`, { method: 'DELETE' });
    } catch {
      photoError = t('photo.deleteFailed');
    }
  }

  async function movePage(photo, direction) {
    photoError = '';
    try {
      await photoRequest(`/api/recipe-photos/${photo.id}/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction }),
      });
    } catch {
      photoError = t('common.notSaved');
    }
  }
</script>

<div class="page">
  <h1>{t(isEdit ? 'recipeForm.edit' : 'recipeForm.new')}</h1>

  <form onsubmit={save}>
    <div class="field">
      <label class="label" for="name">{t('common.name')}</label>
      <input id="name" type="text" bind:value={name} placeholder={t('recipeForm.namePlaceholder')} />
    </div>

    <div class="field">
      <span class="label">{t('common.time')}</span>
      <div class="chips">
        {#each TIME_LABELS.slice(1) as label, i}
          <button
            type="button"
            class="chip"
            class:active={timeRange === i + 1}
            onclick={() => (timeRange = i + 1)}
          >
            {label}
          </button>
        {/each}
      </div>
    </div>

    <div class="field">
      <span class="label">{t('common.effort')}</span>
      <div class="chips">
        {#each DIFFICULTIES as level}
          <button
            type="button"
            class="chip"
            class:active={difficulty === level}
            onclick={() => (difficulty = level)}
          >
            {effortLabel(level)}
          </button>
        {/each}
      </div>
      <p class="hint">{t('recipe.difficulty')[difficulty]}</p>
    </div>

    <div class="field">
      <span class="label">{t('servings.ingredientsFor', { n: BASE_SERVINGS })}</span>
      <button type="button" class="presets-toggle" onclick={() => (showPresets = !showPresets)}>
        {t('recipeForm.showPresets')} {showPresets ? '▲' : '▼'}
      </button>
      {#if showPresets}<p class="hint presets-hint">{t('recipeForm.presetsHint')}</p>{/if}

      {#each ingredients as ing, i}
        <div class="ingredient-row" class:grouped={showPresets}>
          <input type="text" class="amount" bind:value={ing.amount} placeholder={t('recipeForm.amountPlaceholder')} />
          <input type="text" bind:value={ing.name} placeholder={t('recipeForm.ingredientPlaceholder')} />
          {#if shop.categories.length > 0}
            {@const cat = categoryOf(ing)}
            <button
              type="button"
              class="cat"
              class:faint={!cat}
              class:active={tagging === i}
              onclick={() => (tagging = tagging === i ? null : i)}
              aria-label={t('list.setCategory')}
              title={cat ? categoryName(cat) : t('list.setCategory')}
            >
              {cat?.emoji ?? '🏷️'}
            </button>
          {/if}
          <button
            type="button"
            class="remove"
            onclick={() => removeIngredient(i)}
            disabled={ingredients.length === 1}
            aria-label={t('recipeForm.removeIngredient')}
          >
            ✕
          </button>
        </div>
        {#if tagging === i}
          <div class="picker">
            {#each shop.categories as c (c.id)}
              <button
                type="button"
                class="chip small-chip"
                class:active={categoryOf(ing)?.id === c.id}
                onclick={() => pickCategory(ing, c.id)}
              >
                {c.emoji ?? ''} {categoryName(c)}
              </button>
            {/each}
            {#if categoryOf(ing)}
              <button type="button" class="chip small-chip" onclick={() => pickCategory(ing, null)}>
                ✕ {t('list.noCategory')}
              </button>
            {/if}
          </div>
        {/if}
        {#if showPresets}
          <div class="preset-row">
            {#each PRESET_SERVINGS as n}
              {@const key = `amount_${n}`}
              <label class="preset">
                <span>{n} 👤</span>
                <input
                  type="text"
                  bind:value={ing[key]}
                  class:own={ing[key].trim()}
                  placeholder={suggestedAmount(ing.amount.trim(), n, numberFormat()) ?? ''}
                  aria-label={t('recipeForm.amountFor', { n })}
                />
              </label>
            {/each}
          </div>
        {/if}
      {/each}
      <button type="button" class="add" onclick={addIngredient}>{t('recipeForm.addIngredient')}</button>
    </div>

    <div class="field">
      <label class="label" for="notes">{t('recipeForm.notes')}</label>
      <textarea id="notes" bind:value={notes} maxlength="2000" placeholder={t('recipeForm.notesPlaceholder')}></textarea>
    </div>

    <div class="field source">
      <div>
        <label class="label" for="book">{t('recipeForm.book')}</label>
        <input id="book" type="text" bind:value={book} maxlength="100" placeholder={t('recipeForm.bookPlaceholder')} />
      </div>
      <div class="page-field">
        <label class="label" for="page">{t('recipeForm.page')}</label>
        <input id="page" type="text" bind:value={page} maxlength="30" placeholder={t('recipeForm.pagePlaceholder')} />
      </div>
    </div>

    {#if isEdit}
      <div class="field">
        <span class="label">{t('recipeForm.photos')}</span>
        <div class="dish">
          <PhotoSlot
            label={t('recipeForm.dishPhoto')}
            photo={photos.dish}
            upload={uploadDish}
            remove={() => photoRequest(`/api/recipe-photos/${photos.dish.id}`, { method: 'DELETE' })}
            onview={() => (viewer = { photos: [photos.dish], start: 0 })}
          />
        </div>

        <span class="sublabel">{t('recipeForm.bookPages', { n: photos.pages.length, max: MAX_PAGES })}</span>
        <div class="pages">
          {#each photos.pages as photo, i (photo.id)}
            <div class="page-photo">
              <button type="button" class="thumb" onclick={() => (viewer = { photos: photos.pages, start: i })}>
                <img src={photo.thumb_url} alt={t('recipeForm.pageN', { n: i + 1 })} loading="lazy" />
              </button>
              <div class="page-actions">
                <button type="button" onclick={() => movePage(photo, -1)} disabled={i === 0} aria-label={t('recipeForm.moveUp')}>◀</button>
                <button type="button" onclick={() => removePage(photo)} aria-label={t('photo.delete')}>🗑️</button>
                <button type="button" onclick={() => movePage(photo, 1)} disabled={i === photos.pages.length - 1} aria-label={t('recipeForm.moveDown')}>▶</button>
              </div>
            </div>
          {/each}
          {#if photos.pages.length < MAX_PAGES}
            <label class="add-page" class:busy={pageBusy}>
              {pageBusy ? t('photo.uploading') : t('photo.add')}
              <input type="file" accept="image/*" onchange={addPage} disabled={pageBusy} hidden />
            </label>
          {/if}
        </div>
        {#if photoError}<p class="error">{photoError}</p>{/if}
      </div>
    {:else}
      <p class="hint photo-hint">{t('recipeForm.photosAfterSave')}</p>
    {/if}

    {#if features.recipeChecks}
      <label class="field check">
        <input type="checkbox" bind:checked />
        <span>{t('recipeForm.checked')}</span>
      </label>
    {/if}

    <div class="actions">
      {#if oncancel}
        <button type="button" class="cancel" onclick={oncancel}>{t(isEdit ? 'common.cancel' : 'common.back')}</button>
      {/if}
      <button type="submit" class="btn-primary save" disabled={saving}>
        {saving ? t('common.saving') : t('recipeForm.save')}
      </button>
    </div>

    {#if error}<p class="error">{error}</p>{/if}
    {#if message}
      <p class="success">{message}</p>
      {#if savedId && onedit}
        <button type="button" class="add-photos" onclick={() => onedit(savedId)}>{t('recipeForm.addPhotos')}</button>
      {/if}
    {/if}
  </form>
</div>

{#if viewer}
  <PhotoViewer photos={viewer.photos} start={viewer.start} onclose={() => (viewer = null)} />
{/if}

<style>
  h1 {
    font-size: 2rem;
    margin: 0 0 24px;
    text-align: center;
  }

  form {
    background: var(--card);
    padding: 24px;
    border-radius: 20px;
    box-shadow: var(--shadow);
  }

  .field { margin-bottom: 24px; }

  .source {
    display: flex;
    gap: 12px;
  }
  .source > div { flex: 1; min-width: 0; }
  .source .page-field { flex: 0 0 34%; }
  .source input { width: 100%; }

  .sublabel {
    display: block;
    margin: 16px 0 8px;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .dish { max-width: 50%; }
  .pages {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 12px;
  }
  .page-photo {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .page-photo .thumb {
    padding: 0;
    border: none;
    border-radius: 12px;
    overflow: hidden;
    aspect-ratio: 3 / 4;
    cursor: zoom-in;
    background: var(--tag);
  }
  .page-photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .page-actions {
    display: flex;
    gap: 4px;
  }
  .page-actions button {
    flex: 1;
    min-height: 44px;
    border: none;
    border-radius: 10px;
    background: var(--tag);
    color: var(--text);
    cursor: pointer;
  }
  .page-actions button:disabled { opacity: 0.35; cursor: default; }
  .add-page {
    aspect-ratio: 3 / 4;
    display: grid;
    place-items: center;
    text-align: center;
    padding: 8px;
    border: 2px dashed var(--tag);
    border-radius: 12px;
    cursor: pointer;
  }
  .add-page:hover { border-color: var(--accent); }
  .add-page.busy { color: var(--muted); cursor: wait; }
  .photo-hint { margin: -8px 0 24px; }
  .add-photos {
    display: block;
    margin: 8px auto 0;
    min-height: 48px;
    padding: 0 20px;
    border: 2px solid var(--accent);
    border-radius: 999px;
    background: none;
    color: var(--accent);
    font: inherit;
    cursor: pointer;
  }

  .hint {
    font-size: 0.9rem;
    color: var(--muted);
    margin: 8px 0 0;
  }

  .ingredient-row {
    display: flex;
    gap: 8px;
    margin-bottom: 8px;
  }

  .ingredient-row .amount { width: 100px; flex-shrink: 0; }

  .presets-toggle {
    display: block;
    margin: -2px 0 10px;
    padding: 4px 0;
    border: none;
    background: none;
    color: var(--accent);
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .presets-hint { margin: 0 0 12px; font-size: 0.85rem; }

  /* With 6/8 amounts shown, each ingredient becomes a little group */
  .ingredient-row.grouped { margin-bottom: 4px; }
  .preset-row {
    display: flex;
    gap: 8px;
    margin: 0 52px 14px 0;
  }
  .preset {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    color: var(--muted);
    white-space: nowrap;
  }
  .preset input {
    padding: 8px 10px;
    font-size: 0.9rem;
  }
  .preset input::placeholder { color: var(--muted); opacity: 0.7; }
  .preset input.own { border-color: var(--accent); }

  .check {
    display: flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
  }
  .check input {
    width: 22px;
    height: 22px;
    accent-color: var(--accent);
  }

  .remove {
    flex-shrink: 0;
    width: 44px;
    border: none;
    border-radius: 12px;
    background: var(--tag);
    color: var(--muted);
    font-size: 1rem;
    cursor: pointer;
  }
  .remove:disabled { opacity: 0.3; cursor: default; }

  .cat {
    flex-shrink: 0;
    width: 44px;
    border: 2px solid var(--tag);
    border-radius: 12px;
    background: none;
    font-size: 1.1rem;
    cursor: pointer;
  }
  .cat.faint { opacity: 0.45; }
  .cat:hover,
  .cat.active { border-color: var(--accent); opacity: 1; }

  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 12px;
  }
  .small-chip { font-size: 0.85rem; }

  .add {
    border: 2px dashed var(--tag);
    background: none;
    color: var(--muted);
    width: 100%;
    padding: 10px;
    border-radius: 12px;
    font: inherit;
    cursor: pointer;
  }
  .add:hover { border-color: var(--accent); color: var(--accent); }

  .actions {
    display: flex;
    gap: 12px;
  }

  .save { flex: 1; }

  .cancel {
    padding: 14px 20px;
    border: 2px solid var(--tag);
    border-radius: 999px;
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }

  p.error, p.success { text-align: center; margin: 16px 0 0; }
</style>