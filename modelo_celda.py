"""Modelo dinámico de la celda Rougher Outokumpu OK-20."""
from dataclasses import dataclass, field
from math import cos, pi, sin, sqrt
from random import Random

AREA_CELDA = 7.5
ALTURA_REBOSE = 2.70
KV_VALVULA = 215.0
FACTOR_GAS_HOLDUP = 0.028
NIVEL_INICIAL = 2.28
DT = 0.5
RANGO_PULPA = (1.50, 2.68)
RANGO_ESPUMA = (0.0, 500.0)
RANGO_ALIMENTACION = (120.0, 180.0)
RANGO_AIRE = (4.0, 9.0)
RANGO_VALVULA = (0.0, 100.0)


def limitar(valor, rango):
    return min(rango[1], max(rango[0], valor))


@dataclass
class CeldaOK20:
    rng: Random = field(default_factory=Random, repr=False)
    t_sim: float = 0.0
    h_pulpa: float = NIVEL_INICIAL
    q_in: float = 150.0
    q_air: float = 6.5
    valvula_colas_pct: float = 52.0
    h_espuma_mm: float = field(init=False)
    dh_dt_m_h: float = field(init=False)

    def __post_init__(self):
        self._medir(0.0)
        self.dh_dt_m_h = self._balance()

    @property
    def h_aparente(self):
        return self.h_pulpa + FACTOR_GAS_HOLDUP * self.q_air

    @property
    def q_out(self):
        return KV_VALVULA * self.valvula_colas_pct / 100 * sqrt(self.h_pulpa / NIVEL_INICIAL)

    @property
    def q_concentrado(self):
        return 8.5 * self.q_air / 6.5

    def _balance(self):
        return (self.q_in - self.q_out - self.q_concentrado) / AREA_CELDA

    def _medir(self, ruido):
        espuma = (ALTURA_REBOSE - self.h_aparente) * 1000 + ruido
        self.h_espuma_mm = limitar(espuma, RANGO_ESPUMA)

    def avanzar(self, dt=DT, mv_valvula=None, sp_aire=None, q_in=None, ruido_sensor=True):
        self.t_sim += dt
        if mv_valvula is not None:
            self.valvula_colas_pct = limitar(mv_valvula, RANGO_VALVULA)
        if q_in is None:
            q_in = 150 + 18 * sin(2 * pi * self.t_sim / 180) + self.rng.gauss(0, 1.5)
        if sp_aire is None:
            sp_aire = 6.5 + 0.8 * cos(2 * pi * self.t_sim / 120) + self.rng.gauss(0, 0.08)
        self.q_in = limitar(q_in, RANGO_ALIMENTACION)
        self.q_air = limitar(sp_aire, RANGO_AIRE)
        self.dh_dt_m_h = self._balance()
        self.h_pulpa = limitar(self.h_pulpa + self.dh_dt_m_h * dt / 3600, RANGO_PULPA)
        self._medir(self.rng.gauss(0, 1.2) if ruido_sensor else 0.0)
        return self.estado()

    def estado(self):
        return {
            "t_sim": round(self.t_sim, 6),
            "h_pulpa": round(self.h_pulpa, 6),
            "h_aparente": round(self.h_aparente, 6),
            "h_espuma_mm": round(self.h_espuma_mm, 2),
            "h_espuma_teorica_mm": round((ALTURA_REBOSE - self.h_aparente) * 1000, 2),
            "q_in": round(self.q_in, 2),
            "q_air": round(self.q_air, 2),
            "q_out": round(self.q_out, 3),
            "q_concentrado": round(self.q_concentrado, 3),
            "valvula_colas_pct": round(self.valvula_colas_pct, 2),
            "dh_dt_m_h": round(self.dh_dt_m_h, 6),
        }
