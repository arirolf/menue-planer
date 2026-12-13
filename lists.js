import express from 'express';
import { db, transaction } from './db.js';
import { BASE_SERVINGS, amountFor, isValidServings } from './shared/scale.js';
import { isValidDate } from './calendars.js';
import { nameKey, tagMap } from './shop.js';
import { basicForUser } from './basics.js';
import { findMealToClaim, recentAdd, recordAdd } from './recipeAdds.js';

const router = express.Router();

// ---------- Helpers ----------

// Checks a list of user ids: only whole numbers, all must exist
export function validUserIds(ids) {
  if (!Array.isArray(ids) || !ids.every(Number.isInteger)) return null;
  const unique = [...new Set(ids)];
  const exists = db.prepare('SELECT id FROM users WHERE id = ?');
  return unique.every((id) => exists.get(id)) ? unique : null;
}

const LIST_SELECT = `
  SELECT l.id, l.name, l.owner_id, l.household_id, l.store_id,
         u.username AS owner_name,
         (SELECT COUNT(*) FROM list_items i WHERE i.list_id = l.id AND i.checked = 0) AS open_count
  FROM shopping_lists l
  LEFT JOIN users u ON u.id = l.owner_id
`;

// A user may see a list if they own it, it's shared with them,
// or it belongs to one of their households
const ACCESS = `(
  l.owner_id = ?
  OR EXISTS (SELECT 1 FROM list_members m WHERE m.list_id = l.id AND m.user_id = ?)
  OR EXISTS (SELECT 1 FROM household_members hm
             WHERE hm.household_id = l.household_id AND hm.user_id = ?)
)`;

// Middleware: loads the list and checks access
function loadList(req, res, next) {
  const uid = req.user.id;
  const list = db
    .prepare(`${LIST_SELECT} WHERE l.id = ? AND ${ACCESS}`)
    .get(Number(req.params.id), uid, uid, uid);

  // 404 instead of 403: don't even reveal that the list exists
  if (!list) return res.status(404).json({ error: 'List not found' });
  req.list = list;
  next();
}

function requireOwner(req, res, next) {
  if (req.list.owner_id !== req.user.id) {
    return res.status(403).json({ error: 'Only the owner can do that' });
  }
  next();
}

// ---------- Lists ----------

// All lists I can see: household lists first, then personal ones
router.get('/', (req, res) => {
  const uid = req.user.id;
  const lists = db
    .prepare(`${LIST_SELECT} WHERE ${ACCESS} ORDER BY l.household_id IS NULL, l.name COLLATE NOCASE`)
    .all(uid, uid, uid);
  res.json(lists);
});

// Create a personal list
router.post('/', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Name is required' });

  const r = db
    .prepare('INSERT INTO shopping_lists (name, owner_id) VALUES (?, ?)')
    .run(name, req.user.id);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

// One list including items and members
router.get('/:id', loadList, (req, res) => {
  const list = req.list;

  // category_id comes from the remembered category for that item name
  const tags = tagMap();
  list.items = db
    .prepare(`
      SELECT id, name, amount, checked, pinned, recipe_name, planned_date, servings, basic_id, quantity, note
      FROM list_items WHERE list_id = ? ORDER BY checked, id
    `)
    .all(list.id)
    .map((item) => ({
      ...item,
      checked: item.checked === 1,
      pinned: item.pinned === 1,
      category_id: tags.get(nameKey(item.name)) ?? null,
    }));

  list.members = list.household_id
    ? db
        .prepare(`
          SELECT u.id, u.username FROM household_members hm
          JOIN users u ON u.id = hm.user_id
          WHERE hm.household_id = ? ORDER BY u.username
        `)
        .all(list.household_id)
    : db
        .prepare(`
          SELECT u.id, u.username FROM list_members m
          JOIN users u ON u.id = m.user_id
          WHERE m.list_id = ? ORDER BY u.username
        `)
        .all(list.id);

  res.json(list);
});

// Rename (owner only)
router.patch('/:id', loadList, requireOwner, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) return res.status(400).json({ error: 'Name is required' });

  db.prepare('UPDATE shopping_lists SET name = ? WHERE id = ?').run(name, req.list.id);
  res.json({ ok: true });
});

// Which store's order to sort by; anyone with access may switch it. null = default order.
router.put('/:id/store', loadList, (req, res) => {
  const storeId = req.body?.store_id ?? null;
  if (storeId !== null && (!Number.isInteger(storeId) || !db.prepare('SELECT id FROM stores WHERE id = ?').get(storeId))) {
    return res.status(400).json({ error: 'store_id must be an existing store or null' });
  }
  db.prepare('UPDATE shopping_lists SET store_id = ? WHERE id = ?').run(storeId, req.list.id);
  res.json({ ok: true });
});

// Delete (owner only)
router.delete('/:id', loadList, requireOwner, (req, res) => {
  db.prepare('DELETE FROM shopping_lists WHERE id = ?').run(req.list.id);
  res.status(204).end();
});

// Set who the list is shared with (owner only)
router.put('/:id/members', loadList, requireOwner, (req, res) => {
  const ids = validUserIds(req.body?.user_ids);
  if (!ids) return res.status(400).json({ error: 'user_ids must be a list of existing users' });

  const sharedWith = ids.filter((id) => id !== req.user.id);
  transaction(() => {
    db.prepare('DELETE FROM list_members WHERE list_id = ?').run(req.list.id);
    const insert = db.prepare('INSERT INTO list_members (list_id, user_id) VALUES (?, ?)');
    for (const id of sharedWith) insert.run(req.list.id, id);
  });
  res.json({ ok: true });
});

// Give the list to someone else (owner only). The old owner stays as a member.
router.post('/:id/transfer', loadList, requireOwner, (req, res) => {
  const newOwner = Number(req.body?.user_id);
  if (!Number.isInteger(newOwner) || newOwner === req.user.id) {
    return res.status(400).json({ error: 'Pick another user' });
  }
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(newOwner)) {
    return res.status(404).json({ error: 'User not found' });
  }

  transaction(() => {
    db.prepare('UPDATE shopping_lists SET owner_id = ? WHERE id = ?').run(newOwner, req.list.id);
    db.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?').run(req.list.id, newOwner);
    db.prepare('INSERT OR IGNORE INTO list_members (list_id, user_id) VALUES (?, ?)')
      .run(req.list.id, req.user.id);
  });
  res.json({ ok: true });
});

// Remove yourself from a list someone shared with you
router.post('/:id/leave', loadList, (req, res) => {
  if (req.list.owner_id === req.user.id) {
    return res.status(400).json({ error: "Owners can't leave. Transfer or delete the list instead." });
  }
  if (req.list.household_id) {
    return res.status(400).json({ error: 'Household lists are managed by the admin' });
  }
  db.prepare('DELETE FROM list_members WHERE list_id = ? AND user_id = ?')
    .run(req.list.id, req.user.id);
  res.status(204).end();
});

// ---------- Items ----------

router.post('/:id/items', loadList, (req, res) => {
  const { name, amount } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim()) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const cleanAmount = typeof amount === 'string' && amount.trim() ? amount.trim() : null;
  const r = db
    .prepare('INSERT INTO list_items (list_id, name, amount, added_by) VALUES (?, ?, ?, ?)')
    .run(req.list.id, name.trim(), cleanAmount, req.user.id);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});

// Add a household Basic (body { quantity }, 1-99, default 1). If it's already open
// (unchecked) on this list, its quantity goes up instead of adding a second line.
router.post('/:id/items/from-basic/:basicId', loadList, (req, res) => {
  const quantity = req.body?.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
    return res.status(400).json({ error: 'quantity must be a whole number from 1 to 99' });
  }
  const basic = basicForUser(Number(req.params.basicId), req.user.id);
  if (!basic) return res.status(404).json({ error: 'Basic not found' });

  const result = transaction(() => {
    const open = db
      .prepare('SELECT id FROM list_items WHERE list_id = ? AND basic_id = ? AND checked = 0 ORDER BY id LIMIT 1')
      .get(req.list.id, basic.id);
    let itemId;
    if (open) {
      itemId = open.id;
      db.prepare('UPDATE list_items SET quantity = MIN(quantity + ?, 99) WHERE id = ?').run(quantity, itemId);
    } else {
      const r = db
        .prepare('INSERT INTO list_items (list_id, name, amount, added_by, basic_id, quantity) VALUES (?, ?, ?, ?, ?, ?)')
        .run(req.list.id, basic.name, basic.default_amount, req.user.id, basic.id, quantity);
      itemId = Number(r.lastInsertRowid);
    }
    db.prepare('UPDATE basics SET times_added = times_added + 1 WHERE id = ?').run(basic.id);
    return { item_id: itemId, quantity: db.prepare('SELECT quantity FROM list_items WHERE id = ?').get(itemId).quantity };
  });
  res.status(201).json(result);
});

// Any subset of { checked, pinned } (booleans), { quantity } (1-99) and { note }
// (text up to 300 characters, empty = no note). Only the fields sent get changed.
const MAX_ITEM_NOTE = 300;

router.patch('/:id/items/:itemId', loadList, (req, res) => {
  const body = req.body ?? {};
  const changes = {};

  for (const key of ['checked', 'pinned']) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'boolean') return res.status(400).json({ error: `${key} must be true or false` });
    changes[key] = Number(body[key]);
  }
  if (body.quantity !== undefined) {
    if (!Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 99) {
      return res.status(400).json({ error: 'quantity must be a whole number from 1 to 99' });
    }
    changes.quantity = body.quantity;
  }
  if (body.note !== undefined) {
    if (body.note !== null && typeof body.note !== 'string') return res.status(400).json({ error: 'note must be text' });
    const note = body.note?.trim() ?? '';
    if (note.length > MAX_ITEM_NOTE) {
      return res.status(400).json({ error: `note can be at most ${MAX_ITEM_NOTE} characters` });
    }
    changes.note = note || null;
  }
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Send checked, pinned, quantity or note' });
  }

  // Column names come from the fixed keys above, never from the request
  const sets = Object.keys(changes).map((key) => `${key} = ?`).join(', ');
  const r = db
    .prepare(`UPDATE list_items SET ${sets} WHERE id = ? AND list_id = ?`)
    .run(...Object.values(changes), Number(req.params.itemId), req.list.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Item not found' });
  res.json({ ok: true });
});

router.delete('/:id/items/:itemId', loadList, (req, res) => {
  const r = db
    .prepare('DELETE FROM list_items WHERE id = ? AND list_id = ?')
    .run(Number(req.params.itemId), req.list.id);
  if (r.changes === 0) return res.status(404).json({ error: 'Item not found' });
  res.status(204).end();
});

// Remove all checked items ("done shopping")
router.delete('/:id/checked', loadList, (req, res) => {
  db.prepare('DELETE FROM list_items WHERE list_id = ? AND checked = 1').run(req.list.id);
  res.status(204).end();
});

// Copy a recipe's ingredients onto this list, tagged with the recipe.
// Optional body { servings: 6, planned_date: "2026-11-14", amounts: [null, "1½"] }:
// servings scales the amounts (recipes are written for 4), both get shown on the items;
// amounts replaces single ones the user changed by hand.
// If the recipe was already added to this list in the last 14 days, nothing is added
// ({ added: 0, already: true }) unless the body has force: true. Each add covers one
// planned meal of the recipe (on planned_date if given, else the next one), so the
// calendar's "update the list" doesn't add that meal again.
router.post('/:id/from-recipe/:recipeId', loadList, (req, res) => {
  const servings = req.body?.servings ?? BASE_SERVINGS;
  if (!isValidServings(servings)) {
    return res.status(400).json({ error: 'servings must be a whole number from 1 to 99' });
  }
  const plannedDate = req.body?.planned_date ?? null;
  if (plannedDate !== null && !isValidDate(plannedDate)) {
    return res.status(400).json({ error: 'planned_date must be YYYY-MM-DD or null' });
  }

  // Optional amounts changed by hand before adding, one per ingredient in recipe order;
  // null keeps the calculated amount, an empty string adds the item without an amount
  const amounts = req.body?.amounts ?? null;
  if (
    amounts !== null &&
    (!Array.isArray(amounts) || !amounts.every((a) => a === null || (typeof a === 'string' && a.length <= 100)))
  ) {
    return res.status(400).json({ error: 'amounts must be a list of texts (max 100 characters) or null' });
  }

  // Optional indexes (recipe order) of ingredients already at home, which are left out
  const skip = req.body?.skip ?? [];
  if (!Array.isArray(skip) || !skip.every((i) => Number.isInteger(i) && i >= 0)) {
    return res.status(400).json({ error: 'skip must be a list of ingredient indexes' });
  }

  const recipe = db
    .prepare('SELECT id, name FROM recipes WHERE id = ?')
    .get(Number(req.params.recipeId));
  if (!recipe) return res.status(404).json({ error: 'Recipe not found' });

  const ingredients = db
    .prepare('SELECT name, amount, amount_6, amount_8 FROM ingredients WHERE recipe_id = ? ORDER BY id')
    .all(recipe.id);
  if ((amounts && amounts.length !== ingredients.length) || skip.some((i) => i >= ingredients.length)) {
    return res.status(409).json({ error: 'The recipe was changed, please reload it' });
  }
  const force = req.body?.force ?? false;
  if (typeof force !== 'boolean') return res.status(400).json({ error: 'force must be true or false' });

  const recent = recentAdd(req.list.id, recipe.id);
  if (recent && !force) {
    return res.json({ added: 0, already: true, meal_date: recent.meal_date ?? null });
  }
  const decimal = req.user.language === 'en' ? '.' : ',';

  const insert = db.prepare(`
    INSERT INTO list_items
      (list_id, name, amount, added_by, recipe_id, recipe_name, planned_date, servings)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let added = 0;
  transaction(() => {
    const meal = findMealToClaim({ listId: req.list.id, recipeId: recipe.id, userId: req.user.id, date: plannedDate });
    recordAdd({ listId: req.list.id, recipeId: recipe.id, mealId: meal?.id ?? null, userId: req.user.id, servings });
    ingredients.forEach((ing, i) => {
      if (skip.includes(i)) return;
      added++;
      const own = amounts?.[i];
      insert.run(
        req.list.id,
        ing.name,
        own != null ? own.trim() || null : amountFor(ing, servings, { decimal }),
        req.user.id,
        recipe.id,
        recipe.name,
        plannedDate,
        servings
      );
    });
  });
  res.status(201).json({ added });
});

export default router;