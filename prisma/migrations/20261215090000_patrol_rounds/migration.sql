-- Rondes de sécurité (syndic): checkpoints of a residence (QR code) and the guards' passages (time, position).
-- CreateTable
CREATE TABLE "patrol_points" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "coproprieteId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "token" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patrol_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patrol_scans" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pointId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "accuracyM" INTEGER,
    "distanceM" INTEGER,
    "note" TEXT,

    CONSTRAINT "patrol_scans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "patrol_points_token_key" ON "patrol_points"("token");

-- CreateIndex
CREATE INDEX "patrol_points_organizationId_coproprieteId_idx" ON "patrol_points"("organizationId", "coproprieteId");

-- CreateIndex
CREATE UNIQUE INDEX "patrol_points_id_organizationId_key" ON "patrol_points"("id", "organizationId");

-- CreateIndex
CREATE INDEX "patrol_scans_organizationId_scannedAt_idx" ON "patrol_scans"("organizationId", "scannedAt");

-- CreateIndex
CREATE INDEX "patrol_scans_pointId_scannedAt_idx" ON "patrol_scans"("pointId", "scannedAt");

-- AddForeignKey
ALTER TABLE "patrol_points" ADD CONSTRAINT "patrol_points_coproprieteId_organizationId_fkey" FOREIGN KEY ("coproprieteId", "organizationId") REFERENCES "coproprietes"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "patrol_scans" ADD CONSTRAINT "patrol_scans_pointId_organizationId_fkey" FOREIGN KEY ("pointId", "organizationId") REFERENCES "patrol_points"("id", "organizationId") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "patrol_scans" ADD CONSTRAINT "patrol_scans_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security (as in 20261128090000_deploy_health_rls).
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'sigma_app') THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON "patrol_points", "patrol_scans" TO sigma_app';
  END IF;
END $$;

ALTER TABLE "patrol_points" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "patrol_points"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
ALTER TABLE "patrol_scans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "org_isolation" ON "patrol_scans"
  USING ("organizationId" = app_current_organization_id())
  WITH CHECK ("organizationId" = app_current_organization_id());
