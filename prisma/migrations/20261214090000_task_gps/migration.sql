-- Pointage GPS: the agent's position when a task is started and finished (two readings, no continuous trace).
ALTER TABLE "tasks" ADD COLUMN "startLat" DOUBLE PRECISION,
ADD COLUMN "startLng" DOUBLE PRECISION,
ADD COLUMN "startAccuracyM" INTEGER,
ADD COLUMN "startDistanceM" INTEGER,
ADD COLUMN "doneLat" DOUBLE PRECISION,
ADD COLUMN "doneLng" DOUBLE PRECISION,
ADD COLUMN "doneAccuracyM" INTEGER,
ADD COLUMN "doneDistanceM" INTEGER;
