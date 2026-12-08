-- testbed-spec section 3: links and hits. Expand-only: later migrations add, never drop or rename.
CREATE TABLE links (
  id          bigserial PRIMARY KEY,
  slug        text        NOT NULL UNIQUE,
  url         text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  hits        bigint      NOT NULL DEFAULT 0,      -- = number of rows in hits for this link
  last_hit_at timestamptz NULL
);
CREATE TABLE hits (
  id          bigserial PRIMARY KEY,
  link_id     bigint      NOT NULL REFERENCES links(id),
  at          timestamptz NOT NULL DEFAULT now(),
  user_agent  text        NULL,                     -- truncated to 256 characters
  referrer    text        NULL                      -- truncated to 256 characters
);
CREATE INDEX hits_link_at ON hits (link_id, at);
-- Not part of the contract (indexes are each stack's choice): list order and the top-5 of /api/stats.
CREATE INDEX links_created_at_slug ON links (created_at DESC, slug);
CREATE INDEX links_hits_slug ON links (hits DESC, slug);
-- /api/stats hits_24h.
CREATE INDEX hits_at ON hits (at);
