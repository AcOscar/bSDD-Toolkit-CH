"""Domain operations on a project document.

Every operation is a plain function ``fn(ctx, **args)`` registered under a name such as
``"class.update"``. Operations mutate ``ctx.dictionary`` / ``ctx.extras`` in place and may
return a JSON-serialisable result. Invalid input raises :class:`OpError`; the caller is
responsible for rolling back partial changes.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from bsdd_json import BsddDictionary
from pydantic import BaseModel, Field, ValidationError


class OpError(Exception):
    """User-facing error raised by an operation."""


DEFAULT_BWD16_CATEGORIES: list[dict[str, str]] = [
    {"code": "O", "label": "Organisation und Administration"},
    {"code": "K", "label": "Kosten und Verträge"},
    {"code": "B", "label": "Konzepte und Beschriebe"},
    {"code": "V", "label": "Visualisierungen"},
]

DEFAULT_BWD16_SUBCATEGORIES: list[dict[str, str]] = [
    # O – Organisation und Administration
    {"code": "O01", "label": "Stammorganisation"},
    {"code": "O02", "label": "Projektmanagement"},
    {"code": "O03", "label": "Betriebsorganisation"},
    {"code": "O04", "label": "Qualitätsmanagement"},
    {"code": "O05", "label": "Informationsmanagement"},
    {"code": "O06", "label": "Termine"},
    {"code": "O07", "label": "Einsatzpläne"},
    {"code": "O08", "label": "Dokumentenverzeichnisse"},
    {"code": "O09", "label": "Verzeichnisse"},
    {"code": "O10", "label": "Korrespondenz und Protokolle"},
    {"code": "O11", "label": "Quittungen"},
    {"code": "O12", "label": "Veröffentlichungen"},
    {"code": "O13", "label": "Gesuche"},
    {"code": "O14", "label": "Bewilligungen"},
    {"code": "O15", "label": "Technische Protokolle"},
    {"code": "O16", "label": "Journale"},
    # K – Kosten und Verträge
    {"code": "K01", "label": "Kostenplanung"},
    {"code": "K02", "label": "Ausschreibungsunterlagen"},
    {"code": "K03", "label": "Vertragsunterlagen"},
    {"code": "K04", "label": "Kostenüberwachung"},
    {"code": "K05", "label": "Rechnungsunterlagen"},
    {"code": "K06", "label": "Kostenabrechnung"},
    {"code": "K07", "label": "Garantieunterlagen"},
    {"code": "K08", "label": "Bewertungen"},
    {"code": "K09", "label": "Versicherungspolicen"},
    # B – Konzepte und Beschriebe
    {"code": "B01", "label": "Rahmenbedingungen"},
    {"code": "B02", "label": "Grundstücksinformationen"},
    {"code": "B03", "label": "Pflichtenhefte"},
    {"code": "B04", "label": "Strategien"},
    {"code": "B05", "label": "Analysen und Studien"},
    {"code": "B06", "label": "Gutachten"},
    {"code": "B07", "label": "Nachweise"},
    {"code": "B10", "label": "Nutzungskonzepte"},
    {"code": "B11", "label": "Betriebskonzepte"},
    {"code": "B12", "label": "Fachkonzepte"},
    {"code": "B13", "label": "Vereinbarungen und Erklärungen"},
    {"code": "B14", "label": "Kennzahlen und Statistiken"},
    {"code": "B15", "label": "Simulationen und Messungen"},
    {"code": "B17", "label": "Berichte"},
    {"code": "B18", "label": "Anleitungen"},
    {"code": "B19", "label": "Technische Verzeichnisse"},
    {"code": "B20", "label": "Software-Anwendungen"},
    # V – Visualisierungen
    {"code": "V01", "label": "Kommunale Pläne"},
    {"code": "V02", "label": "Übergeordnete Pläne"},
    {"code": "V03", "label": "Studienpläne"},
    {"code": "V04", "label": "Vorprojektpläne"},
    {"code": "V05", "label": "Bauprojektpläne"},
    {"code": "V06", "label": "Ausschreibungspläne"},
    {"code": "V07", "label": "Pläne Architektur und Konstruktion"},
    {"code": "V08", "label": "Pläne Technik"},
    {"code": "V09", "label": "Pläne Sicherheit"},
    {"code": "V10", "label": "Weitere Pläne"},
    {"code": "V11", "label": "Bewirtschaftungspläne"},
]


class Extras(BaseModel):
    """Project data that is not part of the bSDD JSON itself."""

    #: empty property sets that only exist in the editor, keyed by class code
    temporary_psets: dict[str, list[str]] = Field(default_factory=dict)
    #: Level of Information Need state (see services.loin)
    loin: dict[str, Any] = Field(default_factory=dict)
    #: Standalone processes (not part of LOIN)
    processes: list[dict[str, Any]] = Field(default_factory=list)
    #: Project documents (linked to Use Cases and Processes)
    documents: list[dict[str, Any]] = Field(default_factory=list)
    #: BWD16 1-letter DTC lookup table
    bwd16_categories: list[dict[str, str]] = Field(
        default_factory=lambda: [dict(x) for x in DEFAULT_BWD16_CATEGORIES]
    )
    #: BWD16 3-character DTC register lookup table (e.g. V07 -> Pläne Architektur und Konstruktion)
    bwd16_subcategories: list[dict[str, str]] = Field(
        default_factory=lambda: [dict(x) for x in DEFAULT_BWD16_SUBCATEGORIES]
    )
    #: remembered settings of export dialogs, keyed by exporter name
    export_settings: dict[str, Any] = Field(default_factory=dict)
    #: every child class has all class properties of its parent (see ops.inheritance)
    strict_inheritance: bool = False


@dataclass
class Ctx:
    dictionary: BsddDictionary
    extras: Extras

    @property
    def d(self) -> BsddDictionary:
        return self.dictionary


OpFn = Callable[..., Any]
REGISTRY: dict[str, OpFn] = {}


def op(name: str) -> Callable[[OpFn], OpFn]:
    def deco(fn: OpFn) -> OpFn:
        REGISTRY[name] = fn
        return fn

    return deco


def format_validation_error(exc: ValidationError) -> str:
    parts = []
    for err in exc.errors()[:5]:
        loc = ".".join(str(x) for x in err.get("loc", ()))
        parts.append(f"{loc}: {err.get('msg')}" if loc else str(err.get("msg")))
    return "; ".join(parts)


def run(ctx: Ctx, name: str, args: dict[str, Any] | None) -> Any:
    fn = REGISTRY.get(name)
    if fn is None:
        raise OpError(f"Unknown operation '{name}'")
    from . import inheritance

    before = None
    if ctx.extras.strict_inheritance and name not in inheritance.WHOLESALE_OPS:
        before = inheritance.snapshot(ctx.dictionary)
    try:
        result = fn(ctx, **(args or {}))
        if ctx.extras.strict_inheritance:
            if before is not None:
                inheritance.propagate_and_guard(ctx, before)
            inheritance.complete(ctx)
    except ValidationError as exc:
        raise OpError(format_validation_error(exc)) from exc
    except TypeError as exc:
        # wrong/missing arguments
        if "argument" in str(exc):
            raise OpError(f"Invalid arguments for '{name}': {exc}") from exc
        raise
    from .helpers import normalize_extras

    normalize_extras(ctx)
    return result


# register all operations
from . import classes as _classes  # noqa: E402,F401
from . import class_properties as _class_properties  # noqa: E402,F401
from . import dictionary as _dictionary  # noqa: E402,F401
from . import properties as _properties  # noqa: E402,F401
from . import loin as _loin  # noqa: E402,F401
from . import processes as _processes  # noqa: E402,F401
from . import documents as _documents  # noqa: E402,F401
from . import inheritance as _inheritance  # noqa: E402,F401
