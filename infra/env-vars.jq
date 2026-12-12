# ─────────────────────────────────────────────────────────────────────────────
# LAS VARIABLES DE ENTORNO DEL SERVICIO
# ─────────────────────────────────────────────────────────────────────────────
#
# POR QUÉ ESTO ESTÁ EN UN FICHERO Y NO EN LA LÍNEA DE COMANDO
#
# Porque un PUT de variables de entorno REEMPLAZA el conjunto entero del
# servicio. Si se mandara solo las nuevas, se perderían el DATABASE_URL y el
# JWT_SECRET, y el servicio se quedaría sin base: arrancaría, la salud daría
# 503 y no se sabría por qué.
#
# Aquí se lee primero lo que hay, se le añade lo nuevo y se manda todo junto.
#
# Y las CLAVES se deduplican: si una clave viene dos veces, la última manda.
# Sin eso, NODE_ENV aparecía dos veces en el mismo PUT.
#
# Las tres variables del administrador se quitan de lo que ya había y se
# ponen con el valor de este momento: para cambiarlas hay que volver a
# ponerlas, y no deben quedar dos veces.
#
# Las entradas y las salidas:
#   $act    las variables que ya tiene el servicio
#   $extra  las que hay que añadir de nuevo (solo en el camino sin blueprint)
#   $adm    la contraseña del administrador
#   $email  su correo
#   $nombre su nombre
#
(($act | map(select(.key != "ADMIN_PASSWORD" and .key != "ADMIN_EMAIL" and .key != "ADMIN_NAME"))) + $extra
 + [{key:"ADMIN_PASSWORD",value:$adm},{key:"ADMIN_EMAIL",value:$email},{key:"ADMIN_NAME",value:$nombre}]
 | map(select(.value != null and .value != ""))
 | reduce .[] as $e ({}; .[$e.key] = $e.value)
 | to_entries
 | map({key:.key, value:.value}))