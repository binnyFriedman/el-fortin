-- One counter per UTC day and approved measurement bucket. No event log.
CREATE TABLE IF NOT EXISTS he_measure_counts (
  day     TEXT NOT NULL CHECK (day IS date(day, '+0 days')),
  event   TEXT NOT NULL,
  detail  TEXT NOT NULL,
  variant TEXT NOT NULL CHECK (variant IN (
    'return8', 'uriel', 'market44', 'hebrewcall', 'beforescroll', 'ownership', 'other'
  )),
  count   INTEGER NOT NULL CHECK (typeof(count) = 'integer' AND count > 0),
  PRIMARY KEY (day, event, detail, variant),
  CHECK (
    (event = 'page_view' AND detail = '') OR
    (event = 'handoff_opened' AND detail IN ('whatsapp', 'calendar', 'email')) OR
    (event = 'section_seen' AND detail IN ('top', 'figures', 'project', 'apartments', 'menu', 'floor', 'guestbook')) OR
    (event = 'scroll_depth' AND detail IN ('25', '50', '75', '100'))
  )
) WITHOUT ROWID;
