-- Google sign-in support. passwordHash becomes nullable (social accounts have
-- no password); googleId + image are added. All additive / relaxing, so
-- existing password accounts are unaffected.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "googleId" TEXT,
ADD COLUMN "image" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "User_googleId_key" ON "User"("googleId");
