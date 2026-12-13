import express from 'express';
import { db, transaction } from './db.js';
import { rawPhoto, readPhotoPair, savePhotoPair, removeFiles, photoFiles, sendUpload } from './uploads.js';

// Recipe photos: up to 4 cookbook pages and one photo of the finished dish.
// Recipes are global, so every logged-in user may see, add and delete them.
const router = express.Router();

export const MAX_PAGES = 4;

const photoUrls = (id) => ({ id, url: `/api/recipe-photos/${id}/full`, thumb_url: `/api/recipe-photos/${id}/thumb` });

// { dish: {id, url, thumb_url} | null, pages: [...] } for one recipe
export function recipePhotos(recipeId) {
  const rows = db
    .prepare('SELECT id, kind FROM recipe_photos WHERE recipe_id = ? ORDER BY position, id')
    .all(recipeId);
  const dish = rows.find((r) => r.kind === 'dish');
  return {
    dish: dish ? photoUrls(dish.id) : null,
    pages: rows.filter((r) => r.kind === 'page').map((r) => photoUrls(r.id)),
  };
}

// recipe_id -> thumbnail URL of its dish photo, for lists of recipes
export function dishThumbs() {
  const rows = db.prepare("SELECT id, recipe_id FROM recipe_photos WHERE kind = 'dish'").all();
  return new Map(rows.map((r) => [r.recipe_id, photoUrls(r.id).thumb_url]));
}

// Files of a recipe's photos (to remove them together with the recipe)
export function recipePhotoFiles(recipeId) {
  return photoFiles(db.prepare('SELECT file, thumb_file FROM recipe_photos WHERE recipe_id = ?').all(recipeId));
}

// Add a photo: ?kind=page (max 4, 409 when full) or ?kind=dish (replaces the old one).
// Body: see readPhotoPair() in uploads.js. Answers with all photos of the recipe.
router.post('/recipes/:id/photos', rawPhoto, (req, res) => {
  const recipeId = Number(req.params.id);
  const kind = req.query.kind;
  if (kind !== 'page' && kind !== 'dish') return res.status(400).json({ error: 'kind must be page or dish' });
  if (!db.prepare('SELECT id FROM recipes WHERE id = ?').get(recipeId)) {
    return res.status(404).json({ error: 'Recipe not found' });
  }
  const pair = readPhotoPair(req.body);
  if (!pair) return res.status(400).json({ error: 'Expected a JPEG photo' });

  const files = savePhotoPair(pair);
  let result;
  try {
    result = transaction(() => {
      let old = [];
      let position = 0;
      if (kind === 'dish') {
        old = db.prepare("SELECT file, thumb_file FROM recipe_photos WHERE recipe_id = ? AND kind = 'dish'").all(recipeId);
        db.prepare("DELETE FROM recipe_photos WHERE recipe_id = ? AND kind = 'dish'").run(recipeId);
      } else {
        const pages = db
          .prepare("SELECT COUNT(*) AS n, MAX(position) AS last FROM recipe_photos WHERE recipe_id = ? AND kind = 'page'")
          .get(recipeId);
        if (pages.n >= MAX_PAGES) return { full: true };
        position = (pages.last ?? -1) + 1;
      }
      db.prepare(`
        INSERT INTO recipe_photos (recipe_id, kind, position, file, thumb_file, created_by)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(recipeId, kind, position, files.file, files.thumb_file, req.user.id);
      return { old };
    });
  } catch (err) {
    removeFiles(files.file, files.thumb_file);
    throw err;
  }
  if (result.full) {
    removeFiles(files.file, files.thumb_file);
    return res.status(409).json({ error: `At most ${MAX_PAGES} book pages per recipe` });
  }
  removeFiles(photoFiles(result.old));
  res.status(201).json(recipePhotos(recipeId));
});

router.delete('/recipe-photos/:photoId', (req, res) => {
  const row = db
    .prepare('SELECT id, recipe_id, file, thumb_file FROM recipe_photos WHERE id = ?')
    .get(Number(req.params.photoId));
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  db.prepare('DELETE FROM recipe_photos WHERE id = ?').run(row.id);
  removeFiles(row.file, row.thumb_file);
  res.json(recipePhotos(row.recipe_id));
});

// Move a book page one place up (-1) or down (1)
router.post('/recipe-photos/:photoId/move', (req, res) => {
  const direction = req.body?.direction;
  if (direction !== -1 && direction !== 1) return res.status(400).json({ error: 'direction must be -1 or 1' });
  const row = db
    .prepare("SELECT id, recipe_id FROM recipe_photos WHERE id = ? AND kind = 'page'")
    .get(Number(req.params.photoId));
  if (!row) return res.status(404).json({ error: 'Photo not found' });

  transaction(() => {
    const pages = db
      .prepare("SELECT id FROM recipe_photos WHERE recipe_id = ? AND kind = 'page' ORDER BY position, id")
      .all(row.recipe_id)
      .map((p) => p.id);
    const from = pages.indexOf(row.id);
    const to = from + direction;
    if (to < 0 || to >= pages.length) return;
    [pages[from], pages[to]] = [pages[to], pages[from]];
    const update = db.prepare('UPDATE recipe_photos SET position = ? WHERE id = ?');
    pages.forEach((id, position) => update.run(position, id));
  });
  res.json(recipePhotos(row.recipe_id));
});

// The image itself (any logged-in user, like recipes)
router.get('/recipe-photos/:photoId/:size', (req, res) => {
  const size = req.params.size;
  if (size !== 'full' && size !== 'thumb') return res.status(404).json({ error: 'Photo not found' });
  const row = db.prepare('SELECT file, thumb_file FROM recipe_photos WHERE id = ?').get(Number(req.params.photoId));
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  sendUpload(res, size === 'full' ? row.file : row.thumb_file);
});

export default router;
