<script>
  import { onMount } from 'svelte';
  import { fly } from 'svelte/transition';
  import { TIME_LABELS, effortLabel } from './constants.js';
  import { t, numberFormat } from './i18n.svelte.js';
  import { BASE_SERVINGS, amountFor } from '../../../shared/scale.js';
  import ServingsPicker from './ServingsPicker.svelte';
  import PhotoViewer from './PhotoViewer.svelte';
  import RecipeForm from './RecipeForm.svelte';

  // Full-screen page for one recipe: dish photo, source, ingredients for any number of
  // people, book pages. Opened via openRecipe() in recipeView.svelte.js.
  // meal + calendarId: opened from a planned meal, whose number of people can be saved.
  let { id, servings: startServings = null, meal = null, calendarId = null, onchange = null, onclose } = $props();

  let recipe = $state(null);
  let error = $state('');
  // svelte-ignore state_referenced_locally
  let servings = $state(startServings ?? meal?.servings ?? BASE_SERVINGS);
  // svelte-ignore state_referenced_locally
  let mealServings = $state(meal?.servings ?? null);
  let mealMessage = $state('');
  let editing = $state(false);
  let viewer = $state(null);

  let source = $derived.by(() => {
    if (!recipe?.book && !recipe?.page) return '';
    if (!recipe.page) return recipe.book;
    const page = t('view.page', { page: recipe.page });
    return recipe.book ? `${recipe.book}, ${page}` : page;
  });

  async function load() {
    error = '';
    try {
      const res = await fetch(`/api/recipes/${id}`);
      if (!res.ok) throw new Error(t('common.loadRecipeFailed'));
      recipe = await res.json();
    } catch (e) {
      error = e.message;
    }
  }

  function amount(ing) {
    return amountFor(ing, servings, numberFormat()) ?? '';
  }

  async function saveForMeal() {
    mealMessage = '';
    try {
      const res = await fetch(`/api/calendars/${calendarId}/meals/${meal.id}/servings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ servings }),
      });
      if (!res.ok) throw new Error();
      mealServings = servings;
      mealMessage = t('view.mealSaved', { n: servings });
      onchange?.();
    } catch {
      mealMessage = t('common.notSaved');
    }
  }

  function afterEdit() {
    editing = false;
    load();
    onchange?.();
  }

  // The phone's back gesture / browser back closes the view instead of leaving the app
  let pushed = false;
  function close() {
    if (pushed) history.back();
    else onclose();
  }

  onMount(() => {
    history.pushState({ recipeView: true }, '');
    pushed = true;
    const onpop = () => {
      pushed = false;
      onclose();
    };
    window.addEventListener('popstate', onpop);
    // The page behind must not scroll along
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onpop);
      document.body.style.overflow = overflow;
    };
  });

  load();
</script>

<div class="view" role="dialog" aria-modal="true" transition:fly={{ y: 40, duration: 200 }}>
  <div class="bar">
    <button class="back" onclick={() => (editing ? (editing = false) : close())}>‹ {t('common.back')}</button>
    {#if recipe && !editing}
      <button class="edit" onclick={() => (editing = true)}>✏️ {t('common.edit')}</button>
    {/if}
  </div>

  {#if error}
    <p class="error">{error}</p>
  {:else if !recipe}
    <p class="muted">{t('common.loading')}</p>
  {:else if editing}
    <div class="content">
      <RecipeForm {recipe} onsaved={afterEdit} oncancel={afterEdit} />
    </div>
  {:else}
    {#if recipe.photos?.dish}
      <button
        class="hero photo"
        style:background-image="url({recipe.photos.dish.url}), url({recipe.photos.dish.thumb_url})"
        onclick={() => (viewer = { photos: [recipe.photos.dish], start: 0 })}
      >
        <h1>{recipe.name}</h1>
      </button>
    {:else}
      <div class="hero plain"><h1>{recipe.name}</h1></div>
    {/if}

    <div class="content">
      <div class="tags">
        <span class="tag">⏱️ {TIME_LABELS[recipe.time_range]}</span>
        <span class="tag">{effortLabel(recipe.difficulty)}</span>
        {#if source}<span class="tag">📕 {source}</span>{/if}
      </div>

      {#if recipe.notes}<p class="notes">📖 {recipe.notes}</p>{/if}

      {#if recipe.ingredients.length > 0}
        <section>
          <ServingsPicker bind:servings />
          {#if meal && calendarId}
            {#if servings !== mealServings}
              <button class="save-meal" onclick={saveForMeal}>{t('view.saveForMeal', { n: servings })}</button>
            {/if}
            {#if mealMessage}<p class="message">{mealMessage}</p>{/if}
          {/if}

          <span class="label">{t('servings.ingredientsFor', { n: servings })}</span>
          <ul class="ingredients">
            {#each recipe.ingredients as ing}
              {@const scaled = amount(ing)}
              <li>
                <span class="amount">
                  {scaled}
                  {#if servings !== BASE_SERVINGS && ing.amount && scaled !== ing.amount}
                    <small>({ing.amount})</small>
                  {/if}
                </span>
                <span class="name">{ing.name}</span>
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      {#if recipe.photos?.pages.length}
        <section>
          <span class="label">{t('view.bookPages')}</span>
          <div class="pages">
            {#each recipe.photos.pages as photo, i (photo.id)}
              <button class="page-thumb" onclick={() => (viewer = { photos: recipe.photos.pages, start: i })}>
                <img src={photo.thumb_url} alt={t('recipeForm.pageN', { n: i + 1 })} loading="lazy" />
              </button>
            {/each}
          </div>
        </section>
      {/if}
    </div>
  {/if}
</div>

{#if viewer}
  <PhotoViewer photos={viewer.photos} start={viewer.start} onclose={() => (viewer = null)} />
{/if}

<style>
  .view {
    position: fixed;
    inset: 0;
    z-index: 60;
    overflow-y: auto;
    background: var(--bg);
    padding-bottom: calc(32px + env(safe-area-inset-bottom));
  }

  .bar {
    position: sticky;
    top: 0;
    z-index: 2;
    max-width: 480px;
    margin: 0 auto;
    display: flex;
    justify-content: space-between;
    padding: calc(10px + env(safe-area-inset-top)) 12px 10px;
    background: var(--bg);
  }
  .bar button {
    min-height: 48px;
    padding: 0 14px;
    border: none;
    border-radius: 999px;
    background: var(--card);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    box-shadow: var(--shadow);
    cursor: pointer;
  }

  .hero {
    display: flex;
    align-items: flex-end;
    width: 100%;
    max-width: 480px;
    margin: 0 auto;
    padding: 20px 16px;
    border: none;
    text-align: left;
    font: inherit;
  }
  .hero h1 {
    margin: 0;
    font-size: 1.9rem;
    line-height: 1.15;
  }
  .hero.plain { color: var(--text); }
  /* Photo with a dark fade at the bottom so the white name stays readable */
  .hero.photo {
    min-height: 260px;
    color: #fff;
    background-size: cover;
    background-position: center;
    cursor: zoom-in;
    position: relative;
  }
  .hero.photo::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, transparent 35%, rgba(0, 0, 0, 0.75));
  }
  .hero.photo h1 {
    position: relative;
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  }

  .content {
    max-width: 480px;
    margin: 0 auto;
    padding: 16px;
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }
  .tag {
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--tag);
    font-size: 0.9rem;
  }

  .notes {
    white-space: pre-line;
    color: var(--muted);
    margin: 0 0 16px;
  }

  section {
    background: var(--card);
    border-radius: 20px;
    padding: 18px;
    margin-bottom: 16px;
    box-shadow: var(--shadow);
  }

  .label {
    display: block;
    margin: 4px 0 10px;
    font-weight: 600;
  }

  .ingredients {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .ingredients li {
    display: flex;
    gap: 12px;
    padding: 9px 0;
    border-bottom: 1px solid var(--tag);
  }
  .ingredients li:last-child { border-bottom: none; }
  .amount {
    flex: 0 0 38%;
    font-weight: 600;
  }
  .amount small {
    font-weight: 400;
    color: var(--muted);
  }

  .save-meal {
    width: 100%;
    min-height: 48px;
    margin-bottom: 12px;
    border: 2px solid var(--accent);
    border-radius: 999px;
    background: none;
    color: var(--accent);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .message {
    margin: -4px 0 12px;
    text-align: center;
    color: var(--muted);
  }

  .pages {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 10px;
  }
  .page-thumb {
    padding: 0;
    border: none;
    border-radius: 12px;
    overflow: hidden;
    aspect-ratio: 3 / 4;
    background: var(--tag);
    cursor: zoom-in;
  }
  .page-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .muted,
  .error {
    text-align: center;
    padding: 24px;
  }
  .muted { color: var(--muted); }
</style>
