"""Per-ComfyUI-user immutable prompt collection snapshots.

Workflow references are content hashes. Editing creates a new snapshot; copies
of workflows never mutate one another. No automatic deletion of old snapshots:
a saved workflow or PNG may still reference any earlier revision.
"""
import asyncio
import hashlib
import json
import logging
import re
import sqlite3
from contextlib import closing
from pathlib import Path

from aiohttp import web

LOGGER = logging.getLogger(__name__)
MAX_BYTES = 64 * 1024 * 1024
ID_PATTERN = re.compile(r"[0-9a-f]{64}")
DB_FILE = "enhanced_llm/prompt_collections.sqlite3"


def encode_collection(collection):
    if not isinstance(collection, dict) or collection.get("version") != 1:
        raise ValueError("Invalid prompt collection version.")
    sets = collection.get("sets")
    if not isinstance(sets, list) or not sets:
        raise ValueError("A collection must contain at least one prompt set.")
    for group in sets:
        if (not isinstance(group, dict) or not isinstance(group.get("name"), str)
                or not isinstance(group.get("items"), list)):
            raise ValueError("Invalid prompt set.")
        for item in group["items"]:
            if (not isinstance(item, dict) or not isinstance(item.get("text"), str)
                    or not isinstance(item.get("thinking"), str)):
                raise ValueError("Invalid prompt or reasoning.")
    # ASCII encoding preserves lone UTF-16 surrogates from old workflow JSON.
    data = json.dumps(collection, ensure_ascii=True, sort_keys=True,
                      separators=(",", ":"), allow_nan=False).encode("ascii")
    if len(data) > MAX_BYTES:
        raise ValueError("Prompt collection exceeds the 64 MiB snapshot limit.")
    return data


class PromptStore:
    def __init__(self, path):
        self.path = Path(path)

    def _connect(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=15)
        try:
            db.execute("CREATE TABLE IF NOT EXISTS snapshots ("
                       "id TEXT PRIMARY KEY, payload BLOB NOT NULL)")
            return db
        except Exception:
            db.close()
            raise

    def save(self, collection):
        data = encode_collection(collection)
        digest = hashlib.sha256(data).hexdigest()
        with closing(self._connect()) as db, db:
            db.execute("INSERT OR IGNORE INTO snapshots(id,payload) VALUES (?,?)",
                       (digest, data))
        # The transaction has committed before a reference is returned.
        return digest

    def load(self, digest):
        if not isinstance(digest, str) or not ID_PATTERN.fullmatch(digest):
            raise ValueError("Invalid prompt collection ID.")
        if not self.path.exists():
            return None
        with closing(self._connect()) as db:
            row = db.execute("SELECT payload FROM snapshots WHERE id=?", (digest,)).fetchone()
        if row is None:
            return None
        if hashlib.sha256(row[0]).hexdigest() != digest:
            raise ValueError("Prompt collection failed its integrity check.")
        return json.loads(row[0])


def register_storage_routes(server):
    def store(request):
        # Use the same ComfyUI user identity/path validation as native userdata.
        path = server.user_manager.get_request_user_filepath(request, DB_FILE)
        if not path:
            raise web.HTTPForbidden(text="Invalid ComfyUI user.")
        return PromptStore(path)

    @server.routes.post("/enhanced_llm/prompt_collections")
    async def save(request):
        try:
            db = store(request)
            if request.content_length is not None and request.content_length > MAX_BYTES:
                return web.json_response({"error": "Prompt collection is too large."}, status=413)
            collection = await request.json()
            digest = await asyncio.to_thread(db.save, collection)
            return web.json_response({"id": digest}, headers={"Cache-Control": "no-store"})
        except web.HTTPException:
            raise
        except (ValueError, TypeError, UnicodeError) as exc:
            return web.json_response({"error": str(exc)}, status=400)
        except Exception:
            LOGGER.exception("Enhanced LLM: unable to save prompt collection")
            return web.json_response({"error": "Unable to save prompt collection."}, status=500)

    @server.routes.get("/enhanced_llm/prompt_collections/{digest}")
    async def load(request):
        try:
            db = store(request)
            collection = await asyncio.to_thread(db.load, request.match_info["digest"])
            if collection is None:
                return web.json_response({"error": "Prompt collection not found. Import its backup or restore the database."}, status=404)
            return web.json_response(collection, headers={"Cache-Control": "no-store"})
        except web.HTTPException:
            raise
        except ValueError as exc:
            return web.json_response({"error": str(exc)}, status=400)
        except Exception:
            LOGGER.exception("Enhanced LLM: unable to load prompt collection")
            return web.json_response({"error": "Unable to load prompt collection."}, status=500)
