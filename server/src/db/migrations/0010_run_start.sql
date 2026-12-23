-- A run starts with its first sample other than health events and diagnostics (CAN IDs 224 to 248):
-- the car writes the events it kept from before a recording into its log. Notes count from the start
-- of their run, so they move with it, and one from before the new start goes to it.
WITH recorded AS (
	SELECT recording_id, min(time) AS first, max(time) AS last
	FROM samples
	WHERE can_id NOT BETWEEN 224 AND 248
	GROUP BY recording_id
), moved AS (
	UPDATE recordings SET started_at = first, ended_at = last
	FROM recorded
	WHERE id = recording_id AND (started_at, ended_at) <> (first, last)
	RETURNING id, extract(epoch FROM first - old.started_at) AS seconds
)
UPDATE notes SET at = greatest(0, at - seconds)
FROM moved
WHERE recording_id = moved.id AND at IS NOT NULL;
