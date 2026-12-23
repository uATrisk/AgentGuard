CREATE TABLE IF NOT EXISTS events (
 seq bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(),
 actor text NOT NULL, tool text NOT NULL, case_id text NOT NULL,
 outcome text NOT NULL, reason text NOT NULL, tags text[] NOT NULL,
 request_id uuid NOT NULL, elapsed_us integer NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
 id uuid PRIMARY KEY, actor text NOT NULL, case_id text NOT NULL, version text NOT NULL,
 status text NOT NULL DEFAULT 'pending', expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON reviews(case_id) WHERE status='pending';
CREATE TABLE IF NOT EXISTS escalations (
 case_id text PRIMARY KEY, request_id uuid NOT NULL UNIQUE REFERENCES reviews(id),
 reviewer text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
