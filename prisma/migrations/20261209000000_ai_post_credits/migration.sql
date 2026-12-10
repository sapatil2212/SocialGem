-- AI posts per plan: which files an AI made, and what kind of AI post each ledger entry is.
ALTER TABLE `MediaAsset` ADD COLUMN `aiKind` VARCHAR(20) NULL;
ALTER TABLE `LedgerEntry` ADD COLUMN `kind` VARCHAR(20) NULL;

-- Files the AI made before this change are marked from their tags.
UPDATE `MediaAsset` SET `aiKind` = 'image' WHERE `tags` = 'ai' OR `tags` LIKE 'ai,%';
