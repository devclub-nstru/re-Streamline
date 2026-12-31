-- Kael (OIDC) sign-in: accounts are linked by the provider's subject id, and accounts
-- created through Kael have no local password.
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;
ALTER TABLE "users" ADD COLUMN "kael_sub" TEXT;
CREATE UNIQUE INDEX "users_kael_sub_key" ON "users"("kael_sub");
