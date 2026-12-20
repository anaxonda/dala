import json

import pytest

from scripts.file_budget import account, capped


def test_budget_counts_unreported_requests_and_keeps_text_private(monkeypatch, tmp_path):
    path = tmp_path / "ledger"
    monkeypatch.setenv("DALA_PAID_LEDGER", str(path))
    request = {"model": "openai/gpt-6-luna", "messages": ["article text"]}
    for _ in range(24):
        config = capped(request)
        assert config["max_tokens"] == 3000
        assert config["provider"]["max_price"] == {"prompt": .2, "completion": 1}
    with pytest.raises(ValueError, match="limit"):
        capped(request)
    account({"usage": {"cost": .0002}})
    capped(request)
    assert "article text" not in path.read_text()
    assert sum("reserved" in json.loads(line) for line in path.read_text().splitlines()) == 25


def test_budget_rejects_other_models_and_long_inputs(monkeypatch, tmp_path):
    path = tmp_path / "ledger"
    monkeypatch.setenv("DALA_PAID_LEDGER", str(path))
    for request in [{"model": "unknown"}, {"model": "openai/gpt-6-luna", "messages": ["x" * 14000]}]:
        with pytest.raises(ValueError):
            capped(request)
    assert not path.exists()
