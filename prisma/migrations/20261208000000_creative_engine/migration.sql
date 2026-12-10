-- AI creative engine (docs/CREATIVE_ENGINE_PLAN.md): brand kit files, designs, revisions and the images they use.
-- New tables only. Every link is scoped by workspace in the database itself. Nothing existing changes.

-- CreateTable
CREATE TABLE `BrandAsset` (
    `id` VARCHAR(191) NOT NULL,
    `workspaceId` VARCHAR(191) NOT NULL,
    `mediaId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(20) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `notes` VARCHAR(500) NOT NULL DEFAULT '',
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `BrandAsset_workspaceId_kind_sortOrder_idx`(`workspaceId`, `kind`, `sortOrder`),
    UNIQUE INDEX `BrandAsset_workspaceId_mediaId_kind_key`(`workspaceId`, `mediaId`, `kind`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CreativeProject` (
    `id` VARCHAR(191) NOT NULL,
    `workspaceId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `title` VARCHAR(120) NOT NULL,
    `format` VARCHAR(30) NOT NULL,
    `width` INTEGER NOT NULL,
    `height` INTEGER NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'briefing',
    `inputs` JSON NOT NULL,
    `brief` JSON NULL,
    `content` JSON NULL,
    `question` VARCHAR(300) NULL,
    `error` VARCHAR(300) NULL,
    `jobId` VARCHAR(191) NULL,
    `currentRevisionId` VARCHAR(191) NULL,
    `headRevisionId` VARCHAR(191) NULL,
    `coverUrl` VARCHAR(2083) NULL,
    `requestKey` VARCHAR(60) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `CreativeProject_workspaceId_updatedAt_idx`(`workspaceId`, `updatedAt`),
    UNIQUE INDEX `CreativeProject_workspaceId_id_key`(`workspaceId`, `id`),
    UNIQUE INDEX `CreativeProject_workspaceId_requestKey_key`(`workspaceId`, `requestKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CreativeRevision` (
    `id` VARCHAR(191) NOT NULL,
    `workspaceId` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `parentId` VARCHAR(191) NULL,
    `number` INTEGER NOT NULL,
    `source` VARCHAR(20) NOT NULL,
    `instruction` VARCHAR(2000) NOT NULL DEFAULT '',
    `brief` JSON NOT NULL,
    `content` JSON NOT NULL,
    `spec` JSON NOT NULL,
    `renderUrl` VARCHAR(2083) NULL,
    `qa` JSON NULL,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CreativeRevision_workspaceId_projectId_createdAt_idx`(`workspaceId`, `projectId`, `createdAt`),
    UNIQUE INDEX `CreativeRevision_workspaceId_id_key`(`workspaceId`, `id`),
    UNIQUE INDEX `CreativeRevision_projectId_number_key`(`projectId`, `number`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `CreativeAsset` (
    `id` VARCHAR(191) NOT NULL,
    `workspaceId` VARCHAR(191) NOT NULL,
    `projectId` VARCHAR(191) NOT NULL,
    `mediaId` VARCHAR(191) NOT NULL,
    `role` VARCHAR(30) NOT NULL,
    `preserve` BOOLEAN NOT NULL DEFAULT false,
    `provider` VARCHAR(20) NULL,
    `model` VARCHAR(60) NULL,
    `prompt` TEXT NULL,
    `costUsd` DECIMAL(12, 6) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `CreativeAsset_workspaceId_projectId_idx`(`workspaceId`, `projectId`),
    INDEX `CreativeAsset_workspaceId_mediaId_idx`(`workspaceId`, `mediaId`),
    UNIQUE INDEX `CreativeAsset_workspaceId_id_key`(`workspaceId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `BrandAsset` ADD CONSTRAINT `BrandAsset_workspaceId_fkey` FOREIGN KEY (`workspaceId`) REFERENCES `Workspace`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `BrandAsset` ADD CONSTRAINT `BrandAsset_media_fkey` FOREIGN KEY (`workspaceId`, `mediaId`) REFERENCES `MediaAsset`(`workspaceId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeProject` ADD CONSTRAINT `CreativeProject_workspaceId_fkey` FOREIGN KEY (`workspaceId`) REFERENCES `Workspace`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeRevision` ADD CONSTRAINT `CreativeRevision_workspaceId_fkey` FOREIGN KEY (`workspaceId`) REFERENCES `Workspace`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeRevision` ADD CONSTRAINT `CreativeRevision_project_fkey` FOREIGN KEY (`workspaceId`, `projectId`) REFERENCES `CreativeProject`(`workspaceId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeAsset` ADD CONSTRAINT `CreativeAsset_workspaceId_fkey` FOREIGN KEY (`workspaceId`) REFERENCES `Workspace`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeAsset` ADD CONSTRAINT `CreativeAsset_project_fkey` FOREIGN KEY (`workspaceId`, `projectId`) REFERENCES `CreativeProject`(`workspaceId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `CreativeAsset` ADD CONSTRAINT `CreativeAsset_media_fkey` FOREIGN KEY (`workspaceId`, `mediaId`) REFERENCES `MediaAsset`(`workspaceId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

