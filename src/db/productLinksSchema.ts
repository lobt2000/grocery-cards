/** Shared by productLinks.ts (lazy create) and backup restore. */
export const PRODUCT_LINKS_DDL = `
  CREATE TABLE IF NOT EXISTS product_links (
    item_norm TEXT NOT NULL,
    store TEXT NOT NULL,
    external_key TEXT NOT NULL,
    verdict TEXT NOT NULL CHECK (verdict IN ('confirmed', 'rejected')),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (item_norm, store, external_key)
  );
`;
