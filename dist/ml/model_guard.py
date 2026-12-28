"""Validate LightGBM text model files before loading them (CVE-2026-92786).

LightGBM through 4.7.0 parses `left_child`, `right_child`, `split_feature` and
categorical indices from text models without checking their values. A crafted
model can then trigger an out-of-bounds write in `RecomputeLeafDepths` during
SHAP prediction (`predict(pred_contrib=True)`), or an out-of-bounds read during
ordinary prediction. There is no patched PyPI release as of 26 Dec 2026.

SkyLab never loads untrusted models and never uses SHAP, but this module
enforces the missing checks at the application boundary before handing a file
to `lgb.Booster(model_file=...)`:
  - SHA-256 integrity against the pinned recipe (when available)
  - array lengths, node/leaf reference ranges, feature index ranges, and
    acyclic full-tree topology for every tree in the file
"""
from __future__ import annotations

import hashlib
from pathlib import Path

MAX_TREES = 10000
MAX_LEAVES = 10000


def _parse_ints(text, label):
    try:
        return [int(x) for x in text.split()]
    except ValueError as err:
        raise ValueError(f"non-integer {label}: {err}") from err


def validate_text_model(path, expected_sha256=None,
                        max_trees=MAX_TREES, max_leaves=MAX_LEAVES):
    """Return the tree count, or raise ValueError if the model is untrusted.

    Checks mirror the validation missing in LightGBM's `Tree::Tree(string)`:
      * optional SHA-256 pin (frozen recipe / candidate)
      * `left_child`, `right_child`, `split_feature` have length num_leaves - 1
      * negative child (~child) is a leaf index in [0, num_leaves)
      * non-negative child is an internal node index in [0, num_leaves - 1]
      * `split_feature` is in [0, max_feature_idx]
      * traversing from node 0 reaches every internal node and every leaf once
        (no cycles, no shared/repeated nodes, no unreachable nodes)
    """
    path = Path(path)
    raw = path.read_bytes()
    if expected_sha256:
        actual = hashlib.sha256(raw).hexdigest()
        if actual != expected_sha256:
            raise ValueError(f"model hash mismatch for {path.name}: "
                             f"{actual} != {expected_sha256}")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as err:
        raise ValueError(f"{path.name}: not a UTF-8 text model") from err
    lines = text.splitlines()

    max_feature_idx = None
    for line in lines[:30]:
        if line.startswith("max_feature_idx="):
            max_feature_idx = int(line.split("=", 1)[1].strip())
            break
    if max_feature_idx is None or max_feature_idx < 0:
        raise ValueError(f"{path.name}: missing or invalid max_feature_idx")

    blocks, current = [], None
    for line in lines:
        if line.startswith("Tree="):
            if current is not None:
                blocks.append(current)
            current = {"Tree": line.split("=", 1)[1].strip()}
        elif current is not None and "=" in line:
            key, _, val = line.partition("=")
            current[key.strip()] = val.strip()
    if current is not None:
        blocks.append(current)
    if not blocks or len(blocks) > max_trees:
        raise ValueError(f"{path.name}: invalid tree count {len(blocks)}")

    for idx, block in enumerate(blocks):
        if block.get("Tree") != str(idx):
            raise ValueError(f"{path.name}: non-sequential tree {idx}")
        num_leaves = int(block.get("num_leaves", "-1"))
        if not (1 <= num_leaves <= max_leaves):
            raise ValueError(f"{path.name} tree {idx}: invalid num_leaves={num_leaves}")
        n_internal = num_leaves - 1
        if n_internal == 0:
            continue  # single-leaf tree: no child or split array to index
        left = _parse_ints(block.get("left_child", ""), "left_child")
        right = _parse_ints(block.get("right_child", ""), "right_child")
        features = _parse_ints(block.get("split_feature", ""), "split_feature")
        if not (len(left) == len(right) == len(features) == n_internal):
            raise ValueError(f"{path.name} tree {idx}: child/split length mismatch")
        for arr, name in ((left, "left_child"), (right, "right_child")):
            for child in arr:
                if child < 0:
                    if ~child >= num_leaves:
                        raise ValueError(f"{path.name} tree {idx}: "
                                         f"{name} leaf ref {child} out of range")
                elif child >= n_internal:
                    raise ValueError(f"{path.name} tree {idx}: "
                                     f"{name} node ref {child} out of range")
        for feat in features:
            if not (0 <= feat <= max_feature_idx):
                raise ValueError(f"{path.name} tree {idx}: "
                                 f"split_feature {feat} out of range")
        state = [0] * n_internal  # 0=unvisited, 1=visiting, 2=done
        leaves_seen = set()
        stack = [(0, False)]
        while stack:
            node, exiting = stack.pop()
            if node < 0:
                leaves_seen.add(~node)
                continue
            if exiting:
                state[node] = 2
                continue
            if state[node]:
                raise ValueError(f"{path.name} tree {idx}: cycle or repeated node {node}")
            state[node] = 1
            stack.append((node, True))
            stack.append((left[node], False))
            stack.append((right[node], False))
        if len(leaves_seen) != num_leaves or any(s != 2 for s in state):
            raise ValueError(f"{path.name} tree {idx}: malformed topology")
    return len(blocks)
