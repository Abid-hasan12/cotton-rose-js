-- Add optional per-profile contact links for leadership profiles.
-- Safe to run more than once.

SET @schema_name = DATABASE();

SET @sql = (
  SELECT IF(
    EXISTS (
      SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'leadership_profiles' AND COLUMN_NAME = 'email'
    ),
    'SELECT 1',
    'ALTER TABLE leadership_profiles ADD COLUMN email VARCHAR(320) NULL'
  )
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql = (
  SELECT IF(
    EXISTS (
      SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = @schema_name AND TABLE_NAME = 'leadership_profiles' AND COLUMN_NAME = 'whatsapp'
    ),
    'SELECT 1',
    'ALTER TABLE leadership_profiles ADD COLUMN whatsapp VARCHAR(500) NULL'
  )
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
