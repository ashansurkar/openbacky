"""Rebuild approved openBacky raster brand and platform exports."""
from pathlib import Path
import subprocess
subprocess.run(["bun", "scripts/build-brand-assets.ts"], cwd=Path(__file__).resolve().parents[2], check=True)
