-- Every CAN ID a log holds gets a name, or its charts never show. The master lists its signals only
-- when the collector downloads from it, so uploads and logs from older firmware left some unnamed.

-- The firmware's signals, as ESP32DataLogger `master-node/tools/decode_log.py` names them.
INSERT INTO signals (can_id, name, node, units) VALUES
	(177, 'front_brake_pressure', 'brake_node_1', 'psi'),
	(178, 'rear_brake_pressure', 'brake_node_1', 'psi'),
	(179, 'mpu_accel_x', 'mpu_node_3', 'mg'),
	(180, 'mpu_accel_y', 'mpu_node_3', 'mg'),
	(181, 'mpu_accel_z', 'mpu_node_3', 'mg'),
	(182, 'mpu_gyro_x', 'mpu_node_3', 'mdps'),
	(183, 'mpu_gyro_y', 'mpu_node_3', 'mdps'),
	(184, 'mpu_gyro_z', 'mpu_node_3', 'mdps'),
	(185, 'bearing_rpm', 'encoder_node_4', 'rpm'),
	(186, 'generic_adc_voltage', 'adc_node_6', 'mV'),
	(187, 'engine_rpm', 'engine_node_5', 'rpm'),
	(188, 'engine_spark', 'engine_node_5', 'event'),
	(189, 'front_lin_pot_1', 'front_shock_node_7', 'mm'),
	(190, 'front_lin_pot_2', 'front_shock_node_7', 'mm'),
	(191, 'rear_lin_pot_1', 'rear_shock_node_8', 'mm'),
	(201, 'rear_lin_pot_2', 'rear_shock_node_8', 'mm'),
	(1792, 'gps_speed', 'master_gps', 'km/h'),
	(1793, 'gps_latitude', 'master_gps', 'deg_e7'),
	(1794, 'gps_longitude', 'master_gps', 'deg_e7'),
	(1795, 'engine_rpm_aim', 'aim_evo4s', 'rpm')
ON CONFLICT (can_id) DO NOTHING;
--> statement-breakpoint

-- Health frames of the master (node 0) and nodes 1 to 8, kept as their packed payload until they
-- are decoded (#11).
INSERT INTO signals (can_id, name, node, units)
SELECT frame.base + node.id - 1, node.name || frame.kind, 'node_health', 'raw'
FROM (VALUES (208, '_status'), (224, '_events'), (240, '_diagnostics')) AS frame (base, kind),
	unnest(ARRAY[
		'master', 'brake_node_1', 'node_2', 'mpu_node_3', 'encoder_node_4', 'engine_node_5',
		'adc_node_6', 'front_shock_node_7', 'rear_shock_node_8'
	]) WITH ORDINALITY AS node (name, id)
ON CONFLICT (can_id) DO NOTHING;
--> statement-breakpoint

-- Any other CAN ID, such as bus noise in old logs, by its number, as the import names them.
INSERT INTO signals (can_id, name, node, units)
SELECT DISTINCT can_id, 'unknown_0x' || upper(lpad(to_hex(can_id::integer), 3, '0')),
	'unknown', 'raw'
FROM sample_seconds
ON CONFLICT (can_id) DO NOTHING;
