import express from 'express';
import { db, transaction } from './db.js';
import { normalizeItemName } from './shared/names.js';
import { rawPhoto, readPhotoPair, savePhotoPair, removeFiles, photoFiles, sendUpload } from './uploads.js';

// Item photos: front + back per item name, shared by everyone in a household.
// Any list item with that name shows them (typed, scanned or added from Basics).
const router = express.Router();

const SIDES = ['front', 'back'];
const MAX_NAME = 100;

function isMember(householdId, userId) {
  return Boolean(
    db.prepare('SELECT 1 FROM household_members WHERE household_id = ? AND user_id = ?').get(householdId, userId)
  );
}

// Middleware: household from :id, 404 if the user isn't a member
function loadHousehold(req, res, next) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || !isMember(id, req.user.id)) {
    return res.status(404).json({ error: 'Household not found' });
  }
  req.householdId = id;
  next();
}

// ?name= and :side for upload / delete; returns { error } or { key, side }
function readTarget(req) {
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  const key = normalizeItemName(name);
  if (!key || key.length > MAX_NAME) return { error: `name is required (max ${MAX_NAME} characters)` };
  if (!SIDES.includes(req.params.side)) return { error: 'side must be front or back' };
  return { key, side: req.params.side };
}

const photoUrls = (id) => ({ id, url: `/api/item-photos/${id}/full`, thumb_url: `/api/item-photos/${id}/thumb` });

// All photos of a household: { "deo": { front: {id, url, thumb_url} | null, back: … } }
router.get('/households/:id/item-photos', loadHousehold, (req, res) => {
  const result = {};
  const rows = db
    .prepare('SELECT id, item_key, side FROM item_photos WHERE household_id = ?')
    .all(req.householdId);
  for (const row of rows) {
    result[row.item_key] ??= { front: null, back: null };
    result[row.item_key][row.side] = photoUrls(row.id);
  }
  res.json(result);
});

// Add or replace one side. Body: see readPhotoPair() in uploads.js
router.put('/households/:id/item-photos/:side', loadHousehold, rawPhoto, (req, res) => {
  const target = readTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });
  const pair = readPhotoPair(req.body);
  if (!pair) return res.status(400).json({ error: 'Expected a JPEG photo' });

  const files = savePhotoPair(pair);
  let old;
  let id;
  try {
    ({ old, id } = transaction(() => {
      const old = db
        .prepare('SELECT file, thumb_file FROM item_photos WHERE household_id = ? AND item_key = ? AND side = ?')
        .get(req.householdId, target.key, target.side);
      db.prepare('DELETE FROM item_photos WHERE household_id = ? AND item_key = ? AND side = ?')
        .run(req.householdId, target.key, target.side);
      const r = db
        .prepare(`
          INSERT INTO item_photos (household_id, item_key, side, file, thumb_file, created_by)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(req.householdId, target.key, target.side, files.file, files.thumb_file, req.user.id);
      return { old, id: Number(r.lastInsertRowid) };
    }));
  } catch (err) {
    removeFiles(files.file, files.thumb_file);
    throw err;
  }
  if (old) removeFiles(old.file, old.thumb_file);
  res.status(201).json({ item_key: target.key, side: target.side, ...photoUrls(id) });
});

router.delete('/households/:id/item-photos/:side', loadHousehold, (req, res) => {
  const target = readTarget(req);
  if (target.error) return res.status(400).json({ error: target.error });
  const row = db
    .prepare('SELECT id, file, thumb_file FROM item_photos WHERE household_id = ? AND item_key = ? AND side = ?')
    .get(req.householdId, target.key, target.side);
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  db.prepare('DELETE FROM item_photos WHERE id = ?').run(row.id);
  removeFiles(row.file, row.thumb_file);
  res.status(204).end();
});

// The image itself, only for members of the photo's household
router.get('/item-photos/:photoId/:size', (req, res) => {
  const size = req.params.size;
  if (size !== 'full' && size !== 'thumb') return res.status(404).json({ error: 'Photo not found' });
  const row = db
    .prepare(`
      SELECT p.file, p.thumb_file FROM item_photos p
      JOIN household_members hm ON hm.household_id = p.household_id AND hm.user_id = ?
      WHERE p.id = ?
    `)
    .get(req.user.id, Number(req.params.photoId));
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  sendUpload(res, size === 'full' ? row.file : row.thumb_file);
});

// A renamed Basic takes its photos along, unless another Basic still uses the old
// name. A side the new name already has a photo for stays as it is.
export function moveItemPhotos(householdId, oldName, newName) {
  const from = normalizeItemName(oldName);
  const to = normalizeItemName(newName);
  if (from === to) return;
  const names = db.prepare('SELECT name FROM basics WHERE household_id = ?').all(householdId);
  if (names.some((b) => normalizeItemName(b.name) === from)) return;
  db.prepare('UPDATE OR IGNORE item_photos SET item_key = ? WHERE household_id = ? AND item_key = ?')
    .run(to, householdId, from);
}

// Files of a household's item photos (to remove them with the household)
export function householdPhotoFiles(householdId) {
  return photoFiles(db.prepare('SELECT file, thumb_file FROM item_photos WHERE household_id = ?').all(householdId));
}

export default router;
