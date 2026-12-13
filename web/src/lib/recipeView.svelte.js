// The full-screen recipe view (RecipeView.svelte, shown by App.svelte over any tab).
// openRecipe({ id, servings?, meal?, calendarId?, onchange? }):
//   servings   – number of people to start with (default: the recipe's 4)
//   meal       – a planned meal ({ id, servings }) to save a changed number of people to
//   onchange() – called after the recipe or the meal was changed, so the opener can reload
export const recipeView = $state({ current: null });

export function openRecipe(options) {
  recipeView.current = options;
}

export function closeRecipe() {
  recipeView.current = null;
}
