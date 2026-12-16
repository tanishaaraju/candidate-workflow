-- Candidate workflow schema (SQLite / PostgreSQL compatible). Practice data only.

CREATE TABLE application (
  application_id  TEXT PRIMARY KEY CHECK (application_id LIKE 'APPLICATION-____'),
  role            TEXT NOT NULL CHECK (role IN ('owner', 'agent', 'requester')),
  status          TEXT NOT NULL CHECK (status IN ('pending', 'open', 'closed')) DEFAULT 'pending',
  -- Kept as TEXT: the practice file holds placeholders ("Submitted Date 1"), not real ISO dates.
  submitted_date  TEXT NOT NULL CHECK (length(submitted_date) > 0),
  reviewer_role   TEXT NOT NULL CHECK (reviewer_role IN ('recruiter', 'viewer'))
);

-- Allowed transitions and who may perform them (mirrors workflow/workflow.json).
CREATE TABLE workflow_transition (
  action        TEXT NOT NULL,
  from_status   TEXT NOT NULL,
  to_status     TEXT NOT NULL,
  side          TEXT NOT NULL CHECK (side IN ('candidate_side', 'recruiter_side')),
  allowed_role  TEXT NOT NULL,
  PRIMARY KEY (from_status, to_status, side, allowed_role)
);

INSERT INTO workflow_transition VALUES
  ('start_review', 'pending', 'open',   'recruiter_side', 'recruiter'),
  ('reject',       'pending', 'closed', 'recruiter_side', 'recruiter'),
  ('close_review', 'open',    'closed', 'recruiter_side', 'recruiter'),
  ('withdraw',     'pending', 'closed', 'candidate_side', 'owner'),
  ('withdraw',     'pending', 'closed', 'candidate_side', 'agent'),
  ('withdraw',     'open',    'closed', 'candidate_side', 'owner');

-- Audit trail of every attempted transition (allowed or denied).
CREATE TABLE transition_log (
  id              INTEGER PRIMARY KEY,
  application_id  TEXT NOT NULL REFERENCES application(application_id),
  actor_side      TEXT NOT NULL,
  actor_role      TEXT NOT NULL,
  from_status     TEXT NOT NULL,
  to_status       TEXT NOT NULL,
  allowed         INTEGER NOT NULL CHECK (allowed IN (0, 1)),
  reason_code     TEXT NOT NULL,
  attempted_at    TEXT NOT NULL
);
