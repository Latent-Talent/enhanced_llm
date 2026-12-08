import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pytest

from prompt_storage import PromptStore, encode_collection


def collection(text="prompt", thinking="reasoning"):
    return {"version": 1, "sets": [{"name": "test", "items": [
        {"text": text, "thinking": thinking}]}]}


def test_durable_immutable_dedup(tmp_path):
    path = tmp_path / "collections.sqlite3"
    store = PromptStore(path)
    original = collection("hello", "長い reasoning" * 10000)
    one = store.save(original)
    assert PromptStore(path).load(one) == original
    assert store.save(original) == one
    two = store.save(collection("edited"))
    assert two != one
    assert store.load(one) == original
    assert store.load(two) == collection("edited")
    with sqlite3.connect(path) as conn:
        assert conn.execute("SELECT count(*) FROM snapshots").fetchone()[0] == 2


def test_concurrent_duplicate_saves(tmp_path):
    store = PromptStore(tmp_path / "collections.sqlite3")
    with ThreadPoolExecutor(max_workers=4) as pool:
        ids = list(pool.map(store.save, [collection()] * 12))
    assert len(set(ids)) == 1
    assert store.load(ids[0]) == collection()


def test_user_databases_are_separate(tmp_path):
    a = PromptStore(tmp_path / "a" / "collections.sqlite3")
    b = PromptStore(tmp_path / "b" / "collections.sqlite3")
    digest = a.save(collection())
    assert b.load(digest) is None
    assert not b.path.exists()


def test_invalid_and_missing(tmp_path):
    store = PromptStore(tmp_path / "collections.sqlite3")
    with pytest.raises(ValueError):
        store.load("../other")
    assert store.load("a" * 64) is None
    with pytest.raises(ValueError):
        store.save({"version": 1, "sets": [{"name": "x", "items": [{"text": "a"}]}]})
    digest = store.save(collection())
    with sqlite3.connect(store.path) as conn:
        conn.execute("UPDATE snapshots SET payload=? WHERE id=?", (b"{}", digest))
    with pytest.raises(ValueError, match="integrity"):
        store.load(digest)


def test_legacy_unicode_and_long_values():
    original = collection("x" * 150000, "\ud800" + "好" * 150000)
    assert json.loads(encode_collection(original)) == original
