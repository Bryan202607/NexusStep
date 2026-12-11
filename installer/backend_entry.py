"""Point d'entrée du backend empaqueté (PyInstaller) : le sidecar que l'application de bureau lance."""
import multiprocessing

from nexusstep.api.__main__ import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    raise SystemExit(main())
