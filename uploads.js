import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { db } from './db.js';

// Photos (item photos, recipe photos) live as files in UPLOAD_DIR under random names.
// They're never served with express.static: every route checks access first.
export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Only names we generated ourselves ever touch the file system
const FILE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

const MAX_UPLOAD = 6 * 1024 * 1024;

// Upload body: [4 bytes thumbnail length, big endian][thumbnail JPEG][full JPEG].
// The phone resizes both before sending, so the server needs no image library.
export const rawPhoto = express.raw({ type: 'application/octet-stream', limit: MAX_UPLOAD });

const isJpeg = (buf) => buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

// Splits an upload body into { thumb, full }, or null if it isn't two JPEGs
export function readPhotoPair(body) {
  if (!Buffer.isBuffer(body) || body.length < 8) return null;
  const thumbLength = body.readUInt32BE(0);
  if (thumbLength < 4 || 4 + thumbLength >= body.length) return null;
  const thumb = body.subarray(4, 4 + thumbLength);
  const full = body.subarray(4 + thumbLength);
  if (!isJpeg(thumb) || !isJpeg(full)) return null;
  return { thumb, full };
}

// Writes both images, returns { file, thumb_file }
export function savePhotoPair({ thumb, full }) {
  const file = `${crypto.randomUUID()}.jpg`;
  const thumbFile = `${crypto.randomUUID()}.jpg`;
  fs.writeFileSync(path.join(UPLOAD_DIR, file), full);
  try {
    fs.writeFileSync(path.join(UPLOAD_DIR, thumbFile), thumb);
  } catch (err) {
    removeFiles(file);
    throw err;
  }
  return { file, thumb_file: thumbFile };
}

// Deletes files (ignores names that aren't ours or are already gone)
export function removeFiles(...names) {
  for (const name of names.flat()) {
    if (typeof name !== 'string' || !FILE_NAME.test(name)) continue;
    try {
      fs.unlinkSync(path.join(UPLOAD_DIR, name));
    } catch {
      // already gone
    }
  }
}

// Both files of photo rows ({ file, thumb_file })
export function photoFiles(rows) {
  return rows.flatMap((r) => [r.file, r.thumb_file]);
}

// File names never change (a new photo gets a new name), so the browser may cache forever
export function sendUpload(res, name) {
  if (!FILE_NAME.test(name ?? '')) return res.status(404).json({ error: 'Photo not found' });
  res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.type('image/jpeg');
  res.sendFile(path.join(UPLOAD_DIR, name), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'Photo not found' });
  });
}

// Tables that reference upload files (file + thumb_file columns)
const PHOTO_TABLES = ['item_photos', 'recipe_photos'];

// Removes files no row points to (left over from a crash or a deleted household)
export function sweepOrphans() {
  const used = new Set();
  for (const table of PHOTO_TABLES) {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    if (!exists) continue;
    for (const row of db.prepare(`SELECT file, thumb_file FROM ${table}`).all()) {
      used.add(row.file);
      used.add(row.thumb_file);
    }
  }
  let removed = 0;
  for (const name of fs.readdirSync(UPLOAD_DIR)) {
    if (FILE_NAME.test(name) && !used.has(name)) {
      removeFiles(name);
      removed++;
    }
  }
  if (removed) console.log(`Removed ${removed} unused photo file(s)`);
}
