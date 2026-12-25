-- Owner identity checks (BVN or NIN) made during onboarding. The full number is never stored.
CREATE TYPE "IdentityCheckStatus" AS ENUM ('PENDING', 'VERIFIED', 'NOT_MATCHED');

CREATE TABLE "IdentityCheck" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "idType" TEXT NOT NULL,
  "last4" TEXT NOT NULL,
  "firstName" TEXT NOT NULL,
  "lastName" TEXT NOT NULL,
  "status" "IdentityCheckStatus" NOT NULL DEFAULT 'PENDING',
  "providerReference" TEXT,
  "consentAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "IdentityCheck_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "IdentityCheck_userId_createdAt_idx" ON "IdentityCheck"("userId", "createdAt");

ALTER TABLE "IdentityCheck" ADD CONSTRAINT "IdentityCheck_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
