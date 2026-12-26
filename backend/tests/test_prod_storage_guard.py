"""Regression tests for production storage safety guard (no silent JSON fallback)."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "backend"))
import app.storage as st  # noqa: E402


def test_prod_rejects_missing_mongo_uri(tmp_path: Path):
    with pytest.raises(RuntimeError, match="MONGODB_URI is required"):
        st.StorageManager(
            json_path=tmp_path / "prod.json",
            mongo_uri="",
            env="production",
            allow_local_json_in_prod=False,
        )


def test_prod_rejects_unreachable_mongo_uri(tmp_path: Path):
    with pytest.raises(RuntimeError, match="Failed to connect to MongoDB"):
        st.StorageManager(
            json_path=tmp_path / "prod.json",
            mongo_uri="mongodb://127.0.0.1:27999/nonexistent?serverSelectionTimeoutMS=200",
            env="production",
            allow_local_json_in_prod=False,
        )


def test_dev_falls_back_to_local_json_cleanly(tmp_path: Path):
    mgr = st.StorageManager(
        json_path=tmp_path / "dev.json",
        mongo_uri="",
        env="development",
    )
    assert mgr.mode == "local_json_dev"
    assert mgr.get_status()["is_production_mongodb"] is False
