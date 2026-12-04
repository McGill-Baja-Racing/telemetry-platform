-- The logger's own "Powertrain CSV", with its headings, so the team finds it on the platform.
INSERT INTO export_formats (name, team, columns, rows) VALUES (
	'Powertrain',
	'Powertrain',
	'[
		{"signal": "time", "heading": "Time (s)"},
		{"signal": "utc", "heading": "Absolute time"},
		{"signal": "front_brake_pressure", "heading": "Brake pressure"},
		{"signal": "bearing_rpm", "heading": "Bearing RPM"},
		{"signal": "engine_rpm", "heading": "Engine RPM"},
		{"signal": "gps_latitude", "heading": "GPS latitude"},
		{"signal": "gps_longitude", "heading": "GPS longitude"},
		{"signal": "gps_speed", "heading": "GPS Speed"}
	]',
	'{"signal": "engine_rpm"}'
);
