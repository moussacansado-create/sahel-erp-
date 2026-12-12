#!/usr/bin/env python3
"""
ALMACÉN S3-COMPATIBLE PARA LAS COPIAS DE SAHEL ERP

───────────────────────────────────────────────────────────────────────────

QUÉ HACE

Sube, lista, borra y descarga copias en un almacén que habla el protocolo de
S3: Cloudflare R2, Backblaze B2 o AWS S3. Se elige el que más le suene a la
persona que lleva la fábrica, porque los tres tienen plan gratuito y los tres
hacen lo mismo.

POR QUÉ ESTE FICHERO Y NO UN MÓDULO DE S3

Porque el contenedor de la tarea programada solo tiene lo mínimo, y una
dependencia de Python que hay que instalar en cada imagen es una dependencia
que un día falta y rompe el respaldo. La firma AWS versión 4 son unas pocas
d dozenas de líneas con la biblioteca estándar, y no se rompen.

USO
  almacen.py subir <fichero> <clave>
  almacen.py listar [--prefijo P]
  almacen.py borrar <clave>
  almacen.py borrar-antiguos <días> [--prefijo P]
  almacen.py descargar <clave> <destino>

CONFIGURACIÓN (variables de entorno)
  COPIA_S3_ENDPOINT   p.ej. https://<cuenta>.r2.cloudflarestorage.com
  COPIA_S3_BUCKET     nombre del cubo
  COPIA_S3_REGION     p.ej. auto  (Cloudflare) / us-east-1 (AWS)
  COPIA_S3_CLAVE      id de acceso
  COPIA_S3_SECRETO    clave secreta
"""

import datetime
import hashlib
import hmac
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET


def _hk(clave, mensaje):
    """HMAC-SHA256 con la clave como bytes y el mensaje como texto."""
    return hmac.new(clave, mensaje.encode("utf-8"), hashlib.sha256).digest()


def _config(obligatorio=True):
    faltan = []
    valores = {}
    for nombre, defecto in (
        ("COPIA_S3_ENDPOINT", None),
        ("COPIA_S3_BUCKET", None),
        ("COPIA_S3_REGION", "auto"),
        ("COPIA_S3_CLAVE", None),
        ("COPIA_S3_SECRETO", None),
    ):
        valor = os.environ.get(nombre) or defecto
        if not valor:
            faltan.append(nombre)
        valores[nombre] = valor
    if obligatorio and faltan:
        raise SystemExit("faltan estas variables: " + ", ".join(faltan))
    return valores


def _host_de(url):
    """El host tal y como lo va a mandar urllib, que es lo que hay que firmar."""
    partes = urllib.parse.urlsplit(url)
    host = partes.hostname or ""
    por_defecto = 443 if partes.scheme == "https" else 80
    if partes.port and partes.port != por_defecto:
        host = f"{host}:{partes.port}"
    return host


def _firmar(metodo, url, ruta, consulta, cuerpo, clave, secreto, region):
    """Firma la petición con AWS versión 4 (la que hablan R2, B2 y S3)."""
    ahora = datetime.datetime.now(datetime.timezone.utc)
    amzdate = ahora.strftime("%Y%m%dT%H%M%SZ")
    fechahoy = ahora.strftime("%Y%m%d")

    carga_hash = hashlib.sha256(cuerpo).hexdigest()

    cabeceras = {
        "host": _host_de(url),
        "x-amz-date": amzdate,
        "x-amz-content-sha256": carga_hash,
    }

    firmadas = sorted(cabeceras)
    canonical_headers = "".join(f"{k}:{cabeceras[k].strip()}\n" for k in firmadas)
    signed_headers = ";".join(firmadas)

    canonical_request = "\n".join(
        [metodo, ruta, consulta, canonical_headers, signed_headers, carga_hash]
    )

    ambito = f"{fechahoy}/{region}/s3/aws4_request"
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amzdate,
            ambito,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )

    k = _hk(("AWS4" + secreto).encode("utf-8"), fechahoy)
    k = _hk(k, region)
    k = _hk(k, "s3")
    k = _hk(k, "aws4_request")
    firma = hmac.new(k, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    cabeceras["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={clave}/{ambito}, "
        f"SignedHeaders={signed_headers}, Signature={firma}"
    )
    return cabeceras


def _peticion(metodo, url, ruta, consulta, cuerpo=b"", cabeceras_extra=None):
    cfg = _config()
    cabeceras = _firmar(
        metodo, url, ruta, consulta, cuerpo,
        cfg["COPIA_S3_CLAVE"], cfg["COPIA_S3_SECRETO"], cfg["COPIA_S3_REGION"],
    )
    if cabeceras_extra:
        cabeceras.update(cabeceras_extra)
    peticion = urllib.request.Request(url, data=cuerpo if cuerpo else None, method=metodo)
    for nombre, valor in cabeceras.items():
        peticion.add_header(nombre, valor)
    with urllib.request.urlopen(peticion, timeout=300) as respuesta:
        return respuesta.read()


def _url_objeto(cfg, clave):
    base = cfg["COPIA_S3_ENDPOINT"].rstrip("/")
    cubo = cfg["COPIA_S3_BUCKET"].strip("/")
    return f"{base}/{cubo}/{urllib.parse.quote(clave)}"


def _url_cubo(cfg, consulta_extra=""):
    base = cfg["COPIA_S3_ENDPOINT"].rstrip("/")
    cubo = cfg["COPIA_S3_BUCKET"].strip("/")
    url = f"{base}/{cubo}"
    return f"{url}?{consulta_extra}" if consulta_extra else url


def subir(fichero, clave):
    cfg = _config()
    with open(fichero, "rb") as f:
        cuerpo = f.read()
    url = _url_objeto(cfg, clave)
    partes = urllib.parse.urlsplit(url)
    _peticion(
        "PUT", url, partes.path, partes.query, cuerpo,
        {"content-type": "application/octet-stream", "content-length": str(len(cuerpo))},
    )
    print(f"subida {clave} ({len(cuerpo)} bytes)")


def descargar(clave, destino):
    cfg = _config()
    url = _url_objeto(cfg, clave)
    partes = urllib.parse.urlsplit(url)
    cuerpo = _peticion("GET", url, partes.path, partes.query)
    with open(destino, "wb") as f:
        f.write(cuerpo)
    print(f"descargada {clave} -> {destino} ({len(cuerpo)} bytes)")


def listar(prefijo=""):
    cfg = _config()
    encontrados = []
    marcador = ""
    while True:
        extra = f"prefix={urllib.parse.quote(prefijo)}&max-keys=1000"
        if marcador:
            extra += f"&marker={urllib.parse.quote(marcador)}"
        url = _url_cubo(cfg, extra)
        partes = urllib.parse.urlsplit(url)
        datos = _peticion("GET", url, partes.path, partes.query)
        raiz = ET.fromstring(datos)
        ns = {"s3": "http://s3.amazonaws.com/doc/2006-03-01/"}
        for contenido in raiz.findall("s3:Contents", ns):
            nombre = contenido.findtext("s3:Key", default="", namespaces=ns)
            fecha = contenido.findtext("s3:LastModified", default="", namespaces=ns)
            encontrados.append((nombre, fecha))
        truncado = raiz.findtext("s3:IsTruncated", default="false", namespaces=ns) == "true"
        marcador = raiz.findtext("s3:NextMarker", default="", namespaces=ns)
        if not truncado or not marcador:
            break
    for nombre, fecha in sorted(encontrados):
        print(f"{nombre}\t{fecha}")
    return encontrados


def borrar(clave):
    cfg = _config()
    url = _url_objeto(cfg, clave)
    partes = urllib.parse.urlsplit(url)
    _peticion("DELETE", url, partes.path, partes.query)
    print(f"borrada {clave}")


def borrar_antiguos(dias, prefijo=""):
    """Borra las copias más viejas que el número de días indicado."""
    limite = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=int(dias))
    borradas = 0
    for nombre, fecha in listar(prefijo):
        if not fecha:
            continue
        try:
            momento = datetime.datetime.fromisoformat(fecha.replace("Z", "+00:00"))
        except ValueError:
            continue
        if momento < limite:
            borrar(nombre)
            borradas += 1
    print(f"borradas {borradas} copia(s) de más de {dias} días")
    return borradas


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    accion = argv[1]
    try:
        if accion == "subir" and len(argv) >= 4:
            subir(argv[2], argv[3])
        elif accion == "descargar" and len(argv) >= 4:
            descargar(argv[2], argv[3])
        elif accion == "borrar" and len(argv) >= 3:
            borrar(argv[2])
        elif accion == "listar":
            prefijo = argv[argv.index("--prefijo") + 1] if "--prefijo" in argv else ""
            listar(prefijo)
        elif accion == "borrar-antiguos" and len(argv) >= 3:
            prefijo = argv[argv.index("--prefijo") + 1] if "--prefijo" in argv else ""
            borrar_antiguos(argv[2], prefijo)
        else:
            print(__doc__)
            return 2
    except urllib.error.HTTPError as e:
        detalle = e.read().decode("utf-8", "replace")[:400]
        print(f"ERROR del almacén: HTTP {e.code} — {detalle}", file=sys.stderr)
        return 1
    except Exception as e:  # noqa: BLE001 — aquí se avisa de todo, no se calla
        print(f"ERROR del almacén: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))