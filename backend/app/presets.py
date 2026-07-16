from __future__ import annotations

from pathlib import Path

import yaml

from app.models import PresetSpec


class PresetLoader:
    def __init__(self, root: Path) -> None:
        self.root = root

    def load(self, name: str) -> PresetSpec:
        if not name or Path(name).name != name:
            raise ValueError("Invalid preset name")
        path = self.root / f"{name}.yaml"
        if not path.exists():
            raise FileNotFoundError(f"Preset not found: {name}")
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        return PresetSpec.model_validate(data)

    def list(self) -> list[PresetSpec]:
        return [self.load(path.stem) for path in sorted(self.root.glob("*.yaml"))]

