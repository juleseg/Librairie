-- 0.19.0 : fiche « web » (D-librairie-5).
-- Les sites validés par l'admin dans le dashboard (Livres Hebdo, Libraires Ensemble…) n'ont pas d'API
-- publique : on ne peut pas les brancher au scan. La fiche trouvée sur la page de preuve, vérifiée par
-- l'admin, est enregistrée avec la source 'web' par admin_book_found (appelée par le dashboard).
alter table public.books drop constraint if exists books_source_check;
alter table public.books
  add constraint books_source_check check (source in ('bnf', 'openlibrary', 'googlebooks', 'web', 'manual'));
