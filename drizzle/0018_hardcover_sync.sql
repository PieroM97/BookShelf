CREATE TABLE `hardcover_connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`userId` integer NOT NULL,
	`hcUserId` integer NOT NULL,
	`hcUsername` text,
	`tokenCiphertext` text NOT NULL,
	`tokenFingerprint` text NOT NULL,
	`syncEnabled` integer DEFAULT 0 NOT NULL,
	`connectedAt` text NOT NULL,
	`lastRunAt` text,
	`lastRunKind` text,
	`lastRunOutcome` text,
	`lastRunSummary` text,
	`initialSyncDoneAt` text,
	`lastError` text,
	`lastErrorAt` text,
	`notifiedError` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "hardcover_connections_sync_enabled" CHECK("hardcover_connections"."syncEnabled" IN (0,1)),
	CONSTRAINT "hardcover_connections_run_kind" CHECK("hardcover_connections"."lastRunKind" IS NULL OR "hardcover_connections"."lastRunKind" IN ('sync','preview')),
	CONSTRAINT "hardcover_connections_run_outcome" CHECK("hardcover_connections"."lastRunOutcome" IS NULL OR "hardcover_connections"."lastRunOutcome" IN ('ok','partial','failed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hardcover_connections_userId_unique` ON `hardcover_connections` (`userId`);--> statement-breakpoint
CREATE UNIQUE INDEX `hardcover_connections_hcUserId_unique` ON `hardcover_connections` (`hcUserId`);--> statement-breakpoint
CREATE TABLE `hardcover_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`userId` integer NOT NULL,
	`bookId` integer,
	`hcBookId` integer,
	`hcEditionId` integer,
	`hcUserBookId` integer,
	`state` text NOT NULL,
	`matchedBy` text,
	`lastBsStatus` text,
	`lastBsRating` real,
	`lastHcStatusId` integer,
	`lastHcOwned` integer DEFAULT 0 NOT NULL,
	`lastHcRating` real,
	`lastSyncedAt` text,
	`note` text,
	`candidates` text,
	`searchKey` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`bookId`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "hardcover_links_state" CHECK("hardcover_links"."state" IN ('linked','removed_bs','removed_hc','unmatched_bs','unmatched_hc','other_copy','ignored_bs','ignored_hc')),
	CONSTRAINT "hardcover_links_hc_owned" CHECK("hardcover_links"."lastHcOwned" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `hardcover_links_user_book` ON `hardcover_links` (`userId`,`bookId`) WHERE "hardcover_links"."bookId" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `hardcover_links_user_hc_book` ON `hardcover_links` (`userId`,`hcBookId`) WHERE "hardcover_links"."hcBookId" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `user_preferences` ADD `notifyHardcoverConnection` integer DEFAULT true;