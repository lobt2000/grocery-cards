# Часто купую: зірка / bookmark / remove — design

**Date:** 2026-12-17  
**Status:** Approved  
**Icons:** star (add), bookmark (top), remove-circle (remove from often)

## Model

| Field | Meaning |
|---|---|
| `starred_at` | Explicitly in Часто купую (added from Мої товари) |
| `bookmarked_at` | Float to top of Часто купую |
| `hidden_from_often_at` | Dismissed from auto Часто list |

Migrate old `pinned_at` → `starred_at` (+ clear pin column usage).

## Часто купую

`autoTop40(score, !hidden) ∪ starred` → sort: bookmarked first, then score.

- **Bookmark** — toggle `bookmarked_at`
- **Remove-circle** — clear star + bookmark, set `hidden_from_often_at`

## Мої товари

Full list. **Star only** — toggle `starred_at` (clears hidden). No bookmark/remove here.

## Чеки

No star/bookmark (star only in Мої).
