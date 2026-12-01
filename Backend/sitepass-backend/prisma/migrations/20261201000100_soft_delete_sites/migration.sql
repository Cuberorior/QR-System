-- Preserve construction-site history while removing a site from active use.
ALTER TABLE `ConstructionSite`
  ADD COLUMN `deletedAt` DATETIME(3) NULL;

CREATE INDEX `ConstructionSite_deletedAt_idx` ON `ConstructionSite`(`deletedAt`);

-- A deleted site unassigns its employees, so the primary site must be optional.
ALTER TABLE `Employee`
  MODIFY COLUMN `siteId` VARCHAR(191) NULL;
