"""Persistent Storage Layer for CarbonLens.
Supports:
1. MongoDB (`MONGODB_URI` configured and reachable via pymongo)
2. Local persistent JSON + disk file storage (`local_json_dev`) clearly identified when MongoDB is not configured.
Collections: businesses, documents, extracted_records, suppliers,
             emission_factors, carbon_calculations, reporting_periods.
"""
from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from .config import ALLOW_LOCAL_JSON_IN_PROD, ENV, LOCAL_DB_PATH, MONGODB_DB, MONGODB_URI
from .factors import EMISSION_FACTORS

COLLECTIONS = [
    "businesses",
    "documents",
    "extracted_records",
    "suppliers",
    "emission_factors",
    "carbon_calculations",
    "reporting_periods",
    "trust_scores",
    "recommendations",
    "carbontwin_scenarios",
    "action_items",
    "passport_shares",
    "orders",
    "roi_reports",
    "users",
    "sessions",
]


def _default_db() -> dict:
    return {
        "businesses": [],
        "documents": [],
        "extracted_records": [],
        "suppliers": [],
        "emission_factors": list(EMISSION_FACTORS),
        "carbon_calculations": [],
        "reporting_periods": [],
        "trust_scores": [],
        "recommendations": [],
        "carbontwin_scenarios": [],
        "action_items": [],
        "passport_shares": [],
        "orders": [],
        "roi_reports": [],
        "users": [],
        "sessions": [],
    }


class StorageManager:
    def __init__(
        self,
        json_path: Path = LOCAL_DB_PATH,
        mongo_uri: str = MONGODB_URI,
        mongo_db_name: str = MONGODB_DB,
        env: str = ENV,
        allow_local_json_in_prod: bool = ALLOW_LOCAL_JSON_IN_PROD,
    ):
        self._lock = threading.Lock()
        self.json_path = json_path
        self.env = env.strip().lower()
        self.mode = "local_json_dev"
        self.mongo_client = None
        self.mongo_db = None
        self.mongo_error_type: Optional[str] = None

        is_prod = self.env == "production"
        if is_prod and not mongo_uri and not allow_local_json_in_prod:
            raise RuntimeError(
                "MONGODB_URI is required when CARBONLENS_ENV=production. "
                "Refusing to silently fall back to ephemeral local JSON storage."
            )

        if mongo_uri:
            try:
                from pymongo import MongoClient

                client = MongoClient(mongo_uri, serverSelectionTimeoutMS=2000)
                client.admin.command("ping")
                self.mongo_client = client
                self.mongo_db = client[mongo_db_name]
                self.mode = "mongodb"
                # Ensure indexes for business isolation & fast lookups
                self.mongo_db["businesses"].create_index("business_id", unique=True)
                self.mongo_db["documents"].create_index("id", unique=True)
                self.mongo_db["documents"].create_index("business_id")
                self.mongo_db["carbon_calculations"].create_index("business_id")
                self.mongo_db["action_items"].create_index("id", unique=True)
                self.mongo_db["action_items"].create_index("business_id")
                self.mongo_db["carbontwin_scenarios"].create_index("business_id")
                self.mongo_db["suppliers"].create_index("business_id")
                self.mongo_db["trust_scores"].create_index("id", unique=True)
                self.mongo_db["recommendations"].create_index("id", unique=True)
                self.mongo_db["reporting_periods"].create_index("id", unique=True)
                self.mongo_db["passport_shares"].create_index("id", unique=True)
                self.mongo_db["passport_shares"].create_index("share_token", unique=True)
                self.mongo_db["passport_shares"].create_index("business_id")
                self.mongo_db["orders"].create_index("id", unique=True)
                self.mongo_db["orders"].create_index("business_id")
                self.mongo_db["orders"].create_index("company_id")
                self.mongo_db["roi_reports"].create_index("id", unique=True)
                self.mongo_db["roi_reports"].create_index("business_id")
                self.mongo_db["roi_reports"].create_index("company_id")
                self.mongo_db["suppliers"].create_index("company_id")
                self.mongo_db["documents"].create_index("company_id")
                self.mongo_db["carbon_calculations"].create_index("company_id")
                self.mongo_db["users"].create_index("id", unique=True)
                self.mongo_db["users"].create_index("email", unique=True)
                self.mongo_db["sessions"].create_index("token_hash", unique=True)
                self.mongo_db["sessions"].create_index("user_id")
                # Seed emission factors if empty
                if self.mongo_db["emission_factors"].count_documents({}) == 0:
                    self.mongo_db["emission_factors"].insert_many(list(EMISSION_FACTORS))
            except Exception as exc:
                self.mongo_error_type = type(exc).__name__
                self.mongo_client = None
                self.mongo_db = None
                if is_prod and not allow_local_json_in_prod:
                    raise RuntimeError(
                        f"Failed to connect to MongoDB in production ({self.mongo_error_type}). "
                        "Refusing to silently fall back to ephemeral local JSON storage."
                    ) from exc
                # Clearly fall back to local persistent JSON dev storage (redacted error type only)
                self.mode = "local_json_dev"

        if self.mode == "local_json_dev":
            self._ensure_json()

    def _ensure_json(self) -> None:
        self.json_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.json_path.exists():
            self._write_json(_default_db())
        else:
            # Always keep emission_factors synchronized with single-source registry
            data = self._read_json()
            data["emission_factors"] = list(EMISSION_FACTORS)
            self._write_json(data)

    def _read_json(self) -> dict:
        with self.json_path.open("r", encoding="utf-8") as f:
            raw = json.load(f)
        for col in COLLECTIONS:
            raw.setdefault(col, [])
        return raw

    def _write_json(self, data: dict) -> None:
        tmp = self.json_path.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        tmp.replace(self.json_path)

    def get_status(self) -> dict:
        return {
            "storage_mode": self.mode,
            "is_production_mongodb": self.mode == "mongodb",
            "local_db_path": str(self.json_path) if self.mode == "local_json_dev" else None,
            "mongo_fallback_reason": self.mongo_error_type,
            "collections": COLLECTIONS,
            "note": (
                "Connected to MongoDB."
                if self.mode == "mongodb"
                else "Development persistent JSON storage (data survives restart). Set MONGODB_URI in backend/.env to connect MongoDB."
            ),
        }

    def list_items(self, collection: str) -> list[dict]:
        if self.mode == "mongodb" and self.mongo_db is not None:
            docs = list(self.mongo_db[collection].find({}, {"_id": 0}))
            return docs
        with self._lock:
            return list(self._read_json().get(collection, []))

    def get_by_id(self, collection: str, item_id: str, id_field: str = "id") -> Optional[dict]:
        if self.mode == "mongodb" and self.mongo_db is not None:
            return self.mongo_db[collection].find_one({id_field: item_id}, {"_id": 0})
        with self._lock:
            for item in self._read_json().get(collection, []):
                if item.get(id_field) == item_id:
                    return item
        return None

    def insert_item(self, collection: str, item: dict) -> dict:
        if self.mode == "mongodb" and self.mongo_db is not None:
            self.mongo_db[collection].insert_one(dict(item))
            return item
        with self._lock:
            data = self._read_json()
            data.setdefault(collection, []).insert(0, item)
            self._write_json(data)
        return item

    def insert_unique(self, collection: str, item_id: str, item: dict, id_field: str = "id") -> dict:
        """Atomic insert-only write that refuses to overwrite an existing record with the same ID."""
        if self.mode == "mongodb" and self.mongo_db is not None:
            from pymongo.errors import DuplicateKeyError

            try:
                self.mongo_db[collection].insert_one(dict(item))
            except DuplicateKeyError as exc:
                raise ValueError(f"Record with {id_field}='{item_id}' already exists.") from exc
            return item
        with self._lock:
            data = self._read_json()
            rows = data.setdefault(collection, [])
            if any(existing.get(id_field) == item_id for existing in rows):
                raise ValueError(f"Record with {id_field}='{item_id}' already exists.")
            rows.insert(0, item)
            self._write_json(data)
        return item

    def upsert_item(self, collection: str, item_id: str, item: dict, id_field: str = "id") -> dict:
        if self.mode == "mongodb" and self.mongo_db is not None:
            self.mongo_db[collection].replace_one({id_field: item_id}, dict(item), upsert=True)
            return item
        with self._lock:
            data = self._read_json()
            rows = data.setdefault(collection, [])
            for i, existing in enumerate(rows):
                if existing.get(id_field) == item_id:
                    rows[i] = item
                    self._write_json(data)
                    return item
            rows.insert(0, item)
            self._write_json(data)
        return item

    def replace_collection(self, collection: str, items: list[dict]) -> None:
        if self.mode == "mongodb" and self.mongo_db is not None:
            self.mongo_db[collection].delete_many({})
            if items:
                self.mongo_db[collection].insert_many([dict(x) for x in items])
            return
        with self._lock:
            data = self._read_json()
            data[collection] = items
            self._write_json(data)

    def ensure_reporting_period(self, business_id: str, period: str) -> None:
        if not period:
            return
        pid = f"{business_id}:{period}"
        existing = self.get_by_id("reporting_periods", pid)
        if not existing:
            self.insert_item(
                "reporting_periods",
                {
                    "id": pid,
                    "business_id": business_id,
                    "period": period,
                    "status": "open",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                },
            )


storage = StorageManager()
