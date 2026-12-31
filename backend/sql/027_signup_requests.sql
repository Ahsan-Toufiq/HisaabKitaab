CREATE TABLE hisaab_kitaab.signup_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 full_name text NOT NULL, email text NOT NULL UNIQUE CHECK (email=lower(email)),
 phone text, company text, units text, requirements text,
 created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'New' CHECK (status IN ('New','Contacted','In discussion','Approved','Onboarded','Rejected')),
 version integer NOT NULL DEFAULT 1,
 organization_id uuid UNIQUE REFERENCES hisaab_kitaab.organizations(id),
 CHECK ((status='Onboarded')=(organization_id IS NOT NULL))
);
CREATE INDEX signup_request_queue ON hisaab_kitaab.signup_requests(status,created_at DESC,id);
CREATE TABLE hisaab_kitaab.signup_request_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL REFERENCES hisaab_kitaab.signup_requests(id),
 actor_id uuid NOT NULL REFERENCES hisaab_kitaab.users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL,
 note text NOT NULL DEFAULT ''
);
CREATE INDEX signup_request_history ON hisaab_kitaab.signup_request_events(request_id,created_at DESC);
