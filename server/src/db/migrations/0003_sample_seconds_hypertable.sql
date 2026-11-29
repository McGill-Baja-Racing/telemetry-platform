SELECT create_hypertable('sample_seconds', by_range('time', INTERVAL '1 day'), create_default_indexes => false);
--> statement-breakpoint
ALTER TABLE sample_seconds SET (
    timescaledb.enable_columnstore,
    timescaledb.segmentby = 'recording_id, can_id',
    timescaledb.orderby = 'time'
);
--> statement-breakpoint
CALL add_columnstore_policy('sample_seconds', after => INTERVAL '7 days');
--> statement-breakpoint
INSERT INTO sample_seconds (time, recording_id, can_id, min, max, min_first)
SELECT time_bucket('1 second', time), recording_id, can_id, min(value), max(value),
    first(time, value) <= last(time, value)
FROM samples
GROUP BY 1, 2, 3;
