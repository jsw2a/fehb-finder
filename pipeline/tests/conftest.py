"""Showcase-only pytest hook.

Only the optional complete official-source rebuild tests require downloaded spreadsheets
and Census data (see NOTICE.md). Committed-demo and tamper checks always run.
"""
import json
import os

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NEEDS_INPUTS = {'test_override_refuses_to_apply_if_source_changed'}


def _missing_inputs():
    man = json.load(open(os.path.join(ROOT, 'pipeline', 'sources.json')))
    paths = [s['path'] for group in man.values() if isinstance(group, list) for s in group if 'path' in s]
    return [p for p in paths if not os.path.exists(os.path.join(ROOT, p))]


def pytest_collection_modifyitems(config, items):
    missing = _missing_inputs()
    for item in items:
        name = item.originalname if hasattr(item, 'originalname') else item.name
        if missing and ('built' in getattr(item, 'fixturenames', ()) or name in NEEDS_INPUTS):
            item.add_marker(pytest.mark.skip(
                reason=f'needs the full pipeline inputs ({len(missing)} files not in the public repository)'))
