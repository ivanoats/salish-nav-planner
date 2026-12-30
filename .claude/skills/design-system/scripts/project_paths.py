"""Keep deck inputs and outputs in the project containing this skill."""
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[4]


def project_file(path, suffix):
    """Check the actual target, including symlinks in existing parent directories."""
    target = Path(path).resolve()
    if not target.is_relative_to(PROJECT_ROOT) or target.suffix.lower() != suffix:
        raise ValueError(f"Expected a {suffix} file inside {PROJECT_ROOT}")
    if target.exists() and not target.is_file():
        raise ValueError("Expected a regular file")
    return target
