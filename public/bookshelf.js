export const shelfSlots = 20;
export const bookSpan = faceOut => faceOut ? 3 : 2;
export function lastBookRow(books) {
  const last = books.at(-1)?.row ?? 0;
  return Math.max(1, last + Number(last < books.length));
}

export function fitsOnShelf(books, id, row, slot, faceOut) {
  const end = slot + bookSpan(faceOut);
  return slot >= 0 && end <= shelfSlots && !books.some(book =>
    book.asset.id !== id && book.row === row &&
    book.slot < end && book.slot + bookSpan(book.faceOut) > slot
  );
}

export function arrangeBooks(assets, saved) {
  const books = assets.filter(asset => asset.type === 'book');
  const placements = new Map((saved || []).map(item => [item.id, item]));
  const byRow = new Map();
  const layout = [];
  const unplaced = [];
  const add = (asset, row, slot, faceOut) => {
    const book = { asset, row, slot, faceOut };
    if (!byRow.has(row)) byRow.set(row, []);
    byRow.get(row).push(book);
    layout.push(book);
  };
  for (const asset of books) {
    const position = placements.get(asset.id);
    if (position && fitsOnShelf(byRow.get(position.row) || [], asset.id, position.row, position.slot, position.faceOut)) {
      add(asset, position.row, position.slot, position.faceOut);
    } else {
      unplaced.push(asset);
    }
  }
  // Give each group a recognisable cover. Saved positions always take priority.
  const featured = new Set();
  if (!saved) {
    for (let index = 0; index < books.length; index += 7) {
      const group = books.slice(index, index + 7).filter(book => book.cover);
      const pick = group.find(book => book.status === '在读') || group.find(book => book.rating >= 4) || group[0];
      if (pick) featured.add(pick.id);
    }
  }
  let row = 0;
  let slot = 0;
  for (const asset of unplaced) {
    const faceOut = featured.has(asset.id);
    while (!fitsOnShelf(byRow.get(row) || [], asset.id, row, slot, faceOut)) {
      if (++slot === shelfSlots) {
        row++;
        slot = 0;
      }
    }
    add(asset, row, slot, faceOut);
    slot += bookSpan(faceOut);
    if (slot === shelfSlots) {
      row++;
      slot = 0;
    }
  }
  return layout.sort((a, b) => a.row - b.row || a.slot - b.slot);
}

// Insert at a seam. Shift only the run of neighbours that the inserted book touches.
export function insertBefore(books, id, targetId) {
  const moving = books.find(book => book.asset.id === id);
  if (!moving || id === targetId) return null;
  const ordered = books.filter(book => book !== moving);
  const index = ordered.findIndex(book => book.asset.id === targetId);
  if (index < 0) return null;
  let { row, slot } = ordered[index];
  ordered.splice(index, 0, moving);
  for (let i = index; i < ordered.length; i++) {
    const book = ordered[i];
    if (i > index && (book.row > row || (book.row === row && book.slot >= slot))) break;
    const span = bookSpan(book.faceOut);
    if (slot + span > shelfSlots) { row++; slot = 0; }
    ordered[i] = { ...book, row, slot };
    slot += span;
  }
  return ordered;
}
