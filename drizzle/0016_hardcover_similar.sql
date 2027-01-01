CREATE TABLE `hardcover_similar` (
	`bookId` integer PRIMARY KEY NOT NULL,
	`hardcoverBookId` integer,
	`outcome` text NOT NULL,
	`suggestions` text,
	`fetchedAt` text NOT NULL,
	FOREIGN KEY (`bookId`) REFERENCES `books`(`id`) ON UPDATE no action ON DELETE cascade
);
