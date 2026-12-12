/**
 * La carpeta de la base de pruebas.
 *
 * ---------------------------------------------------------------------------
 *
 * POR QUE ESTO EXISTE
 *
 * Cada proceso de prueba necesita SU PROPIA base, en SU PROPIA carpeta, y en
 * el disco local:
 *
 *   - No en el repositorio: el repositorio puede estar en un NFS sin bloqueo,
 *     y LevelDB -que es donde PGlite guarda la base- se corrompe sin avisar
 *     cuando no puede bloquear los ficheros.
 *
 *   - No en una ruta fija: dos pruebas que se pisen la base fallan sin motivo
 *     aparente.
 *
 *   - Y no en una ruta que apunte a la maquina de otra persona: asi el repositorio
 *     no funciona en ninguna parte. Antes tenia '/workspace/cleansahel-v2'
 *     escrito a mano en nueve ficheros, y en un clon limpio todos ellos
 *     reventaban con «Cannot find module».
 *
 * El nombre lleva el numero de proceso: cada prueba tiene la suya, y al
 * terminar se borra.
 */
import os from 'node:os'
import path from 'node:path'

/** Carpeta de la base de pruebas de ESTE proceso. */
export const CARPETA_PRUEBAS =
  process.env.PGLITE_TEST_DIR || path.join(os.tmpdir(), 'sahel-prueba-' + process.pid)
