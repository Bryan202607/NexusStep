from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


def data_dir() -> Path:
    """Même dossier que le reste de l'application (%APPDATA%\\NexusStep, jamais Temp) : une seule source de données."""
    from ..app import user_data_dir
    return user_data_dir()


class ApiSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="NEXUSSTEP_", extra="ignore")

    host: str = "127.0.0.1"  # l'API n'écoute jamais ailleurs que sur la boucle locale
    port: int = 0  # 0 : port libre choisi au lancement
    token: str = ""  # fourni par l'application de bureau
    data_dir: Path = data_dir()
    sync_tolerance_ms: float = 40.0
