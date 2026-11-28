-- ============================================================
-- Cambios de base para las Solicitudes de Cambio del final
--
-- Aplicar DESPUES de turnos.sql y registro-email.sql:
--     mysql -u root < database/final-solicitudes-cambio.sql
-- ============================================================

USE `gestion_turnos`;


-- ------------------------------------------------------------
-- 1) El turno pasa a guardar QUE MEDICO LO ATIENDE
--
-- Hasta ahora solo existia medico_confirmacion, que es quien
-- confirmo el turno, no quien lo atiende. Sin este dato no se
-- puede saber si un medico tiene dos turnos a la misma hora,
-- que es lo que piden las solicitudes SC-001, SC-003 y SC-004.
-- ------------------------------------------------------------

ALTER TABLE `turno`
    ADD COLUMN `matricula_medico` INT NULL AFTER `id_practica`;

ALTER TABLE `turno`
    ADD CONSTRAINT `fk_turno_medico`
    FOREIGN KEY (`matricula_medico`) REFERENCES `medico` (`matricula_medico`);


-- Los turnos que ya existian: se completa el medico desde la
-- tabla registra, que es donde estaba guardada esa relacion.
UPDATE `turno` t
    JOIN `registra` r ON t.id_turno = r.id_turno
    SET t.matricula_medico = r.matricula_medico;

-- Los que no figuraban en registra: se les asigna un medico que
-- este habilitado para esa practica, segun practica_medico.
UPDATE `turno` t
    JOIN (
        SELECT id_practica, MIN(matricula_medico) AS matricula
        FROM `practica_medico`
        GROUP BY id_practica
    ) pm ON t.id_practica = pm.id_practica
    SET t.matricula_medico = pm.matricula
    WHERE t.matricula_medico IS NULL;


-- ------------------------------------------------------------
-- 2) Indice para las consultas de agenda
--
-- Las tres solicitudes consultan "que tiene este medico tal dia
-- a tal hora". Sin indice, cada consulta recorreria la tabla
-- entera.
-- ------------------------------------------------------------

-- Motivo por el que se cancelo el turno. La SC-003 pide registrar
-- el motivo del cambio cuando se cancelan turnos por un bloqueo.
ALTER TABLE `turno`
    ADD COLUMN `motivo_cancelacion` VARCHAR(200) NULL AFTER `estado_turno`;


CREATE INDEX `idx_turno_agenda`
    ON `turno` (`matricula_medico`, `fecha_turno`, `hora_turno`);


-- ------------------------------------------------------------
-- 3) Tabla de bloqueos de agenda  (SC-003)
--
-- Registra los periodos en los que un medico no atiende, por
-- licencia o ausencia. Mientras existe un bloqueo, no se pueden
-- asignar turnos a ese medico dentro del periodo.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS `bloqueo_agenda` (
    `id_bloqueo` INT AUTO_INCREMENT PRIMARY KEY,
    `matricula_medico` INT NOT NULL,
    `fecha_desde` DATE NOT NULL,
    `fecha_hasta` DATE NOT NULL,
    `motivo` VARCHAR(200) NOT NULL,
    `turnos_cancelados` INT NOT NULL DEFAULT 0,
    `fecha_creacion` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    KEY `idx_bloqueo_medico` (`matricula_medico`, `fecha_desde`, `fecha_hasta`),

    CONSTRAINT `fk_bloqueo_medico`
        FOREIGN KEY (`matricula_medico`) REFERENCES `medico` (`matricula_medico`),

    CONSTRAINT `chk_bloqueo_fechas`
        CHECK (`fecha_desde` <= `fecha_hasta`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;


-- ------------------------------------------------------------
-- Para revertir todo, si hiciera falta:
--
-- DROP TABLE `bloqueo_agenda`;
-- ALTER TABLE `turno` DROP COLUMN `motivo_cancelacion`;
-- ALTER TABLE `turno` DROP INDEX `idx_turno_agenda`;
-- ALTER TABLE `turno` DROP FOREIGN KEY `fk_turno_medico`;
-- ALTER TABLE `turno` DROP COLUMN `matricula_medico`;
-- ------------------------------------------------------------
