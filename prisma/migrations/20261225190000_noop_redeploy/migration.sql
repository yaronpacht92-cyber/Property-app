-- No-op redeploy trigger after failed production deploy of jurisdiction removal.
-- Safe if the jurisdiction column is already gone.
SELECT 1;
