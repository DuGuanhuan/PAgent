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
  const featured = saved == null && books.find(asset => asset.cover);
  let row = 0;
  let slot = 0;
  for (const asset of unplaced) {
    const faceOut = asset === featured;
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
