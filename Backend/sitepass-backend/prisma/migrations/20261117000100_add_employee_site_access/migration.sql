-- Allow one employee identity to be authorized at multiple construction sites.
CREATE TABLE `EmployeeSiteAccess` (
    `id` VARCHAR(191) NOT NULL,
    `employeeId` VARCHAR(191) NOT NULL,
    `siteId` VARCHAR(191) NOT NULL,
    `startsAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `endsAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `EmployeeSiteAccess_employeeId_siteId_key`(`employeeId`, `siteId`),
    INDEX `EmployeeSiteAccess_siteId_revokedAt_idx`(`siteId`, `revokedAt`),
    INDEX `EmployeeSiteAccess_employeeId_revokedAt_idx`(`employeeId`, `revokedAt`),
    PRIMARY KEY (`id`),
    CONSTRAINT `EmployeeSiteAccess_employeeId_fkey` FOREIGN KEY (`employeeId`) REFERENCES `Employee`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT `EmployeeSiteAccess_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `ConstructionSite`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `EmployeeSiteAccess` (`id`, `employeeId`, `siteId`, `startsAt`, `createdAt`, `updatedAt`)
SELECT UUID(), `id`, `siteId`, `createdAt`, `createdAt`, CURRENT_TIMESTAMP(3)
FROM `Employee`;
