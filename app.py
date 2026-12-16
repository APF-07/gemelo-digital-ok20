"""Panel web y API REST de la planta virtual OK-20."""
import csv
import io
import os
from collections import deque
from math import isfinite
from threading import Lock

from flask import Flask, Response, jsonify, render_template, request
from werkzeug.exceptions import BadRequest, UnsupportedMediaType

from modelo_celda import ALTURA_REBOSE, DT, CeldaOK20


def numero(datos, campo, defecto=None, minimo=None, maximo=None):
    valor = datos.get(campo, defecto)
    if valor is None and defecto is None:
        return None
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValueError(f"{campo} debe ser un número JSON.")
    if abs(valor) > 1e100 or not isfinite(valor):
        raise ValueError(f"{campo} debe ser finito.")
    if minimo is not None and not minimo <= valor <= maximo:
        raise ValueError(f"{campo} debe estar entre {minimo} y {maximo}.")
    return valor


def crear_app():
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 16 * 1024
    celda = CeldaOK20()
    historial = deque([celda.estado()], maxlen=7201)
    bloqueo = Lock()

    @app.after_request
    def evitar_cache(respuesta):
        if request.endpoint != "static":
            respuesta.headers["Cache-Control"] = "no-store"
        return respuesta

    @app.get("/")
    def panel():
        return render_template("index.html", dt=DT, rebose=ALTURA_REBOSE)

    @app.get("/state")
    def estado():
        with bloqueo:
            return jsonify(historial[-1])

    @app.get("/history")
    def historia():
        with bloqueo:
            muestras = list(historial)
        return jsonify(muestras)

    @app.post("/step")
    def paso():
        try:
            datos = request.get_json() if request.get_data() else {}
            if not isinstance(datos, dict):
                raise ValueError("Se esperaba un objeto JSON.")
            dt = numero(datos, "dt", DT, 0.001, 5.0)
            mv_valvula = numero(datos, "mv_valvula")
            sp_aire = numero(datos, "sp_aire")
            q_in = numero(datos, "q_in")
            ruido = datos.get("ruido_sensor", True)
            if not isinstance(ruido, bool):
                raise ValueError("ruido_sensor debe ser true o false.")
        except (BadRequest, UnsupportedMediaType):
            return jsonify(error="Envía un objeto JSON válido con Content-Type: application/json."), 400
        except ValueError as error:
            return jsonify(error=str(error)), 400

        with bloqueo:
            muestra = celda.avanzar(dt, mv_valvula, sp_aire, q_in, ruido)
            historial.append(muestra)
        return jsonify(muestra)

    @app.post("/reset")
    def restablecer():
        nonlocal celda
        with bloqueo:
            celda = CeldaOK20()
            historial.clear()
            muestra = celda.estado()
            historial.append(muestra)
        return jsonify(muestra)

    @app.get("/export.csv")
    def exportar():
        with bloqueo:
            muestras = list(historial)
        archivo = io.StringIO(newline="")
        escritor = csv.DictWriter(archivo, fieldnames=list(muestras[0]))
        escritor.writeheader()
        escritor.writerows(muestras)
        return Response(
            "\ufeff" + archivo.getvalue(),
            content_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="ok20_simulacion.csv"'},
        )

    return app


app = crear_app()

if __name__ == "__main__":
    puerto = os.getenv("PORT")
    app.run(host="0.0.0.0" if puerto else "127.0.0.1", port=int(puerto or 5000))
