-- 0010 — El crédito no tiene un máximo de meses: lo define Contabilidad (respuesta del usuario del 2026-12-21)

ALTER TABLE erp.cotizaciones DROP CONSTRAINT cotizaciones_credito_meses_ck;
ALTER TABLE erp.cotizaciones ADD CONSTRAINT cotizaciones_credito_meses_ck CHECK (credito_meses > 0);
