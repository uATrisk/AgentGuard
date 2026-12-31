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

-- Serialize migration with inserts. Only the initial upgrade trusts old events.
LOCK TABLE events IN ACCESS EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS audit_head (
 singleton boolean PRIMARY KEY CHECK (singleton),
 position bigint NOT NULL, digest text NOT NULL
);
ALTER TABLE events ADD COLUMN IF NOT EXISTS chain_pos bigint;
ALTER TABLE events ADD COLUMN IF NOT EXISTS previous_hash text;
ALTER TABLE events ADD COLUMN IF NOT EXISTS event_hash text;

CREATE OR REPLACE FUNCTION audit_digest(e events) RETURNS text
LANGUAGE sql STABLE AS $$
 SELECT encode(sha256(convert_to(jsonb_build_array(
   'AgentGuard-v1', e.chain_pos, e.previous_hash, e.seq, extract(epoch FROM e.at),
   e.actor, e.tool, e.case_id, e.outcome, e.reason, e.tags, e.request_id, e.elapsed_us
 )::text, 'UTF8')), 'hex')
$$;

DO $$
DECLARE
 item events;
 n bigint := 0;
 tip text := repeat('0',64);
BEGIN
 IF NOT EXISTS (SELECT 1 FROM audit_head) THEN
   IF EXISTS (SELECT 1 FROM events WHERE event_hash IS NOT NULL) THEN
     RAISE EXCEPTION 'Missing audit checkpoint';
   END IF;
   FOR item IN SELECT * FROM events ORDER BY seq LOOP
     n := n + 1;
     item.chain_pos := n;
     item.previous_hash := tip;
     tip := audit_digest(item);
     UPDATE events SET chain_pos=n, previous_hash=item.previous_hash, event_hash=tip
       WHERE seq=item.seq;
   END LOOP;
   INSERT INTO audit_head VALUES (true,n,tip);
 END IF;
END $$;
ALTER TABLE events ALTER COLUMN chain_pos SET NOT NULL,
 ALTER COLUMN previous_hash SET NOT NULL, ALTER COLUMN event_hash SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS audit_order ON events(chain_pos);

CREATE OR REPLACE FUNCTION chain_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- A sequence value can be reserved before a different writer commits.
 -- Assign a separate contiguous position under a transactional row lock.
 SELECT position+1,digest INTO STRICT NEW.chain_pos,NEW.previous_hash
   FROM audit_head WHERE singleton FOR UPDATE;
 NEW.event_hash := audit_digest(NEW);
 UPDATE audit_head SET position=NEW.chain_pos,digest=NEW.event_hash WHERE singleton;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER audit_append BEFORE INSERT ON events
 FOR EACH ROW EXECUTE FUNCTION chain_event();

CREATE TABLE IF NOT EXISTS quotas (
 actor text PRIMARY KEY,
 started timestamptz NOT NULL,
 used integer NOT NULL CHECK (used > 0)
);
