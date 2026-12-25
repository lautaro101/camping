-- Solo si ya habías creado las tablas con una versión anterior. Se corre una sola vez.
ALTER TABLE personas ADD COLUMN categoria TEXT NOT NULL DEFAULT '';
ALTER TABLE ingresos ADD COLUMN total INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ingresos ADD COLUMN medio TEXT NOT NULL DEFAULT '';
ALTER TABLE ingresos ADD COLUMN detalle TEXT NOT NULL DEFAULT '';
ALTER TABLE ingresos ADD COLUMN cantidad INTEGER NOT NULL DEFAULT 1;
ALTER TABLE ingresos ADD COLUMN anulado INTEGER NOT NULL DEFAULT 0;
