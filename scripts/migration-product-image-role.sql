-- Widen product_images.image_role to fit the application's canonical values:
-- "main" and "gallery". Preserve the existing column nullability and default.
-- Safe to run more than once.

SET @schema_name = DATABASE();
SET @image_role_nullable = (
  SELECT IS_NULLABLE
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'product_images'
    AND COLUMN_NAME = 'image_role'
  LIMIT 1
);
SET @image_role_default = (
  SELECT COLUMN_DEFAULT
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'product_images'
    AND COLUMN_NAME = 'image_role'
  LIMIT 1
);
SET @image_role_data_type = (
  SELECT DATA_TYPE
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'product_images'
    AND COLUMN_NAME = 'image_role'
  LIMIT 1
);
SET @image_role_length = (
  SELECT CHARACTER_MAXIMUM_LENGTH
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @schema_name
    AND TABLE_NAME = 'product_images'
    AND COLUMN_NAME = 'image_role'
  LIMIT 1
);

SET @sql = IF(
  @image_role_nullable IS NULL
    OR (@image_role_data_type = 'varchar' AND @image_role_length >= 16),
  'SELECT 1',
  CONCAT(
    'ALTER TABLE product_images MODIFY COLUMN image_role VARCHAR(16) ',
    IF(@image_role_nullable = 'YES', 'NULL', 'NOT NULL'),
    IF(@image_role_default IS NULL, '', CONCAT(' DEFAULT ', QUOTE(@image_role_default)))
  )
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
